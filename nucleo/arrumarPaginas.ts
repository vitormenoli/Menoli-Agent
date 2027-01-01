import type { PaginaMontada } from './mexerPdf';

type Lista = readonly PaginaMontada[];
type Quais = ReadonlySet<number>;

/** As páginas escolhidas vão juntas, na ordem em que estão, para antes da posição `para`. */
export function levar(l: Lista, quais: Quais, para: number): PaginaMontada[] {
  const fica = (x: PaginaMontada): boolean => !quais.has(x.pagina);
  return [...l.slice(0, para).filter(fica), ...l.filter((x) => !fica(x)), ...l.slice(para).filter(fica)];
}
/** Um lugar para trás ou para a frente. */
export function passo(l: Lista, quais: Quais, para: -1 | 1): PaginaMontada[] {
  const de = l.findIndex((x) => quais.has(x.pagina)), ate = l.findLastIndex((x) => quais.has(x.pagina));
  return de < 0 ? [...l] : levar(l, quais, para < 0 ? Math.max(0, de - 1) : Math.min(l.length, ate + 2));
}
export const virar = (l: Lista, quais: Quais): PaginaMontada[] => l.map((x) => (quais.has(x.pagina) ? { ...x, giro: ((x.giro + 90) % 360) as PaginaMontada['giro'] } : x));
/** Do último clique até este, com os dois. */
export function entre(l: Lista, um: number, outro: number): number[] {
  const [a, b] = [um, outro].map((p) => l.findIndex((x) => x.pagina === p)) as [number, number];
  return a < 0 || b < 0 ? [outro] : l.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.pagina);
}
