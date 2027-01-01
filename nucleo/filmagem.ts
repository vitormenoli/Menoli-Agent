import type { Forma } from './atelieBase';
import type { Pronto } from './narracao';

/** A narração que vira vídeo: as palavras aparecem na hora em que são ditas, em cima das imagens da pessoa ou de um fundo que se mexe com a voz. */
export const MAX_FUNDOS = 12;
/** Um vídeo maior do que isto não cabe na memória de quem monta. O áudio não tem este limite. */
export const MAX_FILME_S = 600;
export const MAX_FILME_BYTES = 320 * 1024 * 1024;
export const QUADROS_POR_SEGUNDO = 30;
/** 48 mil amostras por segundo: o codificador de som do Windows não aceita as 24 mil das vozes. */
export const TAXA_DO_FILME = 48_000;

export const MEDIDAS: Readonly<Record<Forma, { largura: number; altura: number }>> = { em_pe: { largura: 1080, altura: 1920 }, deitada: { largura: 1920, altura: 1080 }, quadrada: { largura: 1080, altura: 1080 } };
/** Letras por linha e linhas por vez. No celular em pé a letra é grande e passa rápido. */
const CABE: Readonly<Record<Forma, { letras: number; linhas: number }>> = { em_pe: { letras: 16, linhas: 2 }, deitada: { letras: 38, linhas: 2 }, quadrada: { letras: 22, linhas: 2 } };

export interface Palavra { de: number; ate: number; quem: number; texto: string }
/** O que fica na tela de uma vez. */
export interface Bloco { de: number; ate: number; quem: number; linhas: Palavra[][] }
/** O que a janela precisa saber para desenhar. `som` e `fundos`: quantos bytes de cada um vêm depois. */
export interface Cena { forma: Forma; taxa: number; dura: number; pessoas: string[]; blocos: Bloco[]; /** Quando cada imagem entra. */ trocas: number[]; som: number; fundos: number[] }

const PASSO_S = 0.02;
/**
 * Quando cada palavra é dita. As vozes só dizem quando o trecho começa e acaba, então o tempo é dividido pelo tamanho de cada palavra,
 * contando só os pedaços em que há som: assim uma pausa no meio da frase não adianta nem atrasa o que vem depois.
 */
export function palavrasDe(p: Pronto): Palavra[] {
  const passo = Math.max(1, Math.round(p.taxa * PASSO_S));
  return p.tempos.flatMap((t) => {
    const textos = t.texto.split(/\s+/).filter(Boolean), pesos = textos.map((x) => x.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5), total = pesos.reduce((n, x) => n + x, 0);
    const de = Math.round(t.de * p.taxa), ate = Math.round(t.ate * p.taxa), cheios: number[] = [];
    let pico = 0;
    const forca: number[] = [];
    for (let i = de; i < ate; i += passo) { let s = 0; const fim = Math.min(ate, i + passo); for (let j = i; j < fim; j++) s += Math.abs(p.pcm[j]!); forca.push(s / (fim - i)); pico = Math.max(pico, forca.at(-1)!); }
    forca.forEach((f, i) => { if (f > pico * 0.06) cheios.push(i); });
    if (!cheios.length || !total) return [];
    /** A fração do que foi dito vira segundos. */
    const quando = (x: number, comeco: boolean): number => { const i = x * cheios.length, k = Math.min(cheios.length - 1, comeco ? Math.floor(i) : Math.max(0, Math.ceil(i) - 1)); return Math.min(t.ate, t.de + (cheios[k]! + (comeco ? 0 : 1)) * (passo / p.taxa)); };
    let soma = 0;
    return textos.map((texto, i) => { const a = quando(soma / total, true); soma += pesos[i]!; return { de: a, ate: Math.max(a, quando(soma / total, false)), quem: t.quem, texto }; });
  });
}

