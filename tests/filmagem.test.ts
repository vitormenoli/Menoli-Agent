import { describe, expect, it } from 'vitest';
import { blocosDe, desempacotar, empacotar, formaDita, fundoEm, MAX_FILME_BYTES, MAX_FILME_S, palavrasDe, reamostrar, separarFundos, TAXA_DO_FILME, taxaDoVideo, trocasDe, volumeEm, type Palavra } from '../nucleo/filmagem';
import { interpretarNarracao, type Pronto } from '../nucleo/narracao';

const TAXA = 24_000;
/** `trechos`: [de, até, texto, quem]. Há som só onde `som` diz. */
const pronto = (dura: number, trechos: Array<[number, number, string, number?]>, som: Array<[number, number]> = trechos.map(([a, b]) => [a, b])): Pronto => {
  const pcm = new Int16Array(dura * TAXA);
  for (const [a, b] of som) for (let i = Math.round(a * TAXA); i < b * TAXA; i++) pcm[i] = 6000 * Math.sin((i * 2 * Math.PI * 200) / TAXA);
  return { taxa: TAXA, pcm, tempos: trechos.map(([de, ate, texto, quem = 0], trecho) => ({ de, ate, texto, quem, trecho })) };
};
const emOrdem = (p: readonly Palavra[]): boolean => p.every((x, i) => x.ate >= x.de && (!i || x.de >= p[i - 1]!.de));
const linhas = (b: ReturnType<typeof blocosDe>): string[] => b.map((x) => x.linhas.map((l) => l.map((p) => p.texto).join(' ')).join(' / '));

