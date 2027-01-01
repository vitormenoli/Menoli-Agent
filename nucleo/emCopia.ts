import type { Args } from './esquema';
import type { Ferramenta } from './ferramentas/registro';

/** Um trabalho em uma cópia do projeto: a pasta do projeto de verdade e a pasta que a cópia tem no lugar dela. */
export interface CasaDaCopia { original: string; raiz: string; pasta: string }

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** O que é texto do arquivo, e não o caminho dele. */
const TEXTO = new Set(['conteudo', 'trecho', 'novo', 'texto', 'mensagem', 'mudancas', 'termo', 'padrao']);

/** Acha o caminho da original, com qualquer barra e, no Windows, qualquer maiúscula. Uma pasta de nome parecido e as cópias, que ficam dentro dela, não contam. */
function daOriginal(original: string, antes: string, modo: string): RegExp {
  const limpo = original.normalize('NFC').replace(/[\\/]+$/, '');
  const disco = /^([a-z]):/i.exec(limpo)?.[1];
  const resto = (disco ? limpo.slice(2) : limpo).split(/[\\/]+/).filter(Boolean).map(escapar).join('[\\\\/]+');
  const comeco = disco ? `(?:(?:file:)?[\\\\/]*(?:[?.][\\\\/]+)?${disco}:|/(?:mnt/)?${disco}(?=/))[\\\\/]+` : '/+';
  return new RegExp(`${antes}${comeco}${resto}(?![^\\\\/\\s"'\`),;:!?.\\]|&<>]|\\.[^\\s"'\`])(?![\\\\/]+\\.menoli[\\\\/]+copias[\\\\/])`, `${modo}u${disco ? 'i' : ''}`);
}

/** "a\b\..\c" em "a\c", para ninguém sair da cópia subindo de pasta. */
function semSubir(linha: string): string {
  if (!/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(linha)) return linha;
  const partes: string[] = [];
  for (const x of linha.split(/[\\/]/)) { if (x === '..' && (partes.length > 1 || (partes[0] && !/[:~]|^\s*["'`]?$/.test(partes[0]))) && partes.at(-1) !== '..') partes.pop(); else if (x !== '.') partes.push(x); }
  return partes.join(linha.includes('\\') ? '\\' : '/');
}

/** O pedido para quem trabalha na cópia, já com a pasta dela. */
export const pedidoNaCopia = (texto: string, c: CasaDaCopia): string => texto.normalize('NFC').replace(daOriginal(c.original, '(?<![\\w\\\\/])', 'g'), () => c.raiz);
/** O mesmo texto só com o nome da pasta, para a mensagem do commit não levar um caminho do computador. */
export const semCaminho = (texto: string, c: CasaDaCopia): string => texto.normalize('NFC').replace(daOriginal(c.original, '(?<![\\w\\\\/])', 'g'), () => c.original.split(/[\\/]/).filter(Boolean).at(-1) ?? '');

/** Troca nos argumentos o caminho da original pelo da cópia. Onde não dá para trocar com segurança, devolve por que não. */
export function ficarNaCopia(f: Pick<Ferramenta, 'deFora'>, args: Args, c: CasaDaCopia): string | null {
  const recusa = `Não fiz: isso mexeria no projeto de verdade, e neste trabalho você só mexe na cópia, em ${c.pasta}. Use caminhos relativos a ela.`;
  const noMeio = daOriginal(c.original, '(?<![\\w])', '');
  const linha = daOriginal(c.original, '^(\\s*["\'`]?)', '');
  const fundo = c.pasta.slice(c.original.length).split(/[\\/]/).filter(Boolean).length;
  for (const [campo, valor] of Object.entries(args)) {
    if (typeof valor !== 'string' || TEXTO.has(campo)) continue;
    if (campo === 'comando' || f.deFora) {
      const t = valor.normalize('NFC').replace(/\\\\/g, '\\');
      const sobe = Math.max(0, ...(t.match(/(?:\.\.[\\/]+)*\.\.(?![\w.])/g) ?? []).map((x) => x.match(/\.\./g)!.length));
      if (noMeio.test(t) || (fundo > 0 && sobe >= fundo)) return recusa;
      continue;
    }
    if (valor.split('\n').some((l) => (/^\s*["'`]?(?:\.[\\/]+)*((?:\.\.(?:[\\/]+|$))+)/.exec(semSubir(l))?.[1]?.match(/\.\./g)?.length ?? 0) >= Math.max(1, fundo))) return recusa;
    args[campo] = valor.split('\n').map((l) => semSubir(l).normalize('NFC').replace(linha, (_t, antes: string) => antes + c.raiz)).join('\n');
  }
  return null;
}
