/** O que mudou em um texto, linha por linha, como o git mostra. */
export interface LinhaMudada { t: ' ' | '+' | '-'; texto: string }
/** Um pedaço do arquivo. `antes` e `depois` são o número da primeira linha em cada lado. */
export interface TrechoMudado { antes: number; depois: number; linhas: LinhaMudada[] }
export interface Diferenca {
  caminho: string;
  /** O arquivo não existia. */
  novo?: true;
  mais: number;
  menos: number;
  trechos: TrechoMudado[];
  /** Quantas linhas ficaram de fora porque não cabiam. */
  faltam?: number;
}
/** O que uma ferramenta mudou em um arquivo de texto. `ler` só trabalha quando alguém pede para ver. */
export interface MudouTexto { caminho: string; ler(): { antes: string | null; depois: string } }

const EM_VOLTA = 3;
/** Acima disso, comparar linha por linha custa caro e ninguém lê: vira "sai tudo, entra tudo". */
const MAX_PASSOS = 1200;
export const MAX_LINHAS = 1500;
const MAX_LARGURA = 600;

/** A última quebra não é uma linha a mais. Arquivo vazio não tem linha nenhuma. */
function emLinhas(t: string): string[] {
  if (!t) return [];
  const l = t.split(/\r\n|\n|\r/);
  if (l.at(-1) === '') l.pop();
  return l;
}

/** Letras que não aparecem ou que invertem o texto fazem a linha parecer outra. Aqui elas ficam à vista. */
const aVista = (t: string): string => t.replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, (c) => `[U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);

/** O caminho mais curto de um lado para o outro (Myers, 1986). Nulo quando é diferente demais. */
function menorCaminho(a: readonly string[], b: readonly string[]): LinhaMudada[] | null {
  const n = a.length, m = b.length, max = Math.min(n + m, MAX_PASSOS), meio = max + 1;
  const v = new Int32Array(2 * max + 3);
  const passos: Int32Array[] = [];
  let d = 0, achou = n + m === 0;
  for (; d <= max && !achou; d++) {
    passos.push(v.slice(meio - d - 1, meio + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[meio + k - 1]! < v[meio + k + 1]!) ? v[meio + k + 1]! : v[meio + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[meio + k] = x;
      if (x >= n && y >= m) { achou = true; break; }
    }
  }
  if (!achou) return null;
  const linhas: LinhaMudada[] = [];
  let x = n, y = m;
  for (let e = d - 1; e >= 0; e--) {
    const antes = passos[e]!, em = (k: number) => antes[k + e + 1]!;
    const k = x - y;
    const de = k === -e || (k !== e && em(k - 1) < em(k + 1)) ? k + 1 : k - 1;
    const px = e === 0 ? 0 : em(de), py = px - (e === 0 ? 0 : de);
    while (x > px && y > py) { linhas.push({ t: ' ', texto: a[--x]! }); y--; }
    if (e === 0) break;
    if (x === px) linhas.push({ t: '+', texto: b[--y]! }); else linhas.push({ t: '-', texto: a[--x]! });
  }
  return linhas.reverse();
}

/** Em cada bloco, primeiro o que sai e depois o que entra. */
function arrumar(linhas: readonly LinhaMudada[]): LinhaMudada[] {
  const pronto: LinhaMudada[] = [];
  let entra: LinhaMudada[] = [];
  for (const l of linhas) {
    if (l.t === '+') { entra.push(l); continue; }
    if (l.t === ' ') { pronto.push(...entra); entra = []; }
    pronto.push(l);
  }
  return [...pronto, ...entra];
}

export function comparar(caminho: string, antes: string | null, depois: string, maximo = MAX_LINHAS): Diferenca {
  const a = emLinhas(antes ?? ''), b = emLinhas(depois);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let f = 0;
  while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
  const ma = a.slice(i, a.length - f), mb = b.slice(i, b.length - f);
  const meio = arrumar(menorCaminho(ma, mb) ?? [...ma.map((texto) => ({ t: '-' as const, texto })), ...mb.map((texto) => ({ t: '+' as const, texto }))]);
  const mais = meio.filter((l) => l.t === '+').length, menos = meio.filter((l) => l.t === '-').length;
  const comeco = Math.max(0, i - EM_VOLTA);
  const todas: LinhaMudada[] = [...a.slice(comeco, i).map((texto) => ({ t: ' ' as const, texto })), ...meio, ...a.slice(a.length - f, a.length - f + EM_VOLTA).map((texto) => ({ t: ' ' as const, texto }))];

  // Só o que está perto de uma mudança aparece.
  const perto = new Uint8Array(todas.length);
  todas.forEach((l, n) => { if (l.t !== ' ') perto.fill(1, Math.max(0, n - EM_VOLTA), n + EM_VOLTA + 1); });
  const trechos: TrechoMudado[] = [];
  let la = comeco + 1, lb = comeco + 1, usadas = 0, faltam = 0, atual: TrechoMudado | null = null;
  todas.forEach((l, n) => {
    if (!perto[n]) atual = null;
    else if (usadas >= maximo) { if (l.t !== ' ') faltam++; } else {
      if (!atual) trechos.push(atual = { antes: la, depois: lb, linhas: [] });
      atual.linhas.push({ t: l.t, texto: l.texto.length > MAX_LARGURA ? `${aVista(l.texto.slice(0, MAX_LARGURA))}…` : aVista(l.texto) });
      usadas++;
    }
    if (l.t !== '+') la++;
    if (l.t !== '-') lb++;
  });
  return { caminho, ...(antes === null ? { novo: true as const } : {}), mais, menos, trechos, ...(faltam ? { faltam } : {}) };
}

/** Nenhuma linha que mudou ficou de fora nem foi cortada. */
export const inteira = (d: Diferenca): boolean => !d.faltam && d.trechos.every((t) => t.linhas.every((l) => l.texto.length <= MAX_LARGURA));

/** Várias mudanças no mesmo arquivo viram uma: de como estava no começo para como ficou no fim. */
export function juntarMudancas(mudancas: readonly MudouTexto[]): Diferenca[] {
  const por = new Map<string, { antes: string | null; depois: string }>();
  for (const m of mudancas) {
    const { antes, depois } = m.ler();
    por.set(m.caminho, { antes: por.has(m.caminho) ? por.get(m.caminho)!.antes : antes, depois });
  }
  return [...por].filter(([, x]) => x.antes !== x.depois).map(([caminho, x]) => comparar(caminho, x.antes, x.depois));
}

/** O pedaço que mudou dentro de uma linha trocada por outra, para pintar mais forte. */
export function noMeio(a: string, b: string): { de: number; a: number; b: number } {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let f = 0;
  while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
  return { de: i, a: a.length - f, b: b.length - f };
}

export const contaDaDiferenca = (d: Pick<Diferenca, 'mais' | 'menos'>): string => [d.mais ? `+${d.mais}` : '', d.menos ? `−${d.menos}` : ''].filter(Boolean).join(' ') || 'só espaços';

/** Para o terminal e para o texto: uma linha por linha, com o sinal na frente. */
export const diferencaEmTexto = (d: Diferenca): string[] => [
  ...d.trechos.flatMap((t, i) => [...(i || t.antes > 1 ? [`@@ linha ${t.depois}`] : []), ...t.linhas.map((l) => `${l.t}${l.texto}`)]),
  ...(d.faltam ? [`(mais ${d.faltam} linhas mudaram)`] : []),
];
