import { BrowserWindow, globalShortcut, screen } from 'electron';
import { join } from 'node:path';
import { MINI_VAZIA, type EstadoMini } from '../nucleo/mini';
import { JANELINHAS } from './janelinhas';

type Corpo = Pick<EstadoMini, 'forma' | 'pecas' | 'cor'>;

interface Fontes {
  raiz: string; origem: string;
  anotar(linha: string): void;
  aoServidor(m: unknown): void;
  /** Começou ou parou: a bandeja e o modo mini acompanham. */
  aoMudar(trabalhando: boolean): void;
}
interface Ponto { x: number; y: number }

/** O relógio do Windows anda de 15,6 em 15,6 ms: pedir 16 faz ele bater só a cada 31. */
const PASSO = 15;
const [LARGURA, ALTURA] = [460, 130];
/** Onde fica a ponta do dedo dentro da janelinha. O mesmo número está em maozinha.css. */
const PONTA: Ponto = { x: 150, y: 40 };
const FAIXA = { width: 348, height: 50 };
const DA_BEIRADA = 24;
/** Quanto a mãozinha ainda fica à vista depois da última ação. */
const DESPEDIDA = 700;

const janelinha = { show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true } as const;
const suave = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * A mãozinha que a pessoa vê enquanto o Menoli usa a tela, e a faixa com o botão de parar.
 * Só desenha: quem mexe no mouse é o servidor, e ele não mexe em nada enquanto as duas não estiverem à vista.
 */
export class Maozinha {
  private mao: BrowserWindow | null = null;
  private faixa: BrowserWindow | null = null;
  private prontas = 0;
  private relogio: NodeJS.Timeout | null = null;
  private adeus: NodeJS.Timeout | null = null;
  private onde: Ponto = { x: 0, y: 0 };
  private viagem: { de: Ponto; ate: Ponto; em: number; ms: number; reta: boolean } | null = null;
  private trabalhando = false;
  private nome = 'Menoli';
  private esquerda = false;
  private monitor: Electron.Rectangle = { x: 0, y: 0, width: 0, height: 0 };
  private emCima = false;
  private temEsc = false;
  private fotos = 0;
  private corpo: Corpo = MINI_VAZIA;

  constructor(private readonly f: Fontes) {}

  get ligada(): boolean { return this.trabalhando; }
  ehDela(c: Electron.WebContents | null): boolean { return c !== null && [this.mao, this.faixa].some((j) => j !== null && !j.isDestroyed() && j.webContents === c); }

  receber(m: unknown): void {
    const p = Object(m) as { fazer?: string; area?: { x: number; y: number; l: number; a: number }; nome?: string; x?: number; y?: number; ms?: number; texto?: string; jeito?: string; livre?: boolean; n?: number };
    if (p.fazer === 'comecar' && p.area) this.comecar(p.area, String(p.nome).slice(0, 40));
    else if (!this.trabalhando) { if (p.fazer === 'esc') this.f.aoServidor({ fazer: 'ok', n: p.n }); }
    else if (p.fazer === 'ir' || p.fazer === 'levar') {
      this.viajar(this.emDip({ x: Number(p.x), y: Number(p.y) }), Number(p.ms) || 0, p.fazer === 'levar');
      if (p.fazer === 'ir') this.contar({ tipo: 'jeito', jeito: 'aponta', texto: String(p.texto ?? '') });
    } else if (p.fazer === 'jeito') this.contar({ tipo: 'jeito', jeito: p.jeito, ...(p.texto === undefined ? {} : { texto: p.texto }) });
    else if (p.fazer === 'esc') { this.esc(p.livre !== true); this.f.aoServidor({ fazer: 'ok', n: p.n }); }
    else if (p.fazer === 'fim') this.acabar();
  }

