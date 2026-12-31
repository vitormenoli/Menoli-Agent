import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';

interface Fontes { raiz: string; origem: string; anotar(linha: string): void; aoServidor(m: unknown): void; aoMudar(): void }

const [LARGURA, ALTURA] = [272, 250];

/**
 * Abre a câmera por um instante, com a imagem à vista, tira uma foto e fecha. Fechou a janelinha, fechou a câmera.
 * Com a opção de deixar ligada, uma página escondida segura a câmera aberta, e a foto sai dela na hora: quem avisa é o ícone aceso na janela grande e o menu perto do relógio.
 */
export class FotoDaWebcam {
  private j: BrowserWindow | null = null;
  private pedido: { n: number; camera: number } | null = null;
  private fixa: { j: BrowserWindow; camera: number; abriu: boolean; foto: number | null } | null = null;

  constructor(private readonly f: Fontes) {}

  get ligada(): boolean { return this.fixa?.abriu === true; }
  ehDela(c: Electron.WebContents | null): boolean { return this.ehDaFixa(c) || (c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents); }
  private ehDaFixa(c: Electron.WebContents | null): boolean { return c !== null && this.fixa !== null && !this.fixa.j.isDestroyed() && c === this.fixa.j.webContents; }

  receber(m: unknown): void {
    const p = Object(m) as { fazer?: string; n?: number; camera?: number };
    const camera = Number(p.camera) || 0;
    if (p.fazer === 'foto') {
      if (this.fixa?.abriu && this.fixa.camera === camera) { this.fixa.foto = Number(p.n); this.fixa.j.webContents.send('mao', { tipo: 'foto', camera }); } else this.abrir({ n: Number(p.n), camera });
    } else if (p.fazer === 'fechar') {
      if (p.n === this.pedido?.n) this.fecharFoto();
      if (this.fixa && p.n === this.fixa.foto) this.fixa.foto = null;
    } else if (p.fazer === 'ligar') this.ligar(camera);
    else if (p.fazer === 'desligar') this.largar();
  }

  /** Clique no menu perto do relógio. */
  desligar(): void { this.largar(); this.f.aoServidor({ sempre: 'desligou' }); }

  daPagina(c: Electron.WebContents, m: unknown): void {
    const p = Object(m) as { fazer?: string; texto?: unknown; foto?: unknown };
    if (this.ehDaFixa(c)) {
      const f = this.fixa!;
      if (p.fazer === 'pronta') f.j.webContents.send('mao', { tipo: 'ligar', camera: f.camera });
      else if (p.fazer === 'abriu') { f.abriu = true; this.f.aoServidor({ sempre: 'abriu' }); this.f.aoMudar(); }
      else if (p.fazer === 'foto' && f.foto !== null) { this.f.aoServidor({ n: f.foto, foto: p.foto }); f.foto = null; }
      else if (p.fazer === 'falhou') this.caiu(String(p.texto).slice(0, 300));
      return;
    }
    if (p.fazer === 'pronta') this.j?.webContents.send('mao', { tipo: 'foto', camera: this.pedido?.camera ?? 0 });
    else if (p.fazer === 'foto') this.acabar({ foto: p.foto });
    else if (p.fazer === 'falhou') this.acabar({ erro: String(p.texto).slice(0, 300) });
    else if (p.fazer === 'desligar') this.acabar({ erro: 'Você fechou a câmera antes da foto.' });
  }

  fechar(): void { this.fecharFoto(); this.largar(); }

  private ligar(camera: number): void {
    this.largar();
    const j = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, focusable: false, title: 'Câmera do Menoli', webPreferences: this.pagina() });
    this.fixa = { j, camera, abriu: false, foto: null };
    const falhou = (motivo: string) => { if (this.fixa?.j === j) { this.f.anotar(`[webcam] ${motivo}`); this.caiu('Não consegui abrir a câmera.'); } };
    this.cuidar(j, falhou);
    j.on('closed', () => { if (this.fixa?.j === j) falhou('A página da câmera ligada fechou.'); });
    j.loadURL(`${this.f.origem}/mao.html#ligada`).catch(() => undefined);
  }

  private caiu(erro: string): void {
    const foto = this.fixa?.foto ?? null;
    this.largar();
    if (foto !== null) this.f.aoServidor({ n: foto, erro });
    this.f.aoServidor({ sempre: 'falhou', erro });
  }

  private largar(): void {
    const f = this.fixa;
    if (!f) return;
    this.fixa = null;
    if (!f.j.isDestroyed()) f.j.destroy();
    this.f.aoMudar();
  }

  private pagina(): Electron.WebPreferences { return { preload: join(this.f.raiz, 'dist-app', 'ponteMao.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false }; }

  private cuidar(j: BrowserWindow, falhou: (motivo: string) => void): void {
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A página caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A página não abriu (código ${codigo}).`); });
  }

  private fecharFoto(): void {
    const j = this.j;
    this.j = null;
    this.pedido = null;
    if (j && !j.isDestroyed()) j.destroy();
  }

  private acabar(r: { foto?: unknown; erro?: string }): void {
    const n = this.pedido?.n;
    this.fecharFoto();
    if (n !== undefined) this.f.aoServidor({ n, ...r });
  }

  private abrir(pedido: { n: number; camera: number }): void {
    this.fecharFoto();
    const a = screen.getPrimaryDisplay().workArea;
    const j = new BrowserWindow({
      show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
      x: a.x + 16, y: a.y + a.height - ALTURA - 16, width: LARGURA, height: ALTURA, title: 'Câmera do Menoli', ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: this.pagina(),
    });
    this.j = j;
    this.pedido = pedido;
    j.setAlwaysOnTop(true, 'screen-saver');
    j.once('ready-to-show', () => { if (this.j === j) j.showInactive(); });
    const falhou = (motivo: string) => { if (this.j === j) { this.f.anotar(`[webcam] ${motivo}`); this.acabar({ erro: 'Não consegui abrir a câmera.' }); } };
    this.cuidar(j, falhou);
    j.on('closed', () => { if (this.j === j) this.acabar({ erro: 'Você fechou a câmera antes da foto.' }); });
    j.loadURL(`${this.f.origem}/mao.html#foto`).catch(() => undefined);
  }
}
