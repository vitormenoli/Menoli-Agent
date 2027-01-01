import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { ferramentaDaLive } from '../nucleo/ferramentas/live';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { LIVE, perguntaNaTela, type ConfigDaLive } from '../nucleo/live';
import type { Provedor } from '../nucleo/provedores/tipos';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { LiveDoYoutube, ritmo } from '../servidor/live';
import { Lugares } from '../servidor/lugares';

const LINK = 'https://www.youtube.com/live/abcdefghijk';
const CHAVE = 'chave-de-teste';
let n = 0;
const item = (texto: string, autor: string) => ({ id: `m${++n}`, snippet: { type: 'textMessageEvent', authorChannelId: autor, publishedAt: '2027-01-01T15:00:00Z', textMessageDetails: { messageText: texto } }, authorDetails: { channelId: autor, displayName: autor } });
const CANAL = 'UCabcdefghijklmnopqrstuv';
const VIDEO = { items: [{ snippet: { title: 'Criando um agente ao vivo', channelTitle: 'Vitor Menoli', channelId: CANAL, liveBroadcastContent: 'live' }, liveStreamingDetails: { activeLiveChatId: 'CHAT1', concurrentViewers: '42' } }] };
const erro = (status: number, reason: string, message = '') => new Response(JSON.stringify({ error: { code: status, message, errors: [{ reason }] } }), { status });

function montar(o: { busca?: () => unknown; video?: () => unknown; chat?: Array<() => unknown>; chave?: string | null } = {}) {
  const pedidos: Array<{ url: URL; chave: string | null }> = [], avisos: string[] = [], chat = [...(o.chat ?? [])];
  const buscar = (async (u: string | URL, init?: RequestInit) => {
    const url = new URL(String(u));
    pedidos.push({ url, chave: new Headers(init?.headers).get('x-goog-api-key') });
    const r = url.pathname.endsWith('/search') ? (o.busca ?? (() => ({ items: [{ id: { videoId: 'abcdefghijk' } }] })))() : url.pathname.endsWith('/videos') ? (o.video ?? (() => VIDEO))() : (chat.length > 1 ? chat.shift()! : chat[0] ?? (() => ({ items: [], nextPageToken: 'x' })))();
    if (r instanceof Error) throw r;
    return r instanceof Response ? r : new Response(JSON.stringify(r));
  }) as typeof fetch;
  const mudou = vi.fn();
  const live = new LiveDoYoutube({ chave: () => (o.chave === null ? undefined : CHAVE), nomes: () => ['Menoli'], mudou, aviso: (t) => avisos.push(t), buscar });
  return { live, pedidos, avisos, mudou };
}

afterEach(() => vi.useRealTimers());

