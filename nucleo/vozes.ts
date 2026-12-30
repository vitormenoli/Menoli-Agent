/** Catálogo das vozes embutidas. As leves vêm no primeiro download; as de estúdio pedem outro, bem maior. */
export interface VozEmbutida { id: number; nome: string; estudio: boolean }

export const VOZ_LEVE_PADRAO = 7;
const ESTUDIO = ['Homem jovem', 'Homem calmo', 'Homem animado', 'Mulher jovem', 'Mulher calma', 'Robô elegante'];

export const VOZES: readonly VozEmbutida[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ id: i + 1, nome: `Voz ${i + 1}`, estudio: false })),
  ...ESTUDIO.map((nome, i) => ({ id: 11 + i, nome, estudio: true })),
];
export const ehEstudio = (id: number): boolean => VOZES.some((v) => v.id === id && v.estudio);

/** O que é dito em cada áudio de referência das vozes de estúdio. */
export const TEXTO_REFERENCIA = 'Oi, eu sou o Menóli. Já abri o seu projeto e deixei o Chrome do lado. Quer que eu te lembre de gravar às três da tarde?';
