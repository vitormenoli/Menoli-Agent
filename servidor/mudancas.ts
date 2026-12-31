import { lstat, open, realpath } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharNoPath, ambienteLimpo, rodar } from './processos';
import { guardaSegredo } from './segredo';

export type QualMudanca = 'agora' | 'commit' | 'branch';
const VAZIA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const CABE = 24_000;
const CABE_CADA = 8000;
const MAX_ARQUIVOS = 400;
const MAX_NOVO = 400_000;
/** O que ninguém escreve à mão só ocupa espaço. */
const GERADO = /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|cargo\.lock|poetry\.lock|uv\.lock|gemfile\.lock|go\.sum)$|\.(?:min\.(?:js|css)|map|snap)$|(?:^|\/)(?:dist|build|node_modules|vendor)\//i;
const BASES = ['refs/remotes/origin/HEAD', 'refs/heads/main', 'refs/heads/master', 'refs/remotes/origin/main', 'refs/remotes/origin/master'];
const CONTROLE = /[\u0000-\u001f\u007f]/g;

interface Mudado { nome: string; antes?: string; mais: number | null; menos: number | null; novo?: true }

/**
 * Lê o que mudou em uma pasta com Git, sem mudar nada nela.
 * Um projeto baixado pode trazer no `.git/config` programas para o Git rodar sozinho: aqui nenhum deles roda.
 */
export class Mudancas {
  constructor(private readonly git: string, private readonly pasta: string, private readonly sinal: AbortSignal) {}

  private travas: string[] = [];

