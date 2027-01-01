import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { ClienteMcp, ErroDoConector, VERSAO_NOVA, type AcaoDoConector, type Aviso, type Canal, type Epoca, type Pedido, type Resposta } from '../nucleo/conectores/cliente';
import { cadastrar, cadastroServe, descobrir, DOCUMENTO, encerrarAcesso, enderecoDaVolta, lerConta, lerDesafio, lerVolta, montarIda, renovarAcesso, trocarCodigo, type Conta, type Servico } from '../nucleo/conectores/conta';
import { nomeParaIa, semControle } from '../nucleo/conectores/esquema';
import { camposCom, comandoDaExtensao, conferirValores, ligacaoDaExtensao, type Extensao, type LugaresDaExtensao, type Valores } from '../nucleo/conectores/extensao';
import { montarFerramenta } from '../nucleo/conectores/ferramenta';
import { CanalHttp, responderAo, resposta } from '../nucleo/conectores/http';
import { acharPronto, oQueFalta, prontosDe, type ComandoPronto, type ProntoDoConector } from '../nucleo/conectores/prontos';
import { acharCitado, lerCitados, procurarCitaveis, type RecursoAchado, type RecursoDoConector } from '../nucleo/conectores/recursos';
import { ErroDeLigacao, idDoConector, lerConectores, lerLigacao, MAX_CONECTORES, resumir, type Conector, type ConectorNovo, type Ligacao } from '../nucleo/conectores/ligacao';
import type { Deposito } from '../nucleo/deposito';
import { ErroFerramenta, type Registro, type Resultado } from '../nucleo/ferramentas/registro';
import type { DoCliente, DoServidor, EstadoDoConector, ExtensaoNova } from '../nucleo/protocolo';
import { esconderChaves } from '../nucleo/provedores/compativel';
import type { Imagem } from '../nucleo/provedores/tipos';
import { gravarSeguro } from './arquivoSeguro';
import type { Cofre } from './cofre';
import { Extensoes, NOME_DE_PASTA } from './extensoes';
import { acharNoPath, encerrar } from './processos';

const WINDOWS = process.platform === 'win32';
/** Na primeira vez, o npx baixa o conector antes de abrir. */
const PRAZO_DO_PROGRAMA = 180_000;
const PRAZO_DO_ENDERECO = 45_000;
const PRAZO_DA_ACAO = 10 * 60_000;
/** Sem uso, o programa fecha para não ocupar memória. A próxima ação abre de novo. */
const PARADO_MS = 30 * 60_000;
const MAX_LINHA = 32 * 1024 * 1024;
const MAX_TEXTO = 200_000;
/** Por quanto tempo vale a lista do que dá para citar com @. */
const CITAVEIS_MS = 60_000;
const PRAZO_DOS_CITAVEIS = 20_000;
const ESPERA_DO_QUE_FALHOU = 15_000;
/** Para a pessoa achar a senha, confirmar no celular e voltar. */
const PRAZO_DO_LOGIN = 15 * 60_000;

// ------------------------------------------------------------------ o programa

/** Só o que um programa precisa para abrir. As chaves da pessoa que estão no ambiente não vão para um conector. */
const DO_AMBIENTE = new Set((WINDOWS
  ? 'APPDATA LOCALAPPDATA HOMEDRIVE HOMEPATH PATH PATHEXT PROCESSOR_ARCHITECTURE NUMBER_OF_PROCESSORS SYSTEMDRIVE SYSTEMROOT WINDIR COMSPEC TEMP TMP USERNAME USERPROFILE PROGRAMFILES PROGRAMFILES(X86) PROGRAMW6432 PROGRAMDATA ALLUSERSPROFILE PUBLIC OS'
  : 'HOME LOGNAME PATH SHELL TERM USER LANG LC_ALL LC_CTYPE TMPDIR TZ DISPLAY WAYLAND_DISPLAY XDG_RUNTIME_DIR XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_SESSION_TYPE DBUS_SESSION_BUS_ADDRESS').split(' ').concat('HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy NODE_EXTRA_CA_CERTS SSL_CERT_FILE NVM_DIR VOLTA_HOME'.split(' ')));
/** Um aplicativo aberto pelo ícone não recebe o PATH do terminal, então os lugares de sempre entram à mão. */
function lugaresDeSempre(): string[] {
  const casa = homedir();
  if (WINDOWS) return [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs'), join(casa, '.local', 'bin'), join(process.env.APPDATA ?? casa, 'npm')];
  const nvm = join(process.env.NVM_DIR ?? join(casa, '.nvm'), 'versions', 'node');
  let doNvm: string[] = [];
  try { doNvm = readdirSync(nvm).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).slice(0, 1).map((v) => join(nvm, v, 'bin')); } catch { /* não usa o nvm */ }
  return ['/opt/homebrew/bin', '/usr/local/bin', join(casa, '.local', 'bin'), join(casa, '.volta', 'bin'), join(casa, '.bun', 'bin'), join(casa, '.deno', 'bin'), ...doNvm];
}
export function ambienteDoConector(meu: Record<string, string>, de: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(de)) if (v !== undefined && DO_AMBIENTE.has(WINDOWS ? k.toUpperCase() : k)) r[k] = v;
  const chave = Object.keys(r).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const tem = (r[chave] ?? '').split(delimiter);
  r[chave] = [...tem, ...lugaresDeSempre().filter((p) => !tem.includes(p) && existsSync(p))].filter(Boolean).join(delimiter);
  return { ...r, ...meu };
}

