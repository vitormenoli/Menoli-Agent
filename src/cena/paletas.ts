import type { EstadoNucleo, Tema } from '../../nucleo/tipos';

export interface Paleta { base: string; brilho: string; apoio: string; fundo: string; erro: string }

export const PALETAS: Record<Tema, Paleta> = {
  verde: { base: '#77dd77', brilho: '#c6f0c6', apoio: '#3f9d5a', fundo: '#090c0a', erro: '#ff5f5f' },
  ambar: { base: '#ffb347', brilho: '#ffe3b0', apoio: '#b8651b', fundo: '#0d0a07', erro: '#ff5f5f' },
  oceano: { base: '#5fb8ff', brilho: '#cfeaff', apoio: '#2563c9', fundo: '#070a0e', erro: '#ff6b6b' },
  violeta: { base: '#b39dff', brilho: '#e6deff', apoio: '#6b46d6', fundo: '#0a090f', erro: '#ff6b7f' },
  claro: { base: '#1f8f4d', brilho: '#0d5c30', apoio: '#7ac79a', fundo: '#eef2ee', erro: '#c62f2f' },
};

/** Como o núcleo se comporta em cada estado. Tudo é interpolado, então as trocas são suaves. */
export const MODOS: Record<EstadoNucleo, { giro: number; onda: number; ritmo: number; aperto: number; brilho: number; caos: number }> = {
  dormindo: { giro: 0.06, onda: 0.07, ritmo: 0.25, aperto: 1, brilho: 0.62, caos: 0 },
  ouvindo: { giro: 0.12, onda: 0.1, ritmo: 0.6, aperto: 1.1, brilho: 0.72, caos: 0 },
  pensando: { giro: 0.85, onda: 0.16, ritmo: 1.5, aperto: 0.84, brilho: 0.78, caos: 0.25 },
  falando: { giro: 0.2, onda: 0.12, ritmo: 0.9, aperto: 1.04, brilho: 0.78, caos: 0 },
  trabalhando: { giro: 1.4, onda: 0.1, ritmo: 1.1, aperto: 0.92, brilho: 0.82, caos: 0.1 },
  erro: { giro: 0.03, onda: 0.3, ritmo: 2.4, aperto: 0.95, brilho: 0.9, caos: 0.8 },
};
