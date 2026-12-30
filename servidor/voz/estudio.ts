import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { pacoteDaVoz, PACOTES, TEXTO_REFERENCIA, type PacoteId } from '../../nucleo/vozes';
import { arquivoDoPacote, PROGRAMA_ESTUDIO } from './modelos';

const PARADO_MS = 10 * 60_000;
const VIGIAR_MS = 30_000;
/** Gravador, editores e quem renderiza têm preferência na placa de vídeo. */
const OCUPAM = /^(?:obs64|obs32|adobe premiere pro|afterfx|resolve|capcut|blender|ffmpeg)\.exe$/i;

interface Motor { familia: string; taxa: number; memoriaMb: number; inteiro?: boolean; carregar?: Record<string, string>; pedido?: Record<string, unknown>; padrao?: Record<string, string> }
const MOTORES: Record<PacoteId, Motor> = {
  qwen: { familia: 'qwen3_tts', taxa: 24_000, memoriaMb: 3200, pedido: { language: 'Portuguese' } },
  vox: { familia: 'voxcpm2', taxa: 48_000, memoriaMb: 3500, padrao: { retry_badcase: 'false' } },
  imita: { familia: 'qwen3_tts', taxa: 24_000, memoriaMb: 3500, pedido: { language: 'Portuguese' } },
  chatterbox: { familia: 'chatterbox', taxa: 24_000, memoriaMb: 3500, inteiro: true, pedido: { language: 'pt' } },
  pocket: { familia: 'pocket_tts', taxa: 24_000, memoriaMb: 0, carregar: { 'pocket_tts.language': 'portuguese' } },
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

export interface OlhosDoPc { programas(): Promise<string>; memoriaLivre(): Promise<string> }
const pcDeVerdade: OlhosDoPc = {
  programas: () => rodar('tasklist', ['/fo', 'csv', '/nh']),
  memoriaLivre: () => rodar('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits']),
};

