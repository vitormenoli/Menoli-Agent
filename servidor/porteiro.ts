import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { hostname } from 'node:os';
import type { Duplex } from 'node:stream';
import { semConversa } from '../nucleo/erro';
import { gravarSeguro } from './armazenamento';
import { paginaDoPorteiro } from './paginaDoPorteiro';

/**
 * A porta da rua do Menoli que mora em um servidor. Por dentro ele continua só no 127.0.0.1, do mesmo jeito que no PC.
 * Aqui fora ninguém passa sem entrar: nem para ver um arquivo da tela.
 */
interface Fontes {
  arquivo: string;
  /** O Menoli de verdade, nesta máquina. */
  /** Muda quando ele reinicia. `socket`: em outro contêiner, sem rede nenhuma entre os dois. */
  dentro(): { porta: number; token: string; socket?: string };
  /** Tem alguém na frente cuidando do HTTPS, e é ele que diz de onde a pessoa vem. */
  atras: boolean;
  nome(): string;
  agora?: () => number;
}
interface Aparelho { id: string; nome: string; resumo: string; criado: number; visto: number }
interface Guardado { senha: { sal: string; resumo: string } | null; aparelhos: Aparelho[] }

export const MIN_SENHA = 12;
const MAX_SENHA = 200, MAX_APARELHOS = 20;
const DIA = 86_400_000;
/** Sem usar por este tempo, o aparelho precisa entrar de novo. */
const VALE = 60 * DIA;
const VALE_O_CODIGO = 15 * 60_000;
/** Erros seguidos até começar a esperar, e a espera dobra a cada um. */
const ERROS = 5, ESPERA = 30_000, MAX_ESPERA = 3_600_000;
const BISCOITO = '__Host-menoli';
/** Sem letras que se confundem. São 60 bits. */
const LETRAS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const DO_CAMINHO = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'cookie', 'authorization', 'host', 'origin', 'referer', 'forwarded']);
/** Uma página que ele mostra presa em um quadro. O quadro não tem o biscoito: quem abre a porta é o endereço sorteado, de 192 bits. */
const PREVIA = /^\/previa\/[\w-]{32}\/[^?]+$/;
const LINHAS = new Set(['/ws', '/voz', '/ao-vivo', '/reuniao', '/legenda']);

const resumir = (t: string): string => createHash('sha256').update(t).digest('base64url');
const iguais = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const daSenha = (senha: string, sal: string): Promise<string> => new Promise((ok, nao) => { scrypt(senha.normalize('NFKC'), Buffer.from(sal, 'base64url'), 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, r) => (e ? nao(e) : ok(r.toString('base64url')))); });
const novoCodigo = (): string => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('')).join('-');
const limpo = (c: unknown): string => (typeof c === 'string' ? c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40) : '');

class Recusa extends Error { constructor(readonly status: number, mensagem: string) { super(mensagem); } }

/** O que está errado na senha, ou vazio. */
export function senhaFraca(senha: string): string {
  if (senha.length < MIN_SENHA) return `Use pelo menos ${MIN_SENHA} letras. Uma frase curta serve.`;
  if (senha.length > MAX_SENHA) return 'Essa senha é comprida demais.';
  return /^\d+$/.test(senha) || new Set(senha.toLowerCase()).size < 5 ? 'Essa é fácil de adivinhar. Misture palavras.' : '';
}

export class Porteiro {
  private readonly http: Server;
  private guardado: Guardado = { senha: null, aparelhos: [] };
  /** Os códigos só existem aqui, e cada um serve uma vez. */
  private codigos: Array<{ resumo: string; ate: number }> = [];
  private readonly erros = new Map<string, { vezes: number; ate: number }>();
  private conferindo = 0;
  private readonly abertas = new Map<string, Set<Duplex>>();

