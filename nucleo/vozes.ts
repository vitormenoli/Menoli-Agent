/** Catálogo das vozes embutidas. As leves vêm no primeiro download; cada modelo de estúdio é um download à parte. */
export type PacoteId = 'qwen' | 'vox' | 'imita' | 'chatterbox' | 'pocket';

export interface Pacote { id: PacoteId; nome: string; dica: string; licenca: string; /** Usa a placa de vídeo. */ placa: boolean; recomendado?: boolean }
export const PACOTES: readonly Pacote[] = [
  { id: 'imita', nome: 'Qwen3-TTS', dica: 'Tem a voz masculina grave e mantém o mesmo timbre em toda frase. Começa a falar em cerca de 0,2 s.', licenca: 'Apache 2.0', placa: true, recomendado: true },
  { id: 'vox', nome: 'VoxCPM2', dica: 'Pronuncia muito bem. Começa em cerca de 0,3 s.', licenca: 'Apache 2.0', placa: true },
  { id: 'qwen', nome: 'Qwen3-TTS por descrição', dica: 'A mais rápida, cerca de 0,1 s, mas o timbre muda um pouco de uma frase para outra.', licenca: 'Apache 2.0', placa: true },
  { id: 'chatterbox', nome: 'Chatterbox', dica: 'Demora 4 a 5 s para começar a falar.', licenca: 'MIT', placa: true },
  { id: 'pocket', nome: 'Pocket TTS', dica: 'Leve e sem placa de vídeo, mas erra o nome Menoli.', licenca: 'CC BY 4.0', placa: false },
];

/** Memória da placa de vídeo que cada modelo usa, em MB. */
export const MEMORIA_MB: Readonly<Record<PacoteId, number>> = { qwen: 3200, vox: 3500, imita: 3500, chatterbox: 3500, pocket: 0 };

export interface VozEmbutida { id: number; nome: string; pacote: PacoteId | 'leve' }

export const VOZ_LEVE_PADRAO = 7;
/** Tom medido na prévia de cada voz, em Hz. Menor é mais grave. */
export const TOM: Readonly<Record<number, number>> = {
  1: 245, 2: 211, 3: 167, 4: 197, 5: 176, 6: 135, 7: 112, 8: 102, 9: 125, 10: 89, 11: 108, 12: 267, 13: 286, 14: 222, 15: 98, 16: 231, 17: 245, 18: 226, 19: 214,
  20: 119, 21: 214, 22: 240, 23: 218, 24: 273, 25: 267, 26: 96, 27: 152, 28: 176, 29: 197,
};
/** A voz leve que assume quando a placa de vídeo não dá conta: homem por homem, mulher por mulher de tom parecido. */
export function vozLeveParecida(id: number): number {
  const tom = TOM[id];
  if (!tom || tom < 170) return VOZ_LEVE_PADRAO;
  return Array.from({ length: 10 }, (_, i) => i + 1).reduce((a, b) => (Math.abs(TOM[b]! - tom) < Math.abs(TOM[a]! - tom) ? b : a));
}
/** Os nomes seguem o tom medido: homem abaixo de 160 Hz, mulher acima de 180 Hz. Dos três homens calmos, profundo é o mais grave e suave é o menos. */
const ESTUDIO: ReadonlyArray<readonly [PacoteId, string]> = [
  ['qwen', 'Homem calmo firme'], ['qwen', 'Mulher animada'], ['qwen', 'Mulher jovem'], ['qwen', 'Mulher calma'],
  ['vox', 'Homem calmo profundo'], ['vox', 'Mulher jovem'], ['vox', 'Mulher calma'], ['vox', 'Mulher animada'], ['vox', 'Robô elegante'],
  ['imita', 'Homem calmo suave'], ['imita', 'Mulher descontraída'], ['imita', 'Mulher calma'], ['imita', 'Mulher jovem'],
  ['chatterbox', 'Mulher descontraída'], ['chatterbox', 'Mulher calma'],
  ['pocket', 'Marius'], ['pocket', 'Rafael'], ['pocket', 'Vera'], ['pocket', 'Anna'],
];

export const VOZES: readonly VozEmbutida[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ id: i + 1, nome: `Voz ${i + 1}`, pacote: 'leve' as const })),
  ...ESTUDIO.map(([pacote, nome], i) => ({ id: 11 + i, nome, pacote })),
];
export const pacoteDaVoz = (id: number): PacoteId | null => {
  const p = VOZES.find((v) => v.id === id)?.pacote;
  return p && p !== 'leve' ? p : null;
};

/** O que é dito em cada áudio de referência das vozes de estúdio. */
export const TEXTO_REFERENCIA = 'Oi, eu sou o Menóli. Já abri o seu projeto e deixei o Chrome do lado. Quer que eu te lembre de gravar às três da tarde?';
