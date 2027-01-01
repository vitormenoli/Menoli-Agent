import { statSync } from 'node:fs';
import { join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharNoPath, ambienteLimpo, rodar } from './processos';

/** O instalador do Windows põe ele aqui, e quem já estava aberto não enxerga a mudança no PATH. */
const noLugarDeSempre = (): string | null => {
  if (process.platform !== 'win32') return null;
  const c = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe');
  try { return statSync(c).isFile() ? c : null; } catch { return null; }
};
export const acharGh = (): string | null => acharNoPath('gh') ?? noLugarDeSempre();
const ENTRAR = 'Abra o terminal, use "gh auth login" para entrar na sua conta do GitHub e peça de novo.';

/** O que dá para pedir ao GitHub. Nos testes, é de mentira. */
export interface GitHub {
  /** Onde está o `gh`, para o Git entrar na conta por ele. */
  readonly programa: string;
  /** Um pedido à API. O caminho já vem com a busca: `repos/ana/site/pulls?state=open`. */
  api<T>(caminho: string, sinal: AbortSignal, corpo?: unknown): Promise<T>;
  /** O registro do que um teste escreveu. */
  registro(caminho: string, sinal: AbortSignal): Promise<string>;
}

/**
 * O GitHub pela conta que a pessoa já abriu no `gh`, o programa oficial. Quem guarda o login é ele: aqui nunca se lê senha nem chave.
 */
export class GitHubDoGh implements GitHub {
  constructor(readonly programa: string) {}

  static achar(): GitHub {
    const gh = acharGh();
    if (!gh || /\.cmd$/i.test(gh)) throw new ErroFerramenta(`Para isso eu preciso do GitHub CLI, o programa gratuito do próprio GitHub: cli.github.com. Depois de instalar, use "gh auth login" no terminal para entrar na sua conta.`);
    return new GitHubDoGh(gh);
  }

  private async pedir(args: string[], sinal: AbortSignal, entrada?: string, maximo = 20 * 1024 * 1024): Promise<string> {
    const env = { ...ambienteLimpo(), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
    try { return await rodar(this.programa, ['api', '--hostname', 'github.com', ...args], { env, sinal, prazoMs: 60_000, maximo, ...(entrada === undefined ? {} : { entrada }) }); } catch (e) {
      if (sinal.aborted) throw e;
      const porque = String(e instanceof Error ? e.message : e);
      if (/gh auth login|HTTP 401|Bad credentials/i.test(porque)) throw new ErroFerramenta(`O GitHub CLI ainda não está na sua conta. ${ENTRAR}`);
      if (/SAML|single sign-on/i.test(porque)) throw new ErroFerramenta('Essa organização pede um login próprio. No terminal, use "gh auth refresh" e peça de novo.');
      if (/rate limit/i.test(porque)) throw new ErroFerramenta('O GitHub pediu para esperar: foram pedidos demais em pouco tempo. Tente daqui a alguns minutos.');
      if (/error connecting|dial tcp|no such host|timed? ?out|ETIMEDOUT/i.test(porque)) throw new ErroFerramenta('Não consegui falar com o GitHub agora. Confira a internet.');
      const motivo = porque.slice(Math.max(0, porque.lastIndexOf('gh: '))).replace(/^gh: /, '').replace(/ \(HTTP \d+\)/, '').trim().replace(/\s*\n\s*/g, '. ');
      throw new ErroDoGitHub(Number(/\(HTTP (\d+)\)/.exec(porque)?.[1] ?? 0), motivo.slice(0, 300) || 'erro sem explicação');
    }
  }

  async api<T>(caminho: string, sinal: AbortSignal, corpo?: unknown): Promise<T> {
    return JSON.parse(await this.pedir(corpo === undefined ? [caminho] : ['--method', 'POST', '--input', '-', caminho], sinal, corpo === undefined ? undefined : JSON.stringify(corpo))) as T;
  }
  registro(caminho: string, sinal: AbortSignal): Promise<string> { return this.pedir([caminho], sinal, undefined, 80 * 1024 * 1024); }
}

export class ErroDoGitHub extends ErroFerramenta {
  constructor(readonly codigo: number, readonly motivo: string) {
    super(codigo === 404 ? 'O GitHub não achou isso, ou a sua conta do "gh" não tem acesso.' : codigo === 403 ? `A sua conta do "gh" não tem permissão para isso: ${motivo}` : `O GitHub recusou: ${motivo}`);
  }
}