  constructor(private readonly o: Fontes) {
    try {
      const g = JSON.parse(readFileSync(o.arquivo, 'utf8')) as Partial<Guardado>;
      this.guardado = { senha: g.senha?.sal && g.senha.resumo ? g.senha : null, aparelhos: Array.isArray(g.aparelhos) ? g.aparelhos : [] };
    } catch (e) {
      // Um arquivo estragado não pode virar uma porta sem dono: melhor nem abrir.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    this.http = createServer((req, res) => void this.atender(req, res));
    this.http.headersTimeout = 15_000;
    // Mandar um arquivo grande por uma internet lenta leva mais que os 5 minutos de costume.
    this.http.requestTimeout = 3_600_000;
    this.http.on('upgrade', (req, s, inicio) => this.ligarLinha(req, s, inicio));
  }

  get temDono(): boolean { return this.guardado.senha !== null; }
  private agora(): number { return this.o.agora?.() ?? Date.now(); }
  private guardar(): void { gravarSeguro(this.o.arquivo, JSON.stringify(this.guardado)); }

  abrir(porta: number, onde = '0.0.0.0'): Promise<number> {
    return new Promise((ok, nao) => {
      this.http.once('error', nao);
      this.http.listen(porta, onde, () => { this.http.off('error', nao); ok((this.http.address() as { port: number }).port); });
    });
  }
  async fechar(): Promise<void> {
    for (const l of this.abertas.values()) for (const s of l) s.destroy();
    this.http.closeAllConnections();
    await new Promise<void>((ok) => { this.http.close(() => ok()); });
  }

  /** Para entrar sem senha uma vez: o dono na primeira vez, ou um aparelho novo. */
  criarCodigo(vale = VALE_O_CODIGO): string {
    const c = novoCodigo();
    this.codigos = [...this.codigos.filter((x) => x.ate > this.agora()).slice(-4), { resumo: resumir(limpo(c)), ate: this.agora() + vale }];
    return c;
  }
  aparelhos(): Array<Pick<Aparelho, 'id' | 'nome' | 'criado' | 'visto'>> { return this.guardado.aparelhos.map(({ id, nome, criado, visto }) => ({ id, nome, criado, visto })); }
  esquecer(id: string): void {
    this.guardado.aparelhos = this.guardado.aparelhos.filter((a) => a.id !== id);
    this.guardar();
    for (const s of this.abertas.get(id) ?? []) s.destroy();
  }

  /** Esqueceu a senha: só quem está no terminal do servidor consegue pedir. */
  recomecar(): void {
    for (const a of [...this.guardado.aparelhos]) this.esquecer(a.id);
    this.guardado.senha = null; this.codigos = [];
    this.guardar();
  }

  // ---------------------------------------------------------------- quem é

  private deOnde(req: IncomingMessage): string {
    const dito = this.o.atras ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : '';
    return dito || req.socket.remoteAddress || '?';
  }
  private cifrada(req: IncomingMessage): boolean { return this.o.atras && String(req.headers['x-forwarded-proto'] ?? '').split(',').at(-1)!.trim() === 'https'; }
  /** Sem cifra, a senha passaria aberta pela internet. Só nesta máquina não tem caminho para ninguém ver. */
  private seguro(req: IncomingMessage): boolean { return this.cifrada(req) || (!this.o.atras && /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host ?? '')); }
  private origem(req: IncomingMessage): string { return `${this.cifrada(req) ? 'https' : 'http'}://${req.headers.host ?? ''}`; }

