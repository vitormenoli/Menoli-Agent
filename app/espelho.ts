import type { WebContents } from 'electron';
import type { Mexida } from '../nucleo/navegador';

interface Pagina { w: WebContents; v: { getBounds(): { width: number; height: number } } }
interface Fontes<P extends Pagina> {
  daFrente(): P | null;
  cdp(p: P, metodo: string, o?: object): Promise<Record<string, unknown>>;
  quadro(dados: string): void;
  anotar(linha: string): void;
}

/** Entre um quadro e outro. Mais do que isto só gasta: é para acompanhar, e não para ver filme. */
const RESPIRO = 110;
const TAMANHO = { format: 'jpeg', quality: 62, maxWidth: 1280, maxHeight: 1280 };
const BOTOES = { none: 0, left: 1, right: 2, middle: 4 } as const;
/** O que o teclado faz em um campo. Só no Mac: nos outros, a própria página conhece estes atalhos. */
const NO_MAC: Record<string, string> = { a: 'selectAll', c: 'copy', x: 'cut', z: 'undo' };

/** A página do navegador do Menoli vista em outra tela: manda a imagem quando ela muda, e traz de volta o que a pessoa fez nela. */
export class Espelho<P extends Pagina> {
  private de: P | null = null;
  private ouvindo: ((e: unknown, metodo: string, o: Record<string, unknown>) => void) | null = null;
  private espera: NodeJS.Timeout | null = null;
  private guardado = '';
  private pode = true;
  private ultimo = 0;
  private chegaram = 0;
  private fila: Promise<unknown> = Promise.resolve();
  private andando: { x: number; y: number } | null = null;
  private apertado = 0;
  ligado = false;

  constructor(private readonly f: Fontes<P>) {}

  async ligar(): Promise<void> { this.ligado = true; this.pode = true; await this.soltar(); await this.acertar(); }
  async desligar(): Promise<void> { this.ligado = false; this.guardado = ''; await this.soltar(); }

  /** A aba da frente pode ter mudado. */
  async acertar(): Promise<void> {
    const p = this.f.daFrente();
    if (!this.ligado || p === this.de) return;
    await this.soltar();
    if (!p || p.w.isDestroyed()) return;
    this.de = p;
    const chegaram = this.chegaram;
    this.ouvindo = (_e, metodo, o) => {
      if (metodo !== 'Page.screencastFrame' || this.de !== p) return;
      // Avisa na hora: sem isso o navegador joga fora os quadros seguintes, e o último, que é o que fica na tela, pode ser um deles.
      p.w.debugger.sendCommand('Page.screencastFrameAck', { sessionId: o.sessionId }).catch(() => undefined);
      this.chegou(String(o.data));
    };
    p.w.debugger.on('message', this.ouvindo as never);
    try {
      await this.f.cdp(p, 'Page.startScreencast', { ...TAMANHO, everyNthFrame: 1 });
      // Uma página parada pode não desenhar nada até alguém mexer nela.
      setTimeout(() => { if (this.ligado && this.de === p && this.chegaram === chegaram) this.f.cdp(p, 'Page.captureScreenshot', { format: 'jpeg', quality: TAMANHO.quality }).then((r) => { if (this.de === p && this.chegaram === chegaram) this.chegou(String(r.data)); }, () => undefined); }, 700);
    } catch (e) { this.f.anotar(`[navegador] Sem imagem ao vivo: ${e instanceof Error ? e.message.slice(0, 120) : 'erro'}`); }
  }

  private async soltar(): Promise<void> {
    const p = this.de;
    this.de = null;
    if (this.espera) { clearTimeout(this.espera); this.espera = null; }
    this.apertado = 0;
    if (!p || p.w.isDestroyed()) return;
    if (this.ouvindo) p.w.debugger.removeListener('message', this.ouvindo as never);
    if (p.w.debugger.isAttached()) await p.w.debugger.sendCommand('Page.stopScreencast').catch(() => undefined);
  }

  private chegou(dados: string): void { this.chegaram++; this.guardado = dados; this.mandar(); }
  /** Quem está vendo já mostrou o último. */
  recebido(): void { this.pode = true; this.mandar(); }
  private mandar(): void {
    if (!this.pode || !this.guardado || this.espera) return;
    const falta = this.ultimo + RESPIRO - Date.now();
    if (falta > 0) { this.espera = setTimeout(() => { this.espera = null; this.mandar(); }, falta); return; }
    const dados = this.guardado;
    this.guardado = '';
    this.pode = false;
    this.ultimo = Date.now();
    this.f.quadro(dados);
  }

  /** Um de cada vez e na ordem. Do mouse andando, só interessa o último lugar. `antes` pode ficar com o gesto para ele. */
  mexer(p: P, o: Extract<Mexida, { q: 'rato' | 'roda' | 'tecla' | 'texto' }>, antes: () => Promise<boolean>): Promise<void> {
    if (o.q === 'rato' && o.t === 'anda') {
      const esperava = this.andando !== null;
      this.andando = { x: o.x, y: o.y };
      if (esperava) return Promise.resolve();
      return this.por(async () => { const em = this.andando; this.andando = null; if (em) await this.rato(p, 'mouseMoved', em, 'none', 0); });
    }
    return this.por(async () => {
      if (await antes()) return;
      if (o.q === 'rato') await this.rato(p, o.t === 'desce' ? 'mousePressed' : 'mouseReleased', o, o.b, o.n);
      else if (o.q === 'roda') await this.f.cdp(p, 'Input.dispatchMouseEvent', { type: 'mouseWheel', ...this.em(p, o), deltaX: o.dx, deltaY: o.dy });
      else if (o.q === 'texto') await this.f.cdp(p, 'Input.insertText', { text: o.texto });
      else {
        const texto = o.t === 'desce' ? o.texto : '';
        const comando = process.platform === 'darwin' && o.mod === 4 ? NO_MAC[o.tecla.toLowerCase()] : undefined;
        await this.f.cdp(p, 'Input.dispatchKeyEvent', {
          type: o.t === 'sobe' ? 'keyUp' : texto ? 'keyDown' : 'rawKeyDown', key: o.tecla, code: o.codigo, windowsVirtualKeyCode: o.n, nativeVirtualKeyCode: o.n, modifiers: o.mod,
          ...(texto ? { text: texto } : {}), ...(comando ? { commands: [comando] } : {}),
        });
      }
    });
  }
  /** O que a pessoa escreveu nunca vai para o registro, nem quando dá erro. */
  private por(fazer: () => Promise<unknown>): Promise<void> { const f = this.fila.then(fazer).then(() => undefined, () => undefined); this.fila = f; return f; }
  private em(p: P, o: { x: number; y: number }): { x: number; y: number } {
    const b = p.v.getBounds(), z = p.w.getZoomFactor() || 1;
    return { x: (o.x * b.width) / z, y: (o.y * b.height) / z };
  }
  /** O ponto da página em que a pessoa tocou. */
  ponto(p: P, o: { x: number; y: number }): { x: number; y: number } { return this.em(p, o); }
  private async rato(p: P, type: string, o: { x: number; y: number }, b: keyof typeof BOTOES, n: number): Promise<void> {
    if (type === 'mousePressed') this.apertado |= BOTOES[b];
    if (type === 'mouseReleased') this.apertado &= ~BOTOES[b];
    const button = type === 'mouseMoved' ? (this.apertado & 1 ? 'left' : 'none') : b;
    await this.f.cdp(p, 'Input.dispatchMouseEvent', { type, ...this.em(p, o), button, buttons: this.apertado, clickCount: type === 'mouseMoved' ? 0 : Math.max(1, n) });
  }
}
