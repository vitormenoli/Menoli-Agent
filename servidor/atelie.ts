import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { availableParallelism, constants, cpus, setPriority, totalmem } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import {
  argumentosDoEstudio, fazVideo, LeitorDeAndamento, LeitorDoSom, modeloDeImagem, modeloDeSom, modeloDeVideo, modeloDoEstudio, motivoDaFalha, pedidoDoSom, recusaDoEstudio, segundosDoSom, temPartida, textoDoVideo, TODOS_DO_ESTUDIO,
  type Criacao, type EstadoDoEstudio, type EstadoDoTrabalho, type Maquina, type ModeloDoEstudioId, type PedidoDoEstudio, type QuemFaz, type TipoDeCriacao, type TrabalhoDoEstudio,
} from '../nucleo/atelie';
import { nomeDaCaptura } from '../nucleo/captura';
import { ehLeve, nomeDoConvertido, soSom, type Conversao, type PedidoDeConversao } from '../nucleo/conversao';
import { escolherCortes, frasesDe, legendaDoCorte, montarRecorte, RespostaPerdida, type Corte, type Frase, type Momento, type PedidoDeCortes, type Recorte } from '../nucleo/cortes';
import { lerDocumento } from '../nucleo/documentos/ler';
import { duraUns, partesDe, partir, quantasCenas, trocasDosCortes } from '../nucleo/cenas';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { amostrasDaMistura, pacoteDaMistura, taxaDaMistura } from '../nucleo/trilha';
import { blocosDe, empacotar, MAX_FILME_S, MAX_FUNDOS, palavrasDe, trocasDe, type Palavra } from '../nucleo/filmagem';
import { escolherVozes, legendaDa, lerRoteiro, montar, usaPlaca, type Dito, type Pronto, type Trecho } from '../nucleo/narracao';
import { acharNaFala, emSrt, linhasDaLegenda, nomeDoIdioma, temCapitulos, textoDosTextos, type Achada, type Linha, type PedidoDeFala, type Textos } from '../nucleo/falado';
import { ehSom, relogio, SEM_ESCUTA, type Visto } from '../nucleo/midia';
import { documentoDasNotas, paragrafos, type Notas } from '../nucleo/notas';
import type { Ouvida } from '../nucleo/ouvidas';
import { vozLeveParecida, type VozEmbutida } from '../nucleo/vozes';
import { fazerDocumento } from './documentos';
import { pedaco, type Destino, type Escutado } from './midia';
import { salvarSemSubstituir } from './print';
import { olharPrograma, type OlhosDoPc } from './voz/estudio';
import { InstaladorDeVozes, type Modelo } from './voz/modelos';
import { emWav } from './voz/motor';

const VERSAO = '0a45f1e';
const MOTOR_EM = `https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1307-${VERSAO}/sd-master-${VERSAO}-bin`;
const PASTA_DO_MOTOR = `motor-${VERSAO}`;
/** stable-diffusion.cpp, licença MIT. O pacote usa a placa de vídeo de qualquer marca e, sem nenhuma, o processador. */
const MOTORES: Readonly<Record<string, Modelo>> = {
  'win32-x64': { pasta: PASTA_DO_MOTOR, solto: true, url: `${MOTOR_EM}-win-vulkan-x64.zip`, bytes: 32_977_078, sha256: 'c5243240d92027d2b59e835e8e863d83bfad5494b2ba551707189767ef56b8f8', precisa: ['sd-cli.exe', 'stable-diffusion.dll'] },
  'linux-x64': { pasta: PASTA_DO_MOTOR, solto: true, url: `${MOTOR_EM}-Linux-Ubuntu-24.04-x86_64-vulkan.zip`, bytes: 48_913_075, sha256: '1ad5020b26750e9002e33926f6bcf2f9b94e9c5c3c0e83c04da697ddec0c31e8', precisa: ['sd-cli', 'libstable-diffusion.so'] },
  'darwin-arm64': { pasta: PASTA_DO_MOTOR, solto: true, url: `${MOTOR_EM}-Darwin-macOS-26.7.3-arm64.zip`, bytes: 48_843_882, sha256: '01c76ce533a1b1071a6e9c790de6a48f0cbdf254b19f039948e4b94caa6b3b11', precisa: ['sd-cli', 'libstable-diffusion.dylib'] },
};

const SOM_EM = 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin';
const PASTA_DO_SOM = 'motor-som-0.9.9';
/** audio.cpp, licença Apache-2.0. O mesmo programa que faz as vozes de estúdio, na versão que já cria músicas e efeitos. */
const MOTORES_DE_SOM: Readonly<Record<string, Modelo>> = {
  'win32-x64': { pasta: PASTA_DO_SOM, solto: true, url: `${SOM_EM}-windows-x64-vulkan-portable.zip`, bytes: 59_411_087, sha256: '99e8a05111441e504b9c3df7a4f8c4a3d79abc3fd2c4ea14e50d09e11718295f', precisa: ['audiocpp_cli.exe', 'ggml-vulkan.dll'] },
  'linux-x64': { pasta: PASTA_DO_SOM, solto: true, url: `${SOM_EM}-ubuntu-x64-vulkan-portable.tar.gz`, bytes: 95_517_504, sha256: '6c01ed5f6a6a6add1d15978ed91f4e229f0f10bbaa7f4a7eb1dd98f7ad8a4564', precisa: ['audiocpp_cli', 'libggml-vulkan.so'] },
  'darwin-arm64': { pasta: PASTA_DO_SOM, solto: true, url: `${SOM_EM}-macos-arm64-metal.tar.gz`, bytes: 46_786_811, sha256: 'bf02f66333e74a22cf30423e9780e4a00f6de9c61ca3236073895c3ef4098e25', precisa: ['audiocpp_cli'] },
};

const MAX_NA_FILA = 20;
const MAX_GUARDADOS = 12;
const MAX_GALERIA = 60;
const TROCAR_MS = 5 * 60_000;
const OLHAR_DE_NOVO_MS = 15_000;
const TIPOS: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg' };
/** Uma mensagem de voz aparece inteira na conversa. Uma aula de uma hora fica só no documento. */
const MOSTRA_DITO = 2500;
const NOSSA = /^Imagem \d{4}-\d{2}-\d{2} .*\.png$/, NOSSO = /^(?:Vídeo|Narração|Corte) \d{4}-\d{2}-\d{2} .*\.mp4$/, NOSSO_SOM = /^(?:Música|Efeito|Narração) \d{4}-\d{2}-\d{2} .*\.wav$/;
/** O vídeo que ficou no formato do programa porque nenhuma janela estava aberta para trocar. */
const CRU = /^Vídeo \d{4}-\d{2}-\d{2} .*\.avi$/;
const SEM_JANELA = 'Ficou em AVI, porque nenhuma janela minha estava aberta. Abra o Estúdio que eu passo para MP4.', NAO_TROCOU = 'Ficou em AVI, porque não consegui passar para MP4. Abra o Estúdio que eu tento de novo.';
const FIM_DO_PNG = Buffer.from('IEND');
/** Pela metade, a tela mostraria uma imagem quebrada. */
const inteira = (b: Buffer): boolean => (b[0] === 0x89 ? b.subarray(-16).includes(FIM_DO_PNG) : b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.readUInt32LE(4) + 8 <= b.length);

/** O programa às vezes termina bem e entrega um arquivo mudo. Olha as amostras de 16 bits depois do cabeçalho. */
const mudo = (b: Buffer): boolean => { for (let i = 44; i + 1 < b.length; i += 2) if (Math.abs(b.readInt16LE(i)) > 60) return false; return true; };

/** No servidor, o contêiner pode ter um limite menor que a memória da máquina. */
const memoriaMb = (): number => { const limite = process.constrainedMemory(); return Math.round((limite > 0 && limite < totalmem() ? limite : totalmem()) / 1_048_576); };
const rodar = (cmd: string, args: string[]): Promise<string> => new Promise((ok) => { execFile(cmd, args, { windowsHide: true, timeout: 6000, maxBuffer: 2_000_000 }, (e, saida) => ok(e ? '' : String(saida))); });

/** Quanto a placa de vídeo e a memória têm. NVIDIA conta sozinha; das outras marcas, o Windows e o Linux guardam o número. */
export async function medirMaquina(sistema = process.platform, comando = rodar): Promise<Maquina> {
  const base = { ramMb: memoriaMb(), processador: cpus()[0]?.model.trim() ?? '' };
  // No Mac com chip da Apple a memória é uma só, e o sistema deixa a placa usar até uns três quartos.
  if (sistema === 'darwin') return { ...base, placa: base.processador, placaMb: Math.round(base.ramMb * 0.7) };
  let melhor = { placa: '', placaMb: 0 };
  const olhar = (placa: string, mb: number): void => { if (mb > melhor.placaMb) melhor = { placa: placa.trim(), placaMb: Math.round(mb) }; };
  for (const l of (await comando('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'])).split('\n')) {
    const i = l.lastIndexOf(',');
    if (i > 0) olhar(l.slice(0, i), Number(l.slice(i + 1)));
  }
  if (!melhor.placaMb && sistema === 'win32') {
    const saida = await comando('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', '/s']);
    for (const bloco of saida.split(/\r?\n(?=HKEY_)/)) {
      const nome = /DriverDesc\s+REG_SZ\s+(.+)/.exec(bloco)?.[1], memoria = /HardwareInformation\.qwMemorySize\s+REG_QWORD\s+(0x[0-9a-f]+)/i.exec(bloco)?.[1];
      if (nome && memoria) olhar(nome, Number(memoria) / 1_048_576);
    }
  }
  if (!melhor.placaMb && sistema === 'linux') for (const c of await readdir('/sys/class/drm').catch(() => [])) {
    if (/^card\d+$/.test(c)) olhar('Placa AMD', Number(await readFile(`/sys/class/drm/${c}/device/mem_info_vram_total`, 'utf8').catch(() => '0')) / 1_048_576);
  }
  // Abaixo disto é a parte da memória comum que o vídeo do processador usa, e não uma placa.
  return { ...base, ...(melhor.placaMb >= 1500 ? melhor : { placa: '', placaMb: 0 }) };
}

/** Um arquivo que o download já conhece. */
const paraBaixar = (m: { arquivos: ReadonlyArray<{ nome: string; url: string; bytes: number; sha256: string }> }): Modelo[] => m.arquivos.map((a) => ({ pasta: '', url: a.url, bytes: a.bytes, sha256: a.sha256, precisa: [`modelos/${a.nome}`] }));

