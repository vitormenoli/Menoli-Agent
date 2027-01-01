import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import { ErroProvedor, type Mensagem, type Passo, type PedidoPasso } from '../nucleo/provedores/tipos';
import { FALTOU_A_PERGUNTA, mensagensDaRapida, pedidoRapido } from '../nucleo/rapida';

type Rapida = Extract<DoServidor, { tipo: 'rapida' }>;

describe('ler o /rapida', () => {
  it('pega a pergunta, com ou sem acento', () => {
    expect(pedidoRapido('/rapida o que é esse erro?')).toBe('o que é esse erro?');
    expect(pedidoRapido(' /Rápida  duas\nlinhas ')).toBe('duas\nlinhas');
    expect(pedidoRapido('/rapida')).toBe('');
  });
  it('não pega o que é parecido', () => { for (const t of ['rapida, o que é isso?', '/rapidamente', 'usa /rapida agora', '/rapido x']) expect(pedidoRapido(t), t).toBeNull(); });
});

describe('o que vai para a IA', () => {
  const fala = (papel: 'usuario' | 'assistente', texto: string): Mensagem => (papel === 'usuario' ? { papel, texto } : { papel, texto, chamadas: [] });
  it('leva só os textos, e começa por quem pergunta', () => {
    const m = mensagensDaRapida([fala('assistente', 'solta'), fala('usuario', 'oi'), { papel: 'assistente', texto: 'vou ver', chamadas: [{ id: '1', nome: 'x', args: {} }] }, { papel: 'ferramentas', resultados: [] }], 'e agora?', false);
    expect(m).toEqual([fala('usuario', 'oi'), fala('assistente', 'vou ver'), { papel: 'usuario', texto: 'Pergunta rápida: e agora?' }]);
  });
  it('na IA local, uma conversa enorme fica de fora pelo começo', () => {
    const m = mensagensDaRapida(Array.from({ length: 40 }, (_, i) => fala(i % 2 ? 'assistente' : 'usuario', `${i} ${'a'.repeat(1000)}`)), 'e agora?', true);
    expect(m.reduce((n, x) => n + (x.papel === 'ferramentas' ? 0 : x.texto.length), 0)).toBeLessThan(9_100);
    expect(JSON.stringify(m)).toContain('39 a');
    expect(m[0]!.papel).toBe('usuario');
  });
});

describe('a pergunta ao lado da conversa', () => {
  let deposito: Deposito, saidas: DoServidor[], pedidos: PedidoPasso[], rapidas: Rapida[], assistente: Assistente;
  let roda: (p: PedidoPasso) => Promise<Passo> | Passo;
  const semCensura = vi.fn();
  const fora = vi.fn();
  const passo = (texto: string): Passo => ({ texto, chamadas: [] });
  const perguntar = (t: string, id = 'r') => assistente.perguntaRapida(id, t, (m) => rapidas.push(m));
  const resposta = () => saidas.findLast((s) => s.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>;
  beforeEach(() => {
    semCensura.mockClear(); fora.mockClear();
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'gemini', reserva: ['ollama'] }); });
    saidas = []; pedidos = []; rapidas = [];
    const ler: Ferramenta = { nome: 'ler_arquivo', titulo: 'Ler arquivo', descricao: '', grupo: 'arquivos', nivel: 'livre', soLeitura: true, parametros: esquema(), executar: () => ({ texto: 'o erro é EADDRINUSE' }) };
    const ia = { passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); const r = await roda(p); if (r.texto) p.aoTexto(r.texto); return r; } };
    assistente = new Assistente({
      deposito, registro: new Registro([ler]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id,
      provedor: (id: string) => { fora(id); return ia; }, semCensura: () => { semCensura(); return ia; },
    } as never);
  });

  it('responde no meio de um pedido, sem parar ele e sem entrar na conversa', async () => {
    let soltar!: (p: Passo) => void, vez = 0;
    roda = (p) => {
      if (!p.ferramentas.length) return passo('A porta já está em uso.');
      vez += 1;
      return vez === 1 ? { texto: '', chamadas: [{ id: 'c', nome: 'ler_arquivo', args: {} }] } : new Promise<Passo>((ok) => { soltar = ok; });
    };
    const grande = assistente.falar('a', 'lê o registro e conta o que achou');
    await vi.waitFor(() => expect(vez).toBe(2));
    await perguntar('o que é esse erro?');
    expect(rapidas.at(-1)).toMatchObject({ id: 'r', texto: 'A porta já está em uso.', fim: true, por: 'gemini' });
    const rapida = pedidos.at(-1)!;
    expect(rapida.ferramentas).toEqual([]);
    expect(JSON.stringify(rapida.mensagens)).toContain('EADDRINUSE');
    expect(JSON.stringify(rapida.mensagens)).toContain('lê o registro');
    expect(assistente.ocupado).toBe(true);
    expect(saidas.some((s) => s.tipo === 'resposta')).toBe(false);
    soltar(passo('Achei um erro de porta.'));
    await grande;
    expect(resposta()).toMatchObject({ id: 'a', texto: 'Achei um erro de porta.' });
    roda = () => passo('Oi.');
    await assistente.falar('b', 'me conta uma curiosidade sobre o mar');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).not.toMatch(/o que é esse erro|já está em uso/);
  });

  it('uma ferramenta pedida mesmo assim não roda', async () => {
    roda = () => ({ texto: 'Não sei.', chamadas: [{ id: 'c', nome: 'ler_arquivo', args: {} }] });
    await perguntar('lê o arquivo');
    expect(pedidos).toHaveLength(1);
    expect(rapidas.at(-1)).toMatchObject({ texto: 'Não sei.', fim: true });
  });

  it('se a IA falhar, não passa para a reserva', async () => {
    roda = () => { throw new ErroProvedor('limite', 'O limite acabou.'); };
    await perguntar('e agora?');
    expect(fora.mock.calls).toEqual([['gemini']]);
    expect(rapidas.at(-1)).toMatchObject({ texto: 'O limite acabou.', erro: true, fim: true });
  });

  it('no modo sem censura, só a IA local', async () => {
    roda = () => passo('Oi.');
    assistente.ligarSemCensura();
    await perguntar('e agora?');
    expect(semCensura).toHaveBeenCalledOnce();
    expect(fora).not.toHaveBeenCalled();
  });

  it('fechar o quadro cala a resposta, e a conversa nova também', async () => {
    for (const parar of [() => assistente.pararRapida(), () => assistente.novaConversa()]) {
      rapidas = [];
      let soltar!: (p: Passo) => void;
      roda = () => new Promise<Passo>((ok) => { soltar = ok; });
      const vai = perguntar('e agora?');
      await vi.waitFor(() => expect(soltar).toBeDefined());
      parar();
      expect(pedidos.at(-1)!.sinal.aborted).toBe(true);
      soltar(passo('tarde demais'));
      await vai;
      expect(rapidas).toEqual([]);
    }
  });

  it('sem pergunta ou sem IA, diz o que falta', async () => {
    await perguntar('  ');
    expect(rapidas.at(-1)).toMatchObject({ texto: FALTOU_A_PERGUNTA, erro: true });
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); });
    await perguntar('e agora?');
    expect(rapidas.at(-1)).toMatchObject({ erro: true, fim: true });
    expect(pedidos).toEqual([]);
  });

  it('pelo celular, vale como um pedido comum', async () => {
    roda = () => passo('É o sal.');
    await assistente.falar('a', '/rapida por que o mar é salgado?');
    expect(JSON.stringify(pedidos[0]!.mensagens)).not.toContain('/rapida');
    expect(resposta().texto).toBe('É o sal.');
  });
});
