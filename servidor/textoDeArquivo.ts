import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { lerExcel, lerSlides, lerWord, semMarkdown } from '../nucleo/documentos/ler';
import { textoDePdf } from '../nucleo/documentos/pdf';
import { descomprimir } from './documentos';

export const TEM_TEXTO = new Set(['.txt', '.md', '.csv', '.docx', '.xlsx', '.pptx', '.pdf']);
export const MAX_ARQUIVO = 8_000_000;
const MAX_TEXTO = 400_000;
const POR_DENTRO: Record<string, (b: Uint8Array) => string> = {
  '.docx': (b) => semMarkdown(lerWord(b, descomprimir)), '.pptx': (b) => semMarkdown(lerSlides(b, descomprimir)), '.xlsx': (b) => semMarkdown(lerExcel(b, descomprimir)), '.pdf': (b) => textoDePdf(b, undefined, descomprimir),
};

/** O texto de um arquivo, para procurar nele, para o teleprompter e para a leitura em voz alta. Vazio quando não dá: protegido por senha, digitalizado ou quebrado. */
export async function textoDe(caminho: string): Promise<string> {
  const f = await open(caminho, 'r');
  try {
    const { size } = await f.stat();
    const tipo = extname(caminho).toLowerCase();
    const ler = POR_DENTRO[tipo];
    if (!TEM_TEXTO.has(tipo) || (ler && size > MAX_ARQUIVO)) return '';
    const n = Math.min(size, ler ? MAX_ARQUIVO : MAX_TEXTO);
    const { buffer, bytesRead } = await f.read(Buffer.alloc(n), 0, n, 0);
    const dados = buffer.subarray(0, bytesRead);
    return ler ? ler(dados).slice(0, MAX_TEXTO) : decodificar(dados);
  } catch { return ''; } finally { await f.close(); }
}

/** O Excel e o Bloco de Notas antigos não gravam em UTF-8. */
function decodificar(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  const t = b.toString('utf8');
  // A leitura pode cortar a última letra no meio, então um erro só no fim não conta.
  return t.slice(0, -2).includes('\ufffd') ? new TextDecoder('windows-1252').decode(b) : t;
}
