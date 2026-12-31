import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';

interface Fontes { raiz: string; origem: string; anotar(linha: string): void; aoServidor(m: unknown): void }

const [LARGURA, ALTURA] = [272, 250];

/** Abre a câmera por um instante, com a imagem à vista, tira uma foto e fecha. Fechou a janelinha, fechou a câmera. */
export class FotoDaWebcam {
  private j: BrowserWindow | null = null;
  private pedido: { n: number; camera: number } | null = null;

  constructor(private readonly f: Fontes) {}

  ehDela(c: Electron.WebContents | null): boolean { return c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents; }

  receber(m: unknown): void {
    const p = Object(m) as { fazer?: string; n?: number; camera?: number };
    if (p.fazer === 'foto') this.abrir({ n: Number(p.n), camera: Number(p.camera) || 0 });
    else if (p.fazer === 'fechar' && p.n === this.pedido?.n) this.fechar();
  }

  daPagina(m: unknown): void {
    const p = Object(m) as { fazer?: string; texto?: unknown; foto?: unknown };
    if (p.fazer === 'pronta') this.j?.webContents.send('mao', { tipo: 'foto', camera: this.pedido?.camera ?? 0 });
    else if (p.fazer === 'foto') this.acabar({ foto: p.foto });
    else if (p.fazer === 'falhou') this.acabar({ erro: String(p.texto).slice(0, 300) });
    else if (p.fazer === 'desligar') this.acabar({ erro: 'Você fechou a câmera antes da foto.' });
  }

  fechar(): void {
    const j = this.j;
    this.j = null;
    this.pedido = null;
    if (j && !j.isDestroyed()) j.destroy();
  }

  private acabar(r: { foto?: unknown; erro?: string }): void {
    const n = this.pedido?.n;
    this.fechar();
    if (n !== undefined) this.f.aoServidor({ n, ...r });
  }

  private abrir(pedido: { n: number; camera: number }): void {
    this.fechar();
    const a = screen.getPrimaryDisplay().workArea;
    const j = new BrowserWindow({
      show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
      x: a.x + 16, y: a.y + a.height - ALTURA - 16, width: LARGURA, height: ALTURA, title: 'Câmera do Menoli', ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteMao.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    this.j = j;
    this.pedido = pedido;
    j.setAlwaysOnTop(true, 'screen-saver');
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.once('ready-to-show', () => { if (this.j === j) j.showInactive(); });
    const falhou = (motivo: string) => { if (this.j === j) { this.f.anotar(`[webcam] ${motivo}`); this.acabar({ erro: 'Não consegui abrir a câmera.' }); } };
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A página caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A página não abriu (código ${codigo}).`); });
    j.on('closed', () => { if (this.j === j) this.acabar({ erro: 'Você fechou a câmera antes da foto.' }); });
    j.loadURL(`${this.f.origem}/mao.html#foto`).catch(() => undefined);
  }
}
