import { describe, expect, it } from 'vitest';
import { AjusteDeSom } from '../src/voz/tom';

const TAXA = 24_000;
/** Onda parecida com voz: uma nota com harmônicos. */
const onda = (hz: number, s = 1.5) => Float32Array.from({ length: TAXA * s }, (_, i) => [1, 0.5, 0.3].reduce((t, a, k) => t + 0.3 * a * Math.sin((2 * Math.PI * hz * (k + 1) * i) / TAXA), 0));
function passar(x: Float32Array, a: AjusteDeSom, pedaco: number): { y: Float32Array; espera: number } {
  const ps: number[] = []; let espera = -1;
  for (let i = 0; i < x.length; i += pedaco) { ps.push(...a.processar(x.subarray(i, i + pedaco))); if (espera < 0 && ps.length) espera = i + pedaco - ps.length; }
  ps.push(...a.terminar());
  return { y: Float32Array.from(ps), espera: espera / TAXA };
}
/** Frequência pela distância entre as subidas pelo zero de uma nota pura. */
function tom(y: Float32Array): number {
  const n = 2400; const o = TAXA / 2 | 0; let melhor = 0; let maior = -Infinity;
  for (let l = 40; l < 400; l++) { let s = 0; for (let i = 0; i < n; i++) s += y[o + i]! * y[o + i + l]!; if (s > maior * 1.02) { maior = s; melhor = l; } }
  return TAXA / melhor;
}
const salto = (y: Float32Array) => y.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - y[i - 1]!)) : 0), 0);

describe('tom e velocidade', () => {
  it.each([[-4, 110], [-2, 110], [2, 110], [4, 110], [-4, 220], [4, 220]])('%i semitons em %i Hz, com a mesma duração e sem estalo', (st, hz) => {
    const x = onda(hz);
    const { y, espera } = passar(x, new AjusteDeSom(TAXA, st), 480);
    expect(y.length).toBe(x.length);
    expect(Math.abs(12 * Math.log2(tom(y) / hz) - st)).toBeLessThan(0.4);
    expect(salto(y)).toBeLessThan(salto(x) * 1.6);
    expect(espera).toBeLessThan(0.05);
  });
  it.each([0.7, 1.4])('velocidade %f muda a duração, não o tom', (v) => {
    const x = onda(150);
    const { y } = passar(x, new AjusteDeSom(TAXA, 0, v), 480);
    expect(y.length).toBe(Math.round(x.length / v));
    expect(Math.abs(tom(y) - 150)).toBeLessThan(5);
  });
  it('o tamanho dos pedaços não muda o som', () => {
    const x = onda(130, 0.8);
    expect(passar(x, new AjusteDeSom(TAXA, 3), 7000).y).toEqual(passar(x, new AjusteDeSom(TAXA, 3), 333).y);
  });
  it('sem ajuste, devolve o mesmo som', () => { const x = onda(130, 0.1); const a = new AjusteDeSom(TAXA, 0); expect(a.processar(x)).toBe(x); expect(a.terminar()).toHaveLength(0); });
  it('frase curtíssima não some', () => expect(passar(onda(130, 0.02), new AjusteDeSom(TAXA, 2), 100).y).toHaveLength(480));
});
