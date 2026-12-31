import { BrowserWindow, ipcMain, screen } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardarLugar, lerEstadoMini, lerLugar, MINI_VAZIA, ondeFica, PEDIDOS_DA_MINI, quemAparece, type EstadoMini, type LugarDaMini, type ModoDaJanela, type Monitor, type PedidoDaMini } from '../nucleo/mini';

const LADO = 160;

interface Fontes {
  raiz: string;
  arquivo: string;
  origem: string;
  grande(): BrowserWindow | null;
  /** Mostra a janela principal com o teclado nela, como quem clica em Abrir. */
  mostrar(): void;
  aoMudar(): void;
  /** Fechando o aplicativo, a janelinha some sem trazer a grande. */
  saindo(): boolean;
  anotar(linha: string): void;
}

/** A janelinha do canto. Só desenha o que a página principal conta: não tem token, microfone nem acesso ao servidor. */
export class Mini {
  modo: ModoDaJanela = 'grande';
  private antes: 'grande' | 'mini' = 'grande';
  private estado: EstadoMini = MINI_VAZIA;
  private j: BrowserWindow | null = null;
  private lugar: LugarDaMini | null = null;
  private pedidaNoJogo = false;
  private grandeEstava: boolean | null = null;
  private pega: { dx: number; dy: number } | null = null;
  private fotos = 0;
  private naTela = false;

  constructor(private readonly f: Fontes) {
    try { this.lugar = lerLugar(JSON.parse(readFileSync(f.arquivo, 'utf8'))); } catch { /* primeira vez */ }
    const daMini = (e: Electron.IpcMainEvent) => this.j !== null && !this.j.isDestroyed() && e.sender === this.j.webContents && e.senderFrame !== null && e.senderFrame === this.j.webContents.mainFrame;
    ipcMain.on('mini-voltar', (e) => { if (daMini(e)) this.pedir('grande'); });
    ipcMain.on('mini-parar-ditado', (e) => { if (daMini(e)) f.grande()?.webContents.send('parar-ditado'); });
    ipcMain.on('mini-reuniao', (e, fazer: unknown) => { if (daMini(e) && (fazer === 'pausar' || fazer === 'continuar' || fazer === 'terminar')) f.grande()?.webContents.send('mandar-na-reuniao', fazer); });
    ipcMain.on('mini-arrastar', (e, fase: unknown) => { if (daMini(e)) this.arrastar(fase); });
    const arrumar = () => { if (this.j?.isVisible()) this.posicionar(); };
    screen.on('display-removed', arrumar);
    screen.on('display-added', arrumar);
    screen.on('display-metrics-changed', arrumar);
  }

  ehDela(c: Electron.WebContents | null): boolean { return c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents; }

  pedir(p: unknown): void {
    if (!(PEDIDOS_DA_MINI as readonly unknown[]).includes(p)) return;
    const pedido = p as PedidoDaMini;
    if (pedido === 'ver' && this.modo === 'grande') return;
    if (pedido === 'aparecer' && this.modo === 'mini') { this.pedidaNoJogo = true; this.aplicar(); return; }
    // Em tela cheia está o teleprompter: pequeno, o roteiro sumiria no meio da leitura.
    if ((pedido === 'mini' || pedido === 'sumir') && this.f.grande()?.isFullScreen()) return;
    const novo: ModoDaJanela = pedido === 'mini' ? 'mini' : pedido === 'sumir' ? 'sumida' : pedido === 'aparecer' ? this.antes : 'grande';
    if (novo === 'sumida' && this.modo !== 'sumida') this.antes = this.modo;
    this.modo = novo;
    // Pedida no meio do jogo, ela fica até ele acabar.
    this.pedidaNoJogo = novo === 'mini' && this.estado.jogo;
    if (novo === 'grande') { this.grandeEstava = null; this.f.grande()?.setAlwaysOnTop(false); this.f.mostrar(); }
    this.aplicar();
    this.f.aoMudar();
  }

  /** A pessoa abriu a janela grande por outro caminho, como a bandeja. */
  abriramGrande(): void {
    if (this.modo === 'grande') return;
    this.modo = 'grande';
    this.grandeEstava = null;
    this.f.grande()?.setAlwaysOnTop(false);
    this.aplicar();
    this.f.aoMudar();
  }

  /** O que a mãozinha precisa para aparecer como o mesmo personagem. */
  get corpo(): Pick<EstadoMini, 'forma' | 'pecas' | 'cor'> { const { forma, pecas, cor } = this.estado; return { forma, pecas, cor }; }

