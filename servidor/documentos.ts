import { constants, deflateRawSync, inflateRawSync, inflateSync } from 'node:zlib';
import { fazerExcel } from '../nucleo/documentos/excel';
import { inflar, type Inflar } from '../nucleo/documentos/inflar';
import { ErroDeDocumento } from '../nucleo/documentos/erro';
import { fazerPagina } from '../nucleo/documentos/pagina';
import { fazerSlides } from '../nucleo/documentos/slides';
import { fazerWord } from '../nucleo/documentos/word';
import { partes, type Parte } from '../nucleo/marcas';
import { emMarkdown, emTextoPuro } from '../nucleo/textoDoPdf';
import type { FormatoDoTexto } from '../nucleo/mexerPdf';

const MAX_DIAGRAMAS = 30;
/** O que cabe em uma linha de código do Word, na folha A4. */
const LARGURA_EM_LETRAS = 84;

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

/** Os diagramas de um documento: desenho no PDF, e letras no Word e nos slides, que não abrem esse desenho. O que tem erro fica como texto. */
async function comDiagramas(cru: string, jeito: 'desenho' | 'letras'): Promise<{ texto: string; desenhos: Map<string, string> }> {
  let texto = cru.replace(/\r\n?/g, '\n');
  const desenhos = new Map<string, string>();
  const achados = new Map(partes(texto).flatMap((p) => (p.tipo === 'codigo' && p.diagrama ? [[p.diagrama, p.texto] as const] : [])).slice(0, MAX_DIAGRAMAS));
  if (!achados.size) return { texto, desenhos };
  const d = await import('./diagrama.js');
  for (const [diagrama, escrito] of achados) {
    try {
      if (jeito === 'desenho') desenhos.set(diagrama, (await d.desenharDiagrama(diagrama, d.NO_PAPEL)).svg);
      else { const letras = await d.diagramaEmTexto(diagrama, LARGURA_EM_LETRAS); texto = texto.replaceAll(escrito, () => letras); }
    } catch { /* fica o texto */ }
  }
  return { texto, desenhos };
}

/** O que foi lido de um PDF, sem passar por Markdown: um asterisco ou uma barra do original continuam sendo só letras. A planilha leva as tabelas. */
export function fazerDasPartes(tipo: FormatoDoTexto, nome: string, ps: Parte[]): Uint8Array {
  if (tipo === '.docx') return fazerWord(ps, nome, new Date(), comprimir);
  if (tipo === '.xlsx') return fazerExcel(ps.filter((p, i) => p.tipo === 'tabela' || (p.tipo === 'titulo' && ps[i + 1]?.tipo === 'tabela')), nome, new Date(), comprimir);
  return new TextEncoder().encode(tipo === '.md' ? emMarkdown(ps) : emTextoPuro(ps).replace(/\n/g, process.platform === 'win32' ? '\r\n' : '\n'));
}

/** De um texto em Markdown para o arquivo pronto. */
export async function fazerDocumento(tipo: string, nome: string, texto: string, imprimir?: Imprimir): Promise<Uint8Array> {
  if (tipo === '.docx') return fazerWord((await comDiagramas(texto, 'letras')).texto, nome, new Date(), comprimir);
  if (tipo === '.xlsx') return fazerExcel(texto, nome, new Date(), comprimir);
  if (tipo === '.pptx') return fazerSlides((await comDiagramas(texto, 'letras')).texto, nome, new Date(), comprimir);
  if (!imprimir) throw new ErroDeDocumento('PDF eu só crio pelo aplicativo do Menoli. Aqui eu consigo fazer em Word.');
  const pronto = await comDiagramas(texto, 'desenho');
  const pdf = await imprimir(fazerPagina(pronto.texto, nome, pronto.desenhos));
  if (!pdf) throw new ErroDeDocumento('Não consegui montar o PDF agora. Tente de novo, ou peça em Word.');
  return pdf;
}
