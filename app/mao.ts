import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { lerQuadro, MAO_ESQUECIDA, nosMonitores, type ConfigMao, type Gesto, type Quadro } from '../nucleo/mao';
import { JANELINHAS } from './janelinhas';

interface Fontes {
  raiz: string; origem: string;
  anotar(linha: string): void;
  aoServidor(m: unknown): void;
  /** Abriu ou fechou: o menu da bandeja acompanha. */
  aoMudar(): void;
  grande(): BrowserWindow | null;
}

/** O relógio do Windows anda de 15,6 em 15,6 ms: pedir 16 faz ele bater só a cada 31. */
const PASSO = 15;
/** Em quantos milissegundos o cursor anda dois terços do caminho. A câmera manda 30 quadros por segundo e a tela mostra 60. */
const PUXA = 33;
const CURSOR = 72;
const [LARGURA, ALTURA] = [430, 80];
/** Pegar o Menoli por esta faixa, no alto, leva a janela dele. No resto, a mão gira o núcleo. */
const FAIXA_DO_ALTO = 56;

const janelinha = { show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true } as const;

/**
 * A câmera do controle com a mão. A janelinha que lê a câmera fica sempre à vista, com o botão de desligar, e só manda números.
 * Fechou a janelinha, fechou a câmera.
 */
export class CameraDaMao {
  private camera: BrowserWindow | null = null;
  private cursores: Array<{ j: BrowserWindow; x: number; y: number; jeito: string }> = [];
  private config: ConfigMao | null = null;
  private relogio: NodeJS.Timeout | null = null;
  private maos: Quadro['maos'] = [];
  private viuEm = 0;
  private andouEm = 0;
  private alvo = '';
  private quer: { x: number; y: number; f: number } | null = null;
  private vai: { x: number; y: number; f: number } | null = null;

  constructor(private readonly f: Fontes) {}

  get ligada(): boolean { return this.camera !== null; }
  /** Só esta página pode pedir a câmera. */
  ehDaCamera(c: Electron.WebContents | null): boolean { return c !== null && this.camera !== null && !this.camera.isDestroyed() && c === this.camera.webContents; }
  ehDela(c: Electron.WebContents | null): boolean { return this.ehDaCamera(c) || this.cursores.some(({ j }) => !j.isDestroyed() && j.webContents === c); }

  /** Pedidos do servidor. `abrir` só vem do clique no cartão. */
  receber(m: unknown): void {
    const p = Object(m) as { fazer?: string; config?: ConfigMao; alvo?: string };
    if (p.fazer === 'fechar') this.fechar();
    else if (p.fazer === 'abrir' && p.config) this.abrir(p.config);
    else if (p.fazer === 'ajustar' && p.config) { this.config = p.config; this.contar({ tipo: 'config', config: p.config }); }
    else if (p.fazer === 'alvo') {
      this.alvo = String(p.alvo);
      this.contar({ tipo: 'alvo', alvo: this.alvo });
      if (this.alvo === 'eu') this.girar(0, 0, 1);
    }
  }

  /** O que a página da câmera conta. */
  daPagina(m: unknown): void {
    const p = Object(m) as { fazer?: string; texto?: string };
    if (p.fazer === 'pronta') { if (this.config) this.contar({ tipo: 'config', config: this.config }); }
    else if (p.fazer === 'abriu') { this.viuEm = Date.now(); this.f.aoServidor({ fazer: 'abriu' }); }
    else if (p.fazer === 'desligar') this.sair('Câmera desligada.');
    else if (p.fazer === 'falhou') this.sair(String(p.texto).slice(0, 300), true);
  }

  quadro(m: unknown): void {
    const q = lerQuadro(m);
    if (!q || !this.camera) return;
    this.maos = q.maos;
    if (q.maos.some(Boolean)) this.viuEm = Date.now();
    for (const g of q.gestos) this.gesto(g);
  }

  /** Avisa o servidor também: ele solta a janela que estava na mão. */
  sair(motivo: string, erro = false): void {
    if (!this.camera) return;
    this.fechar();
    this.f.aoServidor({ fazer: 'fechou', motivo, erro });
  }

  fechar(): void {
    const abertas = [this.camera, ...this.cursores.map((c) => c.j)];
    if (this.relogio) clearInterval(this.relogio);
    if (this.alvo === 'eu') this.girar(null);
    this.relogio = null;
    this.camera = null;
    this.cursores = [];
    this.maos = [];
    this.alvo = '';
    this.quer = this.vai = null;
    for (const j of abertas) if (j && !j.isDestroyed()) j.destroy();
    if (abertas[0]) this.f.aoMudar();
  }

  private gesto(g: Gesto): void {
    const p = nosMonitores(g, screen.getAllDisplays().map((d) => d.bounds));
    if (g.fazer === 'pegar') {
      this.alvo = '';
      this.vai = this.quer = { ...p, f: 1 };
      const j = this.f.grande();
      const b = j && j.isVisible() && !j.isMinimized() ? j.getBounds() : null;
      const noNucleo = b !== null && p.y >= b.y + FAIXA_DO_ALTO;
      const eu = noNucleo ? j!.getNativeWindowHandle().readBigUInt64LE().toString() : '0';
      this.f.aoServidor({ fazer: 'pegar', ...screen.dipToScreenPoint(p), eu });
    } else if (g.fazer === 'mover') this.quer = { ...p, f: g.f };
    else {
      if (this.alvo === 'eu') this.girar(null);
      this.alvo = '';
      this.quer = this.vai = null;
      this.f.aoServidor({ fazer: 'soltar' });
    }
  }

