import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { limparInvisiveis } from '../nucleo/habilidades';
import { GUIAS, MAX_GUIA, type GuiaDaPasta } from '../nucleo/projetos';

/** Um arquivo destes pode chamar outros, com uma linha só com @caminho. Mais fundo que isto, não. */
const FUNDO = 3;
const MAX_ARQUIVO = 200_000;

/** Uma parte do caminho é a mesma pasta? No Windows e no Mac, maiúscula não faz diferença. */
export const mesmoNome = (a: string, b: string): boolean => (process.platform === 'linux' ? a === b : a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase());

/** Lê o AGENTS.md da pasta, ou o parecido com ele. Só o que está dentro dela: um atalho para fora não conta. */
export async function lerGuiaDaPasta(pasta: string): Promise<GuiaDaPasta | null> {
  const raiz = await realpath(pasta).catch(() => '');
  if (!raiz) return null;
  const vistos = new Set<string>();
  const ler = async (caminho: string, fundo: number): Promise<string> => {
    const real = await realpath(caminho).catch(() => '');
    if (!real || !real.startsWith(raiz.endsWith(sep) ? raiz : raiz + sep) || vistos.has(real)) return '';
    vistos.add(real);
    const e = await stat(real);
    if (!e.isFile() || e.size > MAX_ARQUIVO) return '';
    const linhas = limparInvisiveis((await readFile(real, 'utf8')).replace(/^\ufeff/, '')).split('\n');
    const saida: string[] = [];
    for (const l of linhas) {
      const outro = fundo < FUNDO ? /^\s*@([^\s@][^\n]{0,300}\.(?:md|txt))\s*$/i.exec(l)?.[1] : undefined;
      saida.push(outro && !outro.startsWith('~') && !isAbsolute(outro) ? await ler(resolve(dirname(real), outro), fundo + 1).catch(() => '') || l : l);
    }
    return saida.join('\n');
  };
  for (const nome of GUIAS) {
    const texto = (await ler(join(raiz, nome), 0).catch(() => '')).trim();
    if (texto) return { arquivo: relative(raiz, join(raiz, nome)), texto: texto.length <= MAX_GUIA ? texto : `${texto.slice(0, MAX_GUIA)}\n[… o resto ficou de fora: o arquivo é comprido demais …]` };
  }
  return null;
}
