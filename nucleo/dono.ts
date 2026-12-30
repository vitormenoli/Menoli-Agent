import type { EstadoVozes } from './protocolo';
import { normalizar } from './texto';

/** Reconhecer quem fala é um filtro de conforto, não uma tranca: uma gravação ou uma voz parecida passa. */
export type Rigor = 'solto' | 'normal' | 'rigoroso';
const LIMIAR: Readonly<Record<Rigor, number>> = { solto: 0.38, normal: 0.48, rigoroso: 0.58 };
/** Em fala curta, a mesma voz fica bem menos parecida com ela mesma. */
const CURTA = 1.3;
const FOLGA_CURTA = 0.12;
const IGUAL_A_SI = 0.5;

export const FRASES_DO_DONO = [
  'Hoje eu quero organizar minhas tarefas e deixar o dia mais leve.',
  'Quando chove de tarde, eu gosto de tomar um café bem quente.',
  'O computador está ligado e a janela do meu quarto está aberta.',
  'Amanhã cedo eu vou resolver aquele problema que ficou para trás.',
  'Pode falar comigo do seu jeito, que eu respondo do meu.',
] as const;

export interface EstadoDono {
  modelo: EstadoVozes;
  temPerfil: boolean;
  /** Aprendendo a voz agora: quantas frases já valeram. */
  aprendendo: { feitas: number; frase: string; recado?: string } | null;
  /** Até quando qualquer pessoa pode falar. Zero: ninguém convidado. */
  convidadoAte: number;
}

export function semelhanca(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  if (a.length !== b.length) return 0;
  for (let i = 0; i < a.length; i++) { ab += a[i]! * b[i]!; aa += a[i]! ** 2; bb += b[i]! ** 2; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function juntarVozes(vozes: readonly Float32Array[]): Float32Array {
  const r = new Float32Array(vozes[0]?.length ?? 0);
  for (const v of vozes) {
    const n = Math.hypot(...v) || 1;
    for (let i = 0; i < r.length; i++) r[i]! += v[i]! / n / vozes.length;
  }
  return r;
}

export const ehDono = (parecida: number, segundos: number, rigor: Rigor): boolean => parecida >= LIMIAR[rigor] - (segundos < CURTA ? FOLGA_CURTA : 0);

/** A frase que mais destoa das outras, quando destoa demais: pode ter sido outra pessoa ou a TV. */
export function destoa(vozes: readonly Float32Array[]): number {
  const notas = vozes.map((v, i) => semelhanca(v, juntarVozes(vozes.filter((_, j) => j !== i))));
  const pior = Math.min(...notas);
  return pior < IGUAL_A_SI ? notas.indexOf(pior) : -1;
}

/** Só vale a frase pedida, para a TV ligada não entrar no lugar da pessoa. */
export function falouAFrase(ouvido: string, frase: string): boolean {
  const palavras = (t: string) => normalizar(t).match(/[a-z]{3,}/g) ?? [];
  const ouvidas = new Set(palavras(ouvido));
  const pedidas = palavras(frase);
  return pedidas.filter((p) => ouvidas.has(p)).length >= pedidas.length * 0.6;
}
