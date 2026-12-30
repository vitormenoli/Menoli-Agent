import { describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig, urlSegura } from '../nucleo/config';
import { CATALOGO } from '../nucleo/provedores/catalogo';
import { esconderChaves, ProvedorCompativel } from '../nucleo/provedores/compativel';
import { explicarFerramentas, montarConversa, SeparadorDeAcoes } from '../nucleo/provedores/porTexto';
import { lerSse } from '../nucleo/provedores/sse';
import type { PedidoPasso } from '../nucleo/provedores/tipos';

const corpo = (partes: string[]) => new ReadableStream<Uint8Array>({
  start(c) { const e = new TextEncoder(); partes.forEach((p) => c.enqueue(e.encode(p))); c.close(); },
});
const ev = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const pedido = (extra: Partial<PedidoPasso> = {}): PedidoPasso => ({ sistema: 's', mensagens: [{ papel: 'usuario', texto: 'oi' }], ferramentas: [], sinal: new AbortController().signal, aoTexto: () => {}, ...extra });
const montar = (resposta: () => Response) => {
  const buscar = vi.fn(async (_u: unknown, _i?: RequestInit) => resposta());
  return { buscar, p: new ProvedorCompativel({ id: 'x', url: 'https://a.b/v1', chave: 'sk-segredo-123456', modelo: 'm', buscar: buscar as unknown as typeof fetch }) };
};

describe('SSE', () => {
  it('junta pedaços cortados em qualquer lugar', async () => {
    const saida: string[] = [];
    for await (const d of lerSse(corpo(['da', 'ta: {"a"', ':1}\r', '\n\r\nda', 'ta: fim\n', '\n: comentário\n\ndata: sem quebra']))) saida.push(d);
    expect(saida).toEqual(['{"a":1}', 'fim', 'sem quebra']);
  });
});

