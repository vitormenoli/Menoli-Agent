import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { limparInvisiveis } from '../nucleo/habilidades';
import { Git } from './git';
import { Mudancas } from './mudancas';
import { guardaSegredo } from './segredo';

const MAX_ARQUIVOS = 200;
/** O Windows não aceita uma linha de comando maior que isto, e os nomes vão nela. */
const MAX_NOMES = 20_000;
const MAX_MENSAGEM = 4000;
const GANCHOS = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit'];

const porque = (e: unknown): string => String((e as { stderr?: string }).stderr || (e instanceof Error ? e.message : e)).trim().split('\n').at(-1)!.slice(0, 300);

/** Um commit pronto para a pessoa conferir. Nada mudou no projeto ainda. */
export class Commit {
  private constructor(private readonly git: Git, readonly mensagem: string, readonly branch: string, readonly arquivos: string[], /** Ainda fora do Git. */ private readonly novos: string[], /** A pessoa já tinha escolhido com o git add. */ readonly preparados: boolean, /** O que o projeto faria em um commit e aqui não acontece. */ readonly avisos: string[]) {}

  /** `escolhidos`: um arquivo por linha, como vieram na lista de mudanças. Vazio usa o que a pessoa já preparou ou, sem isso, recusa. */
  static async preparar(pasta: string, mensagemDita: string, escolhidos: string, sinal: AbortSignal): Promise<Commit> {
    const mensagem = limparInvisiveis(mensagemDita).split('\n').map((l) => l.trimEnd()).join('\n').trim();
    if (!mensagem) throw new ErroFerramenta('Faltou a mensagem do commit.');
    if (mensagem.length > MAX_MENSAGEM) throw new ErroFerramenta('A mensagem do commit ficou comprida demais. Resuma.');
    const g = await Git.abrir(pasta, sinal, undefined, 'não tem onde gravar um commit');
    if (g.temGanchos || g.temFiltros) throw new ErroFerramenta('O Git desse projeto manda rodar programas ao gravar um commit, e eu não rodo. Faça este commit pelo seu terminal.');
    for (const x of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) if (await g.existe(x)) throw new ErroFerramenta('Esse projeto está no meio de uma junção de branches. Termine pelo seu terminal antes.');
    const { mudados, preparados } = await new Mudancas(g).agora();
    if (!mudados.length && !preparados.length) throw new ErroFerramenta('Nada mudou nessa pasta, então não tem o que gravar.');

    const pedidos = [...new Set(escolhidos.split('\n').map((x) => x.trim().replace(/^["'`]|["'`]$/g, '').replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean))];
    const usaPreparados = !pedidos.length;
    if (usaPreparados && !preparados.length) throw new ErroFerramenta('Diga quais arquivos entram, um por linha, com os nomes de ver_mudancas.');
    const arquivos = usaPreparados ? preparados : [];
    const novos: string[] = [];
    for (const nome of pedidos) {
      const x = mudados.find((m) => m.nome === nome);
      if (!x) throw new ErroFerramenta(`"${nome.slice(0, 200)}" não está entre os arquivos que mudaram. Use os nomes de ver_mudancas.`);
      // Sem o nome antigo, o commit ficaria com as duas cópias.
      arquivos.push(x.nome, ...(x.antes ? [x.antes] : []));
      if (x.novo) novos.push(x.nome);
    }
    const segredo = arquivos.find((x) => guardaSegredo(x));
    if (segredo) throw new ErroFerramenta(`${segredo} parece guardar senha ou chave, então eu não ponho em um commit. ${usaPreparados ? 'Tire ele com "git restore --staged" antes.' : 'Faça sem ele.'}`);
    if (!usaPreparados && (arquivos.length > MAX_ARQUIVOS || arquivos.join('').length > MAX_NOMES)) throw new ErroFerramenta('São arquivos demais para uma vez. Prepare com "git add" no seu terminal e peça de novo.');
    if (!await g.chamar(['var', 'GIT_AUTHOR_IDENT']).then(() => true, () => false)) throw new ErroFerramenta('O Git ainda não sabe quem é você. No terminal, use "git config --global user.name" e "git config --global user.email" com os seus dados.');

    const branch = (await g.chamar(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '')).trim();
    const casa = resolve(pasta, (await g.chamar(['rev-parse', '--git-path', 'hooks'])).trim());
    const tem = (await readdir(casa).catch(() => [])).filter((x) => GANCHOS.includes(x));
    const assina = (await g.chamar(['config', '--type=bool', 'commit.gpgSign']).catch(() => '')).trim() === 'true';
    return new Commit(g, mensagem, branch, arquivos, novos, usaPreparados, [
      ...(tem.length ? [`O que este projeto roda sozinho em cada commit (${tem.join(', ')}) não vai rodar.`] : []),
      ...(assina ? ['O commit vai sem a sua assinatura.'] : []),
    ]);
  }

  /** O que a pessoa lê antes do sim. */
  get detalhe(): string {
    const nomes = this.arquivos.map((x) => x.replace(/[\u0000-\u001f\u007f]/g, '?'));
    return [
      this.mensagem,
      `${this.branch ? `Na branch ${this.branch}` : 'Fora de qualquer branch'}, em ${this.git.pasta}`,
      `${this.preparados ? 'Os arquivos que você já tinha preparado' : 'Arquivos'}:\n${nomes.slice(0, 30).join('\n')}${nomes.length > 30 ? `\ne mais ${nomes.length - 30}` : ''}`,
      ...this.avisos,
      'Fica só neste computador: nada é enviado.',
    ].join('\n\n');
  }

  /** Devolve o número curto do commit e como voltar atrás. */
  async gravar(): Promise<{ numero: string; desfazer: () => Promise<string> }> {
    const g = this.git;
    const antes = await g.existe('HEAD') ? (await g.chamar(['rev-parse', 'HEAD'])).trim() : '';
    try {
      if (this.novos.length) await g.mudar(['add', '--intent-to-add', '--', ...this.novos]);
      await g.mudar(['commit', '--quiet', '--no-verify', '-m', this.mensagem, ...(this.preparados ? [] : ['--only', '--', ...this.arquivos])]);
    } catch (e) {
      // O que era novo volta a ficar fora do Git, como estava.
      if (this.novos.length) await g.mudar(['rm', '--cached', '--quiet', '--force', '--ignore-unmatch', '--', ...this.novos]).catch(() => undefined);
      throw new ErroFerramenta(`O Git não gravou o commit: ${porque(e)}`);
    }
    const feito = (await g.chamar(['rev-parse', 'HEAD'])).trim();
    const numero = (await g.chamar(['rev-parse', '--short', 'HEAD'])).trim();
    return { numero, desfazer: async () => {
      const d = await Git.abrir(g.pasta, new AbortController().signal);
      if ((await d.chamar(['rev-parse', 'HEAD']).catch(() => '')).trim() !== feito) throw new ErroFerramenta('Já tem outra coisa depois desse commit, então eu não desfaço.');
      if ((await d.chamar(['branch', '--remotes', '--contains', feito])).trim()) throw new ErroFerramenta('Esse commit já foi enviado, então eu não desfaço.');
      await d.mudar(antes ? ['reset', '--soft', antes] : ['update-ref', '-d', 'HEAD', feito]);
      if (!this.preparados) await d.mudar(antes ? ['reset', '--quiet', '--', ...this.arquivos] : ['rm', '--cached', '--quiet', '--force', '--ignore-unmatch', '--', ...this.arquivos]);
      return 'Desfiz o commit. As mudanças continuam nos arquivos.';
    } };
  }
}
