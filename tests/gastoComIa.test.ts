import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { interpretarCaderno } from '../nucleo/cadernos';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { ContaDasIas, emDolar, falarGasto, GASTO, gastoDoDisco, interpretarGasto, lerMudancaDoGasto, lerPrecos, LISTA_DE_PRECOS, precoDe, quantoCusta, type ConfigGasto } from '../nucleo/gastoComIa';
import { interpretar } from '../nucleo/intencoes';
import { ProvedorCompativel } from '../nucleo/provedores/compativel';
import type { Provedor, Uso } from '../nucleo/provedores/tipos';
import type { DoServidor } from '../nucleo/protocolo';
import { esperaDe } from '../nucleo/sozinho';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';

const nome = (id: string) => ({ anthropic: 'Claude (API)', 'claude-code': 'Claude Code', gemini: 'Gemini', groq: 'Groq', ollama: 'Ollama' })[id] ?? id;
// O formato é o da lista pública, com valores de exemplo.
const LISTA = { data: [
  { id: 'anthropic/claude-opus-5.6', pricing: { prompt: '0.000004', completion: '0.00002', input_cache_read: '0.0000002', input_cache_write: '0.000005', web_search: '0.01' } },
  { id: 'anthropic/claude-opus-5.6:batch', pricing: { prompt: '0.000002', completion: '0.00001' } },
  { id: 'google/gemini-9-flash', pricing: { prompt: '0.0000003', completion: '0.0000012' } },
  { id: 'deepseek/deepseek-v9-1214', pricing: { prompt: '0.00000015', completion: '0.0000006' } },
  { id: 'outra/coisa', pricing: { prompt: '1', completion: '1' } }, { id: 'openai/sem-preco', pricing: { prompt: '-1', completion: '-1' } }, { id: 7 }, null,
] };
const milhao = (entrada: number, saida: number, extra: Partial<Uso> = {}): Uso => ({ entrada: entrada * 1e6, saida: saida * 1e6, ...extra });

function montar(cfg: Partial<ConfigGasto> = {}, buscar = vi.fn(async () => Response.json(LISTA))) {
  const o = { cfg: { ...structuredClone(GASTO), ...cfg } as ConfigGasto, hora: new Date(2027, 0, 20, 12), avisos: [] as Array<[string, boolean]> };
  const nova = () => new ContaDasIas({ config: () => o.cfg, nome, mudou: () => undefined, avisar: (t, f) => o.avisos.push([t, f]), buscar, agora: () => o.hora });
  return { o, c: nova(), nova, buscar };
}

describe('preços', () => {
  it('lê a lista, e só de quem faz o modelo', () => {
    const t = lerPrecos(LISTA)!;
    expect(Object.keys(t)).toEqual(['anthropic/claude-opus-5-6', 'google/gemini-9-flash', 'deepseek/deepseek-v9-1214']);
    expect(t['anthropic/claude-opus-5-6']).toEqual({ entrada: 4, saida: 20, lido: 0.2, guardado: 5 });
    for (const ruim of [null, {}, { data: [] }, { data: 'x' }, []]) expect(lerPrecos(ruim)).toBeNull();
  });

  it.each([['anthropic', 'claude-opus-5-6', 4], ['gemini', 'models/gemini-9-flash', 0.3], ['deepseek', 'deepseek-v9', 0.15], ['openrouter', 'google/gemini-9-flash', 0.3], ['groq', 'gemini-9-flash', undefined], ['anthropic', 'claude-opus-4', undefined], ['anthropic', '', undefined]])('%s %s', (p, m, entrada) => {
    expect(precoDe(p, m, GASTO, lerPrecos(LISTA)!)?.preco.entrada).toBe(entrada);
  });

  it('o que a IA já tinha na memória dela custa o preço de lá, e o preço da pessoa vale mais que a tabela', () => {
    const p = lerPrecos(LISTA)!['anthropic/claude-opus-5-6']!;
    expect(quantoCusta(milhao(1, 1, { lido: 800_000, guardado: 100_000 }), p)).toBeCloseTo(0.4 + 0.16 + 0.5 + 20);
    expect(quantoCusta(milhao(1, 0), { entrada: 3, saida: 9 })).toBe(3);
    expect(precoDe('groq', 'x', { ...GASTO, precos: { 'groq/x': { entrada: 1, saida: 2 } } }, {})).toEqual({ preco: { entrada: 1, saida: 2 }, dito: true });
  });
});

