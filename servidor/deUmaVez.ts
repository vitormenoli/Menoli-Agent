import { readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, parse, relative } from 'node:path';
import type { DeUmaVez } from '../nucleo/ferramentas/registro';
import { estaDentro } from './caminhos';

/** O disco inteiro, a pasta da pessoa e as de primeiro nível dela, como Downloads e Documentos: grandes demais para liberar com um clique. */
const ampla = (pasta: string, casa: string): boolean => pasta === parse(pasta).root || estaDentro(pasta, casa) || relative(casa, dirname(pasta)) === '';

const DA_PESSOA = /^(?:documen\w*|downloads?|desktop|[áa]rea de trabalho|imagens|pictures|v[íi]deos?|videos|m[úu]sicas?|music|onedrive.*|dropbox|google drive|appdata|library|public|favorit\w*)$/i;
const DE_CODIGO = /^(?:\.git|package\.json|pyproject\.toml|requirements\.txt|setup\.py|cargo\.toml|go\.mod|composer\.json|gemfile|pom\.xml|build\.gradle(?:\.kts)?|.+\.(?:sln|slnx|csproj))$/i;
/** Muita gente guarda o projeto direto na pasta de usuário. Ele só passa quando é a pasta de trabalho e tem cara de código. */
const projetoNaCasa = async (pasta: string, casa: string): Promise<boolean> => relative(casa, dirname(pasta)) === '' && !/^\./.test(basename(pasta)) && !DA_PESSOA.test(basename(pasta))
  && (await readdir(pasta).catch(() => [])).some((n) => DE_CODIGO.test(n));

interface Onde { pasta: string | null; /** É a pasta do projeto aberto, ou a do terminal. */ trabalho: boolean }
/** `alvo` já veio conferido: é o caminho de verdade, em lugar liberado. */
async function pastaDe(alvo: string, trabalho: string | undefined, casa: string): Promise<Onde> {
  const deTrabalho = trabalho ? await realpath(trabalho).catch(() => null) : null;
  const perto = await stat(alvo).then((s) => s.isDirectory(), () => false) ? alvo : dirname(alvo);
  const dentro = deTrabalho !== null && estaDentro(deTrabalho, alvo);
  const pasta = dentro ? deTrabalho : perto;
  const lar = await realpath(casa).catch(() => casa);
  const pode = !ampla(pasta, lar) || (dentro && await projetoNaCasa(pasta, lar));
  return { pasta: pode ? pasta : null, trabalho: pode && dentro };
}
const naPasta = (alvo: string, ...prefixos: string[]) => (chave: string): boolean => prefixos.some((p) => chave.startsWith(p) && estaDentro(chave.slice(p.length), alvo));

export async function lerDeUmaVez(alvo: string, trabalho?: string, casa = homedir()): Promise<DeUmaVez> {
  const { pasta } = await pastaDe(alvo, trabalho, casa);
  return {
    oferta: pasta === null ? null : { chave: `ler|${pasta}`, botao: 'Ler o que precisar desta pasta', dica: `Vale para ${pasta}, até o fim desta conversa. Senhas e chaves continuam de fora.` },
    cabe: naPasta(alvo, 'ler|', 'mudar|', 'codigo|'),
  };
}

/** No Windows, estes rodam com dois cliques, e por isso perguntam sempre. Dentro de um projeto são o próprio código. */
const CODIGO = new Set(['.js', '.py']);

export async function mudarDeUmaVez(alvo: string, trabalho?: string, casa = homedir()): Promise<DeUmaVez> {
  const onde = await pastaDe(alvo, trabalho, casa);
  const { pasta } = onde;
  // Uma parte com ponto na frente, como .git/hooks ou .vscode, é lida sozinha por outros programas.
  const codigo = CODIGO.has(extname(alvo).toLowerCase()) && !alvo.split(/[\\/]/).some((p) => /^\.[^.]/.test(p));
  if (onde.trabalho) return {
    ...(codigo ? { comAviso: true as const } : {}),
    oferta: { chave: `codigo|${pasta}`, botao: 'Mudar o que precisar deste projeto', dica: `Vale para ler, criar e editar em ${pasta}, com o código em .js e .py, até o fim desta conversa. Tudo tem volta. Programas, scripts do sistema e configurações como o package.json continuam perguntando.` },
    cabe: codigo ? naPasta(alvo, 'codigo|') : naPasta(alvo, 'mudar|', 'codigo|'),
  };
  return {
    oferta: pasta === null ? null : { chave: `mudar|${pasta}`, botao: 'Mudar o que precisar desta pasta', dica: `Vale para ler, criar e editar em ${pasta}, até o fim desta conversa. Tudo tem volta, e o que roda sozinho continua perguntando.` },
    cabe: naPasta(alvo, 'mudar|', ...(codigo ? [] : ['codigo|'])),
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