describe('API compatível', () => {
  it('transmite texto e soma o uso', async () => {
    const { p, buscar } = montar(() => new Response(corpo([ev({ choices: [{ delta: { content: 'O' } }] }), ev({ choices: [{ delta: { content: 'i' }, finish_reason: 'stop' }] }), ev({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.01 } }), 'data: [DONE]\n\n'])));
    const trechos: string[] = [];
    const r = await p.passo(pedido({ aoTexto: (t) => trechos.push(t) }));
    expect(trechos).toEqual(['O', 'i']);
    expect(r).toMatchObject({ texto: 'Oi', chamadas: [], uso: { entrada: 5, saida: 2, custoUsd: 0.01 } });
    expect(buscar.mock.calls[0]![1]!.headers).toMatchObject({ authorization: 'Bearer sk-segredo-123456' });
  });
  it('monta chamadas em pedaços e devolve os campos extras no passo seguinte', async () => {
    const { p, buscar } = montar(() => new Response(corpo([
      ev({ choices: [{ delta: { reasoning_content: 'pen' } }] }), ev({ choices: [{ delta: { reasoning_content: 'sando' } }] }),
      ev({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'f', arguments: '{"x"' }, extra_content: { google: { thought_signature: 'zzz' } } }] } }] }),
      ev({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':1}' } }, { index: 1, id: 'b', function: { name: 'g', arguments: '' } }] }, finish_reason: 'tool_calls' }] }),
    ])));
    const r = await p.passo(pedido());
    expect(r.chamadas).toEqual([{ id: 'a', nome: 'f', args: { x: 1 } }, { id: 'b', nome: 'g', args: {} }]);
    await p.passo(pedido({ mensagens: [{ papel: 'usuario', texto: 'oi' }, { papel: 'assistente', texto: '', chamadas: r.chamadas, nativo: { provedor: 'x', dados: r.nativo } }, { papel: 'ferramentas', resultados: [{ id: 'a', nome: 'f', texto: 'ok', erro: false }] }] }));
    const enviado = JSON.parse(String(buscar.mock.calls[1]![1]!.body)) as { messages: Array<Record<string, unknown>> };
    expect(enviado.messages[2]).toMatchObject({ reasoning_content: 'pensando', tool_calls: [{ id: 'a', extra_content: { google: { thought_signature: 'zzz' } } }, { id: 'b' }] });
    expect(enviado.messages[3]).toEqual({ role: 'tool', tool_call_id: 'a', content: 'ok' });
  });
  it('separa chamadas quando o servidor não manda index', async () => {
    const { p } = montar(() => new Response(corpo([ev({ choices: [{ delta: { tool_calls: [{ id: 'a', function: { name: 'f', arguments: '{}' } }] } }] }), ev({ choices: [{ delta: { tool_calls: [{ id: 'b', function: { name: 'g', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] })])));
    expect((await p.passo(pedido())).chamadas.map((c) => c.nome)).toEqual(['f', 'g']);
  });
  it('argumento quebrado vira nulo, e resposta cortada vira erro', async () => {
    const quebrado = montar(() => new Response(corpo([ev({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'f', arguments: '{"x":' } }] }, finish_reason: 'tool_calls' }] })])));
    expect((await quebrado.p.passo(pedido())).chamadas[0]!.args).toBeNull();
    await expect(montar(() => new Response(corpo([ev({ choices: [{ delta: { content: 'meia res' } }] })]))).p.passo(pedido())).rejects.toMatchObject({ codigo: 'rede' });
  });
  it.each([[401, 'chave'], [402, 'credito'], [404, 'modelo'], [429, 'limite'], [503, 'servidor'], [400, 'config']])('erro %i vira %s, sem vazar a chave', async (status, codigo) => {
    const { p } = montar(() => new Response(JSON.stringify({ error: { message: 'Incorrect API key: sk-segredo-123456' } }), { status }));
    const e = await p.passo(pedido()).catch((x: unknown) => x as Error & { codigo: string });
    expect(e).toMatchObject({ codigo });
    expect((e as Error).message).not.toContain('segredo');
  });
  it('lista modelos', async () => {
    const { p } = montar(() => Response.json({ data: [{ id: 'models/b' }, { id: 'a' }, {}] }));
    expect(await p.listarModelos(new AbortController().signal)).toEqual(['a', 'b']);
  });
  it('NVIDIA: só lista modelo de conversa e nunca mostra a chave', async () => {
    const p = new ProvedorCompativel({ id: 'nvidia', url: 'https://integrate.api.nvidia.com/v1', chave: 'x', modelo: 'm', buscar: (async () => Response.json({ data: ['nvidia/nemotron-3-ultra', 'nvidia/nv-embedqa-e5-v5', 'nvidia/llama-3.1-nemoguard-8b-content-safety', 'moonshotai/kimi-k2.6', 'nvidia/llama-nemotron-rerank-1b', 'nvidia/nemotron-parse'].map((id) => ({ id })) })) as unknown as typeof fetch });
    expect(await p.listarModelos(new AbortController().signal)).toEqual(['moonshotai/kimi-k2.6', 'nvidia/nemotron-3-ultra']);
    expect(esconderChaves('chave nvapi-abcDEF123456_x ruim')).toBe('chave [chave] ruim');
  });
  it('esconde chaves mascaradas', () => expect(esconderChaves('chave sk-ab***************yz ruim')).toBe('chave [chave] ruim'));
});

