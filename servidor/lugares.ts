import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, parse, relative, sep } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { normalizar } from '../nucleo/texto';
import type { Config } from '../nucleo/tipos';
import { estaDentro, PASTA_DADOS } from './caminhos';
import { powershell } from './processos';

const WINDOWS = process.platform === 'win32';
export const SEGREDO = /^\.env|credential|secret|senha|password|token|id_(?:rsa|ed25519|ecdsa)|\.(?:pem|key|p12|pfx|kdbx)$/i;
/** Uma pasta com um destes nomes é do sistema ou guarda coisas que rodam sozinhas, em qualquer disco. */
const NOMES_FECHADOS = new Set(['$recycle.bin', 'system volume information', '.git', '.ssh', '.gnupg']);
const RESERVADO = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

type Conhecida = 'documentos' | 'desktop' | 'downloads' | 'imagens' | 'videos' | 'musicas';
const APELIDOS: Record<string, Conhecida> = {
  documentos: 'documentos', documents: 'documentos', 'meus documentos': 'documentos', 'area de trabalho': 'desktop', desktop: 'desktop', downloads: 'downloads', download: 'downloads',
  imagens: 'imagens', fotos: 'imagens', pictures: 'imagens', videos: 'videos', musicas: 'musicas', musica: 'musicas', music: 'musicas',
};

export type Acesso = Pick<Config, 'acessoArquivos' | 'pastasBusca'>;

/** Caminho real, mesmo que a ponta ainda não exista. */
async function caminhoReal(p: string): Promise<string> {
  for (let base = p; ; base = dirname(base)) {
    const real = await realpath(base).catch(() => null);
    if (real !== null) return join(real, relative(base, p));
    if (dirname(base) === base) return p;
  }
}

/** Decide onde o assistente pode mexer. Toda ferramenta de arquivos passa por aqui. */
export class Lugares {
  private conhecidas: Record<Conhecida, string>;
  private pronto: Promise<void> | null = null;
  private principais: string[] = [];
  private readonly fechadas: string[];
  private readonly casas: string[];

  constructor(private readonly casa = homedir(), fechadas?: string[], private readonly perguntarAoWindows = WINDOWS) {
    this.conhecidas = { documentos: join(casa, 'Documents'), desktop: join(casa, 'Desktop'), downloads: join(casa, 'Downloads'), imagens: join(casa, 'Pictures'), videos: join(casa, WINDOWS || process.platform === 'linux' ? 'Videos' : 'Movies'), musicas: join(casa, 'Music') };
    this.casas = [casa];
    const e = process.env;
    this.fechadas = fechadas ? [...fechadas] : [
      PASTA_DADOS, join(casa, 'AppData'), join(casa, 'Library'),
      ...(WINDOWS
        ? [e.SystemRoot, e.ProgramFiles, e['ProgramFiles(x86)'], e.ProgramData].filter((x): x is string => Boolean(x))
        : ['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/var', '/private/etc', '/private/var', '/proc', '/sys', '/dev', '/boot', '/root', '/System', '/Library', '/Applications']),
    ];
  }

  /** O OneDrive e a própria pessoa mudam essas pastas de lugar, então quem responde é o Windows. */
  preparar(): Promise<void> {
    return this.pronto ??= (async () => {
      // O pedido é conferido pelo caminho real, então as cercas também precisam do caminho real: elas podem vir por nome curto (RUNNER~1) ou por atalho.
      for (const lista of [this.fechadas, this.casas]) lista.push(...(await Promise.all(lista.map(caminhoReal))));
      if (this.perguntarAoWindows) try {
        const l = JSON.parse(await powershell(`$p=@('MyDocuments','Desktop','MyPictures','MyVideos','MyMusic')|%{[Environment]::GetFolderPath($_)};$p+=(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path;ConvertTo-Json -Compress -InputObject @($p)`)) as string[];
        (['documentos', 'desktop', 'imagens', 'videos', 'musicas', 'downloads'] as const).forEach((n, i) => { if (l[i] && isAbsolute(l[i]!)) this.conhecidas[n] = l[i]!; });
      } catch { /* ficam os lugares de costume */ }
      this.principais = [...Object.values(this.conhecidas), ...(await Promise.all(Object.values(this.conhecidas).map(caminhoReal)))];
    })();
  }

