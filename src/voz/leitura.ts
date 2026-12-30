import { partesDaLeitura } from '../../nucleo/leitura';
import type { FonteDeLeitura } from './fala';

/** O Google cobra por pedido, então as frases vão juntas até este tamanho. */
const JUNTAS = 600;

/** Um texto longo sendo lido. Guarda onde está, para pausar, voltar e continuar do mesmo ponto. */
export class Leitura implements FonteDeLeitura {
  readonly partes: string[];
  /** Começo do pedaço que está tocando agora. */
  onde = 0;
  private pedida = 0;
  private readonly comecos: number[] = [];

  constructor(readonly titulo: string, texto: string, private readonly o: { juntar(): boolean; aoMudar(): void; aoAcabar(): void; aoCalar(): void }) {
    this.partes = partesDaLeitura(texto);
  }

  proxima(): string | null {
    if (this.pedida >= this.partes.length) return null;
    this.comecos.push(this.pedida);
    let t = this.partes[this.pedida++]!;
    while (this.o.juntar() && this.pedida < this.partes.length && t.length + this.partes[this.pedida]!.length < JUNTAS) t += ` ${this.partes[this.pedida++]!}`;
    return t;
  }

  comecou(): void { this.onde = this.comecos.shift() ?? this.onde; this.o.aoMudar(); }
  acabou(): void { this.onde = this.partes.length; this.o.aoAcabar(); }
  /** Pararam a voz no meio: a frase cortada é lida de novo na volta. */
  calou(): void { this.recuar(0); this.o.aoCalar(); }
  recuar(n: number): void { this.onde = Math.max(0, this.onde - n); this.pedida = this.onde; this.comecos.length = 0; }
}