  private aparelhoDe(req: IncomingMessage): Aparelho | null {
    const t = (req.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${BISCOITO}=`))?.slice(BISCOITO.length + 1);
    if (!t) return null;
    const r = resumir(t), agora = this.agora();
    const a = this.guardado.aparelhos.find((x) => iguais(x.resumo, r));
    if (!a || agora - a.visto > VALE) return null;
    // Gravar a cada pedido gastaria o disco à toa.
    if (agora - a.visto > DIA / 4) { a.visto = agora; this.guardar(); }
    return a;
  }

  private entrou(res: ServerResponse, nome: unknown): void {
    const t = randomBytes(32).toString('base64url'), agora = this.agora();
    const a: Aparelho = { id: randomBytes(6).toString('base64url'), nome: (typeof nome === 'string' ? nome.replace(/\p{C}/gu, '').trim().slice(0, 40) : '') || 'Navegador', resumo: resumir(t), criado: agora, visto: agora };
    const vivos = this.guardado.aparelhos.filter((x) => agora - x.visto <= VALE).sort((x, y) => y.visto - x.visto);
    for (const x of vivos.slice(MAX_APARELHOS - 1)) for (const s of this.abertas.get(x.id) ?? []) s.destroy();
    this.guardado.aparelhos = [...vivos.slice(0, MAX_APARELHOS - 1), a];
    this.guardar();
    res.setHeader('set-cookie', `${BISCOITO}=${t}; Path=/; Max-Age=${VALE / 1000}; HttpOnly; Secure; SameSite=Strict`);
  }

  // ---------------------------------------------------------------- entrar

  /** Roda uma conferência por vez em cada endereço, e errar várias vezes faz esperar. */
  private async tentar(req: IncomingMessage, certo: () => boolean | Promise<boolean>): Promise<boolean> {
    const de = this.deOnde(req), agora = this.agora();
    const e = this.erros.get(de) ?? { vezes: 0, ate: 0 };
    if (e.ate > agora) throw new Recusa(429, `Muitas tentativas erradas. Espere ${Math.ceil((e.ate - agora) / 60_000)} min e tente de novo.`);
    if (this.conferindo >= 8) throw new Recusa(429, 'Tem muita gente tentando entrar agora. Tente daqui a pouco.');
    // Conta antes de conferir: cem pedidos juntos não podem valer por um só.
    e.vezes++;
    if (e.vezes >= ERROS) e.ate = agora + Math.min(MAX_ESPERA, ESPERA * 2 ** (e.vezes - ERROS));
    if (this.erros.size > 5000) for (const [k, v] of this.erros) if (v.ate < agora) this.erros.delete(k);
    this.erros.set(de, e);
    this.conferindo++;
    try {
      const sim = await certo();
      if (sim) this.erros.delete(de);
      return sim;
    } finally { this.conferindo--; }
  }
  private gastarCodigo(dito: unknown): boolean {
    const r = resumir(limpo(dito)), i = this.codigos.findIndex((c) => c.ate > this.agora() && iguais(c.resumo, r));
    if (i >= 0) this.codigos.splice(i, 1);
    return i >= 0;
  }

  private async naPorta(caminho: string, req: IncomingMessage, res: ServerResponse): Promise<unknown> {
    if (req.headers.origin !== this.origem(req)) throw new Recusa(403, 'Não permitido.');
    const m = JSON.parse(await corpo(req)) as { senha?: unknown; codigo?: unknown; nome?: unknown; id?: unknown };
    if (!m || typeof m !== 'object') throw new Recusa(400, 'Pedido inválido.');
    const senha = typeof m.senha === 'string' ? m.senha.slice(0, MAX_SENHA + 1) : '';
    if (caminho === '/porta/criar') {
      if (this.temDono) throw new Recusa(409, 'Este Menoli já tem dono. Entre com a senha.');
      const fraca = senhaFraca(senha);
      if (fraca) throw new Recusa(400, fraca);
      const sal = randomBytes(16).toString('base64url'), resumo = await daSenha(senha, sal);
      if (!await this.tentar(req, () => !this.temDono && this.gastarCodigo(m.codigo))) throw new Recusa(401, 'Esse código não serve. Ele aparece no terminal do servidor e vale uma vez.');
      this.guardado.senha = { sal, resumo };
      this.entrou(res, m.nome);
      return {};
    }
    if (!this.temDono) throw new Recusa(409, 'Crie a sua senha primeiro.');
    if (caminho === '/porta/entrar') {
      const { sal, resumo } = this.guardado.senha!;
      if (!await this.tentar(req, async () => iguais(await daSenha(senha, sal), resumo))) throw new Recusa(401, 'Senha errada.');
      this.entrou(res, m.nome);
      return {};
    }
    if (caminho === '/porta/parear') {
      if (!await this.tentar(req, () => this.gastarCodigo(m.codigo))) throw new Recusa(401, 'Esse código não serve mais. Peça outro.');
      this.entrou(res, m.nome);
      return {};
    }
    const eu = this.aparelhoDe(req);
    if (!eu) throw new Recusa(401, 'Entre de novo.');
    if (caminho === '/porta/codigo') return { codigo: this.criarCodigo(), minutos: VALE_O_CODIGO / 60_000 };
    if (caminho === '/porta/aparelhos') return { aparelhos: this.aparelhos(), este: eu.id };
    if (caminho === '/porta/esquecer') { this.esquecer(String(m.id)); return { aparelhos: this.aparelhos(), este: eu.id }; }
    if (caminho === '/porta/sair') { this.esquecer(eu.id); res.setHeader('set-cookie', `${BISCOITO}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`); return {}; }
    if (caminho === '/porta/senha') {
      const { sal, resumo } = this.guardado.senha!, nova = senhaFraca(String(m.codigo ?? ''));
      if (!await this.tentar(req, async () => iguais(await daSenha(senha, sal), resumo))) throw new Recusa(401, 'A senha de agora está errada.');
      if (nova) throw new Recusa(400, nova);
      const outro = randomBytes(16).toString('base64url');
      this.guardado.senha = { sal: outro, resumo: await daSenha(String(m.codigo), outro) };
      // Trocar a senha tira todos os outros: é o que a pessoa quer quando desconfia de alguém.
      for (const a of this.guardado.aparelhos.filter((x) => x.id !== eu.id)) this.esquecer(a.id);
      this.guardar();
      return {};
    }
    throw new Recusa(404, 'Não existe.');
  }

  // ---------------------------------------------------------------- passar para dentro

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const cifrada = this.cifrada(req);
    const cab = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', ...(cifrada ? { 'strict-transport-security': 'max-age=31536000' } : {}) };
    const json = (status: number, v: unknown) => { res.writeHead(status, { ...cab, 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    try {
      const caminho = (req.url ?? '/').split('?')[0]!;
      // Quem cuida do contêiner pergunta isto. Não conta nada sobre ele.
      if (caminho === '/porta/saude' && req.method === 'GET') return json(200, { ok: true });
      if (!this.seguro(req)) throw new Recusa(421, 'Abra este endereço com https:// na frente.');
      if (caminho.startsWith('/porta/')) {
        if (req.method !== 'POST') throw new Recusa(405, 'Não permitido.');
        return json(200, await this.naPorta(caminho, req, res));
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && PREVIA.test(caminho)) return this.passar(req, res, false, cab['strict-transport-security']);
      if (!this.aparelhoDe(req)) {
        if (req.method !== 'GET' || caminho !== '/') throw new Recusa(401, 'Entre de novo.');
        const nonce = randomBytes(16).toString('base64');
        res.writeHead(200, { ...cab, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
        return void res.end(paginaDoPorteiro(this.o.nome(), !this.temDono, nonce));
      }
      if (req.headers.origin !== undefined && req.headers.origin !== this.origem(req)) throw new Recusa(403, 'Não permitido.');
      this.passar(req, res, caminho === '/' && req.method === 'GET', cab['strict-transport-security']);
    } catch (e) {
      if (res.headersSent) return void res.destroy();
      if (e instanceof Recusa) return json(e.status, { erro: e.message });
      if (e instanceof SyntaxError) return json(400, { erro: 'Pedido inválido.' });
      // Ele ainda não deixou a ficha desta vez.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return this.esperar(req, res);
      console.error('[porta]', semConversa(e));
      json(500, { erro: 'Erro interno.' });
    }
  }

  /** O de dentro só aceita quem vem desta máquina e sabe o token. */
  private paraDentro(req: IncomingMessage): IncomingHttpHeaders {
    const { porta, token } = this.o.dentro();
    const h: IncomingHttpHeaders = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !DO_CAMINHO.has(k) && !k.startsWith('x-forwarded-') && !k.startsWith('sec-fetch-')));
    return { ...h, host: `127.0.0.1:${porta}`, authorization: `Bearer ${token}`, ...(req.headers.origin ? { origin: `http://127.0.0.1:${porta}` } : {}) };
  }

  /** Ele está abrindo ou reiniciando. A página tenta de novo sozinha. */
  private esperar(req: IncomingMessage, res: ServerResponse): void {
    const pagina = req.url === '/';
    res.writeHead(502, { 'content-type': pagina ? 'text/html; charset=utf-8' : 'application/json', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'" });
    res.end(pagina ? '<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><meta http-equiv="refresh" content="3"><title>Abrindo</title><p>Estou abrindo. Espere alguns segundos.</p>' : '{"erro":"Estou abrindo. Espere alguns segundos."}');
  }
  private ate(): { socketPath: string } | { host: string; port: number } { const { porta, socket } = this.o.dentro(); return socket ? { socketPath: socket } : { host: '127.0.0.1', port: porta }; }

  private passar(req: IncomingMessage, res: ServerResponse, entrada: boolean, hsts: string | undefined): void {
    const { token, porta } = this.o.dentro();
    const h = this.paraDentro(req);
    // A página precisa chegar aberta para receber a ficha.
    if (entrada) { delete h['accept-encoding']; delete h['if-none-match']; delete h['if-modified-since']; delete h.range; }
    const p = request({ ...this.ate(), method: req.method, path: req.url, headers: h }, (r) => {
      const volta: Record<string, string | string[] | undefined> = { ...r.headers, ...(hsts ? { 'strict-transport-security': hsts } : {}), 'x-robots-tag': 'noindex, nofollow' };
      delete volta.connection; delete volta['keep-alive'];
      const csp = volta['content-security-policy'];
      if (typeof csp === 'string') volta['content-security-policy'] = csp.replace(/ws:\/\/127\.0\.0\.1:\d+ ws:\/\/localhost:\d+/, this.origem(req).replace(/^http/, 'ws')).replace('frame-src http://127.0.0.1:* http://localhost:*', "frame-src 'self'").replaceAll(`http://127.0.0.1:${porta}`, this.origem(req)).replaceAll(`http://localhost:${porta}`, this.origem(req));
      if (!entrada) { res.writeHead(r.statusCode ?? 502, volta); return void r.on('error', () => res.destroy()).pipe(res); }
      const partes: Buffer[] = [];
      r.on('data', (b: Buffer) => partes.push(b)).on('error', () => res.destroy()).on('end', () => {
        delete volta['content-length'];
        volta['cache-control'] = 'no-store';
        res.writeHead(r.statusCode ?? 502, volta);
        res.end(Buffer.concat(partes).toString('utf8').replace('<head>', `<head><meta name="menoli-ficha" content="${token}">`));
      });
    });
    p.on('error', () => { if (res.headersSent) return void res.destroy(); this.esperar(req, res); });
    res.on('close', () => p.destroy());
    req.on('error', () => p.destroy()).pipe(p);
  }

  private ligarLinha(req: IncomingMessage, s: Duplex, inicio: Buffer): void {
    s.on('error', () => s.destroy());
    const a = this.seguro(req) && LINHAS.has(req.url ?? '') && req.headers.origin === this.origem(req) ? this.aparelhoDe(req) : null;
    if (!a) return void s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const p = request({ ...this.ate(), path: req.url, headers: { ...this.paraDentro(req), connection: 'Upgrade', upgrade: 'websocket' } });
    p.on('error', () => s.destroy());
    p.on('response', () => s.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'));
    p.on('upgrade', (r, la, comeco) => {
      const daqui = this.abertas.get(a.id) ?? new Set<Duplex>();
      this.abertas.set(a.id, daqui.add(s));
      la.on('error', () => s.destroy()).on('close', () => s.destroy());
      s.on('close', () => { daqui.delete(s); la.destroy(); });
      const linhas = ['sec-websocket-accept', 'sec-websocket-protocol', 'sec-websocket-extensions'].flatMap((k) => (r.headers[k] ? [`${k}: ${String(r.headers[k])}`] : []));
      s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${linhas.join('\r\n')}\r\n\r\n`);
      if (comeco.length) s.write(comeco);
      if (inicio.length) la.write(inicio);
      s.pipe(la).pipe(s);
    });
    p.end();
  }
}

async function corpo(req: IncomingMessage): Promise<string> {
  let t = '';
  for await (const b of req) { t += String(b); if (t.length > 4096) throw new Recusa(413, 'Pedido grande demais.'); }
  return t;
}
export const nomeDaMaquina = (): string => hostname().slice(0, 40);
