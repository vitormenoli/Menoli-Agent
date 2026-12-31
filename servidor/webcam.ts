import type { Webcam } from '../nucleo/ferramentas/camera';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { Imagem } from '../nucleo/provedores/tipos';

/** A pessoa pode demorar para liberar a câmera no Windows, e algumas levam segundos para acender. */
const PRAZO = 25_000;
const MAX_FOTO = 6_000_000;

/** Pede a foto à janelinha do aplicativo, uma de cada vez. A imagem passa pela memória e não é guardada. */
export class WebcamDoPc implements Webcam {
  private n = 0;
  private espera: { n: number; fim(r: { foto?: string; erro?: string }): void } | null = null;

  constructor(private readonly o: { pedir?(m: unknown): void; /** 0 é a primeira câmera, a mesma do controle com a mão. */ qual(): number; prazoMs?: number }) {}

  get existe(): boolean { return this.o.pedir !== undefined; }

  async tirar(sinal: AbortSignal): Promise<Imagem> {
    if (this.espera) throw new ErroFerramenta('Já estou olhando pela câmera. Espere essa foto terminar.');
    const n = ++this.n;
    const r = await new Promise<{ foto?: string; erro?: string }>((ok) => {
      const desistir = () => fim({ erro: 'Cancelado.' });
      const fim = (x: { foto?: string; erro?: string }) => {
        if (this.espera?.n !== n) return;
        this.espera = null;
        clearTimeout(prazo);
        sinal.removeEventListener('abort', desistir);
        // Sem foto, a janelinha não pode ficar com a câmera aberta.
        if (!x.foto) this.o.pedir!({ fazer: 'fechar', n });
        ok(x);
      };
      const prazo = setTimeout(() => fim({ erro: 'A câmera demorou demais para abrir.' }), this.o.prazoMs ?? PRAZO);
      this.espera = { n, fim };
      sinal.addEventListener('abort', desistir);
      if (sinal.aborted) return desistir();
      this.o.pedir!({ fazer: 'foto', n, camera: this.o.qual() });
    });
    if (!r.foto) throw new ErroFerramenta(r.erro || 'Não consegui olhar pela câmera.');
    return { tipo: 'image/jpeg', dados: r.foto };
  }

  receber(m: unknown): void {
    const x = Object(m) as { n?: unknown; foto?: unknown; erro?: unknown };
    if (!this.espera || x.n !== this.espera.n) return;
    if (typeof x.foto === 'string' && x.foto.length <= MAX_FOTO && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(x.foto)) this.espera.fim({ foto: x.foto });
    else this.espera.fim({ erro: typeof x.erro === 'string' ? x.erro.slice(0, 300) : '' });
  }
}
