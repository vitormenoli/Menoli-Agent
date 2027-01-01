import { lstat, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { AsyncLocalStorage } from 'node:async_hooks';
import { basename, dirname, isAbsolute, join, normalize, parse, relative, sep } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { tudoLiberado } from '../nucleo/autonomo';
import { dentroDaPasta, naHora, recusa, type Regra, type VigiaDeCaminhos } from '../nucleo/regras';
import { normalizar } from '../nucleo/texto';
import type { Config } from '../nucleo/tipos';
import { estaDentro as dentro, PASTA_DADOS, PASTAS_DO_APP } from './caminhos';
import { powershell } from './processos';
import { guardaSegredo } from './segredo';

const WINDOWS = process.platform === 'win32';
/** O disco do Mac não liga para maiúsculas, e o acento pode vir escrito de dois jeitos. */
const igual = (c: string) => (process.platform === 'darwin' ? c.normalize('NFC').toLowerCase() : c);
const estaDentro = (pai: string, filho: string): boolean => dentro(igual(pai), igual(filho));
/** Uma pasta com um destes nomes é do sistema ou guarda coisas que rodam sozinhas, em qualquer disco. */
const NOMES_FECHADOS = new Set(['$recycle.bin', 'system volume information', '.git', '.ssh', '.gnupg']);
/** No começo de qualquer disco do Windows, estas pastas são do sistema, mesmo que o Windows em uso esteja em outro. */
const RAIZ_FECHADA = new Set(['windows', 'windows.old', 'program files', 'program files (x86)', 'programdata', 'windowsapps', 'recovery', 'boot', 'perflogs', 'msocache', '$windows.~bt', '$windows.~ws']);
/** Letras que não aparecem e mudam a ordem do nome: "foto\u202egpj.exe" parece "fotoexe.jpg". */
const INVISIVEL = /[\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const RESERVADO = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

type Conhecida = 'documentos' | 'desktop' | 'downloads' | 'imagens' | 'videos' | 'musicas';
const APELIDOS: Record<string, Conhecida> = {
  documentos: 'documentos', documents: 'documentos', 'meus documentos': 'documentos', 'area de trabalho': 'desktop', desktop: 'desktop', downloads: 'downloads', download: 'downloads',
  imagens: 'imagens', fotos: 'imagens', pictures: 'imagens', videos: 'videos', musicas: 'musicas', musica: 'musicas', music: 'musicas',
};

export type Acesso = Pick<Config, 'acessoArquivos' | 'pastasBusca'> & { autonomo?: string };
/** "Permitir tudo" vale no PC inteiro, menos nos lugares fechados. */
export const soPastas = (a: Acesso): boolean => a.acessoArquivos === 'pastas' && !tudoLiberado(a);

/** Caminho real, mesmo que a ponta ainda não exista. */
export async function caminhoReal(p: string): Promise<string> {
  for (let base = p; ; base = dirname(base)) {
    const real = await realpath(base).catch(() => null);
    if (real !== null) return join(real, relative(base, p));
    if (dirname(base) === base) return p;
  }
}

/** A pasta de trabalho do pedido que está rodando: a do projeto, a do terminal ou a do agente. */
const daVez = new AsyncLocalStorage<string>();
export const naPasta = <T>(pasta: string, f: () => Promise<T>): Promise<T> => daVez.run(pasta, f);
export const pastaDaVez = (): string => daVez.getStore() ?? '';

/** As regras de pasta da pessoa, na ação que está rodando. */
const vigiaDaVez = new AsyncLocalStorage<VigiaDeCaminhos | null>();
export const comVigia = <T>(v: VigiaDeCaminhos | null, f: () => Promise<T>): Promise<T> => vigiaDaVez.run(v, f);

/** Decide onde o assistente pode mexer. Toda ferramenta de arquivos passa por aqui. */
export class Lugares {
  private conhecidas: Record<Conhecida, string>;
  private pronto: Promise<void> | null = null;
  private principais: string[] = [];
  private readonly fechadas: string[];
  private readonly casas: string[];
  /** As regras da pessoa. Fora de uma ação, como ao vigiar uma pasta por trás, só o "nunca" vale: não há a quem perguntar. */
  regras: () => readonly Regra[] = () => [];

  constructor(private readonly casa = homedir(), fechadas?: string[], private readonly perguntarAoWindows = WINDOWS) {
    this.conhecidas = { documentos: join(casa, 'Documents'), desktop: join(casa, 'Desktop'), downloads: join(casa, 'Downloads'), imagens: join(casa, 'Pictures'), videos: join(casa, WINDOWS || process.platform === 'linux' ? 'Videos' : 'Movies'), musicas: join(casa, 'Music') };
    this.casas = [casa];
    const e = process.env;
    this.fechadas = fechadas ? [...fechadas] : [
      PASTA_DADOS, ...PASTAS_DO_APP, join(casa, 'AppData'), join(casa, 'Library'),
      ...(WINDOWS
        ? [e.SystemRoot, e.ProgramFiles, e['ProgramFiles(x86)'], e.ProgramData].filter((x): x is string => Boolean(x))
        : ['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/var', '/private/etc', '/private/var', '/proc', '/sys', '/dev', '/boot', '/root', '/opt', '/snap', '/System', '/Library', '/Applications']),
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
      // Os perfis do PowerShell rodam sozinhos quando ele abre.
      for (const p of ['WindowsPowerShell', 'PowerShell'].map((x) => join(this.conhecidas.documentos, x))) this.fechadas.push(p, await caminhoReal(p));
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
    if (INVISIVEL.test(cru)) throw new ErroFerramenta('Esse nome tem letras invisíveis, que podem esconder o tipo do arquivo. Então eu não mexo.');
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

  /** Sem pasta no pedido, vale a pasta de trabalho dele. Sem ela, Documentos, ou a primeira pasta liberada. */
  private base(acesso: Acesso): string {
    const trabalho = pastaDaVez();
    if (trabalho && (!soPastas(acesso) || acesso.pastasBusca.some((p) => estaDentro(p, trabalho)))) return trabalho;
    const doc = this.conhecidas.documentos;
    if (!soPastas(acesso) || acesso.pastasBusca.some((p) => estaDentro(p, doc))) return doc;
    if (!acesso.pastasBusca[0]) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
    return acesso.pastasBusca[0];
  }

  /** Caminho real, já conferido. O arquivo pode não existir ainda: aí vale a pasta mais próxima que existe. */
  async conferir(pedido: string, acesso: Acesso): Promise<{ caminho: string; existe: boolean }> {
    await this.preparar();
    const alvo = this.absoluto(pedido, acesso);
    if (soPastas(acesso)) {
      // Os caminhos que ele devolve são os de verdade. Se a pasta foi liberada por um atalho ou nome curto, o de verdade também vale.
      if (![...acesso.pastasBusca, ...await this.reais(acesso), ...await this.minhas()].some((p) => estaDentro(p, alvo))) throw new ErroFerramenta(acesso.pastasBusca.length ? 'Esse lugar está fora das pastas liberadas.' : 'Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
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
    if (soPastas(acesso)) {
      if (![...await this.reais(acesso), ...await this.minhas()].some((p) => estaDentro(p, caminho))) throw new ErroFerramenta('Esse lugar está fora das pastas liberadas.');
    }
    if (this.doSistema(caminho)) throw new ErroFerramenta('Esse lugar é do sistema ou guarda senhas e perfis, então eu não mexo.');
    await this.passar(caminho);
    return { caminho, existe: base === alvo };
  }

  private async reais(acesso: Acesso): Promise<string[]> {
    return (await Promise.all(acesso.pastasBusca.map((p) => realpath(p).catch(() => null)))).filter((p) => p !== null);
  }

  /** As pastas Menoli, em Imagens, Vídeos e Músicas, onde ele guarda prints, vídeos, imagens prontas e sons: sempre valem, para abrir e editar o que ele acabou de salvar. Se alguém trocou uma delas por um atalho para outro lugar, não vale. */
  private async minhas(): Promise<string[]> {
    return (await Promise.all((await this.deCostume()).filter((l) => ['Imagens', 'Vídeos', 'Músicas'].includes(l.nome)).map(async ({ caminho }) => {
      const real = await realpath(caminho).then((r) => join(r, 'Menoli'), () => null);
      return real !== null && await realpath(real).catch(() => null) === real ? [join(caminho, 'Menoli'), real] : [];
    }))).flat();
  }

  dentro(pai: string, filho: string): boolean { return estaDentro(pai, filho); }

  /** Documentos, Downloads e as outras, com o caminho que valem neste computador. */
  async deCostume(): Promise<Array<{ nome: string; caminho: string }>> {
    await this.preparar();
    const nomes: Record<Conhecida, string> = { documentos: 'Documentos', desktop: 'Área de Trabalho', downloads: 'Downloads', imagens: 'Imagens', videos: 'Vídeos', musicas: 'Músicas' };
    return (Object.keys(nomes) as Conhecida[]).map((c) => ({ nome: nomes[c], caminho: this.conhecidas[c] }));
  }

  /** "projetos" ou "clube menoli", sem caminho: procura nas pastas de costume, na casa e no começo de cada disco. */
  private async peloNome(nome: string, acesso: Acesso = { acessoArquivos: 'pc', pastasBusca: [] }): Promise<string[]> {
    const junto = (t: string) => normalizar(t).replace(/[^a-z0-9]/g, '');
    const quer = junto(nome);
    if (!quer) return [];
    const achadas = await Promise.all(this.raizes(acesso).map(async (r) => {
      const itens = await readdir(r, { withFileTypes: true }).catch(() => []);
      return itens.filter((e) => e.isDirectory() && junto(e.name) === quer).map((e) => join(r, e.name));
    }));
    return [...new Set(achadas.flat())].filter((p) => !this.fechado(p));
  }

  /** Uma pasta que já está liberada, só pelo nome. Com duas iguais, a pessoa escolhe. */
  async pastaPeloNome(nome: string, acesso: Acesso): Promise<string | null> {
    if (/[\\/]/.test(nome)) return null;
    const achadas = (await Promise.all((await this.peloNome(nome, acesso)).map((p) => this.conferir(p, acesso).then((r) => r.caminho, () => null)))).filter((p) => p !== null);
    if (achadas.length > 1) throw new ErroFerramenta(`Achei mais de uma pasta com esse nome: ${achadas.slice(0, 5).join(' e ')}. Diga o caminho completo.`);
    return achadas[0] ?? null;
  }

  /** Uma pasta que a pessoa quer liberar falando. Pelo clique dá para escolher mais; por voz, o disco inteiro não entra. */
  async paraLiberar(pedido: string, agentes: boolean): Promise<string> {
    const pc: Acesso = { acessoArquivos: 'pc', pastasBusca: [] };
    let { caminho, existe } = await this.conferir(pedido, pc);
    if (!existe && !/[\\/]/.test(pedido)) {
      const achadas = await this.peloNome(pedido);
      if (achadas.length > 1) throw new ErroFerramenta(`Achei mais de uma pasta com esse nome: ${achadas.slice(0, 5).join(' e ')}. Diga o caminho completo.`);
      if (achadas[0]) ({ caminho, existe } = await this.conferir(achadas[0], pc));
      else throw new ErroFerramenta(`Não achei a pasta "${pedido}". Diga o caminho completo, como D:\\projetos\\site.`);
    }
    if (!existe) throw new ErroFerramenta(`Não achei a pasta ${caminho}. Diga o caminho completo, como D:\\projetos\\site.`);
    if (!(await lstat(caminho)).isDirectory()) throw new ErroFerramenta('Isso é um arquivo. Eu libero só pastas.');
    if (parse(caminho).root === caminho) throw new ErroFerramenta('O disco inteiro não entra na lista. Escolha uma pasta, ou diga "libera o PC inteiro".');
    // A cerca dos arquivos não vale para o Claude Code nem para o OpenCode, então a pasta deles não pode ter nada fechado dentro.
    if (agentes && [...this.casas, ...this.fechadas].some((p) => estaDentro(caminho, p))) throw new ErroFerramenta('Essa pasta tem coisas do sistema ou senhas dentro. Para os agentes, escolha a pasta de um projeto.');
    if (caminho.length > 500) throw new ErroFerramenta('Esse caminho é comprido demais.');
    return caminho;
  }

  /** "Fotos", "D:\\x" ou "contrato.pdf" de uma regra, no caminho de verdade. Aceita um lugar que já tem regra, e o disco inteiro. */
  async daRegra(dita: string): Promise<string> {
    return comVigia(null, async () => {
      await this.preparar();
      const pc: Acesso = { acessoArquivos: 'pc', pastasBusca: [] };
      if (!/[\\/]/.test(dita)) {
        const achadas = [...new Set(await Promise.all((await this.peloNome(dita)).map(caminhoReal)))];
        if (achadas.length > 1) throw new ErroFerramenta(`Achei mais de uma pasta com esse nome: ${achadas.slice(0, 5).join(' e ')}. Diga a regra com o caminho completo.`);
        if (achadas[0]) return achadas[0];
      }
      const caminho = await caminhoReal(this.absoluto(dita, pc));
      if (caminho.length > 1000) throw new ErroFerramenta('Esse caminho é comprido demais.');
      if (await lstat(caminho).then(() => true, () => false)) return caminho;
      throw new ErroFerramenta(`Não achei "${dita}". Diga a regra com o caminho completo, como "nunca mexa em ${WINDOWS ? 'D:\\Fotos' : '/home/eu/fotos'}".`);
    });
  }

  /** Só diz se está lá. Lugar fechado conta como não estar. */
  async existe(caminho: string): Promise<boolean> {
    await this.preparar();
    return !this.fechado(caminho) && lstat(caminho).then(() => true, () => false);
  }

  /** A regra "nunca" que fecha este lugar agora. */
  private proibida(caminho: string): Regra | undefined {
    return this.regras().find((r) => r.ligada && r.tipo === 'nunca' && r.alvo.pasta && !r.alvo.assunto && (!r.alvo.fazer || r.alvo.fazer === 'ler') && dentroDaPasta(r.alvo.pasta, caminho) && naHora(r.alvo, new Date()));
  }
  private async passar(caminho: string): Promise<void> {
    const vigia = vigiaDaVez.getStore();
    if (vigia) return vigia.passar(caminho);
    const r = vigia === null ? undefined : this.proibida(caminho);
    if (r) throw new ErroFerramenta(recusa(r, false));
  }
  /** Para quem lê uma pasta sem ser por uma ferramenta, como as instruções de um projeto. */
  async livreDeRegra(pasta: string): Promise<boolean> { return !this.proibida(await caminhoReal(pasta)); }

  /** Não aparece nas listas nem nas buscas. */
  fechado(caminho: string): boolean {
    const vigia = vigiaDaVez.getStore();
    return this.doSistema(caminho) || (vigia ? vigia.escondido(caminho) : vigia !== null && this.proibida(caminho) !== undefined);
  }

  private doSistema(caminho: string): boolean {
    if (this.fechadas.some((p) => estaDentro(p, caminho))) return true;
    if (caminho.split(/[\\/]/).some((p) => NOMES_FECHADOS.has(p.toLowerCase()))) return true;
    if (WINDOWS && RAIZ_FECHADA.has(caminho.slice(parse(caminho).root.length).split(/[\\/]/)[0]!.toLowerCase())) return true;
    // Em alguns Linux, o pendrive aparece em /run/media. O resto de /run é do sistema.
    if (process.platform === 'linux' && estaDentro('/run', caminho) && !estaDentro('/run/media', caminho)) return true;
    // Pasta com ponto dentro da casa (.ssh, .claude, .config) guarda configuração e chave.
    return this.casas.some((c) => estaDentro(c, caminho) && relative(c, caminho).startsWith('.'));
  }

  /** Um item que vai sair do lugar, ser copiado ou apagado: confere o lugar, o item e se ele é ele mesmo. */
  async origem(pedido: string, acesso: Acesso): Promise<string> {
    const r = await this.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta(`Não achei "${basename(r.caminho)}" em ${dirname(r.caminho)}.`);
    // O caminho real de um atalho é a pasta para onde ele aponta: apagar um apagaria a outra.
    if ((await lstat(this.absoluto(pedido, acesso))).isSymbolicLink()) throw new ErroFerramenta(`"${basename(this.absoluto(pedido, acesso))}" é um atalho para outro lugar, então eu não mexo nele.`);
    this.conferirOrigem(r.caminho);
    // Mexer na pasta de fora leva junto a que tem regra.
    for (const x of this.regras()) if (x.ligada && x.alvo.pasta && x.alvo.pasta !== r.caminho && dentroDaPasta(r.caminho, x.alvo.pasta)) await this.passar(x.alvo.pasta);
    if (soPastas(acesso)) {
      const liberadas = await Promise.all(acesso.pastasBusca.map(caminhoReal));
      if (liberadas.some((p) => estaDentro(r.caminho, p))) throw new ErroFerramenta(`"${basename(r.caminho)}" é uma pasta que você liberou para mim. Eu mexo no que está dentro dela, não nela.`);
    }
    return r.caminho;
  }

  /** O que não pode ser movido, renomeado, copiado inteiro nem apagado, mesmo com confirmação. */
  conferirOrigem(caminho: string): void {
    if (parse(caminho).root === caminho) throw new ErroFerramenta('Não mexo no disco inteiro de uma vez.');
    if (this.principais.some((p) => estaDentro(caminho, p))) throw new ErroFerramenta(`${basename(caminho)} é uma pasta principal do computador. Eu mexo no que está dentro dela, não nela.`);
    if ([...this.casas, ...this.fechadas].some((p) => estaDentro(caminho, p))) throw new ErroFerramenta('Essa pasta tem coisas do sistema dentro, então eu não mexo nela inteira.');
    if (guardaSegredo(caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não mexo.');
  }

  /** Onde procurar quando a pessoa libera o PC inteiro: primeiro as pastas do dia a dia, depois o resto. */
  raizes(acesso: Acesso): string[] {
    if (soPastas(acesso)) return acesso.pastasBusca;
    return [...new Set([...Object.values(this.conhecidas), this.casa, ...(WINDOWS ? [...'CDEFGH'].map((l) => `${l}:\\`) : [])])];
  }
}
