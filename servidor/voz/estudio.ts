import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { MEMORIA_MB, pacoteDaVoz, PACOTES, TEXTO_REFERENCIA, type PacoteId } from '../../nucleo/vozes';
import { arquivoDoPacote, PROGRAMA_ESTUDIO } from './modelos';

const PARADO_MS = 10 * 60_000;
/** O servidor de voz não solta o modelo sozinho: quem decide é o VozPronta. */
const NUNCA_MS = 2_000_000_000;
/** Gravador, editores e quem renderiza têm preferência na placa de vídeo. */
const OCUPAM = /^(?:obs64|obs32|adobe premiere pro|afterfx|resolve|capcut|blender|ffmpeg)\.exe$/i;

interface Motor { familia: string; taxa: number; inteiro?: boolean; carregar?: Record<string, string>; pedido?: Record<string, unknown>; padrao?: Record<string, string> }
const MOTORES: Record<PacoteId, Motor> = {
  qwen: { familia: 'qwen3_tts', taxa: 24_000, pedido: { language: 'Portuguese' } },
  vox: { familia: 'voxcpm2', taxa: 48_000, padrao: { retry_badcase: 'false' } },
  imita: { familia: 'qwen3_tts', taxa: 24_000, pedido: { language: 'Portuguese' } },
  chatterbox: { familia: 'chatterbox', taxa: 24_000, inteiro: true, pedido: { language: 'pt' } },
  pocket: { familia: 'pocket_tts', taxa: 24_000, carregar: { 'pocket_tts.language': 'portuguese' } },
};

/** Como cada voz é feita: por descrição, seguindo um áudio nosso ou pronta no modelo. */
type Receita = { descricao: string; semente?: number } | { referencia: string } | { pronta: string };
const BR = 'natural Brazilian Portuguese accent.';
export const RECEITAS: Readonly<Record<number, Receita>> = {
  11: { descricao: `An adult Brazilian man with a calm, deep, steady and confident voice, ${BR}` },
  12: { descricao: 'A young Brazilian male content creator, lively and energetic, smiling voice. Speaks only Brazilian Portuguese.', semente: 21 },
  13: { descricao: `A young Brazilian woman, warm, light and friendly conversational voice, ${BR}` },
  14: { descricao: `An adult Brazilian woman with a calm, soft and elegant voice, ${BR}` },
  15: { referencia: 'homem-calmo' }, 16: { referencia: 'mulher-jovem' }, 17: { referencia: 'mulher-calma' }, 18: { referencia: 'mulher-animada' }, 19: { referencia: 'robo' },
  20: { referencia: 'homem-calmo' }, 21: { referencia: 'mulher-descontraida' }, 22: { referencia: 'mulher-calma' }, 23: { referencia: 'mulher-jovem' },
  24: { referencia: 'mulher-descontraida' }, 25: { referencia: 'mulher-calma' },
  26: { pronta: 'marius' }, 27: { pronta: 'rafael' }, 28: { pronta: 'vera' }, 29: { pronta: 'anna' },
};

export interface SomDeEstudio { taxa: number; pedacos: AsyncGenerator<Uint8Array> }

const rodar = (cmd: string, args: string[]): Promise<string> => new Promise((ok) => {
  execFile(cmd, args, { windowsHide: true, timeout: 4000, maxBuffer: 4_000_000 }, (e, saida) => ok(e ? '' : String(saida)));
});
const portaLivre = (): Promise<number> => new Promise((ok, falha) => {
  const s = createServer();
  s.once('error', falha);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

/** Tira o cabeçalho de um WAV de 16 bits. */
export function abrirWav(b: Buffer): { taxa: number; pcm: Buffer } {
  if (b.toString('latin1', 0, 4) !== 'RIFF') throw new Error('A voz não devolveu um áudio.');
  let taxa = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const nome = b.toString('latin1', p, p + 4);
    const n = b.readUInt32LE(p + 4);
    if (nome === 'fmt ') { if (b.readUInt16LE(p + 10) !== 1 || b.readUInt16LE(p + 22) !== 16) throw new Error('Formato de áudio inesperado.'); taxa = b.readUInt32LE(p + 12); }
    if (nome === 'data' && taxa) return { taxa, pcm: b.subarray(p + 8, Math.min(b.length, p + 8 + n)) };
    p += 8 + n + (n % 2);
  }
  throw new Error('O áudio veio incompleto.');
}

export interface OlhosDoPc { programas(): Promise<string>; memoriaLivre(): Promise<string>; /** Jogo em tela cheia na frente. */ jogando?(): boolean }
export const memoriaDoPacote = (p: PacoteId): number => MEMORIA_MB[p];
/** Verdadeiro quando gravador, editor, render ou jogo está com a placa. */
export async function olharPrograma(pc: OlhosDoPc): Promise<boolean> {
  if (pc.jogando?.()) return true;
  return (await pc.programas()).split('\n').some((l) => OCUPAM.test(l.slice(1, l.indexOf('"', 1))));
}
export const pcDeVerdade: OlhosDoPc = {
  programas: () => rodar('tasklist', ['/fo', 'csv', '/nh']),
  memoriaLivre: () => rodar('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits']),
};

