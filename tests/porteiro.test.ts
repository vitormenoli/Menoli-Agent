import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { Porteiro, senhaFraca } from '../servidor/porteiro';

const SENHA = 'cavalo bateria grampo', CASA = 'menoli.exemplo';
const abertos: Array<{ fechar(): Promise<unknown> }> = [];
afterEach(async () => { for (const a of abertos.splice(0)) await a.fechar(); });

interface Volta { status: number; cab: Record<string, string | string[] | undefined>; texto: string }
/** Sem o fetch: aqui o Host, a origem e o biscoito são parte do que se testa. */
const pedir = (porta: number, caminho: string, o: { metodo?: string; corpo?: unknown; cab?: Record<string, string> } = {}): Promise<Volta> => new Promise((ok, nao) => {
  const r = request({ host: '127.0.0.1', port: porta, path: caminho, method: o.metodo ?? (o.corpo === undefined ? 'GET' : 'POST'), headers: { host: CASA, 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9', ...(o.corpo === undefined ? {} : { origin: `https://${CASA}` }), ...o.cab } }, (v) => {
    let texto = ''; v.on('data', (b) => { texto += String(b); }).on('end', () => ok({ status: v.statusCode!, cab: v.headers, texto }));
  });
  r.on('error', nao); r.end(o.corpo === undefined ? undefined : JSON.stringify(o.corpo));
});
const biscoito = (v: Volta): string => String(v.cab['set-cookie']?.[0] ?? '').split(';')[0]!;

async function montar(atras = true) {
  const recebidos: Array<{ url: string; cab: Record<string, unknown>; corpo: string }> = [];
  const dentro: Server = createServer((q, r) => { let corpo = ''; q.on('data', (b) => { corpo += String(b); }).on('end', () => { recebidos.push({ url: q.url!, cab: q.headers, corpo }); r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "connect-src 'self' ws://127.0.0.1:4720 ws://localhost:4720; frame-src http://127.0.0.1:* http://localhost:*; object-src 'none'" }); r.end('<html><head></head>oi</html>'); }); });
  const linhas = new WebSocketServer({ server: dentro });
  linhas.on('connection', (s, q) => { recebidos.push({ url: q.url!, cab: q.headers, corpo: '' }); s.on('message', (m) => s.send(`eco ${String(m)}`)); });
  await new Promise<void>((ok) => { dentro.listen(0, '127.0.0.1', ok); });
  const arquivo = join(mkdtempSync(join(tmpdir(), 'porta-')), 'porta.json');
  let agora = Date.parse('2027-01-01T12:00:00Z');
  const abrir = async () => {
    const p = new Porteiro({ arquivo, dentro: () => ({ porta: (dentro.address() as AddressInfo).port, token: 'ficha-de-dentro' }), atras, nome: () => 'Menoli', agora: () => agora });
    const porta = await p.abrir(0, '127.0.0.1');
    abertos.push(p);
    return { p, porta };
  };
  abertos.push({ fechar: () => { linhas.close(); dentro.closeAllConnections(); return new Promise((ok) => { dentro.close(ok); }); } });
  return { ...await abrir(), abrir, arquivo, recebidos, passar: (ms: number) => { agora += ms; } };
}
const comDono = async (atras = true) => { const m = await montar(atras); const v = await pedir(m.porta, '/porta/criar', { corpo: { codigo: m.p.criarCodigo(), senha: SENHA, nome: 'Notebook' } }); expect(v.status).toBe(200); return { ...m, cookie: biscoito(v) }; };

