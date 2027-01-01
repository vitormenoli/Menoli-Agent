import { basename, extname, parse } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { SONS, VIDEOS } from '../nucleo/midia';
import { pedeOUltimo, pedeOUltimoAudio } from '../nucleo/silencios';
import { normalizar } from '../nucleo/texto';
import { buscar } from './ferramentas/arquivos';
import { soPastas, type Acesso, type Lugares } from './lugares';
import { doMaisNovo, passear } from './passear';

const MIDIA = new Set([...VIDEOS, ...SONS]);
/** Vídeos e sons de verdade, que nenhuma parte daqui abre. */
const ANTIGOS = /\.(?:avi|wmv|flv|mpe?g|vob|3gp|rmvb|divx|m2ts|mts|ts|wma|amr|aiff?)$/i;
const ehMidia = (c: string) => MIDIA.has(extname(c).toLowerCase());
/** `serve`: quem conta como "o último". `som`: um arquivo que só tem som também serve. */
interface Filtro { serve?: (nome: string) => boolean; som?: boolean }

/** O mais novo da pasta Vídeos, de Downloads e da Área de Trabalho, e das pastas dentro delas. */
async function maisNovo(lugares: Lugares, acesso: Acesso, { serve = () => true }: Filtro, tipos: readonly string[]): Promise<string> {
  const onde = soPastas(acesso) ? lugares.raizes(acesso) : ['Vídeos', 'Downloads', 'Área de Trabalho', ...(tipos === VIDEOS ? [] : ['Documentos'])];
  const [primeiro] = await doMaisNovo(await passear(lugares, acesso, onde.map((p) => [p, 3] as const), (nome) => tipos.includes(extname(nome).toLowerCase()) && serve(nome)), 1);
  if (!primeiro) throw new ErroFerramenta(`Não achei nenhum ${tipos === SONS ? 'áudio' : 'vídeo'}. Me diga o nome ou a pasta dele.`);
  return primeiro.caminho;
}

/** "aula.mp4", "aula", um caminho inteiro, ou "último vídeo". */
export async function acharMidia(lugares: Lugares, dito: string, acesso: Acesso, filtro: Filtro = {}): Promise<string> {
  const pedido = dito.trim();
  let caminho = '';
  if (pedeOUltimoAudio(pedido)) caminho = await maisNovo(lugares, acesso, filtro, SONS);
  else if (pedeOUltimo(pedido)) caminho = await maisNovo(lugares, acesso, filtro, filtro.som && /grava[cç][aã]o|arquivo/i.test(pedido) ? [...VIDEOS, ...SONS] : VIDEOS);
  else {
    const r = await lugares.conferir(pedido, acesso).catch((e: unknown) => { if (/[\\/]/.test(pedido)) throw e; return null; });
    if (r?.existe) caminho = r.caminho;
    else if (!/[\\/]/.test(pedido)) {
      const onde = soPastas(acesso) ? lugares.raizes(acesso) : (await lugares.deCostume()).map((p) => p.caminho);
      const achados = (await buscar(pedido, onde, AbortSignal.timeout(5000), 4000)).achados.filter(ehMidia);
      const iguais = achados.filter((c) => [basename(c), parse(c).name].some((n) => normalizar(n) === normalizar(pedido)));
      const bons = iguais.length ? iguais : achados;
      if (bons.length > 1) throw new ErroFerramenta(`Achei mais de um: ${bons.slice(0, 4).join(', ')}. Me diga qual, com a pasta.`);
      caminho = bons[0] ?? '';
    }
  }
  if (!caminho) throw new ErroFerramenta('Não achei esse arquivo.');
  // O que a busca trouxe passa pela mesma conferência de um caminho escrito.
  const real = (await lugares.conferir(caminho, acesso)).caminho;
  if (!ehMidia(real)) throw new ErroFerramenta(ANTIGOS.test(real) ? `${extname(real).slice(1).toUpperCase()} é um formato que eu não consigo abrir. Eu abro ${[...VIDEOS, ...SONS].map((f) => f.slice(1).toUpperCase()).join(', ')}.` : 'Isso não é um vídeo nem um áudio que eu saiba abrir.');
  return real;
}
