import { ErroFerramenta, type Contexto } from '../nucleo/ferramentas/registro';
import type { Parte } from '../nucleo/marcas';
import { asPaginas } from '../nucleo/mexerPdf';
import type { Provedor } from '../nucleo/provedores/tipos';
import { emTextoPuro, montarTexto, temAlgo, temTexto, type PaginaDeTexto } from '../nucleo/textoDoPdf';
import type { MidiaDoPc } from './midia';
import { copiarPagina, olhosDePdf } from './pdfDigitalizado';

/** Cada página que é foto é um pedido para a IA. */
export const MAX_COPIAS = 40;
export const SEM_JANELA = /janela aberta/;
type Andamento = Pick<Contexto, 'sinal' | 'contar'>;
/** `total`: as páginas do pedido, mesmo as que ficaram de fora. */
export interface PdfLido { paginas: Array<PaginaDeTexto | Parte[]>; fotos: number[]; faltou: number[]; total: number }
export interface OlhosDoLeitor { midia: Pick<MidiaDoPc, 'texto' | 'paginas'>; /** A IA em uso, para ler uma página que é foto. */ ia?(): { ia: Provedor; nuvem: boolean } | null }

/** O que está escrito, página por página. Uma página que é foto é lida pela IA em uso, e uma de cada vez quando ela roda no PC. `soOComeco`: de um digitalizado comprido, vão as primeiras em vez de recusar. */
export const leitorDePdf = ({ midia, ia }: OlhosDoLeitor) => async (caminho: string, quais: number[], ctx: Andamento, soOComeco = false): Promise<PdfLido> => {
  let lidas = await midia.texto(caminho, quais, ctx.sinal, (f) => ctx.contar?.(`Lendo as páginas, ${Math.round(f * 100)}%`)).catch((e: unknown) => { throw e instanceof Error && SEM_JANELA.test(e.message) ? new ErroFerramenta('Para ler um PDF, a janela do Menoli precisa estar aberta.') : e; });
  const total = lidas.length, todas = lidas.every((p) => !p || !temTexto(p));
  if (soOComeco && todas) lidas = lidas.slice(0, MAX_COPIAS);
  const numero = (i: number): number => quais[i] ?? i + 1, paginas: Array<PaginaDeTexto | Parte[]> = lidas.map((p) => p ?? []), sem = lidas.flatMap((p, i) => (p && temTexto(p) ? [] : [i]));
  if (!sem.length) return { paginas, fotos: [], faltou: [], total };
  const quem = ia?.() ?? null, fotos: number[] = [], faltou: number[] = [];
  if (!quem && todas && !lidas.some((p) => p && temAlgo(p))) throw new ErroFerramenta('Esse PDF é digitalizado: cada página é uma foto. Para ler foto eu preciso de uma IA, e ela se escolhe em Configurações, na aba Cérebro.');
  if (todas && sem.length > MAX_COPIAS) throw new ErroFerramenta(`Esse PDF é digitalizado e tem ${sem.length} páginas. Como a IA lê uma por uma, eu faço até ${MAX_COPIAS} de cada vez. Diga quais, como "1-${MAX_COPIAS}".`);
  const fila = quem ? sem.slice(0, MAX_COPIAS) : [], olhar = olhosDePdf(midia);
  faltou.push(...sem.slice(fila.length));
  let feitas = 0, erro: unknown;
  await Promise.all(Array.from({ length: quem?.nuvem ? 3 : 1 }, async () => {
    for (let i = fila.shift(); i !== undefined; i = fila.shift()) {
      if (ctx.sinal.aborted) return;
      ctx.contar?.(`A página ${numero(i)} é foto. Lendo com a IA, ${++feitas} de ${Math.min(sem.length, MAX_COPIAS)}`);
      try { const p = await copiarPagina(quem!.ia, olhar, caminho, numero(i), ctx.sinal); paginas[i] = p; if (p.length) fotos.push(i); } catch (e) { erro ??= e; faltou.push(i); }
    }
  }));
  if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
  // Nada deu certo: o motivo, como "esse modelo não entende imagens", vale mais do que um arquivo vazio.
  if (todas && faltou.length === sem.length && erro) throw erro instanceof Error ? new ErroFerramenta(erro.message) : erro;
  for (const i of faltou) paginas[i] = [{ tipo: 'paragrafo', trechos: [{ tipo: 'inclinado', dentro: [{ tipo: 'texto', texto: `[A imagem da página ${numero(i)} não foi lida.]` }] }] }, ...montarTexto([lidas[i] ?? []]).partes];
  const ordem = (l: number[]): number[] => l.map((i) => numero(i) - 1).sort((x, y) => x - y);
  return { paginas, fotos: ordem(fotos), faltou: ordem(faltou), total };
};

/** Um PDF inteiro em texto corrido, para ouvir, narrar e estudar. `aviso`: o que a pessoa precisa saber antes de confiar nele. */
export const textoCorridoDoPdf = (olhos: OlhosDoLeitor) => {
  const ler = leitorDePdf(olhos);
  return async (caminho: string, ctx: Andamento): Promise<{ texto: string; aviso?: string }> => {
    const r = await ler(caminho, [], ctx, true), aviso = [
      ...(r.paginas.length < r.total ? [`O PDF é digitalizado e tem ${r.total} páginas: fui só até a ${r.paginas.length}.`] : []),
      ...(r.fotos.length ? [`Quem leu ${r.fotos.length > 1 && r.fotos.length === r.paginas.length ? 'as páginas, que são foto,' : `${asPaginas(r.fotos)}, que ${r.fotos.length === 1 ? 'é foto' : 'são foto'},`} foi a IA: nome e número podem sair errados.`] : []),
      ...(r.faltou.length ? [`Não consegui ler ${asPaginas(r.faltou)}.`] : []),
    ].join(' ');
    return { texto: emTextoPuro(montarTexto(r.paginas).partes), ...(aviso ? { aviso } : {}) };
  };
};