/** Voz de estúdio: um processo escondido, que larga a memória quando fica parado ou quando a placa é de outro. */
export class VozEstudio {
  private filho: ChildProcess | null = null;
  private ligando: Promise<string> | null = null;
  private pacote: PacoteId | null = null;
  private usadoEm = 0;
  /** Modelo que já falou desde que abriu: antes disso, a primeira frase ainda espera ele carregar. */
  private pronto: PacoteId | null = null;
  private aquecendo = false;
  private esperando = 0;
  private reservada = false;
  private falando = 0;
  private visto = { em: 0, ocupada: false, mb: Number.NaN };
  private vigia: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly base: () => string, private readonly dados: string, private readonly referencias: string, private readonly pc: OlhosDoPc = pcDeVerdade, private readonly vigiarMs = VIGIAR_MS, private readonly aoCarregar: (sim: boolean) => void = () => undefined) {}

  estaPronta(voz: number): boolean { const p = pacoteDaVoz(voz); return p !== null && this.pronto === p && this.carregado(p); }
  get aberto(): boolean { return this.filho !== null; }
  private carregado(p: PacoteId): boolean { return this.filho !== null && this.pacote === p && Date.now() - this.usadoEm < PARADO_MS; }

  private async olhar(): Promise<boolean> {
    const programas = await this.pc.programas();
    return programas.split('\n').some((l) => OCUPAM.test(l.slice(1, l.indexOf('"', 1))));
  }

  /** Guarda a placa para outro modelo que está carregando. Ao soltar, olha a memória de novo. */
  reservar(sim: boolean): void { this.reservada = sim; this.visto.em = 0; }

  /** Falso quando a placa está ocupada: aí a voz leve assume. */
  async podeUsar(voz: number): Promise<boolean> {
    const p = pacoteDaVoz(voz);
    if (!p) return false;
    if (!PACOTES.find((x) => x.id === p)!.placa) return true;
    if (this.reservada) return false;
    if (Date.now() - this.visto.em > 15_000) {
      const [ocupada, memoria] = await Promise.all([this.olhar(), this.pc.memoriaLivre()]);
      this.visto = { em: Date.now(), ocupada, mb: Number.parseInt(memoria, 10) };
    }
    if (this.visto.ocupada) { this.soltarPlaca(); return false; }
    return this.carregado(p) || !(this.visto.mb < MOTORES[p].memoriaMb);
  }

  /** Com a voz já carregada, continua olhando: quem abrir o OBS no meio ganha a placa de volta. */
  private vigiar(): void {
    this.vigia ??= setInterval(() => void this.olhar().then((ocupada) => {
      if (!ocupada) return;
      this.visto = { em: Date.now(), ocupada, mb: this.visto.mb };
      this.soltarPlaca();
    }), this.vigiarMs);
    this.vigia.unref();
  }

  /** Espera a frase que está sendo gerada, que leva poucos segundos. */
  private soltarPlaca(): void {
    if (this.filho && !this.falando && PACOTES.find((x) => x.id === this.pacote)?.placa) this.fechar();
  }

  private ligar(p: PacoteId): Promise<string> {
    if (this.pacote !== p) this.fechar();
    this.pacote = p;
    this.ligando ??= this.abrir(p).catch((e: unknown) => { this.fechar(); throw e; });
    return this.ligando;
  }

  private async abrir(pacote: PacoteId): Promise<string> {
    const base = this.base();
    const porta = await portaLivre();
    const m = MOTORES[pacote];
    const placa = PACOTES.find((x) => x.id === pacote)!.placa;
    mkdirSync(this.dados, { recursive: true });
    const config = join(this.dados, 'voz-estudio.json');
    writeFileSync(config, JSON.stringify({
      host: '127.0.0.1', port: porta, backend: placa ? 'vulkan' : 'cpu', ...(placa ? {} : { threads: 4 }), lazy_load: true, max_loaded_models: 1, idle_unload_ms: PARADO_MS,
      models: [{ id: 'estudio', family: m.familia, path: join(base, arquivoDoPacote(pacote)), task: 'tts', mode: m.inteiro ? 'offline' : 'streaming', ...(m.padrao ? { default_request_options: m.padrao } : {}), ...(m.carregar ? { load_options: m.carregar } : {}) }],
    }));
    const p = spawn(join(base, PROGRAMA_ESTUDIO), ['--config', config, '--no-ui'], { windowsHide: true, stdio: 'ignore' });
    this.filho = p;
    let morreu = false;
    const caiu = () => { morreu = true; if (this.filho === p) { this.filho = null; this.ligando = null; this.pronto = null; } };
    p.once('error', caiu);
    p.once('exit', caiu);
    if (placa) this.vigiar();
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
    const frio = this.pronto !== p || !this.carregado(p);
    if (frio) this.esperar(1);
    const carregou = () => { this.pronto = p; if (frio) this.esperar(-1); };
    let acabou = false;
    const acabar = () => { if (acabou) return; acabou = true; this.falando--; if (this.visto.ocupada) this.soltarPlaca(); };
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

  /** Carrega antes da primeira resposta, para ela não esperar tanto. */
  async aquecer(voz: number): Promise<void> {
    const p = pacoteDaVoz(voz);
    if (!p || this.aquecendo || this.carregado(p)) return;
    this.aquecendo = true;
    try {
      if (!(await this.podeUsar(voz)) || this.carregado(p)) return;
      this.pronto = null;
      this.usadoEm = Date.now();
      for await (const _ of (await this.falar('Oi.', voz, AbortSignal.timeout(60_000))).pedacos) { break; }
    } catch { this.usadoEm = 0; } finally { this.aquecendo = false; }
  }

  fechar(): void {
    const p = this.filho;
    this.filho = null;
    this.ligando = null;
    this.pacote = null;
    this.pronto = null;
    this.usadoEm = 0;
    if (this.vigia) clearInterval(this.vigia);
    this.vigia = null;
    p?.kill();
  }
}
