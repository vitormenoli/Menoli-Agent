import { readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, parse } from 'node:path';
import type { Imagem } from '../nucleo/provedores/tipos';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { FOTOS, lerArquivos, lerDito, MAX_ARQUIVOS } from '../nucleo/mexerPdf';
import { normalizar } from '../nucleo/texto';
import { buscar } from './ferramentas/arquivos';
import { soPastas, type Acesso, type Lugares } from './lugares';
import { doMaisNovo, passear } from './passear';
import { guardaSegredo } from './segredo';

/** Um PDF ou uma foto, do disco ou colada na conversa. */
export type Papel = { caminho: string; pdf: boolean } | { colada: Buffer };
const ehPdf = (c: string): boolean => extname(c).toLowerCase() === '.pdf', ehFoto = (c: string): boolean => FOTOS.includes(extname(c).toLowerCase()), serve = (c: string): boolean => ehPdf(c) || ehFoto(c);
/** "foto 2" antes de "foto 10", como no explorador de arquivos. */
const naOrdem = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' }).compare;

export interface OndeAchar { lugares: Lugares; acesso: Acesso; coladas: readonly Imagem[] }

/** O que entra, na ordem em que foi dito. Uma linha pode ser um nome, um caminho, uma pasta, "último PDF", "3 últimas fotos" ou "colada". */
export async function acharPapeis(dito: string, { lugares, acesso, coladas }: OndeAchar, soPdf: boolean): Promise<Papel[]> {
  const linhas = lerArquivos(dito), r: Papel[] = [];
  if (!linhas.length) throw new ErroFerramenta('De qual arquivo? Me diga o nome, a pasta ou "último PDF".');
  const novos = async (onde: readonly string[], tipo: (c: string) => boolean, quantos: number): Promise<string[]> => {
    const pastas = soPastas(acesso) ? lugares.raizes(acesso) : onde;
    return (await doMaisNovo(await passear(lugares, acesso, pastas.map((p) => [p, 2] as const), (n) => tipo(n) && !guardaSegredo(n)), quantos)).map((a) => a.caminho);
  };
  const entra = async (c: string): Promise<void> => {
    // O que a busca ou a pasta trouxe passa pela mesma conferência de um caminho escrito.
    const real = (await lugares.conferir(c, acesso)).caminho;
    if (guardaSegredo(real)) throw new ErroFerramenta(`${basename(real)} parece guardar senha ou chave, então eu não mexo nele.`);
    if (soPdf ? !ehPdf(real) : !serve(real)) throw new ErroFerramenta(/\.hei[cf]$/i.test(real) ? 'HEIC, o formato de foto do iPhone, eu não consigo abrir. Salve a foto em JPG antes.' : soPdf ? `${basename(real)} não é um PDF.` : `${basename(real)} não é um PDF nem uma foto que eu abro.`);
    r.push({ caminho: real, pdf: ehPdf(real) });
  };
  const daPasta = async (pasta: string, quais: (c: string) => boolean, tudo: boolean): Promise<void> => {
    const nomes = (await readdir(pasta, { withFileTypes: true })).filter((i) => i.isFile() && !i.name.startsWith('.') && quais(i.name) && !guardaSegredo(i.name)).map((i) => i.name).sort(naOrdem);
    const pdfs = nomes.filter(ehPdf).length;
    if (!nomes.length) throw new ErroFerramenta(`Não achei ${soPdf ? 'nenhum PDF' : 'nenhum PDF nem foto'} na pasta ${basename(pasta)}.`);
    if (!tudo && pdfs && pdfs < nomes.length) throw new ErroFerramenta(`A pasta ${basename(pasta)} tem ${pdfs} PDF e ${nomes.length - pdfs} fotos. Diga se é para juntar só os PDFs (${join(pasta, '*.pdf')}), só as fotos (${join(pasta, '*.jpg')}) ou tudo (${join(pasta, '*')}).`);
    for (const n of nomes) await entra(join(pasta, n));
  };
  for (const linha of linhas) {
    const d = lerDito(linha);
    if (d.o === 'colada') {
      if (soPdf) throw new ErroFerramenta('Uma imagem colada não é um PDF. Com ela eu posso criar um: peça para juntar.');
      const quais = d.qual ? coladas.slice(d.qual - 1, d.qual) : coladas;
      if (!quais.length) throw new ErroFerramenta(coladas.length ? `Nesta conversa só tem ${coladas.length === 1 ? 'uma imagem colada' : `${coladas.length} imagens coladas`}.` : 'Não tem nenhuma imagem colada nesta conversa. Cole de novo ou diga o caminho.');
      for (const i of quais) r.push({ colada: Buffer.from(i.dados, 'base64') });
    } else if (d.o === 'pdf') {
      const [c] = await novos(['Downloads', 'Documentos', 'Área de Trabalho'], ehPdf, 1);
      if (!c) throw new ErroFerramenta('Não achei nenhum PDF em Downloads, Documentos ou na Área de Trabalho. Me diga o nome ou a pasta dele.');
      await entra(c);
    } else if (d.o === 'fotos') {
      if (soPdf) throw new ErroFerramenta('Foto não é PDF. Para criar um PDF com as fotos, peça para juntar.');
      const l = await novos(['Imagens', 'Downloads', 'Área de Trabalho'], ehFoto, d.quantas);
      if (l.length < d.quantas) throw new ErroFerramenta(l.length ? `Só achei ${l.length} ${l.length === 1 ? 'foto' : 'fotos'}. Me diga a pasta das outras.` : 'Não achei nenhuma foto em Imagens, Downloads ou na Área de Trabalho. Me diga o nome ou a pasta.');
      // Quem fotografa um documento começa pela primeira página.
      for (const c of l.reverse()) await entra(c);
    } else if (d.o === 'pasta') {
      const so = d.so === 'pdf' ? ehPdf : d.so === 'foto' ? ehFoto : soPdf ? ehPdf : serve, direto = await lugares.conferir(d.nome, acesso).catch(() => null);
      if (direto?.existe && (await stat(direto.caminho)).isDirectory()) { await daPasta(direto.caminho, so, d.so !== null); continue; }
      const onde = soPastas(acesso) ? lugares.raizes(acesso) : (await lugares.deCostume()).map((p) => p.caminho);
      const pastas = [...new Set((await passear(lugares, acesso, onde.map((p) => [p, 4] as const), (n) => so(n) && !guardaSegredo(n))).map((a) => dirname(a.caminho)))].filter((p) => normalizar(basename(p)) === normalizar(d.nome));
      if (pastas.length > 1) throw new ErroFerramenta(`Achei mais de uma pasta "${basename(pastas[0]!)}": ${pastas.slice(0, 4).join(', ')}. Me diga qual, com o caminho.`);
      if (!pastas[0]) throw new ErroFerramenta(`Não achei ${d.so === 'pdf' ? 'nenhum PDF' : d.so === 'foto' ? 'nenhuma foto' : 'nada que eu junte'} em uma pasta chamada "${d.nome}".`);
      await daPasta(pastas[0], so, d.so !== null);
    } else {
      const todos = /[\\/]\*(?:\.(\w{3,4}))?$/.exec(linha), pedido = todos ? linha.slice(0, todos.index) || '/' : linha, comBarra = /[\\/]/.test(pedido);
      const achado = await lugares.conferir(pedido, acesso).catch((e: unknown) => { if (comBarra || todos || (soPastas(acesso) && !lugares.raizes(acesso).length)) throw e; return null; });
      if (achado?.existe && (await stat(achado.caminho)).isDirectory()) {
        const fim = todos?.[1]?.toLowerCase();
        await daPasta(achado.caminho, fim ? (c) => serve(c) && extname(c).toLowerCase().replace('.jpeg', '.jpg') === `.${fim}`.replace('.jpeg', '.jpg') : soPdf ? ehPdf : serve, todos !== null);
      } else if (achado?.existe) await entra(achado.caminho);
      else {
        if (comBarra || todos) throw new ErroFerramenta(`Não achei ${todos ? 'a pasta' : 'o arquivo'} ${pedido}.`);
        const onde = soPastas(acesso) ? lugares.raizes(acesso) : (await lugares.deCostume()).map((p) => p.caminho);
        const achados = (await buscar(pedido, onde, AbortSignal.timeout(5000), 4000)).achados.filter((c) => (soPdf ? ehPdf(c) : serve(c)) || /\.hei[cf]$/i.test(c));
        const iguais = achados.filter((c) => [basename(c), parse(c).name].some((n) => normalizar(n) === normalizar(pedido))), bons = iguais.length ? iguais : achados;
        if (bons.length > 1) throw new ErroFerramenta(`Achei mais de um "${pedido}": ${bons.slice(0, 4).join(', ')}. Me diga qual, com a pasta.`);
        if (!bons[0]) throw new ErroFerramenta(`Não achei "${pedido}".`);
        await entra(bons[0]);
      }
    }
    if (r.length > MAX_ARQUIVOS) throw new ErroFerramenta(`São arquivos demais de uma vez: o máximo é ${MAX_ARQUIVOS}.`);
  }
  return r;
}
/** Onde o primeiro arquivo do disco está. Nulo quando só tem imagem colada. */
export const pastaDoPapel = (l: readonly Papel[]): string | null => { const p = l.find((x) => 'caminho' in x); return p && 'caminho' in p ? dirname(p.caminho) : null; };
