/** Guardado antes de começar, em segundos de som, quando a voz chega mais rápido do que toca. */
export const RESERVA_S = 0.12;
/** Depois de um engasgo, junta mais antes de voltar: uma pausa só é melhor que um corte a cada palavra. */
const DEPOIS_DO_ENGASGO = [0.6, 1.2, 2] as const;
/** O maior silêncio dentro de uma frase, no relógio. Passou disto, a voz leve assume ou ele segue com o que tem. */
export const SILENCIO_MAXIMO_S = 2.2;
/** Com uma espera prevista maior que esta, nem começa: a conta erra um pouco, e esperar tudo para desistir no fim é o pior dos dois. */
const VALE_ESPERAR_S = 1.6;
/** Com menos tempo que isto, um pedaço atrasado parece uma placa ocupada. */
const MEDIDA_S = 0.7;
const LEMBRA = 3;
/**
 * Antes de conhecer a voz. A de estúdio manda pedaços que crescem (0,08 s, 0,16, 0,32, 0,64...):
 * tocando desde o primeiro, o quarto chega tarde.
 */
const ESPERA_INICIAL_S = 0.15;
const FOLGA_S = 0.05;
const MAIOR_PEDACO_S = 1;

/** Quando cada pedaço da frase chegou, para saber quanto a próxima precisa esperar. */
export class Chegada {
  private comecou = 0;
  private ate = 0;
  private primeiro = 0;
  private ultimo = 0;
  private crescem = 1;
  /** Quanto o som teria faltado se tocasse desde o primeiro pedaço. */
  atraso = 0;
  /** Segundos de som que já chegaram. */
  segundos = 0;

  chegou(segundos: number, agora: number): void {
    if (!this.segundos) { this.comecou = agora; this.primeiro = segundos; }
    else this.atraso = Math.max(this.atraso, agora - this.comecou - this.segundos);
    if (this.ultimo) this.crescem = Math.min(2, Math.max(1, segundos / this.ultimo));
    this.ultimo = segundos;
    this.segundos += segundos;
    this.ate = agora;
  }
  get inicio(): number { return this.comecou; }
  /** Já dá para confiar na velocidade desta frase, e não na das últimas. */
  get medida(): boolean { return this.ate - this.comecou >= MEDIDA_S; }
  /** Dá para tocar até o fim da frase sem parar de novo? */
  basta(guardado: number, engasgos: number, previsto: number, agora: number): boolean {
    if (guardado < (engasgos ? DEPOIS_DO_ENGASGO[Math.min(engasgos, DEPOIS_DO_ENGASGO.length) - 1]! : RESERVA_S) || this.falta(guardado, previsto, agora) > 0) return false;
    // Cada pedaço só chega inteiro, e os primeiros crescem: o guardado precisa durar até o maior deles.
    let chegam = 0;
    for (let p = this.proximo; ; p = Math.min(MAIOR_PEDACO_S, p * this.crescem)) {
      if (guardado + chegam < (chegam + p) / this.ritmo - (agora - this.ate) + FOLGA_S) return false;
      chegam += p;
      if (this.crescem < 1.1 || p >= MAIOR_PEDACO_S) return true;
    }
  }
  /** Nem esperando o máximo a frase sairia inteira. */
  semJeito(guardado: number, previsto: number, agora: number): boolean { return this.medida && this.falta(guardado, previsto, agora) > VALE_ESPERAR_S; }
  /** Segundos no relógio até o que está guardado bastar, pela velocidade desta frase até aqui. */
  private falta(guardado: number, previsto: number, agora: number): number {
    const { ritmo } = this;
    const resto = Math.max(0, previsto - this.segundos);
    if (ritmo >= 1) return 0;
    // Parte do próximo pedaço já está pronta do outro lado.
    return resto * (1 / ritmo - 1) * 1.15 + Math.max(0, Math.min(resto, this.proximo) - ritmo * (agora - this.ate)) - guardado;
  }
  private get proximo(): number { return Math.min(MAIOR_PEDACO_S, this.ultimo * this.crescem); }
  /** Segundos de som por segundo de relógio. O primeiro pedaço só marca o começo. */
  private get ritmo(): number { const t = this.ate - this.comecou; return t > 0 ? (this.segundos - this.primeiro) / t : Infinity; }
  /** Sai mais devagar do que toca: a falta cresce com o tamanho da frase. */
  get devagar(): boolean { return this.ritmo < 1; }
}

const vistas: Array<{ atraso: number; porSegundo: number; duracao?: number }> = [];
/** Guarda as últimas frases. Quando a placa volta ao normal, as lentas saem da conta. */
export function aprenderEspera(c: Chegada, previsto: number): void {
  if (c.segundos < 0.5) return;
  vistas.push({ atraso: c.atraso, porSegundo: c.devagar ? c.atraso / c.segundos : 0, ...(previsto > 0 ? { duracao: Math.min(1.8, Math.max(0.6, c.segundos / previsto)) } : {}) });
  if (vistas.length > LEMBRA) vistas.shift();
}
/** A última frase não acompanhou. A próxima mede a velocidade antes de dizer a primeira palavra. */
export function aprenderQueNaoDeu(): void { vistas.push({ atraso: SILENCIO_MAXIMO_S, porSegundo: 0 }); if (vistas.length > LEMBRA) vistas.shift(); }
/** Quanto esperar depois do primeiro pedaço de uma frase deste tamanho, pelo que as últimas mostraram. */
export function esperaDaFrase(segundos: number): number {
  if (!vistas.length) return ESPERA_INICIAL_S;
  const s = Math.max(0, ...vistas.map((v) => Math.max(v.atraso, v.porSegundo * segundos)));
  return s < 0.01 ? 0 : Math.min(SILENCIO_MAXIMO_S, s + Math.max(FOLGA_S, s * 0.15));
}
export const esquecerEsperas = (): void => { vistas.length = 0; };

const LETRAS_POR_SEGUNDO = 14;
/** Pelo número de letras, sem conhecer a voz. */
export const duracaoDaFala = (texto: string, velocidade: number): number => texto.length / LETRAS_POR_SEGUNDO / Math.max(0.5, velocidade);
/** Quanto esta voz demora a mais que a conta das letras. Antes de ouvir, melhor contar com um pouco a mais. */
export function ritmoDaVoz(): number {
  const ds = vistas.flatMap((v) => v.duracao ?? []);
  return ds.length ? ds.reduce((s, d) => s + d, 0) / ds.length : 1.15;
}

/** O que ainda falta dizer de uma frase que parou no meio. Volta um pouco, porque o ponto certo é só uma estimativa. */
export function oQueFalta(texto: string, parte: number): string {
  const ate = Math.floor(texto.length * Math.min(1, parte) * 0.85);
  if (ate < 20) return texto;
  const virgula = [...texto.slice(0, ate).matchAll(/[,;:]\s+/g)].at(-1);
  const pausa = virgula ? virgula.index + virgula[0].length : 0;
  return texto.slice(ate - pausa < 40 ? pausa : texto.lastIndexOf(' ', ate - 12) + 1);
}
