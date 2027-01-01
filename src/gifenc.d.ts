declare module 'gifenc' {
  export type Paleta = number[][];
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, cores: number, o?: { format?: 'rgb565' | 'rgb444' | 'rgba4444' }): Paleta;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, paleta: Paleta, formato?: 'rgb565' | 'rgb444' | 'rgba4444'): Uint8Array;
  export function GIFEncoder(o?: { auto?: boolean; initialCapacity?: number }): { writeFrame(indices: Uint8Array, largura: number, altura: number, o?: { palette?: Paleta; transparent?: boolean; transparentIndex?: number; delay?: number; repeat?: number; dispose?: number }): void; finish(): void; bytesView(): Uint8Array<ArrayBuffer> };
}
