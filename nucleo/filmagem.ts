import type { Forma } from './atelieBase';
import type { Pronto } from './narracao';
import { horasDasPalavras, type Ouvida } from './ouvidas';
import { comoSeFala } from './porExtenso';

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
/** O que a janela precisa saber para desenhar. O som e as imagens vêm depois, no mesmo pacote. */
export interface Cena { forma: Forma; taxa: number; dura: number; pessoas: string[]; blocos: Bloco[]; /** Quando cada imagem entra. */ trocas: number[] }

const PASSO_S = 0.02;
/** Silêncio menor do que isto é só uma consoante. */
const PAUSA_S = 0.16;
const PARA = /[.,;:!?…)\]"'”’–—-]$/;

/**
 * Casa as pausas que se ouvem com os lugares do texto onde alguém pararia. `pausas`: quantos passos com som vieram antes de cada uma, e quanto ela dura.
 * `fins`: a fração do peso até o fim de cada palavra, menos a última. Devolve os pares [palavra, pausa], em ordem. Uma pausa sem lugar bom fica de fora.
 */
function casarPausas(pausas: ReadonlyArray<{ em: number; dura: number }>, fins: readonly number[], para: readonly boolean[], passos: number): Array<[number, number]> {
  interface No { custo: number; de: No | null; palavra: number; pausa: number }
  const pular = [0];
  for (const p of pausas) pular.push(pular.at(-1)! + 0.25 + 2 * Math.min(1, p.dura));
  // O erro é medido pedaço por pedaço: o quanto o som entre duas pausas foge do que as palavras entre elas costumam levar.
  const erro = (f0: number, e0: number, f1: number, e1: number): number => Math.abs((f1 - f0) * passos - (e1 - e0)) * PASSO_S;
  const comeco: No = { custo: 0, de: null, palavra: -1, pausa: -1 }, nos: No[] = [comeco];
  const liga = (n: No, f: number, e: number, pausa: number): number => n.custo + pular[pausa]! - pular[n.pausa + 1]! + erro(n.palavra < 0 ? 0 : fins[n.palavra]!, n.pausa < 0 ? 0 : pausas[n.pausa]!.em, f, e);
  const melhor = (ate: readonly No[], f: number, e: number, pausa: number, palavra: number): No => { let m = comeco, c = Infinity; for (const n of ate) if (n === comeco || (n.pausa < pausa && n.palavra < palavra)) { const x = liga(n, f, e, pausa); if (x < c) { c = x; m = n; } } return { custo: c, de: m, palavra, pausa }; };
  for (const [g, p] of pausas.entries()) {
    const daqui: No[] = [];
    for (const [i, f] of fins.entries()) { if (Math.abs(f * passos - p.em) * PASSO_S > 3) continue; const n = melhor(nos, f, p.em, g, i); n.custo += para[i] ? 0 : 0.4 + 1.2 * Math.min(1, p.dura); daqui.push(n); }
    nos.push(...daqui);
  }
  const pares: Array<[number, number]> = [];
  for (let n: No | null = melhor(nos, 1, passos, pausas.length, fins.length).de; n && n !== comeco; n = n.de) pares.unshift([n.palavra, n.pausa]);
  return pares;
}

/** Perto de uma pausa de verdade, e não de uma palavra dita baixinho. */
const MUDO = 0.015, MUDO_S = 0.08;
/**
 * As palavras que a escuta reconheceu: qual é, em que passo começa e quantos passos com som vieram antes. Ela conta de 0,08 em 0,08 s e, depois de uma
 * pausa, às vezes diz uma hora ainda no silêncio: ali a palavra começa quando o som volta. Nulo: ela entendeu pouco, e a conta pelas pausas é mais segura.
 */