describe('a porta do Menoli na nuvem', () => {
  it('sem entrar, ninguém vê nada de dentro', async () => {
    const { porta, recebidos } = await comDono();
    const casa = await pedir(porta, '/');
    expect(casa.status).toBe(200);
    expect(casa.texto).toContain('Entre para continuar');
    expect(casa.texto).not.toContain('ficha-de-dentro');
    for (const [caminho, o] of [['/assets/index.js', {}], ['/api/saude', {}], ['/midia/abcdefghijklmnopqrstuvwxyz', {}], ['/api/falar', { corpo: { texto: 'oi' } }], ['//', {}], ['/?x', { metodo: 'POST' }]] as const) expect([caminho, (await pedir(porta, caminho, o)).status]).toEqual([caminho, 401]);
    expect((await pedir(porta, '/', { cab: { cookie: '__Host-menoli=inventado' } })).texto).toContain('Entre para continuar');
    expect(recebidos).toEqual([]);
  });
  it('a primeira pessoa precisa do código do terminal, que vale uma vez', async () => {
    const { p, porta } = await montar();
    expect((await pedir(porta, '/')).texto).toContain('Crie a sua senha');
    expect((await pedir(porta, '/porta/criar', { corpo: { codigo: 'AAAA-BBBB-CCCC', senha: SENHA } })).status).toBe(401);
    expect((await pedir(porta, '/porta/criar', { corpo: { codigo: p.criarCodigo(), senha: '123456789012' } })).status).toBe(400);
    const codigo = p.criarCodigo();
    const v = await pedir(porta, '/porta/criar', { corpo: { codigo: codigo.toLowerCase().replaceAll('-', ' '), senha: SENHA } });
    expect(v.status).toBe(200);
    expect(v.cab['set-cookie']?.[0]).toMatch(/^__Host-menoli=[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/);
    expect((await pedir(porta, '/porta/criar', { corpo: { codigo, senha: SENHA } })).status).toBe(409);
    expect((await pedir(porta, '/porta/parear', { corpo: { codigo } })).status).toBe(401);
  });
  it('entra com a senha, guarda só o resumo e continua dentro depois de reiniciar', async () => {
    const m = await comDono();
    const guardado = readFileSync(m.arquivo, 'utf8');
    expect(guardado).not.toContain(SENHA);
    expect(guardado).not.toContain(m.cookie.split('=')[1]);
    expect((await pedir(m.porta, '/porta/entrar', { corpo: { senha: 'outra senha qualquer' } })).status).toBe(401);
    expect((await pedir(m.porta, '/porta/entrar', { corpo: { senha: SENHA } })).status).toBe(200);
    const { porta } = await m.abrir();
    expect((await pedir(porta, '/', { cab: { cookie: m.cookie } })).texto).toContain('oi');
    m.passar(61 * 86_400_000);
    expect((await pedir(porta, '/', { cab: { cookie: m.cookie } })).texto).toContain('Entre para continuar');
  });
  it('depois de entrar, tudo passa como se fosse nesta máquina, e o biscoito fica na porta', async () => {
    const { porta, cookie, recebidos } = await comDono();
    const casa = await pedir(porta, '/', { cab: { cookie, 'accept-encoding': 'gzip' } });
    expect(casa.texto).toBe('<html><head><meta name="menoli-ficha" content="ficha-de-dentro"></head>oi</html>');
    expect(casa.cab['content-security-policy']).toBe(`connect-src 'self' wss://${CASA}; frame-src 'self'; object-src 'none'`);
    expect(casa.cab['strict-transport-security']).toBeDefined();
    await pedir(porta, '/api/falar', { corpo: { texto: 'oi' }, cab: { cookie, authorization: 'Bearer de-fora', 'x-forwarded-host': 'outro' } });
    expect(recebidos.at(-1)).toMatchObject({ url: '/api/falar', corpo: '{"texto":"oi"}', cab: { authorization: 'Bearer ficha-de-dentro', host: expect.stringMatching(/^127\.0\.0\.1:/) as string, origin: expect.stringMatching(/^http:\/\/127\.0\.0\.1:/) as string } });
    expect(Object.keys(recebidos.at(-1)!.cab).filter((k) => k === 'cookie' || k.startsWith('x-forwarded'))).toEqual([]);
  });
  it('um site de fora não usa o login da pessoa', async () => {
    const { porta, cookie, recebidos } = await comDono();
    const antes = recebidos.length;
    expect((await pedir(porta, '/api/falar', { corpo: {}, cab: { cookie, origin: 'https://mau.exemplo' } })).status).toBe(403);
    expect((await pedir(porta, '/porta/codigo', { corpo: {}, cab: { cookie, origin: 'https://mau.exemplo' } })).status).toBe(403);
    expect(recebidos.length).toBe(antes);
  });
  it('sem https a senha nem é aceita, e um endereço inventado não finge ser https', async () => {
    const { p, porta } = await montar();
    expect((await pedir(porta, '/', { cab: { 'x-forwarded-proto': 'http' } })).status).toBe(421);
    const direto = await montar(false);
    expect((await pedir(direto.porta, '/')).status).toBe(421);
    expect((await pedir(direto.porta, '/', { cab: { host: `127.0.0.1:${direto.porta}` } })).status).toBe(200);
    expect(p.temDono).toBe(false);
  });
  it('quem erra muito espera, cada vez mais, e não atrapalha quem está em outro lugar', async () => {
    const { porta, passar } = await comDono();
    const errar = (de = '9.9.9.9') => pedir(porta, '/porta/entrar', { corpo: { senha: 'chute muito errado' }, cab: { 'x-forwarded-for': `1.2.3.4, ${de}` } }).then((v) => v.status);
    const juntos = await Promise.all(Array.from({ length: 7 }, () => errar()));
    expect(juntos.filter((s) => s === 401)).toHaveLength(5);
    expect((await pedir(porta, '/porta/entrar', { corpo: { senha: SENHA } })).status).toBe(429);
    expect((await pedir(porta, '/porta/entrar', { corpo: { senha: SENHA }, cab: { 'x-forwarded-for': '8.8.8.8' } })).status).toBe(200);
    passar(31_000);
    expect(await errar()).toBe(401);
    passar(31_000);
    expect(await errar()).toBe(429);
    passar(31_000);
    expect((await pedir(porta, '/porta/entrar', { corpo: { senha: SENHA } })).status).toBe(200);
  });
  it('a conversa ao vivo só abre para quem entrou, e cai quando o aparelho é esquecido', async () => {
    const { porta, cookie, recebidos } = await comDono();
    const ligar = (cab: Record<string, string>, caminho = '/ws') => new WebSocket(`ws://127.0.0.1:${porta}${caminho}`, { headers: { host: CASA, 'x-forwarded-proto': 'https', origin: `https://${CASA}`, ...cab } });
    const recusado = (s: WebSocket) => new Promise<number>((ok) => { s.on('error', () => undefined); s.on('unexpected-response', (_q, r) => { ok(r.statusCode!); s.terminate(); }); });
    expect(await recusado(ligar({}))).toBe(403);
    expect(await recusado(ligar({ cookie, origin: 'https://mau.exemplo' }))).toBe(403);
    expect(await recusado(ligar({ cookie }, '/terminal'))).toBe(403);
    const s = ligar({ cookie });
    await new Promise((ok) => { s.on('open', ok); });
    s.send('a'.repeat(70_000));
    expect(String(await new Promise((ok) => { s.once('message', ok); }))).toBe(`eco ${'a'.repeat(70_000)}`);
    expect(recebidos.at(-1)!.cab).toMatchObject({ host: expect.stringMatching(/^127/) as string });
    const { aparelhos, este } = JSON.parse((await pedir(porta, '/porta/aparelhos', { corpo: {}, cab: { cookie } })).texto) as { aparelhos: Array<{ id: string; nome: string }>; este: string };
    expect(aparelhos).toMatchObject([{ id: este, nome: 'Notebook' }]);
    const caiu = new Promise((ok) => { s.on('close', ok); });
    await pedir(porta, '/porta/sair', { corpo: {}, cab: { cookie } });
    await caiu;
    expect((await pedir(porta, '/assets/a.js', { cab: { cookie } })).status).toBe(401);
  });
  it('um aparelho novo entra com um código de quem já está dentro, e trocar a senha tira os outros', async () => {
    const { porta, cookie, passar } = await comDono();
    const pegar = async () => (JSON.parse((await pedir(porta, '/porta/codigo', { corpo: {}, cab: { cookie } })).texto) as { codigo: string }).codigo;
    const velho = await pegar();
    passar(16 * 60_000);
    expect((await pedir(porta, '/porta/parear', { corpo: { codigo: velho } })).status).toBe(401);
    const outro = biscoito(await pedir(porta, '/porta/parear', { corpo: { codigo: await pegar(), nome: 'Celular' } }));
    expect((await pedir(porta, '/', { cab: { cookie: outro } })).texto).toContain('oi');
    expect((await pedir(porta, '/porta/senha', { corpo: { senha: SENHA, codigo: 'uma senha bem diferente' }, cab: { cookie } })).status).toBe(200);
    expect((await pedir(porta, '/', { cab: { cookie: outro } })).texto).toContain('Entre para continuar');
    expect((await pedir(porta, '/', { cab: { cookie } })).texto).toContain('oi');
    expect((await pedir(porta, '/porta/entrar', { corpo: { senha: SENHA } })).status).toBe(401);
  });
  it('com o arquivo estragado, não abre sem dono', async () => {
    const { arquivo, abrir } = await comDono();
    writeFileSync(arquivo, '{"senha"');
    await expect(abrir()).rejects.toThrow();
  });
  it('recusa senha fácil', () => {
    expect(senhaFraca('curta')).toMatch(/pelo menos 12/);
    expect(senhaFraca('1234567890123')).toMatch(/fácil/);
    expect(senhaFraca('aaaaaaaaaaaaaaa')).toMatch(/fácil/);
    expect(senhaFraca(SENHA)).toBe('');
  });
  it('a página presa no quadro abre sem o biscoito, e a política dela aponta para este endereço', async () => {
    const { porta, recebidos } = await comDono();
    const casa = `/previa/${'a'.repeat(32)}/index.html`;
    const v = await pedir(porta, casa, { cab: { origin: 'null' } });
    expect([v.status, recebidos.at(-1)!.url]).toEqual([200, casa]);
    // Só olhar, e só o que está dentro de uma prévia.
    for (const [caminho, o] of [[casa, { corpo: {} }], ['/previa/curto/index.html', {}], [`/previa/${'a'.repeat(32)}`, {}], [`/previa/${'a'.repeat(32)}?/api/saude`, {}]] as const) expect((await pedir(porta, caminho, o)).status, caminho).toBe(401);
    expect(recebidos).toHaveLength(1);
  });
});