describe('ler o chat pela API do YouTube', () => {
  it('entra, lê o que já estava lá e segue de onde parou, com a chave só no cabeçalho', async () => {
    vi.useFakeTimers();
    const { live, pedidos } = montar({ chat: [() => ({ items: [item('roda no mac?', 'ana'), item('top', 'bia')], nextPageToken: 'P2', pollingIntervalMillis: 3000 }), () => ({ items: [item('Vitor, roda no mac?', 'caio')], nextPageToken: 'P3', pollingIntervalMillis: 20_000 })] });
    await live.entrar(LINK);
    expect(live.estado()).toMatchObject({ video: 'abcdefghijk', titulo: 'Criando um agente ao vivo', etapa: 'lendo', assistindo: 42, mensagens: 2, pessoas: 2, perguntas: [{ texto: 'roda no mac?', vezes: 1 }] });
    await vi.advanceTimersByTimeAsync(7_900);
    expect(pedidos).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(pedidos).toHaveLength(3);
    expect(pedidos[2]!.url.searchParams.get('pageToken')).toBe('P2');
    expect(live.estado()!.perguntas).toMatchObject([{ vezes: 2, quem: ['ana', 'caio'] }]);
    // O YouTube pediu para esperar mais: ele manda.
    await vi.advanceTimersByTimeAsync(19_000);
    expect(pedidos).toHaveLength(3);
    for (const p of pedidos) { expect(p.chave).toBe(CHAVE); expect(p.url.href).not.toContain(CHAVE); expect(p.url.origin).toBe('https://www.googleapis.com'); }
    live.sair();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(pedidos).toHaveLength(3);
    expect(live.estado()).toBeNull();
  });
  it('a live de seis horas cabe no limite gratuito', () => {
    let pontos = 0, ms = 0;
    for (let i = 0; pontos < 9_900; i++) { ms += ritmo(pontos); pontos += 5 + (i % 12 === 0 ? 1 : 0); }
    expect(ms / 3_600_000).toBeGreaterThan(6);
  });
  it.each<[string, Parameters<typeof montar>[0], RegExp]>([
    ['chave errada', { video: () => erro(400, 'badRequest', `API key not valid: ${CHAVE}`) }, /não aceitou a chave/],
    ['API desligada', { video: () => erro(403, 'accessNotConfigured') }, /não está ativada/],
    ['chave restrita', { video: () => new Response(JSON.stringify({ error: { details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] } }), { status: 403 }) }, /restrita/],
    ['sem cota', { video: () => erro(403, 'quotaExceeded') }, /acabou por hoje/],
    ['vídeo privado', { video: () => ({ items: [] }) }, /Não achei essa live/],
    ['não é live', { video: () => ({ items: [{ snippet: { title: 'x', liveBroadcastContent: 'none' } }] }) }, /não é uma live/],
    ['já acabou', { video: () => ({ items: [{ snippet: { title: 'x', liveBroadcastContent: 'none' }, liveStreamingDetails: { actualEndTime: '2027-01-01T00:00:00Z' } }] }) }, /já acabou/],
    ['chat desligado', { video: () => ({ items: [{ snippet: { title: 'x', liveBroadcastContent: 'live' }, liveStreamingDetails: {} }] }) }, /chat dessa live está desligado/],
    ['chat fechado', { chat: [() => erro(403, 'liveChatDisabled')] }, /chat dessa live está desligado/],
    ['sem internet', { video: () => new TypeError('fetch failed') }, /Confira a internet/],
    ['sem chave', { chave: null }, /Falta a chave/],
  ])('%s: diz o que fazer e não fica nada aberto', async (_n, o, texto) => {
    const { live } = montar(o), e = await live.entrar(LINK).then(() => null, (x: unknown) => x as Error);
    expect(e).toBeInstanceOf(ErroFerramenta);
    expect(e!.message).toMatch(texto);
    expect(e!.message).not.toContain(CHAVE);
    expect(live.ligada).toBe(false);
  });
  it('um endereço que não é do YouTube nem chega a sair', async () => { const { live, pedidos } = montar(); await expect(live.entrar('https://exemplo.com/live/abcdefghijk')).rejects.toThrow(/não é de uma live/); expect(pedidos).toEqual([]); });
  it('uma falha passa sozinha; duas aparecem na tela; e volta quando o YouTube volta', async () => {
    vi.useFakeTimers();
    const cai = () => new Response('', { status: 503 }), { live } = montar({ chat: [() => ({ items: [item('roda no mac?', 'ana')], nextPageToken: 'P2' }), cai, cai, () => ({ items: [], nextPageToken: 'P3' })] });
    await live.entrar(LINK);
    await vi.advanceTimersByTimeAsync(8_100);
    expect(live.estado()!.etapa).toBe('lendo');
    await vi.advanceTimersByTimeAsync(10_100);
    expect(live.estado()).toMatchObject({ etapa: 'sem_sinal', mensagens: 1 });
    await vi.advanceTimersByTimeAsync(20_100);
    expect(live.estado()).toMatchObject({ etapa: 'lendo', mensagens: 1 });
    expect(live.estado()!.erro).toBeUndefined();
    live.sair();
  });
  it('a live acaba: avisa uma vez, para de pedir e as perguntas ficam', async () => {
    vi.useFakeTimers();
    const { live, pedidos, avisos } = montar({ chat: [() => ({ items: [item('roda no mac?', 'ana')], nextPageToken: 'P2' }), () => ({ items: [], offlineAt: '2027-01-01T18:00:00Z' })] });
    await live.entrar(LINK);
    await vi.advanceTimersByTimeAsync(8_100);
    expect(live.estado()).toMatchObject({ etapa: 'acabou', perguntas: [{ texto: 'roda no mac?' }] });
    expect(avisos).toEqual([expect.stringContaining('A live acabou. Foram 1 mensagem de 1 pessoa.')]);
    const quantos = pedidos.length;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(pedidos).toHaveLength(quantos);
    expect(live.lendo).toBe(false);
  });
  it('a cota acaba no meio: para, diz o motivo e guarda o que leu', async () => {
    vi.useFakeTimers();
    const { live, avisos } = montar({ chat: [() => ({ items: [item('roda no mac?', 'ana')], nextPageToken: 'P2' }), () => erro(403, 'quotaExceeded')] });
    await live.entrar(LINK);
    await vi.advanceTimersByTimeAsync(8_100);
    expect(live.estado()).toMatchObject({ etapa: 'acabou', erro: expect.stringContaining('por hoje'), mensagens: 1 });
    expect(avisos).toHaveLength(1);
  });
});

