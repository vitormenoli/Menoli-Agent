import { comoSeFala, numeroPorExtenso } from './porExtenso';
import { normalizar } from './texto';

/** Uma palavra que a escuta ouviu: o texto, quando começa e quando acaba, em segundos. */
export type Ouvida = [texto: string, de: number, ate: number];

/** A escuta devolve pedaços de palavra, cada um com a hora. Um espaço na frente abre uma palavra nova, e a pontuação fica com a de antes. */
export function palavrasOuvidas(r: { tokens?: unknown; timestamps?: unknown; durations?: unknown }, de = 0): Ouvida[] {
  const { tokens, timestamps, durations } = r, sai: Ouvida[] = [];
  if (!Array.isArray(tokens) || !Array.isArray(timestamps) || tokens.length !== timestamps.length) return [];
  const duram = Array.isArray(durations) && durations.length === tokens.length ? durations : null;
  let abre = true;
  for (const [i, cru] of tokens.entries()) {
    const quando = de + Number(timestamps[i]), fim = quando + (Number(duram?.[i]) || 0.08), t = String(cru), texto = t.replace(/[\s▁]+/g, '');
    if (!Number.isFinite(quando)) return [];
    abre ||= /^[\s▁]/.test(t);
    if (!texto) continue;
    const u = sai.at(-1);
    if (u && (!abre || !/[\p{L}\p{N}$€£%]/u.test(texto))) { u[0] += texto; if (/[\p{L}\p{N}]/u.test(texto)) u[2] = Math.max(u[2], fim); } else sai.push([texto, Math.max(quando, u?.[1] ?? 0), fim]);
    abre = false;
  }
  return sai;
}

const MAX_LETRAS = 1500;
/** Só as letras do que se fala. A escuta escreve "12" ou "doze", então todo número pequeno vira palavra dos dois lados. */
const letras = (t: string): string => normalizar(comoSeFala(t)).replace(/\d+/g, (n) => (n.length < 7 ? numeroPorExtenso(Number(n)) : n)).replace(/[^a-z0-9]/g, '');

/**
 * Quando cada palavra escrita começa a ser dita, pela escuta. Ela erra nomes e números, então quem casa são as letras, em ordem.
 * Nulo: essa palavra não deu para achar com segurança.
 */
export function horasDasPalavras(textos: readonly string[], ouvidas: readonly Ouvida[]): Array<number | null> {
  const nada = textos.map(() => null), deQuem: number[] = [], horas: number[] = [], abre: boolean[] = [];
  let a = '', b = '';
  textos.forEach((t, i) => { const l = letras(t); a += l; for (let k = 0; k < l.length; k++) deQuem.push(i); });
  for (const [t, de, ate] of ouvidas) { const l = letras(t); b += l; for (let k = 0; k < l.length; k++) { horas.push(de + ((ate - de) * k) / l.length); abre.push(k === 0); } }
  const n = a.length, m = b.length, L = m + 1;
  if (!n || !m || n > MAX_LETRAS || m > MAX_LETRAS) return nada;
  // Menor troca entre as duas fileiras de letras. Pular custa um pouco menos do que trocar: uma letra errada não pode valer como certa.
  // No empate, o começo de uma palavra casa com o começo de outra, e não com uma letra igual no meio dela.
  const vale = (i: number, j: number): number => (a[i] !== b[j] ? 1.2 : abre[j] && deQuem[i] !== deQuem[i - 1] ? -0.05 : 0);
  const custo = new Float32Array((n + 1) * L);
  for (let i = 1; i <= n; i++) custo[i * L] = i * 0.7;
  for (let j = 1; j <= m; j++) custo[j] = j * 0.7;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) custo[i * L + j] = Math.min(custo[(i - 1) * L + j - 1]! + vale(i - 1, j - 1), custo[(i - 1) * L + j]! + 0.7, custo[i * L + j - 1]! + 0.7);
  const casou = new Int32Array(n).fill(-1);
  for (let i = n, j = m; i > 0 && j > 0;) {
    const c = custo[i * L + j]!;
    if (Math.abs(c - custo[(i - 1) * L + j - 1]! - vale(i - 1, j - 1)) < 1e-3) { if (a[i - 1] === b[j - 1]) casou[i - 1] = j - 1; i--; j--; } else if (Math.abs(c - custo[(i - 1) * L + j]! - 0.7) < 1e-3) i--; else j--;
  }
  const r: Array<number | null> = [...nada];
  for (let i = 0; i < n;) {
    const quem = deQuem[i]!, de = i;
    while (i < n && deQuem[i] === quem) i++;
    const certas = casou.subarray(de, i).reduce((s, x) => s + (x >= 0 ? 1 : 0), 0), primeira = casou[de]! >= 0 ? casou[de]! : casou[de + 1] !== undefined && de + 1 < i && casou[de + 1]! >= 0 ? casou[de + 1]! : -1;
    if (primeira >= 0 && certas / (i - de) >= 0.6 && (abre[primeira] || i - de > 2)) r[quem] = horas[primeira]!;
  }
  return r;
}

const OUTRAS_LETRAS = /[\u0370-\u03ff\u0400-\u04ff]/;
/** Um ruído no meio da fala em português às vezes sai em russo ou em grego ("Ой, ене"). Num vídeo que é quase todo em outro alfabeto, nada muda. */
export function semOutroAlfabeto(palavras: readonly Ouvida[]): Ouvida[] {
  const outras = palavras.filter(([t]) => OUTRAS_LETRAS.test(t)).length;
  return outras && outras <= palavras.length * 0.1 ? palavras.filter(([t]) => !OUTRAS_LETRAS.test(t)) : [...palavras];
}

/** A escuta cola a moeda na palavra de antes: "costs$90". R$ e US$ ficam como estão. */
export const soltarMoeda = (texto: string): string => texto.replace(/(?<=\p{Ll})(?=[$€£]\d)/gu, ' ');
