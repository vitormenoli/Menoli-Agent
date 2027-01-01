import { MAX_IMAGENS } from '../nucleo/anexos';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { PaginasVistas } from '../nucleo/mexerPdf';
import { MAX_FOLHAS } from '../nucleo/midia';
import type { MidiaDoPc } from './midia';

/** `maximo`: quantas imagens cabem. */
export type OlharPdf = (pdf: Buffer | string, de: number, quantas: number, sinal: AbortSignal, maximo?: number) => Promise<PaginasVistas>;
export const PAGINAS_POR_VEZ = MAX_FOLHAS;
/** Letra miúda de contrato ainda dá para ler, e a IA não recebe mais do que usa. */
const LADO = 1600;

/** As páginas de um PDF como elas aparecem, para a IA olhar: digitalizadas, com gráfico, com desenho. */
export const olhosDePdf = (midia: Pick<MidiaDoPc, 'paginas'>): OlharPdf => async (pdf, de, quantas, sinal, maximo = MAX_IMAGENS) => {
  const { imagens, paginas } = await midia.paginas(pdf, { de, quantas: Math.min(quantas, maximo, PAGINAS_POR_VEZ), lado: LADO }, sinal).catch((e: unknown) => {
    if (!sinal.aborted && e instanceof Error && /janela aberta/.test(e.message)) throw new ErroFerramenta('Para eu olhar as páginas de um PDF, a janela do Menoli precisa estar aberta.');
    throw e;
  });
  if (!paginas) throw new ErroFerramenta('As páginas não chegaram inteiras. Tente de novo.');
  const { total, vistas } = paginas, ate = Math.min(total, de - 1 + Math.min(quantas, maximo, PAGINAS_POR_VEZ));
  if (de <= total && !imagens.length) throw new ErroFerramenta('Não consegui desenhar essa página. Abra o PDF e mande um print dela, que eu leio.');
  return { total, imagens, vistas, cegas: Array.from({ length: Math.max(0, ate - de + 1) }, (_, i) => de + i).filter((p) => !vistas.includes(p)) };
};