export type AbrirPrograma = (programa: string, args: string[], pasta: string) => ChildProcess;
export interface OpcoesDoEstudio {
  /** Onde ficam os modelos. */
  pasta(): string;
  /** Onde o que ficou pronto é salvo. */
  saida(tipo: TipoDeCriacao): Promise<string>;
  /** O vídeo cru do programa vira um MP4. Nulo quando não há nenhuma janela para fazer isso. */
  emMp4(avi: Buffer, sinal: AbortSignal): Promise<{ pronta: Buffer; mini: string } | null>;
  /** Uma narração vira vídeo. `andou`: quanto já foi, de 0 a 1. Nulo quando não há nenhuma janela para fazer isso. */
  filmar?(pacote: Uint8Array, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ pronta: Buffer; mini: string } | null>;
  /** A narração com uma música atrás. Nulo quando não há nenhuma janela para fazer isso. `bytes`: o tamanho que tem que voltar. */
  misturar?(pacote: Uint8Array, bytes: number, sinal: AbortSignal): Promise<Buffer | null>;
  /** Ouve um vídeo do disco. `soMedir`: só o tamanho dele. Nulo quando não há janela aberta. */
  escutar?(caminho: string, trecho: { de?: number; ate?: number; soMedir?: boolean }, sinal: AbortSignal, andou: (feito: number) => void): Promise<Escutado | null>;
  /** Monta um corte desse vídeo. Nulo quando não há janela aberta. */
  recortar?(caminho: string, recorte: Recorte, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ pronta: Buffer; mini: string } | null>;
  /** Um vídeo ou áudio do disco em outro formato ou tamanho. O novo vai direto para `destino`. Nulo quando não há janela aberta. */
  converter?(caminhos: readonly string[], conversao: Conversao, destino: Destino, sinal: AbortSignal, andou: (feito: number) => void): Promise<Visto | null>;
  /** A IA em uso diz os melhores momentos do que foi dito. Nulo quando não há nenhuma. */
  acharMomentos?(frases: Frase[], quantos: number, assunto: string, sinal: AbortSignal, andou: (feito: number) => void): Promise<Momento[] | null>;
  /** Nulo, em todos, quando não há nenhuma IA ligada. */
  daFala?: {
    notas(frases: Frase[], sinal: AbortSignal, andou: (feito: number) => void): Promise<Notas> | null;
    textos(frases: Frase[], dura: number, sinal: AbortSignal, andou: (feito: number) => void): Promise<Textos> | null;
    traduzir(linhas: Linha[], idioma: string, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ linhas: Linha[]; faltou: number }> | null;
    procurar(frases: Frase[], procura: string, sinal: AbortSignal, andou: (feito: number) => void): Promise<Achada[]> | null;
  };
  /** De quantos vídeos ele guardou o que ouviu. */
  ouvidos?(): Promise<number>;
  /** A escuta do PC já foi baixada. */
  temEscuta?(): boolean;
  /** Os vídeos da pessoa, do mais novo para o mais antigo. */
  videos?(): Promise<Array<{ caminho: string; nome: string }>>;
  /** As músicas da pessoa, da mais nova para a mais antiga. */
  musicas?(): Promise<Array<{ caminho: string; nome: string }>>;
  /** Depois que o MP4 foi salvo, o arquivo cru não serve para mais nada. */
  descartar(caminho: string): Promise<void>;
  /** Mudou alguma coisa que a tela mostra. Vem muitas vezes por segundo. */
  mudou(): void;
  /** Um arquivo novo no disco. `mini`: um quadro do vídeo. */
  salvou(caminho: string, mini?: string): void;
  /** Ficou pronto, ou parou com erro, sem ninguém esperando a resposta. */
  sozinho(t: TrabalhoDoEstudio, caminhos: string[], cenas: string[]): void;
  pc: OlhosDoPc;
  /** Abre espaço na placa quando falta. */
  liberar?(precisaMb: number): Promise<void>;
  /** Devolve a placa a quem estava com ela. */
  devolver?(): void;
  nuvem: boolean;
  tempos: string;
  medir?: () => Promise<Maquina>;
  abrir?: AbrirPrograma;
  /** As vozes do aplicativo, para narrar. */
  narrar?: Vozes;
  /** A IA em uso escreve o que aparece em cada parte da história. */
  escreverCenas?(partes: string[], p: PedidoDoEstudio, sinal: AbortSignal): Promise<string[]>;
  /** De quanto em quanto tempo olha se a placa ficou livre, no meio de uma narração. */
  esperaDaPlaca?: number;
  modelos?: (m: { arquivos: ReadonlyArray<{ nome: string; url: string; bytes: number; sha256: string }> }) => Modelo[];
  motor?: Modelo | null;
  motorDeSom?: Modelo | null;
  agora?: () => Date;
}

export interface Vozes {
  prontas(): VozEmbutida[];
  deSempre(): number;
  /** A placa de vídeo está livre para esta voz? */
  podeUsar(voz: number): Promise<boolean>;
  dizer(texto: string, voz: number, sinal: AbortSignal): Promise<{ taxa: number; pcm: Int16Array }>;
  /** A hora de cada palavra do que foi gravado, pela escuta deste PC. Vazio quando ela não está instalada. */
  ouvir?(som: Pronto, sinal: AbortSignal, andou: (feito: number) => void): Promise<Ouvida[]>;
}
const ESPERA_A_PLACA = 'Esperando a placa de vídeo ficar livre', ESPERA_O_PC = 'Esperando a gravação, o editor ou o jogo fechar, para não travar';
export const SEM_VOZES = 'Para narrar eu uso as minhas vozes, e elas ainda não foram baixadas. Baixe em Configurações, na aba Voz.';

/** Um pedido que já está na fila. */
export interface TrabalhoPedido { t: Readonly<TrabalhoDoEstudio>; /** Verdadeiro quando acabou a tempo, com ou sem sucesso. */ esperar(sinal: AbortSignal, ms: number): Promise<boolean>; caminhos: readonly string[]; /** As imagens desenhadas para uma história, na ordem. */ cenas: readonly string[] }
interface Vivo { t: TrabalhoDoEstudio; p: PedidoDoEstudio; /** A descrição ainda está sendo escrita. */ descrever?: Promise<string>; colada?: Buffer; esperam: number; fim: Promise<void>; acabou(): void; filho?: ChildProcess; corte: AbortController; forcar?: true; caminhos: string[]; cenas: string[]; /** A etapa de agora, dentro do pedido inteiro. */ fase?: Fase; /** Os segundos de trabalho das etapas que já acabaram. */ gasto: number; previa?: string }
interface Fase { de: number; ate: number; nome?: string }
/** As imagens de uma história, e em que trecho cada uma entra. */
interface Desenhos { fundos: Array<{ caminho: string }>; cortes: number[]; falta: string }
/** Ler um modelo do disco pode levar minutos. Depois ele fica um tempo na memória do sistema, e a próxima vez é bem mais rápida. */
const ESFRIA_MS = 20 * 60_000;
/** O disco lê o mesmo modelo em tempos bem diferentes. Melhor dizer um pouco a mais do que passar do prometido. */
const FOLGA_FRIO = 1.2;
const QUEM_FAZ: readonly QuemFaz[] = [...TODOS_DO_ESTUDIO.map((m) => m.id), 'vozes', 'escuta'];
const VIVOS: ReadonlySet<EstadoDoTrabalho> = new Set(['fila', 'esperando', 'rodando']);

/** Cria imagens, vídeos e sons com um modelo que roda nesta máquina, um pedido de cada vez. */
export class EstudioDoPc {
  readonly existe: boolean;
  readonly instaladores: Readonly<Record<ModeloDoEstudioId, InstaladorDeVozes>>;
  private readonly motor: Modelo | null;
  private readonly motorDeSom: Modelo | null;
  private maquina: Maquina = { placa: '', placaMb: 0, ramMb: memoriaMb(), processador: '' };
  private medindo: Promise<void> | null = null;
  private vivos: Vivo[] = [];
  private andando = false;
  private fechado = false;
  private relogio: NodeJS.Timeout | undefined;
  private livre = 0;
  private galeria: Criacao[] = [];
  private musicas: NonNullable<EstadoDoEstudio['musicas']> = [];
  private videos: NonNullable<EstadoDoEstudio['videos']> = [];
  private ouvidos = 0;
  private trocando = false;
  private faltaMp4 = false;
  /** O endereço sorteado de cada arquivo. Sem ele, ninguém abre nada do disco por aqui. */
  private readonly enderecos = new Map<string, string>();
  private readonly idDe = new Map<string, string>();
  private tempos: EstadoDoEstudio['tempos'] = {};
  /** A última vez de cada um saindo do disco: quanto levou, e para quantas imagens ou segundos. */
  private frios: Partial<Record<QuemFaz, { total: number; vezes: number }>> = {};
  private readonly usados = new Map<QuemFaz, number>();

  constructor(private readonly o: OpcoesDoEstudio) {
    this.motor = o.motor === undefined ? MOTORES[`${process.platform}-${process.arch}`] ?? null : o.motor;
    this.motorDeSom = o.motorDeSom === undefined ? MOTORES_DE_SOM[`${process.platform}-${process.arch}`] ?? null : o.motorDeSom;
    this.existe = this.motor !== null;
    const baixar = o.modelos ?? paraBaixar;
    const lista = TODOS_DO_ESTUDIO.map((m) => ({ id: m.id, arquivos: baixar(m) }));
    const mesmo = (a: Modelo, b: Modelo): boolean => a.sha256 === b.sha256;
    const outros = (id: string, a: Modelo): boolean => lista.some((x) => x.id !== id && x.arquivos.some((b) => mesmo(a, b)));
    this.instaladores = Object.fromEntries(lista.map(({ id, arquivos }) => {
      const proprios = arquivos.filter((a) => !outros(id, a)), divididos = arquivos.filter((a) => outros(id, a));
      const emUso = (a: Modelo): boolean => lista.some((x) => (a === this.motorDe(x.id) || x.arquivos.some((b) => mesmo(a, b))) && this.instaladores[x.id].estado().instaladas);
      const motor = this.motorDe(id);
      return [id, new InstaladorDeVozes(() => this.o.pasta(), () => { this.o.mudou(); if (this.instaladores[id].estado().etapa === 'parado') void this.olharDisco(); }, motor ? proprios : [], { modelos: motor ? [motor, ...divididos] : [], emUso })];
    })) as Record<ModeloDoEstudioId, InstaladorDeVozes>;
    void readFile(o.tempos, 'utf8').then((t) => { const lido = Object(JSON.parse(t)) as Record<string, unknown>; for (const id of QUEM_FAZ) { const s = lido[id]; if (typeof s === 'number' && s > 0 && s < 86_400) this.tempos[id] = s; const f = Object(Object(lido.frios)[id]) as Record<string, unknown>; if (typeof f.total === 'number' && typeof f.vezes === 'number' && f.total > 0 && f.total < 86_400 && f.vezes > 0) this.frios[id] = { total: f.total, vezes: f.vezes }; } }).catch(() => undefined);
  }

