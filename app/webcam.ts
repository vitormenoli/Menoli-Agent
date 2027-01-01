import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { JANELINHAS } from './janelinhas';
import { Canto } from './canto';

interface Fontes { raiz: string; arquivo: string; origem: string; anotar(linha: string): void; aoServidor(m: unknown): void; aoMudar(): void }

const [LARGURA, ALTURA] = [272, 250];
const LARGURA_DO_ESPELHO = 256;

/** Por cima de tudo, sem moldura e sem tirar o teclado do programa em que a pessoa está. */
const SOLTA: Electron.BrowserWindowConstructorOptions = {
  show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
  ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
};

interface Fixa { j: BrowserWindow; camera: number; abriu: boolean; foto: number | null; naTela: boolean; altura: number }

/**
 * Abre a câmera por um instante, com a imagem à vista, tira uma foto e fecha. Fechou a janelinha, fechou a câmera.
 * Com a opção de deixar ligada, uma página segura a câmera aberta, e a foto sai dela na hora. Ela mostra a imagem em um canto da tela, como um espelho, a não ser que a pessoa esconda.
 * Escondida, quem avisa é o ícone aceso na janela grande e o menu perto do relógio.
 */
export class FotoDaWebcam {
  private j: BrowserWindow | null = null;
  private pedido: { n: number; camera: number } | null = null;
  private fixa: Fixa | null = null;
  private readonly canto: Canto;
  /** O que está pedindo a tela livre: o jogo, ou a mãozinha, que poderia clicar no espelho. */
  private readonly saiDaFrente = new Set<'jogo' | 'mao'>();
  private fotos = 0;

  constructor(private readonly f: Fontes) {
    this.canto = new Canto({
      arquivo: f.arquivo, padrao: { direita: false, baixo: true, dx: 16, dy: 16 }, janela: () => this.fixa?.j ?? null, anotar: (l) => f.anotar(`[webcam] ${l}`),
      tamanho: () => ({ width: LARGURA_DO_ESPELHO, height: this.fixa?.altura ?? 144 }),
    });
  }

  get ligada(): boolean { return this.fixa?.abriu === true; }
  ehDela(c: Electron.WebContents | null): boolean { return this.ehDaFixa(c) || (c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents); }
  private ehDaFixa(c: Electron.WebContents | null): boolean { return c !== null && this.fixa !== null && !this.fixa.j.isDestroyed() && c === this.fixa.j.webContents; }

  receber(m: unknown): void {
    const p = Object(m) as { fazer?: string; n?: number; camera?: number; naTela?: boolean };
    const camera = Number(p.camera) || 0;
    if (p.fazer === 'foto') {
      if (this.fixa?.abriu && this.fixa.camera === camera) { this.fixa.foto = Number(p.n); this.fixa.j.webContents.send('mao', { tipo: 'foto', camera }); } else this.abrir({ n: Number(p.n), camera });
    } else if (p.fazer === 'fechar') {
      if (p.n === this.pedido?.n) this.fecharFoto();
      if (this.fixa && p.n === this.fixa.foto) this.fixa.foto = null;
    } else if (p.fazer === 'ligar') this.ligar(camera, p.naTela === true);
    else if (p.fazer === 'mostrar' && this.fixa) { this.fixa.naTela = p.naTela === true; this.contar(); this.aplicar(); }
    else if (p.fazer === 'desligar') this.largar();
  }

  /** Clique no menu perto do relógio. */
  desligar(): void { this.largar(); this.f.aoServidor({ sempre: 'desligou' }); }

  /** No jogo e com a mãozinha trabalhando, o espelho sai da frente. A câmera continua ligada. */
  liberarATela(quem: 'jogo' | 'mao', sim: boolean): void {
    if (this.saiDaFrente.has(quem) === sim) return;
    if (sim) this.saiDaFrente.add(quem); else this.saiDaFrente.delete(quem);
    this.aplicar();
  }

  /** Fora das fotos que o próprio Menoli tira da tela. */
  esconderDaFoto(sim: boolean): void {
    this.fotos = Math.max(0, this.fotos + (sim ? 1 : -1));
    if (this.fixa && !this.fixa.j.isDestroyed()) this.fixa.j.setContentProtection(this.fotos > 0);
  }

  daPagina(c: Electron.WebContents, m: unknown): void {
    const p = Object(m) as { fazer?: string; texto?: unknown; foto?: unknown; proporcao?: unknown; fase?: unknown };
    if (this.ehDaFixa(c)) {
      const f = this.fixa!;
      if (p.fazer === 'pronta') { this.contar(); f.j.webContents.send('mao', { tipo: 'ligar', camera: f.camera }); }
      else if (p.fazer === 'abriu') {
        f.abriu = true;
        // A janelinha tem o formato da câmera: a pessoa vê a imagem inteira, sem corte e sem faixa preta.
        const proporcao = Number(p.proporcao);
        f.altura = Math.round(LARGURA_DO_ESPELHO / (proporcao >= 0.5 && proporcao <= 2.5 ? proporcao : 16 / 9));
        this.aplicar();
        this.f.aoServidor({ sempre: 'abriu' }); this.f.aoMudar(); }
      else if (p.fazer === 'foto' && f.foto !== null) { this.f.aoServidor({ n: f.foto, foto: p.foto }); f.foto = null; }
      else if (p.fazer === 'arrastar') this.canto.arrastar(p.fase);
      else if (p.fazer === 'esconder') this.f.aoServidor({ sempre: 'escondeu' });
      else if (p.fazer === 'desligar') this.desligar();
      else if (p.fazer === 'falhou') this.caiu(String(p.texto).slice(0, 300));
      return;
    }
    if (p.fazer === 'pronta') this.j?.webContents.send('mao', { tipo: 'foto', camera: this.pedido?.camera ?? 0 });
    else if (p.fazer === 'foto') this.acabar({ foto: p.foto });
    else if (p.fazer === 'falhou') this.acabar({ erro: String(p.texto).slice(0, 300) });
    else if (p.fazer === 'desligar') this.acabar({ erro: 'Você fechou a câmera antes da foto.' });
  }

  fechar(): void { this.fecharFoto(); this.largar(); }

  private contar(): void { const f = this.fixa; if (f && !f.j.isDestroyed()) f.j.webContents.send('mao', { tipo: 'mostrar', naTela: f.naTela }); }

  private aplicar(): void {
    const f = this.fixa;
    if (!f || f.j.isDestroyed()) return;
    const aparece = f.naTela && f.abriu && !this.saiDaFrente.size;
    if (aparece === f.j.isVisible()) return;
    if (!aparece) { this.canto.largar(); f.j.hide(); return; }
    this.canto.posicionar();
    f.j.showInactive();
  }

  private ligar(camera: number, naTela: boolean): void {
    this.largar();
    const j = new BrowserWindow({ ...SOLTA, width: LARGURA_DO_ESPELHO, height: 144, title: 'Câmera do Menoli', webPreferences: this.pagina() });
    j.setAlwaysOnTop(true, 'floating');
    if (this.fotos) j.setContentProtection(true);
    this.fixa = { j, camera, abriu: false, foto: null, naTela, altura: 144 };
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
    this.canto.largar();
    if (!f.j.isDestroyed()) f.j.destroy();
    this.f.aoMudar();
  }

  private pagina(): Electron.WebPreferences { return { preload: join(this.f.raiz, 'dist-app', 'ponteMao.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false }; }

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
      ...SOLTA,
      x: a.x + 16, y: a.y + a.height - ALTURA - 16, width: LARGURA, height: ALTURA, title: 'Câmera do Menoli',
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
