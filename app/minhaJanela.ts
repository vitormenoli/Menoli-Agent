import { screen, type BrowserWindow, type Display, type Rectangle } from 'electron';
import { ACOES_DA_MINHA_JANELA, type AcaoDaMinhaJanela, type RespostaDaMinhaJanela } from '../nucleo/minhaJanela';
import { emOrdem } from '../nucleo/monitores';

interface Fontes {
  janela(): BrowserWindow | null;
  /** Traz a janela grande de volta, também do modo mini e da bandeja. */
  mostrar(): void;
  /** O modo mini ou "some da tela" está ligado. */
  guardada(): boolean;
  /** Leva a janelinha para o monitor seguinte. */
  miniOutroMonitor(): boolean;
}

/** Fora do Windows, sair da tela cheia leva um tempo. */
const ANIMACAO = 1500;
/** No Windows, a janela que muda de lugar na mesma hora em que sai da tela cheia volta para o monitor de antes. Uma volta do relógio já basta; o resto é folga. */
const RESPIRO = 60;
const prender = (v: number, de: number, ate: number): number => Math.round(Math.max(de, Math.min(v, Math.max(de, ate))));

/** A janela grande do próprio Menoli, mexida por voz ou pelo F11. */
export class MinhaJanela {
  /** A pessoa pediu a tela cheia. O teleprompter também usa, e devolve a janela como ela estava. */
  private pedida = false;
  private lendo = false;

  constructor(private readonly f: Fontes) {}

  /** O teleprompter está em tela cheia: pequena, a janela sumiria no meio da leitura. */
  get noRoteiro(): boolean { return this.lendo && this.f.janela()?.isFullScreen() === true; }

  roteiro(sim: boolean): void {
    const j = this.f.janela();
    if (!j) return;
    this.lendo = sim;
    if (sim) this.f.mostrar();
    j.setFullScreen(sim || this.pedida);
  }

  /** Em tela cheia o Windows esconde o X e a barra: sem uma tecla, não haveria saída para quem está sem voz. */
  alternar(): void {
    const j = this.f.janela();
    if (!j) return;
    this.pedida = !j.isFullScreen();
    j.setFullScreen(this.pedida);
  }

  /** Antes de ficar pequena ou sumir: escondida no meio da saída, a janela voltaria do tamanho da tela, e no Mac deixaria a tela preta. */
  foraDaCheia(depois: () => void): void {
    const j = this.f.janela();
    this.pedida = false;
    if (j?.isFullScreen() && process.platform !== 'win32') void this.largarCheia(j).then(depois);
    else { if (j?.isFullScreen()) j.setFullScreen(false); depois(); }
  }

  async mexer(pedido: unknown): Promise<RespostaDaMinhaJanela> {
    const acao = ACOES_DA_MINHA_JANELA.find((a) => a === pedido) as AcaoDaMinhaJanela | undefined;
    const j = this.f.janela();
    if (!acao || !j || j.isDestroyed()) return 'falhou';
    if (acao === 'outro_monitor' && screen.getAllDisplays().length < 2) return 'um_monitor';
    if (this.f.guardada()) {
      if (acao === 'minimizar') return 'guardada';
      if (acao === 'sair_da_tela_cheia') return 'nao_estava';
      if (acao === 'outro_monitor' && this.f.miniOutroMonitor()) return '';
    }
    if (acao === 'minimizar') { j.minimize(); return ''; }
    if (acao === 'sair_da_tela_cheia' && !j.isFullScreen()) return 'nao_estava';
    this.f.mostrar();
    if (acao === 'frente') return '';
    if (acao === 'tela_cheia') { this.pedida = true; j.setFullScreen(true); return ''; }
    const cheia = j.isFullScreen();
    const maxima = j.isMaximized();
    await this.largarCheia(j);
    if (acao === 'sair_da_tela_cheia') return '';
    if (acao === 'maximizar') { j.maximize(); return ''; }
    if (maxima) j.unmaximize();
    if (acao === 'restaurar') return '';
    const b = j.getBounds();
    const aqui = screen.getDisplayMatching(b);
    if (acao === 'esquerda' || acao === 'direita') {
      const { x, y, width, height } = aqui.workArea;
      const meio = Math.floor(width / 2);
      this.por(j, { x: acao === 'esquerda' ? x : x + width - meio, y, width: meio, height });
      return '';
    }
    this.por(j, this.noOutro(b, aqui));
    if (maxima) j.maximize();
    if (cheia) { this.pedida = true; j.setFullScreen(true); }
    return '';
  }

  /** O mesmo lugar no monitor seguinte, sem passar das bordas. */
  private noOutro(b: Rectangle, aqui: Display): Rectangle {
    const todos = screen.getAllDisplays().sort((p, q) => emOrdem(p.bounds, q.bounds));
    const de = aqui.workArea;
    const para = todos[(todos.findIndex((d) => d.id === aqui.id) + 1) % todos.length]!.workArea;
    const width = Math.min(b.width, para.width);
    const height = Math.min(b.height, para.height);
    return { x: prender(para.x + b.x - de.x, para.x, para.x + para.width - width), y: prender(para.y + b.y - de.y, para.y, para.y + para.height - height), width, height };
  }

  /** Duas vezes: entre monitores com escalas diferentes, o Windows muda o tamanho no meio da primeira. */
  private por(j: BrowserWindow, r: Rectangle): void { j.setBounds(r); j.setBounds(r); }

  private async largarCheia(j: BrowserWindow): Promise<void> {
    this.pedida = false;
    if (!j.isFullScreen()) return;
    const mac = process.platform === 'darwin';
    // O Linux avisa que saiu antes de quem desenha as janelas ficar sabendo, então lá é só o tempo.
    const espera = mac ? ANIMACAO : process.platform === 'win32' ? RESPIRO : 300;
    const saiu = new Promise<void>((ok) => { const prazo = setTimeout(ok, espera); if (mac) j.once('leave-full-screen', () => { clearTimeout(prazo); ok(); }); });
    j.setFullScreen(false);
    await saiu;
  }
}