  /** O personagem que a pessoa escolheu aparece junto da mão. */
  vestir(novo: Corpo): void {
    const { corpo } = this;
    if (novo.forma === corpo.forma && novo.pecas === corpo.pecas && novo.cor === corpo.cor) return;
    this.corpo = novo;
    this.mostrarCorpo();
  }
  private mostrarCorpo(): void { const { forma, pecas, cor } = this.corpo; this.contar({ tipo: 'corpo', forma, pecas, cor }); }

  /** A pessoa quis parar: pela faixa, pelo Esc ou pela bandeja. */
  parar(): void { if (this.trabalhando) this.f.aoServidor({ fazer: 'parar' }); }

  /** Fora das fotos que o próprio Menoli tira da tela. O OBS continua podendo gravar. */
  esconderDaFoto(sim: boolean): void {
    this.fotos = Math.max(0, this.fotos + (sim ? 1 : -1));
    for (const j of [this.mao, this.faixa]) if (j && !j.isDestroyed()) j.setContentProtection(this.fotos > 0);
  }

  fechar(): void {
    const abertas = [this.mao, this.faixa];
    this.mao = this.faixa = null;
    this.prontas = 0;
    this.viagem = null;
    if (this.relogio) clearInterval(this.relogio);
    if (this.adeus) clearTimeout(this.adeus);
    this.relogio = this.adeus = null;
    this.esc(false);
    for (const j of abertas) if (j && !j.isDestroyed()) j.destroy();
    if (this.trabalhando) { this.trabalhando = false; this.f.aoMudar(false); }
  }

  /** Os pontos vêm em pixels do monitor. As janelas do Electron andam em pixels com a escala do Windows. */
  private emDip(p: Ponto): Ponto { return process.platform === 'win32' ? screen.screenToDipPoint(p) : p; }

  private comecar(area: { x: number; y: number; l: number; a: number }, nome: string): void {
    if (this.adeus) { clearTimeout(this.adeus); this.adeus = null; }
    this.nome = nome;
    const continua = this.trabalhando;
    this.trabalhando = true;
    const centro = this.emDip({ x: Math.round(area.x + area.l / 2), y: Math.round(area.y + area.a / 2) });
    this.monitor = screen.getDisplayNearestPoint(centro).workArea;
    this.emCima = false;
    this.viagem = null;
    this.onde = { x: this.monitor.x + this.monitor.width / 2, y: this.monitor.y + this.monitor.height - 150 };
    this.esc(true);
    if (this.prontas === 2) this.aparecer();
    else if (!this.mao) {
      this.mao = this.nova('', { width: LARGURA, height: ALTURA, title: 'Mãozinha do Menoli' });
      this.mao.setIgnoreMouseEvents(true);
      this.faixa = this.nova('#faixa', { ...FAIXA, title: 'Parar o Menoli' });
    }
    if (!continua) this.f.aoMudar(true);
  }

  private aparecer(): void {
    this.porAFaixa();
    this.porAMao();
    this.mostrarCorpo();
    this.contar({ tipo: 'jeito', jeito: 'pensa', texto: 'Olhando a tela' });
    this.faixa!.webContents.send('maozinha', { tipo: 'faixa', nome: this.nome, esc: this.temEsc });
    for (const j of [this.mao!, this.faixa!]) { j.showInactive(); j.setAlwaysOnTop(true, 'screen-saver'); }
    this.relogio ??= setInterval(() => this.andar(), PASSO);
    this.f.aoServidor({ fazer: 'pronta' });
  }

  private acabar(): void {
    this.trabalhando = false;
    this.esc(false);
    if (this.faixa && !this.faixa.isDestroyed()) this.faixa.hide();
    this.f.aoMudar(false);
    this.adeus = setTimeout(() => this.fechar(), DESPEDIDA);
  }

