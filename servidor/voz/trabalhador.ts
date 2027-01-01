import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import type { Trecho } from '../../nucleo/midia';
import { palavrasOuvidas, soltarMoeda, type Ouvida } from '../../nucleo/ouvidas';
import type { DoTrabalhador, ParaTrabalhador } from './motor';

/** Roda fora da linha principal, porque transcrever e falar ocupam o processador. */
interface Som { samples: Float32Array; sampleRate: number }
interface Sherpa {
  Vad: new (c: unknown, segundos: number) => { acceptWaveform(s: Float32Array): void; isEmpty(): boolean; isDetected(): boolean; pop(): void; front(externo?: boolean): { start: number; samples: Float32Array }; reset(): void; flush(): void };
  OfflineRecognizer: new (c: unknown) => { createStream(): { acceptWaveform(s: Som): void }; decode(s: unknown): void; getResult(s: unknown): { text: string; tokens?: unknown; timestamps?: unknown; durations?: unknown } };
  SpeakerEmbeddingExtractor: new (c: unknown) => { createStream(): { acceptWaveform(s: Som): void; inputFinished(): void }; compute(fluxo: unknown, externo?: boolean): Float32Array };
  OfflineTts: new (c: unknown) => { numSpeakers: number; generate(p: unknown): Som };
}

const { papel, base, nome, pastaOuvir, pastaFalar } = workerData as { papel: 'ouvir' | 'falar' | 'transcrever' | 'legendar' | 'interpretar'; base: string; nome: string; pastaOuvir: string; pastaFalar: string };
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as Sherpa;
const porta = parentPort!;
const dizer = (m: DoTrabalhador, passar: ArrayBuffer[] = []) => porta.postMessage(m, passar);
const LINHAS = 3;

