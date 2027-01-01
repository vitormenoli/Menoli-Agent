import { limparPontas, normalizar } from './texto';

const REPOSITORIO = 'vitormenoli/Menoli-Agent';
/** Só pergunta qual é a última versão. Nada da pessoa vai junto. */
export const ULTIMA_VERSAO = `https://api.github.com/repos/${REPOSITORIO}/releases/latest`;
const PAGINA = `https://github.com/${REPOSITORIO}/releases`;
/** Uma versão de teste ("0.5.0-b") não tem página própria. */
export const paginaDa = (versao: string): string => (/^\d+\.\d+\.\d+$/.test(versao) ? `${PAGINA}/tag/v${versao}` : PAGINA);
const DE_TANTO_EM_TANTO_MS = 12 * 3600_000;
const DEPOIS_DE_FALHAR_MS = 3600_000;
const MAX_NOVIDADES = 5;

export type Sistema = 'windows' | 'mac' | 'linux' | 'android' | 'iphone';
/** Os nomes que o `versao.yml` publica. No iPhone, a instalação tem passos, então vale a página. */
const ARQUIVO: Partial<Record<Sistema, string>> = { windows: 'Menoli-Windows.exe', mac: 'Menoli-macOS.dmg', linux: 'Menoli-Linux.AppImage', android: 'Menoli-Android.apk' };
export const sistemaDo = (plataforma: string): Sistema => (plataforma === 'win32' ? 'windows' : plataforma === 'darwin' ? 'mac' : 'linux');

export interface VersaoNova {
  versao: string;
  /** O que mudou, com os arquivos. */
  pagina: string;
  /** O arquivo deste sistema, quando ele foi publicado. */
  baixar?: string;
  /** O tamanho e a conta (SHA-256) que o GitHub publica. Sem isto, eu não instalo: só mostro o link. */
  conferir?: { tamanho: number; sha256: string };
  novidades: string[];
  /** Como está a atualização pelo próprio aplicativo. Sem isto, só dá para baixar pelo navegador. */
  passo?: PassoDaVersao;
}
export type PassoDaVersao = { fase: 'pode' } | { fase: 'baixando'; quanto: number } | { fase: 'pronta'; abre?: true } | { fase: 'falhou'; motivo: string };
/** "reabre" troca o aplicativo e abre de novo. "abre" só abre o instalador, e a pessoa termina. */
export type JeitoDeAtualizar = 'reabre' | 'abre';
/** O maior instalador que faz sentido. Mais que isto não é o nosso. */
const MAIOR = 800_000_000;

const ler = (v: string): { n: number[]; antes: string } | null => {
  const m = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:-([\w.-]{1,40}))?$/.exec(v.trim());
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], antes: m[4] ?? '' } : null;
};

/** "0.5.0" vem depois de "0.4.0" e de "0.5.0-b", que é uma versão de teste dela. */
export function maisNova(nova: string, atual: string): boolean {
  const [a, b] = [ler(nova), ler(atual)];
  if (!a || !b) return false;
  const i = a.n.findIndex((x, k) => x !== b.n[k]);
  return i >= 0 ? a.n[i]! > b.n[i]! : !a.antes && Boolean(b.antes);
}

