import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { limparInvisiveis } from '../nucleo/habilidades';
import { Git } from './git';
import type { GitHub } from './github';
import { guardaSegredo } from './segredo';

const MAX_COMMITS = 250;
const MAX_TITULO = 250;
const MAX_CORPO = 30_000;
const SHA = /^[0-9a-f]{40,64}$/;
/** O que o projeto pode mudar no envio sem rodar programa nem trocar o destino. */
const INOFENSIVA = /^(?:credential\.(?:.+\.)?username|http\.(?:.+\.)?(?:postbuffer|version|lowspeedlimit|lowspeedtime))$/i;
const MUDA_O_ENVIO = /^(?:credential\.|http\.|url\.|core\.(?:sshcommand|askpass|gitproxy)$|ssh\.|protocol\.|remote\..+\.(?:pushurl|uploadpack|receivepack|vcs|proxy|mirror)$)/i;
/** Os modelos que vêm vazios de propósito para a pessoa copiar. */
const DE_EXEMPLO = /[._-](?:example|exemplo|sample|template|modelo|dist)$/i;
/** O começo de chaves conhecidas, no jeito que o Git entende. */
const CHAVE = '(-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40}|sk-ant-[A-Za-z0-9_-]{30}|sk-proj-[A-Za-z0-9_-]{30}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{35}|xox[abp]-[0-9A-Za-z-]{20})';

interface Repositorio { full_name: string; default_branch: string; private: boolean; fork: boolean; parent?: Repositorio; permissions?: { push?: boolean }; owner: { login: string } }
interface Aberto { number: number; html_url: string; title: string; base: { ref: string } }

