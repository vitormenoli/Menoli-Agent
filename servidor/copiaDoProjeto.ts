import { mkdir, readdir, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { CopiaDoProjeto } from '../nucleo/agentes';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { normalizar } from '../nucleo/texto';
import { Git } from './git';
import { guardaSegredo } from './segredo';

/** Dentro do projeto, para os programas da cópia acharem o `node_modules` dele, e para valer a mesma pasta liberada. */
const ONDE = ['.menoli', 'copias'] as const;
/** Mais do que isso não é trabalho do agente: é algo que ele instalou, em um projeto que não manda o Git ignorar. */
const MUITOS = 3000;

/** As cópias que já foram gravadas, mas que um programa não deixou apagar. Saem na próxima vez. */
const SOBRAS = '.sobras';
const apagarPasta = (raiz: string): Promise<void> => rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/** Uma cópia do projeto para cada agente, com a branch dela. Dois agentes no mesmo projeto não mexem no mesmo arquivo. */
export class CopiasDoProjeto {
  /** O Git trava se duas cópias nascem ao mesmo tempo no mesmo projeto. */
  private vez: Promise<unknown> = Promise.resolve();
  private readonly parar = new AbortController();

  constructor(private readonly git?: string, private readonly apagar: (raiz: string) => Promise<void> = apagarPasta) {}

  criar(pasta: string, nome: string): Promise<CopiaDoProjeto> { return this.naVez(() => this.fazer(pasta, nome)); }
  private naVez<T>(f: () => Promise<T>): Promise<T> {
    const r = this.vez.then(f);
    this.vez = r.catch(() => undefined);
    return r;
  }
  private abrir(pasta: string): Promise<Git> { return Git.abrir(pasta, this.parar.signal, this.git, 'não dá para fazer uma cópia separada. Mande sem a cópia'); }

  private async fazer(pasta: string, nome: string): Promise<CopiaDoProjeto> {
    const g = await this.abrir(pasta);
    if (g.temGanchos) throw new ErroFerramenta('O Git desse projeto manda rodar programas sozinho, então eu não faço a cópia. Mande sem a cópia.');
    if (!await g.existe('HEAD')) throw new ErroFerramenta('Esse projeto ainda não tem nenhum commit, então não dá para fazer a cópia. Mande sem a cópia.');
    const base = (await g.chamar(['rev-parse', 'HEAD'])).trim();
    const casa = join(g.raiz, ...ONDE);
    await mkdir(casa, { recursive: true });
    // Um atalho no lugar de `.menoli` levaria a cópia para outra pasta.
    if (await realpath(casa) !== casa) throw new ErroFerramenta('A pasta .menoli desse projeto aponta para outro lugar, então eu não faço a cópia.');
    await writeFile(join(casa, '.gitignore'), '*\n');
    await this.varrer(casa);
    const curto = normalizar(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'agente';
    const prefixo = await g.existe('refs/heads/menoli') ? 'menoli-' : 'menoli/';
    const usados = new Set(await readdir(casa));
    let n = 1;
    while (usados.has(`${curto}-${n}`) || await g.existe(`refs/heads/${prefixo}${curto}-${n}`)) n++;
    const branch = `${prefixo}${curto}-${n}`, raiz = join(casa, `${curto}-${n}`);
    try { await g.mudar(['worktree', 'add', '--quiet', '-b', branch, raiz, base]); } catch (e) {
      await this.tirar(g, raiz, branch);
      throw new ErroFerramenta(`O Git não conseguiu fazer a cópia: ${String((e as { stderr?: string }).stderr ?? e).trim().split('\n').at(-1)!.slice(0, 300)}`);
    }
    const fora = (await g.chamar(['-C', g.raiz, 'status', '--porcelain', '-z'])).split('\0').filter(Boolean).length;
    const dentro = g.dentro ? join(raiz, g.dentro) : raiz;
    // A pasta pode ainda não estar em nenhum commit.
    await mkdir(dentro, { recursive: true });
    return { pasta: dentro, raiz, original: g.raiz, branch, semCommit: fora, guardar: (titulo) => this.naVez(() => this.guardar(g, raiz, branch, base, titulo)) };
  }

  /** O que o agente mudou vira um commit na branch dele, e a cópia sai do disco. Devolve o que dizer no relatório. */
  private async guardar(dono: Git, raiz: string, branch: string, base: string, titulo: string): Promise<string> {
    const onde = `A cópia ficou em ${raiz}, e a sua pasta não mudou.`;
    try {
      const g = await this.abrir(raiz);
      if (g.raiz !== raiz || g.temGanchos) return onde;
      // Ele pode ter trocado de branch no meio, e aí os commits não estão nesta.
      if ((await g.chamar(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')).trim() !== branch) return `${onde} Ele trocou de branch lá dentro, então eu não mexi em mais nada.`;
      await g.mudar(['add', '--all']);
      const novos = (await g.chamar(['diff', '--cached', '--name-only', '--no-ext-diff', '-z'])).split('\0').filter(Boolean);
      if (novos.length > MUITOS) return `${onde} São ${novos.length} arquivos novos, e isso parece algo instalado, então eu não gravei.`;
      const segredos = novos.filter((x) => guardaSegredo(x));
      if (segredos.length) await g.mudar(['reset', '--quiet', '--', ...segredos]);
      if (novos.length > segredos.length) {
        const quem = await g.chamar(['config', 'user.email']).then((x) => Boolean(x.trim()), () => false);
        await g.mudar([...(quem ? [] : ['-c', 'user.name=Menoli', '-c', 'user.email=menoli@localhost']), 'commit', '--quiet', '--no-verify', '-m', titulo]);
      }
      const mudou = (await g.chamar(['diff', '--name-only', '--no-ext-diff', '-z', base, 'HEAD'])).split('\0').filter(Boolean).length;
      if (segredos.length) return `${onde} O que ele mudou está na branch ${branch}, menos ${segredos.slice(0, 5).join(', ')}, que parece guardar senha.`;
      const saiu = await this.tirar(dono, raiz, mudou ? '' : branch);
      const sobrou = saiu ? '' : ` A cópia ainda está em ${raiz}, porque algum programa está usando ela.`;
      if (!mudou) return `Ele não mudou nenhum arquivo.${sobrou}`;
      return `A sua pasta não mudou: ${mudou === 1 ? '1 arquivo mudado está' : `${mudou} arquivos mudados estão`} na branch \`${branch}\`. Para trazer, diga "junta a branch ${branch}".${sobrou}`;
    } catch (e) {
      return `${onde} Não consegui gravar o commit: ${String((e as { stderr?: string }).stderr || (e instanceof Error ? e.message : e)).trim().split('\n').at(-1)!.slice(0, 200)}`;
    }
  }

  private async tirar(g: Git, raiz: string, branch: string): Promise<boolean> {
    const casa = join(g.raiz, ...ONDE);
    const saiu = await this.apagar(raiz).then(() => true, () => false);
    await this.varrer(casa, saiu ? '' : basename(raiz));
    await g.mudar(['worktree', 'prune']).catch(() => undefined);
    if (branch && saiu) await g.mudar(['branch', '-D', '--quiet', branch]).catch(() => undefined);
    if ((await readdir(casa).catch(() => [''])).every((x) => x === '.gitignore')) await rm(casa, { recursive: true, force: true }).then(() => rmdir(join(g.raiz, ONDE[0]))).catch(() => undefined);
    return saiu;
  }

  /** Só apaga o que está na lista: são pastas que já deviam ter saído. */
  private async varrer(casa: string, mais = ''): Promise<void> {
    const lista = join(casa, SOBRAS);
    const antes = (await readFile(lista, 'utf8').catch(() => '')).split('\n').filter((x) => /^[a-z0-9-]+-\d+$/.test(x) && x !== mais);
    const ficam = mais ? [mais] : [];
    for (const x of antes) await this.apagar(join(casa, x)).catch(() => ficam.push(x));
    if (ficam.length) await writeFile(lista, ficam.join('\n')).catch(() => undefined);
    else if (antes.length) await rm(lista, { force: true }).catch(() => undefined);
  }
}