/** Os endereços são montados aqui, pela etiqueta: a resposta não escolhe para onde a pessoa vai. */
export function lerLancamento(cru: unknown, sistema: Sistema): VersaoNova | null {
  const j = (cru ?? {}) as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; assets?: unknown };
  const etiqueta = typeof j.tag_name === 'string' ? j.tag_name : '';
  if (!/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(etiqueta) || j.draft === true || j.prerelease === true) return null;
  const arquivo = ARQUIVO[sistema];
  const achado = arquivo ? (Array.isArray(j.assets) ? j.assets : []).find((x: { name?: unknown } | null) => x?.name === arquivo) as { size?: unknown; digest?: unknown } | undefined : undefined;
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(typeof achado?.digest === 'string' ? achado.digest : '')?.[1];
  const tamanho = Number(achado?.size);
  const novidades = [...(typeof j.body === 'string' ? j.body.slice(0, 40_000) : '').matchAll(/^- \*\*(.{2,90}?)[.:]?\*\*/gm)].map((m) => m[1]!.replace(/[*_`[\]]/g, '').trim()).slice(0, MAX_NOVIDADES);
  return { versao: etiqueta.slice(1), pagina: `${PAGINA}/tag/${etiqueta}`, ...(achado ? { baixar: `${PAGINA}/download/${etiqueta}/${arquivo}` } : {}), ...(sha256 && tamanho > 0 && tamanho <= MAIOR ? { conferir: { tamanho, sha256 } } : {}), novidades };
}

export interface OpcoesDaVersao {
  atual: string;
  sistema: Sistema;
  ligado(): boolean;
  pegar(url: string, sinal: AbortSignal): Promise<unknown>;
  /** A versão que a pessoa mandou não avisar mais. */
  dispensada(): string | undefined;
  dispensar(versao: string | undefined): void;
  mudou(): void;
  agora?: () => number;
}

/** Olha de vez em quando se saiu uma versão nova. Só avisa: baixar e instalar é com a pessoa. */
export class Versoes {
  private nova: VersaoNova | null = null;
  /** Com o aviso desligado, a faixa só aparece para quem perguntou. */
  private perguntou = false;
  private proxima = 0;
  private olhando: Promise<boolean> | null = null;
  constructor(private readonly o: OpcoesDaVersao) {}

  private agora(): number { return (this.o.agora ?? Date.now)(); }

  /** O que mostrar na tela. Nulo quando não há nada novo ou a pessoa já dispensou. */
  estado(): VersaoNova | null { return (this.o.ligado() || this.perguntou) && this.nova && this.nova.versao !== this.o.dispensada() ? this.nova : null; }

  tique(): void { if (this.o.ligado() && this.agora() >= this.proxima) void this.olhar(); }

  /** Falso quando não deu para olhar. */
  olhar(): Promise<boolean> {
    return this.olhando ??= this.pegar().finally(() => { this.olhando = null; });
  }

  private async pegar(): Promise<boolean> {
    this.proxima = this.agora() + DEPOIS_DE_FALHAR_MS;
    try {
      const v = lerLancamento(await this.o.pegar(ULTIMA_VERSAO, AbortSignal.timeout(15_000)), this.o.sistema);
      this.proxima = this.agora() + DE_TANTO_EM_TANTO_MS;
      const antes = this.nova?.versao;
      this.nova = v && maisNova(v.versao, this.o.atual) ? v : null;
      if (antes !== this.nova?.versao) this.o.mudou();
      return true;
    } catch { return false; }
  }

  dispensar(): void { this.perguntou = false; if (this.nova) { this.o.dispensar(this.nova.versao); this.o.mudou(); } }

  /** "Tem versão nova?" olha na hora, mesmo com o aviso desligado, e traz de volta o que foi dispensado. */
  async perguntar(): Promise<{ atual: string; nova: VersaoNova | null; olhou: boolean }> {
    const olhou = await this.olhar();
    if (!this.perguntou) { this.perguntou = true; if (this.nova) this.o.mudou(); }
    if (this.nova && this.o.dispensada() === this.nova.versao) { this.o.dispensar(undefined); this.o.mudou(); }
    return { atual: this.o.atual, nova: this.nova, olhou };
  }
}

/** O recado do botão "Procurar agora". */
export const contarVersao = (v: Awaited<ReturnType<Versoes['perguntar']>>): { titulo: string; texto: string; tom: 'ok' | 'erro' } => (v.nova
  ? { titulo: `Saiu a versão ${v.nova.versao}`, texto: 'O botão está no alto da tela.', tom: 'ok' }
  : v.olhou ? { titulo: 'Tudo em dia', texto: `A ${v.atual} é a versão mais nova.`, tom: 'ok' } : { titulo: 'Não consegui olhar', texto: 'Confira a sua internet. Se ela estiver boa, o GitHub pediu para esperar: tente daqui a uma hora.', tom: 'erro' });

const QUAL = /^(?:em )?(?:qual|que) (?:e )?(?:a )?(?:sua )?versao(?: (?:e )?(?:a sua|voce (?:esta|ta)(?: usando| rodando)?|(?:e|do) (?:esta|este|esse|voce|menoli|aplicativo|app)|instalada|atual))?$/;
const TEM = /^(?:(?:ja )?(?:tem|saiu|existe|ha)|procura|procure|busca|veja? se (?:tem|saiu)|confere se (?:tem|saiu)|olha se (?:tem|saiu)) (?:por )?(?:alguma |uma |a )?(?:versao nova|nova versao|atualizacao(?: nova)?|versao mais nova|update)(?: sua| do menoli| do aplicativo| do app| pra voce| para voce| disponivel)?$/;
const ATUALIZADO = /^(?:voce (?:esta|ta) (?:atualizad[oa]|na (?:ultima|versao mais nova)(?: versao)?)|(?:se )?atualiz[ae](?:-se)?(?: voce(?: mesmo)?| o menoli| o aplicativo| sozinho)?)$/;
const BAIXA = /^(?:baix[ae]|instal[ae]|quero) (?:a )?(?:versao nova|nova versao|atualizacao|versao mais nova)(?: sua| do menoli| do aplicativo| do app)?$/;

/** "Qual a sua versão?", "tem versão nova?" e "baixa a versão nova". "Atualiza o OBS" é outra coisa. */
export function interpretarVersao(texto: string): { acao: 'ver_versao'; args: { baixar?: 'sim' } } | null {
  const n = normalizar(limparPontas(texto));
  if (BAIXA.test(n)) return { acao: 'ver_versao', args: { baixar: 'sim' } };
  return QUAL.test(n) && n !== 'que versao' && n !== 'qual versao' || TEM.test(n) || (ATUALIZADO.test(n) && !/^atualiz[ae]$/.test(n)) ? { acao: 'ver_versao', args: {} } : null;
}
