import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { interpretarAjuste } from '../nucleo/ajustes';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { acharVozGoogle, conversaPorTexto, ehModeloDeVoz, MODELO_VOZ_GOOGLE, porqueNaoFalou, VOZES_GOOGLE } from '../nucleo/vozGoogle';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { falarGoogle, modelosDeVozGoogle, semCabecalho } from '../servidor/voz/google';

const CHAVE = 'chave-de-mentira';
const som = Buffer.from([1, 0, 2, 0, 3, 0]);
const b64 = som.toString('base64');
const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'), Buffer.alloc(20), Buffer.from('data\x06\0\0\0', 'latin1'), som]);
const evento = (data: string) => JSON.stringify({ event_type: 'step.delta', delta: { type: 'audio', data } });

type Pedido = { url: string; chave: unknown; corpo: any };
let pedidos: Pedido[] = [];
let responder: (r: ServerResponse, p: Pedido) => void;
const servidor = createServer((q: IncomingMessage, r) => {
  let t = '';
  q.on('data', (p) => { t += p; }).on('end', () => {
    const p = { url: q.url!, chave: q.headers['x-goog-api-key'], corpo: t ? JSON.parse(t) : null };
    pedidos.push(p);
    responder(r, p);
  });
});
let base = '';
beforeAll(async () => { await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`; });
afterAll(() => { servidor.closeAllConnections(); servidor.close(); });
const falaBem = (r: ServerResponse) => { r.write(`event: step.delta\ndata: ${evento(b64)}\n\n`); r.end(`data: ${evento(b64)}\n\ndata: [DONE]\n\n`); };
beforeEach(() => { pedidos = []; responder = falaBem; });

const juntar = async (texto = 'Oi.') => { const l: Buffer[] = []; for await (const b of falarGoogle({ base, chave: CHAVE, modelo: MODELO_VOZ_GOOGLE, voz: 'Kore', texto, sinal: AbortSignal.timeout(3000) })) l.push(b); return Buffer.concat(l); };

describe('regras', () => {
  it('separa modelo de voz de modelo de conversa', () => {
    for (const m of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts']) { expect(ehModeloDeVoz(m)).toBe(true); expect(conversaPorTexto(m)).toBe(false); }
    for (const m of ['gemini-3.5-flash-lite', 'gemini-3.5-pro', 'gemma-4-27b-it']) { expect(ehModeloDeVoz(m)).toBe(false); expect(conversaPorTexto(m)).toBe(true); }
    for (const m of ['gemini-live-1', 'gemini-embedding-001', 'gemini-3.1-flash-image', 'imagen-4.0-generate', 'veo-3.1', 'gemini-3.5-transcribe', 'aqa']) expect(conversaPorTexto(m)).toBe(false);
    expect(ehModeloDeVoz('../x-tts')).toBe(false);
  });

  it('configuração: valores estranhos não entram', () => {
    const c = juntarConfig(configPadrao(), { voz: { falar: 'google', vozGoogle: 'Puck', modeloGoogle: 'gemini-3.8-flash-tts' } });
    expect(c.voz).toMatchObject({ falar: 'google', vozGoogle: 'Puck', modeloGoogle: 'gemini-3.8-flash-tts' });
    expect(juntarConfig(c, { voz: { vozGoogle: 'Outra', modeloGoogle: 'gemini-3.5-pro' } }).voz).toMatchObject({ vozGoogle: 'Puck', modeloGoogle: 'gemini-3.8-flash-tts' });
    expect(configPadrao().voz.falar).not.toBe('google');
  });

  it('acha a voz pelo nome; pelo jeito, só quando fala do Google', () => {
    expect(acharVozGoogle('coloca a voz puck', 'Kore', false)).toBe('Puck');
    expect(acharVozGoogle('voz suave', 'Kore', false)).toBeNull();
    expect(acharVozGoogle('voz suave do google', 'Kore', false)).toBe('Algieba');
    expect(acharVozGoogle('google', 'Leda', false)).toBe('Leda');
    expect(acharVozGoogle('outra', VOZES_GOOGLE.at(-1)!.id, true)).toBe(VOZES_GOOGLE[0]!.id);
  });

  it('entende os pedidos sem IA, sem confundir com a conversa ao vivo', () => {
    const a = (t: string) => interpretarAjuste(t);
    for (const t of ['usa a voz do google', 'liga a voz do google', 'muda sua voz para a voz do google']) { expect(a(t)).toMatchObject({ acao: 'ajustar', args: { opcao: 'voz' } }); expect(String(a(t)!.args.valor)).toMatch(/google/); }
    for (const t of ['volta para a voz do pc', 'desliga a voz do google', 'para de usar a voz do google']) expect(a(t)).toEqual({ acao: 'ajustar', args: { opcao: 'voz', valor: 'do pc' } });
    expect(a('coloca a voz Puck')).toMatchObject({ args: { opcao: 'voz', valor: expect.stringMatching(/puck/i) } });
    expect(a('troca o modelo de voz para flash tts')).toMatchObject({ args: { opcao: 'modelo_voz', valor: expect.stringMatching(/flash tts/) } });
    expect(a('liga a conversa do google')).toEqual({ acao: 'so_com_clique', args: { assunto: 'ao_vivo' } });
  });

  it('a explicação de erro é nossa', () => {
    expect(porqueNaoFalou(400, 'API key not valid')).toMatch(/chave/);
    expect(porqueNaoFalou(429)).toMatch(/limite/);
    expect(porqueNaoFalou(500, 'segredo')).not.toMatch(/segredo/);
  });
});

describe('falar com o Google', () => {
  it('manda o pedido como na página do Google e junta o som', async () => {
    expect(await juntar('Bom dia.')).toEqual(Buffer.concat([som, som]));
    expect(pedidos[0]).toMatchObject({ url: '/interactions', chave: CHAVE, corpo: { model: MODELO_VOZ_GOOGLE, stream: true, store: false, response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: 'Kore' }] } } });
    expect(pedidos[0]!.corpo.input[0].content[0].text).toBe('Bom dia.');
    expect(pedidos[0]!.url).not.toContain(CHAVE);
  });

  it('aceita evento cortado no meio, um JSON por linha e a resposta inteira com WAV', async () => {
    const linha = `data: ${evento(b64)}\n\n`;
    responder = (r) => { r.write(linha.slice(0, 30)); setTimeout(() => r.end(linha.slice(30)), 20); };
    expect(await juntar()).toEqual(som);
    responder = (r) => r.end(`${evento(b64)}\n${evento(b64)}`);
    expect(await juntar()).toEqual(Buffer.concat([som, som]));
    responder = (r) => r.end(JSON.stringify({ steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'audio', data: wav.toString('base64') }] }] }, null, 2));
    expect(await juntar()).toEqual(som);
    expect(semCabecalho(som)).toEqual(som);
  });

  it('sem som, com erro no meio ou recusado: explica sem mostrar o texto do Google', async () => {
    responder = (r) => r.end('data: {"event_type":"done"}\n\n');
    await expect(juntar()).rejects.toThrow(/não conseguiu/);
    responder = (r) => r.end('data: {"event_type":"error","error":{"message":"segredo"}}\n\n');
    await expect(juntar()).rejects.toThrow(/^O Google não conseguiu gerar a voz\.$/);
    responder = (r) => { r.statusCode = 400; r.end(`API key ${CHAVE} not valid`); };
    await expect(juntar()).rejects.toThrow(/^O Google não aceitou a sua chave\.$/);
  });

  it('a lista só traz modelos de voz, de todas as páginas', async () => {
    responder = (r, p) => r.end(JSON.stringify(p.url.includes('pageToken') ? { models: [{ name: 'models/gemini-3.8-flash-tts' }] } : { models: [{ name: 'models/gemini-3.5-pro' }, { name: 'models/gemini-3.8-flash-lite-tts' }, {}], nextPageToken: 'b' }));
    expect((await modelosDeVozGoogle(base, CHAVE, AbortSignal.timeout(3000))).sort()).toEqual(['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']);
  });
});

describe('pelo servidor de verdade', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-vozgoogle-'));
  const cofre = new Cofre(join(pasta, 'chaves'));
  let app: Aplicativo;
  let porta = 0;
  let ws: WebSocket;
  let avisos: string[] = [];
  beforeAll(async () => {
    vi.stubEnv('GEMINI_API_KEY', ''); vi.stubEnv('GOOGLE_API_KEY', '');
    mkdirSync(join(pasta, 'web')); writeFileSync(join(pasta, 'web', 'index.html'), 'x');
    app = new Aplicativo({ deposito: new DepositoEmArquivo(join(pasta, 'dados.json')), cofre, token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], enderecoVozGoogle: base });
    porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    ws.on('message', (m) => { const j = JSON.parse(String(m)); if (j.tipo === 'aviso' && j.titulo === 'Voz do Google') avisos.push(j.texto); });
    await new Promise((ok) => ws.on('open', ok));
    ws.send(JSON.stringify({ tipo: 'entrar', token: 't' }));
    await new Promise((ok) => ws.once('message', ok));
  });
  afterAll(async () => { ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true }); vi.unstubAllEnvs(); });
  const espera = (ms = 80) => new Promise((ok) => setTimeout(ok, ms));
  const falar = (corpo: object, token = 't') => fetch(`http://127.0.0.1:${porta}/api/falar`, { method: 'POST', headers: { origin: `http://127.0.0.1:${porta}`, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const chave = async (c: string) => { ws.send(JSON.stringify({ tipo: 'chave', provedor: 'gemini', chave: c })); await espera(); };
  const voz = async (v: object) => { ws.send(JSON.stringify({ tipo: 'configurar', config: { voz: v } })); await espera(); };

  it('sem escolher o Google, nada vai para lá', async () => {
    await chave(CHAVE);
    await (await falar({ texto: 'Oi.' })).arrayBuffer();
    expect(pedidos).toHaveLength(0);
  });

  it('fala, e a prévia usa a voz pedida', async () => {
    await voz({ falar: 'google', vozGoogle: 'Leda' });
    const r = await falar({ texto: 'Oi.' });
    expect(r.headers.get('x-taxa')).toBe('24000');
    expect(Buffer.from(await r.arrayBuffer())).toEqual(Buffer.concat([som, som]));
    await (await falar({ texto: 'Oi.', voz: 'Puck' })).arrayBuffer();
    expect(pedidos.map((p) => p.corpo.generation_config.speech_config[0].voice)).toEqual(['Leda', 'Puck']);
    expect((await falar({ texto: 'Oi.' }, 'x')).status).toBe(401);
  });

  it('acabou a cota: usa a voz do PC, avisa uma vez e para de insistir', async () => {
    avisos = [];
    responder = (r) => { r.statusCode = 429; r.end('segredo'); };
    for (let i = 0; i < 3; i++) { const r = await falar({ texto: 'Oi.' }); expect(r.status).toBe(503); expect(await r.json()).toMatchObject({ reserva: 'navegador' }); }
    await espera();
    expect(pedidos).toHaveLength(1);
    expect(avisos).toEqual(['O limite de voz da sua conta do Google acabou por agora. Por enquanto eu falo com a voz do PC.']);
    // Na prévia ele clicou para ouvir aquela voz: mostra o motivo, sem trocar por outra.
    const previa = await falar({ texto: 'Oi.', voz: 'Puck' });
    expect(previa.status).toBe(502);
    expect(await previa.text()).toMatch(/limite de voz/);
    responder = falaBem;
    await voz({ vozGoogle: 'Kore' });
    expect((await falar({ texto: 'Oi.' })).status).toBe(200);
  });

  it('prévia de uma voz embutida não vai para o Google', async () => {
    await (await falar({ texto: 'Oi.', voz: '3' })).arrayBuffer();
    expect(pedidos).toHaveLength(0);
  });

  it('a lista de modelos pede chave e token', async () => {
    responder = (r) => r.end(JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash-tts' }, { name: 'models/gemini-3.5-pro' }] }));
    const lista = (token = 't') => fetch(`http://127.0.0.1:${porta}/api/vozes-google`, { method: 'POST', headers: { origin: `http://127.0.0.1:${porta}`, authorization: `Bearer ${token}` } });
    expect(await (await lista()).json()).toEqual({ modelos: ['gemini-3.8-flash-tts'] });
    expect((await lista('x')).status).toBe(401);
    await chave('');
    const sem = await lista();
    expect(sem.status).toBe(502);
    expect(await sem.text()).toMatch(/Falta a sua chave/);
  });
});
