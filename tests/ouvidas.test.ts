import { describe, expect, it } from 'vitest';
import { palavrasDe } from '../nucleo/filmagem';
import { legendaDa, type Pronto } from '../nucleo/narracao';
import { horasDasPalavras, palavrasOuvidas, semOutroAlfabeto, soltarMoeda, type Ouvida } from '../nucleo/ouvidas';
import { ouvirPalavras } from '../servidor/voz/palavras';
import type { Transcricao } from '../servidor/voz/motor';

const TAXA = 16_000;
/** Medido com uma voz de verdade: o volume a cada 0,01 s, de 0 a z, e a hora que a escuta deu para cada palavra. O número entre chaves repete a letra. */
const FALAS = [
  { texto: 'Oi, Beto! Você já testou o Menoli no seu computador?', forca: '114movruqspstqtuusu{5}rpswzvqmmmnlhiggghijkkkjihhgtvtvssrssstsuuvxqqg8665532211289brwutssqmljhec9643221126796bgikmqtutsqldbc{6}apsuvtqssniiggjuwtoqrpne76665569iyxvttuqebdeedcb943224awwtprqrqrtvsogglortsuutsstttsmmnnmlopruvutuwvtttnmokhjjqppmljmlmllnnnpldcddeeedb8uyvuvrog97545ibnwrrmjlljif9456fqrgc653229qtsrsqmjfhijjjkovttssstttsuuttungdeb7543220{11}', horas: [0.03, 0.48, 1.08, 1.36, 1.52, 1.84, 2, 2.64, 2.72, 2.88] },
  { texto: 'Ana, olha isso. É sério, olha de perto.', forca: '113okmrprsrssvxvutroljiihcfcabaa9976554332221{8}0{17}19usvuuvsstvuytutssrruvtttuuusqqqrssrqrqmkkgf{5}efeeeeddcca986544434431{8}0{32}11frsttsrqonjikkmmllmllkiblvyzywv{7}xyzmnpuvxwwzvusssqomlidca5332221{12}00011113stwvwwwyyyxxwxvuutssvyxwrkgfdbjida8653222egturqnomjhiiffdca99633322268776665654333210{25}', horas: [0.03, 0.7, 1.2, 1.82, 2, 2.7, 2.96, 3.12] },
];
const abrir = (s: string): number[] => Array.from(s.replace(/(.)\{(\d+)\}/g, (_, c: string, n: string) => c.repeat(Number(n))), (c) => (parseInt(c, 36) / 35) ** 2);
function gravada(texto: string, forca: string): Pronto {
  const f = abrir(forca), pcm = new Int16Array(f.length * TAXA / 100);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(20_000 * f[Math.floor(i / (TAXA / 100))]! * Math.SQRT2 * Math.sin((i * 2 * Math.PI * 200) / TAXA));
  return { taxa: TAXA, pcm, tempos: [{ de: 0, ate: f.length / 100 - 0.25, quem: 0, texto, trecho: 0 }] };
}

it('um ruído que saiu em outro alfabeto some, e um vídeo em russo fica inteiro', () => {
  const diz = (t: string) => t.split(' ').map((p, i): Ouvida => [p, i, i + 1]);
  expect(semOutroAlfabeto(diz('a gente fecha o orçamento na sexta Ой, e manda para o cliente ver')).map(([p]) => p).join(' ')).toBe('a gente fecha o orçamento na sexta e manda para o cliente ver');
  expect(semOutroAlfabeto(diz('Привет это мой channel'))).toHaveLength(4);
});

describe('o que a escuta ouviu', () => {
  it('solta a moeda da palavra de antes, e deixa R$ e US$ como estão', () => {
    expect(soltarMoeda('The room costs$90 per night.')).toBe('The room costs $90 per night.');
    for (const t of ['Custa R$90.', 'São US$ 90.', 'O preço em $ sobe', 'vale€']) expect(soltarMoeda(t)).toBe(t);
  });
  it('junta os pedaços em palavras, com a pontuação na de antes', () => {
    expect(palavrasOuvidas({ tokens: [' O', 'i', ',', ' B', 'eto', '!', ' ', 'Tudo'], timestamps: [0, 0.08, 0.24, 0.48, 0.64, 0.9, 1.1, 1.2], durations: [0.08, 0.08, 0.08, 0.16, 0.16, 0.08, 0.08, 0.3] }, 10))
      .toEqual([['Oi,', 10, 10.16], ['Beto!', 10.48, 10.8], ['Tudo', 11.2, 11.5]].map(([t, a, b]) => [t, expect.closeTo(a as number, 5), expect.closeTo(b as number, 5)]));
  });
  it('sem a hora, ou com uma lista torta, não inventa', () => {
    for (const r of [{}, { tokens: ['a'], timestamps: [] }, { tokens: ['a'], timestamps: ['x'] }, { tokens: 'a', timestamps: 'b' }]) expect(palavrasOuvidas(r)).toEqual([]);
  });
});

