import { reamostrar } from '../../nucleo/filmagem';
import type { Ouvida } from '../../nucleo/ouvidas';
import type { Transcricao } from './motor';

const TAXA = 16_000, PEDACO = TAXA * 20;

/** Ouve um áudio inteiro com a escuta deste PC, só para saber a hora de cada palavra. Nada é guardado nem sai daqui. */
export async function ouvirPalavras(som: { taxa: number; pcm: Int16Array }, transcrever: () => Transcricao, sinal: AbortSignal, andou?: (feito: number) => void): Promise<Ouvida[]> {
  const pcm = reamostrar(som.pcm, som.taxa, TAXA), escuta = transcrever(), sai: Ouvida[] = [];
  // Fechar no meio acorda quem espera: parar não pode ficar preso em um pedaço longo.
  const parar = (): void => escuta.fechar();
  sinal.addEventListener('abort', parar, { once: true });
  try {
    for (let i = 0; i < pcm.length && !sinal.aborted; i += PEDACO) {
      for (const f of await escuta.ouvir(pcm.slice(i, i + PEDACO).buffer, i + PEDACO >= pcm.length)) sai.push(...(f.palavras ?? []));
      andou?.(Math.min(1, (i + PEDACO) / pcm.length));
    }
    return sai;
  } finally { sinal.removeEventListener('abort', parar); escuta.fechar(); }
}
