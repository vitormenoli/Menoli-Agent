import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { Registro } from '../nucleo/ferramentas/registro';
import { esquecerAceitos, lerPensar, pedidoDePensar, PENSE } from '../nucleo/pensar';
import type { DoServidor } from '../nucleo/protocolo';
import { ProvedorAnthropic } from '../nucleo/provedores/anthropic';
import { ProvedorCompativel } from '../nucleo/provedores/compativel';
import { ProvedorOllama } from '../nucleo/provedores/ollama';
import type { DescricaoFerramenta, Mensagem, PedidoPasso } from '../nucleo/provedores/tipos';

beforeEach(() => esquecerAceitos());
const pedido = (o: Partial<PedidoPasso> = {}): PedidoPasso => ({ sistema: 's', mensagens: [{ papel: 'usuario', texto: 'oi' }], ferramentas: [], sinal: new AbortController().signal, aoTexto: () => undefined, ...o });

describe('o pedido', () => {
  it.each(['pensa com calma: qual dos dois eu compro?', 'Pensa bem antes de responder. Vale a pena trocar de placa?', 'pense bastante nisso', 'pensa melhor', 'pensa bem se vale a pena', 'raciocina passo a passo, quanto dá 17% de 340', 'qual é o melhor plano? pensa com calma antes de responder', 'arruma esse código, e pensa bem'])('%s', (t) => expect(pedidoDePensar(t)).toBe(t));
  it.each(['o que você pensa disso?', 'ela pensa bem antes de falar, e eu não', 'me lembra de pensar no roteiro', 'pensa em um nome para o canal', 'penso muito nisso', 'escreve um texto sobre quem pensa demais', 'analisa o contrato.pdf', 'que horas são'])('não é: %s', (t) => expect(pedidoDePensar(t)).toBeNull());
  it('a barra tira a palavra, e sozinha não tem pedido', () => { expect(pedidoDePensar('/pensar qual dos dois?')).toBe('qual dos dois?'); expect(pedidoDePensar('/pensar')).toBe(''); expect(pedidoDePensar('/pensarei')).toBeNull(); });
  it('um texto colado enorme não trava', () => { const t = `${'pensa bem '.repeat(20_000)}fim`; const de = performance.now(); pedidoDePensar(t); expect(performance.now() - de).toBeLessThan(500); });
});

describe('o ajuste', () => {
  it.each([['pensa mais sempre', 'muito'], ['pensa sempre com calma', 'muito'], ['pensa com calma antes de responder daqui pra frente', 'muito'], ['pensa menos', 'rápido'], ['pensa mais rápido', 'rápido'], ['não precisa pensar tanto', 'rápido'], ['volta a pensar normal', 'normal']])('%s', (t, valor) => expect(interpretarAjuste(t)).toMatchObject({ args: { opcao: 'pensar', valor } }));
  it.each(['pensa mais', 'pensa com calma', 'pensa bem antes de responder'])('só naquele pedido: %s', (t) => expect(interpretarAjuste(t)).toBeNull());
  it('o que a IA escreve também serve', () => { expect(lerPensar('muito', 'normal')).toBe('muito'); expect(lerPensar('mais', 'rapido')).toBe('normal'); expect(lerPensar('menos', 'muito')).toBe('normal'); expect(lerPensar('rápido', 'normal')).toBe('rapido'); expect(lerPensar('azul', 'normal')).toBeNull(); });
  it('um valor estranho no arquivo não entra', () => { const d = new Deposito(); expect(juntarConfig(d.ler().config, { pensar: 'demais' as never }).pensar).toBe('normal'); });
});

describe('na conversa', () => {
  const passos: PedidoPasso[] = []; let deposito: Deposito; let a: Assistente; let ditas: string[];
  beforeEach(() => {
    passos.length = 0; ditas = []; deposito = new Deposito(); deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    a = new Assistente({ deposito, registro: new Registro([]), nomeProvedor: (id: string) => id, emitir: (m: DoServidor) => { if (m.tipo === 'resposta') ditas.push(m.texto); }, provedor: () => ({ passo: async (p: PedidoPasso) => { passos.push(p); p.aoTexto('ok'); return { texto: 'ok', chamadas: [] }; } }) as never } as never);
  });
  it('vale só para aquele pedido', async () => {
    await a.falar('1', '/pensar qual dos dois eu compro?'); await a.falar('2', 'e o outro?');
    expect(passos[0]!.pensar).toBe('muito'); expect(passos[0]!.sistema).toContain(PENSE); expect((passos[0]!.mensagens.at(-1) as { texto: string }).texto).toMatch(/qual dos dois eu compro\?/); expect((passos[0]!.mensagens.at(-1) as { texto: string }).texto).not.toContain('/pensar');
    expect(passos[1]!.pensar).toBeUndefined(); expect(passos[1]!.sistema).not.toContain(PENSE);
  });
  it('o ajuste vale para todos, e o pedido ganha dele', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { pensar: 'rapido' }); });
    await a.falar('1', 'me conta uma coisa'); await a.falar('2', 'pensa com calma: e agora?');
    expect(passos.map((p) => p.pensar)).toEqual(['rapido', 'muito']);
  });
  it('sozinho, pergunta em quê', async () => { await a.falar('1', '/pensar'); expect(ditas[0]).toMatch(/Pensar em quê/); expect(passos).toHaveLength(0); });
  it('junto com só o plano', async () => { await a.falar('1', '/planejar arrumar a pasta, pensa bem antes'); expect(passos[0]!.pensar).toBe('muito'); expect(passos[0]!.sistema).toMatch(/só o plano/); });
});

