import { readdir, stat } from 'node:fs/promises';
import { basename, extname, join, parse } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { SONS, VIDEOS } from '../nucleo/midia';
import { pedeOUltimo } from '../nucleo/silencios';
import { normalizar } from '../nucleo/texto';
import { buscar } from './ferramentas/arquivos';
import { soPastas, type Acesso, type Lugares } from './lugares';

const MIDIA = new Set([...VIDEOS, ...SONS]);
const ehMidia = (c: string) => MIDIA.has(extname(c).toLowerCase());
/** `serve`: quem conta como "o último". */
interface Filtro { serve?: (nome: string) => boolean }

/** O vídeo mais novo da pasta Vídeos e das pastas dentro dela. */
async function maisNovo(lugares: Lugares, acesso: Acesso, { serve = () => true }: Filtro): Promise<string> {
  const costume = await lugares.deCostume();
  const raizes = soPastas(acesso) ? lugares.raizes(acesso) : costume.filter((p) => ['Vídeos', 'Downloads', 'Área de Trabalho'].includes(p.nome)).map((p) => p.caminho);
  let melhor = { caminho: '', quando: 0 };
  for (const raiz of raizes) {
    const itens = await readdir(raiz, { withFileTypes: true }).catch(() => []);
    const dentro = await Promise.all(itens.filter((i) => i.isDirectory()).slice(0, 200).map(async (d) => (await readdir(join(raiz, d.name), { withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).map((f) => join(raiz, d.name, f.name))));
    for (const c of [...itens.filter((i) => i.isFile()).map((i) => join(raiz, i.name)), ...dentro.flat()].filter((x) => VIDEOS.includes(extname(x).toLowerCase()) && serve(basename(x)))) {
      const quando = await stat(c).then((s) => s.mtimeMs, () => 0);
      if (quando > melhor.quando) melhor = { caminho: c, quando };
    }
  }
  if (!melhor.caminho) throw new ErroFerramenta('Não achei nenhum vídeo. Me diga o nome ou a pasta dele.');
  return melhor.caminho;
}

/** "aula.mp4", "aula", um caminho inteiro, ou "último vídeo". */
export async function acharMidia(lugares: Lugares, dito: string, acesso: Acesso, filtro: Filtro = {}): Promise<string> {
  const pedido = dito.trim();
  let caminho = '';
  if (pedeOUltimo(pedido)) caminho = await maisNovo(lugares, acesso, filtro);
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
  if (!ehMidia(real)) throw new ErroFerramenta('Isso não é um vídeo nem um áudio que eu saiba cortar.');
  return real;
}