  private motorDe(id: ModeloDoEstudioId): Modelo | null { return modeloDeSom(id) ? this.motorDeSom : this.motor; }
  private agora(): Date { return this.o.agora?.() ?? new Date(); }
  /** Uma vez só: a placa não muda com o aplicativo aberto. */
  medir(): Promise<void> { return this.medindo ??= (this.o.medir ?? medirMaquina)().then((m) => { this.maquina = m; this.o.mudou(); }).catch(() => undefined); }
  get aMaquina(): Maquina { return this.maquina; }
  instalados(): ModeloDoEstudioId[] { return TODOS_DO_ESTUDIO.filter((m) => this.instaladores[m.id].estado().instaladas).map((m) => m.id); }
  get ocupado(): boolean { return this.vivos.some((v) => VIVOS.has(v.t.estado)); }
  quantoLeva(id: QuemFaz, vezes = 1): number | undefined { const f = this.frios[id], uma = this.tempos[id] ?? (f && f.total / f.vezes); return uma === undefined ? undefined : uma * vezes + this.aMais(id); }
  private daVoz(v: Vivo): number { return (this.tempos.vozes ?? 0.6) * v.t.vezes; }
  private frio(id: QuemFaz): boolean { const u = this.usados.get(id); return u === undefined || Date.now() - u > ESFRIA_MS; }
  private aMais(id: QuemFaz): number { const f = this.frios[id], uma = this.tempos[id]; return f && uma !== undefined && this.frio(id) ? Math.max(0, Math.round((f.total - uma * f.vezes) * FOLGA_FRIO)) : 0; }
  /** Guarda quanto levou. Quem saiu do disco agora conta separado: a próxima vez não vai pagar por isso. */
  private async aprender(id: QuemFaz, total: number, vezes: number): Promise<void> {
    if (this.frio(id)) this.frios = { ...this.frios, [id]: { total, vezes } };
    else this.tempos = { ...this.tempos, [id]: modeloDeSom(id) || id === 'vozes' || id === 'escuta' ? Math.max(0.01, Math.round((total / vezes) * 100) / 100) : Math.max(1, Math.round(total / vezes)) };
    this.usados.set(id, Date.now());
    await writeFile(this.o.tempos, JSON.stringify({ ...this.tempos, frios: this.frios })).catch(() => undefined);
  }
  /** A próxima etapa de um pedido que tem várias. A barra vai pelo que já passou e pelo que falta, e nunca anda para trás. */
  private etapa(v: Vivo, custo: number, depois: number, nome: string, sei: boolean): void {
    const falta = Math.max(1, custo + depois), de = Math.max(v.fase?.ate ?? 0, v.gasto / (v.gasto + falta));
    v.fase = { de, ate: de + (1 - de) * (custo / falta), ...(nome ? { nome } : {}) };
    if (sei) v.t.leva = Math.round(falta / (1 - de)); else delete v.t.leva;
    this.andou(v, nome, 0);
  }

  estado(): EstadoDoEstudio {
    return {
      existe: this.existe, maquina: this.maquina, pasta: this.o.pasta(), livre: this.livre, tempos: Object.fromEntries(QUEM_FAZ.flatMap((id) => { const f = this.frios[id], s = this.tempos[id] ?? (f && f.total / f.vezes); return s === undefined ? [] : [[id, s]]; })), aMais: Object.fromEntries(QUEM_FAZ.flatMap((id) => { const s = this.aMais(id); return s ? [[id, s]] : []; })), soFrios: QUEM_FAZ.filter((id) => this.frios[id] && this.tempos[id] === undefined), galeria: this.galeria,
      modelos: Object.fromEntries(TODOS_DO_ESTUDIO.map((m) => [m.id, this.instaladores[m.id].estado()])), trabalhos: this.vivos.map((v) => v.t),
      ...(this.o.narrar ? { vozes: this.o.narrar.prontas().map(({ id, nome }) => ({ id, nome })), musicas: this.musicas } : {}), ...(this.o.recortar && this.o.videos ? { videos: this.videos, escuta: this.o.temEscuta?.() === true, ouvidos: this.ouvidos } : {}),
    };
  }

  /** A tela abriu: mede a máquina, o disco e o que já foi criado. */
  async olhar(): Promise<void> { await Promise.all([this.medir(), this.olharDisco(), this.olharGaleria(), this.olharMusicas(), this.olharVideos()]); this.o.mudou(); void this.trocarPendentes(); }
  private async olharVideos(): Promise<void> { this.ouvidos = await this.o.ouvidos?.().catch(() => 0) ?? 0; this.videos = (await this.o.videos?.().catch(() => []) ?? []).map(({ caminho, nome }) => ({ id: this.enderecar(caminho), nome, ...(ehSom(nome) ? { som: true as const } : {}) })); }
  private async olharMusicas(): Promise<void> { this.musicas = (await this.o.musicas?.().catch(() => []) ?? []).map(({ caminho, nome }) => ({ id: this.enderecar(caminho), nome })); }
  private async olharDisco(): Promise<void> {
    // A pasta pode ainda não existir. O disco dela, sim.
    for (let p = this.o.pasta(); ; p = dirname(p)) {
      const s = await statfs(p).catch(() => null);
      if (s) { this.livre = s.bavail * s.bsize; break; }
      if (dirname(p) === p) { this.livre = 0; break; }
    }
    this.o.mudou();
  }
  private async olharGaleria(): Promise<void> {
    const da = async (tipo: TipoDeCriacao, nosso: RegExp): Promise<Array<{ pasta: string; nome: string; tipo: TipoDeCriacao }>> => {
      const pasta = await this.o.saida(tipo).catch(() => '');
      return pasta ? (await readdir(pasta).catch(() => [])).filter((n) => nosso.test(n.normalize('NFC'))).map((nome) => ({ pasta, nome, tipo })) : [];
    };
    /** Sem a primeira palavra, o nome começa pela data. */
    const data = (nome: string): string => nome.slice(nome.indexOf(' ') + 1);
    this.galeria = [...await da('imagem', NOSSA), ...await da('video', NOSSO), ...await da('som', NOSSO_SOM)].sort((a, b) => data(b.nome).localeCompare(data(a.nome), 'pt-BR', { numeric: true })).slice(0, MAX_GALERIA)
      .map(({ pasta, nome, tipo }) => ({ id: this.enderecar(join(pasta, nome)), nome, ...(tipo === 'imagem' ? {} : { tipo }) }));
  }
  /** Abriu uma janela que sabe passar para MP4. Só importa quando algum vídeo ficou em AVI desde que o app abriu: os de antes esperam a tela do Estúdio. */
  janelaAbriu(): void { if (this.faltaMp4) void this.trocarPendentes(); }
  /** O que ficou em AVI vira MP4 agora. */
  private async trocarPendentes(): Promise<void> {
    if (this.trocando || this.fechado) return;
    this.trocando = true;
    try {
      const pasta = await this.o.saida('video');
      let trocou = false, falta = false;
      for (const nome of (await readdir(pasta).catch(() => [])).filter((n) => CRU.test(n.normalize('NFC')))) {
        try {
          const cru = join(pasta, nome), mp4 = await this.o.emMp4(await readFile(cru), AbortSignal.timeout(TROCAR_MS));
          if (!mp4 || this.fechado) { falta = true; break; }
          this.o.salvou(await salvarSemSubstituir(pasta, (vez) => `${nome.slice(0, -4)}${vez > 1 ? ` (${vez})` : ''}.mp4`, mp4.pronta), mp4.mini);
          trocou = true;
          await this.o.descartar(cru);
        } catch { falta = true; /* este continua em AVI, e não segura os outros */ }
      }
      this.faltaMp4 = falta;
      if (trocou) { await this.olharGaleria(); this.o.mudou(); }
    } catch { /* tenta de novo na próxima vez que a tela abrir */ } finally { this.trocando = false; }
  }
  enderecoDe(caminho: string): string { return this.enderecar(caminho); }
  private enderecar(caminho: string): string {
    const tem = this.idDe.get(caminho);
    if (tem) return tem;
    const id = randomBytes(24).toString('base64url');
    this.idDe.set(caminho, id);
    this.enderecos.set(id, caminho);
    return id;
  }
  caminhoDe(id: string): string | undefined { return this.enderecos.get(id); }

