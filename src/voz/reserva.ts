/** Guardado antes de começar, em segundos de som, quando a voz chega mais rápido do que toca. */
export const RESERVA_S = 0.12;
/** Depois de um engasgo, junta mais antes de voltar: uma pausa só é melhor que um corte a cada palavra. */
const DEPOIS_DO_ENGASGO = [0.6, 1.2, 2] as const;
/** Passou disto, melhor começar a falar e arriscar uma pausa. */
const ESPERA_MAXIMA_S = 3;
const LEMBRA = 3;
/**
 * Antes de conhecer a voz. A de estúdio manda pedaços que crescem (0,08 s, 0,16, 0,32, 0,64...):
 * tocando desde o primeiro, o quarto chega tarde.
 */
const ESPERA_INICIAL_S = 0.15;
const FOLGA_S = 0.05;

/** Quando cada pedaço da frase chegou, para saber quanto a próxima precisa esperar. */
export class Chegada {
  private comecou = 0;
  private ate = 0;
  private primeiro = 0;
  /** Quanto o som teria faltado se tocasse desde o primeiro pedaço. */
  atraso = 0;
  /** Segundos de som que já chegaram. */
  segundos = 0;

  chegou(segundos: number, agora: number): void {
    if (!this.segundos) { this.comecou = agora; this.primeiro = segundos; }
    else this.atraso = Math.max(this.atraso, agora - this.comecou - this.segundos);
    this.segundos += segundos;
    this.ate = agora;
  }
  get inicio(): number { return this.comecou; }
  /** Segundos guardados para tocar o resto sem parar de novo, pela velocidade desta frase até aqui. */
  reserva(engasgos: number, previsto: number): number {
    if (!engasgos) return RESERVA_S;
    const { ritmo } = this;
    const resto = ritmo < 1 ? Math.max(0, previsto - this.segundos) * (1 / ritmo - 1) * 1.15 : 0;
    return Math.min(ESPERA_MAXIMA_S, Math.max(resto, DEPOIS_DO_ENGASGO[Math.min(engasgos, DEPOIS_DO_ENGASGO.length) - 1]!));
  }
  /** Segundos de som por segundo de relógio. O primeiro pedaço só marca o começo. */
  private get ritmo(): number { const t = this.ate - this.comecou; return t > 0 ? (this.segundos - this.primeiro) / t : Infinity; }
  /** Sai mais devagar do que toca: a falta cresce com o tamanho da frase. */
  get devagar(): boolean { return this.ritmo < 1; }
}

const vistas: Array<{ atraso: number; porSegundo: number }> = [];
/** Guarda as últimas frases. Quando a placa volta ao normal, as lentas saem da conta. */
export function aprenderEspera(c: Chegada): void {
  if (c.segundos < 0.5) return;
  vistas.push({ atraso: c.atraso, porSegundo: c.devagar ? c.atraso / c.segundos : 0 });
  if (vistas.length > LEMBRA) vistas.shift();
}
/** Quanto esperar depois do primeiro pedaço de uma frase deste tamanho, pelo que as últimas mostraram. */
export function esperaDaFrase(segundos: number): number {
  if (!vistas.length) return ESPERA_INICIAL_S;
  const s = Math.max(0, ...vistas.map((v) => Math.max(v.atraso, v.porSegundo * segundos)));
  return s < 0.01 ? 0 : Math.min(ESPERA_MAXIMA_S, s + Math.max(FOLGA_S, s * 0.15));
}
export const esquecerEsperas = (): void => { vistas.length = 0; };

const LETRAS_POR_SEGUNDO = 14;
export const duracaoDaFala = (texto: string, velocidade: number): number => texto.length / LETRAS_POR_SEGUNDO / Math.max(0.5, velocidade);
