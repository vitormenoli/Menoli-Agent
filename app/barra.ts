import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { BARRA_VAZIA, lerEstadoDaBarra, lerPedidoDaBarra, lugarDaBarra, type EstadoDaBarra } from '../nucleo/barra';
import { JANELINHAS } from './janelinhas';

interface Fontes {
  raiz: string;
  origem: string;
  grande(): BrowserWindow | null;
  /** Mostra a janela grande com o teclado nela. */
  mostrar(): void;
  /** Traz a janela grande para a frente sem dar o teclado a ela: um Enter a caminho não pode responder o cartão. */
  porCima(): void;
  anotar(linha: string): void;
}

/** O campo de pedir que abre por cima de qualquer programa. A página não tem token, microfone nem acesso ao servidor: o que ela manda passa pela janela grande. */
export class Barra {
  private j: BrowserWindow | null = null;
  private e: EstadoDaBarra = BARRA_VAZIA;
  private altura = 0;
  private fotos = 0;
  /** A página já escuta. Antes disso a janela não aparece, para nenhuma letra se perder. */
  private pronta = false;
  private aberta = false;
  private area = { x: 0, y: 0, width: 1280, height: 720 };

  constructor(private readonly f: Fontes) {}

  get aVista(): boolean { return this.aberta; }

  ehDela(c: Electron.WebContents | null): boolean { return c !== null && this.j !== null && !this.j.isDestroyed() && c === this.j.webContents; }

  /** O atalho abre, traz de volta o teclado para ela, ou fecha. */
  alternar(): void { if (this.aberta && this.j?.isFocused()) this.fechar(); else this.abrir(); }

  abrir(): void {
    const j = this.j && !this.j.isDestroyed() ? this.j : this.criar();
    if (!this.aberta) { this.aberta = true; this.area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; this.avisar({ tipo: 'aberta', sim: true }); }
    if (!this.pronta) return;
    this.arrumar();
    j.show();
    j.setAlwaysOnTop(true, 'pop-up-menu');
    j.focus();
    j.webContents.send('barra-abriu');
  }

  fechar(): void {
    if (!this.aberta) return;
    this.aberta = false;
    // Um cartão que continua esperando leva à janela grande de novo na próxima vez.
    this.e = { ...this.e, chama: '' };
    if (this.j && !this.j.isDestroyed()) { this.j.blur(); this.j.hide(); }
    this.avisar({ tipo: 'aberta', sim: false });
  }

  /** O que a janela grande conta. */
  contar(m: unknown): void {
    const antes = this.e.chama;
    this.e = lerEstadoDaBarra(m);
    if (this.pronta) this.j?.webContents.send('barra', this.e);
    if (!this.aberta || !this.e.chama || this.e.chama === antes) return;
    // O cartão e as outras janelas só existem na grande, e a barra ficaria por cima deles.
    const cartao = this.e.chama === 'cartao';
    this.fechar();
    if (cartao) this.f.porCima(); else this.f.mostrar();
  }

  daPagina(m: unknown): void {
    const p = lerPedidoDaBarra(m);
    if (!p) return;
    if (p.tipo === 'altura') { this.altura = p.px; if (this.aberta) this.arrumar(); }
    else if (p.tipo === 'fechar') this.fechar();
    else if (p.tipo === 'conversa') { const cartao = this.e.chama === 'cartao'; this.fechar(); if (!cartao) this.avisar(p); this.f.mostrar(); }
    else this.avisar(p);
  }

  /** Fora das fotos que o próprio Menoli tira da tela. */
  esconderDaFoto(sim: boolean): void {
    this.fotos = Math.max(0, this.fotos + (sim ? 1 : -1));
    if (this.j && !this.j.isDestroyed()) this.j.setContentProtection(this.fotos > 0);
  }

  destruir(): void { const j = this.j; this.j = null; this.pronta = this.aberta = false; if (j && !j.isDestroyed()) j.destroy(); }

  private avisar(m: unknown): void { const g = this.f.grande(); if (g && !g.isDestroyed()) g.webContents.send('barra-pedido', m); }

  private arrumar(): void {
    const quero = lugarDaBarra(this.area, this.altura);
    const tem = this.j!.getBounds();
    if (JSON.stringify(quero) !== JSON.stringify(tem)) this.j!.setBounds(quero);
  }

  private criar(): BrowserWindow {
    const j = new BrowserWindow({
      width: 680, height: 90, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: true, maximizable: false, minimizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, title: 'Barra rápida do Menoli',
      ...(process.platform === 'win32' ? { type: 'toolbar' } : process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteBarra.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false },
    });
    this.j = j;
    this.pronta = false;
    if (this.fotos) j.setContentProtection(true);
    if (process.platform === 'darwin') j.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    j.webContents.on('did-finish-load', () => { if (this.j !== j) return; this.pronta = true; j.webContents.send('barra', this.e); if (this.aberta) this.abrir(); });
    // Clicar fora fecha, menos enquanto ele trabalha ou há uma resposta para ler.
    j.on('blur', () => { if (this.aberta && this.e.etapa === 'livre') this.fechar(); });
    const falhou = (motivo: string) => {
      if (this.j !== j) return;
      this.f.anotar(`[barra] ${motivo}`);
      this.destruir();
    };
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A barra caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A barra não abriu (código ${codigo}).`); });
    j.on('closed', () => falhou('A barra foi fechada por fora.'));
    j.loadURL(`${this.f.origem}/barra.html`).catch(() => undefined);
    return j;
  }
}