  /** Põe na fila. `colada`: a imagem de partida, quando ela não está em um arquivo. `descrever`: a descrição ainda vai chegar. */
  pedir(p: PedidoDoEstudio, { colada, descrever }: { colada?: Buffer; descrever?: () => Promise<string> } = {}): TrabalhoPedido {
    const narra = p.modelo === 'vozes', corta = p.cortes !== undefined || p.fala !== undefined || p.conversao !== undefined;
    if (!this.existe && !narra && !corta) throw new ErroFerramenta('O Estúdio ainda não funciona neste sistema.');
    const recusa = recusaDoEstudio(p.fazer, p.titulo, p.descricao, p.letra ?? '', p.cortes?.assunto ?? '', p.cortes?.titulo ?? '', p.fala?.procura ?? '');
    if (recusa) throw new ErroFerramenta(recusa);
    if (p.modelo === 'conversor') { if (!p.conversao || !this.o.converter) throw new ErroFerramenta('Aqui eu não consigo converter vídeo nem áudio.'); }
    else if (p.modelo === 'escuta') { if (p.fala) this.podeOuvir(); else this.podeCortar(p.cortes); }
    else if (p.modelo === 'vozes') { if (!this.o.narrar?.prontas().length) throw new ErroFerramenta(SEM_VOZES); }
    else if (!this.instaladores[p.modelo].estado().instaladas) throw new ErroFerramenta(`O ${modeloDoEstudio(p.modelo)!.nome} ainda não foi baixado.`);
    if (p.cenas) {
      if (!this.existe || !this.instaladores[p.cenas.modelo].estado().instaladas) throw new ErroFerramenta('Para desenhar as cenas eu preciso de um modelo de imagem, e ele ainda não foi baixado.');
      const dura = duraUns(lerRoteiro(p.descricao).trechos);
      if (dura > MAX_FILME_S) throw new ErroFerramenta(`O vídeo vai até ${MAX_FILME_S / 60} minutos, e esse texto dá uns ${Math.round(dura / 60)}. Mande um pedaço de cada vez.`);
    }
    if (this.vivos.filter((v) => VIVOS.has(v.t.estado)).length >= MAX_NA_FILA) throw new ErroFerramenta('A fila do Estúdio está cheia. Espere algum pedido terminar.');
    const som = modeloDeSom(p.modelo);
    if (som) p = { ...p, segundos: segundosDoSom(som, p.segundos) };
    let acabou = (): void => undefined;
    const fim = new Promise<void>((ok) => { acabou = ok; });
    const t: TrabalhoDoEstudio = { id: randomUUID(), fazer: p.fazer, titulo: p.titulo.replace(/\s+/g, ' ').trim().slice(0, 300), modelo: p.modelo, estado: 'fila', agora: descrever ? 'Caprichando na descrição' : 'Na fila', feito: 0, inicio: this.agora().toISOString(), imagens: [], vezes: narra ? Math.max(1, Math.round(p.descricao.length / 100)) : som ? (som.fixo ? 1 : p.segundos!) : fazVideo(p.fazer) ? p.segundos ?? 3 : p.quantas, ...(p.daTela ? { daTela: true as const } : {}), ...(p.filme ? { filme: true as const } : {}), ...(p.trilha ? { trilha: p.trilha.nome } : {}) };
    const v: Vivo = { t, p, esperam: 0, fim, acabou, caminhos: [], cenas: [], gasto: 0, corte: new AbortController(), ...(colada ? { colada } : {}), ...(descrever ? { descrever: descrever() } : {}) };
    v.descrever?.catch(() => undefined);
    const velhos = this.vivos.filter((x) => !VIVOS.has(x.t.estado)).slice(-MAX_GUARDADOS);
    this.vivos = [...this.vivos.filter((x) => VIVOS.has(x.t.estado) || velhos.includes(x)), v];
    this.o.mudou();
    void this.andar();
    return {
      t, caminhos: v.caminhos, cenas: v.cenas,
      esperar: async (sinal, ms) => {
        v.esperam++;
        t.naConversa = true;
        let relogio: NodeJS.Timeout | undefined, cortou = (): void => undefined;
        try {
          await Promise.race([fim, new Promise<void>((ok) => { relogio = setTimeout(ok, ms); cortou = ok; sinal.addEventListener('abort', cortou, { once: true }); if (sinal.aborted) ok(); })]);
          if (sinal.aborted) this.parar(t.id);
          return !VIVOS.has(t.estado);
        } finally { v.esperam--; if (VIVOS.has(t.estado)) { delete t.naConversa; this.o.mudou(); } clearTimeout(relogio); sinal.removeEventListener('abort', cortou); }
      },
    };
  }

  parar(id: string): void {
    const v = this.vivos.find((x) => x.t.id === id);
    if (!v || !VIVOS.has(v.t.estado)) return;
    v.filho?.kill();
    v.corte.abort();
    this.acabar(v, 'parado', '');
  }
  pararTudo(): number { const vivos = this.vivos.filter((v) => VIVOS.has(v.t.estado)); for (const v of vivos) this.parar(v.t.id); return vivos.length; }
  /** A pessoa quer agora, mesmo com a gravação ou o jogo aberto. */
  forcar(id: string): void {
    const v = this.vivos.find((x) => x.t.id === id);
    if (v?.t.estado !== 'esperando') return;
    v.forcar = true;
    clearTimeout(this.relogio);
    void this.andar();
  }
  /** Tira da lista o que já acabou. A imagem continua no disco. */
  tirar(id: string): void { this.vivos = this.vivos.filter((v) => v.t.id !== id || VIVOS.has(v.t.estado)); this.o.mudou(); }

  private acabar(v: Vivo, estado: EstadoDoTrabalho, agora: string): void {
    if (!VIVOS.has(v.t.estado)) return;
    Object.assign(v.t, { estado, agora, fim: this.agora().toISOString(), ...(estado === 'pronto' ? { feito: 1 } : {}) });
    if (v.t.previa) this.enderecos.delete(v.t.previa);
    delete v.t.previa;
    if (!v.esperam && estado !== 'parado' && !this.fechado) this.o.sozinho(v.t, v.caminhos, v.cenas);
    v.acabou();
    this.o.mudou();
  }

