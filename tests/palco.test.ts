import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente, type Dependencias } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Conversas, PrateleiraNaMemoria } from '../nucleo/conversas';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { ESTA_NO_FUNDO, MAX_NO_FUNDO, Palco, pedeSegundoPlano, type ConversaDeFundo } from '../nucleo/palco';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

/** A IA de mentira: cada pedido fica parado até o teste responder. */
interface Espera { voce: string; p: PedidoPasso; responder: (x: Partial<Passo>, jaDisse?: boolean) => void; falhar: (e: Error) => void }
let esperas: Espera[];
let saiu: DoServidor[];
let acabaram: ConversaDeFundo[];
let conversas: Conversas;
let lugar: PrateleiraNaMemoria;
let palco: Palco;
let n = 0;
const apagou = vi.fn();
const mexeu = vi.fn();

const ferramenta = (x: Partial<Ferramenta> & Pick<Ferramenta, 'nome' | 'executar'>): Ferramenta => ({ titulo: x.nome, descricao: x.nome, grupo: 'arquivos', nivel: 'livre', parametros: esquema({}), ...x } as Ferramenta);
const ultima = (voce: string): Espera => { const e = esperas.findLast((x) => x.voce.includes(voce)); if (!e) throw new Error(`Ninguém pediu "${voce}"`); return e; };
const dizer = (texto: string): string => { const id = `p${++n}`; void palco.assistente.falar(id, texto); return id; };
const chegou = async (voce: string): Promise<Espera> => vi.waitFor(() => ultima(voce));
const responder = async (voce: string, texto: string): Promise<void> => { const e = await chegou(voce); e.responder({ texto }); };
const so = <T extends DoServidor['tipo']>(tipo: T) => saiu.filter((m): m is Extract<DoServidor, { tipo: T }> => m.tipo === tipo);

beforeEach(() => {
  esperas = []; saiu = []; acabaram = []; apagou.mockReset(); mexeu.mockReset();
  const deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', primeiraVez: false, memoriaAutomatica: false }); });
  lugar = new PrateleiraNaMemoria();
  conversas = new Conversas(lugar, () => true);
  const registro = new Registro([
    ferramenta({ nome: 'apagar_tudo', nivel: 'confirmar', executar: async () => { apagou(); return { texto: 'Apaguei', desfazer: async () => 'Voltou' }; } }),
    ferramenta({ nome: 'mexer_o_mouse', grupo: 'tela', executar: async () => { mexeu(); return { texto: 'Cliquei' }; } }),
  ]);
  palco = new Palco({
    conversas, emitir: (m) => saiu.push(m), mudou: () => undefined, terminou: (c) => acabaram.push(c),
    criar: (x) => {
      const d: Dependencias = {
        ...x, deposito, registro, nomeProvedor: () => 'Simulado',
        provedor: async () => ({ id: 'ollama', passo: (p: PedidoPasso) => new Promise<Passo>((resolver, falhar) => {
          const voce = JSON.stringify(p.mensagens.findLast((m) => m.papel === 'usuario'));
          esperas.push({ voce, p: { ...p, mensagens: [...p.mensagens] }, falhar, responder: (r, jaDisse) => { if (r.texto && !jaDisse) p.aoTexto(r.texto); resolver({ texto: '', chamadas: [], ...r } as Passo); } });
          p.sinal.addEventListener('abort', () => falhar(new DOMException('parou', 'AbortError')));
        }) }) as never,
      };
      return { d, assistente: new Assistente(d) };
    },
  });
});

describe('"deixa isso em segundo plano"', () => {
  it.each(['deixa isso em segundo plano', 'Menoli, continua em segundo plano', 'bota essa conversa em segundo plano, por favor', 'vai fazendo em segundo plano', 'manda isso pro fundo', 'roda isso em background'])('%s', (t) => expect(pedeSegundoPlano(t)).toBe(true));
  it.each(['explica o que é segundo plano', 'abre o Discord em segundo plano', 'deixa a música em segundo plano no vídeo', 'coloca um fundo azul', 'em segundo plano'])('não é: %s', (t) => expect(pedeSegundoPlano(t)).toBe(false));
});