/** Voz de estúdio: um processo escondido com um modelo carregado. */
export class VozEstudio {
  /** Dois processos podem abrir juntos numa troca, cada um com o seu arquivo. */
  private static n = 0;
  private filho: ChildProcess | null = null;
  private ligando: Promise<string> | null = null;
  private pacote: PacoteId | null = null;
  private usadoEm = 0;
  /** Voz que já falou desde que abriu. Outra voz do mesmo modelo ainda precisa preparar a referência dela, uns 2 s. */
  private pronto: number | null = null;
  private aquecendo: AbortController | null = null;
  private soltarNoFim = false;
  private esperando = 0;
  private reservada = false;
  private falando = 0;
  private visto = { em: 0, ocupada: false, mb: Number.NaN };

  constructor(private readonly base: () => string, private readonly dados: string, private readonly referencias: string, private readonly pc: OlhosDoPc = pcDeVerdade, private readonly aoCarregar: (sim: boolean) => void = () => undefined, private readonly sempre: () => boolean = () => false) {}

  estaPronta(voz: number): boolean { const p = pacoteDaVoz(voz); return p !== null && this.pronto === voz && this.carregado(p); }
  get pacoteAberto(): PacoteId | null { return this.filho ? this.pacote : null; }
  /** Voz pronta para falar já, ou nulo. */
  get vozAtual(): number | null { return this.pronto !== null && this.estaPronta(this.pronto) ? this.pronto : null; }
  get aberto(): boolean { return this.filho !== null; }
  private carregado(p: PacoteId): boolean { return this.filho !== null && this.pacote === p && (this.sempre() || Date.now() - this.usadoEm < PARADO_MS); }

  /** Guarda a placa para outro modelo que está carregando. Ao soltar, olha a memória de novo. */
  reservar(sim: boolean): void { this.reservada = sim; this.visto.em = 0; }

  /** Falso quando a placa está ocupada: aí a voz leve assume. */
  async podeUsar(voz: number): Promise<boolean> {
    const p = pacoteDaVoz(voz);
    if (!p) return false;
    if (!PACOTES.find((x) => x.id === p)!.placa) return true;
    if (this.reservada) return false;
    // Com a voz carregada, quem olha a placa é o VozPronta, de tempos em tempos. Aqui custaria meio segundo por resposta.
    if (this.carregado(p) && !this.visto.ocupada) return true;
    if (Date.now() - this.visto.em > 15_000) {
      const [ocupada, memoria] = await Promise.all([olharPrograma(this.pc), this.pc.memoriaLivre()]);
      this.visto = { em: Date.now(), ocupada, mb: Number.parseInt(memoria, 10) };
    }
    if (this.visto.ocupada) { this.soltar(); return false; }
    return !(this.visto.mb < MEMORIA_MB[p]);
  }

  /** Solta a placa. Espera a frase que está sendo gerada, que leva poucos segundos, mas não um modelo ainda carregando. */
  soltar(): void {
    this.visto.em = 0;
    if (this.falando && !this.aquecendo) this.soltarNoFim = true; else this.fechar();
  }

  private ligar(p: PacoteId): Promise<string> {
    if (this.pacote !== p) this.encerrarProcesso();
    this.pacote = p;
    this.ligando ??= this.abrir(p).catch((e: unknown) => { this.encerrarProcesso(); throw e; });
    return this.ligando;
  }

  private async abrir(pacote: PacoteId): Promise<string> {
    const base = this.base();
    const porta = await portaLivre();
    const m = MOTORES[pacote];
    const placa = PACOTES.find((x) => x.id === pacote)!.placa;
    mkdirSync(this.dados, { recursive: true });
    const config = join(this.dados, `voz-estudio${(VozEstudio.n = 1 - VozEstudio.n) || ''}.json`);
    writeFileSync(config, JSON.stringify({
      host: '127.0.0.1', port: porta, backend: placa ? 'vulkan' : 'cpu', ...(placa ? {} : { threads: 4 }), lazy_load: true, max_loaded_models: 1, idle_unload_ms: NUNCA_MS,
      models: [{ id: 'estudio', family: m.familia, path: join(base, arquivoDoPacote(pacote)), task: 'tts', mode: m.inteiro ? 'offline' : 'streaming', ...(m.padrao ? { default_request_options: m.padrao } : {}), ...(m.carregar ? { load_options: m.carregar } : {}) }],
    }));
    const p = spawn(join(base, PROGRAMA_ESTUDIO), ['--config', config, '--no-ui'], { windowsHide: true, stdio: 'ignore' });
    this.filho = p;
    let morreu = false;
    const caiu = () => { morreu = true; if (this.filho === p) { this.filho = null; this.ligando = null; this.pronto = null; } };
    p.once('error', caiu);
    p.once('exit', caiu);
    const url = `http://127.0.0.1:${porta}`;
    for (let i = 0; i < 100 && !morreu; i++) {
      if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) return url;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw new Error('A voz de estúdio não abriu.');
  }