  private async andar(): Promise<void> {
    if (this.andando || this.fechado) return;
    this.andando = true;
    try {
      for (;;) {
        const v = this.vivos.find((x) => x.t.estado === 'esperando' && x.forcar) ?? this.vivos.find((x) => VIVOS.has(x.t.estado));
        if (!v || this.fechado) return;
        if (!this.o.nuvem && !v.forcar && !(v.p.modelo === 'vozes' && !v.p.cenas && !this.vozesDe(v).some(usaPlaca)) && !(v.p.conversao && !v.p.conversao.mais?.length && ehLeve(v.p.conversao)) && await olharPrograma(this.o.pc)) {
          if (!VIVOS.has(v.t.estado)) continue;
          v.t.estado = 'esperando';
          v.t.agora = ESPERA_O_PC;
          this.o.mudou();
          clearTimeout(this.relogio);
          this.relogio = setTimeout(() => void this.andar(), OLHAR_DE_NOVO_MS);
          this.relogio.unref();
          return;
        }
        await this.um(v).catch((e: unknown) => {
          if (!(e instanceof ErroFerramenta)) console.error('[estudio]', (e as NodeJS.ErrnoException).code ?? (e instanceof Error ? e.name : 'erro'));
          this.acabar(v, 'erro', e instanceof ErroFerramenta ? e.message : (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'O disco está cheio.' : 'Não consegui criar. Tente de novo.');
        });
      }
    } finally { this.andando = false; }
  }

  private async um(v: Vivo): Promise<void> {
    const vivo = (): boolean => VIVOS.has(v.t.estado);
    if (v.descrever) v.p = { ...v.p, descricao: await v.descrever };
    if (!vivo()) return;
    const recusa = recusaDoEstudio(v.p.fazer, v.p.descricao, v.p.letra ?? '');
    if (recusa) throw new ErroFerramenta(recusa);
    if (v.p.cortes) return this.cortar(v, v.p.cortes);
    if (v.p.fala) return this.daFala(v, v.p.fala);
    if (v.p.conversao) return this.converter(v, v.p.conversao);
    if (v.p.modelo === 'vozes') return this.narrar(v);
    await this.medir();
    const m = modeloDoEstudio(v.p.modelo)!;
    const placa = this.maquina.placaMb > 0;
    Object.assign(v.t, { estado: 'rodando', agora: 'Abrindo o modelo' });
    this.o.mudou();
    if (placa) await this.o.liberar?.(m.placaMb).catch(() => undefined);
    const obra = join(this.o.pasta(), `obra-${v.t.id}`);
    const video = modeloDeVideo(v.p.modelo), som = modeloDeSom(v.p.modelo), nomeDaPrevia = video ? 'previa.webp' : 'previa.png';
    try {
      if (!vivo()) return;
      await mkdir(obra, { recursive: true });
      const onde = (nome: string): string => `../modelos/${nome}`, semente = randomInt(1, 2 ** 31);
      if (som) await writeFile(join(obra, 'pedido.json'), JSON.stringify(pedidoDoSom(som, { descricao: v.p.descricao, segundos: v.p.segundos!, ...(v.p.letra ? { letra: v.p.letra } : {}) }, { modelo: onde(som.arquivos[0]!.nome), saida: 'pronta.wav', placa: !placa ? '' : process.platform === 'darwin' ? 'metal' : 'vulkan', nucleos: Math.max(2, Math.floor(availableParallelism() / 2)) }, semente)));
      else await writeFile(join(obra, 'descricao.txt'), video ? textoDoVideo(video, v.p.descricao) : v.p.descricao);
      const p = { ...v.p };
      if (temPartida(p.fazer)) {
        const nome = `origem${v.colada ? (v.colada[0] === 0x89 ? '.png' : '.jpg') : extname(p.origem!).toLowerCase()}`;
        if (v.colada) await writeFile(join(obra, nome), v.colada); else await copyFile(p.origem!, join(obra, nome)).catch(() => { throw new ErroFerramenta('A imagem de partida não está mais lá.'); });
        p.origem = nome;
      }
      // Caminhos a partir daqui: um acento no nome da pasta da pessoa não chega ao programa.
      const args = som ? ['--config-file', 'pedido.json'] : argumentosDoEstudio(p, { modelo: onde, descricao: 'descricao.txt', previa: nomeDaPrevia, saida: video ? 'pronta.avi' : p.quantas > 1 ? 'pronta-%d.png' : 'pronta.png' }, placa, semente);
      const comeco = Date.now();
      await this.rodar(v, args, obra, join(obra, nomeDaPrevia));
      if (!vivo()) return;
      const levou = (Date.now() - comeco) / 1000;
      const falta = video ? await this.guardarVideo(v, obra) : som ? await this.guardarSom(v, obra) : await this.guardar(v, obra);
      if (!vivo()) return;
      await this.aprender(v.p.modelo, levou, v.t.vezes);
      await this.olharGaleria();
      this.acabar(v, 'pronto', falta);
    } finally {
      this.o.devolver?.();
      // No Windows, o programa que acabou de fechar ainda segura os arquivos por um instante.
      await rm(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    }
  }

  /** Sabendo o trecho, só falta a janela. Para achar os momentos, precisa também da escuta. */
  private podeCortar(c: PedidoDeCortes | undefined): void {
    if (!c || !this.o.escutar || !this.o.recortar) throw new ErroFerramenta('Aqui eu não consigo cortar vídeos.');
    if (c.de === undefined && !this.o.temEscuta?.()) throw new ErroFerramenta(`Para achar os melhores momentos eu preciso ouvir o vídeo. ${SEM_ESCUTA} Sem ela, me diga o trecho, como "de 3:20 a 4:10".`);
  }
  /** Ouve, escolhe e monta um vídeo curto de cada momento. O original só é lido. */
  private async cortar(v: Vivo, c: PedidoDeCortes): Promise<void> {
    const { forma } = v.p, sinal = v.corte.signal, comeco = Date.now(), vivo = (): boolean => VIVOS.has(v.t.estado), direto = c.de !== undefined && c.ate !== undefined, escuta = this.o.temEscuta?.() === true;
    const fase = (de: number, ate: number, nome: string): void => { v.fase = { de, ate, nome }; this.andou(v, nome, 0); };
    /** `falta`: quantos segundos ainda vão passar, quando já dá para saber. Ouvir e montar andam em ritmos bem diferentes. */
    const passo = (feito: number, falta?: number): void => { if (v.t.estado !== 'rodando') return; this.andou(v, '', feito); v.t.leva = falta === undefined ? 0 : Math.round(falta / Math.max(0.01, 1 - v.t.feito)); };
    const passou = (desde: number): number => (Date.now() - desde) / 1000, uns = (direto ? c.ate! - c.de! : c.quantos * 35) * (this.tempos.escuta ?? 0);
    v.t.estado = 'rodando';
    fase(0, direto ? 0.25 : 0.6, direto ? 'Ouvindo o trecho' : 'Ouvindo o vídeo');
    const ouviu = await this.o.escutar!(c.caminho, { ...(direto ? { de: Math.max(0, c.de! - 1), ate: c.ate! + 1 } : {}), ...(escuta ? {} : { soMedir: true }) }, sinal, (f) => passo(f, f > 0.05 && uns ? (passou(comeco) * (1 - f)) / f + uns : undefined));
    if (!vivo()) return;
    if (!ouviu) throw new ErroFerramenta('Para cortar o vídeo eu preciso da janela do Menoli aberta. Abra e peça de novo.');
    const { palavras, dura } = ouviu, frases = frasesDe(palavras), faltas: string[] = [];
    if (!ouviu.largura) throw new ErroFerramenta('Esse arquivo só tem som. Os cortes saem de um vídeo.');
    if (direto && c.de! >= dura) throw new ErroFerramenta(`Esse vídeo tem ${relogio(dura)}, então não chega em ${relogio(c.de!)}.`);
    fase(v.t.feito, direto ? 0.3 : 0.68, direto ? 'Escrevendo o título' : 'Escolhendo os melhores momentos');
    const escolher = async (quais: Frase[], quantos: number): Promise<Momento[] | null> => (quais.length && this.o.acharMomentos ? this.o.acharMomentos(quais, quantos, c.assunto ?? '', sinal, (f) => passo(f, uns || undefined)) : null);
    let cortes: Corte[];
    if (direto) {
      const ate = Math.min(c.ate!, dura), [m] = (c.titulo ? null : await escolher(frases, 1).catch(() => null)) ?? [];
      cortes = [{ de: c.de!, ate, titulo: c.titulo || (m?.titulo ?? ''), descricao: m?.descricao ?? '' }];
    } else {
      if (!frases.length) throw new ErroFerramenta('Não ouvi ninguém falando nesse vídeo, e é pela fala que eu escolho. Me diga o trecho, como "de 3:20 a 4:10".');
      const momentos = await escolher(frases, c.quantos).catch((e: unknown) => { if (sinal.aborted) return []; console.error('[cortes, momentos]', e instanceof Error ? e.name : 'erro'); throw new ErroFerramenta(e instanceof RespostaPerdida ? 'A IA em uso se perdeu na hora de escolher os momentos. Acontece com modelo pequeno. Troque de modelo e tente de novo, ou me diga o trecho, como "de 3:20 a 4:10".' : 'A IA não respondeu na hora de escolher os momentos. Tente de novo, ou me diga o trecho, como "de 3:20 a 4:10".'); });
      if (!vivo()) return;
      if (!momentos) throw new ErroFerramenta('Para escolher os melhores momentos eu preciso de uma IA ligada. Sem ela, me diga o trecho, como "de 3:20 a 4:10".');
      cortes = escolherCortes(momentos, frases, c.quantos, dura, c.comPausas === true);
      if (!cortes.length) throw new ErroFerramenta('Não achei nesse vídeo um trecho que funcione sozinho. Se você tem um em mente, me diga, como "de 3:20 a 4:10".');
      if (cortes.length < c.quantos) faltas.push(cortes.length === 1 ? 'Só um trecho funcionava sozinho.' : `Só ${cortes.length} trechos funcionavam sozinhos.`);
    }
    if (!vivo()) return;
    if (!escuta) faltas.push('Ficou sem legenda: a escuta ainda não foi baixada, em Configurações, na aba Voz.');
    v.t.cortes = [];
    const inicio = v.t.feito, naoSairam: number[] = [], total = cortes.length, recortes = cortes.map((corte) => montarRecorte(corte, palavras, { forma, quadro: c.quadro, comPausas: c.comPausas === true })), segundos = recortes.reduce((n, r) => n + r.dura, 0);
    /** Quanto de vídeo já foi montado, e em quanto tempo. */
    let montados = 0, montando = 0;
    for (const [i, corte] of cortes.entries()) {
      if (i && !await this.passarAVez(v)) return;
      fase(inicio + ((1 - inicio) * i) / total, inicio + ((1 - inicio) * (i + 1)) / total, total === 1 ? 'Montando o corte' : `Montando o corte ${i + 1} de ${total}`);
      const recorte = recortes[i]!, desde = Date.now();
      try {
        const r = await this.o.recortar!(c.caminho, recorte, sinal, (f) => { const ja = montados + recorte.dura * f, porSegundo = ja > 3 ? (montando + passou(desde)) / ja : this.tempos.escuta; passo(f, porSegundo && (segundos - ja) * porSegundo); });
        if (!vivo()) return;
        if (!r) throw new ErroFerramenta('A janela do Menoli fechou no meio. Abra e peça de novo.');
        const caminho = await salvarSemSubstituir(await this.o.saida('video'), (vez) => nomeDaCaptura('Corte', this.agora(), 'mp4', vez), r.pronta);
        if (recorte.blocos.length) await writeFile(`${caminho.slice(0, -4)}.srt`, legendaDoCorte(recorte.blocos), { flag: 'wx' }).catch(() => undefined);
        montados += recorte.dura;
        montando += passou(desde);
        v.t.cortes.push({ titulo: corte.titulo, descricao: corte.descricao, de: corte.de, ate: corte.ate, dura: recorte.dura });
        this.pronto(v, caminho, 'video', r.mini);
        await this.olharGaleria();
      } catch (e) {
        if (!vivo()) return;
        // O que já saiu continua valendo.
        if (i === total - 1 && !v.caminhos.length) throw e;
        console.error('[cortes, montar]', e instanceof ErroFerramenta ? e.message : (e as NodeJS.ErrnoException).code ?? 'erro');
        naoSairam.push(i + 1);
      }
    }
    if (montados) { this.usados.set('escuta', Date.now()); await this.aprender('escuta', montando, montados); }
    if (naoSairam.length) faltas.push(naoSairam.length === 1 ? 'Um corte não saiu.' : `${naoSairam.length} cortes não saíram.`);
    this.acabar(v, 'pronto', faltas.join(' '));
  }

  private podeOuvir(): void {
    if (!this.o.escutar) throw new ErroFerramenta('Aqui eu não consigo ouvir vídeos nem áudios.');
    if (!this.o.temEscuta?.()) throw new ErroFerramenta(`Para isso eu preciso ouvir o arquivo. ${SEM_ESCUTA}`);
  }
  /** Ouve uma vez e tira disso a legenda, os textos para publicar ou em que parte se falou de algo. O que já saiu fica, mesmo que a IA falhe depois. */
  private async daFala(v: Vivo, p: PedidoDeFala): Promise<void> {
    const sinal = v.corte.signal, comeco = Date.now(), vivo = (): boolean => VIVOS.has(v.t.estado), faltas: string[] = [], ia = this.o.daFala, escreve = p.fazer === 'publicar', som = ehSom(p.nome), oQue = som ? 'o áudio' : 'o vídeo', neste = som ? 'nesse áudio' : 'nesse vídeo';
    const fase = (de: number, ate: number, nome: string): void => { v.fase = { de, ate, nome }; this.andou(v, nome, 0); };
    const passo = (feito: number, falta = 0): void => { if (v.t.estado !== 'rodando') return; this.andou(v, '', feito); v.t.leva = Math.round(falta / Math.max(0.01, 1 - v.t.feito)); };
    const deu = async <T>(oQue: string, fazer: () => Promise<T> | null): Promise<T | null | undefined> => { try { const r = fazer(); return r ? await r : null; } catch (e) { if (vivo()) console.error(`[fala, ${oQue}]`, e instanceof Error ? e.name : 'erro'); return undefined; } };
    v.t.estado = 'rodando';
    // A tradução anda no ritmo da fala, e os textos saem de duas ou três respostas da IA.
    const pesos = [1, ...p.idiomas.map(() => 1), ...(escreve ? [0.6] : []), ...(p.fazer === 'achar' ? [0.1] : []), ...(p.fazer === 'notas' ? [0.4] : [])], soma = pesos.reduce((a, b) => a + b, 0), ate = (n: number): number => pesos.slice(0, n).reduce((a, b) => a + b, 0) / soma;
    let etapa = 0;
    const proxima = (nome: string): void => { fase(Math.max(v.t.feito, ate(etapa)), ate(++etapa), nome); };
    proxima(`Ouvindo ${oQue}`);
    const ouviu = await this.o.escutar!(p.caminho, {}, sinal, (f) => passo(f, pesos.length === 1 && f > 0.05 ? (((Date.now() - comeco) / 1000) * (1 - f)) / f : 0));
    if (!vivo()) return;
    if (!ouviu) throw new ErroFerramenta('Para ouvir eu preciso da janela do Menoli aberta. Abra e peça de novo.');
    const { palavras, dura } = ouviu;
    if (!palavras.length) throw new ErroFerramenta(`Não ouvi ninguém falando ${neste}.`);
    const frases = frasesDe(palavras), base = basename(p.caminho, extname(p.caminho)).slice(0, 120);
    const quando = p.fazer === 'notas' ? await stat(p.caminho).then((s) => Math.round(s.mtimeMs), () => Date.now()) : undefined;
    v.t.fala = { fazer: p.fazer, nome: p.nome, ...(quando ? { quando } : {}), ...(som ? {} : { video: this.enderecar(p.caminho) }), pasta: som ? 'Músicas' : 'Vídeos', ...(p.procura ? { procura: p.procura } : {}), arquivos: [] };
    const salvar = async (fim: string, oQueVai: string | Uint8Array): Promise<void> => {
      const ponto = fim.lastIndexOf('.'), pasta = await this.o.saida(som ? 'som' : 'video'), texto = Buffer.from(oQueVai as string), jaTem = join(pasta, `${base}${fim}`);
      // Pedir só a tradução não precisa de outra cópia da mesma legenda.
      const igual = await readFile(jaTem).then((t) => t.equals(texto) || (fim.endsWith('.docx') && lerDocumento(t, '.docx') === lerDocumento(texto, '.docx')), () => false);
      const caminho = igual ? jaTem : await salvarSemSubstituir(pasta, (vez) => `${base}${fim.slice(0, ponto)}${vez > 1 ? ` (${vez})` : ''}${fim.slice(ponto)}`, texto);
      v.caminhos.push(caminho);
      v.t.fala!.arquivos.push({ id: this.enderecar(caminho), nome: basename(caminho) });
      if (!igual) this.o.salvou(caminho);
    };
    if (p.fazer === 'achar') {
      proxima('Procurando');
      const ditas = acharNaFala(frases, p.procura ?? ''), pelaIa = ditas.length ? ditas : await deu('procurar', () => ia?.procurar(frases, p.procura ?? '', sinal, (f) => passo(f)) ?? null);
      if (!vivo()) return;
      if (pelaIa === undefined) faltas.push('Procurei só pela palavra: a IA não respondeu.');
      v.t.fala.achadas = pelaIa ?? [];
      await this.olharVideos();
      return this.acabar(v, 'pronto', faltas.join(' '));
    }
    if (p.fazer === 'notas') {
      proxima('Escrevendo as notas');
      const notas = await deu('notas', () => ia?.notas(frases, sinal, (f) => passo(f)) ?? null);
      if (!vivo()) return;
      if (notas) v.t.fala.notas = notas; else faltas.push(notas === null ? 'Saiu só a transcrição: o resumo, os pontos e as tarefas quem escreve é a IA, e nenhuma está ligada.' : 'Saiu só a transcrição: a IA não respondeu na hora de escrever o resumo. Peça de novo, que eu já ouvi.');
      const dito = paragrafos(frases).map((x) => x.texto).join('\n\n');
      if (dito.length <= MOSTRA_DITO) v.t.fala.dito = dito;
      await salvar(notas ? ' - notas.docx' : ' - transcrição.docx', await fazerDocumento('.docx', base, documentoDasNotas(base, dura, frases, notas ?? undefined)));
      await this.olharVideos();
      return this.acabar(v, 'pronto', faltas.join(' '));
    }
    const linhas = linhasDaLegenda(palavras);
    await salvar('.srt', emSrt(linhas));
    for (const idioma of p.idiomas) {
      const nome = nomeDoIdioma(idioma);
      proxima(`Traduzindo a legenda para ${nome}`);
      const r = await deu('traduzir', () => ia?.traduzir(linhas, nome, sinal, (f) => passo(f)) ?? null);
      if (!vivo()) return;
      if (!r) { faltas.push(r === null ? `Sem uma IA ligada eu não traduzo para ${nome}.` : `A tradução para ${nome} não saiu: a IA não respondeu.`); continue; }
      if (r.faltou) faltas.push(`Na legenda em ${nome}, ${r.faltou === 1 ? 'uma linha ficou' : `${r.faltou} linhas ficaram`} sem tradução.`);
      await salvar(` (${nome}).srt`, emSrt(r.linhas));
    }
    if (escreve) {
      proxima('Escrevendo os títulos, a descrição e os capítulos');
      const textos = await deu('textos', () => ia?.textos(frases, dura, sinal, (f) => passo(f)) ?? null);
      if (!vivo()) return;
      if (textos && !textos.capitulos.length && temCapitulos(dura)) faltas.push('Os capítulos não saíram: a IA não achou três assuntos, e o YouTube só aceita a partir de três.');
      if (textos) { v.t.fala.textos = textos; await salvar(' - para publicar.txt', textoDosTextos(p.nome, textos)); } else faltas.push(textos === null ? 'Saiu só a legenda: os títulos, a descrição e os capítulos quem escreve é a IA, e nenhuma está ligada.' : 'Saiu só a legenda: a IA não respondeu na hora de escrever os textos. Peça de novo, que eu já ouvi.');
    }
    await this.olharVideos();
    this.acabar(v, 'pronto', faltas.join(' '));
  }

  /** O arquivo novo nasce com outro nome e só ganha o dele inteiro: quem abre a pasta no meio não pega um vídeo quebrado. O original só é lido. */
  private async converter(v: Vivo, p: PedidoDeConversao): Promise<void> {
    const { caminho: original, nome, mais = [], ...conversao } = p, todos = [original, ...mais.map((m) => m.caminho)], comeco = Date.now(), sinal = v.corte.signal, vivo = (): boolean => VIVOS.has(v.t.estado), tipo: TipoDeCriacao = soSom(p.para) ? 'som' : p.para === 'gif' ? 'imagem' : 'video';
    v.t.estado = 'rodando';
    this.andou(v, mais.length ? 'Abrindo os arquivos' : 'Abrindo o arquivo', 0);
    let antes = 0;
    for (const c of todos) antes += (await stat(c).catch(() => { throw new ErroFerramenta(mais.length ? `O ${basename(c)} não está mais lá.` : 'Esse arquivo não está mais lá.'); })).size;
    const pasta = await this.o.saida(tipo), base = nomeDoConvertido(basename(nome, extname(nome)).slice(0, 120), p, mais.length > 0);
    await mkdir(pasta, { recursive: true });
    const parcial = join(pasta, `${base}.${randomBytes(4).toString('hex')}.parcial`), arquivo = await open(parcial, 'wx+'), destino: Destino = { arquivo, teto: p.ateMb ? p.ateMb * 1_000_000 : Math.max(8 * 1024 ** 3, antes * 2 + 1024 ** 3) };
    try {
      const visto = await this.o.converter!(todos, conversao, destino, sinal, (f) => { if (!vivo()) return; this.andou(v, mais.length ? 'Juntando' : 'Convertendo', f); v.t.leva = f > 0.03 ? Math.round((Date.now() - comeco) / 1000 / f) : 0; });
      await arquivo.close();
      if (!vivo()) return;
      if (!visto) throw new ErroFerramenta('Para converter eu preciso da janela do Menoli aberta. Abra e peça de novo.');
      const caminho = await salvarSemSubstituir(pasta, (vez) => `${base}${vez > 1 ? ` (${vez})` : ''}.${p.para}`, Buffer.alloc(0));
      await rename(parcial, caminho).catch(async (e: unknown) => { await rm(caminho, { force: true }); throw e; });
      v.t.convertido = { nome: basename(caminho), para: p.para, antes, depois: destino.inteiro!, dura: visto.duracao, largura: visto.largura, altura: visto.altura, ...(mais.length ? { juntou: todos.length } : {}), nota: visto.nota ?? '' };
      this.pronto(v, caminho, tipo === 'imagem' ? undefined : tipo, visto.imagens[0]?.dados);
      await this.olharVideos();
      this.acabar(v, 'pronto', visto.nota ?? '');
    } finally {
      await arquivo.close().catch(() => undefined);
      await rm(parcial, { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    }
  }

  private vozesDe(v: Vivo): VozEmbutida[] { const n = this.o.narrar; return n ? escolherVozes(lerRoteiro(v.p.descricao).pessoas, v.p.vozes ?? [], n.deSempre(), n.prontas()) : []; }
  /** Uma frase de cada vez: a conversa continua podendo falar no meio. */
  private async narrar(v: Vivo): Promise<void> {
    const n = this.o.narrar!, { trechos } = lerRoteiro(v.p.descricao), vozes = this.vozesDe(v), total = trechos.reduce((s, t) => s + t.texto.length, 0);
    if (!vozes.length) throw new ErroFerramenta(SEM_VOZES);
    if (!total) throw new ErroFerramenta('Não achei nada para dizer nesse texto.');
    const desenhos = v.p.cenas ? await this.desenhar(v, trechos) : null;
    if (!VIVOS.has(v.t.estado)) return;
    v.t.estado = 'rodando';
    if (desenhos) this.etapa(v, this.daVoz(v), duraUns(trechos) / 2, '', v.t.leva !== undefined);
    this.andou(v, 'Preparando a voz', 0);
    // Trocar de voz no meio ficaria no áudio. Então quem não couber na placa troca antes de começar.
    let trocou = '';
    for (const [i, voz] of vozes.entries()) if (usaPlaca(voz) && !await n.podeUsar(voz.id)) {
      const leve = n.prontas().filter((x) => x.pacote === 'leve' && !vozes.includes(x)), outra = leve.find((x) => x.id === vozLeveParecida(voz.id)) ?? leve[0];
      if (!outra) throw new ErroFerramenta(`A placa de vídeo está ocupada agora, e a voz ${voz.nome} precisa dela.`);
      vozes[i] = outra;
      trocou = 'A placa de vídeo estava ocupada, então usei uma voz leve.';
    }
    const ditos: Dito[] = [], comeco = Date.now();
    let feito = 0;
    for (const t of trechos) {
      if (!VIVOS.has(v.t.estado)) return;
      const voz = vozes[t.quem]!;
      // Um jogo ou uma gravação que abriu no meio leva a placa, e a narração continua depois dele.
      while (usaPlaca(voz) && !v.forcar && !await n.podeUsar(voz.id)) {
        if (v.t.agora !== ESPERA_A_PLACA) { v.t.agora = ESPERA_A_PLACA; this.o.mudou(); }
        await new Promise((ok) => setTimeout(ok, this.o.esperaDaPlaca ?? 4000));
        if (!VIVOS.has(v.t.estado)) return;
      }
      const diz = (): Promise<{ taxa: number; pcm: Int16Array }> => n.dizer(t.texto, voz.id, v.corte.signal);
      const dito = await diz().catch(() => (v.corte.signal.aborted ? null : diz())).catch((e: unknown) => { if (v.corte.signal.aborted) return null; console.error('[narracao]', voz.id, e instanceof Error ? e.name : ''); throw new ErroFerramenta('A voz parou no meio. Tente de novo ou escolha outra voz.'); });
      if (!dito || !VIVOS.has(v.t.estado)) return;
      const { taxa, pcm } = dito;
      ditos.push({ ...t, taxa, pcm });
      feito += t.texto.length;
      this.andou(v, 'Gravando a narração', Math.min(0.99, feito / total));
    }
    const soVoz = montar(ditos);
    if (!soVoz.tempos.length) throw new ErroFerramenta('O áudio saiu mudo. Tente de novo ou escolha outra voz.');
    const falou = (Date.now() - comeco) / 1000;
    v.gasto += falou;
    const { pronta, falta } = await this.comMusica(v, soVoz), filme = v.p.filme && VIVOS.has(v.t.estado) ? await this.emFilme(v, pronta, soVoz, trechos, desenhos) : null;
    if (!VIVOS.has(v.t.estado)) return;
    if (v.p.filme && !filme?.pronta) { delete v.t.filme; trocou = [filme?.falta ?? '', trocou].filter(Boolean).join(' '); }
    if (falta) { delete v.t.trilha; trocou = [trocou, falta].filter(Boolean).join(' '); }
    if (desenhos?.falta) trocou = [trocou, desenhos.falta].filter(Boolean).join(' ');
    const pasta = await this.o.saida(filme?.pronta ? 'video' : 'som'), quando = this.agora(), tipo = filme?.pronta ? 'mp4' : 'wav';
    const caminho = await salvarSemSubstituir(pasta, (vez) => nomeDaCaptura('Narração', quando, tipo, vez), filme?.pronta ?? emWav(pronta.pcm.buffer as ArrayBuffer, pronta.taxa));
    await writeFile(`${caminho.slice(0, -4)}.srt`, legendaDa(pronta, filme?.palavras), { flag: 'wx' }).catch(() => undefined);
    this.pronto(v, caminho, filme?.pronta ? 'video' : 'som', filme?.mini);
    v.t.segundos = Math.round(pronta.pcm.length / pronta.taxa);
    this.usados.set('vozes', Date.now());
    await this.aprender('vozes', falou, v.t.vezes);
    await this.olharGaleria();
    this.acabar(v, 'pronto', trocou);
  }

  /** A música atrás da voz. Se não der, a narração continua valendo sem ela. */
  private async comMusica(v: Vivo, voz: Pronto): Promise<{ pronta: Pronto; falta?: string }> {
    const m = v.p.trilha;
    if (!m) return { pronta: voz };
    this.andou(v, 'Juntando a música', 0.99);
    try {
      const som = await this.o.misturar?.(pacoteDaMistura(voz, await readFile(m.caminho), m.volume), amostrasDaMistura(voz.pcm.length, voz.taxa) * 2, v.corte.signal);
      if (!som) return { pronta: voz, falta: 'Ficou sem a música de fundo: para juntar as duas eu preciso da janela do Menoli aberta.' };
      return { pronta: { taxa: taxaDaMistura(voz.pcm.length, voz.taxa), pcm: new Int16Array(new Uint8Array(som).buffer), tempos: voz.tempos } };
    } catch (e) {
      if (!v.corte.signal.aborted) console.error('[narracao, musica]', e instanceof ErroFerramenta ? e.message : (e as NodeJS.ErrnoException).code ?? 'erro');
      return { pronta: voz, falta: `Ficou sem a música de fundo: ${e instanceof ErroFerramenta ? e.message.charAt(0).toLowerCase() + e.message.slice(1) : 'não consegui abrir ela.'}` };
    }
  }

  /** As palavras na tela, na hora em que são ditas. Se não der, o áudio continua valendo: gravar de novo levaria minutos. */
  private async emFilme(v: Vivo, pronta: Pronto, soVoz: Pronto, trechos: readonly Trecho[], desenhos: Desenhos | null): Promise<{ pronta?: Buffer; mini?: string; falta?: string; palavras?: Palavra[] }> {
    const dura = pronta.pcm.length / pronta.taxa, { forma } = v.p, fundos = desenhos?.fundos ?? v.p.fundos?.slice(0, MAX_FUNDOS) ?? [];
    if (dura > MAX_FILME_S) return { falta: `Ficou só o áudio: o vídeo vai até ${MAX_FILME_S / 60} minutos.` };
    if (desenhos) this.etapa(v, duraUns(trechos) / 2, 0, '', v.t.leva !== undefined);
    const ouvidas = await this.aHoraDasPalavras(v, soVoz);
    if (!VIVOS.has(v.t.estado)) return {};
    this.andou(v, 'Montando o vídeo', 0);
    try {
      const palavras = palavrasDe(soVoz, ouvidas);
      const imagens = await Promise.all(fundos.map((f) => ('caminho' in f ? readFile(f.caminho) : Buffer.from(f.colada, 'base64'))));
      const blocos = blocosDe(palavras, forma, dura), { pessoas } = lerRoteiro(v.p.descricao);
      const cortes = desenhos?.cortes ?? (imagens.length <= trechos.length ? partir(trechos, imagens.length) : null);
      const pacote = empacotar({ forma, taxa: pronta.taxa, dura, pessoas, blocos, trocas: cortes ? trocasDosCortes(cortes, pronta) : trocasDe(blocos, imagens.length, dura) }, pronta.pcm, imagens);
      const r = await this.o.filmar?.(pacote, v.corte.signal, (feito) => { if (v.t.estado === 'rodando') this.andou(v, 'Montando o vídeo', Math.min(0.99, feito)); });
      return r ? { ...r, palavras } : { falta: 'Ficou só o áudio: para montar o vídeo eu preciso da janela do Menoli aberta. Abra e peça de novo.' };
    } catch (e) {
      if (v.corte.signal.aborted) return {};
      console.error('[narracao, video]', e instanceof ErroFerramenta ? e.message : (e as NodeJS.ErrnoException).code ?? 'erro');
      return { falta: `Ficou só o áudio. ${e instanceof ErroFerramenta ? e.message : 'Não consegui montar o vídeo.'}` };
    }
  }
  /** A escuta ouve a narração pronta para a palavra certa acender na hora certa. Sem ela, a hora vem da conta pelo som. */
  private async aHoraDasPalavras(v: Vivo, soVoz: Pronto): Promise<Ouvida[]> {
    const { ouvir } = this.o.narrar ?? {};
    if (!ouvir || !this.o.filmar) return [];
    const nome = 'Acertando a hora de cada palavra';
    this.andou(v, nome, 0);
    return ouvir(soVoz, v.corte.signal, (feito) => { if (v.t.estado === 'rodando') this.andou(v, nome, Math.min(0.99, feito)); }).catch((e: unknown) => { if (!v.corte.signal.aborted) console.error('[narracao, palavras]', e instanceof Error ? e.name : 'erro'); return []; });
  }
  /** Uma imagem nova para cada parte da história. A primeira tem que sair; daí em diante, no lugar da que falhar fica a anterior. */
  private async desenhar(v: Vivo, trechos: readonly Trecho[]): Promise<Desenhos | null> {
    const { modelo, quantas } = v.p.cenas!, m = modeloDeImagem(modelo)!, cortes = partir(trechos, quantasCenas(trechos, quantas)), vivo = (): boolean => VIVOS.has(v.t.estado);
    const depois = this.daVoz(v) + duraUns(trechos) / 2;
    /** Só o tempo de quando o modelo já está na memória se multiplica. A primeira cena paga também a leitura dele. */
    const cena = (i: number, nome: string): void => { const uma = this.tempos[modelo] ?? 90; this.etapa(v, uma + this.aMais(modelo), uma * (cortes.length - i - 1) + depois, nome, this.tempos[modelo] !== undefined); };
    Object.assign(v.t, { estado: 'rodando', cenas: cortes.length });
    cena(0, 'Escrevendo as cenas');
    await this.medir();
    const cenas = await this.o.escreverCenas?.(partesDe(trechos, cortes), v.p, v.corte.signal).catch((e: unknown) => { if (!v.corte.signal.aborted) console.error('[historia, cenas]', e instanceof Error ? e.name : 'erro'); return undefined; });
    if (!vivo()) return null;
    if (!cenas) throw new ErroFerramenta('A IA não respondeu na hora de escrever as cenas. Tente de novo, ou escolha você as imagens.');
    // A mesma semente ajuda o traço e as cores a continuarem parecidos de uma imagem para a outra.
    const semente = randomInt(1, 2 ** 31), certos: number[] = [], faltam: number[] = [];
    for (const [i, descricao] of cenas.entries()) {
      if (!await this.passarAVez(v)) return null;
      if (!i) delete v.fase;
      cena(i, `Desenhando a cena ${i + 1} de ${cenas.length}`);
      try {
        const caminho = await this.umaCena(v, m.id, m.placaMb, descricao, semente);
        if (!caminho) return null;
        v.cenas.push(caminho);
        certos.push(cortes[i]!);
      } catch (e) {
        if (!vivo()) return null;
        if (!v.cenas.length) throw e;
        console.error('[historia, cena]', e instanceof ErroFerramenta ? e.message : (e as NodeJS.ErrnoException).code ?? 'erro');
        faltam.push(i + 1);
      }
    }
    v.t.cenas = v.cenas.length;
    return {
      fundos: v.cenas.map((caminho) => ({ caminho })), cortes: certos,
      falta: !faltam.length ? '' : faltam.length === 1 ? `A cena ${faltam[0]} não saiu, e a anterior ficou no lugar dela.` : `As cenas ${faltam.join(', ').replace(/, (\d+)$/, ' e $1')} não saíram, e as anteriores ficaram no lugar delas.`,
    };
  }
  /** Vazio quando a pessoa parou no meio. */
  private async umaCena(v: Vivo, modelo: ModeloDoEstudioId, placaMb: number, descricao: string, semente: number): Promise<string> {
    const recusa = recusaDoEstudio('criar', descricao);
    if (recusa) throw new ErroFerramenta(recusa);
    const placa = this.maquina.placaMb > 0, obra = join(this.o.pasta(), `obra-${v.t.id}`), p: PedidoDoEstudio = { fazer: 'criar', modelo, titulo: '', descricao, forma: v.p.forma, quantas: 1 };
    if (placa) await this.o.liberar?.(placaMb).catch(() => undefined);
    try {
      await mkdir(obra, { recursive: true });
      await writeFile(join(obra, 'descricao.txt'), descricao);
      const comeco = Date.now();
      await this.rodar(v, argumentosDoEstudio(p, { modelo: (nome) => `../modelos/${nome}`, descricao: 'descricao.txt', previa: 'previa.png', saida: 'pronta.png' }, placa, semente), obra, join(obra, 'previa.png'), p);
      if (!VIVOS.has(v.t.estado)) return '';
      const levou = (Date.now() - comeco) / 1000;
      v.gasto += levou;
      await this.aprender(modelo, levou, 1);
      const caminho = (await this.levar(obra))[0]!;
      this.o.salvou(caminho);
      await this.olharGaleria();
      return caminho;
    } finally {
      if (v.t.previa) this.enderecos.delete(v.t.previa);
      delete v.t.previa;
      this.o.devolver?.();
      await rm(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    }
  }
  /** Entre uma cena e outra, o jogo ou a gravação que abriu passa na frente. Falso quando a pessoa parou. */
  private async passarAVez(v: Vivo): Promise<boolean> {
    while (!this.o.nuvem && !v.forcar && VIVOS.has(v.t.estado) && await olharPrograma(this.o.pc)) {
      if (!VIVOS.has(v.t.estado)) return false;
      if (v.t.estado !== 'esperando') { Object.assign(v.t, { estado: 'esperando', agora: ESPERA_O_PC }); this.o.mudou(); }
      for (let i = 0; i < 20 && VIVOS.has(v.t.estado) && !v.forcar; i++) await new Promise((ok) => setTimeout(ok, (this.o.esperaDaPlaca ?? 4000) / 5));
    }
    if (v.t.estado === 'esperando') v.t.estado = 'rodando';
    return VIVOS.has(v.t.estado);
  }
  /** Dentro de um pedido com várias etapas, o andamento é o do pedido inteiro. */
  private andou(v: Vivo, agora: string, feito: number): void {
    const f = v.fase;
    Object.assign(v.t, f ? { agora: f.nome ?? agora, feito: f.de + (f.ate - f.de) * Math.min(1, feito) } : { agora, feito });
    this.o.mudou();
  }

  /** As últimas imagens que ele criou, da mais antiga para a mais nova. */
  async ultimasImagens(quantas: number): Promise<string[]> {
    await this.olharGaleria();
    return this.galeria.filter((g) => !g.tipo).slice(0, quantas).reverse().flatMap((g) => this.caminhoDe(g.id) ?? []);
  }

  private rodar(v: Vivo, args: string[], obra: string, previa: string, p = v.p): Promise<void> {
    const motor = this.motorDe(p.modelo as ModeloDoEstudioId)!;
    const programa = join(this.o.pasta(), motor.pasta, motor.precisa[0]!);
    const filho = (this.o.abrir ?? ((p, a, pasta) => spawn(p, a, { cwd: pasta, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })))(programa, args, obra);
    v.filho = filho;
    // Abaixo do normal: o resto do computador continua solto enquanto ele desenha.
    if (filho.pid) try { setPriority(filho.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* fica como está */ }
    const video = modeloDeVideo(p.modelo);
    const som = modeloDeSom(p.modelo) ? new LeitorDoSom() : null;
    const leitor = video ? new LeitorDeAndamento(video.passos, video.barras, 'video') : new LeitorDeAndamento(modeloDeImagem(p.modelo)?.passos ?? 0, p.quantas, p.fazer === 'aumentar' ? 'aumento' : 'imagem');
    let fim = '', olhando = false;
    const olharPrevia = async (): Promise<void> => {
      if (olhando) return;
      olhando = true;
      const b = await readFile(previa).catch(() => null);
      olhando = false;
      if (!b || !inteira(b) || v.t.estado !== 'rodando') return;
      if (v.t.previa) this.enderecos.delete(v.t.previa);
      v.t.previa = randomBytes(24).toString('base64url');
      this.previas = { id: v.t.previa, dados: b };
      this.o.mudou();
    };
    const ouvir = (b: Buffer): void => {
      const texto = b.toString('utf8');
      fim = (fim + texto).slice(-6000);
      if (som) { if (som.ler(texto) && v.t.estado === 'rodando') { v.t.agora = som.etapa; this.o.mudou(); } return; }
      if (!leitor.ler(texto) || v.t.estado !== 'rodando') return;
      this.andou(v, leitor.agora.etapa, leitor.agora.feito);
      void olharPrevia();
    };
    filho.stdout?.on('data', ouvir);
    filho.stderr?.on('data', ouvir);
    // Este programa não diz quanto falta. Dá para estimar pelo tempo da última vez.
    const costuma = som ? this.quantoLeva(p.modelo, v.t.vezes) ?? 0 : 0, comecou = Date.now();
    const relogio = costuma > 2 ? setInterval(() => { if (v.t.estado !== 'rodando') return; v.t.feito = Math.min(0.95, (Date.now() - comecou) / 1000 / costuma); this.o.mudou(); }, 1000) : undefined;
    return new Promise<void>((ok, falha) => {
      filho.once('error', (e) => { console.error('[estudio]', (e as NodeJS.ErrnoException).code ?? e.name); falha(new ErroFerramenta('O programa do Estúdio não abriu. Apague o modelo e baixe de novo.')); });
      filho.once('close', (codigo) => {
        delete v.filho;
        if (codigo === 0 || !VIVOS.has(v.t.estado)) return ok();
        falha(new ErroFerramenta(motivoDaFalha(fim, this.maquina)));
      });
    }).finally(() => clearInterval(relogio));
  }
  /** Só a última: ela muda a cada passo. */
  private previas: { id: string; dados: Buffer } | null = null;

  /** Leva as prontas para a pasta de imagens da pessoa, sem nunca substituir nada. */
  private async guardar(v: Vivo, obra: string): Promise<string> { for (const caminho of await this.levar(obra)) this.pronto(v, caminho); return ''; }
  private async levar(obra: string): Promise<string[]> {
    const prontas = (await readdir(obra)).filter((n) => /^pronta.*\.png$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (!prontas.length) throw new ErroFerramenta('O programa terminou sem entregar a imagem. Tente de novo.');
    const pasta = await this.o.saida('imagem'), quando = this.agora(), caminhos: string[] = [];
    for (const n of prontas) caminhos.push(await salvarSemSubstituir(pasta, (vez) => nomeDaCaptura('Imagem', quando, 'png', vez), await readFile(join(obra, n))));
    return caminhos;
  }
  /** Fica em WAV, sem perda nenhuma: todo editor de vídeo e todo tocador abrem. */
  private async guardarSom(v: Vivo, obra: string): Promise<string> {
    const pronta = await readFile(join(obra, 'pronta.wav')).catch(() => null);
    if (!pronta || pronta.length < 1000 || pronta.toString('latin1', 0, 4) !== 'RIFF') throw new ErroFerramenta('O programa terminou sem entregar o som. Tente de novo.');
    if (mudo(pronta)) throw new ErroFerramenta('O som saiu mudo. Tente de novo ou escolha outro modelo.');
    const pasta = await this.o.saida('som'), quando = this.agora();
    this.pronto(v, await salvarSemSubstituir(pasta, (vez) => nomeDaCaptura(v.p.fazer === 'musica' ? 'Música' : 'Efeito', quando, 'wav', vez), pronta), 'som');
    return '';
  }
  /** O programa entrega os quadros soltos dentro de um AVI, que quase nada abre. A janela passa para MP4. */
  private async guardarVideo(v: Vivo, obra: string): Promise<string> {
    const cru = await readFile(join(obra, 'pronta.avi')).catch(() => { throw new ErroFerramenta('O programa terminou sem entregar o vídeo. Tente de novo.'); });
    Object.assign(v.t, { agora: 'Passando para MP4', feito: 0.98 });
    this.o.mudou();
    let falta = SEM_JANELA;
    const mp4 = await this.o.emMp4(cru, v.corte.signal).catch((e: unknown) => { if (!v.corte.signal.aborted) console.error('[estudio, mp4]', e instanceof ErroFerramenta ? e.message : 'erro'); falta = NAO_TROCOU; return null; });
    if (v.corte.signal.aborted) return '';
    if (!mp4) this.faltaMp4 = true;
    const pasta = await this.o.saida('video'), quando = this.agora();
    this.pronto(v, await salvarSemSubstituir(pasta, (vez) => nomeDaCaptura('Vídeo', quando, mp4 ? 'mp4' : 'avi', vez), mp4?.pronta ?? cru), 'video', mp4?.mini ?? '');
    return mp4 ? '' : falta;
  }
  private pronto(v: Vivo, caminho: string, tipo?: 'video' | 'som', mini?: string): void {
    v.caminhos.push(caminho);
    v.t.imagens.push({ id: this.enderecar(caminho), nome: basename(caminho), ...(tipo ? { tipo } : {}) });
    this.o.salvou(caminho, mini);
  }

  /** Entrega uma imagem, um vídeo ou um som pelo endereço sorteado dele. O vídeo vai em pedaços, para dar para pular de um ponto a outro. */
  async servir(id: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>): Promise<boolean> {
    if (this.previas?.id === id) {
      res.writeHead(200, { ...cab, 'content-type': this.previas.dados[0] === 0x89 ? 'image/png' : 'image/webp', 'content-length': this.previas.dados.length, 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : this.previas.dados);
      return true;
    }
    const caminho = this.enderecos.get(id);
    const s = caminho ? await stat(caminho).catch(() => null) : null;
    if (!caminho || !s?.isFile()) return false;
    const parte = pedaco(req.headers.range, s.size);
    if (parte === 'fora') { res.writeHead(416, { ...cab, 'content-range': `bytes */${s.size}` }).end(); return true; }
    const { de, ate } = parte ?? { de: 0, ate: s.size - 1 };
    res.writeHead(parte ? 206 : 200, { ...cab, 'content-type': TIPOS[extname(caminho).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': ate - de + 1, 'cache-control': 'private, max-age=3600', ...(parte ? { 'content-range': `bytes ${de}-${ate}/${s.size}` } : {}) });
    if (req.method === 'HEAD' || !s.size) { res.end(); return true; }
    const fluxo = createReadStream(caminho, { start: de, end: ate });
    // Quem pulou para outro ponto do vídeo larga este pedaço no meio: o arquivo não pode ficar aberto.
    res.on('close', () => fluxo.destroy());
    fluxo.on('error', () => res.destroy()).pipe(res);
    return true;
  }

  /** Apaga o modelo, se ele não estiver trabalhando. */
  remover(id: ModeloDoEstudioId): boolean {
    if (this.vivos.some((v) => VIVOS.has(v.t.estado) && (v.p.modelo === id || v.p.cenas?.modelo === id))) return false;
    this.instaladores[id].remover();
    return true;
  }

  fechar(): void {
    this.fechado = true;
    clearTimeout(this.relogio);
    for (const i of Object.values(this.instaladores)) i.cancelar();
    for (const v of this.vivos) this.parar(v.t.id);
  }
}
