import { describe, expect, it, vi } from 'vitest';
import { duraUns, escreverCenas, lerCenas, partesDe, partir, pedeCenas, quantasCenas, trocasDosCortes } from '../nucleo/cenas';
import { interpretarNarracao, lerRoteiro, montar, type Trecho } from '../nucleo/narracao';
import type { Provedor } from '../nucleo/provedores/tipos';

const t = (...x: Array<[number, number]>): Trecho[] => x.map(([letras, espera]) => ({ quem: 0, texto: 'a'.repeat(letras), espera }));
const ia = (texto: string) => { const passo = vi.fn(async (_p: Parameters<Provedor['passo']>[0]) => ({ texto, chamadas: [] })); return { passo, p: { passo } as unknown as Provedor }; };

describe('dividir a história', () => {
  it('um parágrafo para cada imagem, mesmo que um seja bem maior', () => {
    const x = t([30, 0], [200, 520], [200, 220], [200, 220], [30, 520]);
    expect(partir(x, 3)).toEqual([0, 1, 4]);
  });
  it('fora isso, partes parecidas, que começam no fim de uma frase', () => {
    expect(partir(t([100, 0], [100, 220], [100, 220], [100, 220]), 2)).toEqual([0, 2]);
    // O corte bom está um trecho depois do meio, porque no meio a frase continua.
    expect(partir(t([100, 0], [100, 220], [90, 60], [100, 220], [100, 220]), 2)[1]).not.toBe(2);
  });
  it('nunca pede mais imagens do que frases, nem quebra sem nada', () => {
    expect(partir(t([10, 0], [10, 220]), 9)).toEqual([0, 1]);
    expect([partir([], 3), partir(t([10, 0]), 0)]).toEqual([[], []]);
    expect(quantasCenas(t([20, 0]))).toBe(1);
  });
  it('um texto de dez minutos divide rápido, na ordem e sem repetir', () => {
    const x = t(...Array.from({ length: 300 }, (_, i): [number, number] => [20 + ((i * 37) % 60), i ? (i % 7 ? 220 : 520) : 0]));
    const comeco = Date.now(), c = partir(x, 12);
    expect(Date.now() - comeco).toBeLessThan(1500);
    expect([c.length, c[0], new Set(c).size, [...c].sort((a, b) => a - b)]).toEqual([12, 0, 12, c]);
  });
  it('a quantidade vem do tamanho, até 8; pedindo, até 12', () => {
    const minuto = t(...Array.from({ length: 15 }, (_, i): [number, number] => [60, i ? 220 : 0]));
    expect(duraUns(minuto)).toBe(60);
    expect([quantasCenas(minuto), quantasCenas([...minuto, ...minuto, ...minuto]), quantasCenas(minuto, 3), quantasCenas(minuto, 40)]).toEqual([7, 8, 3, 12]);
  });
  it('cada parte leva o texto dela, e a imagem entra um instante antes da fala', () => {
    const { trechos } = lerRoteiro('Era uma vez um menino.\n\nEle achou uma pipa.\n\nE voou.'), cortes = partir(trechos, 3);
    expect(partesDe(trechos, cortes)).toEqual(['Era uma vez um menino.', 'Ele achou uma pipa.', 'E voou.']);
    const som = new Int16Array(24_000).fill(5000), p = montar(trechos.map((x, i) => ({ ...x, taxa: 24_000, pcm: i === 1 ? new Int16Array(0) : som })));
    const [a, b, c] = trocasDosCortes(cortes, p);
    // A do meio saiu muda: a imagem dela entra junto com a próxima fala, e não quebra a conta.
    expect(a).toBe(0);
    expect(b).toBeCloseTo(p.tempos[1]!.de - 0.15, 5);
    expect(c).toBe(b);
  });
});

describe('o que aparece em cada cena', () => {
  it('lê o estilo e as linhas, com a bagunça que a IA faz', () => {
    const r = lerCenas('<think>1. nada</think>\n**STYLE:** 3D animated film, warm light.\n\n1. A boy with a red cap flies a kite.\n**Scene 2:** The boy with a red cap looks up\n3) Night over the hill.', 4);
    expect(r).toEqual(['A boy with a red cap flies a kite. 3D animated film, warm light. No text.', 'The boy with a red cap looks up. 3D animated film, warm light. No text.', 'Night over the hill. 3D animated film, warm light. No text.', '']);
  });
  it('manda as partes numeradas com o estilo pedido, e a que ela pular vai como está escrita', async () => {
    const x = ia('STYLE: watercolor\n1. A cat on a roof');
    const r = await escreverCenas(x.p, ['Um gato no telhado.', 'Ele dorme.'], { forma: 'em_pe', estilo: 'aquarela, gato laranja' }, new AbortController().signal);
    expect(r).toEqual(['A cat on a roof. watercolor. No text.', 'aquarela, gato laranja. Ele dorme.']);
    const p = x.passo.mock.calls[0]![0];
    expect(p.mensagens).toEqual([{ papel: 'usuario', texto: '1. Um gato no telhado.\n\n2. Ele dorme.' }]);
    expect(p.sistema).toContain('A pessoa pediu assim: aquarela, gato laranja');
    expect(p.sistema).toContain('2 partes');
  });
  it('sem nenhuma cena, é erro', async () => {
    await expect(escreverCenas(ia('Não posso ajudar.').p, ['a'], { forma: 'em_pe', estilo: '' }, new AbortController().signal)).rejects.toThrow();
  });
});

describe('pedir cenas novas', () => {
  it('no lugar dos nomes das imagens', () => {
    expect(['criar', 'Criar 6', 'cria as imagens', 'desenhar 4 cenas', 'imagens novas', '5 imagens novas', 'criar uma'].map(pedeCenas)).toEqual([{}, { quantas: 6 }, {}, { quantas: 4 }, {}, { quantas: 5 }, {}]);
    expect(['', 'praia.png', 'últimas 4', 'criar.png', 'cria da praia.jpg', 'colada 1'].map(pedeCenas)).toEqual([null, null, null, null, null, null]);
  });
  it('pela frase, sem passar pela IA', () => {
    const args = (f: string) => interpretarNarracao(f)?.args;
    expect(args('narra o conto.txt em vídeo em pé com imagens novas')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'em_pe', fundo: 'criar' });
    expect(args('Narra o conto.txt em vídeo deitado e desenha 5 cenas')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'deitada', fundo: 'criar 5' });
    expect(args('narra o conto.txt em vídeo criando as imagens com a voz da mulher calma')).toEqual({ tipo: 'narracao', arquivo: 'conto.txt', video: 'em_pe', fundo: 'criar', vozes: 'mulher calma' });
    expect(args('narra o conto.txt com imagens novas')).toBeUndefined();
  });
});