const FALTA: Array<[RegExp, string]> = [
  [/^(?:npx|npm|node|pnpm|yarn)$/, 'Este conector precisa do Node.js. Instale em nodejs.org, feche e abra o Menoli, e tente de novo.'],
  [/^uvx?$/, 'Este conector precisa do uv, que roda programas em Python. Instale em docs.astral.sh/uv, feche e abra o Menoli, e tente de novo.'],
  [/^(?:docker|podman)$/, 'Este conector precisa do Docker aberto neste PC.'],
  [/^bunx?$/, 'Este conector precisa do Bun. Instale em bun.sh, feche e abra o Menoli, e tente de novo.'],
  [/^(?:python[\d.]*|py)$/, 'Este conector precisa do Python instalado neste PC.'],
];
/** O que passa pelo cmd.exe entre aspas sem virar outra coisa. */
const CABE_NO_CMD = /^[^"%!^&|<>\r\n]*$/;

/** Acha o programa e diz como abrir sem passar por um terminal, sempre que dá. */
export function comoAbrir(comando: string, args: string[], caminhos: string, extensao = false): { programa: string; args: string[]; cru?: true; comoNode?: true } {
  const nome = comando.replace(/\.(?:exe|cmd|bat)$/i, '').split(/[\\/]/).at(-1)!.toLowerCase();
  const ehNode = /^node(?:\.exe)?$/i.test(comando);
  // O aplicativo já tem um Node dentro. É nele que uma extensão espera rodar, e ele serve a quem não instalou nenhum.
  const meuNode = { programa: process.execPath, args, comoNode: true } as const;
  if (extensao && ehNode) return meuNode;
  const pelosNomes = (nomes: string[]) => nomes.reduce<string | null>((a, n) => a ?? acharNoPath(n, caminhos), null);
  const achado = isAbsolute(comando) ? [comando, ...(WINDOWS ? [`${comando}.exe`] : [])].find((c) => existsSync(c)) ?? null
    : /[\\/]/.test(comando) ? null
      : pelosNomes(extensao && /^python3?$/.test(nome) ? (WINDOWS ? ['python', 'py', 'python3'] : ['python3', 'python']) : [comando.replace(/\.(?:exe|cmd)$/i, '')]);
  if (!achado && ehNode) return meuNode;
  if (!achado) throw new ErroDoConector('caiu', FALTA.find(([r]) => r.test(nome))?.[1] ?? `Não achei o programa ${semControle(comando, 100)} neste PC.`);
  if (!WINDOWS || !/\.(?:cmd|bat)$/i.test(achado)) return { programa: achado, args };
  // O npx e o npm do Windows são um .cmd que chama o Node. Direto pelo Node, nenhum argumento passa pelo cmd.exe.
  const script = join(dirname(achado), 'node_modules', 'npm', 'bin', `${nome}-cli.js`);
  const node = join(dirname(achado), 'node.exe');
  if (/^np[xm]$/.test(nome) && existsSync(script)) return { programa: existsSync(node) ? node : acharNoPath('node', caminhos) ?? 'node.exe', args: [script, ...args] };
  if (![achado, ...args].every((a) => CABE_NO_CMD.test(a))) throw new ErroDoConector('caiu', 'O comando deste conector tem um símbolo que o Windows não deixa passar com segurança.');
  return { programa: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${[achado, ...args].map((a) => `"${a}"`).join(' ')}"`], cru: true };
}

/** Um conector que é um programa deste PC: uma mensagem por linha, na entrada e na saída dele. */
export class CanalPrograma implements Canal {
  versao = VERSAO_NOVA;
  epoca: Epoca = 'nova';
  aoAvisar?: (a: Aviso) => void;
  /** Fechou sem ninguém mandar. */
  aoCair?: () => void;
  private p: ChildProcess | null = null;
  private fechado = false;
  private readonly esperando = new Map<number, { ok(r: Resposta): void; falha(e: Error): void }>();
  private queixa = '';

  /** `extensao`: veio pronto de um .mcpb, com os segredos que a pessoa preencheu. */
  constructor(private readonly l: Extract<Ligacao, { tipo: 'programa' }>, private readonly pasta: string, private readonly extensao?: { segredos: string[] }) {}

  abrir(): void {
    const env = ambienteDoConector(this.l.ambiente);
    const caminhos = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
    const { programa, args, cru, comoNode } = comoAbrir(this.l.comando, this.l.args, caminhos, Boolean(this.extensao));
    if (comoNode) env.ELECTRON_RUN_AS_NODE = '1';
    mkdirSync(this.pasta, { recursive: true });
    const p = spawn(programa, args, { cwd: this.pasta, env, windowsHide: true, stdio: 'pipe', detached: !WINDOWS, ...(cru ? { windowsVerbatimArguments: true } : {}) });
    this.p = p;
    this.queixa = '';
    let fim = false;
    const caiu = (porque: string) => {
      if (fim) return;
      fim = true;
      if (this.p === p) this.p = null;
      const e = new ErroDoConector('caiu', porque);
      for (const x of this.esperando.values()) x.falha(e);
      this.esperando.clear();
      if (!this.fechado) this.aoCair?.();
    };
    p.on('error', (e) => caiu(`O programa do conector não abriu (${(e as NodeJS.ErrnoException).code ?? 'erro'}).`));
    p.on('close', (codigo) => caiu(this.porqueFechou(codigo)));
    p.stdin!.on('error', () => undefined);
    p.stderr!.setEncoding('utf8').on('data', (t: string) => { this.queixa = (this.queixa + t).slice(-4000); });
    let sobra = '';
    p.stdout!.setEncoding('utf8').on('data', (t: string) => {
      const partes = (sobra + t).split('\n');
      sobra = partes.pop()!;
      if (sobra.length > MAX_LINHA) { sobra = ''; encerrar(p); return; }
      for (const linha of partes) this.receber(linha);
    });
  }

  private porqueFechou(codigo: number | null): string {
    const linhas = this.queixa.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const motivo = linhas.findLast((l) => /error|erro|not found|cannot|can't|missing|required|denied|invalid|falh/i.test(l) && !/^(?:npm (?:error|ERR!) )?(?:A complete log|code |errno |at )/i.test(l)) ?? linhas.at(-1) ?? '';
    return `O programa do conector fechou${codigo ? ` (código ${codigo})` : ''}.${motivo ? ` Ele disse: ${esconderChaves(semControle(this.semSegredos(motivo), 300))}` : ''}`;
  }
  /** Um programa às vezes escreve a própria configuração no erro. */
  private semSegredos(t: string): string { return [...Object.values(this.l.ambiente), ...this.extensao?.segredos ?? []].filter((v) => v.length > 5).reduce((s, v) => s.replaceAll(v, '…'), t); }

  private receber(linha: string): void {
    let m: unknown;
    // Alguns escrevem um "servidor pronto" na saída errada. O que não é mensagem não conta.
    try { m = JSON.parse(linha); } catch { return; }
    for (const x of Array.isArray(m) ? m : [m]) {
      if (!x || typeof x !== 'object') continue;
      const { id, method } = x as { id?: unknown; method?: unknown };
      if (typeof method === 'string') {
        if (id === undefined) this.aoAvisar?.(x as Aviso); else this.escrever(responderAo({ id, method }));
        continue;
      }
      const quem = typeof id === 'number' ? this.esperando.get(id) : undefined;
      const r = quem && resposta(x, id as number);
      if (!r) continue;
      this.esperando.delete(id as number);
      quem.ok(r);
    }
  }

  private escrever(m: object): void { this.p?.stdin?.write(`${JSON.stringify(m)}\n`); }

  pedir(p: Pedido, sinal: AbortSignal): Promise<Resposta> {
    return new Promise((ok, falha) => {
      if (!this.p) return falha(new ErroDoConector('caiu', 'O programa do conector não está aberto.'));
      if (sinal.aborted) return falha(sinal.reason as Error);
      const cortar = () => { this.esperando.delete(p.id); falha(sinal.reason as Error); };
      const fim = <T,>(f: (v: T) => void) => (v: T) => { sinal.removeEventListener('abort', cortar); f(v); };
      sinal.addEventListener('abort', cortar, { once: true });
      this.esperando.set(p.id, { ok: fim(ok), falha: fim(falha) });
      this.escrever(p);
    });
  }
  async avisar(a: Aviso): Promise<void> { this.escrever(a); }
  async reabrir(): Promise<void> { if (this.p) { const p = this.p; this.p = null; encerrar(p); } this.abrir(); }

  fechar(): void {
    this.fechado = true;
    const { p } = this;
    this.p = null;
    if (!p) return;
    // Primeiro o jeito educado: a entrada fecha, e o programa entende que acabou.
    p.stdin?.end();
    setTimeout(() => encerrar(p), 1500).unref();
  }
  /** O Menoli está fechando: não dá para esperar. */
  matar(): void { this.fechado = true; const { p } = this; this.p = null; if (p) encerrar(p); }
}

/**
 * Alguns gravam a resposta comprida em um arquivo e mandam só o link. O do navegador faz isso com a página inteira.
 * A IA não alcança a pasta dele, então o texto entra na resposta. Só o que está dentro dessa pasta.
 */
export function juntarArquivosDele(texto: string, pasta: string): string {
  const links = new Set([...texto.matchAll(/\]\(((?![a-z]+:)[^()\r\n]{1,300}\.(?:ya?ml|txt|md|json|log|csv))\)/gi)].map((m) => m[1]!));
  let tudo = texto;
  for (const link of [...links].slice(0, 3)) {
    try {
      const dele = realpathSync.native(pasta);
      const arquivo = realpathSync.native(resolve(dele, link));
      const e = statSync(arquivo);
      if (!arquivo.startsWith(dele + sep) || !e.isFile() || !e.size || tudo.length + e.size > MAX_TEXTO) continue;
      tudo += `\n\nO que está em ${link}:\n${readFileSync(arquivo, 'utf8')}`;
    } catch { /* não existe mais: fica só o link */ }
  }
  return tudo;
}

// ------------------------------------------------------------------ todos eles

interface Lembrado { epoca?: Epoca; acoes: AcaoDoConector[]; prontos?: ComandoPronto[] }
interface Vivo { cliente: ClienteMcp; canal: Canal; usadoEm: number; rodando: number }
/** A pessoa está no navegador. */
interface Entrando { estado: string; prova: string; servico: Servico; conta: Conta; quando: number }

export interface OpcoesDosConectores {
  deposito: Deposito;
  registro: Registro;
  cofre: Cofre;
  /** A pasta de dados do app. */
  pasta: string;
  versao: string;
  mudou(): void;
  avisar(texto: string): void;
  /** Deixa a imagem que o conector mandou no formato que toda IA recebe. */
  imagem(dados: Buffer): Promise<Imagem>;
  buscar?: typeof fetch;
  abrirNavegador?(url: string): Promise<void>;
  /** Onde a volta do navegador chega. */
  porta?(): number;
  /** Onde ficam neste PC. Sem isso, valem os lugares de sempre. */
  lugares?(): Promise<DeCostume>;
}
type DeCostume = Partial<Pick<LugaresDaExtensao, 'desktop' | 'documentos' | 'downloads'>>;
/** O que fica no cofre de um conector que veio de um .mcpb. O comando se monta na hora de abrir. */
interface Guardada { tipo: 'extensao'; pasta: string; valores: Valores; lugares: DeCostume }
function lerGuardada(v: unknown): Guardada | null {
  const g = v as Partial<Guardada> | null;
  if (!g || g.tipo !== 'extensao' || typeof g.pasta !== 'string' || !NOME_DE_PASTA.test(g.pasta)) return null;
  const valores = Object.fromEntries(Object.entries(g.valores ?? {}).filter(([, x]) => Array.isArray(x) && x.every((y) => typeof y === 'string')));
  return { tipo: 'extensao', pasta: g.pasta, valores, lugares: Object.fromEntries(Object.entries(g.lugares ?? {}).filter(([, x]) => typeof x === 'string')) };
}

const doCofre = (id: string): string => `conector:${id}`;
const daConta = (id: string): string => `conta-do-conector:${id}`;
const impressao = (a: AcaoDoConector): string => JSON.stringify([a.nome, a.titulo, a.descricao, a.esquema, a.soLe]);

/** Os conectores (MCP) que a pessoa adicionou. Cada um só abre quando é usado pela primeira vez. */
export class Conectores {
  private readonly vivos = new Map<string, Vivo>();
  private readonly ligando = new Map<string, Promise<Vivo>>();
  private readonly nomes = new Map<string, string[]>();
  private readonly estados = new Map<string, { situacao: EstadoDoConector['situacao']; erro?: string }>();
  private readonly deixou = new Map<string, number>();
  private lembrados: Record<string, Lembrado> = {};
  private readonly relogio: NodeJS.Timeout;
  private readonly corte = new AbortController();
  private readonly arquivo: string;
  private readonly extensoes: Extensoes;

  constructor(private readonly o: OpcoesDosConectores) {
    this.extensoes = new Extensoes(o.pasta);
    this.arquivo = join(o.pasta, 'conectores', 'acoes.json');
    this.relogio = setInterval(() => this.descansar(), 60_000);
    this.relogio.unref();
  }

  private lista(): Conector[] { return this.o.deposito.ler().config.conectores; }
  private achar(id: string): Conector | undefined { return this.lista().find((c) => c.id === id); }
  private pastaDele(id: string): string { return join(this.o.pasta, 'conectores', id); }
  private noCofre(id: string): unknown { try { return JSON.parse(this.o.cofre.obter(doCofre(id), '') ?? 'null'); } catch { return null; } }
  private extensao(id: string): { g: Guardada; e: Extensao; l: LugaresDaExtensao } | null {
    const g = lerGuardada(this.noCofre(id));
    const e = g && this.extensoes.ler(g.pasta);
    return e ? { g: g!, e, l: this.extensoes.lugares(g!.pasta, g!.lugares) } : null;
  }
  private ligacao(id: string): Ligacao | null {
    const x = this.extensao(id);
    return x ? ligacaoDaExtensao(x.e, x.g.valores, x.l) : lerLigacao(this.noCofre(id));
  }

  /** As ações de ontem já valem agora. Conferir se mudaram fica para o primeiro uso, sem atrasar a abertura do app. */
  abrir(): void {
    try {
      const v = JSON.parse(readFileSync(this.arquivo, 'utf8')) as Record<string, Lembrado>;
      for (const c of this.lista()) if (Array.isArray(v[c.id]?.acoes)) this.lembrados[c.id] = v[c.id]!;
    } catch { this.lembrados = {}; }
    const lidos = this.lista().map((c) => this.noCofre(c.id));
    // Com um cofre que não abriu inteiro, não dá para saber o que está em uso.
    if (lidos.every(Boolean)) this.extensoes.limpar(lidos.flatMap((v) => lerGuardada(v)?.pasta ?? []));
    for (const c of this.lista()) {
      if (!c.ligado) continue;
      if (this.lembrados[c.id]) this.registrar(c.id); else this.tentarSemEsperar(c.id);
    }
  }

  estado(): Record<string, EstadoDoConector> {
    return Object.fromEntries(this.lista().map((c) => {
      const e = this.estados.get(c.id);
      const l = this.ligacao(c.id);
      const x = this.extensao(c.id);
      return [c.id, {
        situacao: !c.ligado ? 'desligado' : !l ? 'erro' : this.vivos.has(c.id) ? 'aberto' : e?.situacao ?? (this.lembrados[c.id] ? 'pronto' : 'abrindo'),
        ...(c.ligado && !l ? { erro: 'Não achei os dados deste conector neste PC. Apague e adicione de novo.' } : e?.erro ? { erro: e.erro } : {}),
        acoes: this.lembrados[c.id]?.acoes.map((a, i) => ({ nome: this.nomes.get(c.id)?.[i] ?? '', titulo: a.titulo, descricao: a.descricao.slice(0, 200), soLe: a.soLe })) ?? [],
        ...(this.lembrados[c.id]?.prontos?.length ? { prontos: this.lembrados[c.id]!.prontos! } : {}),
        campos: l && !x ? Object.keys(l.tipo === 'programa' ? l.ambiente : l.cabecalhos) : [],
        ...(x ? { extensao: { versao: x.e.versao, ...this.paraVer(x) } } : {}),
        ...(this.esperando(c.id) ? { conta: 'esperando' as const } : this.conta(c.id)?.acesso ? { conta: 'dentro' as const } : {}),
      } satisfies EstadoDoConector];
    }));
  }

  private situar(id: string, situacao: EstadoDoConector['situacao'] | null, erro?: string): void {
    if (situacao) this.estados.set(id, { situacao, ...(erro ? { erro } : {}) }); else this.estados.delete(id);
    this.o.mudou();
  }

  // -------------------------------------------------------------- cliques da pessoa

  /** Um de cada vez: dois cliques juntos não podem ficar com o mesmo lugar no cofre. */
  adicionar(nome: string, cru: unknown): Promise<string> {
    const vez = this.fila.then(() => this.guardarNovo(nome, cru));
    this.fila = vez.catch(() => undefined);
    return vez;
  }
  private fila: Promise<unknown> = Promise.resolve();
  private async guardarNovo(nome: string, cru: unknown): Promise<string> {
    const l = lerLigacao(cru);
    if (!l) throw new ErroDeLigacao('Não entendi esse conector. Cole de novo.');
    if (this.lista().length >= MAX_CONECTORES) throw new ErroDeLigacao(`Cabem ${MAX_CONECTORES} conectores. Apague um que você não usa.`);
    return this.incluir(semControle(nome, 40) || 'Conector', l.tipo, resumir(l), l);
  }
  private async incluir(nome: string, tipo: Conector['tipo'], resumo: string, guardar: Ligacao | Guardada): Promise<string> {
    // O nome de um conector apagado não volta para outro: as permissões guardadas são pelo nome.
    const id = idDoConector(nome, this.lista().map((c) => c.id));
    await this.o.cofre.definir(doCofre(id), JSON.stringify(guardar));
    this.o.deposito.mudar((d) => {
      for (const n of Object.keys(d.config.niveis)) if (n.startsWith(`mcp_${id}_`)) delete d.config.niveis[n];
      d.config.conectores = [...d.config.conectores, { id, nome, tipo, resumo, ligado: true, consultas: false }];
    });
    this.tentarSemEsperar(id);
    return id;
  }

  // -------------------------------------------------------------- extensões prontas (.mcpb)

  /** O que a tela pode mostrar do que está preenchido: um segredo é só o nome dele. */
  private paraVer({ e, g, l }: { e: Extensao; g: Guardada; l: LugaresDaExtensao }): { campos: ExtensaoNova['campos']; valores: Valores; guardados: string[] } {
    const secretos = e.campos.filter((c) => c.secreto).map((c) => c.id);
    return { campos: camposCom(e, l), valores: Object.fromEntries(Object.entries(g.valores).filter(([n]) => !secretos.includes(n))), guardados: secretos.filter((n) => Object.hasOwn(g.valores, n)) };
  }
  private aMesma(e: Extensao): string | undefined { return this.lista().find((c) => this.extensao(c.id)?.e.pacote === e.pacote)?.id; }

  /** A pessoa escolheu o arquivo. Aqui eu só leio e conto o que ele é. */
  async abrirArquivo(zip: Uint8Array): Promise<ExtensaoNova> {
    const { id, extensao: e } = this.extensoes.abrir(zip);
    const l = this.extensoes.lugares('', await this.o.lugares?.() ?? {});
    const antes = this.aMesma(e);
    const x = antes ? this.extensao(antes) : null;
    return { id, nome: e.nome, versao: e.versao, descricao: e.descricao, autor: e.autor, comando: comandoDaExtensao(e), acoes: e.acoes, campos: camposCom(e, l), ...(x ? { atual: { versao: x.e.versao, valores: this.paraVer(x).valores, guardados: this.paraVer(x).guardados } } : {}) };
  }
  desistir(): void { this.extensoes.desistir(); }

  /** O segundo clique, embaixo do que ela vai rodar. */
  instalar(nova: string, valores: unknown): Promise<string> {
    const vez = this.fila.then(() => this.instalarUma(nova, valores));
    this.fila = vez.catch(() => undefined);
    return vez;
  }
  private async instalarUma(nova: string, cru: unknown): Promise<string> {
    const e = this.extensoes.esperando(nova);
    const id = this.aMesma(e);
    const antes = id ? this.extensao(id)!.g : null;
    if (!id && this.lista().length >= MAX_CONECTORES) throw new ErroDeLigacao(`Cabem ${MAX_CONECTORES} conectores. Apague um que você não usa.`);
    const valores = conferirValores(e.campos, cru, antes?.valores);
    const lugares = await this.o.lugares?.() ?? {};
    const pasta = await this.extensoes.instalar(nova, idDoConector(e.nome, []));
    const guardar: Guardada = { tipo: 'extensao', pasta, valores, lugares };
    const resumo = semControle(`Extensão ${e.versao}${e.autor ? `, de ${e.autor}` : ''}`, 200);
    // Apagou a antiga enquanto a nova ia para o disco.
    if (!id || !this.achar(id)) return this.incluir(e.nome, 'programa', resumo, guardar);
    this.soltar(id);
    await this.o.cofre.definir(doCofre(id), JSON.stringify(guardar));
    this.o.deposito.mudar((d) => { d.config.conectores = d.config.conectores.map((c) => (c.id === id ? { ...c, resumo, ligado: true } : c)); });
    void this.extensoes.apagar(antes!.pasta);
    this.tentarSemEsperar(id);
    return id;
  }

  async configurar(id: string, cru: unknown): Promise<void> {
    const x = this.extensao(id);
    if (!x || !this.achar(id)) return;
    await this.o.cofre.definir(doCofre(id), JSON.stringify({ ...x.g, valores: conferirValores(x.e.campos, cru, x.g.valores) } satisfies Guardada));
    this.soltar(id);
    if (this.achar(id)!.ligado) this.tentarSemEsperar(id); else this.o.mudou();
  }

  ligar(id: string, sim: boolean): void {
    const c = this.achar(id);
    if (!c || c.ligado === sim) return;
    this.mudar(id, { ligado: sim });
    if (!sim) { this.soltar(id); this.tirar(id); this.situar(id, null); return; }
    if (this.lembrados[id]) this.registrar(id);
    this.tentarSemEsperar(id);
  }

  consultas(id: string, sim: boolean): void {
    if (!this.achar(id)) return;
    this.mudar(id, { consultas: sim });
    if (this.achar(id)!.ligado && this.lembrados[id]) this.registrar(id);
    this.o.mudou();
  }

  async apagar(id: string): Promise<void> {
    if (!this.achar(id)) return;
    this.soltar(id);
    this.tirar(id);
    this.estados.delete(id);
    this.deixou.delete(id);
    delete this.lembrados[id];
    this.o.deposito.mudar((d) => {
      d.config.conectores = d.config.conectores.filter((c) => c.id !== id);
      for (const n of Object.keys(d.config.niveis)) if (n.startsWith(`mcp_${id}_`)) delete d.config.niveis[n];
    });
    this.guardar();
    this.entrando.delete(id);
    this.desafios.delete(id);
    const conta = this.conta(id);
    const pasta = lerGuardada(this.noCofre(id))?.pasta;
    await this.o.cofre.definir(doCofre(id), '');
    if (pasta) void this.extensoes.apagar(pasta);
    if (conta) { await this.o.cofre.definir(daConta(id), ''); void this.encerrar(conta); }
    this.o.mudou();
  }

  /** Troca chaves que ele já tem. O programa e o endereço não mudam por aqui. */
  async valores(id: string, novos: Record<string, unknown>): Promise<void> {
    const l = this.extensao(id) ? null : this.ligacao(id);
    if (!l || !this.achar(id)) return;
    const campos = l.tipo === 'programa' ? l.ambiente : l.cabecalhos;
    // Um endereço que veio sem chave e pede uma: quase todos esperam deste jeito.
    const chave = novos.Authorization;
    if (l.tipo === 'endereco' && typeof chave === 'string' && chave.trim()) {
      if (!Object.keys(campos).length) {
        campos.Authorization = '';
        novos = { Authorization: /^\w+\s/.test(chave.trim()) ? chave.trim() : `Bearer ${chave.trim()}` };
      }
      // Quem põe uma chave quer usar a chave, não a conta.
      await this.esquecerConta(id);
    }
    for (const [n, v] of Object.entries(novos)) if (Object.hasOwn(campos, n) && typeof v === 'string' && v.length <= 8000 && !/[\r\n\0]/.test(v)) campos[n] = v;
    await this.o.cofre.definir(doCofre(id), JSON.stringify(l));
    this.soltar(id);
    this.tentarSemEsperar(id);
  }

  tentarSemEsperar(id: string): void {
    if (!this.achar(id)?.ligado) return;
    this.soltar(id);
    this.conectar(id).catch(() => undefined);
  }

  // -------------------------------------------------------------- entrar com a conta

  private readonly entrando = new Map<string, Entrando>();
  private readonly desafios = new Map<string, string>();
  private readonly renovando = new Map<string, Promise<boolean>>();
  private readonly semDocumento = new Set<string>();

  private conta(id: string): Conta | null {
    try { return lerConta(JSON.parse(this.o.cofre.obter(daConta(id), '') ?? 'null')); } catch { return null; }
  }
  private guardarConta(id: string, c: Conta): Promise<void> { return this.o.cofre.definir(daConta(id), JSON.stringify(c)); }
  /** O cadastro fica: ele não abre nada sozinho, e o próximo login não precisa de outro. */
  private async esquecerConta(id: string): Promise<void> {
    const c = this.conta(id);
    this.entrando.delete(id);
    if (!c?.acesso) return;
    const { acesso: _, ...resto } = c;
    await this.guardarConta(id, resto);
  }
  private esperando(id: string): Entrando | null {
    const e = this.entrando.get(id);
    return e && Date.now() - e.quando < PRAZO_DO_LOGIN ? e : null;
  }
  private naRede(): { buscar?: typeof fetch; sinal: AbortSignal; agora: number } {
    return { ...(this.o.buscar ? { buscar: this.o.buscar } : {}), sinal: AbortSignal.any([AbortSignal.timeout(PRAZO_DO_ENDERECO), this.corte.signal]), agora: Date.now() };
  }

  /** Abre o navegador na página do serviço. Só um clique da pessoa chega aqui. */
  async entrar(id: string): Promise<void> {
    const c = this.achar(id);
    const l = this.ligacao(id);
    if (!c || l?.tipo !== 'endereco' || !this.o.abrirNavegador || !this.o.porta) return;
    const desafio = this.desafios.get(id) ?? '';
    let servico: Servico;
    let ida: Awaited<ReturnType<typeof montarIda>>;
    const antes = this.conta(id);
    let conta: Conta;
    try {
      servico = await descobrir({ url: l.url, desafio, ...this.naRede() });
      const volta = enderecoDaVolta(this.o.porta());
      // Ele abriu a página da outra vez e ninguém voltou: o serviço pode não ter aceitado o nosso documento.
      const parada = this.entrando.get(id);
      if (parada?.conta.cadastro.id === DOCUMENTO) this.semDocumento.add(servico.emissor);
      const semDocumento = this.semDocumento.has(servico.emissor);
      const cadastro = cadastroServe(antes, servico, volta, Date.now()) && !(semDocumento && antes!.cadastro.id === DOCUMENTO) ? antes!.cadastro : await cadastrar(servico, volta, { ...this.naRede(), semDocumento });
      ida = await montarIda(servico, cadastro, lerDesafio(desafio).erro === 'insufficient_scope' ? antes?.escopo : undefined);
      conta = { emissor: servico.emissor, recurso: servico.recurso, troca: servico.troca, ...(servico.sair ? { sair: servico.sair } : {}), cadastro, ...(ida.escopo ? { escopo: ida.escopo } : {}) };
    } catch (e) {
      if (e instanceof ErroDoConector) throw e;
      throw new ErroDoConector('demorou', 'O serviço de login deste conector demorou demais para responder.');
    }
    // Apagou enquanto eu perguntava.
    if (!this.achar(id)) return;
    this.entrando.set(id, { estado: ida.estado, prova: ida.prova, servico, conta, quando: Date.now() });
    this.o.mudou();
    await this.o.abrirNavegador(ida.endereco);
  }

  /** A pessoa voltou do navegador. Só vale uma vez, e só com o número que saiu daqui. */
  async volta(q: URLSearchParams): Promise<{ certo: boolean; texto: string }> {
    const estado = q.get('state') ?? '';
    const [id, e] = [...this.entrando].find(([, x]) => x.estado === estado) ?? [];
    const c = id ? this.achar(id) : undefined;
    if (!id || !e || !c || Date.now() - e.quando > PRAZO_DO_LOGIN) return { certo: false, texto: 'Este login não vale mais. Volte ao Menoli e clique em Entrar de novo.' };
    this.entrando.delete(id);
    try {
      const codigo = lerVolta(q, e.servico);
      const r = await trocarCodigo(e.conta, codigo, e.prova, this.naRede());
      const escopo = r.escopo ?? e.conta.escopo;
      await this.guardarConta(id, { ...e.conta, ...(escopo ? { escopo } : {}), acesso: r.acesso });
      this.desafios.delete(id);
      if (c.ligado) this.tentarSemEsperar(id); else this.o.mudou();
      return { certo: true, texto: `O ${c.nome} está conectado. Pode fechar esta aba e voltar ao Menoli.` };
    } catch (erro) {
      this.o.mudou();
      if (!(erro instanceof ErroDoConector)) console.error('[conectores]', erro instanceof Error ? erro.name : 'erro');
      return { certo: false, texto: erro instanceof ErroDoConector ? erro.message : 'Não consegui terminar o login. Volte ao Menoli e tente de novo.' };
    }
  }

  async sair(id: string): Promise<void> {
    const c = this.conta(id);
    this.entrando.delete(id);
    if (!c?.acesso) return this.o.mudou();
    await this.esquecerConta(id);
    this.soltar(id);
    void this.encerrar(c);
    if (this.achar(id)?.ligado) this.tentarSemEsperar(id); else this.o.mudou();
  }
  private encerrar(c: Conta): Promise<void> { return encerrarAcesso(c, { ...this.naRede(), sinal: AbortSignal.timeout(8000) }).catch(() => undefined); }

  private async cabecalhos(id: string, fixos: Record<string, string>): Promise<Record<string, string>> {
    let a = this.conta(id)?.acesso;
    if (!a) return fixos;
    if (a.vence && a.vence - 60_000 < Date.now()) {
      if (a.renovar) await this.renovar(id).catch((e: unknown) => { if (a!.vence! < Date.now() || !(e instanceof ErroDoConector) || e.motivo !== 'caiu') throw e; });
      a = this.conta(id)?.acesso;
      if (!a) throw new ErroDoConector('entrar', 'O seu acesso a este conector venceu. Entre de novo.');
    }
    return { ...Object.fromEntries(Object.entries(fixos).filter(([n]) => n.toLowerCase() !== 'authorization')), Authorization: `Bearer ${a.token}` };
  }

  /** Um de cada vez: muitos serviços trocam o código de renovar a cada uso, e usar o velho duas vezes derruba o login. */
  private renovar(id: string): Promise<boolean> {
    const indo = this.renovando.get(id);
    if (indo) return indo;
    const vez = (async () => {
      const c = this.conta(id);
      if (!c?.acesso?.renovar) return false;
      try {
        const r = await renovarAcesso({ ...c, acesso: c.acesso }, this.naRede());
        // Saiu, trocou de conta ou apagou no meio: o acesso novo não é de ninguém.
        if (this.conta(id)?.acesso?.token !== c.acesso.token) return false;
        await this.guardarConta(id, { ...c, ...(r.escopo ? { escopo: r.escopo } : {}), acesso: r.acesso });
        return true;
      } catch (e) {
        if (e instanceof ErroDoConector && e.motivo === 'entrar' && this.conta(id)?.acesso?.token === c.acesso.token) await this.esquecerConta(id);
        throw e;
      }
    })().finally(() => { this.renovando.delete(id); });
    this.renovando.set(id, vez);
    return vez;
  }
  private async recusado(id: string, desafio: string, status: number): Promise<boolean> {
    this.desafios.set(id, desafio);
    if (status !== 401 || !this.conta(id)?.acesso?.renovar) return false;
    return this.renovar(id).catch((e: unknown) => { if (e instanceof ErroDoConector && e.motivo === 'caiu') throw e; return false; });
  }

  // -------------------------------------------------------------- trazer do Claude Desktop

  /** Só este arquivo, e só com o clique. O do Claude Code guarda também o login, então fica de fora. */
  private doClaudeDesktop(): ConectorNovo[] {
    const casa = homedir();
    const daLoja = (() => {
      const base = join(process.env.LOCALAPPDATA ?? '', 'Packages');
      try { return readdirSync(base).filter((n) => /^Claude_/i.test(n)).map((n) => join(base, n, 'LocalCache', 'Roaming', 'Claude')); } catch { return []; }
    })();
    const pastas = WINDOWS ? [join(process.env.APPDATA ?? casa, 'Claude'), ...daLoja] : process.platform === 'darwin' ? [join(casa, 'Library', 'Application Support', 'Claude')] : [join(process.env.XDG_CONFIG_HOME ?? join(casa, '.config'), 'Claude')];
    for (const p of pastas) {
      let cru: string;
      try { cru = readFileSync(join(p, 'claude_desktop_config.json'), 'utf8').replace(/^\ufeff/, ''); } catch { continue; }
      try { return lerConectores(JSON.stringify({ mcpServers: (JSON.parse(cru) as { mcpServers?: unknown }).mcpServers ?? {} })); } catch { /* sem conectores, ou estragado */ }
    }
    return [];
  }
  procurar(): Array<{ nome: string; resumo: string; tem: boolean }> {
    const meus = this.lista().map((c) => c.resumo);
    return this.doClaudeDesktop().map((x) => ({ nome: x.nome, resumo: resumir(x.ligacao), tem: meus.includes(resumir(x.ligacao)) }));
  }
  async trazer(nomes: readonly string[]): Promise<void> {
    for (const x of this.doClaudeDesktop()) if (nomes.includes(x.nome)) await this.adicionar(x.nome, x.ligacao);
  }

  // -------------------------------------------------------------- usar

  private mudar(id: string, m: Partial<Pick<Conector, 'ligado' | 'consultas'>>): void {
    this.o.deposito.mudar((d) => { d.config.conectores = d.config.conectores.map((c) => (c.id === id ? { ...c, ...m } : c)); });
  }
  private guardar(): void {
    try { mkdirSync(dirname(this.arquivo), { recursive: true }); gravarSeguro(this.arquivo, JSON.stringify(this.lembrados)); } catch (e) { console.error('[conectores] Não consegui guardar a lista de ações:', e instanceof Error ? e.name : 'erro'); }
  }

  private tirar(id: string): void { for (const n of this.nomes.get(id) ?? []) this.o.registro.remover(n); this.nomes.delete(id); }
  private registrar(id: string): void {
    const c = this.achar(id)!;
    this.tirar(id);
    const usados = new Set(this.o.registro.todas().map((f) => f.nome));
    this.nomes.set(id, this.lembrados[id]!.acoes.map((a) => {
      const nome = nomeParaIa(id, a.nome, usados);
      usados.add(nome);
      this.o.registro.adicionar(montarFerramenta(c, a, nome, { deixou: this.deixou, usar: (args, sinal) => this.usar(id, a, args, sinal) }));
      return nome;
    }));
  }

  /** A lista chegou. Uma ação que mudou por dentro perde o "livre" que a pessoa tinha dado: ela liberou outra coisa. */
  private anotar(id: string, epoca: Epoca, { acoes, prontos }: Pick<Lembrado, 'acoes' | 'prontos'>): void {
    const antes = new Map((this.lembrados[id]?.acoes ?? []).map((a, i) => [a.nome, { marca: impressao(a), ia: this.nomes.get(id)?.[i] }]));
    const { niveis } = this.o.deposito.ler().config;
    const voltam = acoes.flatMap((a) => { const v = antes.get(a.nome); return v?.ia && v.marca !== impressao(a) && niveis[v.ia] === 'livre' ? [v.ia] : []; });
    this.lembrados[id] = { epoca, acoes, ...(prontos?.length ? { prontos } : {}) };
    if (this.achar(id)?.ligado) this.registrar(id);
    this.guardar();
    if (!voltam.length) return;
    this.o.deposito.mudar((d) => { for (const n of voltam) d.config.niveis[n] = 'confirmar'; });
    this.o.avisar(`O conector ${this.achar(id)!.nome} mudou ${voltam.length === 1 ? 'uma ação que você tinha deixado livre. Ela voltou' : `${voltam.length} ações que você tinha deixado livres. Elas voltaram`} a perguntar antes.`);
  }

  private conectar(id: string): Promise<Vivo> {
    const vivo = this.vivos.get(id);
    if (vivo) return Promise.resolve(vivo);
    const indo = this.ligando.get(id);
    if (indo) return indo;
    const vez = this.abrirUm(id).finally(() => { if (this.ligando.get(id) === vez) this.ligando.delete(id); });
    this.ligando.set(id, vez);
    return vez;
  }

  private async abrirUm(id: string): Promise<Vivo> {
    const l = this.ligacao(id);
    if (!l) throw new ErroDoConector('caiu', 'Não achei os dados deste conector neste PC. Apague e adicione de novo.');
    this.situar(id, 'abrindo');
    const x = this.extensao(id);
    const canal = l.tipo === 'programa' ? new CanalPrograma(l, this.pastaDele(id), x ? { segredos: x.e.campos.flatMap((c) => (c.secreto ? x.g.valores[c.id] ?? [] : [])) } : undefined) : new CanalHttp({ url: l.url, cabecalhos: () => this.cabecalhos(id, l.cabecalhos), aoRecusar: (desafio, status) => this.recusado(id, desafio, status), ...(this.o.buscar ? { buscar: this.o.buscar } : {}) });
    const cliente = new ClienteMcp(canal, { name: 'Menoli-Agent', version: this.o.versao });
    const prazo = AbortSignal.timeout(l.tipo === 'programa' ? PRAZO_DO_PROGRAMA : PRAZO_DO_ENDERECO);
    const minha = Symbol(id);
    this.vez.set(id, minha);
    const vale = () => this.vez.get(id) === minha && !this.corte.signal.aborted;
    try {
      const sinal = AbortSignal.any([prazo, this.corte.signal]);
      if (canal instanceof CanalPrograma) canal.abrir();
      await cliente.ligar(sinal, this.lembrados[id]?.epoca);
      let mudou = false;
      const reler = () => { this.citaveis.delete(id); void lerTudo(cliente, AbortSignal.timeout(PRAZO_DO_ENDERECO)).then((a) => { if (this.vivos.get(id)?.cliente === cliente) { this.anotar(id, cliente.epoca, a); this.o.mudou(); } }, () => undefined); };
      cliente.aoMudar = () => { if (this.vivos.get(id)?.cliente === cliente) reler(); else mudou = true; };
      const tudo = await lerTudo(cliente, sinal);
      if (!vale()) throw new ErroDoConector('cancelado', 'Cancelado.');
      const vivo: Vivo = { cliente, canal, usadoEm: Date.now(), rodando: 0 };
      this.vivos.set(id, vivo);
      if (canal instanceof CanalPrograma) canal.aoCair = () => { if (this.vivos.get(id) === vivo) { this.vivos.delete(id); this.situar(id, 'pronto'); } };
      this.anotar(id, cliente.epoca, tudo);
      this.situar(id, 'pronto');
      if (mudou) reler();
      return vivo;
    } catch (e) {
      if (canal instanceof CanalPrograma) canal.matar(); else canal.fechar();
      const erro = e instanceof ErroDoConector ? e : new ErroDoConector(prazo.aborted ? 'demorou' : 'caiu', prazo.aborted ? 'O conector demorou demais para responder.' : 'Não consegui falar com o conector.');
      if (!(e instanceof ErroDoConector) && !prazo.aborted && !this.corte.signal.aborted) console.error('[conectores]', e instanceof Error ? e.name : 'erro');
      if (vale()) this.situar(id, erro.motivo === 'entrar' ? 'entrar' : 'erro', this.explicar(erro));
      throw erro;
    }
  }
  private readonly vez = new Map<string, symbol>();

  private explicar(e: ErroDoConector): string {
    if (e.motivo === 'recusou') return `O conector recusou a conexão: ${esconderChaves(e.message)}`;
    if (e.motivo === 'versao') return 'Este conector fala uma versão do MCP que eu não conheço.';
    return e.message;
  }

  /** "/github-code-review 12": o texto do comando, pedido na hora, como o conector manda. */
  prontos(): { achar(texto: string): { p: ProntoDoConector; falta?: string; abrir(sinal: AbortSignal): Promise<string> } | null } {
    return { achar: (texto) => {
      const x = acharPronto(texto, prontosDe(this.lista(), (id) => this.lembrados[id]?.prontos));
      if (!x) return null;
      const { p, valores, faltam } = x;
      return { p, ...(faltam.length ? { falta: oQueFalta(p, faltam) } : {}), abrir: (sinal) => this.falarCom(p.conector.id, sinal, async (vivo, junto) => (await vivo.cliente.pronto(p.nome, valores, junto)).slice(0, MAX_TEXTO)) };
    } };
  }

  // -------------------------------------------------------------- citar com @

  /** O que cada conector tem para citar. Fica só na memória e por pouco tempo: uma página nova precisa aparecer. */
  private readonly citaveis = new Map<string, { quando: number; lista: Promise<RecursoDoConector[]> }>();
  private paraCitar(id: string, deNovo = false): Promise<RecursoDoConector[]> {
    const tem = this.citaveis.get(id);
    if (tem && !deNovo && Date.now() - tem.quando < CITAVEIS_MS) return tem.lista;
    const lista = this.falarCom(id, AbortSignal.timeout(PRAZO_DOS_CITAVEIS), (vivo, junto) => vivo.cliente.paraCitar(junto), () => []);
    const novo = { quando: Date.now(), lista };
    this.citaveis.set(id, novo);
    // Quem falhou não fica guardado como vazio, mas também não é chamado de novo a cada letra.
    lista.catch(() => { if (this.citaveis.get(id) === novo) novo.quando = Date.now() - CITAVEIS_MS + ESPERA_DO_QUE_FALHOU; });
    return lista;
  }
  /** O nome da ação de ler, quando a pessoa não bloqueou. Nulo quando ele não tem nada para ler. */
  private leitura(id: string): 'livre' | 'bloqueada' | null {
    const i = this.lembrados[id]?.acoes.findIndex((a) => a.recurso === 'ler') ?? -1;
    const f = i < 0 ? undefined : this.o.registro.obter(this.nomes.get(id)?.[i] ?? '');
    return f ? (this.o.registro.nivelDe(f, this.o.deposito.ler().config) === 'bloqueada' ? 'bloqueada' : 'livre') : null;
  }

  /** Para o menu do @. Com uma letra só, quem está fechado não abre: seria abrir um programa por nada. */
  async procurarCitaveis(busca: string, sinal: AbortSignal): Promise<RecursoAchado[]> {
    const serve = this.lista().filter((c) => c.ligado && this.leitura(c.id) === 'livre' && !['erro', 'entrar'].includes(this.estados.get(c.id)?.situacao ?? '') && (this.vivos.has(c.id) || this.citaveis.has(c.id) || busca.trim().length > 1));
    const listas = await Promise.all(serve.map((c) => comSinal(this.paraCitar(c.id), sinal).then((l) => l.map((r) => ({ ...r, conector: { id: c.id, nome: c.nome } })), () => [])));
    return procurarCitaveis(listas.flat(), busca);
  }

  /** "resume @[Notas: Lista de compras]": a pessoa escolheu, então não pergunta de novo. */
  citados(): { achar(texto: string): Array<{ conector: string; nome: string; ler(sinal: AbortSignal): Promise<{ texto: string; imagens: Imagem[] }> }> } {
    return { achar: (texto) => lerCitados(texto, this.lista()).map(({ conector: c, nome }) => ({ conector: c.nome, nome, ler: (sinal) => this.lerCitado(c, nome, sinal) })) };
  }
  private async lerCitado(c: Conector, nome: string, sinal: AbortSignal): Promise<{ texto: string; imagens: Imagem[] }> {
    if (!c.ligado) throw new ErroFerramenta(`O conector ${c.nome} está desligado. Ligue em Configurações, na aba Conectores, e mande de novo.`);
    const pode = this.leitura(c.id);
    if (pode === 'bloqueada') throw new ErroFerramenta(`Você bloqueou a leitura no conector ${c.nome}. Mude em Configurações, na aba Permissões, e mande de novo.`);
    if (!pode) throw new ErroFerramenta(`O conector ${c.nome} não tem nada para eu ler.`);
    const r = acharCitado(await comSinal(this.paraCitar(c.id), sinal), nome) ?? acharCitado(await comSinal(this.paraCitar(c.id, true), sinal), nome);
    if (!r) throw new ErroFerramenta(`Não achei "${nome}" no conector ${c.nome}. Digite @ e o começo do nome para escolher de novo.`);
    const x = await this.falarCom(c.id, sinal, (vivo, junto) => vivo.cliente.usar({ nome: 'ler_recurso', recurso: 'ler' }, { uri: r.uri }, junto));
    const imagens = (await Promise.all(x.imagens.map((i) => this.o.imagem(Buffer.from(i.dados, 'base64')).catch(() => null)))).filter((i) => i !== null);
    const inteiro = x.texto.length <= MAX_TEXTO;
    return { imagens, texto: x.texto ? (inteiro ? x.texto : `${x.texto.slice(0, MAX_TEXTO)}\n\n[O resto ficou de fora: era grande demais.]`) : imagens.length ? '[É uma imagem, que vai junto.]' : '[Está vazio.]' };
  }

  private usar(id: string, a: AcaoDoConector, args: Record<string, unknown>, sinal: AbortSignal): Promise<Resultado> {
    const nome = this.achar(id)?.nome ?? id;
    return this.falarCom<Resultado>(id, sinal, async (vivo, junto) => {
      const r = await vivo.cliente.usar(a, args, junto);
      const imagens = (await Promise.all(r.imagens.map((i) => this.o.imagem(Buffer.from(i.dados, 'base64')).catch(() => null)))).filter((i) => i !== null);
      const disse = vivo.canal instanceof CanalPrograma ? juntarArquivosDele(r.texto, this.pastaDele(id)) : r.texto;
      const texto = disse.slice(0, MAX_TEXTO) || (imagens.length ? 'O conector mandou imagens.' : r.erro ? 'Sem explicação.' : 'Feito.');
      return { texto: r.erro ? `Não deu certo. O conector disse: ${texto}` : texto, resumo: `${nome}: ${a.titulo}${r.erro ? ', com erro' : ''}`, externo: true, ...(imagens.length ? { imagens, legenda: `O que o conector ${nome} mandou` } : {}) };
      // A explicação do conector vem de fora, e a IA precisa dela para consertar o pedido.
    }, (disse) => ({ texto: `Não deu certo. O conector disse: ${disse}`, resumo: `${nome}: ${a.titulo}, com erro`, externo: true }));
  }

  /** Abre o conector se precisar, pergunta e traduz o que der errado. `recusou`: o que fazer quando ele entende e diz não. */
  private async falarCom<T>(id: string, sinal: AbortSignal, perguntar: (vivo: Vivo, sinal: AbortSignal) => Promise<T>, recusou?: (disse: string) => T): Promise<T> {
    const nome = this.achar(id)?.nome ?? id;
    const prazo = AbortSignal.timeout(PRAZO_DA_ACAO);
    const junto = AbortSignal.any([sinal, prazo, this.corte.signal]);
    try {
      for (let n = 0; ; n++) {
        const vivo = await comSinal(this.conectar(id), junto);
        vivo.usadoEm = Date.now();
        vivo.rodando++;
        try { return await perguntar(vivo, junto); } catch (e) {
          // Ele esqueceu a conversa antes de fazer qualquer coisa, então repetir não faz duas vezes.
          if (!(e instanceof ErroDoConector) || e.motivo !== 'sessao' || n > 0) throw e;
          this.soltar(id);
        } finally { vivo.rodando--; vivo.usadoEm = Date.now(); }
      }
    } catch (e) {
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      if (prazo.aborted) throw new ErroFerramenta(`O conector ${nome} demorou demais e eu parei de esperar.`);
      if (!(e instanceof ErroDoConector)) throw e;
      if (e.motivo === 'entrar') { this.soltar(id); this.situar(id, 'entrar', e.message); }
      if (e.motivo === 'recusou') {
        const disse = esconderChaves(e.message);
        if (recusou) return recusou(disse);
        throw new ErroFerramenta(`O conector ${nome} não aceitou. Ele disse: ${disse}`);
      }
      throw new ErroFerramenta(`${nome}: ${this.explicar(e)}`);
    }
  }

  private soltar(id: string): void {
    this.citaveis.delete(id);
    this.vez.delete(id);
    this.ligando.delete(id);
    const v = this.vivos.get(id);
    this.vivos.delete(id);
    v?.cliente.fechar();
  }
  private descansar(): void {
    for (const [id, v] of this.vivos) if (!v.rodando && Date.now() - v.usadoEm > PARADO_MS) { this.soltar(id); this.situar(id, 'pronto'); }
  }

  fechar(): void {
    clearInterval(this.relogio);
    this.corte.abort();
    for (const v of this.vivos.values()) if (v.canal instanceof CanalPrograma) v.canal.matar(); else v.cliente.fechar();
    this.vivos.clear();
  }
}

/** As ações e os comandos. Quem falha nos comandos ainda serve pelas ações. */
async function lerTudo(c: ClienteMcp, sinal: AbortSignal): Promise<Required<Pick<Lembrado, 'acoes' | 'prontos'>>> {
  const acoes = await c.acoes(sinal);
  return { acoes, prontos: await c.prontos(AbortSignal.any([sinal, AbortSignal.timeout(10_000)])).catch(() => []) };
}

/** Para de esperar quando a pessoa cancela, sem cortar a conexão que outro pedido também espera. */
function comSinal<T>(p: Promise<T>, sinal: AbortSignal): Promise<T> {
  if (sinal.aborted) return Promise.reject(sinal.reason as Error);
  return new Promise((ok, falha) => {
    const cortar = () => falha(sinal.reason as Error);
    sinal.addEventListener('abort', cortar, { once: true });
    p.then(ok, falha).finally(() => sinal.removeEventListener('abort', cortar));
  });
}

/** O que aparece no navegador depois do login. Sem código nenhum, e o texto que pode ter vindo de fora não vira página. */
export function paginaDaVolta({ certo, texto }: { certo: boolean; texto: string }): string {
  const t = texto.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${certo ? 'Pronto' : 'Não deu certo'}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0d0b;color:#e8f0ea;font:18px/1.5 system-ui,sans-serif}main{max-width:32rem;padding:2rem}h1{margin:0 0 .5rem;font-size:1.6rem;color:${certo ? '#7be07b' : '#ff8f8f'}}p{margin:0}</style></head><body><main><h1>${certo ? 'Pronto' : 'Não deu certo'}</h1><p>${t}</p></main></body></html>`;
}

/** Os cliques da aba Conectores. O que chega aqui veio da tela, mas é conferido como se viesse de fora. */
export async function mexerNosConectores(c: Conectores, m: Extract<DoCliente, { tipo: 'conector' }>, responder: (r: DoServidor) => void): Promise<void> {
  const id = 'id' in m && typeof m.id === 'string' ? m.id : '';
  try {
    switch (m.fazer) {
      case 'adicionar': await c.adicionar(String(m.nome ?? ''), m.ligacao); return;
      case 'ligar': case 'desligar': return c.ligar(id, m.fazer === 'ligar');
      case 'consultas': return c.consultas(id, m.sim === true);
      case 'apagar': return await c.apagar(id);
      case 'tentar': return c.tentarSemEsperar(id);
      case 'entrar': return await c.entrar(id);
      case 'sair': return await c.sair(id);
      case 'valores': if (m.valores && typeof m.valores === 'object') await c.valores(id, m.valores); return;
      case 'configurar': return await c.configurar(id, m.valores);
      case 'desistir': return c.desistir();
      case 'procurar': return responder({ tipo: 'conectores_achados', achados: c.procurar() });
      case 'trazer': if (Array.isArray(m.nomes)) await c.trazer(m.nomes.filter((n) => typeof n === 'string').slice(0, MAX_CONECTORES)); return;
    }
  } catch (e) {
    if (!(e instanceof ErroDeLigacao || e instanceof ErroDoConector)) console.error('[conectores]', e instanceof Error ? e.name : 'erro');
    responder({ tipo: 'aviso', titulo: 'Conectores', texto: e instanceof ErroDeLigacao || e instanceof ErroDoConector ? e.message : 'Não consegui guardar esse conector.', falar: false, tom: 'erro' });
  }
}
