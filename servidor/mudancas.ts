import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { Git } from './git';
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

/** Lê o que mudou em uma pasta com Git, sem mudar nada nela. */
export class Mudancas {
  constructor(private readonly git: Git) {}
  private get pasta(): string { return this.git.pasta; }
  private get sinal(): AbortSignal { return this.git.sinal; }
  private chamar(args: string[]): Promise<string> { return this.git.chamar(args); }

  static async abrir(pasta: string, sinal: AbortSignal, git?: string | null): Promise<Mudancas> { return new Mudancas(await Git.abrir(pasta, sinal, git)); }

  private existe(ref: string): Promise<boolean> { return this.git.existe(ref); }

  /** De onde até onde comparar. Sem o fim, é com os arquivos como estão agora. */
  private async trecho(qual: QualMudanca, outra?: string): Promise<{ entre: string[]; titulo: string }> {
    const temCommit = await this.existe('HEAD');
    if (outra) {
      const ref = `refs/heads/${outra}`;
      if (!temCommit || !await this.existe(ref)) throw new ErroFerramenta(`Não achei a branch "${outra.slice(0, 80)}" nesse projeto.`);
      const comum = (await this.chamar(['merge-base', 'HEAD', ref]).catch(() => '')).trim();
      if (!/^[0-9a-f]{40,64}$/.test(comum)) throw new ErroFerramenta(`A branch "${outra.slice(0, 80)}" não tem nada em comum com a de agora.`);
      return { entre: [comum, ref], titulo: `O que a branch ${outra} tem a mais que a de agora` };
    }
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

  /** O que dá para pôr em um commit, e o que a pessoa já preparou com o git add, no projeto inteiro. */
  async agora(): Promise<{ mudados: Mudado[]; preparados: string[] }> {
    return { mudados: await this.lista((await this.trecho('agora')).entre), preparados: await this.preparados() };
  }
  private async preparados(): Promise<string[]> {
    return (await this.chamar(['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '--diff-filter=ACDMRT', '-z'])).split('\0').filter(Boolean);
  }

  async ver(qual: QualMudanca, so?: string, outra?: string): Promise<{ texto: string; quantos: number }> {
    const { entre, titulo } = await this.trecho(qual, outra);
    const tudo = await this.lista(entre);
    const escondidos = tudo.filter((x) => guardaSegredo(x.nome) || (x.antes !== undefined && guardaSegredo(x.antes)));
    const alvo = so?.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const mudados = tudo.filter((x) => !escondidos.includes(x) && (!alvo || x.nome === alvo || x.nome.endsWith(`/${alvo}`)));
    if (!tudo.length) return { quantos: 0, texto: `${titulo}: nada mudou nessa pasta.` };
    if (!mudados.length) return { quantos: 0, texto: alvo ? `${titulo}: "${alvo}" não mudou. Mudaram: ${tudo.filter((x) => !escondidos.includes(x)).slice(0, 40).map((x) => x.nome).join(', ')}.` : `${titulo}: só mudaram arquivos que parecem guardar senha ou chave, e eu não abro.` };

    const soAgora = qual === 'agora' && !outra && !alvo;
    const preparados = soAgora ? await this.preparados() : [];
    const antigas = soAgora && await this.existe('HEAD') ? (await this.chamar(['log', '-8', '--no-show-signature', '--format=%s'])).trim().split('\n').map((l) => `- ${l.slice(0, 120)}`).join('\n') : '';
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
      ...(preparados.length ? [`Já preparados para o commit: ${preparados.slice(0, 60).map(mostrar).join(', ')}${preparados.length > 60 ? ` e mais ${preparados.length - 60}` : ''}.`] : []),
      ...partes,
      ...(fora.length ? [alvo ? 'Só o começo coube. Para o resto, use ler_arquivo.' : `Não coube tudo. Peça ver_mudancas com arquivo para ver cada um: ${fora.slice(0, 60).join(', ')}${fora.length > 60 ? ` e mais ${fora.length - 60}` : ''}.`] : []),
      ...(escondidos.length ? [`Também ${escondidos.length === 1 ? 'mudou 1 arquivo que parece' : `mudaram ${escondidos.length} arquivos que parecem`} guardar senha ou chave: ${escondidos.slice(0, 10).map((x) => mostrar(x.nome)).join(', ')}. O conteúdo não aparece aqui.`] : []),
      ...(antigas ? [`Os últimos commits, só para ver o jeito de escrever a mensagem:\n${antigas}`] : []),
    ].join('\n\n') };
  }
}