describe('conversas em paralelo', () => {
  it('a de trás termina sozinha, avisa e fica guardada, e a da frente não recebe nada dela', async () => {
    dizer('resumo do relatório');
    await chegou('resumo do relatório');
    expect(palco.levar()).toBe('foi');
    expect(so('conversa_limpa')).toEqual([{ tipo: 'conversa_limpa', fundo: true }]);
    expect(palco.assistente.ocupado).toBe(false);
    expect(palco.lista()).toMatchObject([{ titulo: 'Resumo do relatório', estado: 'rodando' }]);
    const b = dizer('receita de bolo');
    await responder('receita de bolo', 'Três cenouras.');
    await vi.waitFor(() => expect(so('resposta')).toMatchObject([{ id: b, texto: 'Três cenouras.' }]));
    saiu = [];
    await responder('resumo do relatório', 'O relatório fala de vendas.');
    await vi.waitFor(() => expect(acabaram).toMatchObject([{ titulo: 'Resumo do relatório', estado: 'pronta' }]));
    expect(saiu.filter((m) => ['trecho', 'resposta', 'estado'].includes(m.tipo))).toEqual([]);
    expect(conversas.aberta?.falas.map((f) => f.texto)).toEqual(['receita de bolo', 'Três cenouras.']);
    await conversas.assentar();
    expect((await conversas.listar()).map((c) => c.titulo).sort()).toEqual(['Receita de bolo', 'Resumo do relatório']);
  });

  it('abrir a que terminou mostra a resposta, e a próxima pergunta continua nela', async () => {
    dizer('resumo do relatório');
    await chegou('resumo do relatório');
    palco.levar();
    await responder('resumo do relatório', 'O relatório fala de vendas.');
    await vi.waitFor(() => expect(acabaram).toHaveLength(1));
    expect(palco.trazer(palco.lista()[0]!.id)).toBe('foi');
    expect(palco.lista()).toEqual([]);
    expect(so('conversa_aberta').at(-1)).toMatchObject({ titulo: 'Resumo do relatório', falas: [{ texto: 'resumo do relatório' }, { texto: 'O relatório fala de vendas.' }] });
    expect(so('conversa_aberta').at(-1)!.andando).toBeUndefined();
    dizer('e de quanto foi?');
    const e = await chegou('e de quanto foi');
    expect(JSON.stringify(e.p.mensagens)).toContain('O relatório fala de vendas.');
    e.responder({ texto: 'Dez mil.' });
    await vi.waitFor(() => expect(conversas.aberta?.falas).toHaveLength(4));
  });

  it('volta no meio do pedido, com o que já foi escrito, e o resto chega na tela', async () => {
    const a = dizer('texto comprido');
    const e = await chegou('texto comprido');
    palco.levar();
    e.p.aoTexto('Era uma ');
    const b = dizer('outra coisa');
    await chegou('outra coisa');
    saiu = [];
    expect(palco.trazer(palco.lista()[0]!.id)).toBe('foi');
    // A outra ainda trabalhava: as duas trocam de lugar.
    expect(palco.lista()).toMatchObject([{ titulo: 'Outra coisa', estado: 'rodando' }]);
    expect(so('conversa_aberta')).toMatchObject([{ falas: [], andando: { id: a, voce: 'texto comprido', texto: 'Era uma ' } }]);
    expect(so('estado').at(-1)).toEqual({ tipo: 'estado', estado: 'pensando' });
    e.p.aoTexto('vez.');
    e.responder({ texto: 'Era uma vez.' }, true);
    await vi.waitFor(() => expect(so('trecho')).toEqual([{ tipo: 'trecho', id: a, texto: 'vez.' }]));
    await responder('outra coisa', 'Pode ser azul.');
    await vi.waitFor(() => expect(acabaram).toMatchObject([{ titulo: 'Outra coisa' }]));
    expect(so('resposta').map((r) => [r.id, r.texto])).toEqual([[a, 'Era uma vez.']]);
    expect(so('trecho').some((r) => r.id === b)).toBe(false);
  });

  it('a mesma conversa vai e volta quantas vezes precisar', async () => {
    dizer('primeiro pedido');
    await chegou('primeiro pedido');
    palco.levar();
    palco.trazer(palco.lista()[0]!.id);
    await responder('primeiro pedido', 'Resposta um.');
    await vi.waitFor(() => expect(palco.assistente.ocupado).toBe(false));
    dizer('segundo pedido');
    await chegou('segundo pedido');
    expect(palco.levar()).toBe('foi');
    await responder('segundo pedido', 'Resposta dois.');
    await vi.waitFor(() => expect(acabaram).toHaveLength(1));
    await conversas.assentar();
    expect(await conversas.listar()).toHaveLength(1);
    palco.trazer(palco.lista()[0]!.id);
    expect(conversas.aberta?.falas.map((f) => f.texto)).toEqual(['primeiro pedido', 'Resposta um.', 'segundo pedido', 'Resposta dois.']);
  });

  it('um erro atrás aparece no quadro e na conversa, quando ela abre', async () => {
    dizer('vai dar errado');
    (await chegou('vai dar errado'));
    palco.levar();
    ultima('vai dar errado').falhar(new Error('caiu'));
    await vi.waitFor(() => expect(acabaram).toMatchObject([{ estado: 'erro' }]));
    palco.trazer(palco.lista()[0]!.id);
    expect(so('conversa_aberta').at(-1)!.andando).toMatchObject({ voce: 'vai dar errado', pronta: true, erro: true });
  });

  it('o cartão diz de qual conversa é, e o sim vale para ela', async () => {
    dizer('limpa a pasta');
    await chegou('limpa a pasta');
    palco.levar();
    ultima('limpa a pasta').responder({ chamadas: [{ id: 'c1', nome: 'apagar_tudo', args: {} }] } as never);
    const pedido = await vi.waitFor(() => { const m = so('confirmacao').at(-1); if (!m) throw new Error('sem cartão'); return m.pedido; });
    expect(pedido).toMatchObject({ conversa: 'Limpa a pasta' });
    expect(palco.lista()).toMatchObject([{ estado: 'esperando' }]);
    expect(palco.algumaRodando).toBe(false);
    expect(palco.cartoes()).toHaveLength(1);
    expect(apagou).not.toHaveBeenCalled();
    palco.confirmar(pedido.id, true);
    await vi.waitFor(() => expect(apagou).toHaveBeenCalledOnce());
    expect(palco.lista()).toMatchObject([{ estado: 'rodando' }]);
  });

  it('um cartão já aberto vai junto, com o nome da conversa', async () => {
    dizer('limpa a pasta');
    ultima((await chegou('limpa a pasta'), 'limpa a pasta')).responder({ chamadas: [{ id: 'c1', nome: 'apagar_tudo', args: {} }] } as never);
    await vi.waitFor(() => expect(so('confirmacao')).toHaveLength(1));
    expect(palco.levar()).toBe('foi');
    expect(so('confirmacao_fim')).toHaveLength(1);
    expect(so('confirmacao').at(-1)!.pedido.conversa).toBe('Limpa a pasta');
    palco.confirmar(so('confirmacao').at(-1)!.pedido.id, false);
    await vi.waitFor(() => expect(esperas).toHaveLength(2));
    expect(apagou).not.toHaveBeenCalled();
    esperas[1]!.responder({ texto: 'Certo, não apaguei.' });
    await vi.waitFor(() => expect(acabaram).toMatchObject([{ estado: 'pronta', negou: true }]));
  });

  it('atrás, não mexe no mouse nem na tela', async () => {
    dizer('olha o site da loja');
    await chegou('olha o site da loja');
    palco.levar();
    ultima('olha o site da loja').responder({ chamadas: [{ id: 'c1', nome: 'mexer_o_mouse', args: {} }] } as never);
    await vi.waitFor(() => expect(esperas).toHaveLength(2));
    expect(mexeu).not.toHaveBeenCalled();
    expect(JSON.stringify(esperas[1]!.p.mensagens)).toContain(ESTA_NO_FUNDO.slice(0, 40));
  });

  it(`só ${MAX_NO_FUNDO} ao mesmo tempo, e a quarta continua na frente`, async () => {
    for (const t of ['tarefa um', 'tarefa dois', 'tarefa três']) { dizer(t); await chegou(t); expect(palco.levar()).toBe('foi'); }
    dizer('tarefa quatro');
    await chegou('tarefa quatro');
    expect(palco.levar()).toBe('cheio');
    expect(palco.assistente.pedidoDeAgora?.voce).toBe('tarefa quatro');
    // Trocar com uma delas continua valendo: o número não aumenta.
    expect(palco.trazer(palco.lista()[0]!.id)).toBe('foi');
    expect(palco.assistente.pedidoDeAgora?.voce).toBe('tarefa três');
    expect(palco.lista().map((c) => c.titulo)).toEqual(['Tarefa quatro', 'Tarefa dois', 'Tarefa um']);
  });

  it('parar e tirar: para de verdade, e o que foi feito ainda dá para desfazer', async () => {
    dizer('limpa a pasta');
    await chegou('limpa a pasta');
    palco.levar();
    ultima('limpa a pasta').responder({ chamadas: [{ id: 'c1', nome: 'apagar_tudo', args: {} }] } as never);
    await vi.waitFor(() => expect(palco.cartoes()).toHaveLength(1));
    palco.confirmar(palco.cartoes()[0]!.id, true);
    await vi.waitFor(() => expect(esperas).toHaveLength(2));
    const { id } = palco.lista()[0]!;
    palco.parar(id);
    await vi.waitFor(() => expect(palco.lista()).toMatchObject([{ estado: 'parada' }]));
    expect(acabaram).toEqual([]);
    palco.tirar(id);
    expect(palco.lista()).toEqual([]);
    const feita = esperas[1]!; expect(feita.p.sinal.aborted).toBe(true);
  });

  it('pedida por voz, ela vem quando a da frente termina de responder', async () => {
    dizer('resumo do relatório');
    await chegou('resumo do relatório');
    palco.levar();
    const b = dizer('qual a cor do céu');
    await chegou('qual a cor do céu');
    palco.trazerDepois(palco.lista()[0]!.id);
    await responder('qual a cor do céu', 'O céu é azul.');
    await vi.waitFor(() => expect(so('conversa_aberta').at(-1)?.andando).toMatchObject({ voce: 'resumo do relatório' }));
    expect(so('resposta').map((r) => r.id)).toEqual([b]);
    expect(palco.assistente.pedidoDeAgora?.voce).toBe('resumo do relatório');
    expect(palco.lista()).toEqual([]);
  });

  it('parada ou livre, não tem o que levar', async () => {
    expect(palco.levar()).toBe('nao');
    dizer('algo');
    await chegou('algo');
    palco.assistente.cancelar();
    expect(palco.levar()).toBe('nao');
  });
});
