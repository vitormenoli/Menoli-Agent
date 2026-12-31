import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Conversas, PrateleiraNaMemoria } from '../nucleo/conversas';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { andamento, conferirEtapas, emLinhas, lerEtapas, porFazer } from '../nucleo/etapas';
import { ferramentaDeEtapas } from '../nucleo/ferramentas/etapas';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

describe('ler a lista do jeito que cada modelo escreve', () => {
  const CERTA = [{ texto: 'Criar a página', estado: 'feita' }, { texto: 'Pôr o estilo', estado: 'agora' }, { texto: 'Testar', estado: 'falta' }];
  it.each([
    ['uma por linha', '[x] Criar a página\n[>] Pôr o estilo\n[ ] Testar'],
    ['lista do Markdown', '- [X] **Criar a página**\n- [~] Pôr o estilo\n- [ ] Testar\n'],
    ['numerada', '1. [x] Criar a página\n2. [>] Pôr o estilo\n3. [] Testar'],
    ['tudo em uma linha', '[x] Criar a página [>] Pôr o estilo [ ] Testar'],
    ['quebra escrita', '[x] Criar a página\\n[>] Pôr o estilo\\n[ ] Testar'],
    ['com símbolos', '✓ Criar a página\n▶ Pôr o estilo\n○ Testar'],
  ])('%s', (_n, cru) => expect(lerEtapas(cru)).toEqual(CERTA));
  it('sem sinal, falta fazer', () => expect(lerEtapas('Criar a página\nTestar').map((e) => e.estado)).toEqual(['falta', 'falta']));
  it('colchete no meio do texto não quebra a etapa', () => expect(lerEtapas('[ ] Trocar arr[x] por lista[ ]')).toEqual([{ texto: 'Trocar arr[x] por lista[ ]', estado: 'falta' }]));
  it('tem limite, e o que veio do disco é conferido', () => {
    expect(lerEtapas(Array.from({ length: 50 }, (_, i) => `[ ] etapa ${i}`).join('\n'))).toHaveLength(20);
    expect(conferirEtapas([{ texto: 'a', estado: 'feita' }, { texto: 3, estado: 'feita' }, { texto: 'b', estado: 'outra' }, null])).toEqual([{ texto: 'a', estado: 'feita' }]);
    expect(conferirEtapas('x')).toEqual([]);
    expect(andamento(CERTA as never)).toBe('1 de 3');
    expect(porFazer(CERTA as never)).toHaveLength(2);
  });
});

