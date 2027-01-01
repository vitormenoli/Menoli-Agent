import { randomBytes } from 'node:crypto';
import { createReadStream, watch, type FSWatcher } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, dirname, extname, join, sep } from 'node:path';
import type { Previa } from '../nucleo/previa';
import type { Miniapp } from '../nucleo/miniapps';
import { LETRA_LEGIVEL } from './legivel';
import { espiaoDoMiniapp } from './miniapps';
import { PROVA } from './provaDaPagina';
import { guardaSegredo } from './segredo';

const MAX_ABERTAS = 30;
const MAX_PAGINA = 5_000_000;
/** O que uma página usa. O resto da pasta não sai daqui, mesmo que a página peça pelo nome. */
const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};
/** Pode ser um arquivo pessoal que por acaso está na mesma pasta: só enquanto a página não fala com a internet. */
const SO_SEM_INTERNET: Record<string, string> = { '.csv': 'text/csv; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

/**
 * Vai na frente de cada página. Conta os erros para a tela, segura os links para fora, que virariam uma tela de erro no quadro, e dá uma
 * memória de mentira: presa, a página não tem `localStorage`, e muita página pronta quebraria só por isso.
 */
export const ESPIAO = `(() => {
  const dizer = (tipo, texto) => { try { parent.postMessage({ de: 'previa', tipo, texto: String(texto).slice(0, 600) }, '*'); } catch {} };
  const onde = (a, l) => (a ? ' (' + String(a).split('/').pop() + (l ? ', linha ' + l : '') + ')' : '');
  addEventListener('error', (e) => { const alvo = e.target; if (alvo && alvo !== window && (alvo.src || alvo.href)) { const f = String(alvo.src || alvo.href); if (f.startsWith(location.origin)) dizer('erro', 'Não achei ' + decodeURIComponent(f.split('/').slice(5).join('/'))); return; } dizer('erro', (e.message || 'Erro') + onde(e.filename, e.lineno)); }, true);
  let espera; addEventListener('scroll', () => { clearTimeout(espera); espera = setTimeout(() => dizer('rolou', Math.round(scrollX) + ',' + Math.round(scrollY)), 150); }, { passive: true });
  addEventListener('message', (e) => { if (e.source === parent && e.data && e.data.de === 'menoli') scrollTo(Number(e.data.x) || 0, Number(e.data.y) || 0); });
  addEventListener('unhandledrejection', (e) => dizer('erro', (e.reason && e.reason.message) || e.reason || 'Promessa recusada'));
  addEventListener('securitypolicyviolation', (e) => { if (/^(?:https|wss):/.test(e.blockedURI)) dizer('internet', new URL(e.blockedURI).hostname); });
  const c = console.error; console.error = (...a) => { dizer('erro', a.map((x) => (x && x.message) || x).join(' ')); c.apply(console, a); };
  addEventListener('click', (e) => { const a = e.target && e.target.closest && e.target.closest('a[href]'); if (a && /^(?:https?|mailto|tel):/.test(a.href) && !a.href.startsWith(location.origin)) { e.preventDefault(); dizer('link', a.href); } }, true);
  for (const nome of ['localStorage', 'sessionStorage']) { try { window[nome]; } catch { const m = new Map(); Object.defineProperty(window, nome, { value: { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => void m.set(String(k), String(v)), removeItem: (k) => void m.delete(String(k)), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } } }); } }
})();`;

/** Antes de qualquer script da página, na mesma linha, para o número da linha de um erro continuar certo. */
export function comEspiao(html: string, endereco: string): string {
  const marca = `<script src="${endereco}"></script>`;
  const cabeca = /<head(?:\s[^>]*)?>/i.exec(html) ?? /^\ufeff?\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  const i = cabeca ? cabeca.index + cabeca[0].length : 0;
  return html.slice(0, i) + marca + html.slice(i);
}

function politica(porta: number, id: string, internet: boolean, dev: string | undefined): string {
  const casa = [`http://127.0.0.1:${porta}/previa/${id}/`, `http://localhost:${porta}/previa/${id}/`, ...(dev ? [`${dev}/previa/${id}/`] : [])].join(' ');
  const fora = internet ? ' https:' : '';
  return [
    // Sem allow-same-origin: a página não alcança o Menoli, nem os dados dele, nem se alguém abrir o endereço fora do quadro.
    'sandbox allow-scripts allow-forms allow-pointer-lock', "default-src 'none'", `script-src ${casa} 'unsafe-inline' 'unsafe-eval' blob:${fora}`, `style-src ${casa} 'unsafe-inline'${fora}`,
    `img-src ${casa} data: blob:${fora}`, `media-src ${casa} data: blob:${fora}`, `font-src ${casa} data:${fora}`, `connect-src ${casa} data: blob:${internet ? ' https: wss:' : ''}`, `worker-src ${casa} blob:`,
    "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", `frame-ancestors http://127.0.0.1:${porta} http://localhost:${porta}${dev ? ` ${dev}` : ''}`,
  ].join('; ');
}

const cabecalhosDaPagina = (porta: number, id: string, internet: boolean, dev: string | undefined): Record<string, string> => ({
  'content-security-policy': politica(porta, id, internet, dev), 'permissions-policy': 'microphone=(), camera=(), geolocation=(), clipboard-read=()', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store',
  // A página presa conta como outro site. Quem tem o endereço, que é um segredo sorteado, é só ela.
  'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin',
});

interface Guardada extends Previa { raiz: string; vigias: Map<string, FSWatcher>; relogio?: NodeJS.Timeout }

/** Páginas do disco, mostradas dentro do app em um quadro sem poder nenhum. */
export class Previas {
  private readonly abertas = new Map<string, Guardada>();
  /** Páginas em teste, que ainda não foram para o disco. */
  private readonly emTeste = new Map<string, string>();
  /** A última que a janela mostrou: é a "essa página" de quem está olhando para ela. */
  private vista = '';

  constructor(private readonly mudou: (id: string) => void, private readonly miniapps?: { de(caminho: string): Miniapp | undefined; guardado(id: string): Record<string, string>; internet(id: string, sim: boolean): void }) {}

  /** `caminho` já foi conferido. A mesma página continua com o mesmo endereço. */
  async abrir(caminho: string): Promise<Previa> {
    const real = await realpath(caminho);
    let p = [...this.abertas.values()].find((x) => x.caminho === real);
    if (!p) {
      p = { id: randomBytes(24).toString('base64url'), nome: basename(real), caminho: real, raiz: dirname(real), internet: this.miniapps?.de(real)?.internet === true, vigias: new Map() };
      this.guardar(p);
    }
    return this.dados(p);
  }
  /** Um servidor da pessoa, neste PC. A página é dele: o quadro busca direto lá, e nada passa por aqui. */
  endereco(endereco: string): Previa {
    let p = [...this.abertas.values()].find((x) => x.endereco === endereco);
    if (!p) {
      p = { id: randomBytes(24).toString('base64url'), nome: new URL(endereco).host, caminho: '', endereco, raiz: '', internet: true, vigias: new Map() };
      this.guardar(p);
    }
    return this.dados(p);
  }
  private guardar(p: Guardada): void {
    this.abertas.set(p.id, p);
    for (const velha of [...this.abertas.keys()].slice(0, -MAX_ABERTAS)) this.fechar(velha);
  }
  get ultima(): Previa | null { return this.ver(this.vista); }
  ver(id: string): Previa | null { const p = this.abertas.get(id); return p ? this.dados(p) : null; }
  private dados = ({ id, nome, caminho, internet, endereco }: Guardada): Previa => {
    const m = caminho ? this.miniapps?.de(caminho) : undefined;
    return { id, nome, caminho, internet, ...(endereco ? { endereco } : {}), ...(m ? { miniapp: { id: m.id, nome: m.nome, icone: m.icone, ia: m.ia === true } } : {}) };
  };

  /** Só com um clique da pessoa. */
  internet(id: string, sim: boolean): Previa | null {
    const p = this.abertas.get(id);
    if (!p?.raiz) return null;
    p.internet = sim;
    const m = this.miniapps?.de(p.caminho);
    if (m) this.miniapps!.internet(m.id, sim);
    return this.dados(p);
  }

  /** A página fica em `/previa/<id>/prova.html` até a função devolvida rodar. */
  emprestar(id: string, html: string): () => void {
    this.emTeste.set(id, html);
    return () => { this.emTeste.delete(id); };
  }
  private servirTeste(id: string, arquivo: string, html: string, res: ServerResponse, porta: number, dev?: string): boolean {
    const js = arquivo === '~espiao.js';
    if (!js && arquivo !== 'prova.html') return false;
    res.writeHead(200, { ...cabecalhosDaPagina(porta, id, false, dev), 'content-type': TIPOS[js ? '.js' : '.html']! });
    res.end(js ? espiaoDoMiniapp({}) + ESPIAO + PROVA : comEspiao(html, `/previa/${id}/~espiao.js`));
    return true;
  }

  fechar(id: string): void {
    const p = this.abertas.get(id);
    if (!p) return;
    this.abertas.delete(id);
    clearTimeout(p.relogio);
    for (const v of p.vigias.values()) v.close();
  }
  fecharTodas(): void { for (const id of [...this.abertas.keys()]) this.fechar(id); }

  /** Atende /previa/<id>/<arquivo>. Falso: não existe. */
  async servir(caminho: string, req: IncomingMessage, res: ServerResponse, porta: number, dev?: string): Promise<boolean> {
    const m = /^\/previa\/([\w-]{32})\/(.+)$/.exec(caminho), teste = m ? this.emTeste.get(m[1]!) : undefined;
    if (m && teste !== undefined) return this.servirTeste(m[1]!, m[2]!, teste, res, porta, dev);
    const p = m ? this.abertas.get(m[1]!) : undefined;
    if (!m || !p?.raiz) return false;
    const cab = cabecalhosDaPagina(porta, p.id, p.internet, dev);
    if (m[2] === '~espiao.js') {
      const mini = this.miniapps?.de(p.caminho);
      res.writeHead(200, { ...cab, 'content-type': TIPOS['.js']! });
      res.end(mini ? espiaoDoMiniapp(this.miniapps!.guardado(mini.id)) + LETRA_LEGIVEL + ESPIAO : ESPIAO);
      return true;
    }
    let pedido: string;
    try { pedido = decodeURIComponent(m[2]!); } catch { return false; }
    if (/[\u0000-\u001f\\:]/.test(pedido) || pedido.split('/').some((x) => x.startsWith('.'))) return false;
    const real = await realpath(join(p.raiz, pedido)).catch(() => '');
    // Um atalho dentro da pasta não leva para fora dela.
    if (!real.startsWith(p.raiz.endsWith(sep) ? p.raiz : p.raiz + sep) || guardaSegredo(real)) return false;
    const ext = extname(real).toLowerCase();
    const tipo = TIPOS[ext] ?? (p.internet ? undefined : SO_SEM_INTERNET[ext]);
    const e = tipo ? await stat(real).catch(() => null) : null;
    if (!tipo || !e?.isFile()) return false;
    this.vigiar(p, dirname(real));
    if (ext === '.html' || ext === '.htm') {
      if (e.size > MAX_PAGINA) return false;
      if (req.method !== 'HEAD') this.vista = p.id;
      const pagina = Buffer.from(comEspiao(await readFile(real, 'utf8'), `/previa/${p.id}/~espiao.js`));
      res.writeHead(200, { ...cab, 'content-type': tipo, 'content-length': pagina.length });
      res.end(req.method === 'HEAD' ? undefined : pagina);
      return true;
    }
    // Vídeo e áudio pedem um pedaço por vez.
    const faixa = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const de = faixa ? Number(faixa[1]) : 0;
    const ate = faixa?.[2] ? Math.min(Number(faixa[2]), e.size - 1) : e.size - 1;
    if (faixa && de > ate) { res.writeHead(416, { ...cab, 'content-range': `bytes */${e.size}` }); res.end(); return true; }
    res.writeHead(faixa ? 206 : 200, { ...cab, 'content-type': tipo, 'content-length': Math.max(0, ate - de + 1), 'accept-ranges': 'bytes', ...(faixa ? { 'content-range': `bytes ${de}-${ate}/${e.size}` } : {}) });
    if (req.method === 'HEAD' || !e.size) { res.end(); return true; }
    createReadStream(real, { start: de, end: ate }).on('error', () => res.destroy()).pipe(res);
    return true;
  }

  /** Só as pastas que a página usou de verdade: um projeto pode ter milhares de outras. */
  private vigiar(p: Guardada, pasta: string): void {
    if (p.vigias.has(pasta) || p.vigias.size >= 8) return;
    try {
      const v = watch(pasta, { persistent: false }, (_e, nome) => {
        if (nome && !(extname(String(nome)).toLowerCase() in TIPOS)) return;
        clearTimeout(p.relogio);
        // Salvar um arquivo dá vários avisos seguidos.
        p.relogio = setTimeout(() => this.mudou(p.id), 250);
        p.relogio.unref();
      });
      v.on('error', () => { v.close(); p.vigias.delete(pasta); });
      p.vigias.set(pasta, v);
    } catch { /* sem aviso, a pessoa ainda tem o botão de recarregar */ }
  }
}