describe('achar a minha live', () => {
  const MEU = { id: CANAL, nome: 'Vitor Menoli' };
  it('sem live no ar, explica o que fazer', async () => {
    const { live } = montar({ busca: () => ({}) });
    await expect(live.entrarNoCanal(MEU, new AbortController().signal)).rejects.toThrow(/Não achei nenhuma live pública no ar em Vitor Menoli/);
    expect(live.estado()).toBeNull();
  });
  it('a chave recusada na busca vira uma frase que dá para resolver', async () => {
    const { live } = montar({ busca: () => erro(403, 'quotaExceeded') });
    await expect(live.entrarNoCanal(MEU, new AbortController().signal)).rejects.toThrow(ErroFerramenta);
  });
});

describe('a ferramenta', () => {
  const ctx = (mais: Partial<Contexto> = {}): Contexto => ({ agora: () => new Date(), sinal: new AbortController().signal, origem: 'comando', pedido: '', conversa: 1, ...mais }) as Contexto;
  async function pronta(ia: Provedor | null = null, chave = true, noPc = true) {
    const { live, pedidos } = montar({ chat: [() => ({ items: [item('roda no mac?', 'ana'), item('vc usa qual modelo?', 'bia'), item('roda no mac?', 'caio')], nextPageToken: 'P' })] }), mostrar = vi.fn();
    let config: ConfigDaLive = LIVE;
    const guardar = vi.fn((m: Partial<ConfigDaLive>) => { config = { ...config, ...m }; });
    const f = ferramentaDaLive({ canal: () => live.deQuem, entrarNoMeu: (s) => live.entrarNoCanal(config.canal!, s), config: () => config, guardar, porCima: () => noPc, chat: () => live.chat, titulo: () => live.assunto, entrar: (l, s) => live.entrar(l, s), sair: () => live.sair(), temChave: () => chave, ia: () => ia && { ia, max: 7000 }, quem: () => ({ nome: 'Menoli', dono: live.dono }), mostrar, mudou: () => undefined });
    return { live, mostrar, guardar, pedidos, usar: (args: Record<string, string | number>, c = ctx()) => Promise.resolve(f.executar(args, c)) };
  }
  it('entra, lê a próxima, responde e sai', async () => {
    const ia = { passo: async () => ({ texto: 'Roda sim, no Mac com Apple Silicon.', pedidos: [] }) } as unknown as Provedor, { usar, live, mostrar } = await pronta(ia);
    expect(await usar({ fazer: 'entrar', link: LINK })).toMatchObject({ texto: 'Entrei na live. Já são 2 perguntas no chat. Diga "próxima pergunta" quando quiser.', externo: true });
    expect(mostrar).toHaveBeenCalled();
    expect(await usar({ fazer: 'proxima' })).toMatchObject({ texto: 'ana e mais 1 pessoa perguntaram: roda no mac?', externo: true });
    expect(live.estado()!.atual).toBe(1);
    expect(await usar({ fazer: 'responder' })).toMatchObject({ fala: 'ana e mais 1 pessoa perguntaram: roda no mac? Roda sim, no Mac com Apple Silicon.', externo: true });
    expect(live.chat!.abertas().map((q) => q.n)).toEqual([2]);
    expect(await usar({ fazer: 'proxima' })).toMatchObject({ texto: 'bia perguntou: você usa qual modelo?' });
    expect((await usar({ fazer: 'proxima' })).texto).toBe('Acabaram as perguntas do chat por enquanto.');
    expect((await usar({ fazer: 'sair' })).texto).toBe('Saí da live. Foram 3 mensagens de 3 pessoas.');
    await expect(usar({ fazer: 'perguntas' })).rejects.toThrow(/Não estou em nenhuma live/);
  });
  it('sem IA, conta o chat do mesmo jeito e diz o que falta para responder', async () => {
    const { usar, live } = await pronta();
    await usar({ fazer: 'entrar', link: LINK });
    expect((await usar({ fazer: 'resumo' })).texto).toBe('3 mensagens de 3 pessoas.\n\nO que mais perguntaram:\n1. roda no mac? (2 pessoas)');
    await expect(usar({ fazer: 'responder' })).rejects.toThrow(/preciso de uma IA/);
    expect(live.chat!.abertas()).toHaveLength(2);
    live.sair();
  });
  it('sem chave ou sem link, abre o passo a passo', async () => {
    const { usar, mostrar } = await pronta(null, false);
    expect((await usar({ fazer: 'entrar' })).texto).toMatch(/chave gratuita do YouTube/);
    await expect(usar({ fazer: 'entrar', link: LINK })).rejects.toThrow(/Falta a chave/);
    expect(mostrar).toHaveBeenCalledTimes(2);
  });
  it('guarda o canal uma vez e depois entra na minha live sem link', async () => {
    const { usar, live, guardar, pedidos } = await pronta();
    await expect(usar({ fazer: 'meu_canal' })).rejects.toThrow(/Entre na sua live com o link uma vez/);
    expect((await usar({ fazer: 'entrar' })).texto).toMatch(/^Cole o link da live/);
    await usar({ fazer: 'entrar', link: LINK });
    expect((await usar({ fazer: 'meu_canal' })).texto).toBe('Guardei Vitor Menoli como o seu canal. Da próxima vez, diga só "entra na minha live".');
    expect(guardar).toHaveBeenLastCalledWith({ canal: { id: CANAL, nome: 'Vitor Menoli' } });
    expect((await usar({ fazer: 'entrar' })).texto).toMatch(/^Já estou lendo o chat/);
    live.sair();
    pedidos.length = 0;
    expect((await usar({ fazer: 'entrar' })).texto).toMatch(/^Entrei na live/);
    expect(pedidos[0]!.url.pathname).toMatch(/\/search$/);
    expect(Object.fromEntries(pedidos[0]!.url.searchParams)).toMatchObject({ channelId: CANAL, eventType: 'live', type: 'video' });
    live.sair();
    expect((await usar({ fazer: 'esquecer_canal' })).texto).toMatch(/^Esqueci o seu canal/);
    expect((await usar({ fazer: 'esquecer_canal' })).texto).toBe('Eu não tinha nenhum canal guardado.');
    expect((await usar({ fazer: 'entrar' })).texto).toMatch(/^Cole o link da live/);
  });
  it('a pergunta por cima dos programas: aparece na vez dela, espera a fala e some', async () => {
    vi.useFakeTimers({ now: Date.now() });
    const { usar, live } = await pronta({ passo: async () => ({ texto: 'Roda sim.', pedidos: [] }) } as unknown as Provedor), vista = () => perguntaNaTela(live.estado());
    await usar({ fazer: 'entrar', link: LINK });
    expect((await usar({ fazer: 'mostrar' })).texto).toMatch(/^Pronto\. Quando você pedir/);
    expect(vista()).toBeNull();
    await usar({ fazer: 'responder' });
    expect(vista()).toEqual({ falas: ['roda no mac?'], parcial: '', original: 'ana e mais 1 pessoa' });
    expect(live.estado()!.atual).toBeUndefined();
    await vi.advanceTimersByTimeAsync(9000);
    expect(vista()).toBeNull();
    await usar({ fazer: 'proxima' });
    expect(vista()).toMatchObject({ falas: ['vc usa qual modelo?'], original: 'bia' });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(vista()).not.toBeNull();
    await usar({ fazer: 'feita' });
    expect(vista()).toBeNull();
    expect((await usar({ fazer: 'esconder' })).texto).toBe('Tirei a pergunta da tela.');
    live.sair();
    expect(vista()).toBeNull();
  });
  it('sem o aplicativo do PC, não promete mostrar por cima dos programas', async () => { const { usar, guardar } = await pronta(null, true, false); await expect(usar({ fazer: 'mostrar' })).rejects.toThrow('Isso só funciona no aplicativo do PC.'); expect(guardar).not.toHaveBeenCalled(); });
  it('pelo celular não abre nada na tela do PC', async () => { const { usar, mostrar, live } = await pronta(); await usar({ fazer: 'entrar', link: LINK }, ctx({ deLonge: true })); expect(mostrar).not.toHaveBeenCalled(); live.sair(); });
});

