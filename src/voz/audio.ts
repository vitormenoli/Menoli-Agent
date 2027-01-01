/** Volume de agora, de 0 a 1. A cena 3D lê direto daqui a cada quadro. */
export const nivel = { microfone: 0, fala: 0 };

let contexto: AudioContext | null = null;
export function audio(): AudioContext {
  // Um pouco mais de folga que o mínimo: com o PC ocupado, a voz não estala. Ninguém percebe a diferença na hora de começar.
  contexto ??= new AudioContext({ latencyHint: 'balanced' });
  if (contexto.state === 'suspended') void contexto.resume();
  return contexto;
}

/** Fala em WAV de 16 kHz, que é o que os reconhecedores esperam. */
export function paraWav(blocos: Float32Array[], taxa: number): Blob {
  const total = blocos.reduce((s, b) => s + b.length, 0);
  const junto = new Float32Array(total);
  let p = 0;
  for (const b of blocos) { junto.set(b, p); p += b.length; }
  const passo = taxa / 16_000;
  const n = Math.floor(total / passo);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const texto = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  texto(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); texto(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16_000, true); v.setUint32(28, 32_000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); texto(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // Média do trecho: simples e suficiente para tirar o chiado de alta frequência.
    const ini = Math.floor(i * passo);
    const fim = Math.max(ini + 1, Math.floor((i + 1) * passo));
    let s = 0;
    for (let k = ini; k < fim; k++) s += junto[k] ?? 0;
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / (fim - ini))) * 0x7fff, true);
  }
  return new Blob([v.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export const volume = (bloco: Float32Array): number => {
  let s = 0;
  for (const x of bloco) s += x * x;
  return Math.sqrt(s / bloco.length);
};

/** Decide quando uma fala começou e terminou, se ajustando ao barulho do ambiente. */
export class DetectorDeFala {
  private ruido = 0.008;
  private falando = false;
  private silencio = 0;
  private forte = 0;
  /** Tempo de som alto nesta fala, sem contar o trecho guardado de antes. */
  private somMs = 0;
  private antes: Float32Array[] = [];
  private blocos: Float32Array[] = [];

  /** Aumenta enquanto ele fala e o ambiente faz barulho, para não ficar pausando à toa. */
  exigencia = 1;
  /** Quanto silêncio encerra uma fala. */
  silencioMs = 800;

  constructor(
    private readonly taxa: number,
    private readonly aoTerminar: (blocos: Float32Array[], volumeMedio: number) => void,
    private readonly aoComecar: () => void = () => undefined,
    private readonly aoDescartar: () => void = () => undefined,
  ) {}

  receber(b: Float32Array): void {
    const v = volume(b);
    const ms = (b.length / this.taxa) * 1000;
    const alto = v > Math.max(0.012, this.ruido * 3) * this.exigencia;
    if (!this.falando) {
      if (!alto) this.ruido = this.ruido * 0.95 + v * 0.05;
      this.antes.push(b);
      if (this.antes.length > 8) this.antes.shift();
      this.forte = alto ? this.forte + ms : 0;
      if (this.forte > 90) { this.falando = true; this.silencio = 0; this.somMs = this.forte; this.blocos = this.antes; this.antes = []; this.aoComecar(); }
      return;
    }
    this.blocos.push(b);
    this.silencio = alto ? 0 : this.silencio + ms;
    if (alto) this.somMs += ms;
    const duracao = (this.blocos.length * b.length / this.taxa) * 1000;
    if (this.silencio < this.silencioMs && duracao < 25_000) return;
    const pronta = this.blocos;
    this.falando = false;
    this.forte = 0;
    this.blocos = [];
    if (this.somMs <= 180) return this.aoDescartar();
    const fortes = pronta.map(volume).filter((x) => x > 0.012);
    this.aoTerminar(pronta, fortes.length ? fortes.reduce((s, x) => s + x, 0) / fortes.length : 0);
  }
}

export interface MicrofoneAberto { nome: string; /** O escolhido não estava ligado, então abriu o padrão. */ trocado: boolean; temSom: boolean; /** Quando chegou o último sinal, mesmo fraco. */ sinalEm: number; fechar: () => void }

/** Entrega em blocos, em um canal só, um som que já está aberto. */
export async function gravarFluxo(fluxo: MediaStream, ctx: AudioContext, aoBloco: (b: Float32Array) => void): Promise<{ fechar: () => void }> {
  const fonte = ctx.createMediaStreamSource(fluxo);
  // Junta esquerda e direita: em algumas ligações cada pessoa sai de um lado.
  const junto = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
  await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}gravador.js`);
  const no = new AudioWorkletNode(ctx, 'gravador', { numberOfOutputs: 0, processorOptions: { tamanho: 512 } });
  no.port.onmessage = (e: MessageEvent<Float32Array>) => aoBloco(e.data);
  fonte.connect(junto).connect(no);
  return { fechar: () => { fonte.disconnect(); junto.disconnect(); no.port.onmessage = null; no.disconnect(); fluxo.getTracks().forEach((t) => t.stop()); } };
}

/** Abre o microfone para medir o volume e, no modo local, entregar os blocos de som. */
export async function abrirMicrofone(microfone: string, nome = '', aoBloco?: (b: Float32Array, taxa: number) => void, proprio?: AudioContext): Promise<MicrofoneAberto> {
  const som = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  let trocado = false;
  const ctx = proprio ?? audio();
  // Os dois demoram: juntos, a pessoa espera só o mais lento.
  const gravador = ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}gravador.js`);
  gravador.catch(() => undefined);
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: microfone ? { ...som, deviceId: { exact: microfone } } : som }).catch(async (e: unknown) => {
    // O microfone escolhido foi desconectado: melhor usar o padrão do que ficar surdo.
    if (!microfone || !(e instanceof DOMException) || !/^(?:OverconstrainedError|NotFoundError)$/.test(e.name)) throw e;
    const padrao = await navigator.mediaDevices.getUserMedia({ audio: som });
    // Com o microfone liberado os nomes aparecem, e dá para achar o mesmo aparelho com outro id.
    const mesmo = nome ? (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'audioinput' && x.label === nome) : undefined;
    const achado = mesmo && await navigator.mediaDevices.getUserMedia({ audio: { ...som, deviceId: { exact: mesmo.deviceId } } }).catch(() => null);
    if (!achado) { trocado = true; return padrao; }
    padrao.getTracks().forEach((t) => t.stop());
    return achado;
  });
  const fonte = ctx.createMediaStreamSource(fluxo);
  const no = await gravador.then(() => new AudioWorkletNode(ctx, 'gravador', { numberOfOutputs: 0, processorOptions: { tamanho: proprio ? 512 : 2048 } }));
  no.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const v = volume(e.data);
    if (v > 0.0003) aberto.temSom = true;
    // Um microfone no mudo manda zero. Quarto quieto ainda tem um chiado.
    if (v > 0.00003) aberto.sinalEm = Date.now();
    nivel.microfone = Math.min(1, v * 9);
    aoBloco?.(e.data, ctx.sampleRate);
  };
  const aberto: MicrofoneAberto = { nome: fluxo.getAudioTracks()[0]?.label ?? '', trocado, temSom: false, sinalEm: Date.now(), fechar: () => { fonte.disconnect(); no.port.onmessage = null; no.disconnect(); fluxo.getTracks().forEach((t) => t.stop()); nivel.microfone = 0; if (proprio) void proprio.close(); } };
  fonte.connect(no);
  return aberto;
}
