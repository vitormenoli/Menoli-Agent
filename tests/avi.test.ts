import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { lerAvi } from '../nucleo/avi';

/** Gravado pelo programa do Estúdio: 9 quadros de 64 por 32, 8 por segundo, com som de um canal. */
const REAL = new Uint8Array(gunzipSync(readFileSync(join(import.meta.dirname, 'motorFalso.avi.gz'))));

describe('o vídeo cru do Estúdio', () => {
  it('lê os quadros e o som de um arquivo de verdade', () => {
    const a = lerAvi(REAL)!;
    expect([a.largura, a.altura, a.fps, a.quadros.length]).toEqual([64, 32, 8, 9]);
    for (const q of a.quadros) expect([q[0], q[1], q.at(-2), q.at(-1)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(a.som).toMatchObject({ canais: 1, taxa: 8000 });
    expect(a.som!.pcm.length).toBe(9000);
    expect(Math.max(...a.som!.pcm)).toBeGreaterThan(7000);
  });
  it('lê também quando ele é um pedaço de outro, como o Node entrega', () => { const maior = new Uint8Array(REAL.length + 3); maior.set(REAL, 3); expect(lerAvi(maior.subarray(3))?.som?.pcm.length).toBe(9000); });
  it('cortado, vazio ou de outro tipo não vira vídeo, e nunca derruba', () => {
    for (const n of [0, 5, 12, 300, 2000, REAL.length - 2000]) expect(lerAvi(REAL.subarray(0, n)), String(n)).toBeNull();
    expect(lerAvi(new TextEncoder().encode('RIFF0000WEBPVP8 '))).toBeNull();
    for (let i = 0; i < 400; i++) { const torto = REAL.slice(); torto[(i * 7919) % 900] = (i * 31) % 256; expect(() => lerAvi(torto)).not.toThrow(); }
  });
});