describe('a hora de cada palavra', () => {
  it('divide pelo tamanho, na ordem, do começo ao fim', () => {
    const p = palavrasDe(pronto(5, [[1, 4, 'Eu adoro paralelepípedos, sim.']]));
    expect(p.map((x) => x.texto)).toEqual(['Eu', 'adoro', 'paralelepípedos,', 'sim.']);
    expect(emOrdem(p)).toBe(true);
    expect([p[0]!.de, p[3]!.ate]).toEqual([1, 4]);
    expect(p[2]!.ate - p[2]!.de).toBeGreaterThan(3 * (p[0]!.ate - p[0]!.de));
  });
  it('uma pausa no meio não é contada como fala', () => {
    const p = palavrasDe(pronto(6, [[0, 6, 'antes depois']], [[0, 1], [4, 6]]));
    // Metade do que se ouve vem depois da pausa: a segunda palavra não começa no silêncio.
    expect(p[1]!.de < 1.01 || p[1]!.de >= 3.97).toBe(true);
    expect(p[1]!.ate).toBeCloseTo(6, 1);
  });
  it.each<[string, string, Array<[number, number]>, string, number]>([
    // A primeira frase foi dita mais devagar do que a conta pelo tamanho espera: sem prender, "Ele" acendia no meio da pausa.
    ['ponto', 'Testei ontem. Ele abriu e ficou no lugar.', [[0, 1.5], [2.6, 4.4]], 'Ele', 2.6],
    ['duas pausas', 'Oi, Beto! Você já testou o programa novo?', [[0, 0.35], [0.55, 1.1], [1.7, 3.6]], 'Você', 1.7],
    ['número comprido', 'Custa R$ 1.250,00. Achei caro.', [[0, 3.4], [4, 5]], 'Achei', 4],
    ['sem pontuação na pausa', 'Ele pensou muito antes de abrir', [[0, 1.3], [2.5, 3.5]], 'antes', 2.5],
  ])('depois da pausa, a palavra só acende quando a voz volta: %s', (_, texto, som, palavra, volta) => {
    const p = palavrasDe(pronto(6, [[0, som.at(-1)![1], texto]], som)), i = p.findIndex((x) => x.texto === palavra);
    expect(p[i]!.de).toBeCloseTo(volta, 1);
    expect(p[i - 1]!.ate).toBeLessThan(volta - 0.5);
    expect(emOrdem(p)).toBe(true);
  });
  it('um silêncio dentro de uma palavra não empurra as outras, e texto grande com muitas pausas é rápido', () => {
    const p = palavrasDe(pronto(5, [[0, 4, 'extraordinariamente bonito']], [[0, 1.2], [1.38, 4]]));
    expect(p[1]!.de).toBeGreaterThan(2);
    const som = Array.from({ length: 300 }, (_, i): [number, number] => [i * 2, i * 2 + 1.7]), t0 = performance.now();
    expect(palavrasDe(pronto(600, som.map(([a]) => [a, a + 2, 'uma frase de teste, com vírgula. E outra logo depois']), som.flatMap(([a]): Array<[number, number]> => [[a, a + 0.7], [a + 0.9, a + 1.7]]))).length).toBe(3000);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('trecho mudo, vazio ou maior do que o som não quebra', () => {
    expect(palavrasDe(pronto(2, [[0, 1, 'oi']], []))).toEqual([]);
    expect(palavrasDe(pronto(2, [[0, 1, '  ']]))).toEqual([]);
    expect(emOrdem(palavrasDe(pronto(1, [[0, 9, 'um dois três']])))).toBe(true);
  });
});

describe('o que aparece de cada vez', () => {
  const de = (texto: string, forma: 'em_pe' | 'deitada' = 'em_pe') => blocosDe(palavrasDe(pronto(8, [[0, 7, texto]])), forma, 8);
  it('cabe na tela e não deixa uma palavra sozinha', () => {
    expect(linhas(de('e tem muita coisa boa para contar.'))).toEqual(['e tem muita / coisa boa', 'para contar.']);
    expect(linhas(de('Então vamos começar pelo começo:'))).toEqual(['Então vamos', 'começar pelo / começo:']);
    expect(linhas(de('Hoje a gente fala de café, e tem muita coisa boa.'))).toEqual(['Hoje a gente / fala de café,', 'e tem muita / coisa boa.']);
    expect(linhas(de('Ninguém sabia por quê, mas todas as luzes estavam apagadas.', 'deitada'))).toEqual(['Ninguém sabia por quê, / mas todas as luzes estavam apagadas.']);
    for (const b of de('Uma frase comprida de verdade, que passa por várias telas antes de acabar em algum lugar.')) for (const l of b.linhas) expect(l.map((p) => p.texto).join(' ').length).toBeLessThanOrEqual(16);
  });
  it('frase nova, outra pessoa e pausa abrem outro bloco', () => {
    expect(linhas(blocosDe(palavrasDe(pronto(9, [[0, 2, 'Oi! Tudo bem?'], [2, 3, 'Tudo', 1], [5, 6, 'e aí', 1]])), 'deitada', 9))).toEqual(['Oi!', 'Tudo bem?', 'Tudo', 'e aí']);
  });
  it('palavra maior do que a linha fica sozinha, sem travar', () => {
    expect(linhas(de('o inconstitucionalissimamente longo'))).toEqual(['o / inconstitucionalissimamente', 'longo']);
  });
  it('o texto não pisca entre uma frase e outra, e some na pausa grande', () => {
    const b = blocosDe(palavrasDe(pronto(9, [[0, 1, 'Um.'], [1.3, 2, 'Dois.'], [5, 6, 'Três.']])), 'em_pe', 9);
    expect(b[0]!.ate).toBeCloseTo(b[1]!.de, 5);
    expect(b[1]!.ate).toBeCloseTo(2.35, 1);
  });
  it('um texto grande é rápido', () => {
    const frase = 'uma palavra depois da outra sem parar de falar nunca ', t0 = performance.now(), b = blocosDe(Array.from({ length: 9000 }, (_, i) => ({ de: i / 15, ate: (i + 1) / 15, quem: 0, texto: frase.split(' ')[i % 10]! })), 'em_pe', 600);
    expect(b.length).toBeGreaterThan(1000);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('as imagens de fundo', () => {
  it('trocam no começo de uma fala, por igual', () => {
    const b = blocosDe(palavrasDe(pronto(12, [[0, 3, 'Um.'], [3.4, 6.2, 'Dois.'], [6.4, 11.5, 'Três.']])), 'em_pe', 12);
    const t = trocasDe(b, 2, 12);
    expect([t[0], t[1]!.toFixed(1)]).toEqual([0, '6.4']);
    // Sem nenhuma fala por perto, troca na hora certa assim mesmo.
    expect(trocasDe([], 3, 12)).toEqual([0, 4, 8]);
    expect(trocasDe(b, 0, 12)).toEqual([]);
  });
  it('uma entra por cima da outra, e a câmera nunca mostra a borda', () => {
    const trocas = [0, 4, 8];
    expect(fundoEm(2, trocas, 12)).toMatchObject([{ qual: 0, forca: 1 }]);
    const meio = fundoEm(4.2, trocas, 12);
    expect(meio.map((x) => x.qual)).toEqual([0, 1]);
    expect(meio[1]!.forca).toBeCloseTo(0.2 / 0.45, 5);
    expect(fundoEm(11.9, trocas, 12)[0]!.qual).toBe(2);
    for (let t = 0; t < 12; t += 0.1) for (const f of fundoEm(t, trocas, 12)) { expect(f.zoom).toBeGreaterThanOrEqual(1); expect(f.zoom).toBeLessThanOrEqual(1.1); }
    expect(fundoEm(1, [], 12)).toEqual([]);
  });
  it('separa os nomes', () => {
    expect(separarFundos('praia.png; farol.jpg\nlua.webp')).toEqual(['praia.png', 'farol.jpg', 'lua.webp']);
    expect(separarFundos('Imagem 1, a boa.png, outra.jpg e lua.webp')).toEqual(['Imagem 1, a boa.png', 'outra.jpg', 'lua.webp']);
    expect(separarFundos('colada 1; colada 2')).toEqual(['colada 1', 'colada 2']);
    expect(separarFundos(' ; ')).toEqual([]);
  });
});

describe('o som', () => {
  it('de 24 para 48 mil fica com o mesmo tom, a mesma altura e sem chiado', () => {
    const pcm = new Int16Array(TAXA).map((_, i) => 8000 * Math.sin((i * 2 * Math.PI * 440) / TAXA)), r = reamostrar(pcm, TAXA, TAXA_DO_FILME);
    expect(r).toHaveLength(TAXA_DO_FILME);
    let erro = 0;
    for (let i = 500; i < r.length - 500; i++) erro = Math.max(erro, Math.abs(r[i]! - 8000 * Math.sin((i * 2 * Math.PI * 440) / TAXA_DO_FILME)));
    expect(erro).toBeLessThan(40);
    expect(reamostrar(pcm, TAXA, TAXA)).toEqual(new Int16Array(pcm));
  });
  it('o volume vai de nada a tudo', () => {
    const p = pronto(2, [[1, 2, 'x']]).pcm;
    expect(volumeEm(p, TAXA, 0.5)).toBe(0);
    expect(volumeEm(p, TAXA, 1.5)).toBeGreaterThan(0.4);
    expect(volumeEm(p, TAXA, 99)).toBe(0);
  });
});

it('vai e volta em um arquivo só, e pedaço faltando não passa', () => {
  const pcm = Int16Array.from([1, -2, 32767]), cena = { forma: 'em_pe' as const, taxa: TAXA, dura: 1, pessoas: ['Ana', 'João'], blocos: [], trocas: [0] }, b = empacotar(cena, pcm, [Uint8Array.of(7, 8), new Uint8Array(0), Uint8Array.of(9)]), r = desempacotar(b)!;
  expect(r.cena).toMatchObject(cena);
  expect([...r.pcm]).toEqual([1, -2, 32767]);
  expect(r.fundos.map((f) => [...f])).toEqual([[7, 8], [], [9]]);
  expect(desempacotar(b.slice(0, -1))).toBeNull();
  expect(desempacotar(new Uint8Array(2))).toBeNull();
  expect((taxaDoVideo(MAX_FILME_S) / 8) * MAX_FILME_S).toBeLessThan(MAX_FILME_BYTES);
});

describe('pedir sem IA', () => {
  const args = (t: string) => interpretarNarracao(t)?.args;
  it('diz o formato e as imagens', () => {
    expect(args('narra o roteiro.txt em vídeo')).toEqual({ tipo: 'narracao', arquivo: 'roteiro.txt', video: 'em_pe' });
    expect(args('narra o Conto da Praia.docx em um vídeo deitado')).toEqual({ tipo: 'narracao', arquivo: 'Conto da Praia.docx', video: 'deitada' });
    expect(args('narra o conto.txt em vídeo para o YouTube com a voz da mulher calma')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'deitada', vozes: 'mulher calma' });
    expect(args('faz uma narração do conto.txt em vídeo quadrado com as últimas 4 imagens')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'quadrada', fundo: 'ultimas 4 imagens' });
    expect(args('narra o conto.txt em vídeo pro Shorts usando as últimas imagens de fundo com a voz 8')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'em_pe', fundo: 'ultimas imagens', vozes: 'voz 8' });
    expect(formaDita('para o tiktok')).toBe('em_pe');
    expect(formaDita('bonito')).toBeNull();
  });
  it('o que não é isso fica com a IA', () => {
    for (const t of ['transforma o slides.pdf em vídeo', 'narra o conto.txt com as últimas 4 imagens', 'narra o conto.txt em vídeo de terror com chuva', 'narra o vídeo da praia']) expect(args(t), t).toBeUndefined();
  });
});