it('no aplicativo: guarda a chave, entra pela conversa, responde com a IA sem ferramenta e não mostra a chave', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-live-')), corpos: string[] = [], fechar: Array<() => unknown> = [];
  try {
    const ia = createServer((q, r) => {
      if (!q.url!.startsWith('/v1/')) return void r.writeHead(404).end();
      let corpo = '';
      q.on('data', (c) => { corpo += String(c); });
      q.on('end', () => { corpos.push(corpo); r.setHeader('content-type', 'text/event-stream'); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Roda sim, no Mac com Apple Silicon.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); });
    });
    await new Promise<void>((ok) => ia.listen(0, '127.0.0.1', ok));
    fechar.push(() => { ia.close(); ia.closeAllConnections(); });
    mkdirSync(join(pasta, 'web'));
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config.cerebro = 'ollama'; d.config.provedores.ollama = { modelo: 'x', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}/v1` }; });
    const chaves: Array<string | null> = [];
    const youtube = (async (u: string | URL, init?: RequestInit) => { chaves.push(new Headers(init?.headers).get('x-goog-api-key')); return new Response(JSON.stringify(String(u).includes('/videos?') ? VIDEO : { items: [item('roda no mac, segredo-do-chat?', 'ana'), item('roda no mac, segredo-do-chat?', 'bia')], nextPageToken: 'P' })); }) as typeof fetch;
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], lugares: new Lugares(pasta, [], false), youtube });
    const porta = await app.iniciar(0);
    fechar.push(() => app.fechar());
    const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` }), chegou: DoServidor[] = [];
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
    await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
    fechar.push(() => ws.close());
    const mandar = (m: DoCliente) => ws.send(JSON.stringify(m)), resposta = (id: string) => chegou.flatMap((m) => (m.tipo === 'resposta' && m.id === id ? [m.texto] : [])).at(-1);
    const live = () => chegou.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.live] : m.tipo === 'live' ? [m.live] : [])).at(-1);
    ws.send(JSON.stringify({ tipo: 'entrar', token: 't' }));
    await vi.waitFor(() => expect(live()).toEqual({ chave: false, live: null }));
    mandar({ tipo: 'falar', id: 'a', texto: `entra na live ${LINK}` });
    await vi.waitFor(() => expect(resposta('a')).toMatch(/Falta a chave gratuita/));
    mandar({ tipo: 'chave', provedor: 'youtube', chave: CHAVE });
    await vi.waitFor(() => expect(live()!.chave).toBe(true), 5000);
    mandar({ tipo: 'falar', id: 'b', texto: `entra na live ${LINK}` });
    await vi.waitFor(() => expect(resposta('b')).toBe('Entrei na live. Já tem 1 pergunta no chat. Diga "próxima pergunta" quando quiser.'));
    expect(chegou.some((m) => m.tipo === 'acompanhar' && m.ver === 'live')).toBe(true);
    expect(live()).toMatchObject({ live: { etapa: 'lendo', perguntas: [{ vezes: 2 }] } });
    mandar({ tipo: 'falar', id: 'c', texto: 'responde essa' });
    await vi.waitFor(() => expect(resposta('c')).toContain('Roda sim, no Mac com Apple Silicon.'));
    expect(corpos).toHaveLength(1);
    expect(JSON.parse(corpos[0]!)).not.toHaveProperty('tools');
    mandar({ tipo: 'acao', nome: 'chat_da_live', args: { fazer: 'sair' } });
    await vi.waitFor(() => expect(live()!.live).toBeNull());
    expect(new Set(chaves)).toEqual(new Set([CHAVE]));
    expect(JSON.stringify(chegou)).not.toContain(CHAVE);
  } finally { for (const f of fechar.reverse()) await f(); }
  const arquivos = (p: string): string[] => readdirSync(p).flatMap((x) => (statSync(join(p, x)).isDirectory() ? arquivos(join(p, x)) : [join(p, x)]));
  const comChave = arquivos(pasta).filter((a) => readFileSync(a, 'latin1').includes('"youtube"') || readFileSync(a, 'latin1').includes(CHAVE));
  expect(comChave.every((a) => a.endsWith('chaves'))).toBe(true);
  rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
