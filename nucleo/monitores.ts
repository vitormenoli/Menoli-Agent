import { normalizar } from './texto';

/** Como a pessoa fala de um monitor sem dizer o número. `trocar`: o último saiu do monitor errado. */
export const MONITORES_FALADOS = ['principal', 'outro', 'trocar', 'esquerda', 'direita', 'cima', 'baixo', 'meio'] as const;
/** Zero é o monitor em que a pessoa está. Os números contam da esquerda para a direita. */
export type QualMonitor = number | (typeof MONITORES_FALADOS)[number];
export const MAX_MONITOR = 9;
export interface TelaDoPc { x: number; y: number; largura: number; altura: number; principal: boolean }

/** A ordem dos números, que é a mesma nos prints, nas gravações e na foto que vai para a IA. */
export const emOrdem = (a: { x: number; y: number }, b: { x: number; y: number }): number => a.x - b.x || a.y - b.y;

export const UM_SO = 'Este PC só tem um monitor ligado.';
/** O índice do monitor pedido, ou -1 se ele não existir. `base` é o monitor de que "outro" é o outro. O print faz a mesma conta em PowerShell, em servidor/print.ts. */
export function qualTela(telas: readonly TelaDoPc[], qual: QualMonitor, base: number): number {
  const n = telas.length;
  const extremo = (y: (t: TelaDoPc) => number) => telas.reduce((m, t, i) => (y(t) < y(telas[m]!) ? i : m), 0);
  switch (qual) {
    case 'principal': return Math.max(0, telas.findIndex((t) => t.principal));
    case 'outro': case 'trocar': return n < 2 ? -1 : (base + 1) % n;
    case 'esquerda': return 0;
    case 'direita': return n - 1;
    case 'cima': return extremo((t) => t.y);
    case 'baixo': return extremo((t) => -t.y);
    case 'meio': return n < 3 ? -1 : Math.floor(n / 2);
    default: return qual === 0 ? base : qual >= 1 && qual <= n ? qual - 1 : -1;
  }
}

/** "da direita", "de cima": como falar do monitor sem depender do número, que muda de programa para programa. Vazio quando não ajuda. */
export function lugarDaTela(telas: readonly TelaDoPc[], i: number): string {
  const n = telas.length;
  if (!telas[i] || n < 2) return '';
  const xs = telas.map((t) => t.x + t.largura / 2);
  const ys = telas.map((t) => t.y + t.altura / 2);
  const abre = (v: number[]) => Math.max(...v) - Math.min(...v);
  // Dois lado a lado e um em cima: "o da direita" não diria qual é.
  if (n > 2 && Math.min(abre(xs) / telas[i].largura, abre(ys) / telas[i].altura) > 0.5) return '';
  const [v, nomes] = abre(xs) >= abre(ys) ? [xs, ['da esquerda', 'da direita']] : [ys, ['de cima', 'de baixo']];
  const antes = v.filter((x) => x < v[i]!).length;
  return antes === 0 ? nomes[0]! : antes === n - 1 ? nomes[1]! : n === 3 ? 'do meio' : '';
}

export interface MonitorUsado { numero: number; de: number; lugar: string }
/** "o monitor 2 de 2, o da direita". */
export const monitorDito = (m: MonitorUsado): string => `o monitor ${m.numero} de ${m.de}${m.lugar ? `, o ${m.lugar}` : ''}`;
/** "o monitor da direita": curto, para a voz. */
export const monitorCurto = (m: MonitorUsado): string => `monitor ${m.lugar || m.numero}`;

const NUMEROS: Record<string, number> = { um: 1, primeiro: 1, dois: 2, segundo: 2, tres: 3, terceiro: 3, quatro: 4, quarto: 4 };
const COISA = '(?:monitor|tela)';
/** Sem grupos de captura, para caber em outra expressão. */
export const FALA_DE_MONITOR = `(?:${COISA} (?:\\d|um|dois|tres|quatro|principal|(?:(?:d[aeo]|n[ao]|a|em) )?(?:lado )?(?:d[aeo] )?(?:esquerd[ao]|direit[ao]|cima|baixo|meio))|(?:primeiro|segundo|terceiro|quarto|outro) monitor|(?:segunda|outra) tela|(?:monitor|tela) do lado)`;

/** O monitor em "monitor 2", "segundo monitor", "outra tela" ou "monitor da direita". Zero: não falou de nenhum. `n` já vem sem acento. */
export function monitorFalado(n: string): QualMonitor {
  const dito = new RegExp(`\\b${FALA_DE_MONITOR}\\b`).exec(n)?.[0];
  if (!dito) return 0;
  if (/^outr|do lado$/.test(dito)) return 'outro';
  if (/^segunda tela$/.test(dito)) return 2;
  const lugar = /\b(principal|esquerd|direit|cima|baixo|meio)/.exec(dito)?.[1];
  if (lugar) return ({ esquerd: 'esquerda', direit: 'direita' }[lugar] ?? lugar) as QualMonitor;
  const numero = /\d/.exec(dito)?.[0];
  return numero ? Number(numero) : NUMEROS[dito.split(' ').find((p) => p in NUMEROS) ?? ''] ?? 0;
}

/** O que veio da IA, da regra ou das opções: um número, uma palavra ou uma frase curta. Nulo se não for monitor nenhum. */
export function lerQualMonitor(v: unknown): QualMonitor | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.min(MAX_MONITOR, Math.trunc(v)) : null;
  if (typeof v !== 'string') return null;
  const n = normalizar(v).trim();
  if (/^\d$/.test(n)) return Number(n);
  const palavra = MONITORES_FALADOS.find((m) => m === n);
  if (palavra) return palavra;
  if (/^(?:em uso|atual|esse|este|qualquer|automatico)$|\bem uso\b|o que eu estiver/.test(n)) return 0;
  return monitorFalado(n) || monitorFalado(`monitor ${n}`) || null;
}

const ERRADO = new RegExp(`^(?:(?:nao|errado|errou|ta errado|esta errado|esse nao|esse ai nao|nao e esse|nao era esse),? ?)*(?:(?:(?:e|era|foi|quero|queria|tira|tire|pega|faz|print) )?(?:d?o|d?a|n[oa]|d[oa]|e o|era o)? ?(?:outr[oa](?: ${COISA})?(?: la)?)|(?:e |era |foi )?(?:o |no |do )?${COISA} errad[oa]|(?:voce |vc )?(?:errou|trocou) (?:o |de )?(?:monitor|a tela|tela))(?: (?:nao esse|menoli|porra|cara|mano))*$`);
/** "não, o outro", logo depois de um print: ele saiu do monitor errado. */
export const pedeOOutro = (texto: string): boolean => ERRADO.test(normalizar(texto).replace(/[.,!?;]+/g, ' ').replace(/\s+/g, ' ').trim());
