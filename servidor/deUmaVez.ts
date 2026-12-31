import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, parse, relative } from 'node:path';
import type { DeUmaVez } from '../nucleo/ferramentas/registro';
import { estaDentro } from './caminhos';

/** O disco inteiro, a pasta da pessoa e as de primeiro nível dela, como Downloads e Documentos: grandes demais para liberar com um clique. */
const ampla = (pasta: string, casa: string): boolean => pasta === parse(pasta).root || estaDentro(pasta, casa) || relative(casa, dirname(pasta)) === '';

/** `alvo` já veio conferido: é o caminho de verdade, em lugar liberado. */
async function pastaDe(alvo: string, trabalho: string | undefined, casa: string): Promise<string | null> {
  const deTrabalho = trabalho ? await realpath(trabalho).catch(() => null) : null;
  const perto = await stat(alvo).then((s) => s.isDirectory(), () => false) ? alvo : dirname(alvo);
  const pasta = deTrabalho && estaDentro(deTrabalho, alvo) ? deTrabalho : perto;
  return ampla(pasta, await realpath(casa).catch(() => casa)) ? null : pasta;
}
const naPasta = (alvo: string, ...prefixos: string[]) => (chave: string): boolean => prefixos.some((p) => chave.startsWith(p) && estaDentro(chave.slice(p.length), alvo));

export async function lerDeUmaVez(alvo: string, trabalho?: string, casa = homedir()): Promise<DeUmaVez> {
  const pasta = await pastaDe(alvo, trabalho, casa);
  return {
    oferta: pasta === null ? null : { chave: `ler|${pasta}`, botao: 'Ler o que precisar desta pasta', dica: `Vale para ${pasta}, até o fim desta conversa. Senhas e chaves continuam de fora.` },
    cabe: naPasta(alvo, 'ler|', 'mudar|'),
  };
}

export async function mudarDeUmaVez(alvo: string, trabalho?: string, casa = homedir()): Promise<DeUmaVez> {
  const pasta = await pastaDe(alvo, trabalho, casa);
  return {
    oferta: pasta === null ? null : { chave: `mudar|${pasta}`, botao: 'Mudar o que precisar desta pasta', dica: `Vale para ler, criar e editar em ${pasta}, até o fim desta conversa. Tudo tem volta, e o que roda sozinho continua perguntando.` },
    cabe: naPasta(alvo, 'mudar|'),
  };
}

/** Só o mesmo comando, letra por letra, no mesmo terminal e na mesma pasta: um parecido pode fazer outra coisa. */
export function rodarDeUmaVez(comando: string, terminal: string, pasta: string, podeOferecer: boolean): DeUmaVez {
  const chave = `rodar|${JSON.stringify([terminal, pasta, comando])}`;
  return {
    comAviso: true,
    oferta: podeOferecer ? { chave, botao: 'Não perguntar mais por este comando', dica: 'Vale só para ele, igual, nesta pasta, até o fim desta conversa.' } : null,
    cabe: (c) => podeOferecer && c === chave,
  };
}
