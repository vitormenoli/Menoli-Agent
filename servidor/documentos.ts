import { constants, deflateRawSync, inflateRawSync, inflateSync } from 'node:zlib';
import { fazerExcel } from '../nucleo/documentos/excel';
import { inflar, type Inflar } from '../nucleo/documentos/inflar';
import { ErroDeDocumento } from '../nucleo/documentos/erro';
import { fazerPagina } from '../nucleo/documentos/pagina';
import { fazerSlides } from '../nucleo/documentos/slides';
import { fazerWord } from '../nucleo/documentos/word';

/** O mesmo que o do núcleo, umas dez vezes mais rápido. O que passa do tamanho volta para o do núcleo, que sabe parar no meio. */
export const descomprimir: Inflar = (dados, maximo, comCabecalho = false) => {
  try {
    const opcoes = { maxOutputLength: Math.max(1, maximo), finishFlush: constants.Z_SYNC_FLUSH };
    return { dados: new Uint8Array(comCabecalho ? inflateSync(dados, opcoes) : inflateRawSync(dados, opcoes)), inteiro: true };
  } catch { return inflar(dados, maximo, comCabecalho); }
};
export const comprimir = (b: Uint8Array): Uint8Array => new Uint8Array(deflateRawSync(b));

/** Quem faz o PDF é o aplicativo, com o próprio navegador dele. Sem ele, volta nulo. */
export type Imprimir = (html: string) => Promise<Uint8Array | null>;

/** De um texto em Markdown para o arquivo pronto. */
export async function fazerDocumento(tipo: string, nome: string, texto: string, imprimir?: Imprimir): Promise<Uint8Array> {
  if (tipo === '.docx') return fazerWord(texto, nome, new Date(), comprimir);
  if (tipo === '.xlsx') return fazerExcel(texto, nome, new Date(), comprimir);
  if (tipo === '.pptx') return fazerSlides(texto, nome, new Date(), comprimir);
  if (!imprimir) throw new ErroDeDocumento('PDF eu só crio pelo aplicativo do Menoli. Aqui eu consigo fazer em Word.');
  const pdf = await imprimir(fazerPagina(texto, nome));
  if (!pdf) throw new ErroDeDocumento('Não consegui montar o PDF agora. Tente de novo, ou peça em Word.');
  return pdf;
}