if (papel === 'ouvir') {
  const p = (f: string) => join(base, pastaOuvir, f);
  const vad = new sherpa.Vad({ sileroVad: { model: join(base, 'silero_vad.onnx'), threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.12, windowSize: 512, maxSpeechDuration: 20 }, sampleRate: 16_000, numThreads: 1, provider: 'cpu', debug: false }, 40);
  // O reconhecedor nunca viu este nome, então ganha uma dica para não trocar por palavras comuns.
  const dicas = mkdtempSync(join(tmpdir(), 'menoli-'));
  const arquivoDicas = join(dicas, 'nome.txt');
  const jeitos = /^menoli$/i.test(nome) ? [nome, 'Menóli', 'Menôli'] : [nome];
  writeFileSync(arquivoDicas, jeitos.flatMap((j) => [j, j.toLowerCase()]).map((j) => `${j}\n`).join(''));
  const ouvido = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: { transducer: { encoder: p('encoder.int8.onnx'), decoder: p('decoder.int8.onnx'), joiner: p('joiner.int8.onnx') }, tokens: p('tokens.txt'), modelType: 'nemo_transducer', modelingUnit: 'bpe', bpeVocab: p('bpe.vocab'), numThreads: LINHAS, provider: 'cpu', debug: false },
    decodingMethod: 'modified_beam_search', maxActivePaths: 4, hotwordsFile: arquivoDicas, hotwordsScore: 3,
  });
  rmSync(dicas, { recursive: true, force: true });
  let falando = false;
  // Som recente guardado: o separador corta rente à voz, e palavra curta sem folga não é entendida.
  const guarda = new Float32Array(16_000 * 30);
  let total = 0;
  /** Onde começou a fala que o servidor quer espiar antes do fim, para saber cedo se chamaram o nome. */
  let espiarDe = -1;
  let comecouEm = 0;
  let quem: InstanceType<Sherpa['SpeakerEmbeddingExtractor']> | null = null;
  const medir = (som: Float32Array): Float32Array | undefined => {
    if (!quem) return undefined;
    try {
      const fluxo = quem.createStream();
      fluxo.acceptWaveform({ samples: som, sampleRate: 16_000 });
      fluxo.inputFinished();
      return Float32Array.from(quem.compute(fluxo, false));
    } catch { return undefined; }
  };
  const entender = (som: Float32Array): string => {
    const fluxo = ouvido.createStream();
    fluxo.acceptWaveform({ samples: som, sampleRate: 16_000 });
    ouvido.decode(fluxo);
    return soltarMoeda(ouvido.getResult(fluxo).text.trim());
  };
  const comFolga = (ini: number, n: number): Float32Array => {
    const de = Math.max(0, total - guarda.length, ini - 5600);
    const ate = Math.min(total, ini + n + 3200);
    const r = new Float32Array(Math.max(0, ate - de) + 4800);
    for (let i = de; i < ate; i++) r[i - de] = guarda[i % guarda.length]!;
    return r;
  };
  porta.on('message', (m: ParaTrabalhador) => {
    if (m.tipo === 'sair') process.exit(0);
    if (m.tipo === 'zerar') { vad.reset(); guarda.fill(0); falando = false; total = 0; espiarDe = -1; return dizer({ tipo: 'zerado', vez: m.vez }); }
    if (m.tipo === 'quem') {
      quem = null;
      if (m.modelo) try { quem = new sherpa.SpeakerEmbeddingExtractor({ model: m.modelo, numThreads: 1, provider: 'cpu' }); } catch (e) { console.error('[quem fala]', e instanceof Error ? e.message : 'não carregou'); }
      return;
    }
    if (m.tipo === 'espiar') { if (falando) espiarDe = comecouEm; return; }
    if (m.tipo !== 'som') return;
    const cru = new Int16Array(m.pcm);
    const som = new Float32Array(cru.length);
    for (let i = 0; i < cru.length; i++) { som[i] = cru[i]! / 32768; guarda[total++ % guarda.length] = som[i]!; }
    vad.acceptWaveform(som);
    const agora = vad.isDetected();
    if (agora && !falando) { comecouEm = total; dizer({ tipo: 'comecou' }); }
    let entregou = false;
    while (!vad.isEmpty()) {
      const { start, samples } = vad.front(false);
      vad.pop();
      entregou = true;
      const t = Date.now();
      espiarDe = -1;
      const texto = entender(comFolga(start, samples.length));
      let soma = 0;
      for (const x of samples) soma += x * x;
      const vetor = medir(samples);
      dizer({ tipo: 'fala', ...(vad.isDetected() || !vad.isEmpty() ? { continua: true as const } : {}), ...(vetor ? { vetor, segundos: samples.length / 16_000 } : {}), texto, volume: Math.sqrt(soma / Math.max(1, samples.length)), ms: Date.now() - t });
    }
    if (falando && !agora && !entregou) dizer({ tipo: 'descartada' });
    falando = agora;
    if (!falando) espiarDe = -1;
    else if (espiarDe >= 0 && total - espiarDe >= 16_000) {
      const de = espiarDe;
      espiarDe = -1;
      dizer({ tipo: 'espiada', texto: entender(comFolga(de, total - de)) });
    }
  });
} else if (papel === 'transcrever' || papel === 'legendar' || papel === 'interpretar') {
  // Um arquivo não precisa de resposta na hora: sem a dica do nome, e com frases mais longas para o texto sair melhor. A legenda corta cedo, e o intérprete espera a pessoa terminar.
  const aoVivo = papel !== 'transcrever';
  const p = (f: string) => join(base, pastaOuvir, f);
  const vad = new sherpa.Vad({ sileroVad: { model: join(base, 'silero_vad.onnx'), threshold: 0.45, minSilenceDuration: aoVivo ? 0.3 : 0.4, minSpeechDuration: 0.2, windowSize: 512, maxSpeechDuration: papel === 'legendar' ? 5 : papel === 'interpretar' ? 14 : 25 }, sampleRate: 16_000, numThreads: 1, provider: 'cpu', debug: false }, 60);
  const ouvido = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: { transducer: { encoder: p('encoder.int8.onnx'), decoder: p('decoder.int8.onnx'), joiner: p('joiner.int8.onnx') }, tokens: p('tokens.txt'), modelType: 'nemo_transducer', numThreads: LINHAS, provider: 'cpu', debug: false },
    decodingMethod: 'greedy_search',
  });
  const guarda = new Float32Array(16_000 * 30);
  let total = 0;
  /** Onde acabou a última frase e onde começou a que está sendo dita. */
  let fimDaUltima = 0;
  let comecouEm = -1;
  const entender = (de: number, ate: number): { texto: string; palavras: Ouvida[] } => {
    const som = new Float32Array(Math.max(0, ate - de) + 4800);
    for (let i = de; i < ate; i++) som[i - de] = guarda[i % guarda.length]!;
    const fluxo = ouvido.createStream();
    fluxo.acceptWaveform({ samples: som, sampleRate: 16_000 });
    ouvido.decode(fluxo);
    const r = ouvido.getResult(fluxo);
    return { texto: aoVivo ? soltarMoeda(r.text.trim()) : r.text.trim(), palavras: aoVivo ? [] : palavrasOuvidas(r, de / 16_000) };
  };
  porta.on('message', (m: ParaTrabalhador) => {
    if (m.tipo === 'sair') process.exit(0);
    if (m.tipo !== 'pedaco') return;
    try {
      const falas: Trecho[] = [];
      const colher = () => {
        while (!vad.isEmpty()) {
          const { start, samples } = vad.front(false);
          vad.pop();
          // Um respiro nas pontas, com o som de verdade: rente à voz, a primeira e a última palavra saem erradas.
          // Ele não entra na frase anterior, senão a última palavra dela apareceria duas vezes.
          const { texto, palavras } = entender(Math.max(fimDaUltima, total - guarda.length, start - 4800), Math.min(total, start + samples.length + 3200));
          fimDaUltima = start + samples.length;
          comecouEm = -1;
          if (texto) falas.push({ de: start / 16_000, texto, ...(palavras.length ? { palavras } : {}) });
        }
      };
      const cru = new Int16Array(m.pcm);
      // O separador só decide uma vez por entrega: em pedaços grandes ele perde o começo da frase e junta as vizinhas.
      for (let i = 0; i < cru.length; i += 512) {
        const passo = Float32Array.from(cru.subarray(i, i + 512), (x) => x / 32768);
        for (const x of passo) guarda[total++ % guarda.length] = x;
        vad.acceptWaveform(passo);
        colher();
        if (!vad.isDetected()) comecouEm = -1; else if (comecouEm < 0) comecouEm = total;
      }
      if (m.fim) { vad.flush(); colher(); }
      const parcial = m.espiar && comecouEm >= 0 && total - comecouEm >= 6400 ? entender(Math.max(fimDaUltima, total - guarda.length, comecouEm - 8000), total).texto : '';
      dizer({ tipo: 'pedaco', id: m.id, falas, ...(parcial ? { parcial } : {}), ...(vad.isDetected() ? { falando: true as const } : {}) });
    } catch (e) { dizer({ tipo: 'erro', id: m.id, texto: e instanceof Error ? e.message.slice(0, 200) : 'A escuta falhou.' }); }
  });
} else {
  const p = (f: string) => join(base, pastaFalar, f);
  const boca = new sherpa.OfflineTts({
    model: { supertonic: { durationPredictor: p('duration_predictor.int8.onnx'), textEncoder: p('text_encoder.int8.onnx'), vectorEstimator: p('vector_estimator.int8.onnx'), vocoder: p('vocoder.int8.onnx'), ttsJson: p('tts.json'), unicodeIndexer: p('unicode_indexer.bin'), voiceStyle: p('voice.bin') }, numThreads: LINHAS, provider: 'cpu', debug: false },
  });
  porta.on('message', (m: ParaTrabalhador) => {
    if (m.tipo === 'sair') process.exit(0);
    if (m.tipo !== 'falar') return;
    try {
      const a = boca.generate({ text: m.texto, enableExternalBuffer: false, generationConfig: { sid: Math.min(m.voz, boca.numSpeakers - 1), speed: m.velocidade, numSteps: 5, extra: { lang: m.lingua ?? 'pt' } } });
      const pcm = new Int16Array(a.samples.length);
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, a.samples[i]!)) * 0x7fff;
      dizer({ tipo: 'som', id: m.id, pcm: pcm.buffer, taxa: a.sampleRate }, [pcm.buffer]);
    } catch (e) { dizer({ tipo: 'erro', id: m.id, texto: e instanceof Error ? e.message.slice(0, 200) : 'A voz falhou.' }); }
  });
}
dizer({ tipo: 'pronto' });
