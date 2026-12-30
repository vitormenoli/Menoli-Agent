import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import type { EstadoVozes } from '../../nucleo/protocolo';

const PAGINA = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

interface Modelo { pasta: string; url: string; bytes: number; sha256: string; precisa: string[]; solto?: boolean }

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

export const ARQUIVO_ESTUDIO = join('modelos', 'voxcpm2-q8.gguf');
export const PROGRAMA_ESTUDIO = join('motor', 'audiocpp_server.exe');

/** Vozes de estúdio, só no Windows por enquanto: é onde o programa delas foi testado. */
export const MODELOS_ESTUDIO: readonly Modelo[] = process.platform === 'win32' && process.arch === 'x64' ? [
  {
    pasta: 'motor', url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-windows-x64-vulkan-portable.zip', solto: true,
    bytes: 59411087, sha256: '99e8a05111441e504b9c3df7a4f8c4a3d79abc3fd2c4ea14e50d09e11718295f', precisa: ['audiocpp_server.exe', 'ggml-vulkan.dll'],
  },
  {
    pasta: '', url: 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/VoxCPM2-GGUF/voxcpm2-q8_0.gguf',
    bytes: 2_955_007_488, sha256: '8df1faf274e1bdeedef1fd9ddd6aba6632536f66f2e080991d2352af35ceef72', precisa: [ARQUIVO_ESTUDIO],
  },
] : [];

const instalado = (base: string, m: Modelo): boolean => m.precisa.every((f) => { try { return statSync(join(base, m.pasta, f)).size > 0; } catch { return false; } });
export const vozesInstaladas = (base: string): boolean => MODELOS.every((m) => instalado(base, m));

function descompactar(arquivo: string, destino: string, solto: boolean, sinal: AbortSignal): Promise<void> {
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((ok, falha) => {
    execFile(tar, ['-xf', arquivo, '-C', destino, ...(solto ? [] : ['--strip-components=1'])], { windowsHide: true, signal: sinal }, (e) => (e ? falha(e) : ok()));
  });
}

/** Baixa os modelos de voz uma vez, conferindo cada arquivo antes de usar. */
export class InstaladorDeVozes {
  private corte: AbortController | null = null;
  private andamento: Pick<EstadoVozes, 'etapa' | 'feito'> = { etapa: 'parado', feito: 0 };
  private erro = '';
  private avisado = 0;

  constructor(private readonly pasta: () => string, private readonly aoMudar: () => void, private readonly modelos: readonly Modelo[] = MODELOS) {}

  estado(): EstadoVozes {
    const base = this.pasta();
    return {
      ...this.andamento, pasta: base, instaladas: this.modelos.length > 0 && this.modelos.every((m) => instalado(base, m)),
      total: this.modelos.reduce((s, m) => s + m.bytes, 0), ...(this.erro ? { erro: this.erro } : {}),
    };
  }

  cancelar(): void { this.corte?.abort(); }

  /** Apaga só o que este instalador baixa. */
  remover(): void {
    if (this.corte) return;
    this.erro = '';
    try { for (const m of this.modelos) rmSync(join(this.pasta(), m.pasta || m.precisa[0]!), { recursive: true, force: true }); } catch { this.erro = 'Não consegui apagar tudo. Feche o que estiver usando a voz e tente de novo.'; }
    this.aoMudar();
  }

  /** Devolve true quando tudo ficou pronto para usar. */
  async instalar(): Promise<boolean> {
    if (this.corte) return false;
    const corte = new AbortController();
    this.corte = corte;
    this.erro = '';
    const base = this.pasta();
    let feito = 0;
    try {
      mkdirSync(base, { recursive: true });
      for (const m of this.modelos) {
        if (!instalado(base, m)) await this.um(base, m, feito, corte.signal);
        feito += m.bytes;
      }
      return true;
    } catch (e) {
      if (!corte.signal.aborted) this.erro = e instanceof ErroModelo ? e.message : 'Não consegui baixar as vozes. Confira a internet e o espaço no disco e tente de novo.';
      return false;
    } finally {
      this.corte = null;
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

  private async um(base: string, m: Modelo, antes: number, sinal: AbortSignal): Promise<void> {
    const parte = join(base, `${m.pasta || m.precisa[0]}.parte`);
    const montagem = join(base, `${m.pasta}.montando`);
    try {
      mkdirSync(dirname(parte), { recursive: true });
      this.mostrar('baixando', antes);
      const r = await fetch(m.url, { signal: sinal });
      if (!r.ok || !r.body) throw new ErroModelo(`O site respondeu com erro ${r.status}. Tente de novo mais tarde.`);
      const soma = createHash('sha256');
      const saida = createWriteStream(parte);
      const falhou = new Promise<never>((_ok, falha) => saida.once('error', falha));
      falhou.catch(() => undefined);
      let bytes = 0;
      try {
        for await (const pedaco of r.body) {
          bytes += pedaco.length;
          if (bytes > m.bytes) throw new ErroModelo('O arquivo baixado é maior do que o esperado, então não usei.');
          soma.update(pedaco);
          if (!saida.write(pedaco)) await Promise.race([new Promise<void>((ok) => saida.once('drain', () => ok())), falhou]);
          this.mostrar('baixando', antes + bytes);
        }
      } finally { await new Promise<void>((ok) => { saida.destroyed ? ok() : saida.end(() => ok()); }); }
      if (bytes !== m.bytes || soma.digest('hex') !== m.sha256) throw new ErroModelo('O arquivo baixado não é o esperado, então não usei. Tente de novo.');
      if (!m.pasta) return renameSync(parte, join(base, m.precisa[0]!));
      this.mostrar('abrindo', antes + bytes);
      rmSync(montagem, { recursive: true, force: true });
      mkdirSync(montagem);
      await descompactar(parte, montagem, m.solto === true, sinal);
      const pronto = join(base, m.pasta);
      // Só chega aqui com a pasta incompleta, então ela sai para dar lugar à nova.
      if (existsSync(pronto)) renameSync(pronto, `${pronto}.incompleta-${Date.now()}`);
      renameSync(montagem, pronto);
      if (!instalado(base, m)) throw new ErroModelo('O pacote de voz veio incompleto.');
    } finally {
      rmSync(parte, { force: true });
      rmSync(montagem, { recursive: true, force: true });
    }
  }
}

export class ErroModelo extends Error {}