  private chamar(args: string[], maximo = 4 * 1024 * 1024): Promise<string> {
    const env = { ...Object.fromEntries(Object.entries(ambienteLimpo()).filter(([k]) => !/^GIT_/i.test(k))), GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C' };
    return rodar(this.git, ['--no-pager', '-C', this.pasta, '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', ...this.travas, ...args], { env, sinal: this.sinal, prazoMs: 15_000, maximo });
  }

  static async abrir(pasta: string, sinal: AbortSignal, git = acharNoPath('git')): Promise<Mudancas> {
    if (!git || /\.cmd$/i.test(git)) throw new ErroFerramenta('Para ver o que mudou eu preciso do Git instalado neste PC. Ele é grátis: git-scm.com.');
    const m = new Mudancas(git, pasta, sinal);
    let raiz: string;
    try { raiz = (await m.chamar(['rev-parse', '--show-toplevel'])).trim(); } catch (e) {
      const porque = String((e as { stderr?: string }).stderr ?? e);
      if (/dubious ownership/.test(porque)) throw new ErroFerramenta('O Git não confia nessa pasta, porque ela é de outra conta deste computador. Quem pode liberar é você, com "git config --global --add safe.directory" e a pasta.');
      throw new ErroFerramenta('Essa pasta não usa Git, então não tem como saber o que mudou. Posso olhar os arquivos que você disser.');
    }
    // A configuração do projeto pode dizer que os arquivos dele ficam em outra pasta.
    const dentro = relative(await realpath(raiz).catch(() => raiz), await realpath(pasta));
    if (!raiz || dentro.startsWith('..') || isAbsolute(dentro)) throw new ErroFerramenta('O Git desse projeto aponta para outra pasta, então eu não olho.');
    const config = (await m.chamar(['config', '--show-scope', '--name-only', '--list', '-z']).catch(() => { throw new ErroFerramenta('O seu Git é antigo demais para eu usar. Atualize em git-scm.com.'); })).split('\0');
    for (let i = 0; i + 1 < config.length; i += 2) {
      const filtro = /^(filter\..+\.)(?:clean|smudge|process)$/i.exec(config[i + 1]!);
      if (!filtro || !/^(?:local|worktree)$/.test(config[i]!)) continue;
      // Com um = no nome, a troca abaixo cairia em outra chave.
      if (filtro[1]!.includes('=')) throw new ErroFerramenta('O Git desse projeto tem uma configuração estranha, então eu não olho.');
      for (const x of ['clean=', 'smudge=', 'process=', 'required=false']) m.travas.push('-c', filtro[1]! + x);
    }
    return m;
  }

  private async existe(ref: string): Promise<boolean> { return this.chamar(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(() => true, () => false); }

  /** De onde até onde comparar. Sem o fim, é com os arquivos como estão agora. */
  private async trecho(qual: QualMudanca): Promise<{ entre: string[]; titulo: string }> {
    const temCommit = await this.existe('HEAD');
    if (qual === 'agora') return { entre: [temCommit ? 'HEAD' : VAZIA], titulo: 'Mudanças ainda sem commit' };
    if (!temCommit) throw new ErroFerramenta('Esse projeto ainda não tem nenhum commit.');
    if (qual === 'commit') {
      const titulo = `Último commit: ${(await this.chamar(['log', '-1', '--no-show-signature', '--format=%h %s'])).trim().slice(0, 200)}`;
      return { entre: [await this.existe('HEAD~1') ? 'HEAD~1' : VAZIA, 'HEAD'], titulo };
    }
    for (const base of BASES) {
      if (!await this.existe(base)) continue;
      const comum = (await this.chamar(['merge-base', base, 'HEAD']).catch(() => '')).trim();
      if (/^[0-9a-f]{40,64}$/.test(comum)) return { entre: [comum], titulo: `O que esta branch mudou desde ${base.replace(/^refs\/(?:heads|remotes)\//, '')}, com o que ainda está sem commit` };
    }
    throw new ErroFerramenta('Não achei a branch principal desse projeto, então não sei com o que comparar.');
  }

  private diff(entre: string[], opcoes: string[], arquivos: string[]): Promise<string> {
    return this.chamar(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=dirty', '--relative', '-M', ...opcoes, ...entre, '--', ...arquivos]);
  }

  private async lista(entre: string[]): Promise<Mudado[]> {
    const saida: Mudado[] = [];
    const partes = (await this.diff(entre, ['--numstat', '-z'], ['.'])).split('\0');
    for (let i = 0; i < partes.length; i++) {
      const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(partes[i]!);
      if (!m) continue;
      const conta = (x: string) => (x === '-' ? null : Number(x));
      const trocou = m[3] === '';
      saida.push({ mais: conta(m[1]!), menos: conta(m[2]!), ...(trocou ? { antes: partes[i + 1]!, nome: partes[i + 2]! } : { nome: m[3]! }) });
      if (trocou) i += 2;
    }
    if (entre.length > 1) return saida;
    const novos = (await this.chamar(['ls-files', '--others', '--exclude-standard', '-z', '--', '.'])).split('\0').filter(Boolean);
    return [...saida, ...novos.map((nome): Mudado => ({ nome, mais: null, menos: null, novo: true }))];
  }

  /** Um arquivo que o Git ainda não conhece entra inteiro, com um + em cada linha. */
  private async conteudoNovo(nome: string): Promise<string> {
    const caminho = join(this.pasta, nome);
    const s = await lstat(caminho).catch(() => null);
    if (!s?.isFile()) return '(não é um arquivo comum)';
    if (s.size > MAX_NOVO) return '(grande demais para mostrar)';
    const f = await open(caminho, 'r');
    try {
      const b = await f.readFile();
      return b.subarray(0, 8000).includes(0) ? '(não é texto)' : b.toString('utf8').replace(/\r?\n$/, '').split(/\r?\n/).map((l) => `+${l}`).join('\n');
    } finally { await f.close(); }
  }

  async ver(qual: QualMudanca, so?: string): Promise<{ texto: string; quantos: number }> {
    const { entre, titulo } = await this.trecho(qual);
    const tudo = await this.lista(entre);
    const escondidos = tudo.filter((x) => guardaSegredo(x.nome) || (x.antes !== undefined && guardaSegredo(x.antes)));
    const alvo = so?.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const mudados = tudo.filter((x) => !escondidos.includes(x) && (!alvo || x.nome === alvo || x.nome.endsWith(`/${alvo}`)));
    if (!tudo.length) return { quantos: 0, texto: `${titulo}: nada mudou nessa pasta.` };
    if (!mudados.length) return { quantos: 0, texto: alvo ? `${titulo}: "${alvo}" não mudou. Mudaram: ${tudo.filter((x) => !escondidos.includes(x)).slice(0, 40).map((x) => x.nome).join(', ')}.` : `${titulo}: só mudaram arquivos que parecem guardar senha ou chave, e eu não abro.` };

    const mostrar = (n: string) => n.replace(CONTROLE, '?');
    const linha = (x: Mudado) => `${x.novo ? 'novo' : x.mais === null ? 'não é texto' : `+${x.mais} -${x.menos}`}  ${x.antes ? `${mostrar(x.antes)} => ` : ''}${mostrar(x.nome)}`;
    const partes: string[] = [];
    const fora: string[] = [];
    let sobra = CABE;
    for (const x of mudados) {
      if (!alvo && GERADO.test(x.nome)) continue;
      if (sobra < 400 || this.sinal.aborted) { fora.push(x.nome); continue; }
      const cru = x.novo ? await this.conteudoNovo(x.nome) : (await this.diff(entre, ['-D'], x.antes ? [x.antes, x.nome] : [x.nome])).replace(/^diff --git [^\n]*\n(?:index [^\n]*\n)?/, '').trimEnd();
      const cabe = Math.min(sobra, alvo ? CABE : CABE_CADA);
      const corte = cru.length > cabe ? cru.lastIndexOf('\n', cabe) : -1;
      const texto = cru.length <= cabe ? cru : cru.slice(0, corte > 0 ? corte : cabe);
      if (texto.length < cru.length) fora.push(`${x.nome} (só o começo veio)`);
      partes.push(`=== ${mostrar(x.nome)}${x.novo ? ' (arquivo novo)' : ''}\n${texto}`);
      sobra -= texto.length;
    }
    return { quantos: mudados.length, texto: [
      `${titulo}, em ${this.pasta}:`,
      mudados.slice(0, MAX_ARQUIVOS).map(linha).join('\n') + (mudados.length > MAX_ARQUIVOS ? `\ne mais ${mudados.length - MAX_ARQUIVOS}` : ''),
      ...partes,
      ...(fora.length ? [alvo ? 'Só o começo coube. Para o resto, use ler_arquivo.' : `Não coube tudo. Peça ver_mudancas com arquivo para ver cada um: ${fora.slice(0, 60).join(', ')}${fora.length > 60 ? ` e mais ${fora.length - 60}` : ''}.`] : []),
      ...(escondidos.length ? [`Também ${escondidos.length === 1 ? 'mudou 1 arquivo que parece' : `mudaram ${escondidos.length} arquivos que parecem`} guardar senha ou chave: ${escondidos.slice(0, 10).map((x) => mostrar(x.nome)).join(', ')}. O conteúdo não aparece aqui.`] : []),
    ].join('\n\n') };
  }
}
