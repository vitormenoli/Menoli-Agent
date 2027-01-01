import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { abrirPeca, pecas } from '../../nucleo/documentos/zip';
import type { EstadoVozes } from '../../nucleo/protocolo';
import type { PacoteId } from '../../nucleo/vozes';
import { descomprimir } from '../documentos';

const PAGINA = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
/** Versão fixa do repositório: uma atualização do autor não muda nem quebra o download. */
const GGUF = 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/0dc9c9307387635eb7731ae879671026c6994824';
/** Fica dentro de cada pasta que este app criou. Sem ela, a pasta é de outra pessoa e não é apagada. */
const MARCA = '.menoli';

export interface Modelo { pasta: string; url: string; bytes: number; sha256: string; precisa: string[]; solto?: boolean }

/** Endereço, tamanho e código de cada modelo ficam fixos aqui: arquivo diferente é recusado. */
export const MODELOS: readonly Modelo[] = [
  {
    pasta: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', url: `${PAGINA}/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2`,
    bytes: 488_140_948, sha256: '45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d',
    precisa: ['encoder.int8.onnx', 'encoder.int8.weights', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt', 'bpe.vocab'],
  },
  {
    pasta: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11', url: `${PAGINA}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`,
    bytes: 128_774_318, sha256: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',
    precisa: ['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'tts.json', 'unicode_indexer.bin', 'voice.bin'],
  },
  { pasta: '', url: `${PAGINA}/asr-models/silero_vad.onnx`, bytes: 643_854, sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6', precisa: ['silero_vad.onnx'] },
];

/** Tudo das vozes de estúdio mora aqui dentro, separado do que a pessoa já tinha na pasta escolhida. */
export const PASTA_ESTUDIO = 'menoli-estudio';
const PASTA_MOTOR = `${PASTA_ESTUDIO}/audiocpp-0.9.9`;
export const PROGRAMA_ESTUDIO = join(PASTA_MOTOR, 'audiocpp_server.exe');
const MOTOR: Modelo = {
  pasta: PASTA_MOTOR, url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-windows-x64-vulkan-portable.zip', solto: true,
  bytes: 59_411_087, sha256: '99e8a05111441e504b9c3df7a4f8c4a3d79abc3fd2c4ea14e50d09e11718295f', precisa: ['audiocpp_server.exe', 'ggml-vulkan.dll'],
};
const gguf = (arquivo: string, caminho: string, bytes: number, sha256: string): Modelo => ({ pasta: '', url: `${GGUF}/${caminho}`, bytes, sha256, precisa: [`${PASTA_ESTUDIO}/${arquivo}`] });
const vozPocket = (nome: string, bytes: number, sha256: string) => gguf(`pocket/embeddings/${nome}.safetensors`, `PocketTTS-GGUF/portuguese/embeddings/${nome}.safetensors`, bytes, sha256);

/** Só no Windows por enquanto: é onde o programa destas vozes foi testado. */
const TEM_ESTUDIO = process.platform === 'win32' && process.arch === 'x64';
export const MODELOS_ESTUDIO: Readonly<Record<PacoteId, readonly Modelo[]>> = {
  qwen: [
    gguf('qwen-criada-q8.gguf', 'Qwen3-TTS-12Hz-1.7B-VoiceDesign-GGUF/qwen3-tts-12hz-1.7b-voicedesign-q8_0.gguf', 2_817_000_064, 'b86e03d1d2077bbaed157ab7a7fc646c3e309e69afa52c5e1c86b622b4715057'),
  ],
  vox: [
    gguf('voxcpm2-q8.gguf', 'VoxCPM2-GGUF/voxcpm2-q8_0.gguf', 2_955_007_488, '8df1faf274e1bdeedef1fd9ddd6aba6632536f66f2e080991d2352af35ceef72'),
  ],
  imita: [
    gguf('qwen-imita-q8.gguf', 'Qwen3-TTS-12Hz-1.7B-Base-GGUF/qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf', 2_695_186_240, '92641a8022d521efd79a5db45e952589b3f2b781680f9abfcf26f075d37b86c6'),
  ],
  chatterbox: [
    gguf('chatterbox-q8.gguf', 'Chatterbox-GGUF/chatterbox-q8_0.gguf', 2_088_399_204, '45d71d8d248ba831014813bbbbba74c7d786dd9447c02090fe05c44344f69453'),
  ],
  pocket: [
    gguf('pocket/pocket-pt-q8.gguf', 'PocketTTS-GGUF/portuguese/pocket-tts-portuguese-q8_0.gguf', 127_869_632, 'e6e76fde1770586b11fab5a7d4fa07006d911098718991e242ca6006bd0513cd'),
    vozPocket('marius', 6_194_424, 'dda7f1265e424907c0260b8b640b4aaae6a2e926e7fa40ceda3ac270f316308f'),
    vozPocket('rafael', 6_194_424, '7e7194d9ab6f1fb78db6f3a0574a605cd5ac666e6c78825f68028aa5e14592bd'),
    vozPocket('vera', 6_735_096, 'af141d1203871caef36d734d28b3aaee1acd2db00cf690fedcbc48d8268887de'),
    vozPocket('anna', 7_816_440, '70ef78480c1d90f502826c10b0512effa34262453e22a76d5992d5fa1e8182bb'),
  ],
};
/** Diz se duas falas são da mesma pessoa. CAM++ do projeto 3D-Speaker, licença Apache 2.0. */
export const MODELO_DONO: Modelo = {
  pasta: '', url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/7829dca2f727a909e19d85983779c16db91a8f98/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
  bytes: 28_281_165, sha256: '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b', precisa: [`${PASTA_ESTUDIO}/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`],
};
/** Acha a mão na imagem da câmera, para o controle com a mão. Hand Landmarker do MediaPipe, licença Apache 2.0. */
export const MODELO_MAO: Modelo = {
  pasta: '', url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  bytes: 7_819_105, sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1', precisa: ['hand_landmarker.task'],
};
/** O arquivo principal de cada modelo, a partir da pasta das vozes. */
export const arquivoDoPacote = (p: PacoteId): string => join(MODELOS_ESTUDIO[p][0]!.precisa[0]!);

const instalado = (base: string, m: Modelo): boolean => m.precisa.every((f) => { try { return statSync(join(base, m.pasta, f)).size > 0; } catch { return false; } });
const nossa = (pasta: string): boolean => existsSync(join(pasta, MARCA));
const parteDe = (base: string, m: Modelo): string => join(base, `${m.pasta || m.precisa[0]}.parte`);
const tamanhoDe = (arquivo: string): number => { try { return statSync(arquivo).size; } catch { return 0; } };
export const vozesInstaladas = (base: string): boolean => MODELOS.every((m) => instalado(base, m));

/** Só para pacotes que já passaram pela conferência do código. Mesmo assim, nada sai da pasta. */
async function abrirZip(arquivo: string, destino: string, sinal: AbortSignal): Promise<void> {
  for (const p of pecas(await readFile(arquivo))) {
    sinal.throwIfAborted();
    const alvo = resolve(destino, p.nome);
    if (!alvo.startsWith(resolve(destino) + sep)) throw new ErroModelo('O pacote tem um arquivo fora do lugar, então não usei.');
    if (p.nome.endsWith('/')) continue;
    const dados = abrirPeca(p, descomprimir, p.tamanho + 1);
    if (dados.length !== p.tamanho) throw new ErroModelo('O pacote veio estragado. Tente de novo.');
    await mkdir(dirname(alvo), { recursive: true });
    await writeFile(alvo, dados, { mode: (p.modo ?? 0) & 0o111 ? 0o755 : 0o644 });
  }
}

function descompactar(arquivo: string, destino: string, solto: boolean, zip: boolean, sinal: AbortSignal): Promise<void> {
  // O tar do Linux não abre zip, e nem todo Linux traz o unzip.
  if (zip && process.platform === 'linux') return abrirZip(arquivo, destino, sinal);
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((ok, falha) => {
    execFile(tar, ['-xf', arquivo, '-C', destino, ...(solto ? [] : ['--strip-components=1'])], { windowsHide: true, signal: sinal }, (e) => (e ? falha(e) : ok()));
  });
}

/** Baixa os modelos de voz uma vez, conferindo cada arquivo antes de usar. */
export class InstaladorDeVozes {
  /** Os pacotes dividem o mesmo motor, então só um baixa por vez. */
  private static ocupado = new Set<string>();
  private corte: AbortController | null = null;
  private andamento: Pick<EstadoVozes, 'etapa' | 'feito'> = { etapa: 'parado', feito: 0 };
  private erro = '';
  private avisado = 0;
  /** O tamanho do download que está correndo. Não encolhe quando um arquivo fica pronto. */
  private desta = 0;

  constructor(
    private readonly pasta: () => string, private readonly aoMudar: () => void, private readonly modelos: readonly Modelo[] = MODELOS,
    /** O que outros pacotes também usam, e por isso só sai quando nenhum deles está instalado. */
    private readonly comum: { modelos: readonly Modelo[]; emUso: (m: Modelo) => boolean } = { modelos: [], emUso: () => false },
    private readonly esperaMs = 2000,
  ) {}

  private get todos(): readonly Modelo[] { return [...this.comum.modelos, ...this.modelos]; }

  estado(): EstadoVozes {
    const base = this.pasta();
    const faltam = this.modelos.length ? this.todos.filter((m) => !instalado(base, m)) : [];
    return {
      ...this.andamento, pasta: base, instaladas: this.modelos.length > 0 && !faltam.length,
      total: this.desta || (faltam.length ? faltam.reduce((s, m) => s + m.bytes, 0) : this.modelos.reduce((s, m) => s + m.bytes, 0)),
      parcial: faltam.reduce((s, m) => s + tamanhoDe(parteDe(base, m)), 0), ...(this.erro ? { erro: this.erro } : {}),
    };
  }

  cancelar(): void { this.corte?.abort(); }

  /** Apaga só o que este instalador baixa, incluindo um download pela metade. */
  remover(): void {
    if (this.corte) return;
    this.erro = '';
    const base = this.pasta();
    // O motor é dividido: outro pacote pode ter acabado de instalar e ainda não contar como pronto.
    if (InstaladorDeVozes.ocupado.has(base)) { this.erro = 'Espere o outro download terminar para apagar este.'; return this.aoMudar(); }
    try {
      for (const m of this.modelos) this.tirar(base, m);
      for (const m of this.comum.modelos) if (!this.comum.emUso(m)) this.tirar(base, m);
      for (const m of this.todos) this.tirarVazias(base, dirname(m.pasta || m.precisa[0]!));
    } catch { this.erro = 'Não consegui apagar tudo. Feche o que estiver usando o modelo e tente de novo.'; }
    this.aoMudar();
  }

  private tirar(base: string, m: Modelo): void {
    rmSync(parteDe(base, m), { force: true });
    if (!m.pasta) return rmSync(join(base, m.precisa[0]!), { force: true });
    const alvo = join(base, m.pasta);
    if (nossa(alvo)) rmSync(alvo, { recursive: true, force: true });
  }

  /** Sobe apagando pastas vazias, sem nunca chegar na que a pessoa escolheu. */
  private tirarVazias(base: string, pasta: string): void {
    for (let p = pasta; p !== '.' && p !== ''; p = dirname(p)) try { rmdirSync(join(base, p)); } catch { return; }
  }

  /** Devolve true quando tudo ficou pronto para usar. */
  async instalar(): Promise<boolean> {
    if (this.corte || !this.modelos.length) return false;
    const base = this.pasta();
    this.erro = '';
    if (InstaladorDeVozes.ocupado.has(base)) { this.erro = 'Espere o outro download terminar.'; this.aoMudar(); return false; }
    InstaladorDeVozes.ocupado.add(base);
    const corte = new AbortController();
    this.corte = corte;
    const faltam = this.todos.filter((m) => !instalado(base, m));
    this.desta = faltam.reduce((s, m) => s + m.bytes, 0);
    let feito = 0;
    try {
      mkdirSync(base, { recursive: true });
      for (const m of faltam) { await this.um(base, m, feito, corte.signal); feito += m.bytes; }
      return true;
    } catch (e) {
      if (!corte.signal.aborted) this.erro = e instanceof ErroModelo ? e.message : 'O download parou. O que já baixou está guardado: confira a internet e o espaço no disco e continue.';
      return false;
    } finally {
      InstaladorDeVozes.ocupado.delete(base);
      this.corte = null;
      this.desta = 0;
      this.andamento = { etapa: 'parado', feito: 0 };
      this.aoMudar();
    }
  }

  private mostrar(etapa: EstadoVozes['etapa'], feito: number): void {
    const mudou = etapa !== this.andamento.etapa;
    this.andamento = { etapa, feito };
    if (!mudou && Date.now() - this.avisado < 400) return;
    this.avisado = Date.now();
    this.aoMudar();
  }

  /** Se a internet cair, tenta de novo de onde parou. O arquivo pela metade fica para a próxima vez. */
  private async baixar(m: Modelo, parte: string, antes: number, sinal: AbortSignal): Promise<void> {
    for (let falhas = 0; ; ) {
      const tinha = tamanhoDe(parte);
      try { return await this.pedaco(m, parte, antes, sinal); } catch (e) {
        if (e instanceof ErroModelo || sinal.aborted || (e as NodeJS.ErrnoException).code === 'ENOSPC') throw e;
        falhas = tamanhoDe(parte) > tinha ? 1 : falhas + 1;
        if (falhas >= 4) throw e;
        await new Promise<void>((ok) => { const t = setTimeout(ok, this.esperaMs * falhas); sinal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
        sinal.throwIfAborted();
      }
    }
  }

  private async pedaco(m: Modelo, parte: string, antes: number, sinal: AbortSignal): Promise<void> {
    let bytes = tamanhoDe(parte);
    if (bytes > m.bytes) { rmSync(parte, { force: true }); bytes = 0; }
    this.mostrar('baixando', antes + bytes);
    if (bytes < m.bytes) {
      const r = await fetch(m.url, { signal: sinal, ...(bytes ? { headers: { range: `bytes=${bytes}-` } } : {}) });
      if (!r.ok || !r.body) {
        if (r.status >= 500) throw new Error(`erro ${r.status}`);
        throw new ErroModelo(`O site respondeu com erro ${r.status}. Tente de novo mais tarde.`);
      }
      // Quem ignora o pedido de continuação manda o arquivo inteiro de novo.
      const continua = bytes > 0 && r.status === 206 && r.headers.get('content-range')?.startsWith(`bytes ${bytes}-`);
      if (!continua) bytes = 0;
      const saida = createWriteStream(parte, { flags: continua ? 'a' : 'w' });
      const falhou = new Promise<never>((_ok, falha) => saida.once('error', falha));
      falhou.catch(() => undefined);
      try {
        for await (const pedaco of r.body) {
          bytes += pedaco.length;
          if (bytes > m.bytes) break;
          if (!saida.write(pedaco)) await Promise.race([new Promise<void>((ok) => saida.once('drain', () => ok())), falhou]);
          this.mostrar('baixando', antes + bytes);
        }
      } finally { await new Promise<void>((ok) => { saida.destroyed ? ok() : saida.end(() => ok()); }); }
      if (bytes > m.bytes) { rmSync(parte, { force: true }); throw new ErroModelo('O arquivo baixado é maior do que o esperado, então não usei.'); }
    }
    this.mostrar('abrindo', antes + bytes);
    const soma = createHash('sha256');
    for await (const pedaco of createReadStream(parte, { highWaterMark: 1 << 20, signal: sinal })) soma.update(pedaco as Buffer);
    if (bytes === m.bytes && soma.digest('hex') === m.sha256) return;
    rmSync(parte, { force: true });
    throw new ErroModelo('O arquivo baixado não é o esperado, então não usei. Tente de novo.');
  }

  private async um(base: string, m: Modelo, antes: number, sinal: AbortSignal): Promise<void> {
    const parte = parteDe(base, m);
    mkdirSync(dirname(parte), { recursive: true });
    await this.baixar(m, parte, antes, sinal);
    if (!m.pasta) return renameSync(parte, join(base, m.precisa[0]!));
    const pronto = join(base, m.pasta);
    const montagem = `${pronto}.montando`;
    if (existsSync(montagem) && !nossa(montagem)) throw new ErroModelo(`Já existe uma pasta "${m.pasta}.montando" que não é minha. Escolha outra pasta.`);
    try {
      rmSync(montagem, { recursive: true, force: true });
      mkdirSync(montagem);
      writeFileSync(join(montagem, MARCA), 'Pasta criada pelo assistente Menoli.\n');
      await descompactar(parte, montagem, m.solto === true, m.url.endsWith('.zip'), sinal);
      // Só chega aqui com a pasta incompleta. A nossa sai; a de outra pessoa é só renomeada.
      if (nossa(pronto)) rmSync(pronto, { recursive: true, force: true });
      else if (existsSync(pronto)) renameSync(pronto, `${pronto}.incompleta-${Date.now()}`);
      renameSync(montagem, pronto);
      const inicio = `${pronto.split(/[\\/]/).at(-1)!}.incompleta-`;
      for (const n of readdirSync(dirname(pronto))) if (n.startsWith(inicio) && nossa(join(dirname(pronto), n))) rmSync(join(dirname(pronto), n), { recursive: true, force: true });
      if (!instalado(base, m)) throw new ErroModelo('O pacote veio incompleto.');
      rmSync(parte, { force: true });
    } finally { rmSync(montagem, { recursive: true, force: true }); }
  }
}

/** Um instalador por modelo de estúdio. Vazio nos sistemas em que eles não rodam. */
export function instaladoresDeEstudio(pasta: () => string, aoMudar: () => void): Record<PacoteId, InstaladorDeVozes> {
  const ids = Object.keys(MODELOS_ESTUDIO) as PacoteId[];
  const emUso = () => ids.some((id) => MODELOS_ESTUDIO[id].every((m) => instalado(pasta(), m)));
  return Object.fromEntries(ids.map((id) => [id, new InstaladorDeVozes(pasta, aoMudar, TEM_ESTUDIO ? MODELOS_ESTUDIO[id] : [], { modelos: TEM_ESTUDIO ? [MOTOR] : [], emUso })])) as Record<PacoteId, InstaladorDeVozes>;
}

export class ErroModelo extends Error {}