describe('em um pedido', () => {
  let deposito: Deposito;
  let saidas: DoServidor[];
  let assistente: Assistente;
  let conversas: Conversas;
  let roda: (p: PedidoPasso, n: number) => Passo;
  let pedidos: PedidoPasso[];
  let lugar: PrateleiraNaMemoria;
  const marcar = (etapas: string): Passo => ({ texto: '', chamadas: [{ id: 'e', nome: 'marcar_etapas', args: { etapas } }] });
  const chamar = (nome: string, args = {}): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args }] });
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const resposta = () => saidas.findLast((s) => s.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>;
  const listas = () => saidas.flatMap((s) => (s.tipo === 'etapas' ? [emLinhas(s.etapas)] : []));
  const criar = vi.fn();

  beforeEach(() => {
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    saidas = []; pedidos = []; lugar = new PrateleiraNaMemoria(); criar.mockClear();
    conversas = new Conversas(lugar, () => true);
    const criarArquivo: Ferramenta = { nome: 'criar_arquivo', titulo: 'Criar arquivo', descricao: '', grupo: 'arquivos', nivel: 'livre', parametros: esquema(), executar: () => { criar(); return { texto: 'Criei.' }; } };
    const apagar: Ferramenta = { ...criarArquivo, nome: 'apagar_arquivo', titulo: 'Apagar arquivo', nivel: 'confirmar' };
    assistente = new Assistente({
      deposito, conversas, registro: new Registro([ferramentaDeEtapas(), criarArquivo, apagar]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id,
      provedor: () => ({ passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); const r = roda(p, pedidos.length); if (r.texto) p.aoTexto(r.texto); return r; } }) as never,
    } as never);
  });

  it('mostra a lista, risca, e isso não conta como ação', async () => {
    roda = (_p, n) => [marcar('[>] Criar\n[ ] Testar'), chamar('criar_arquivo'), marcar('[x] Criar\n[x] Testar'), dizer('Pronto, criei e testei.')][n - 1]!;
    await assistente.falar('1', 'monta isso para mim');
    expect(listas()).toEqual(['[>] Criar\n[ ] Testar', '[x] Criar\n[x] Testar']);
    expect(resposta().texto).toBe('Pronto, criei e testei.');
    expect(deposito.ler().atividades.map((a) => a.ferramenta)).toEqual(['criar_arquivo']);
    expect(saidas.flatMap((s) => (s.tipo === 'passo' ? [s.ferramenta] : []))).toEqual(['criar_arquivo']);
    expect(conversas.aberta!.falas.at(-1)!.etapas).toHaveLength(2);
    expect(assistente['historico'].at(-1)).toMatchObject({ feito: ['Criar arquivo: Criei.'] });
  });
  it('parou com a lista aberta: o app lembra uma vez só', async () => {
    roda = (_p, n) => [marcar('[>] Criar\n[ ] Testar'), dizer('Vou criar agora.'), chamar('criar_arquivo'), dizer('Criei, e o teste fica para você.')][n - 1] ?? dizer('?');
    await assistente.falar('1', 'monta isso para mim');
    expect(criar).toHaveBeenCalledOnce();
    expect(JSON.stringify(pedidos[2]!.mensagens.at(-1))).toContain('a sua lista ainda tem etapas sem terminar');
    expect(pedidos).toHaveLength(4);
    expect(resposta().texto).toBe('Vou criar agora.\n\nCriei, e o teste fica para você.');
    await conversas.assentar();
    expect(JSON.stringify(await conversas.ver(conversas.aberta!.id))).not.toContain('Do app: a sua lista');
  });
  it('com pergunta para a pessoa, ou depois de um não, parar é o certo', async () => {
    roda = (_p, n) => [marcar('[>] Criar\n[ ] Testar'), dizer('Qual nome você quer?')][n - 1]!;
    await assistente.falar('1', 'monta isso para mim');
    expect(pedidos).toHaveLength(2);
    pedidos = [];
    roda = (_p, n) => [marcar('[>] Apagar\n[ ] Testar'), chamar('apagar_arquivo'), dizer('Tudo bem, parei.')][n - 1]!;
    const fim = assistente.falar('2', 'limpa isso para mim');
    await vi.waitFor(() => expect(saidas.some((s) => s.tipo === 'confirmacao')).toBe(true));
    assistente.confirmar(saidas.flatMap((s) => (s.tipo === 'confirmacao' ? [s.pedido.id] : []))[0]!, false);
    await fim;
    expect(pedidos).toHaveLength(3);
    expect(resposta().texto).toBe('Tudo bem, parei.');
  });
  it('o próximo pedido sabe o que ficou aberto, uma vez, e a conversa reaberta também', async () => {
    roda = (_p, n) => (n === 1 ? marcar('[x] Criar\n[ ] Testar') : dizer('Quer que eu teste?'));
    await assistente.falar('1', 'monta isso para mim');
    await assistente.falar('2', 'espera um pouco');
    await assistente.falar('3', 'e agora');
    const vezes = (p: PedidoPasso) => JSON.stringify(p.mensagens).split('ficou sem terminar').length - 1;
    expect(vezes(pedidos.at(-2)!)).toBe(1);
    expect(vezes(pedidos.at(-1)!)).toBe(1);
    await conversas.assentar();
    const id = conversas.aberta!.id;
    assistente.novaConversa();
    await assistente.falar('4', 'oi de novo');
    expect(vezes(pedidos.at(-1)!)).toBe(0);
    await conversas.assentar();
    await assistente.retomar(id);
    await assistente.falar('5', 'continua');
    expect(vezes(pedidos.at(-1)!)).toBe(1);
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).toContain('[ ] Testar');
  });
  it('riscar não gasta os passos do pedido, mas também não vira volta sem fim', async () => {
    let ns = 0;
    roda = () => { ns++; return marcar(`[ ] etapa ${ns}`); };
    await assistente.falar('1', 'monta isso para mim');
    expect(ns).toBeGreaterThan(20);
    expect(ns).toBeLessThan(60);
    expect(resposta().texto).toContain('dando voltas');
  });
});
