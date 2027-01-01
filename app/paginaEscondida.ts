import { BrowserWindow, session, type Session } from 'electron';
import { barrado, PORTA_DO_CELULAR } from '../nucleo/navegador';
import { noSite } from '../nucleo/regras';
import { lerPedidoDePagina, MAX_HTML, type PaginaAberta } from '../nucleo/paginaEscondida';

const SESSAO = 'pagina-escondida';
/** O que só gasta a internet da pessoa, porque ninguém vai ver esta página. */
const PESADOS: ReadonlySet<string> = new Set(['image', 'media', 'font', 'object', 'ping']);
/** A página que fica sem mudar por este tempo já mostrou o que tinha. */
const PAROU_MS = 700;
const pausa = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });

/**
 * Abre uma página que só existe depois do JavaScript, lê e fecha. Ninguém vê, e ela não sabe nada da pessoa: começa sem login e sem cookie,
 * e o que ela guardar some no fim. Também se apresenta pelo nome, e quem não quiser ser lido recusa.
 */
export class PaginasEscondidas {
  /** Uma sessão para cada página aberta ao mesmo tempo, que se esvazia no fim. */
  private readonly sessoes: Array<{ s: Session; livre: boolean }> = [];
  private readonly abertas = new Map<number, BrowserWindow>();
  /** Os sites que uma regra da pessoa fechou, para cada página aberta. */
  private readonly fechados = new Map<number, string[]>();

  constructor(private readonly o: { origem: string; versao: string; responder(n: number, r: PaginaAberta | null): void }) {}

  ehPagina(s: Session): boolean { return this.sessoes.some((x) => x.s === s); }
  /** Nenhuma página daqui foi a pessoa que digitou: nada dela chega na rede de casa. */
  private barrada(url: string): boolean { return barrado(url, 'https://desconhecido.invalid', [Number(new URL(this.o.origem).port), PORTA_DO_CELULAR]) !== null; }

  private sessao(): { s: Session; livre: boolean } {
    const livre = this.sessoes.find((x) => x.livre);
    if (livre) { livre.livre = false; return livre; }
    const s = session.fromPartition(`${SESSAO}-${this.sessoes.length}`), nova = { s, livre: false };
    s.setPermissionRequestHandler((_w, _p, responder) => responder(false));
    s.setPermissionCheckHandler(() => false);
    s.setDevicePermissionHandler(() => false);
    s.setUserAgent(`${s.getUserAgent().replace(/ (?:Electron|Menoli|menoli-assistente)\/\S+/gi, '')} MenoliAgent/${this.o.versao}`, 'pt-BR,pt,en');
    s.on('will-download', (e) => e.preventDefault());
    s.webRequest.onBeforeRequest((d, responder) => {
      const sites = d.resourceType === 'mainFrame' ? this.fechados.get(d.webContentsId ?? -1) ?? [] : [];
      responder({ cancel: PESADOS.has(d.resourceType) || this.barrada(d.url) || sites.some((x) => noSite(x, d.url)) });
    });
    this.sessoes.push(nova);
    return nova;
  }

  receber(m: unknown): void {
    const p = lerPedidoDePagina(m);
    if (!p) return;
    if ('parar' in p) { this.abertas.get(p.n)?.destroy(); return; }
    void this.abrir(p.n, p.url, p.ms, p.proibidos).then((r) => this.o.responder(p.n, r), () => this.o.responder(p.n, null));
  }

  private async abrir(n: number, url: string, ms: number, proibidos: string[]): Promise<PaginaAberta | null> {
    const sessao = this.sessao(), j = new BrowserWindow({ show: false, width: 1280, height: 1600, skipTaskbar: true, focusable: false, webPreferences: { session: sessao.s, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, disableDialogs: true, autoplayPolicy: 'document-user-activation-required' } });
    const w = j.webContents, ate = Date.now() + ms;
    let status = 0;
    this.abertas.set(n, j);
    this.fechados.set(w.id, proibidos);
    try {
      w.setAudioMuted(true);
      w.setWindowOpenHandler(() => ({ action: 'deny' }));
      w.on('will-prevent-unload', (e) => e.preventDefault());
      w.on('did-navigate', (_e, _u, codigo) => { status = codigo; });
      const pronta = new Promise<void>((ok) => { w.once('dom-ready', () => ok()); w.once('destroyed', () => ok()); w.once('render-process-gone', () => ok()); });
      // Um desvio interrompe o primeiro endereço, e isso não é erro: quem diz se abriu é o dom-ready.
      void w.loadURL(url).catch((e: { code?: string }) => { if (e.code !== 'ERR_ABORTED' && !j.isDestroyed() && !status) j.destroy(); });
      await Promise.race([pronta, pausa(ms)]);
      if (j.isDestroyed() || !status) return null;
      let antes = -1, desde = Date.now();
      // Vazia, ela ainda vai montar o texto. Com pouco, pode ser só um "carregando".
      while (status < 400 && Date.now() < ate && !j.isDestroyed()) {
        const agora = Number(await Promise.race([w.executeJavaScriptInIsolatedWorld(1007, [{ code: 'document.body ? document.body.innerText.length : 0' }]), pausa(1500).then(() => antes)]));
        if (agora !== antes) { antes = agora; desde = Date.now(); } else if (agora > 0 && Date.now() - desde >= (agora > 400 ? PAROU_MS : 3 * PAROU_MS)) break;
        await pausa(150);
      }
      if (j.isDestroyed()) return null;
      const html = await Promise.race([w.executeJavaScriptInIsolatedWorld(1007, [{ code: `document.documentElement.outerHTML.slice(0, ${MAX_HTML})` }]) as Promise<unknown>, pausa(3000).then(() => null)]);
      return typeof html === 'string' && !this.barrada(w.getURL()) ? { endereco: w.getURL(), status, html } : null;
    } finally {
      this.abertas.delete(n);
      this.fechados.delete(w.id);
      if (!j.isDestroyed()) j.destroy();
      await Promise.all([sessao.s.clearStorageData(), sessao.s.clearCache()]).catch(() => undefined);
      sessao.livre = true;
    }
  }

  fechar(): void { for (const j of this.abertas.values()) if (!j.isDestroyed()) j.destroy(); this.abertas.clear(); }
}
