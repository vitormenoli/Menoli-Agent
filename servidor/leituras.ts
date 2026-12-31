import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, parse, relative } from 'node:path';
import type { Leitura } from '../nucleo/ferramentas/registro';
import { estaDentro } from './caminhos';

/** O disco inteiro, a pasta da pessoa e as de primeiro nível dela, como Downloads e Documentos: grandes demais para liberar com um clique. */
const ampla = (pasta: string, casa: string): boolean => pasta === parse(pasta).root || estaDentro(pasta, casa) || relative(casa, dirname(pasta)) === '';

/** `alvo` já veio conferido: é o caminho de verdade, em lugar liberado. */
export async function leituraDe(alvo: string, trabalho?: string, casa = homedir()): Promise<Leitura> {
  const deTrabalho = trabalho ? await realpath(trabalho).catch(() => null) : null;
  const perto = (await stat(alvo)).isDirectory() ? alvo : dirname(alvo);
  const pasta = deTrabalho && estaDentro(deTrabalho, alvo) ? deTrabalho : perto;
  return { pasta: ampla(pasta, await realpath(casa).catch(() => casa)) ? null : pasta, dentro: (x) => estaDentro(x, alvo) };
}