/** "https://github.com/ana/site.git" e "git@github.com:ana/site". Nulo quando não é do GitHub. */
export function doGitHub(endereco: string): string | null {
  const m = /^(?:https:\/\/(?:[^/@\s]+@)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::443)?[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(endereco.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

const porque = (e: unknown): string => String(e instanceof Error ? e.message : e);
function traduzir(e: unknown): ErroFerramenta {
  if (e instanceof ErroFerramenta) return e;
  const t = porque(e);
  if (/non-fast-forward|fetch first|stale info/i.test(t)) return new ErroFerramenta('No GitHub, essa branch tem commits que não estão neste PC. Traga antes, com "git pull", e peça de novo. Eu nunca passo por cima do que está lá.');
  if (/GH013|GH009|secret/i.test(t)) return new ErroFerramenta('O GitHub recusou: ele achou o que parece uma chave ou senha nesses commits. Tire ela do histórico antes.');
  if (/GH006|protected branch|push declined|pre-receive hook declined/i.test(t)) return new ErroFerramenta('O GitHub recusou: essa branch é protegida por uma regra do repositório.');
  if (/could not read Username|Authentication failed|Permission (?:to .+ )?denied|returned error: 40[13]|publickey/i.test(t)) return new ErroFerramenta('O GitHub não aceitou a sua conta neste envio. No terminal, use "gh auth login" e confira se você pode enviar para esse repositório.');
  if (/Could not resolve host|unable to access|Connection (?:timed out|refused)|Operation timed out/i.test(t)) return new ErroFerramenta('Não consegui falar com o GitHub agora. Confira a internet.');
  return new ErroFerramenta(`O Git não conseguiu enviar: ${t.trim().split('\n').at(-1)!.slice(0, 300)}`);
}

/** O projeto no GitHub e a branch em que a pessoa está. */
export class Remoto {
  private constructor(readonly git: Git, readonly gh: GitHub, readonly remoto: string, readonly nome: string, /** Vazio fora de uma branch. */ readonly branch: string) {}

  static async abrir(pasta: string, gh: GitHub, sinal: AbortSignal): Promise<Remoto> {
    const g = await Git.abrir(pasta, sinal, undefined, 'não tem como ter um pull request');
    const config = (await g.chamar(['config', '--show-scope', '--name-only', '--list', '-z'])).split('\0');
    const estranha = config.find((x, i) => i % 2 === 1 && /^(?:local|worktree)$/.test(config[i - 1]!) && MUDA_O_ENVIO.test(x) && !INOFENSIVA.test(x));
    if (estranha) throw new ErroFerramenta(`A configuração do Git deste projeto muda como e para onde ele envia (${estranha.slice(0, 80)}), então eu não uso o GitHub por aqui. Faça pelo seu terminal.`);
    const branch = (await g.chamar(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')).trim();
    const remotos = (await g.chamar(['remote'])).split('\n').map((x) => x.trim()).filter(Boolean);
    const dela = branch ? (await g.chamar(['config', `branch.${branch}.remote`]).catch(() => '')).trim() : '';
    const remoto = remotos.includes(dela) ? dela : remotos.includes('origin') ? 'origin' : remotos.length === 1 ? remotos[0]! : '';
    if (!remoto) throw new ErroFerramenta(remotos.length ? 'Esse projeto tem mais de um endereço para enviar, e nenhum se chama origin. Diga no seu terminal qual é o dele, com "git remote rename".' : 'Esse projeto ainda não está no GitHub. Crie o repositório em github.com/new e ligue ele aqui com "git remote add origin" e o endereço.');
    const enderecos = (await g.chamar(['config', '--get-all', `remote.${remoto}.url`]).catch(() => '')).trim().split('\n');
    if (enderecos.length > 1) throw new ErroFerramenta('Esse projeto envia para mais de um lugar ao mesmo tempo, então eu não uso. Faça pelo seu terminal.');
    const nome = doGitHub(enderecos[0]!) ?? doGitHub(await g.chamar(['remote', 'get-url', '--push', remoto]).catch(() => ''));
    if (!nome) throw new ErroFerramenta('Esse projeto não está no github.com, e por enquanto é só lá que eu abro pull request.');
    return new Remoto(g, gh, remoto, nome, branch);
  }

  repositorio(): Promise<Repositorio> { return this.gh.api<Repositorio>(`repos/${this.nome}`, this.git.sinal); }

  /** O login vem do `gh`, e o que o projeto disser sobre isso não vale. */
  private conta(): string[] {
    const gh = this.gh.programa.replace(/\\/g, '/');
    return gh && !gh.includes("'") ? ['-c', 'credential.https://github.com.helper=', '-c', `credential.https://github.com.helper=!'${gh}' auth git-credential`] : [];
  }
  /** Em que commit cada branch está no GitHub. Não muda nada aqui. */
  async la(nome: string, branches: string[]): Promise<Map<string, string>> {
    const t = await this.git.chamar([...this.conta(), 'ls-remote', `https://github.com/${nome}.git`, ...branches.map((b) => `refs/heads/${b}`)], 60_000).catch((e: unknown) => { throw traduzir(e); });
    return new Map(t.split('\n').map((l) => l.split('\t')).filter((l) => SHA.test(l[0]!) && l[1]?.startsWith('refs/heads/')).map((l) => [l[1]!.slice(11), l[0]!]));
  }
  /** Os commits que faltam aqui para comparar. Nenhuma branch da pessoa muda. */
  async trazer(nome: string, branch: string): Promise<void> {
    await this.git.mudar([...this.conta(), 'fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', `https://github.com/${nome}.git`, `refs/heads/${branch}`]).catch((e: unknown) => { throw traduzir(e); });
  }
  async enviar(sha: string, branch: string): Promise<void> {
    await this.git.mudar([...this.conta(), '-c', 'push.gpgSign=false', 'push', '--quiet', '--no-follow-tags', '--recurse-submodules=no', this.remoto, `${sha}:refs/heads/${branch}`]).catch((e: unknown) => { throw traduzir(e); });
  }
}

export interface PedidoDePr { titulo: string; corpo: string; /** Para qual branch. Vazio é a principal. */ base?: string; /** A branch nova, quando a pessoa está na principal. */ branch?: string; rascunho?: boolean; /** Em uma cópia (fork), o pull request vai para ela mesma, e não para o original. */ noMeu?: boolean }

/** Um pull request pronto para a pessoa conferir. Nada saiu do computador ainda. */
export class Pr {
  private constructor(private readonly r: Remoto, private readonly p: Readonly<PedidoDePr>, private readonly destino: Repositorio, readonly base: string, readonly branch: string, /** O commit que vai. */ readonly sha: string, private readonly nova: boolean, readonly commits: string[], private readonly resumo: string, readonly aberto: Aberto | null, private readonly deOutro: boolean, readonly avisos: string[]) {}

  static async preparar(pasta: string, dito: PedidoDePr, gh: GitHub, sinal: AbortSignal): Promise<Pr> {
    const limpo = (t: string) => limparInvisiveis(t).split('\n').map((l) => l.trimEnd()).join('\n').trim();
    const p = { ...dito, titulo: limpo(dito.titulo).replace(/\s*\n\s*/g, ' '), corpo: limpo(dito.corpo) };
    if (!p.titulo) throw new ErroFerramenta('Faltou o título do pull request.');
    if (p.titulo.length > MAX_TITULO) throw new ErroFerramenta('O título do pull request ficou comprido demais. Resuma.');
    if (p.corpo.length > MAX_CORPO) throw new ErroFerramenta('A descrição do pull request ficou comprida demais. Resuma.');
    const r = await Remoto.abrir(pasta, gh, sinal);
    const g = r.git;
    if (!await g.existe('HEAD')) throw new ErroFerramenta('Esse projeto ainda não tem nenhum commit para enviar.');
    if (!r.branch) throw new ErroFerramenta('Esse projeto está fora de qualquer branch. No terminal, crie uma com "git switch -c" e o nome.');
    if (/filter=lfs/.test(await readFile(join(g.raiz, '.gitattributes'), 'utf8').catch(() => ''))) throw new ErroFerramenta('Esse projeto guarda arquivos grandes com o Git LFS, que precisa enviar eles antes, e eu não faço isso. Use "git push" no seu terminal e peça de novo.');

    const meu = await r.repositorio();
    const destino = meu.fork && meu.parent && !p.noMeu ? meu.parent : meu;
    const deOutro = destino !== meu;
    const base = (p.base ?? '').trim().replace(/^origin\//, '') || destino.default_branch;
    const naPrincipal = r.branch === meu.default_branch || r.branch === base;
    const pedida = (p.branch ?? '').trim();
    if (naPrincipal && !pedida) throw new ErroFerramenta(`Você está na branch ${r.branch}, e um pull request sai de outra. Mande em branch um nome curto para ela, como arruma-login: eu crio a partir daqui.`);
    const branch = naPrincipal ? pedida : r.branch;
    if (!await g.chamar(['check-ref-format', '--branch', branch]).then((x) => x.trim() === branch, () => false) || branch.startsWith('-')) throw new ErroFerramenta(`"${branch.slice(0, 80)}" não serve como nome de branch. Use letras, números e hífen.`);
    if (naPrincipal && await g.existe(`refs/heads/${branch}`)) throw new ErroFerramenta(`Já existe uma branch ${branch} neste projeto. Escolha outro nome.`);

    const sha = (await g.chamar(['rev-parse', 'HEAD'])).trim();
    const la = await r.la(meu.full_name, [...new Set([branch, ...(deOutro ? [] : [base])])]);
    const pontaDaBase = (deOutro ? await r.la(destino.full_name, [base]) : la).get(base);
    if (!pontaDaBase) throw new ErroFerramenta(`Não achei a branch ${base.slice(0, 80)} em ${destino.full_name}.`);
    const jaLa = la.get(branch);
    if (naPrincipal && jaLa) throw new ErroFerramenta(`Já existe uma branch ${branch} no GitHub. Escolha outro nome.`);
    if (!await g.existe(pontaDaBase)) await r.trazer(destino.full_name, base);
    if (jaLa && jaLa !== sha && !(await g.existe(jaLa) && await g.chamar(['merge-base', '--is-ancestor', jaLa, sha]).then(() => true, () => false))) throw new ErroFerramenta(`No GitHub, a branch ${branch} tem commits que não estão neste PC. Traga antes, com "git pull", e peça de novo. Eu nunca passo por cima do que está lá.`);

    const aberto = (await gh.api<Aberto[]>(`repos/${destino.full_name}/pulls?state=open&head=${encodeURIComponent(`${meu.owner.login}:${branch}`)}`, sinal)).find((x) => !p.base || x.base.ref === base) ?? null;
    if (aberto && jaLa === sha) throw new ErroFerramenta(`O pull request #${aberto.number} já está aberto e já tem tudo o que está commitado aqui: ${aberto.html_url}`);
    const desde = aberto && jaLa ? jaLa : pontaDaBase;
    const commits = (await g.chamar(['log', `-${MAX_COMMITS + 1}`, '--no-show-signature', '--format=%h %s', `${desde}..${sha}`])).trim().split('\n').filter(Boolean);
    if (!commits.length) throw new ErroFerramenta(`Esta branch não tem nenhum commit que já não esteja em ${base}. Grave um commit antes.`);
    if (commits.length > MAX_COMMITS) throw new ErroFerramenta('São commits demais para um pull request só. Confira se a branch saiu do lugar certo.');

    // O que vai é o histórico inteiro: um arquivo apagado depois continua lá para quem procurar.
    const sobe = ['--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-renames', `${jaLa ?? pontaDaBase}..${sha}`, ...(jaLa ? [`^${pontaDaBase}`] : [])];
    const nomes = (await g.chamar(['log', '--format=', '--name-only', '--diff-filter=AM', '-z', ...sobe])).split('\0').map((x) => x.trim()).filter(Boolean);
    const segredo = nomes.find((x) => guardaSegredo(x) && !DE_EXEMPLO.test(x));
    if (segredo) throw new ErroFerramenta(`Um dos commits tem ${segredo.slice(0, 200)}, que parece guardar senha ou chave, então eu não envio. Tire ele do histórico ou, se ele pode ir, envie pelo seu terminal.`);
    const comChave = (await g.chamar(['log', '--format=', '--name-only', '--extended-regexp', `-G${CHAVE}`, '-z', ...sobe], 60_000)).split('\0').map((x) => x.trim()).find(Boolean);
    if (comChave) throw new ErroFerramenta(`Um dos commits mexe em uma chave de acesso dentro de ${comChave.slice(0, 200)}, então eu não envio. Tire ela do histórico ou, se for só um exemplo, envie pelo seu terminal.`);

    const resumo = (await g.chamar(['diff', '--no-ext-diff', '--no-textconv', '--shortstat', `${desde}...${sha}`])).trim();
    const n = (o: RegExp) => Number(o.exec(resumo)?.[1] ?? 0);
    const arquivos = n(/(\d+) files? changed/);
    const soltos = (await g.chamar(['status', '--porcelain', '--ignore-submodules=dirty', '-z'])).split('\0').filter((x) => /^.. /.test(x)).length;
    const ganchos = await readdir(resolve(pasta, (await g.chamar(['rev-parse', '--git-path', 'hooks'])).trim())).catch(() => [] as string[]);
    return new Pr(r, p, destino, aberto ? aberto.base.ref : base, branch, sha, naPrincipal, commits, `${arquivos === 1 ? '1 arquivo' : `${arquivos} arquivos`}, +${n(/(\d+) insertions?/)} -${n(/(\d+) deletions?/)}`, aberto, deOutro, [
      ...(soltos ? [`${soltos === 1 ? '1 arquivo ainda está sem commit e fica de fora.' : `${soltos} arquivos ainda estão sem commit e ficam de fora.`}`] : []),
      ...(ganchos.includes('pre-push') || g.temGanchos ? ['O que este projeto confere sozinho antes de cada envio não vai rodar.'] : []),
    ]);
  }

  /** O que a pessoa lê antes do sim. */
  get detalhe(): string {
    const lista = `${this.commits.length === 1 ? '1 commit' : `${this.commits.length} commits`}, ${this.resumo}:\n${this.commits.slice(0, 20).map((x) => x.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 160)).join('\n')}${this.commits.length > 20 ? `\ne mais ${this.commits.length - 20}` : ''}`;
    const quem = this.destino.private ? 'um repositório privado' : 'um repositório público: qualquer pessoa na internet vai poder ver';
    const onde = `${this.destino.full_name}, ${this.deOutro ? `o projeto original, que é de outra conta e é ${quem}` : quem}`;
    if (this.aberto) return [`O pull request #${this.aberto.number} já está aberto: ${this.aberto.title}`, `Vão só os commits novos da branch ${this.branch}, para ${onde}.`, lista, ...this.avisos, 'O título e a descrição que estão lá não mudam.'].join('\n\n');
    return [
      `Da branch ${this.branch}${this.nova ? ', que eu crio agora,' : ''} para a ${this.base}, em ${onde}.${this.p.rascunho ? ' Abre como rascunho.' : ''}`, lista, ...this.avisos,
      // O texto pode ser comprido, e para onde vai não pode ficar escondido embaixo dele.
      `Título: ${this.p.titulo}`, ...(this.p.corpo ? [this.p.corpo] : []),
    ].join('\n\n');
  }

  async abrir(): Promise<{ numero: number; url: string; titulo: string; novo: boolean }> {
    const g = this.r.git;
    await this.r.enviar(this.sha, this.branch);
    // Só depois que foi: se o GitHub recusar, a pessoa continua na branch em que estava.
    if (this.nova) await g.mudar(['switch', '--quiet', '-c', this.branch]).catch(() => undefined);
    if (!(await g.chamar(['config', `branch.${this.branch}.merge`]).catch(() => '')).trim()) await g.mudar(['branch', '--quiet', `--set-upstream-to=${this.r.remoto}/${this.branch}`, this.branch]).catch(() => undefined);
    if (this.aberto) return { numero: this.aberto.number, url: this.aberto.html_url, titulo: this.aberto.title, novo: false };
    const dono = this.r.nome.split('/')[0]!;
    try {
      const x = await this.r.gh.api<Aberto>(`repos/${this.destino.full_name}/pulls`, g.sinal, { title: this.p.titulo, body: this.p.corpo, base: this.base, head: this.deOutro ? `${dono}:${this.branch}` : this.branch, draft: this.p.rascunho === true });
      return { numero: x.number, url: x.html_url, titulo: this.p.titulo, novo: true };
    } catch (e) { throw new ErroFerramenta(`A branch ${this.branch} foi enviada, mas o pull request não abriu. ${porque(e)}`); }
  }
}