  /** "Documentos/notas.txt", "~/x" ou só "notas.txt" viram um caminho completo. Não toca no disco. */
  absoluto(pedido: string, acesso: Acesso): string {
    const cru = pedido.trim().replace(/^"|"$/g, '');
    if (!cru) throw new ErroFerramenta('Faltou dizer qual arquivo ou pasta.');
    // Só olhar um caminho de rede já conecta no outro computador.
    if (/^[\\/]{2}/.test(cru)) throw new ErroFerramenta('Não mexo em pastas de rede.');
    if (/[\u0000-\u001f]/.test(cru)) throw new ErroFerramenta('Esse caminho não é válido.');
    let c = cru;
    if (WINDOWS && /^[a-z]:$/i.test(c)) c += '\\';
    if (WINDOWS && /^[a-z]:[^\\/]/i.test(c)) throw new ErroFerramenta('Diga o caminho completo, com a barra depois do disco.');
    if (!isAbsolute(c)) {
      const [primeiro = '', ...resto] = c.split(/[\\/]+/);
      const apelido = APELIDOS[normalizar(primeiro)];
      if (primeiro === '~') c = join(this.casa, ...resto);
      else if (apelido) c = join(this.conhecidas[apelido], ...resto);
      else c = join(this.base(acesso), c);
    } else if (WINDOWS && /^[\\/]/.test(c)) throw new ErroFerramenta('Diga também o disco, como D:\\pasta.');
    c = normalize(c);
    const limpo = c.length > parse(c).root.length ? c.replace(/[\\/]+$/, '') : c;
    for (const parte of limpo.slice(parse(limpo).root.length).split(sep)) {
      if (WINDOWS && (/[<>:"|?*]/.test(parte) || /[. ]$/.test(parte) || RESERVADO.test(parte))) throw new ErroFerramenta(`"${parte.slice(0, 60)}" não serve como nome no Windows.`);
    }
    return limpo;
  }

  /** Sem pasta no pedido, vai para Documentos, ou para a primeira pasta liberada. */
  private base(acesso: Acesso): string {
    const doc = this.conhecidas.documentos;
    if (acesso.acessoArquivos === 'pc' || acesso.pastasBusca.some((p) => estaDentro(p, doc))) return doc;
    if (!acesso.pastasBusca[0]) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
    return acesso.pastasBusca[0];
  }

  /** Caminho real, já conferido. O arquivo pode não existir ainda: aí vale a pasta mais próxima que existe. */
  async conferir(pedido: string, acesso: Acesso): Promise<{ caminho: string; existe: boolean }> {
    await this.preparar();
    const alvo = this.absoluto(pedido, acesso);
    if (acesso.acessoArquivos === 'pastas') {
      if (!acesso.pastasBusca.length) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
      if (!acesso.pastasBusca.some((p) => estaDentro(p, alvo))) throw new ErroFerramenta('Esse lugar está fora das pastas liberadas.');
    }
    let base = alvo;
    let real: string | null = null;
    while (real === null) {
      try { real = await realpath(base); } catch (e) {
        // Link quebrado ou sem permissão não é a mesma coisa que não existir.
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && (e as NodeJS.ErrnoException).code !== 'ENOTDIR') throw new ErroFerramenta('O sistema não me deixa ver esse lugar.');
        if (dirname(base) === base) throw new ErroFerramenta('Esse disco não existe.');
        base = dirname(base);
      }
    }
    const caminho = join(real, relative(base, alvo));
    if (/^[\\/]{2}/.test(caminho)) throw new ErroFerramenta('Não mexo em pastas de rede.');
    if (acesso.acessoArquivos === 'pastas') {
      const reais = await Promise.all(acesso.pastasBusca.map((p) => realpath(p).catch(() => null)));
      if (!reais.some((p) => p && estaDentro(p, caminho))) throw new ErroFerramenta('Esse lugar está fora das pastas liberadas.');
    }
    if (this.fechado(caminho)) throw new ErroFerramenta('Esse lugar é do sistema ou guarda senhas e perfis, então eu não mexo.');
    return { caminho, existe: base === alvo };
  }

  fechado(caminho: string): boolean {
    if (this.fechadas.some((p) => estaDentro(p, caminho))) return true;
    if (caminho.split(/[\\/]/).some((p) => NOMES_FECHADOS.has(p.toLowerCase()))) return true;
    // Pasta com ponto dentro da casa (.ssh, .claude, .config) guarda configuração e chave.
    return this.casas.some((c) => estaDentro(c, caminho) && relative(c, caminho).startsWith('.'));
  }

  /** O que não pode ser movido, renomeado, copiado inteiro nem apagado, mesmo com confirmação. */
  conferirOrigem(caminho: string): void {
    if (parse(caminho).root === caminho) throw new ErroFerramenta('Não mexo no disco inteiro de uma vez.');
    if ([...this.casas, ...this.fechadas].some((p) => estaDentro(caminho, p))) throw new ErroFerramenta('Essa pasta tem coisas do sistema dentro, então eu não mexo nela inteira.');
    if (this.principais.some((p) => estaDentro(caminho, p))) throw new ErroFerramenta(`${basename(caminho)} é uma pasta principal do computador. Eu mexo no que está dentro dela, não nela.`);
    if (SEGREDO.test(basename(caminho))) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não mexo.');
  }

  /** Onde procurar quando a pessoa libera o PC inteiro: primeiro as pastas do dia a dia, depois o resto. */
  raizes(acesso: Acesso): string[] {
    if (acesso.acessoArquivos === 'pastas') return acesso.pastasBusca;
    return [...new Set([...Object.values(this.conhecidas), this.casa, ...(WINDOWS ? [...'CDEFGH'].map((l) => `${l}:\\`) : [])])];
  }
}
