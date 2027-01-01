import { AudioSample, AudioSampleSource, BufferTarget, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_HIGH, VideoSample, VideoSampleSource } from 'mediabunny';
import type { Avi } from '../nucleo/avi';
import { ErroMidia } from './imagem';

/** Um MP4 com o que o navegador traz de fábrica: H.264 e AAC onde tem, que é o que abre em todo lugar, e o mais próximo disso onde não tem. */
export async function emMp4({ largura, altura, fps, quadros, som }: Avi): Promise<{ pronta: Blob; meio: ImageBitmap }> {
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: largura, height: altura, quality: QUALITY_HIGH, frameRate: fps });
  if (!codec) throw new ErroMidia('Este navegador não consegue montar o vídeo em MP4.');
  const alvo = new BufferTarget(), saida = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: alvo });
  const filme = new VideoSampleSource({ codec, quality: QUALITY_HIGH });
  saida.addVideoTrack(filme, { frameRate: fps });
  const codecDoSom = som && await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: som.canais, sampleRate: som.taxa, quality: QUALITY_HIGH });
  const trilha = codecDoSom ? new AudioSampleSource({ codec: codecDoSom, quality: QUALITY_HIGH }) : null;
  if (trilha) saida.addAudioTrack(trilha);
  await saida.start();
  let meio: ImageBitmap | undefined, segundo = 0;
  const sonsAte = async (s: number): Promise<void> => { if (trilha && som) for (; segundo <= s && segundo * som.taxa * som.canais < som.pcm.length; segundo++) await porSom(trilha, som, segundo); };
  try {
    for (const [i, q] of quadros.entries()) {
      const quadro = await createImageBitmap(new Blob([q as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })).catch(() => { throw new ErroMidia('Um quadro do vídeo não abriu.'); });
      const pedaco = new VideoSample(quadro, { timestamp: i / fps, duration: 1 / fps });
      await filme.add(pedaco);
      pedaco.close();
      if (i === Math.floor(quadros.length / 2)) meio = quadro; else quadro.close();
      // O som vai junto com os quadros, e não todo no fim.
      await sonsAte(i / fps);
    }
    await sonsAte(quadros.length / fps + 1);
    filme.close();
    trilha?.close();
    await saida.finalize();
  } catch (e) { await saida.cancel().catch(() => undefined); throw e; }
  return { pronta: new Blob([alvo.buffer!], { type: 'video/mp4' }), meio: meio! };
}

/** Um segundo de som. */
export async function porSom(trilha: AudioSampleSource, { canais, taxa, pcm }: NonNullable<Avi['som']>, segundo: number): Promise<void> {
  const data = pcm.slice(segundo * taxa * canais, (segundo + 1) * taxa * canais);
  if (!data.length) return;
  const pedaco = new AudioSample({ data, format: 's16', numberOfChannels: canais, sampleRate: taxa, timestamp: segundo });
  await trilha.add(pedaco);
  pedaco.close();
}