describe('a conta', () => {
  it('soma por IA e por dia, e busca os preços uma vez só', async () => {
    const { o, c, nova, buscar } = montar();
    c.anotar('anthropic', 'claude-opus-5-6', milhao(0.1, 0.01));
    await c.verPrecos();
    o.hora = new Date(2027, 0, 21, 9);
    c.anotar('anthropic', 'claude-opus-5-6', milhao(0.1, 0.01));
    c.anotar('openrouter', 'a/b', milhao(0.2, 0.1, { custoUsd: 0.25 }));
    c.anotar('claude-code', '', milhao(3, 0.1, { custoUsd: 7 }));
    c.anotar('ollama', 'q', milhao(9, 1));
    c.anotar('groq', 'z', milhao(0.5, 0.1));
    await c.verPrecos();
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar.mock.calls[0]).toEqual([LISTA_DE_PRECOS, expect.any(AbortSignal)]);
    const r = c.resumo();
    expect(r.total).toBeCloseTo(1.2 + 0.25);
    expect([r.dias.length, r.dias[19], r.dias[20]].map((x) => Number(x!.toFixed(2)))).toEqual([21, 0.6, 0.85]);
    expect(r.ias.map((x) => [x.provedor, x.jeito, Number(x.usd.toFixed(2)), x.pedidos])).toEqual([['anthropic', 'estimado', 1.2, 2], ['openrouter', 'cobrado', 0.25, 1], ['ollama', 'local', 0, 1], ['claude-code', 'assinatura', 7, 1], ['groq', 'sem-preco', 0, 1]]);
    expect(r.desde).toBe('2027-01-20');
    // Fecha e abre: nada se perde, e nada do que foi dito está no arquivo.
    const outra = nova();
    outra.abrir(c.paraGuardar());
    expect(outra.resumo()).toEqual(r);
    for (const lixo of ['', '{', '[]', '{"linhas":[{"dia":"x"},null,{"dia":"2027-01-01","provedor":"nao-existe","modelo":""}]}']) { const x = nova(); x.abrir(lixo); expect(x.resumo().ias).toEqual([]); }
  });

  it('o mês passado vira um número, e o que é velho demais sai', () => {
    const { o, c } = montar();
    o.hora = new Date(2025, 10, 3); c.anotar('openrouter', 'a/b', milhao(0.1, 0, { custoUsd: 9 }));
    for (const d of [3, 4, 5]) { o.hora = new Date(2026, 9, d); c.anotar('openrouter', 'a/b', milhao(0.1, 0, { custoUsd: 1 })); }
    o.hora = new Date(2026, 11, 31); c.anotar('openrouter', 'a/b', milhao(0.1, 0, { custoUsd: 2 }));
    o.hora = new Date(2027, 0, 20); c.anotar('openrouter', 'a/b', milhao(0.1, 0, { custoUsd: 3 }));
    expect(c.resumo()).toMatchObject({ total: 3, passado: 2 });
    expect(c.resumo().desde).toBeUndefined();
    const { linhas } = JSON.parse(c.paraGuardar()) as { linhas: Array<{ dia: string; cobrado: number; pedidos: number }> };
    expect(linhas.map((l) => [l.dia, l.cobrado, l.pedidos])).toEqual([['2026-10-01', 3, 3], ['2026-12-31', 2, 1], ['2027-01-20', 3, 1]]);
  });

  it('sem internet fica sem o preço, e tenta de novo depois de uma hora', async () => {
    const { o, c, buscar } = montar({}, vi.fn(async () => { throw new Error('sem rede'); }));
    c.anotar('anthropic', 'claude-opus-5-6', milhao(1, 0));
    await c.verPrecos(); await c.verPrecos();
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(c.resumo().ias[0]!.jeito).toBe('sem-preco');
    o.hora = new Date(+o.hora + 3_700_000);
    await c.verPrecos();
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it('só com IA local ou assinatura, nem olha a lista', async () => {
    const { c, buscar } = montar();
    c.anotar('ollama', 'q', milhao(1, 1)); c.anotar('claude-code', 'opus', milhao(1, 1, { custoUsd: 1 })); c.anotar('openrouter', 'a/b', milhao(1, 1, { custoUsd: 1 }));
    await c.verPrecos();
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('o teto', () => {
  const gastar = (c: ContaDasIas, usd: number, id = 'openrouter') => c.anotar(id, 'a/b', milhao(0.01, 0, { custoUsd: usd }));

  it('avisa uma vez perto e uma vez no fim, e começa de novo no outro mês', () => {
    const { o, c, nova } = montar({ teto: 10 });
    gastar(c, 7); expect(o.avisos).toEqual([]);
    gastar(c, 1.5); gastar(c, 0.5);
    expect(o.avisos).toEqual([['O gasto com IA já passou de 85% do teto de US$ 10,00 deste mês.', false]]);
    const d = nova(); d.abrir(c.paraGuardar());
    gastar(d, 0.5); expect(o.avisos).toHaveLength(1);
    gastar(d, 1); gastar(d, 1);
    expect(o.avisos).toHaveLength(2);
    expect(o.avisos[1]).toEqual([expect.stringContaining('chegou no teto de US$ 10,00'), true]);
    o.hora = new Date(2027, 1, 2); gastar(d, 9);
    expect(o.avisos).toHaveLength(3);
    // Subiu o teto e chegou perto de novo: avisa outra vez.
    o.cfg = { ...o.cfg, teto: 20 }; d.conferirTeto(); expect(o.avisos).toHaveLength(3);
    gastar(d, 8); expect(o.avisos).toHaveLength(4);
  });

  it('segura o que ele começa sozinho com a IA que cobra, e não com a local nem com a assinatura', () => {
    const { o, c } = montar({ teto: 5 });
    gastar(c, 5);
    expect(c.noTeto('openrouter')).toEqual({ texto: 'Cheguei no teto de US$ 5,00 com IA neste mês.', volta: new Date(2027, 1, 1).toISOString() });
    expect(c.noTeto('anthropic')).not.toBeNull();
    // Onde depende da conta, e nada foi cobrado, não segura.
    for (const id of ['ollama', 'claude-code', 'codex', 'groq', 'nvidia']) expect(c.noTeto(id)).toBeNull();
    expect(esperaDe({ teto: 1 }, [], { id: 'openrouter', nome: 'OpenRouter' }, o.hora, c.noTeto('openrouter'))).toEqual({ por: 'gasto', texto: 'Cheguei no teto de US$ 5,00 com IA neste mês. Volto dia 1º.', volta: new Date(2027, 1, 1).toISOString() });
    o.cfg = { ...o.cfg, gratis: ['openrouter'] };
    expect([c.noTeto('openrouter'), c.resumo().total]).toEqual([null, 0]);
  });

  it('conta cada ida à IA, e com a trava ligada a paga nem é chamada', async () => {
    const { o, c } = montar({ teto: 1 });
    const passo = vi.fn(async () => ({ texto: 'oi', chamadas: [], uso: { entrada: 10, saida: 5, custoUsd: 0.6 } }));
    const p = c.envolver({ id: 'openrouter', passo, listarModelos: async () => [] } as Provedor, 'a/b'), pedido = {} as Parameters<Provedor['passo']>[0];
    await p.passo(pedido); await p.passo(pedido); await p.passo(pedido);
    expect(c.resumo().ias[0]).toMatchObject({ provedor: 'openrouter', modelo: 'a/b', pedidos: 3 });
    o.cfg = { ...o.cfg, travar: true };
    await expect(p.passo(pedido)).rejects.toMatchObject({ codigo: 'credito', tentaReserva: true, message: expect.stringContaining('teto de US$ 1,00') });
    expect(passo).toHaveBeenCalledTimes(3);
    const local = c.envolver({ id: 'ollama', passo, listarModelos: async () => [] } as Provedor, 'q');
    await local.passo(pedido);
    expect(passo).toHaveBeenCalledTimes(4);
  });
});

it('o que já estava na memória da IA vem separado, como cada serviço conta', async () => {
  const servir = async (usage: object): Promise<Uso | undefined> => {
    const s = createServer((_q, r) => { r.setHeader('content-type', 'text/event-stream'); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'oi' }, finish_reason: 'stop' }], usage })}\n\ndata: [DONE]\n\n`); });
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
    try { return (await new ProvedorCompativel({ id: 'openai', url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, modelo: 'x' }).passo({ sistema: '', mensagens: [{ papel: 'usuario', texto: 'oi' }], ferramentas: [], sinal: AbortSignal.timeout(5000), aoTexto: () => undefined })).uso; } finally { s.close(); }
  };
  expect(await servir({ prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 80 } })).toEqual({ entrada: 100, saida: 5, lido: 80 });
  expect(await servir({ prompt_tokens: 100, completion_tokens: 5, prompt_cache_hit_tokens: 60 })).toEqual({ entrada: 100, saida: 5, lido: 60 });
  expect(await servir({ prompt_tokens: 100, completion_tokens: 5 })).toEqual({ entrada: 100, saida: 5 });
});

describe('falando', () => {
  it.each(['quanto gastei com IA esse mês?', 'Quanto eu já gastei com as IAs?', 'quanto a IA custou', '/gasto', 'qual o gasto com IA', 'quanto estou gastando de API', 'quanto gastei de tokens esse mês', 'gasto com IA', 'me mostra quanto gastei com inteligência artificial'])('%s', (f) => {
    expect(interpretar(f, new Date())).toEqual({ acao: 'ver_limites', args: { gasto: true } });
    expect(interpretarCaderno(f, [])).toBeNull();
  });

  it.each(['quanto gastei esse mês?', 'quanto gastei no mercado', 'gastei 50 reais com a IA', 'quanto gastei nesta conversa', 'quanto falta do meu limite?', 'quanto custa a API da OpenAI?', 'teto de 500 reais no mercado', 'o gemini é pago?', 'qual ia é melhor', 'limite de gastos 2000 por mês', 'como funciona o limite de uma api paga'])('não pega "%s"', (f) => {
    expect(interpretarGasto(f)).toBeNull();
  });

  const c: ConfigGasto = structuredClone(GASTO);
  it.each<[string, Partial<ConfigGasto>]>([
    ['teto de 10 dólares por mês com IA', { teto: 10 }], ['limita o gasto da IA a 12,50 dólares', { teto: 12.5 }], ['não gasta mais de US$ 1.500 por mês com IA', { teto: 1500 }], ['tira o teto de gasto da IA', { teto: 0 }],
    ['para a IA paga no teto', { travar: true }], ['não trava a IA no teto', { travar: false }], ['a minha chave do Gemini é grátis', { gratis: ['gemini'] }], ['a chave da groq é gratuita', { gratis: ['groq'] }],
  ])('%s', (f, m) => {
    expect(interpretarGasto(f)).toEqual({ acao: 'ajustar', args: { opcao: 'gasto_ia', valor: f } });
    expect(lerMudancaDoGasto(f, c, nome)).toMatchObject({ m });
  });

  it('o que não dá, ele explica', () => {
    expect(lerMudancaDoGasto('teto de 50 reais', c, nome)).toMatchObject({ erro: expect.stringContaining('em dólar') });
    expect(lerMudancaDoGasto('50000 dólares', c, nome)).toMatchObject({ erro: expect.any(String) });
    expect(lerMudancaDoGasto('a chave é grátis', c, nome)).toMatchObject({ erro: expect.stringContaining('de qual IA') });
    expect(lerMudancaDoGasto('azul', c, nome)).toBeNull();
    expect(lerMudancaDoGasto('gemini é pago', { ...c, gratis: ['gemini', 'groq'] }, nome)).toMatchObject({ m: { gratis: ['groq'] } });
  });

  it('a resposta diz o total, cada IA e o que não sabe', async () => {
    const { c: conta, o } = montar({ teto: 10 });
    expect(falarGasto(conta.resumo(), o.cfg, nome).texto).toBe('Ainda não usei nenhuma IA neste mês.');
    conta.anotar('anthropic', 'claude-opus-5-6', milhao(0.5, 0.05)); conta.anotar('claude-code', '', milhao(2, 0.1, { custoUsd: 4.5 })); conta.anotar('groq', 'z', milhao(0.02, 0.001)); conta.anotar('ollama', 'q', milhao(0.001, 0));
    await conta.verPrecos();
    const r = falarGasto(conta.resumo(), o.cfg, nome);
    expect(r.texto.split('\n')).toEqual([
      'Em janeiro, as IAs cobradas por uso somam US$ 3,00, pela tabela de preços. É 30% do teto de US$ 10,00.',
      '- Claude (API): US$ 3,00. 1 vez, 550 mil tokens.', '- Claude Code: sem cobrança por uso. Na API, sairia por US$ 4,50. 1 vez, 2,1 milhões de tokens.', '- Groq: não sei o preço. 1 vez, 21 mil tokens.', '- Ollama: roda aqui, sem custo. 1 vez, 1 mil tokens.',
      'Conto desde o dia 20. Dá para escrever o preço que falta em Configurações, Cérebro.',
    ]);
    expect(r.fala).not.toContain('\n');
    expect([emDolar(0), emDolar(0.004), emDolar(1234.5)]).toEqual(['US$ 0,00', 'menos de US$ 0,01', 'US$ 1.234,50']);
  });
});

it('a configuração só aceita o que faz sentido', () => {
  const antes = { ...structuredClone(GASTO), teto: 5 };
  expect(gastoDoDisco({ teto: -1, travar: 'sim', gratis: ['gemini', 'ollama', 'x', 3, 'gemini'], precos: { 'groq/a': { entrada: 1, saida: 2, x: 3 }, 'ollama/b': { entrada: 1, saida: 1 }, 'groq/c': { entrada: -1, saida: 1 } } }, antes)).toEqual({ teto: 5, travar: false, gratis: ['gemini'], precos: { 'groq/a': { entrada: 1, saida: 2 } } });
  expect(juntarConfig(configPadrao(), { gasto: { teto: 20 } }).gasto).toEqual({ ...GASTO, teto: 20 });
  expect(juntarConfig(configPadrao(), {}).gasto).toEqual(GASTO);
});

it('no aplicativo inteiro: conta a conversa, para no teto e lembra ao abrir de novo', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-gasto-'));
  let pedidos = 0;
  const api = createServer((q, r) => {
    q.resume();
    if (!q.url?.endsWith('/chat/completions')) { r.statusCode = 404; return void r.end(); }
    pedidos++; r.setHeader('content-type', 'text/event-stream');
    r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Resposta ${pedidos}.` }, finish_reason: 'stop' }], usage: { prompt_tokens: 2000, completion_tokens: 100, cost: 0.6 } })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}/v1`;
  const abrir = async () => {
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { primeiraVez: false, cerebro: 'personalizado', provedores: { personalizado: { url, modelo: 'm1' } } }); });
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], lugares: new Lugares(pasta, [], false), precos: async () => Response.json(LISTA) });
    const porta = await app.iniciar(0), veio: DoServidor[] = [];
    const tela = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    tela.on('message', (d) => { veio.push(JSON.parse(String(d)) as DoServidor); });
    await new Promise<void>((ok, falha) => { tela.on('open', () => ok()); tela.on('error', falha); });
    const mandar = (m: object) => tela.send(JSON.stringify(m)); mandar({ tipo: 'entrar', token: 't' });
    const gasto = () => veio.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.gasto] : [])).at(-1);
    const respostas = () => veio.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : []));
    const falar = async (texto: string) => { const antes = respostas().length; mandar({ tipo: 'falar', id: crypto.randomUUID(), texto }); await vi.waitFor(() => expect(respostas().length).toBe(antes + 1)); return respostas().at(-1)!; };
    return { veio, mandar, gasto, falar, fechar: async () => { tela.close(); await app.fechar(); } };
  };
  let a = await abrir();
  try {
    a.mandar({ tipo: 'configurar', config: { gasto: { teto: 1, travar: true } } });
    expect(await a.falar('por que o céu é azul?')).toBe('Resposta 1.');
    await vi.waitFor(() => expect(a.gasto()).toMatchObject({ total: 0.6, ias: [{ provedor: 'personalizado', modelo: 'm1', pedidos: 1, jeito: 'cobrado' }] }));
    expect(await a.falar('e o mar?')).toBe('Resposta 2.');
    await vi.waitFor(() => expect(a.veio.some((m) => m.tipo === 'aviso' && /chegou no teto de US\$ 1,00/.test(m.texto))).toBe(true));
    expect(await a.falar('e a grama?')).toMatch(/teto de US\$ 1,00 por mês/);
    expect(pedidos).toBe(2);
    await a.fechar();
    expect(existsSync(join(pasta, 'gasto.json'))).toBe(true);
    expect(readFileSync(join(pasta, 'gasto.json'), 'utf8')).not.toMatch(/azul|grama/);
    a = await abrir();
    await vi.waitFor(() => expect(a.gasto()).toMatchObject({ total: 1.2, ias: [{ pedidos: 2 }] }));
    expect(await a.falar('quanto gastei com IA esse mês?')).toMatch(/US\$ 1,20.*120% do teto/);
    expect(a.veio.some((m) => m.tipo === 'aviso' && /teto/.test(m.texto))).toBe(false);
    expect(await a.falar('teto de 5 dólares por mês com IA')).toMatch(/US\$ 5,00/);
    expect(await a.falar('e a neve?')).toBe('Resposta 3.');
  } finally { await a.fechar(); api.close(); await vi.waitFor(() => rm(pasta, { recursive: true, force: true }), 5000); }
}, 40_000);
