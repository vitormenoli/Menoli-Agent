import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { lerFaixa, lugarDaFaixa, type EstadoDaFaixa, type Retangulo } from '../nucleo/legenda';
import { JANELINHAS } from './janelinhas';

interface Fontes { raiz: string; origem: string; anotar(linha: string): void; /** Ligou ou desligou: o menu da bandeja acompanha. */ aoMudar(): void }

/** A legenda por cima dos outros programas. O mouse e o teclado passam por ela, e a página não tem token, microfone nem como responder. */
export class FaixaDaLegenda {
  private j: BrowserWindow | null = null;
  private e: EstadoDaFaixa | null = null;
  private onde = '';
  /** A página já escuta. No `did-finish-load`, o `isLoading` do Electron ainda diz que não. */
  private pronta = false;

  constructor(private readonly f: Fontes) {
    const arrumar = () => { this.onde = ''; this.aplicar(); };
    screen.on('display-removed', arrumar);
    screen.on('display-added', arrumar);
    screen.on('display-metrics-changed', arrumar);
  }

  ehDela(c: Electron.WebContents | null): boolean { return c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents; }

  /** O que a página principal conta. Nulo quando a legenda desliga: a janela some de vez. */
  contar(m: unknown): void {
    const antes = this.ligada, eraDaLive = this.daLive;
    this.e = lerFaixa(m);
    this.aplicar();
    if (antes !== this.ligada || eraDaLive !== this.daLive) this.f.aoMudar();
  }

  get ligada(): boolean { return this.e !== null; }
  get daLive(): boolean { return this.e?.daLive === true; }

  fechar(): void {
    const j = this.j;
    this.j = null;
    this.e = null;
    this.onde = '';
    if (j && !j.isDestroyed()) j.destroy();
  }

  /** O principal primeiro, e os outros da esquerda para a direita. */
  private monitores(): Retangulo[] {
    const p = screen.getPrimaryDisplay();
    return [p, ...screen.getAllDisplays().filter((d) => d.id !== p.id).sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)].map((d) => d.bounds);
  }

  private aplicar(): void {
    if (!this.e) return this.fechar();
    const j = this.j && !this.j.isDestroyed() ? this.j : this.abrir();
    if (!this.pronta) return;
    const { escala, ...lugar } = lugarDaFaixa(this.monitores(), this.e);
    const agora = JSON.stringify(lugar);
    if (agora !== this.onde) { this.onde = agora; j.setBounds(lugar); }
    if (!j.isVisible()) { j.showInactive(); j.setAlwaysOnTop(true, 'screen-saver'); }
    j.webContents.send('legenda', { ...this.e, escala });
  }

  private abrir(): BrowserWindow {
    const j = new BrowserWindow({
      width: 800, height: 200, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, maximizable: false, minimizable: false, fullscreenable: false,
      focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Legenda do Menoli',
      ...(process.platform === 'win32' ? { type: 'toolbar' } : process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteLegenda.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    this.j = j;
    this.onde = '';
    this.pronta = false;
    // Por cima de vídeo em tela cheia também.
    j.setAlwaysOnTop(true, 'screen-saver');
    j.setIgnoreMouseEvents(true);
    if (process.platform === 'darwin') j.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.webContents.on('did-finish-load', () => { if (this.j !== j) return; this.pronta = true; this.aplicar(); });
    // Sem a faixa, a legenda continua aparecendo dentro do aplicativo. Na próxima frase ela tenta abrir de novo.
    const falhou = (motivo: string) => {
      if (this.j !== j) return;
      this.j = null;
      this.f.anotar(`[legenda] ${motivo}`);
      if (!j.isDestroyed()) j.destroy();
    };
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A faixa caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A faixa não abriu (código ${codigo}).`); });
    j.on('closed', () => falhou('A faixa foi fechada por fora.'));
    j.loadURL(`${this.f.origem}/legenda.html`).catch(() => undefined);
    return j;
  }
}
