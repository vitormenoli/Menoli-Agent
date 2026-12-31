import { Mao, type ConfigMao } from '../nucleo/mao';
import type { Carregador } from './maoWindows';

/** O que o aplicativo conta: a câmera abriu, fechou ou a mão fez um gesto. Os pontos já vêm em pixels da área de trabalho. */
type DoAplicativo =
  | { fazer: 'abriu' } | { fazer: 'fechou'; motivo: string; erro?: boolean }
  | { fazer: 'pegar'; x: number; y: number; eu: string } | { fazer: 'mover'; x: number; y: number; f: number } | { fazer: 'soltar' };

interface Fontes {
  /** Fala com a parte do aplicativo que tem a câmera. */
  aoAplicativo(m: { fazer: 'abrir' | 'ajustar'; config: ConfigMao } | { fazer: 'fechar' } | { fazer: 'alvo'; alvo: string }): void;
  carregador(): Carregador & { preparar?(): void };
  config(): ConfigMao;
  mudou(): void;
  aviso(texto: string, tom: 'info' | 'erro'): void;
}

/** Sem resposta do aplicativo neste tempo, desiste de abrir a câmera. A pessoa pode demorar em um aviso do Windows. */
const SEM_CAMERA = 40_000;

/** Liga e desliga, e leva a janela que a mão pegou. A imagem da câmera nunca chega aqui. */
export class MaoDoPc {
  readonly mao: Mao;
  private c: (Carregador & { preparar?(): void }) | null = null;
  private fila: Array<Extract<DoAplicativo, { fazer: 'pegar' | 'mover' | 'soltar' }>> = [];
  private andando = false;
  /** Só anda o que foi pego. */
  private presa = false;
  private abrindoDesde = 0;

  constructor(private readonly f: Fontes) { this.mao = new Mao(() => f.mudou()); }

  /** Só chega aqui pelo clique no cartão. */
  comecar(): void {
    this.mao.comecar();
    this.abrindoDesde = Date.now();
    this.c = this.f.carregador();
    this.c.preparar?.();
    this.f.aoAplicativo({ fazer: 'abrir', config: this.f.config() });
  }

  /** A câmera fecha sempre, mesmo que daqui ela pareça desligada. */
  parar(motivo = '', tom: 'info' | 'erro' = 'info'): boolean {
    this.f.aoAplicativo({ fazer: 'fechar' });
    this.c?.encerrar();
    this.c = null;
    this.fila = [];
    this.presa = false;
    const parou = this.mao.parar();
    if (parou && motivo) this.f.aviso(motivo, tom);
    return parou;
  }

  ajustar(): void { if (this.mao.ligada) this.f.aoAplicativo({ fazer: 'ajustar', config: this.f.config() }); }

  tique(): void {
    if (this.mao.estado().etapa === 'abrindo' && Date.now() - this.abrindoDesde > SEM_CAMERA) this.parar('A câmera não abriu. Confira se ela está ligada e peça de novo.', 'erro');
  }

  receber(m: unknown): void {
    if (!this.mao.ligada || !this.c) return;
    const g = Object(m) as DoAplicativo;
    if (g.fazer === 'abriu') return this.mao.abriu();
    if (g.fazer === 'fechou') return void this.parar(String(g.motivo).slice(0, 300), g.erro === true ? 'erro' : 'info');
    if (g.fazer !== 'soltar' && !(Number.isFinite(g.x) && Number.isFinite(g.y))) return;
    if (g.fazer === 'mover' && !(g.f >= 0.2 && g.f <= 5)) return;
    if (g.fazer !== 'pegar' && g.fazer !== 'mover' && g.fazer !== 'soltar') return;
    // Se o Windows atrasou, só o último lugar interessa.
    if (g.fazer === 'mover' && this.fila.at(-1)?.fazer === 'mover') this.fila.pop();
    this.fila.push(g);
    if (!this.andando) void this.andar();
  }

  private async andar(): Promise<void> {
    this.andando = true;
    const c = this.c;
    try {
      for (let g = this.fila.shift(); g && c && c === this.c; g = this.fila.shift()) {
        if (g.fazer === 'pegar') {
          const alvo = await c.pegar(g.x, g.y, String(g.eu));
          if (c !== this.c) break;
          this.presa = alvo === 'janela';
          this.f.aoAplicativo({ fazer: 'alvo', alvo });
        } else if (g.fazer === 'soltar') { this.presa = false; await c.soltar(); }
        else if (this.presa && !(await c.mover(g.x, g.y, g.f)) && c === this.c) { this.presa = false; this.f.aoAplicativo({ fazer: 'alvo', alvo: 'nada' }); }
      }
    } catch {
      if (c === this.c) this.parar('Não consegui mais mover as janelas, então desliguei a câmera. Peça de novo para eu tentar outra vez.', 'erro');
    }
    this.andando = false;
    if (this.fila.length && this.c) void this.andar();
  }
}