  contar(m: unknown): void {
    this.estado = lerEstadoMini(m);
    if (!this.estado.jogo) this.pedidaNoJogo = false;
    this.aplicar();
  }

  /** A mãozinha começou ou parou de usar a tela. */
  trabalhar(sim: boolean): void { this.naTela = sim; this.aplicar(); }

  /** Fora das fotos que o próprio Menoli tira da tela. O OBS continua podendo gravar. */
  esconderDaFoto(sim: boolean): void {
    this.fotos = Math.max(0, this.fotos + (sim ? 1 : -1));
    if (this.j && !this.j.isDestroyed()) this.j.setContentProtection(this.fotos > 0);
  }

  private aplicar(): void {
    const { grande, mini } = quemAparece(this.modo, this.estado, this.pedidaNoJogo, this.naTela);
    const g = this.f.grande();
    if (g && grande !== this.grandeEstava) {
      this.grandeEstava = grande;
      if (grande) {
        // Aparece por cima sem tomar o teclado: um Enter que já estava a caminho não pode responder o cartão.
        if (g.isMinimized()) g.restore();
        g.setAlwaysOnTop(true);
        g.showInactive();
      } else { g.setAlwaysOnTop(false); if (grande === false) g.hide(); }
    }
    if (mini) this.abrir(); else if (this.j && !this.j.isDestroyed()) { this.pega = null; this.j.hide(); }
    this.mandar();
  }

  private mandar(): void { if (this.j && !this.j.isDestroyed() && this.j.isVisible()) this.j.webContents.send('mini', this.estado); }

  private abrir(): void {
    if (this.j && !this.j.isDestroyed()) {
      if (!this.j.isVisible() && !this.j.webContents.isLoading()) { this.posicionar(); this.j.showInactive(); }
      return;
    }
    const j = new BrowserWindow({
      width: LADO, height: LADO, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      // Sem foco, o teclado continua no programa em que a pessoa está.
      focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Mini Menoli',
      // "toolbar" tira do Alt+Tab no Windows. No Mac, "panel" não ativa o aplicativo.
      ...(process.platform === 'win32' ? { type: 'toolbar' } : process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteMini.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false },
    });
    this.j = j;
    j.setAlwaysOnTop(true, 'floating');
    if (this.fotos) j.setContentProtection(true);
    if (process.platform === 'darwin') j.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true });
    // Ela só mostra uma página, sempre a mesma.
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.webContents.on('did-finish-load', () => { if (quemAparece(this.modo, this.estado, this.pedidaNoJogo, this.naTela).mini) { this.posicionar(); j.showInactive(); this.mandar(); } });
    // Sem a janelinha não haveria como voltar: a grande aparece.
    const falhou = (motivo: string) => {
      if (this.j !== j) return;
      this.j = null;
      this.f.anotar(`[mini] ${motivo}`);
      if (!j.isDestroyed()) j.destroy();
      if (this.modo === 'mini') this.pedir('grande');
    };
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A janelinha caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A janelinha não abriu (código ${codigo}).`); });
    // Outro programa pode fechar a janelinha pelo Windows.
    j.on('closed', () => { if (!this.f.saindo()) falhou('A janelinha foi fechada por fora.'); });
    j.loadURL(`${this.f.origem}/mini.html`).catch(() => undefined);
  }

  /** O principal vem primeiro: é para onde ela vai se o monitor dela sumir. */
  private monitores(): Monitor[] {
    const p = screen.getPrimaryDisplay();
    return [p, ...screen.getAllDisplays().filter((d) => d.id !== p.id)];
  }
  private posicionar(): void { this.j?.setBounds({ ...ondeFica(this.lugar, this.monitores(), LADO), width: LADO, height: LADO }); }

  private arrastar(fase: unknown): void {
    const j = this.j!;
    const c = screen.getCursorScreenPoint();
    if (fase === 'comeca') { const b = j.getBounds(); this.pega = { dx: c.x - b.x, dy: c.y - b.y }; return; }
    if (!this.pega) return;
    const p = { x: c.x - this.pega.dx, y: c.y - this.pega.dy };
    // Com o tamanho junto: só a posição faria ela crescer em monitores com escala.
    if (fase === 'move') { j.setBounds({ ...p, width: LADO, height: LADO }); return; }
    if (fase !== 'fim') return;
    this.pega = null;
    const b = j.getBounds();
    this.lugar = guardarLugar(b, screen.getDisplayMatching(b), LADO);
    this.posicionar();
    try { writeFileSync(this.f.arquivo, JSON.stringify(this.lugar)); } catch { this.f.anotar('[mini] Não consegui guardar o canto.'); }
  }
}