  private viajar(ate: Ponto, ms: number, reta: boolean): void {
    const m = screen.getDisplayNearestPoint(ate).workArea;
    if (m.x !== this.monitor.x || m.y !== this.monitor.y) { this.monitor = m; this.emCima = false; this.porAFaixa(); }
    // A faixa sai de cima do lugar em que ele vai mexer.
    const f = this.lugarDaFaixa();
    const cobre = ate.x > f.x - 30 && ate.x < f.x + f.width + 30 && ate.y > f.y - 30 && ate.y < f.y + f.height + 30;
    if (cobre) { this.emCima = !this.emCima; this.porAFaixa(); }
    const esquerda = ate.x + LARGURA - PONTA.x > m.x + m.width;
    if (esquerda !== this.esquerda) { this.esquerda = esquerda; this.contar({ tipo: 'lado', esquerda }); }
    this.viagem = { de: { ...this.onde }, ate, em: performance.now(), ms, reta };
    if (ms <= 0) this.andar();
  }

  private andar(): void {
    const v = this.viagem;
    if (!v) return;
    const t = v.ms > 0 ? Math.min(1, (performance.now() - v.em) / v.ms) : 1;
    // Arrastando, ela acompanha o mouse em linha reta. Indo sozinha, faz uma curva leve, como uma mão.
    const s = v.reta ? t : suave(t);
    const [dx, dy] = [v.ate.x - v.de.x, v.ate.y - v.de.y];
    const curva = v.reta ? 0 : Math.sin(Math.PI * s) * 0.08;
    this.onde = { x: v.de.x + dx * s + dy * curva, y: v.de.y + dy * s - Math.abs(dx) * curva };
    this.porAMao();
    if (t >= 1) this.viagem = null;
  }

  private porAMao(): void { if (this.mao && !this.mao.isDestroyed()) this.mao.setBounds({ x: Math.round(this.onde.x - PONTA.x), y: Math.round(this.onde.y - PONTA.y), width: LARGURA, height: ALTURA }); }
  private lugarDaFaixa(): Electron.Rectangle {
    const m = this.monitor;
    return { x: Math.round(m.x + (m.width - FAIXA.width) / 2), y: Math.round(this.emCima ? m.y + DA_BEIRADA : m.y + m.height - FAIXA.height - DA_BEIRADA), ...FAIXA };
  }
  private porAFaixa(): void { if (this.faixa && !this.faixa.isDestroyed()) this.faixa.setBounds(this.lugarDaFaixa()); }

  /** O Esc da pessoa para tudo, em qualquer programa. Sai da frente quando é a própria mão que vai apertar Esc. */
  private esc(ligar: boolean): void {
    if (ligar === this.temEsc) return;
    if (!ligar) { globalShortcut.unregister('Escape'); this.temEsc = false; return; }
    this.temEsc = globalShortcut.register('Escape', () => this.parar());
    if (!this.temEsc) this.f.anotar('[maozinha] Outro programa já usa o Esc. Vale o botão de parar.');
  }

  private contar(m: unknown): void { if (this.mao && !this.mao.isDestroyed()) this.mao.webContents.send('maozinha', m); }

  private nova(ancora: string, o: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    const j = new BrowserWindow({
      ...janelinha, ...o, ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteMaozinha.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    if (this.fotos) j.setContentProtection(true);
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const minha = () => this.mao === j || this.faixa === j;
    j.webContents.on('did-finish-load', () => { if (minha() && ++this.prontas === 2 && this.trabalhando) this.aparecer(); });
    // Sem a mãozinha ou sem o botão de parar à vista, ninguém mexe.
    const falhou = (motivo: string) => {
      if (!minha()) return;
      this.f.anotar(`[maozinha] ${motivo}`);
      this.f.aoServidor({ fazer: 'caiu' });
      this.fechar();
    };
    j.webContents.on('render-process-gone', (_e, d) => falhou(`A página caiu: ${d.reason}.`));
    j.webContents.on('did-fail-load', (_e, codigo, _t, _u, principal) => { if (principal && codigo !== -3) falhou(`A página não abriu (código ${codigo}).`); });
    j.on('closed', () => falhou('A janelinha foi fechada por fora.'));
    j.loadURL(`${this.f.origem}/maozinha.html${ancora}`).catch(() => undefined);
    return j;
  }
}