  private pedido(voz: number): Record<string, unknown> {
    const r = RECEITAS[voz];
    if (!r) throw new Error('Essa voz não existe.');
    if ('descricao' in r) return { seed: r.semente ?? 7, options: { instruct: r.descricao } };
    if ('pronta' in r) return { voice: r.pronta };
    const ref = join(this.referencias, `${r.referencia}.wav`);
    if (!existsSync(ref)) throw new Error('Falta o áudio de referência desta voz.');
    return { seed: 7, voice_ref: ref, ...(pacoteDaVoz(voz) === 'chatterbox' ? {} : { reference_text: TEXTO_REFERENCIA }) };
  }

  /** Avisa uma vez só, mesmo com o aquecimento e a primeira frase esperando juntos. */
  private esperar(n: 1 | -1): void {
    this.esperando += n;
    if (this.esperando === (n === 1 ? 1 : 0)) this.aoCarregar(n === 1);
  }

  /** Som cru, 16 bits, mono, chegando aos poucos. Só devolve depois do primeiro pedaço. */
  async falar(texto: string, voz: number, sinal: AbortSignal): Promise<SomDeEstudio> {
    const p = pacoteDaVoz(voz);
    if (!p) throw new Error('Essa voz não é de estúdio.');
    const m = MOTORES[p];
    const extra = this.pedido(voz);
    this.falando++;
    const frio = !this.estaPronta(voz);
    if (frio) this.esperar(1);
    const carregou = () => { this.pronto = voz; if (frio) this.esperar(-1); };
    let acabou = false;
    const acabar = () => { if (acabou) return; acabou = true; this.falando--; if (this.soltarNoFim && !this.falando) this.fechar(); };
    try {
      const url = await this.ligar(p);
      const r = await fetch(`${url}/v1/audio/speech`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.any([sinal, AbortSignal.timeout(90_000)]),
        body: JSON.stringify({ model: 'estudio', input: texto, response_format: m.inteiro ? 'wav' : 'pcm', ...(m.inteiro ? {} : { stream_format: 'audio' }), ...m.pedido, ...extra }),
      });
      if (!r.ok || !r.body) throw new Error(`A voz de estúdio respondeu ${r.status}.`);
      if (m.inteiro) {
        const { taxa, pcm } = abrirWav(Buffer.from(await r.arrayBuffer()));
        this.usadoEm = Date.now();
        carregou();
        acabar();
        return { taxa, pedacos: (async function* () { yield pcm; })() };
      }
      const leitor = r.body.getReader();
      const primeiro = await leitor.read();
      if (primeiro.done) throw new Error('A voz de estúdio não gerou som.');
      this.usadoEm = Date.now();
      carregou();
      return { taxa: m.taxa, pedacos: (async function* () {
        try {
          yield primeiro.value;
          for (;;) { const x = await leitor.read(); if (x.done) return; yield x.value; }
        } finally { void leitor.cancel().catch(() => undefined); acabar(); }
      })() };
    } catch (e) { if (frio) this.esperar(-1); acabar(); throw e; }
  }

  /** A placa baixa o relógio quando fica parada, e a primeira frase sai uns 0,2 s mais tarde. Um "Oi" sem som acorda ela. */
  acordar(): void {
    const voz = this.vozAtual;
    if (voz === null || this.falando || Date.now() - this.usadoEm < 8000) return;
    this.usadoEm = Date.now();
    void (async () => { for await (const _ of (await this.falar('Oi.', voz, AbortSignal.timeout(5000))).pedacos) { /* sem som */ } })().catch(() => undefined);
  }

  /** Carrega antes da primeira resposta, para ela não esperar tanto. */
  async aquecer(voz: number): Promise<void> {
    const p = pacoteDaVoz(voz);
    if (!p || this.estaPronta(voz)) return;
    this.aquecendo?.abort();
    const corte = new AbortController();
    this.aquecendo = corte;
    try {
      if (!(await this.podeUsar(voz)) || this.estaPronta(voz) || corte.signal.aborted) return;
      // Abrir outro modelo fecha este: deixa a frase que está saindo terminar.
      for (let i = 0; i < 200 && this.falando && this.pacote !== p && !corte.signal.aborted; i++) await new Promise((ok) => setTimeout(ok, 100));
      this.usadoEm = Date.now();
      // Um modelo grande em HD leva até 40 s na primeira vez.
      for await (const _ of (await this.falar('Oi.', voz, AbortSignal.any([corte.signal, AbortSignal.timeout(90_000)]))).pedacos) { /* até o fim, para a primeira frase não achar a placa ocupada */ }
    } catch { /* a próxima fala tenta de novo */ } finally { if (this.aquecendo === corte) this.aquecendo = null; }
  }

  fechar(): void {
    this.aquecendo?.abort();
    this.aquecendo = null;
    this.encerrarProcesso();
  }

  /** Sem cancelar o aquecimento, que pode ser justamente quem está abrindo o próximo modelo. */
  private encerrarProcesso(): void {
    const p = this.filho;
    this.filho = null;
    this.ligando = null;
    this.pacote = null;
    this.pronto = null;
    this.usadoEm = 0;
    this.soltarNoFim = false;
    p?.kill();
  }
}
