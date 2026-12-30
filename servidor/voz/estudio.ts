import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { TEXTO_REFERENCIA } from '../../nucleo/vozes';
import { ARQUIVO_ESTUDIO, PROGRAMA_ESTUDIO } from './modelos';

export const TAXA_ESTUDIO = 48_000;
const PARADO_MS = 10 * 60_000;
const MEMORIA_MB = 3500;
/** Gravador e editores têm preferência na placa de vídeo. */
const OCUPAM = /^(?:obs64|obs32|adobe premiere pro|afterfx|resolve|capcut)\.exe$/i;

const rodar = (cmd: string, args: string[]): Promise<string> => new Promise((ok) => {
  execFile(cmd, args, { windowsHide: true, timeout: 4000, maxBuffer: 4_000_000 }, (e, saida) => ok(e ? '' : String(saida)));
});
const portaLivre = (): Promise<number> => new Promise((ok, falha) => {
  const s = createServer();
  s.once('error', falha);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

/** Voz de estúdio: um processo escondido na placa de vídeo, que larga a memória quando fica parado. */
export class VozEstudio {
  private filho: ChildProcess | null = null;
  private ligando: Promise<string> | null = null;
  private usadoEm = 0;
  private visto = { em: 0, livre: true };

  constructor(private readonly base: () => string, private readonly dados: string, private readonly referencias: string) {}

  private get carregado(): boolean { return this.filho !== null && Date.now() - this.usadoEm < PARADO_MS; }

  /** Falso quando a placa está ocupada: aí a voz leve assume. */
  async podeUsar(): Promise<boolean> {
    if (Date.now() - this.visto.em < 15_000) return this.visto.livre;
    const [programas, memoria] = await Promise.all([rodar('tasklist', ['/fo', 'csv', '/nh']), this.carregado ? '' : rodar('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'])]);
    const ocupada = programas.split('\n').some((l) => OCUPAM.test(l.slice(1, l.indexOf('"', 1))));
    const mb = Number.parseInt(memoria, 10);
    this.visto = { em: Date.now(), livre: !ocupada && !(Number.isFinite(mb) && mb < MEMORIA_MB) };
    if (ocupada) this.fechar();
    return this.visto.livre;
  }

  private ligar(): Promise<string> {
    this.ligando ??= this.abrir().catch((e: unknown) => { this.fechar(); throw e; });
    return this.ligando;
  }

  private async abrir(): Promise<string> {
    const base = this.base();
    const porta = await portaLivre();
    mkdirSync(this.dados, { recursive: true });
    const config = join(this.dados, 'voz-estudio.json');
    writeFileSync(config, JSON.stringify({
      host: '127.0.0.1', port: porta, backend: 'vulkan', lazy_load: true, max_loaded_models: 1, idle_unload_ms: PARADO_MS,
      models: [{ id: 'estudio', family: 'voxcpm2', path: join(base, ARQUIVO_ESTUDIO), task: 'tts', mode: 'streaming', default_request_options: { retry_badcase: 'false' } }],
    }));
    const p = spawn(join(base, PROGRAMA_ESTUDIO), ['--config', config, '--no-ui'], { windowsHide: true, stdio: 'ignore' });
    this.filho = p;
    let morreu = false;
    const caiu = () => { morreu = true; if (this.filho === p) { this.filho = null; this.ligando = null; } };
    p.once('error', caiu);
    p.once('exit', caiu);
    const url = `http://127.0.0.1:${porta}`;
    for (let i = 0; i < 100 && !morreu; i++) {
      if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) return url;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw new Error('A voz de estúdio não abriu.');
  }

  /** Som cru, 16 bits, mono, chegando aos poucos. Só devolve depois do primeiro pedaço. */
  async falar(texto: string, voz: number, sinal: AbortSignal): Promise<AsyncGenerator<Uint8Array>> {
    const ref = join(this.referencias, `${voz}.wav`);
    if (!existsSync(ref)) throw new Error('Falta o áudio de referência desta voz.');
    const url = await this.ligar();
    const r = await fetch(`${url}/v1/audio/speech`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.any([sinal, AbortSignal.timeout(90_000)]),
      body: JSON.stringify({ model: 'estudio', input: texto, response_format: 'pcm', stream_format: 'audio', seed: 7, voice_ref: ref, reference_text: TEXTO_REFERENCIA }),
    });
    if (!r.ok || !r.body) throw new Error(`A voz de estúdio respondeu ${r.status}.`);
    const leitor = r.body.getReader();
    const primeiro = await leitor.read();
    if (primeiro.done) throw new Error('A voz de estúdio não gerou som.');
    this.usadoEm = Date.now();
    return (async function* () {
      try {
        yield primeiro.value;
        for (;;) { const p = await leitor.read(); if (p.done) return; yield p.value; }
      } finally { void leitor.cancel().catch(() => undefined); }
    })();
  }

  /** Carrega antes da primeira resposta, para ela não esperar tanto. */
  async aquecer(voz: number): Promise<void> {
    if (this.carregado || !(await this.podeUsar())) return;
    this.usadoEm = Date.now();
    try { for await (const _ of await this.falar('Oi.', voz, AbortSignal.timeout(60_000))) { /* só carrega */ } } catch { this.usadoEm = 0; }
  }

  fechar(): void {
    const p = this.filho;
    this.filho = null;
    this.ligando = null;
    this.usadoEm = 0;
    p?.kill();
  }
}
