import { BrowserWindow, dialog, session, shell, type Session, type WebContents } from 'electron';
import { lookup } from 'node:dns/promises';
import { join } from 'node:path';
import { enderecoGuardado, lerEnderecoDaNuvem, type TesteDaNuvem } from '../nucleo/hospedar';
import { barrado, daCasaDaPessoa, PORTA_DO_CELULAR } from '../nucleo/navegador';

/** O login do servidor fica aqui, separado do Menoli deste PC e do navegador dele. */
export const SESSAO_DA_NUVEM = 'persist:nuvem';
const PRAZO = 12_000;
const MAX_RESPOSTA = 2000;

interface Fontes { raiz: string; origem: string; anotar(linha: string): void; aoMudar(): void }

/**
 * A janela do Menoli que mora no servidor da pessoa. É um site como outro qualquer: sem ponte, sem microfone e sem câmera,
 * preso no endereço dela e sem chegar no Menoli deste PC nem na rede da casa.
 */
export class JanelaDaNuvem {
  private j: BrowserWindow | null = null;
  private url = '';
  private readonly s: Session;
  private readonly portas: number[];

  constructor(private readonly f: Fontes) {
    this.portas = [Number(new URL(f.origem).port), PORTA_DO_CELULAR];
    this.s = session.fromPartition(SESSAO_DA_NUVEM);
    const pode = (p: string) => p === 'clipboard-sanitized-write';
    this.s.setPermissionRequestHandler((_w, p, responder) => responder(pode(p)));
    this.s.setPermissionCheckHandler((_w, p) => pode(p));
    this.s.setDevicePermissionHandler(() => false);
    this.s.webRequest.onBeforeRequest((d, responder) => responder({ cancel: barrado(d.url, this.url || d.url, this.portas) !== null }));
  }

  /** O endereço ligado agora, ou vazio quando a pessoa usa só este PC. */
  get endereco(): string { return this.url; }
  ehPagina(w: WebContents): boolean { return w.session === this.s; }

  /** O que está na configuração. Mudou ou desligou: a janela antiga fecha. */
  contar(v: unknown): void {
    const url = enderecoGuardado(v) ?? '';
    if (url === this.url) return;
    this.fechar();
    this.url = url;
    this.f.aoMudar();
  }

  /** Só pergunta "você é um Menoli?". Nada da pessoa vai junto. */
  async testar(texto: unknown, casa: boolean): Promise<TesteDaNuvem> {
    const r = lerEnderecoDaNuvem(String(texto));
    if (!('url' in r)) return 'endereco';
    const nome = new URL(r.url).hostname;
    // Um nome da internet também pode apontar para dentro da casa.
    const perto = r.casa || await lookup(nome.replace(/^\[|\]$/g, ''), { all: true }).then((l) => l.some((x) => daCasaDaPessoa(x.address)), () => false);
    if (perto && !casa) return 'casa';
    try {
      const resposta = await this.s.fetch(`${r.url}/porta/saude`, { redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(PRAZO) });
      if (!resposta.ok || !resposta.body) return 'nao_e';
      let lido = '';
      const leitor = resposta.body.getReader(), letras = new TextDecoder();
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        lido += letras.decode(value, { stream: true });
        if (lido.length > MAX_RESPOSTA) { await leitor.cancel(); return 'nao_e'; }
      }
      try { return (JSON.parse(lido) as { ok?: unknown } | null)?.ok === true ? 'ok' : 'nao_e'; } catch { return 'nao_e'; }
    } catch (e) {
      const porque = e instanceof Error ? e.message : '';
      return /ERR_CERT|ERR_SSL/.test(porque) ? 'certificado' : /redirect/i.test(porque) ? 'nao_e' : 'fora';
    }
  }

  abrir(): void {
    if (!this.url) return;
    if (this.j) { if (this.j.isMinimized()) this.j.restore(); this.j.show(); this.j.focus(); return; }
    const nome = new URL(this.url).host;
    const j = new BrowserWindow({
      width: 1180, height: 780, minWidth: 380, minHeight: 560, backgroundColor: '#050807', title: `Menoli na nuvem (${nome})`, icon: join(this.f.raiz, 'build', 'icon.png'), autoHideMenuBar: true,
      webPreferences: { session: this.s, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false },
    });
    this.j = j;
    // O título é sempre o endereço de verdade: é nele que a pessoa digita a senha.
    j.on('page-title-updated', (e) => e.preventDefault());
    j.on('closed', () => { if (this.j === j) this.j = null; });
    j.webContents.on('did-fail-load', (_e, codigo, _texto, _url, principal) => {
      if (!principal || codigo === -3) return;
      this.f.anotar(`[nuvem] A página não abriu (código ${codigo}).`);
      void this.naoAbriu(j);
    });
    this.carregar(j);
  }

  fechar(): void { const j = this.j; this.j = null; if (j && !j.isDestroyed()) j.destroy(); }

  /** As regras de qualquer página desta sessão. */
  guardar(w: WebContents): void {
    const dela = (url: string): boolean => { try { return this.url !== '' && new URL(url).origin === this.url; } catch { return false; } };
    const paraFora = (url: string): void => { if (/^https:\/\//.test(url)) void shell.openExternal(url); };
    w.setWindowOpenHandler(({ url }) => { paraFora(url); return { action: 'deny' }; });
    w.on('will-navigate', (e, url) => { if (!dela(url)) { e.preventDefault(); paraFora(url); } });
    w.on('will-redirect', (e, url, _mesma, principal) => { if (principal && !dela(url)) e.preventDefault(); });
    w.on('will-attach-webview', (e) => e.preventDefault());
  }

  private carregar(j: BrowserWindow): void { j.loadURL(`${this.url}/`).catch(() => undefined); }

  private async naoAbriu(j: BrowserWindow): Promise<void> {
    const { response } = await dialog.showMessageBox(j, {
      type: 'warning', title: 'Menoli na nuvem', message: 'O seu servidor não respondeu.', detail: 'Veja se ele está ligado e se este PC está na internet. O Menoli deste PC continua funcionando.', buttons: ['Tentar de novo', 'Fechar'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (j.isDestroyed()) return;
    if (response === 0) this.carregar(j); else this.fechar();
  }
}