  private andar(): void {
    if (Date.now() - this.viuEm > MAO_ESQUECIDA) return this.sair('Faz 10 minutos que não vejo a sua mão, então desliguei a câmera.');
    // Pelo tempo, e não por batida: com o PC ocupado, o relógio atrasa e a mão não pode ficar pesada.
    const agora = performance.now();
    const puxa = 1 - Math.exp(-Math.min(100, agora - this.andouEm) / PUXA);
    this.andouEm = agora;
    const { quer, vai } = this;
    if (quer && vai) {
      const novo = { x: vai.x + (quer.x - vai.x) * puxa, y: vai.y + (quer.y - vai.y) * puxa, f: vai.f + (quer.f - vai.f) * puxa };
      const mexeu = Math.abs(novo.x - vai.x) + Math.abs(novo.y - vai.y) > 0.3 || Math.abs(novo.f - vai.f) > 0.002;
      if (mexeu) {
        this.vai = novo;
        if (this.alvo === 'eu') this.girar((novo.x - vai.x), (novo.y - vai.y), novo.f);
        else this.f.aoServidor({ fazer: 'mover', ...screen.dipToScreenPoint({ x: Math.round(novo.x), y: Math.round(novo.y) }), f: Math.max(0.2, Math.min(5, novo.f)) });
      }
    }
    const monitores = screen.getAllDisplays().map((d) => d.bounds);
    this.cursores.forEach((c, i) => {
      const m = this.maos[i];
      if (!m) { if (c.j.isVisible()) c.j.hide(); return; }
      const p = nosMonitores(m, monitores);
      const estava = c.j.isVisible();
      const [x, y] = estava ? [c.x + (p.x - c.x) * puxa, c.y + (p.y - c.y) * puxa] : [p.x, p.y];
      if (!estava || Math.abs(x - c.x) + Math.abs(y - c.y) > 0.3) { c.x = x; c.y = y; c.j.setBounds({ x: Math.round(x - CURSOR / 2), y: Math.round(y - CURSOR / 2), width: CURSOR, height: CURSOR }); }
      if (!estava) { c.j.showInactive(); c.j.setAlwaysOnTop(true, 'screen-saver'); }
      const jeito = !m.fechada ? '' : this.alvo === 'janela' || this.alvo === 'eu' ? 'levando' : ['protegida', 'tela_cheia', 'travada'].includes(this.alvo) ? 'recusou' : 'fechada';
      if (jeito !== c.jeito) { c.jeito = jeito; c.j.webContents.send('mao', { tipo: 'cursor', jeito }); }
    });
  }

  /** Quanto a mão andou por cima do núcleo. Nulo quando ela solta. */
  private girar(dx: number | null, dy = 0, f = 1): void {
    const j = this.f.grande();
    if (j && !j.isDestroyed()) j.webContents.send('mao-nucleo', dx === null ? null : { dx, dy, f });
  }

  private contar(m: unknown): void { if (this.camera && !this.camera.isDestroyed()) this.camera.webContents.send('mao', m); }

  private abrir(config: ConfigMao): void {
    this.fechar();
    this.config = config;
    const a = screen.getPrimaryDisplay().workArea;
    const j = this.nova('', { x: a.x + 16, y: a.y + a.height - ALTURA - 16, width: LARGURA, height: ALTURA, title: 'Câmera do Menoli' });
    this.camera = j;
    this.viuEm = Date.now();
    j.once('ready-to-show', () => { if (this.camera === j) j.showInactive(); });
    j.webContents.on('render-process-gone', (_e, d) => { if (this.camera === j) { this.f.anotar(`[mao] A página da câmera caiu: ${d.reason}.`); this.sair('A câmera parou no meio. Peça de novo.', true); } });
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3 && this.camera === j) { this.f.anotar(`[mao] A página da câmera não abriu (código ${codigo}).`); this.sair('Não consegui abrir a câmera.', true); } });
    j.on('closed', () => { if (this.camera === j) this.sair('Câmera desligada.'); });
    this.cursores = [0, 1].map(() => {
      const c = this.nova('#cursor', { width: CURSOR, height: CURSOR, title: 'Cursor da mão' });
      c.setIgnoreMouseEvents(true);
      return { j: c, x: 0, y: 0, jeito: '' };
    });
    this.relogio = setInterval(() => this.andar(), PASSO);
    this.f.aoMudar();
  }

  private nova(ancora: string, o: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    const j = new BrowserWindow({
      ...janelinha, ...o, ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteMao.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    j.setAlwaysOnTop(true, 'screen-saver');
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.loadURL(`${this.f.origem}/mao.html${ancora}`).catch(() => undefined);
    return j;
  }
}