describe('casar o que foi escrito com o que foi ouvido', () => {
  const ouvida = (t: string, passo = 0.5): Ouvida[] => t.split(' ').map((x, i) => [x, i * passo, i * passo + 0.3]);
  it('um nome entendido errado continua na hora certa', () => {
    expect(horasDasPalavras(['Você', 'testou', 'o', 'Menoli', 'hoje?'], ouvida('você testou o menole hoje'))).toEqual([0, 0.5, 1, 1.5, 2]);
  });
  it('o preço e o nome de site casam com eles falados, e o número casa em algarismo ou por extenso', () => {
    expect(horasDasPalavras(['Custa', 'R$ 5,00', 'agora'], ouvida('custa cinco reais agora'))).toEqual([0, 0.5, 1.5]);
    expect(horasDasPalavras(['Tenho', '12', 'gatos.'], ouvida('tenho doze gatos'))).toEqual([0, 0.5, 1]);
    expect(horasDasPalavras(['Tenho', '12', 'gatos.'], ouvida('tenho 12 gatos'))).toEqual([0, 0.5, 1]);
  });
  it('palavra que ela pulou fica sem hora, e as outras não saem do lugar', () => {
    expect(horasDasPalavras(['O', 'vento', 'levou', 'a', 'pipa.'], ouvida('o levou a pipa'))).toEqual([0, null, 0.5, 1, 1.5]);
  });
  it('outra coisa, nada ou texto demais não casa', () => {
    expect(horasDasPalavras(['banana', 'frita'], ouvida('xxxx kkkk')).every((x) => x === null)).toBe(true);
    expect(horasDasPalavras(['oi'], [])).toEqual([null]);
    expect(horasDasPalavras(Array<string>(900).fill('palavra'), ouvida('palavra'))).toHaveLength(900);
  });
});

describe('a palavra acende quando é dita', () => {
  it.each(FALAS)('$texto', ({ texto, forca, horas }) => {
    const p = gravada(texto, forca), textos = texto.split(' '), ouvidas = textos.map((t, i): Ouvida => [t, horas[i]!, horas[i]! + 0.2]), sai = palavrasDe(p, ouvidas);
    sai.forEach((w, i) => expect(Math.abs(w.de - horas[i]!), `${w.texto} em ${w.de.toFixed(2)}, dita em ${horas[i]}`).toBeLessThan(0.1));
    sai.forEach((w, i) => { expect(w.ate).toBeGreaterThanOrEqual(w.de); expect(w.ate).toBeLessThanOrEqual(sai[i + 1]?.de ?? 99); });
  });
  it('a hora que cai no silêncio espera a voz voltar', () => {
    const { texto, forca, horas } = FALAS[1]!, cedo = texto.split(' ').map((t, i): Ouvida => [t, horas[i]! - (i === 3 ? 0.16 : 0), horas[i]! + 0.2]);
    expect(palavrasDe(gravada(texto, forca), cedo)[3]!.de).toBeGreaterThan(1.78);
  });
  it('entendendo quase nada, vale a conta pelo som', () => {
    const { texto, forca } = FALAS[0]!, p = gravada(texto, forca);
    expect(palavrasDe(p, [['computador', 0.1, 0.5], ['zebra', 0.6, 1]])).toEqual(palavrasDe(p));
  });
  it('a legenda troca na hora da palavra', () => {
    const texto = 'Era uma vez um menino que morava perto do rio e gostava de pipa. Um dia o vento levou a pipa dele para muito longe dali.', n = texto.split(' ').length, pcm = new Int16Array(TAXA * 20).fill(9000);
    const p: Pronto = { taxa: TAXA, pcm, tempos: [{ de: 0, ate: 20, quem: 0, texto, trecho: 0 }] }, palavras = Array.from({ length: n }, (_, i) => ({ de: i < 13 ? i * 0.3 : 8 + i * 0.3, ate: (i < 13 ? i * 0.3 : 8 + i * 0.3) + 0.3 }));
    expect(legendaDa(p, palavras)).toMatch(/2\n00:00:12,200 --> [\s\S]*Um dia/);
    expect(legendaDa(p, palavras.slice(1))).toBe(legendaDa(p));
  });
});

describe('ouvir a narração', () => {
  const falsa = (ouvir: Transcricao['ouvir']): { t: Transcricao; fechou: () => number } => { let n = 0; return { t: { ouvir, fechar: () => { n++; } }, fechou: () => n }; };
  it('manda em pedaços, avisa o último e fecha', async () => {
    const vistos: Array<[number, boolean]> = [], { t, fechou } = falsa(async (pcm, fim) => { vistos.push([pcm.byteLength / 2, fim]); return [{ de: 0, texto: 'oi', palavras: [['oi', vistos.length, vistos.length + 1]] }, { de: 1, texto: 'sem hora' }]; }), andou: number[] = [];
    expect(await ouvirPalavras({ taxa: 24_000, pcm: new Int16Array(24_000 * 50) }, () => t, new AbortController().signal, (x) => andou.push(x))).toEqual([['oi', 1, 2], ['oi', 2, 3], ['oi', 3, 4]]);
    expect(vistos.map(([n, fim]) => [Math.round(n / TAXA), fim])).toEqual([[20, false], [20, false], [10, true]]);
    expect(andou.at(-1)).toBe(1);
    expect(fechou()).toBeGreaterThan(0);
  });
  it('parar no meio solta na hora', async () => {
    const c = new AbortController();
    let soltar: (e: Error) => void = () => undefined;
    const t: Transcricao = { ouvir: () => new Promise((_, falha) => { soltar = falha; }), fechar: () => soltar(new Error('fechou')) };
    const r = ouvirPalavras({ taxa: TAXA, pcm: new Int16Array(TAXA) }, () => t, c.signal);
    c.abort();
    await expect(r).rejects.toThrow('fechou');
  });
});