function presosNaEscuta(textos: readonly string[], ouvidas: readonly Ouvida[], forca: readonly number[], pico: number, cheios: readonly number[], emPassos: (s: number) => number): Array<{ i: number; em: number; k: number }> | null {
  if (!ouvidas.length) return null;
  const horas = horasDasPalavras(textos, ouvidas), mudos: Array<[number, number]> = [];
  if (horas.filter((h) => h !== null).length < textos.length * 0.4) return null;
  for (let i = 0; i < forca.length; i++) if (forca[i]! <= pico * MUDO) { const de = i; while (i < forca.length && forca[i]! <= pico * MUDO) i++; if (i - de >= MUDO_S / PASSO_S) mudos.push([de, i]); }
  const presos: Array<{ i: number; em: number; k: number }> = [];
  let antes = { em: 0, k: 0 };
  for (const [i, h] of horas.entries()) {
    if (h === null) continue;
    const onde = Math.max(0, emPassos(h)), mudo = mudos.find(([de, ate]) => onde >= de - 0.04 / PASSO_S && onde <= ate + 0.12 / PASSO_S), em = mudo?.[1] ?? onde;
    let k = cheios.findIndex((c) => c >= em - 0.5);
    if (k < 0) k = cheios.length;
    if (i ? em > antes.em && k >= antes.k && k < cheios.length : em < forca.length) { antes = { em, k }; presos.push({ i, ...antes }); }
  }
  return presos;
}

/**
 * Quando cada palavra é dita. As vozes só dizem quando o trecho começa e acaba, então o tempo é dividido pelo tamanho de cada palavra como ela é falada,
 * contando só os pedaços em que há som. As pausas que se ouvem são presas à pontuação: a palavra depois do ponto só acende quando a voz volta.
 * `ouvidas`: o que a escuta ouviu na narração pronta. Com ela, cada palavra reconhecida fica presa na hora certa, e a conta só preenche o resto.
 */
