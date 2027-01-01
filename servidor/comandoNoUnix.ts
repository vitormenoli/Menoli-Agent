import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { gravarSeguro } from './arquivoSeguro';
import { rodar } from './processos';

const MARCA = '# Feito pelo Menoli. Para tirar, desligue "Usar o comando menoli" em Configurações.';
const aspas = (t: string): string => `'${t.replace(/'/g, `'\\''`)}'`;

const roteiro = (programa: string, cli: string, dados: string): string => `#!/bin/sh
${MARCA}
# No Linux, o aplicativo mora em uma pasta que só existe enquanto ele está aberto.
if [ ! -x ${aspas(programa)} ]; then echo 'O Menoli não está aberto. Abra o aplicativo e tente de novo.' >&2; exit 1; fi
MENOLI_DADOS=${aspas(dados)} ELECTRON_RUN_AS_NODE=1 exec ${aspas(programa)} ${aspas(cli)} "$@"
`;

/** O que a pessoa cola no terminal quando a pasta ainda não está no PATH dela. O arquivo é dela, então quem muda é ela. */
export const comoPorNoPath = (shell: string, mac: boolean): string => {
  const nome = basename(shell);
  if (nome === 'fish') return 'fish_add_path ~/.local/bin';
  return `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ${nome === 'zsh' ? '~/.zshrc' : mac ? '~/.bash_profile' : '~/.bashrc'}`;
};

/** O comando `menoli` no Mac e no Linux: um arquivo pequeno em ~/.local/bin, que chama o aplicativo que está aberto. */
export class ComandoNoUnix {
  private readonly pasta: string;
  private readonly arquivo: string;
  private readonly texto: string;
  readonly existe = true;
  ligado = false;
  /** O que falta a pessoa rodar para o terminal achar o comando. Vazio quando já acha. */
  falta = '';

  constructor(private readonly o: { pastaDados: string; programa: string; cli: string; /** Trocados nos testes. */ casa?: string; shell?: string; mac?: boolean }) {
    this.pasta = join(o.casa ?? homedir(), '.local', 'bin');
    this.arquivo = join(this.pasta, 'menoli');
    this.texto = roteiro(o.programa, o.cli, o.pastaDados);
    this.ligado = this.atual()?.includes(`MENOLI_DADOS=${aspas(o.pastaDados)} `) ?? false;
  }

  /** O arquivo que está lá, quando é nosso. */
  private atual(): string | null {
    try { const t = readFileSync(this.arquivo, 'utf8'); return t.includes(MARCA) ? t : null; } catch { return null; }
  }

  /** O aplicativo pode ter mudado de pasta desde a última vez, então o comando passa a apontar para este. */
  ajustar(): void { if (this.ligado && this.atual() !== this.texto) this.gravar(); }

  private gravar(): void {
    mkdirSync(this.pasta, { recursive: true });
    gravarSeguro(this.arquivo, this.texto);
    chmodSync(this.arquivo, 0o755);
  }

  async mudar(ligar: boolean): Promise<void> {
    if (existsSync(this.arquivo) && !this.atual()) throw new ErroFerramenta(`Já existe outro programa em ${this.arquivo}, e eu não mexi nele.`);
    if (ligar) this.gravar(); else rmSync(this.arquivo, { force: true });
    this.ligado = ligar;
    this.falta = ligar && !(await this.achado()) ? comoPorNoPath(this.shell, this.mac) : '';
  }

  private get shell(): string { const s = this.o.shell ?? process.env.SHELL; return s?.startsWith('/') ? s : '/bin/sh'; }
  private get mac(): boolean { return this.o.mac ?? process.platform === 'darwin'; }

  /** Pergunta ao terminal da pessoa, porque o PATH de um aplicativo de janela é outro. */
  private async achado(): Promise<boolean> {
    try {
      const veio = await rodar(this.shell, [this.mac ? '-ilc' : '-ic', `echo "MENOLI:$(command -v menoli)"`], { prazoMs: 6000 });
      return /MENOLI:(.*)/.exec(veio)?.[1]?.trim() === this.arquivo;
    } catch { return false; }
  }
}