/** Quebra uma frase no menor número de linhas que couber, todas de tamanho parecido: uma palavra sozinha na última passa rápido demais. */
function emLinhas(frase: readonly Palavra[], letras: number): Palavra[][] {
  const n = frase.length, custo = [0, ...Array<number>(n).fill(Infinity)], de = Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    let tem = -1;
    for (let j = i - 1; j >= 0; j--) {
      tem += frase[j]!.texto.length + 1;
      if (tem > letras && j < i - 1) break;
      // O custo fixo vem primeiro: menos linhas. Depois, o que sobrou em cada uma, e parar na vírgula é melhor.
      const c = custo[j]! + 1000 + (Math.max(0, letras - tem) / letras) ** 2 - (i < n && /[,;]$/.test(frase[i - 1]!.texto) ? 0.3 : 0);
      if (c < custo[i]!) { custo[i] = c; de[i] = j; }
    }
  }
  const r: Palavra[][] = [];
  for (let i = n; i > 0; i = de[i]!) r.unshift(frase.slice(de[i]!, i));
  return r;
}

/** Junta as palavras no que cabe na tela. Uma frase nova, outra pessoa ou uma pausa sempre abre outro bloco. */
export function blocosDe(palavras: readonly Palavra[], forma: Forma, dura: number): Bloco[] {
  const { letras, linhas } = CABE[forma], frases: Palavra[][] = [];
  for (const [i, p] of palavras.entries()) {
    const antes = palavras[i - 1];
    if (!antes || /[.!?…:]["'”’)]*$/.test(antes.texto) || p.quem !== antes.quem || p.de - antes.ate > 0.45) frases.push([]);
    frases.at(-1)!.push(p);
  }
  const blocos = frases.flatMap((f) => {
    const todas = emLinhas(f, letras), r: Bloco[] = [];
    const largo = (l: readonly Palavra[] | undefined): number => l?.reduce((s, p) => s + p.texto.length + 1, 0) ?? 0;
    // Sobrando uma linha, fica sozinha a mais comprida das pontas: a curta passaria rápido demais.
    for (let i = 0, k = todas.length % linhas && largo(todas.at(-1)) < largo(todas[0]) ? todas.length % linhas : linhas; i < todas.length; i += k, k = linhas) { const l = todas.slice(i, i + k); r.push({ de: l[0]![0]!.de, ate: l.at(-1)!.at(-1)!.ate, quem: f[0]!.quem, linhas: l }); }
    return r;
  });
  // O texto não pisca: fica até o próximo entrar, e some quando a pausa é grande.
  blocos.forEach((x, i) => { const proximo = blocos[i + 1]?.de ?? dura; x.ate = proximo - x.ate < 0.7 ? proximo : x.ate + 0.35; });
  return blocos;
}

/** Quando cada imagem entra: divididas por igual, mas trocando no começo de uma fala. */
export function trocasDe(blocos: readonly Bloco[], quantas: number, dura: number): number[] {
  const r: number[] = [];
  for (let i = 0; i < quantas; i++) {
    const ideal = (dura * i) / quantas, perto = blocos.reduce((m, b) => (Math.abs(b.de - ideal) < Math.abs(m - ideal) ? b.de : m), ideal + dura);
    const t = !i ? 0 : Math.abs(perto - ideal) < dura / quantas / 3 ? perto : ideal;
    r.push(Math.max(t, r.at(-1) ?? 0));
  }
  return r;
}

/** Qual imagem aparece, quanto da próxima já entrou e o quanto a câmera chegou perto. */
export const TROCA_S = 0.45;
export function fundoEm(t: number, trocas: readonly number[], dura: number): Array<{ qual: number; forca: number; zoom: number }> {
  if (!trocas.length) return [];
  let i = trocas.length - 1;
  while (i > 0 && trocas[i]! > t) i--;
  const um = (k: number, forca: number) => {
    const de = trocas[k]!, ate = (trocas[k + 1] ?? dura) + TROCA_S, x = Math.min(1, Math.max(0, (t - de) / Math.max(0.1, ate - de)));
    // Uma aproxima, a seguinte afasta: sempre no mesmo sentido cansa.
    return { qual: k, forca, zoom: 1 + 0.1 * (k % 2 ? 1 - x : x) };
  };
  const entrou = i ? Math.min(1, (t - trocas[i]!) / TROCA_S) : 1;
  return entrou < 1 ? [um(i - 1, 1), um(i, entrou)] : [um(i, 1)];
}

/** A altura da voz agora, de 0 a 1. */
export function volumeEm(pcm: Int16Array, taxa: number, t: number, janela = 0.04): number {
  const de = Math.max(0, Math.round((t - janela / 2) * taxa)), ate = Math.min(pcm.length, Math.round((t + janela / 2) * taxa));
  let s = 0;
  for (let i = de; i < ate; i += 4) s += Math.abs(pcm[i]!);
  return ate > de ? Math.min(1, (s * 4) / (ate - de) / 7000) : 0;
}

const TOQUES = 16;
/** Muda a quantidade de amostras por segundo sem deixar chiado. */
export function reamostrar(pcm: Int16Array, de: number, para: number): Int16Array<ArrayBuffer> {
  if (de === para) return new Int16Array(pcm);
  const r = new Int16Array(Math.round((pcm.length * para) / de)), corte = Math.min(1, para / de) * 0.97, FASES = 256;
  const filtro = new Float32Array((FASES + 1) * TOQUES * 2);
  for (let f = 0; f <= FASES; f++) {
    let soma = 0;
    for (let k = 0; k < TOQUES * 2; k++) { const x = k - TOQUES + 1 - f / FASES, s = x ? Math.sin(Math.PI * x * corte) / (Math.PI * x) : corte, v = s * (0.5 + 0.5 * Math.cos((Math.PI * x) / TOQUES)) * (Math.abs(x) <= TOQUES ? 1 : 0); filtro[f * TOQUES * 2 + k] = v; soma += v; }
    for (let k = 0; k < TOQUES * 2; k++) filtro[f * TOQUES * 2 + k]! /= soma;
  }
  for (let i = 0; i < r.length; i++) {
    const x = (i * de) / para, j = Math.floor(x), f = Math.round((x - j) * FASES) * TOQUES * 2;
    let s = 0;
    for (let k = 0; k < TOQUES * 2; k++) s += (pcm[j + k - TOQUES + 1] ?? 0) * filtro[f + k]!;
    r[i] = Math.max(-32768, Math.min(32767, Math.round(s)));
  }
  return r;
}

/** Tudo o que a janela precisa em um arquivo só: o tamanho da ficha, a ficha, o som e as imagens. */
export function empacotar(cena: Omit<Cena, 'som' | 'fundos'>, pcm: Int16Array, fundos: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const som = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), ficha = new TextEncoder().encode(JSON.stringify({ ...cena, som: som.length, fundos: fundos.map((f) => f.length) } satisfies Cena));
  const r = new Uint8Array(4 + ficha.length + som.length + fundos.reduce((n, f) => n + f.length, 0));
  new DataView(r.buffer).setUint32(0, ficha.length, true);
  let onde = 4;
  for (const x of [ficha, som, ...fundos]) { r.set(x, onde); onde += x.length; }
  return r;
}
export function desempacotar(b: Uint8Array): { cena: Cena; pcm: Int16Array; fundos: Uint8Array[] } | null {
  if (b.length < 4) return null;
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true);
  if (4 + n > b.length) return null;
  const cena = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))) as Cena;
  let onde = 4 + n;
  const pegar = (quantos: number): Uint8Array => b.slice(onde, onde += quantos);
  const som = pegar(cena.som), fundos = cena.fundos.map(pegar);
  return onde === b.length ? { cena, pcm: new Int16Array(som.buffer, 0, som.length >> 1), fundos } : null;
}

/** Os pontos por segundo que dá para gastar sem passar do tamanho que cabe. */
export const taxaDoVideo = (dura: number): number => Math.round(Math.min(7_000_000, ((MAX_FILME_BYTES * 0.8) / Math.max(1, dura)) * 8));

/** "em pé", "vertical", "para o Shorts". */
export function formaDita(n: string): Forma | null {
  return /\b(?:em pe|vertical|shorts?|reels?|tik ?tok|stor(?:y|ies)|celular)\b/.test(n) ? 'em_pe' : /\b(?:deitad[oa]|horizontal|youtube)\b/.test(n) ? 'deitada' : /\b(?:quadrad[oa]|feed)\b/.test(n) ? 'quadrada' : null;
}
/** Os nomes das imagens de fundo, na ordem. Um nome pode ter vírgula. */
export const separarFundos = (dito: string): string[] => dito.split(/\s*[;\n]\s*|(?<=\.(?:png|jpe?g|webp|gif|bmp|avif))"?\s*(?:,|\be\b)\s*/i).map((x) => x.trim()).filter(Boolean);