describe('ferramentas por texto (agentes de linha de comando)', () => {
  it('segura o bloco de ação e mostra só a fala', () => {
    const falado: string[] = [];
    const s = new SeparadorDeAcoes((t) => falado.push(t));
    for (const c of 'Vou abrir.\n```acao\n{"nome":"abrir_site","args":{"site":"youtube"}}\n```') s.receber(c);
    const r = s.terminar();
    expect(falado.join('')).toBe('Vou abrir.\n');
    expect(r).toEqual({ texto: 'Vou abrir.', chamadas: [{ id: 'acao_0', nome: 'abrir_site', args: { site: 'youtube' } }] });
  });
  it('não engole bloco de código comum', () => {
    const falado: string[] = [];
    const s = new SeparadorDeAcoes((t) => falado.push(t));
    for (const c of 'a ```js\nx\n```') s.receber(c);
    expect(s.terminar().chamadas).toEqual([]);
    expect(falado.join('')).toBe('a ```js\nx\n```');
  });
  it('JSON ruim vira chamada inválida', () => {
    const s = new SeparadorDeAcoes(() => {});
    s.receber('```acao\n{nome}\n```');
    expect(s.terminar().chamadas).toEqual([{ id: 'acao_0', nome: 'desconhecida', args: null }]);
  });
  it('ação sem a cerca também vale, e o JSON não aparece na conversa', () => {
    for (const cru of ['{"nome":"rodar_rotina","args":{"nome":"modo live"}}', '```json\n{"nome":"rodar_rotina","args":{"nome":"modo live"}}\n```', '{ "nome": "rodar_rotina",\n  "args": { "nome": "modo live" } }\n']) {
      const falado: string[] = [];
      const s = new SeparadorDeAcoes((t) => falado.push(t), ['rodar_rotina']);
      for (const c of `Vou rodar.\n${cru}`) s.receber(c);
      expect(s.terminar(), cru).toEqual({ texto: 'Vou rodar.', chamadas: [{ id: 'acao_0', nome: 'rodar_rotina', args: { nome: 'modo live' } }] });
      expect(falado.join('').trim(), cru).toBe('Vou rodar.');
    }
  });
  it.each([
    'Um exemplo:\n{"nome":"Ana","idade":30}', 'Assim:\n{"nome":"rodar_rotina","args":{}}\nE pronto.', '{"nome":"rodar_rotina","outro":1}', 'Na linha {"nome":"rodar_rotina","args":{}}', '```json\n{"a":1}\n```', 'fim com quebra\n',
  ])('JSON que é só texto continua na conversa: %j', (cru) => {
    const falado: string[] = [];
    const s = new SeparadorDeAcoes((t) => falado.push(t), ['rodar_rotina']);
    for (const c of cru) s.receber(c);
    expect(s.terminar()).toEqual({ texto: cru.trim(), chamadas: [] });
    expect(falado.join('')).toBe(cru);
  });
  it('monta a conversa e a explicação', () => {
    expect(explicarFerramentas([])).toBe('');
    expect(montarConversa([{ papel: 'usuario', texto: 'oi' }])).toContain('<pessoa>\noi\n</pessoa>');
  });
});

describe('configuração', () => {
  it('só aceita http dentro de casa', () => {
    expect(urlSegura('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1');
    expect(urlSegura('http://192.168.0.5:8000')).toBe('http://192.168.0.5:8000');
    expect(urlSegura('https://api.site.com/v1')).toBe('https://api.site.com/v1');
    for (const u of ['http://api.site.com/v1', 'http://localhost.evil.com', 'file:///c:/x', 'https://u:s@a.com', 'nada']) expect(urlSegura(u)).toBeNull();
  });
  it('ignora valores desconhecidos e não troca endereço fixo', () => {
    const c = juntarConfig(configPadrao(), { nome: '<b>Zé</b>', tema: 'rosa', cerebro: 'hacker', reserva: ['ollama', 'x'], provedores: { openai: { url: 'https://evil.com', modelo: 'gpt' }, nada: {} }, voz: { velocidade: 99 }, __proto__: { a: 1 } });
    expect(c).toMatchObject({ nome: 'bZéb', tema: 'verde', cerebro: 'comandos', reserva: ['ollama'], voz: { velocidade: 1.8 } });
    expect(c.provedores).toEqual({ openai: { url: 'https://api.openai.com/v1', modelo: 'gpt' } });
  });
  it('catálogo sem repetidos e com endereços válidos', () => {
    expect(new Set(CATALOGO.map((p) => p.id)).size).toBe(CATALOGO.length);
    for (const p of CATALOGO) if (p.url) expect(urlSegura(p.url)).toBe(p.url);
  });
});
