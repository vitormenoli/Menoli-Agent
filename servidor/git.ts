import { realpath } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharNoPath, ambienteLimpo, rodar } from './processos';

/** Com o Git que já vem no Windows, este caminho não existe, e no Mac e no Linux ele não é uma pasta: nenhum gancho roda. */
const SEM_GANCHOS = ['-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'commit.gpgSign=false', '-c', 'submodule.recurse=false', '-c', 'core.longpaths=true'];

/**
 * O Git de uma pasta. Um projeto baixado pode trazer no `.git/config` programas para o Git rodar sozinho: aqui nenhum deles roda.
 */
export class Git {
  private readonly travas: string[] = [];
  /** O projeto configura programas que o Git roda ao trocar de branch ou gravar um commit. */
  temGanchos = false;
  /** O projeto troca o conteúdo dos arquivos por um programa próprio. Aqui ele não roda, então gravar sairia diferente. */
  get temFiltros(): boolean { return this.travas.length > 0; }
  /** A pasta do projeto inteiro, e onde `pasta` fica dentro dela. */
  raiz = '';
  dentro = '';

  private constructor(private readonly git: string, readonly pasta: string, readonly sinal: AbortSignal) {}

  chamar(args: string[], prazoMs = 15_000): Promise<string> {
    const env = { ...Object.fromEntries(Object.entries(ambienteLimpo()).filter(([k]) => !/^GIT_/i.test(k))), GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C' };
    return rodar(this.git, ['--no-pager', '-C', this.pasta, '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', ...this.travas, ...args], { env, sinal: this.sinal, prazoMs, maximo: 4 * 1024 * 1024 });
  }
  /** Os que mudam alguma coisa. */
  mudar(args: string[], prazoMs = 180_000): Promise<string> { return this.chamar([...SEM_GANCHOS, ...args], prazoMs); }

  existe(ref: string): Promise<boolean> { return this.chamar(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(() => true, () => false); }

  static async abrir(pasta: string, sinal: AbortSignal, git: string | null = acharNoPath('git'), semGit = 'não tem como saber o que mudou. Posso olhar os arquivos que você disser'): Promise<Git> {
    if (!git || /\.cmd$/i.test(git)) throw new ErroFerramenta('Para isso eu preciso do Git instalado neste PC. Ele é grátis: git-scm.com.');
    const g = new Git(git, pasta, sinal);
    try { g.raiz = (await g.chamar(['rev-parse', '--show-toplevel'])).trim(); } catch (e) {
      const porque = String((e as { stderr?: string }).stderr ?? e);
      if (/dubious ownership/.test(porque)) throw new ErroFerramenta('O Git não confia nessa pasta, porque ela é de outra conta deste computador. Quem pode liberar é você, com "git config --global --add safe.directory" e a pasta.');
      throw new ErroFerramenta(`Essa pasta não usa Git, então ${semGit}.`);
    }
    // A configuração do projeto pode dizer que os arquivos dele ficam em outra pasta.
    g.raiz = await realpath(g.raiz).catch(() => g.raiz);
    g.dentro = relative(g.raiz, await realpath(pasta));
    if (!g.raiz || g.dentro.startsWith('..') || isAbsolute(g.dentro)) throw new ErroFerramenta('O Git desse projeto aponta para outra pasta, então eu não olho.');
    const config = (await g.chamar(['config', '--show-scope', '--name-only', '--list', '-z']).catch(() => { throw new ErroFerramenta('O seu Git é antigo demais para eu usar. Atualize em git-scm.com.'); })).split('\0');
    for (let i = 0; i + 1 < config.length; i += 2) {
      if (!/^(?:local|worktree)$/.test(config[i]!)) continue;
      if (/^hook\./i.test(config[i + 1]!)) g.temGanchos = true;
      const filtro = /^(filter\..+\.)(?:clean|smudge|process)$/i.exec(config[i + 1]!);
      if (!filtro) continue;
      // Com um = no nome, a troca abaixo cairia em outra chave.
      if (filtro[1]!.includes('=')) throw new ErroFerramenta('O Git desse projeto tem uma configuração estranha, então eu não olho.');
      for (const x of ['clean=', 'smudge=', 'process=', 'required=false']) g.travas.push('-c', filtro[1]! + x);
    }
    return g;
  }
}