describe('cada serviço do seu jeito', () => {
  const sse = (...evs: unknown[]) => new Response(evs.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  const certo = () => sse({ choices: [{ delta: { content: 'oi' }, finish_reason: 'stop' }] });
  const corpos: any[] = [];
  const guardar = (responder: (corpo: any, url: string) => Response) => (async (u: string, i: RequestInit) => { const c = JSON.parse(String(i.body)); corpos.push(c); return responder(c, String(u)); }) as unknown as typeof fetch;
  afterEach(() => { corpos.length = 0; });

  it('padrão da OpenAI: manda, e quem recusa não recebe de novo', async () => {
    const buscar = guardar((c) => (c.reasoning_effort ? Response.json({ error: { message: 'Unrecognized request argument: reasoning_effort' } }, { status: 400 }) : certo()));
    const p = new ProvedorCompativel({ id: 'groq', url: 'https://a.b/v1', modelo: 'm', buscar });
    expect((await p.passo(pedido({ pensar: 'muito' }))).texto).toBe('oi'); await p.passo(pedido({ pensar: 'muito' })); await p.passo(pedido());
    expect(corpos.map((c) => c.reasoning_effort)).toEqual(['high', undefined, undefined, undefined]);
    await p.passo(pedido({ pensar: 'rapido' })); expect(corpos[4].reasoning_effort).toBe('low');
  });
  it('OpenRouter tem campo próprio, e um erro de outra coisa aparece', async () => {
    const p = new ProvedorCompativel({ id: 'openrouter', url: 'https://a.b/v1', modelo: 'm', buscar: guardar(() => certo()) });
    await p.passo(pedido({ pensar: 'muito' })); expect(corpos[0]).toMatchObject({ reasoning: { effort: 'high' } }); expect(corpos[0].reasoning_effort).toBeUndefined();
    const chave = new ProvedorCompativel({ id: 'x', url: 'https://a.b/v1', modelo: 'm', buscar: guardar(() => new Response('{}', { status: 401 })) });
    corpos.length = 0; await expect(chave.passo(pedido({ pensar: 'muito' }))).rejects.toMatchObject({ codigo: 'chave' }); expect(corpos).toHaveLength(1);
  });

  const local = (thinking?: unknown) => guardar((_c, u) => (u.endsWith('/api/show') ? Response.json(thinking ? { thinking } : {}) : new Response(`${JSON.stringify({ message: { content: 'oi' }, done: true })}\n`, { headers: { 'content-type': 'application/x-ndjson' } })));
  it.each([
    ['liga e desliga', { values: [true, false] }, 'qwen', true, false], ['níveis', { values: ['low', 'medium', 'high'] }, 'gpt-oss:20b', 'high', 'low'], ['não raciocina', { values: [false] }, 'gemma', undefined, false],
    ['versão antiga', undefined, 'mistral', undefined, false], ['versão antiga com níveis', undefined, 'gpt-oss:120b', 'high', 'low'],
  ])('Ollama, %s', async (nome, thinking, modelo, muito, rapido) => {
    const p = new ProvedorOllama({ url: `http://localhost:${nome.length}/v1`, modelo, buscar: local(thinking) });
    await p.passo(pedido({ pensar: 'muito' })); await p.passo(pedido({ pensar: 'rapido' })); await p.passo(pedido());
    const conversas = corpos.filter((c) => c.messages);
    expect(conversas.map((c) => c.think)).toEqual([muito, rapido, undefined]);
    // Só pergunta uma vez o que o modelo aceita.
    expect(corpos).toHaveLength(4);
  });

  const claude = (conteudo: any[] = [{ type: 'text', text: 'oi' }]) => {
    const evs: any[] = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }];
    conteudo.forEach((b, index) => {
      const vazio = b.type === 'text' ? { ...b, text: '' } : b.type === 'tool_use' ? { ...b, input: {} } : b;
      evs.push({ type: 'content_block_start', index, content_block: vazio });
      if (b.type === 'text') evs.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
      if (b.type === 'tool_use') evs.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
      evs.push({ type: 'content_block_stop', index });
    });
    evs.push({ type: 'message_delta', delta: { stop_reason: conteudo.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } }, { type: 'message_stop' });
    return new Response(evs.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const recusa = (message: string) => Response.json({ type: 'error', error: { type: 'invalid_request_error', message } }, { status: 400 });

  it('Claude: desce um degrau quando o modelo não conhece, e lembra', async () => {
    const p = new ProvedorAnthropic('k', 'claude-opus-4-6', undefined, undefined, guardar((c) => (c.output_config?.effort === 'xhigh' ? recusa('effort xhigh is not supported') : claude())));
    await p.passo(pedido({ pensar: 'muito' })); await p.passo(pedido({ pensar: 'muito' })); await p.passo(pedido()); await p.passo(pedido({ pensar: 'rapido' }));
    expect(corpos.map((c) => c.output_config?.effort)).toEqual(['xhigh', 'high', 'high', undefined, 'low']);
    expect(corpos[2]).toMatchObject({ thinking: { type: 'adaptive' }, max_tokens: 64_000 }); expect(corpos[3].thinking).toBeUndefined();
  });

  it('Claude: o raciocínio volta igual, e sai quando algo antes dele mudou', async () => {
    const pensou = { type: 'thinking', thinking: '', signature: 'abc' };
    const usa = { type: 'tool_use', id: 't1', name: 'ver', input: { a: 1 } };
    const p = new ProvedorAnthropic('k', 'claude-opus-5-6', undefined, undefined, guardar(() => claude([pensou, usa])));
    const f = (nome: string): DescricaoFerramenta => ({ nome, descricao: nome, parametros: { type: 'object', properties: {} } as never });
    const passo1 = await p.passo(pedido({ ferramentas: [f('ver')] }));
    const depois: Mensagem[] = [{ papel: 'usuario', texto: 'oi' }, { papel: 'assistente', texto: '', chamadas: passo1.chamadas, nativo: { provedor: 'anthropic', dados: passo1.nativo } }, { papel: 'ferramentas', resultados: [{ id: 't1', nome: 'ver', texto: 'x', erro: false }] }];
    const tipos = (i: number, m = 1) => corpos[i].messages[m].content.map((b: any) => b.type);
    const passo2 = await p.passo(pedido({ ferramentas: [f('ver')], mensagens: depois }));
    expect(tipos(1)).toEqual(['thinking', 'tool_use']); expect(corpos[1].messages[1].content[0].signature).toBe('abc');
    // Abriu outra ferramenta: a API recusaria o raciocínio de antes. O pedido de ação fica.
    const maisUm: Mensagem[] = [...depois, { papel: 'assistente', texto: '', chamadas: passo2.chamadas, nativo: { provedor: 'anthropic', dados: passo2.nativo } }, { papel: 'ferramentas', resultados: [{ id: 't1', nome: 'ver', texto: 'y', erro: false }] }];
    const passo3 = await p.passo(pedido({ ferramentas: [f('ver'), f('outra')], mensagens: maisUm }));
    expect(tipos(2)).toEqual(['tool_use']); expect(tipos(2, 3)).toEqual(['tool_use']);
    // O que nasceu depois da mudança vale, na mesma ordem ou em outra.
    const fim: Mensagem[] = [...maisUm, { papel: 'assistente', texto: '', chamadas: passo3.chamadas, nativo: { provedor: 'anthropic', dados: passo3.nativo } }, { papel: 'ferramentas', resultados: [{ id: 't1', nome: 'ver', texto: 'z', erro: false }] }];
    await p.passo(pedido({ ferramentas: [f('outra'), f('ver')], mensagens: fim }));
    expect([tipos(3), tipos(3, 3), tipos(3, 5)]).toEqual([['tool_use'], ['tool_use'], ['thinking', 'tool_use']]);
    // Encolher um resultado antigo para caber muda tudo que veio depois dele.
    const encolhida = fim.map((m, i) => (i === 2 ? { papel: 'ferramentas' as const, resultados: [{ id: 't1', nome: 'ver', texto: '…', erro: false }] } : m));
    await p.passo(pedido({ ferramentas: [f('ver'), f('outra')], mensagens: encolhida }));
    expect(tipos(4, 5)).toEqual(['tool_use']);
  });
  it('Claude: resposta só com raciocínio não vira mensagem vazia', async () => {
    const p = new ProvedorAnthropic('k', 'claude-opus-5-6', undefined, undefined, guardar(() => claude()));
    await p.passo(pedido({ mensagens: [{ papel: 'usuario', texto: 'oi' }, { papel: 'assistente', texto: '', chamadas: [], nativo: { provedor: 'anthropic', dados: { conteudo: [{ type: 'thinking', thinking: '', signature: 'a' }], marca: 'outra' } } }, { papel: 'usuario', texto: 'e aí?' }] }));
    expect(corpos[0].messages[1].content).toEqual([{ type: 'text', text: '(sem texto)' }]);
  });
});