export function palavrasDe(p: Pronto, ouvidas: readonly Ouvida[] = []): Palavra[] {
  const passo = Math.max(1, Math.round(p.taxa * PASSO_S));
  return p.tempos.flatMap((t) => {
    const textos = t.texto.split(/\s+/).filter(Boolean), pesos = textos.map((x) => comoSeFala(x).replace(/[^\p{L}\p{N}]/gu, '').length + 1.5), total = pesos.reduce((n, x) => n + x, 0);
    const de = Math.round(t.de * p.taxa), ate = Math.round(t.ate * p.taxa), cheios: number[] = [];
    let pico = 0;
    const forca: number[] = [];
    for (let i = de; i < ate; i += passo) { let s = 0; const fim = Math.min(ate, i + passo); for (let j = i; j < fim; j++) s += Math.abs(p.pcm[j]!); forca.push(s / (fim - i)); pico = Math.max(pico, forca.at(-1)!); }
    forca.forEach((f, i) => { if (f > pico * 0.06) cheios.push(i); });
    if (!cheios.length || !total) return [];
    /** A fração do que foi dito vira segundos. */
    const quando = (x: number, comeco: boolean): number => { const i = x * cheios.length, k = Math.min(cheios.length - 1, comeco ? Math.floor(i) : Math.max(0, Math.ceil(i) - 1)); return Math.min(t.ate, t.de + (cheios[k]! + (comeco ? 0 : 1)) * (passo / p.taxa)); };
    const pausas = cheios.flatMap((c, k) => { const dura = k ? (c - cheios[k - 1]! - 1) * PASSO_S : 0; return dura >= PAUSA_S ? [{ em: k, dura }] : []; });
    let soma = 0;
    const fins = pesos.map((x) => (soma += x) / total), n = cheios.length;
    const daEscuta = presosNaEscuta(textos, ouvidas.filter(([, a]) => a >= t.de - 0.15 && a < t.ate + 0.05), forca, pico, cheios, (s) => (s - t.de) * (p.taxa / passo));
    const presos = [[0, 0], ...(daEscuta?.flatMap(({ i, k }) => (i && k ? [[fins[i - 1]!, k / n]] : [])) ?? casarPausas(pausas, fins.slice(0, -1), textos.map((x) => PARA.test(x)), n).map(([i, g]) => [fins[i]!, pausas[g]!.em / n])), [1, 1]] as Array<[number, number]>;
    /** A fração do texto vira a fração do som, sem passar por cima de uma pausa presa. */
    const noSom = (f: number): number => { const i = Math.max(1, presos.findIndex(([x]) => x >= f)), [f0, s0] = presos[i - 1]!, [f1, s1] = presos[i]!; return f1 > f0 ? s0 + ((f - f0) / (f1 - f0)) * (s1 - s0) : s1; };
    const comecos = textos.map((_, i) => quando(noSom(i ? fins[i - 1]! : 0) + 1e-9, true));
    for (const { i, em } of daEscuta ?? []) comecos[i] = Math.min(t.ate, t.de + em * (passo / p.taxa));
    for (let i = comecos.length - 2; i >= 0; i--) comecos[i] = Math.min(comecos[i]!, comecos[i + 1]!);
    return textos.map((texto, i) => ({ de: comecos[i]!, ate: Math.max(comecos[i]!, Math.min(quando(noSom(fins[i]!) - 1e-9, false), comecos[i + 1] ?? t.ate)), quem: t.quem, texto }));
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
  blocos.forEach((x, i) => { const proximo = blocos[i + 1]?.de ?? dura; x.ate = proximo - x.ate < 1.2 ? proximo : x.ate + 0.35; });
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

/** Tudo o que a janela precisa em um arquivo só: o tamanho da ficha, a ficha e as partes, uma atrás da outra. */
export function emPacote(ficha: object, partes: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const escrita = new TextEncoder().encode(JSON.stringify({ ...ficha, partes: partes.map((p) => p.length) }));
  const r = new Uint8Array(4 + escrita.length + partes.reduce((n, p) => n + p.length, 0));
  new DataView(r.buffer).setUint32(0, escrita.length, true);
  let onde = 4;
  for (const x of [escrita, ...partes]) { r.set(x, onde); onde += x.length; }
  return r;
}
/** Nulo quando não chegou inteiro. */
export function doPacote<T>(b: Uint8Array): { ficha: T; partes: Uint8Array[] } | null {
  if (b.length < 4) return null;
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true);
  if (4 + n > b.length) return null;
  const { partes: tamanhos, ...ficha } = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))) as { partes: number[] };
  let onde = 4 + n;
  const partes = tamanhos.map((quantos) => b.slice(onde, onde += quantos));
  return onde === b.length ? { ficha: ficha as T, partes } : null;
}
export const empacotar = (cena: Cena, pcm: Int16Array, fundos: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => emPacote(cena, [new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), ...fundos]);
export function desempacotar(b: Uint8Array): { cena: Cena; pcm: Int16Array; fundos: Uint8Array[] } | null {
  const r = doPacote<Cena>(b), [som, ...fundos] = r?.partes ?? [];
  return r && som ? { cena: r.ficha, pcm: new Int16Array(som.buffer, 0, som.length >> 1), fundos } : null;
}

/** Os pontos por segundo que dá para gastar sem passar do tamanho que cabe. */
export const taxaDoVideo = (dura: number): number => Math.round(Math.min(7_000_000, ((MAX_FILME_BYTES * 0.8) / Math.max(1, dura)) * 8));

/** "em pé", "vertical", "para o Shorts". */
export function formaDita(n: string): Forma | null {
  return /\b(?:em pe|vertical|shorts?|reels?|tik ?tok|stor(?:y|ies)|celular)\b/.test(n) ? 'em_pe' : /\b(?:deitad[oa]|horizontal|youtube)\b/.test(n) ? 'deitada' : /\b(?:quadrad[oa]|feed)\b/.test(n) ? 'quadrada' : null;
}
/** Os nomes das imagens de fundo, na ordem. Um nome pode ter vírgula. */
export const separarFundos = (dito: string): string[] => dito.split(/\s*[;\n]\s*|(?<=\.(?:png|jpe?g|webp|gif|bmp|avif))"?\s*(?:,|\be\b)\s*/i).map((x) => x.trim()).filter(Boolean);
