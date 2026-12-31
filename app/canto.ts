import { screen, type BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { guardarLugar, lerLugar, LUGAR_PADRAO, ondeFica, type LugarDaMini, type Monitor } from '../nucleo/mini';
import { emOrdem } from '../nucleo/monitores';

interface Fontes {
  /** Onde o canto escolhido fica guardado. */
  arquivo: string;
  padrao?: typeof LUGAR_PADRAO;
  tamanho(): { width: number; height: number };
  janela(): BrowserWindow | null;
  anotar(linha: string): void;
}

/** O canto da tela de uma janelinha: a pessoa arrasta para onde quiser, e ela volta para lá, mesmo se o monitor mudar. */
export class Canto {
  private lugar: LugarDaMini | null = null;
  private pega: { dx: number; dy: number } | null = null;

  constructor(private readonly f: Fontes) {
    try { this.lugar = lerLugar(JSON.parse(readFileSync(f.arquivo, 'utf8'))); } catch { /* primeira vez */ }
    const arrumar = () => { if (this.j?.isVisible()) this.posicionar(); };
    screen.on('display-removed', arrumar);
    screen.on('display-added', arrumar);
    screen.on('display-metrics-changed', arrumar);
  }

  private get j(): BrowserWindow | null { const j = this.f.janela(); return j && !j.isDestroyed() ? j : null; }

  largar(): void { this.pega = null; }

  posicionar(): void { const t = this.f.tamanho(); this.j?.setBounds({ ...ondeFica(this.lugar, this.monitores(), t, this.f.padrao), ...t }); }

  arrastar(fase: unknown): void {
    const { j } = this;
    if (!j) return;
    const c = screen.getCursorScreenPoint();
    if (fase === 'comeca') { const b = j.getBounds(); this.pega = { dx: c.x - b.x, dy: c.y - b.y }; return; }
    if (!this.pega) return;
    const t = this.f.tamanho();
    // Com o tamanho junto: só a posição faria ela crescer em monitores com escala.
    if (fase === 'move') { j.setBounds({ x: c.x - this.pega.dx, y: c.y - this.pega.dy, ...t }); return; }
    if (fase !== 'fim') return;
    this.pega = null;
    const b = j.getBounds();
    this.lugar = guardarLugar(b, screen.getDisplayMatching(b), t);
    this.posicionar();
    this.guardar();
  }

  /** O mesmo canto, no monitor seguinte. */
  outroMonitor(): boolean {
    const { j } = this;
    const todos = screen.getAllDisplays().sort((a, b) => emOrdem(a.bounds, b.bounds));
    if (!j || todos.length < 2) return false;
    const aqui = screen.getDisplayMatching(j.getBounds()).id;
    const m = todos[(todos.findIndex((d) => d.id === aqui) + 1) % todos.length]!;
    this.lugar = { ...(this.lugar ?? this.f.padrao ?? LUGAR_PADRAO), tela: m.id, area: { ...m.workArea } };
    this.posicionar();
    this.guardar();
    return true;
  }

  private guardar(): void { try { writeFileSync(this.f.arquivo, JSON.stringify(this.lugar)); } catch { this.f.anotar('Não consegui guardar o canto.'); } }

  /** O principal vem primeiro: é para onde ela vai se o monitor dela sumir. */
  private monitores(): Monitor[] {
    const p = screen.getPrimaryDisplay();
    return [p, ...screen.getAllDisplays().filter((d) => d.id !== p.id)];
  }
}
