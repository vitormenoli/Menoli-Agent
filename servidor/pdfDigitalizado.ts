import { MAX_IMAGENS } from '../nucleo/anexos';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { PaginasVistas } from '../nucleo/mexerPdf';
import type { Imagem } from '../nucleo/provedores/tipos';
import { abrirPdf } from './abrirPdf';
import type { MidiaDoPc } from './midia';

/** `maximo`: quantas imagens cabem. Uma página pode vir em mais de uma. */
export type OlharPdf = (dados: Uint8Array, de: number, quantas: number, sinal: AbortSignal, maximo?: number) => Promise<PaginasVistas>;
export const PAGINAS_POR_VEZ = 4;
/** Letra miúda de contrato ainda dá para ler, e a IA não recebe mais do que usa. */
const LADO = 1600;

/** As páginas de um PDF que é só foto, em pé e no tamanho certo para a IA olhar. */
export const olhosDePdf = (midia: Pick<MidiaDoPc, 'editar'>): OlharPdf => async (dados, de, quantas, sinal, maximo = MAX_IMAGENS) => {
  const { fotosDasPaginas } = await abrirPdf();
  const r = await fotosDasPaginas(dados, de - 1, Math.min(quantas, maximo)).catch((e: unknown) => {
    // O erro vem de outro arquivo do pacote, com a própria cópia da classe: só o nome é igual.
    if (e instanceof Error && e.name === 'ErroDePdf') throw new ErroFerramenta('Esse PDF é digitalizado e está protegido ou quebrado, então eu não consigo olhar as páginas. Abra ele e mande um print.');
    throw e;
  });
  const saida: PaginasVistas = { total: r.total, imagens: [], vistas: [], cegas: [] };
  for (const { pagina, fotos, giro } of r.paginas) {
    // A página que não cabe inteira fica para a próxima vez.
    if (saida.imagens.length && saida.imagens.length + fotos.length > maximo) break;
    const minhas: Imagem[] = [];
    for (const f of fotos.slice(0, maximo)) {
      const v = await midia.editar(Buffer.from(f.dados), { mudancas: [...(giro === 90 || giro === 180 || giro === 270 ? [{ o: 'girar' as const, graus: giro as 90 | 180 | 270 }] : []), { o: 'caber', px: LADO }], formato: 'jpg', qualidade: 0.8 }, sinal).catch((e: unknown) => {
        if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
        if (e instanceof Error && /janela aberta/.test(e.message)) throw new ErroFerramenta('Esse PDF é digitalizado, só com a foto das páginas. Para eu olhar, a janela do Menoli precisa estar aberta.');
        return null;
      });
      if (v) minhas.push({ tipo: 'image/jpeg', dados: v.pronta.toString('base64') });
    }
    (minhas.length ? saida.vistas : saida.cegas).push(pagina);
    saida.imagens.push(...minhas);
  }
  if (r.paginas.length && !saida.imagens.length) throw new ErroFerramenta('Esse PDF é digitalizado em um formato de imagem que eu não consigo abrir. Mande um print da página, que eu leio.');
  return saida;
};
