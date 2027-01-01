/** Quanto a cena desenha agora. A escolha da pessoa é o teto; abaixo dela, manda o fôlego da máquina. */
export type NivelDaCena = 'minima' | 'leve' | 'normal' | 'alta';
const ORDEM: readonly NivelDaCena[] = ['minima', 'leve', 'normal', 'alta'];

const JANELA = 24;
/** Abaixo de uns 22 quadros por segundo a tela já parece travada. */
const LENTO = 45;
const FOLGADO = 21;
const ESPERA = 60_000;

/** Sem placa de vídeo, quem desenha é o processador: melhor começar leve do que travar a conversa. */
export const semPlaca = (quemDesenha: string): boolean => /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe/i.test(quemDesenha);

/** O menor tempo entre dois desenhos. Quem já cochilou chegou na hora certa: jogar este quadro fora cortaria os 30 por segundo pela metade. */
export const intervaloMinimo = (nivel: NivelDaCena, parado: boolean, cochilou: boolean): number =>
  nivel === 'minima' ? 95 : cochilou ? 0 : parado || nivel === 'leve' ? 31 : 12;

/** Baixa um degrau quando a tela engasga e tenta subir de novo quando sobra. Quem sobe e engasga outra vez espera mais. */
export class Folego {
  private agora: number;
  private soma = 0;
  private quantos = 0;
  private folgado = 0;
  private espera = ESPERA;
  constructor(private teto: Exclude<NivelDaCena, 'minima'>, private readonly fraca = false) { this.agora = this.primeiro(); }

  private primeiro(): number { return this.fraca ? 0 : ORDEM.indexOf(this.teto); }
  get nivel(): NivelDaCena { return ORDEM[this.agora]!; }

  /** A pessoa escolheu de novo, ou a tela voltou: a conta recomeça. */
  recomecar(teto = this.teto): void { this.teto = teto; this.agora = this.primeiro(); this.espera = ESPERA; this.zerar(); this.folgado = 0; }
  private zerar(): void { this.soma = 0; this.quantos = 0; }

  /** Recebe o tempo entre dois quadros, em ms. Devolve true quando o nível mudou. */
  passou(ms: number): boolean {
    // Um vão grande é a janela coberta ou o PC suspenso, não falta de fôlego.
    if (ms > 700) { this.zerar(); return false; }
    this.soma += ms;
    if (++this.quantos < JANELA) return false;
    const media = this.soma / this.quantos;
    const tempo = this.soma;
    this.zerar();
    if (media > LENTO) {
      if (this.folgado < 0) this.espera = Math.min(this.espera * 2, 16 * ESPERA);
      this.folgado = 0;
      if (this.agora === 0) return false;
      this.agora--;
      return true;
    }
    if (this.fraca || media > FOLGADO || this.agora >= ORDEM.indexOf(this.teto)) { if (this.folgado > 0) this.folgado = 0; else if (this.folgado < 0) this.folgado = Math.min(0, this.folgado + tempo); return false; }
    this.folgado = this.folgado < 0 ? tempo : this.folgado + tempo;
    if (this.folgado < this.espera) return false;
    this.agora++;
    // Negativo: acabou de subir. Engasgar neste meio-tempo quer dizer que não era para ter subido.
    this.folgado = -20_000;
    return true;
  }
}
