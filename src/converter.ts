import { registerMp3Encoder } from '@mediabunny/mp3-encoder';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { BufferTarget, Conversion, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type InputVideoTrack, Output, Quality, StreamTarget, VideoSampleSink } from 'mediabunny';
import { apertar, ErroDeConversao, pedacoDe, planejar, type Plano } from '../nucleo/conversao';
import { abrirVideo } from './abrirVideo';
import { emSom, fechar, type Feito, formatoDe, mandar, mandarTudo, miniDe, NAO_ABRIU, nomeDo, olhar, PEDACO, type PedidoDeConverter, responder, TENTATIVAS } from './arquivoNovo';
import { ErroMidia } from './imagem';
import { juntar } from './juntar';

export type { DaConversao, PedidoDeConverter } from './arquivoNovo';

registerMp3Encoder();

/** O que não mudou de um quadro para o outro fica transparente: é o que deixa um GIF de tela leve. */
async function gif(video: InputVideoTrack, { largura, altura, fps }: Exclude<Plano['video'], 'copiar' | null>, de: number, ate: number, andou: (f: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const folha = new OffscreenCanvas(largura, altura), c = folha.getContext('2d', { alpha: false, willReadFrequently: true })!, quadros = Math.max(1, Math.round((ate - de) * fps)), saida = GIFEncoder(), TRANSPARENTE = 255;
  c.imageSmoothingQuality = 'high';
  let antes: Uint8ClampedArray | null = null, i = 0, atraso = 0;
  for await (const s of new VideoSampleSink(video).samplesAtTimestamps(Array.from({ length: quadros }, (_, k) => de + k / fps))) {
    if (s) { s.draw(c, 0, 0, largura, altura); s.close(); }
    const { data } = c.getImageData(0, 0, largura, altura), paleta = quantize(data, 255), indices = applyPalette(data, paleta);
    while (paleta.length < 256) paleta.push([0, 0, 0]);
    if (antes) for (let p = 0, k = 0; k < indices.length; k++, p += 4) {
      if (Math.abs(data[p]! - antes[p]!) + Math.abs(data[p + 1]! - antes[p + 1]!) + Math.abs(data[p + 2]! - antes[p + 2]!) < 18) indices[k] = TRANSPARENTE;
      else { antes[p] = data[p]!; antes[p + 1] = data[p + 1]!; antes[p + 2] = data[p + 2]!; }
    }
    // O GIF conta o tempo em centésimos: sem somar o que sobra, ele andaria mais devagar do que o vídeo.
    const ja = atraso;
    atraso = Math.round(((i + 1) * 100) / fps);
    saida.writeFrame(indices, largura, altura, { palette: paleta, delay: (atraso - ja) * 10, ...(antes ? { transparent: true, transparentIndex: TRANSPARENTE, dispose: 1 } : { dispose: 1 }) });
    antes ??= new Uint8ClampedArray(data);
    i++;
    andou(i / quadros);
  }
  saida.finish();
  return saida.bytesView();
}

async function converter(p: PedidoDeConverter): Promise<Feito> {
  const { conversao: c } = p, entrada = abrirVideo(p.onde);
  let contou = 0;
  const andou = (feito: number): void => { if (Date.now() - contou > 700) { contou = Date.now(); responder({ feito: Math.min(1, Math.max(0, feito)) }); } };
  try {
    const { original, video } = await olhar(entrada, p.bytes), { de, ate } = pedacoDe(original.dura, c), dura = ate - de, notas: string[] = [], comImagem = c.para === 'mp4' || c.para === 'gif';
    let aperto = 1, feito: { largura: number; altura: number } | null = null, tamanho = 0;
    const abreVideo = video !== null && comImagem && await video.canDecode();
    for (let vez = 1; !feito; vez++) {
      const plano = planejar(original, c, aperto), v = plano.video, s = plano.som, tem = c.ateMb ? c.ateMb * 1_000_000 : Infinity;
      if (v && v !== 'copiar' && !abreVideo) {
        // Só trocar de caixa não precisa abrir o vídeo.
        if (c.para === 'gif' || c.ateMb || c.menor || c.altura || c.de !== undefined || c.ate !== undefined) throw new ErroMidia(`Esse vídeo está em ${nomeDo(original.video!)}, e este computador não consegue abrir para mudar.`);
        plano.video = 'copiar';
        notas.push(`O vídeo continua em ${nomeDo(original.video!)}, que este computador não consegue abrir para trocar: pode não tocar em todo lugar.`);
      }
      if (c.para === 'gif') {
        const medida = v as Exclude<Plano['video'], 'copiar' | null>, dados = await gif(video!, medida, de, ate, andou);
        if (dados.length > tem && vez < TENTATIVAS + 2) { aperto = apertar(aperto, dados.length, c.ateMb!); if (Math.min(medida.largura, medida.altura) > 60) continue; }
        if (dados.length > tem) throw new ErroMidia('Esse trecho não cabe nesse tamanho em GIF. Peça em MP4, que fica muito menor, ou um trecho mais curto.');
        tamanho = await mandarTudo(p, dados);
        feito = medida;
        break;
      }
      // O que cabe na memória sai com o índice na frente, e aí toca antes de baixar inteiro.
      const grande = !c.ateMb && (c.para === 'wav' ? dura * 200_000 > 3.5e9 : p.bytes > 1.5e9), naMemoria = (c.ateMb ?? Infinity) <= 400;
      let ate2 = 0;
      const alvo = naMemoria ? new BufferTarget() : new StreamTarget(new WritableStream({ write: async ({ data, position }) => { await mandar(p, position, data); ate2 = Math.max(ate2, position + data.length); } }), { chunked: true, chunkSize: PEDACO });
      const formato = formatoDe(c.para, grande), saida = new Output({ format: formato, target: alvo });
      const videoNovo = plano.video && plano.video !== 'copiar' ? plano.video : null, qualidade = videoNovo && new Quality({ bitrate: videoNovo.taxa });
      const codec = videoNovo && await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: videoNovo.largura, height: videoNovo.altura, frameRate: videoNovo.fps, quality: qualidade! });
      if (videoNovo && !codec) throw new ErroMidia('Este computador não consegue montar o vídeo em MP4.');
      const somNovo = s && s !== 'copiar' ? s : null, querem = c.para === 'mp3' ? ['mp3' as const] : c.para === 'ogg' ? ['opus' as const] : c.para === 'm4a' ? ['aac' as const] : ['aac' as const, 'opus' as const];
      const doSom = c.para === 'wav' ? 'pcm-s16' as const : somNovo && await getFirstEncodableAudioCodec(querem, { numberOfChannels: somNovo.canais, sampleRate: 48_000, quality: new Quality({ bitrate: somNovo.taxa }) }) as 'mp3' | 'aac' | 'opus' | null;
      if (somNovo && !doSom) throw new ErroMidia(c.para === 'm4a' ? 'Este computador não consegue fazer M4A. Peça em MP3, que eu faço.' : 'Este computador não consegue converter esse som.');
      const inteiro = de === 0 && ate === original.dura, soUma = !inteiro || c.ateMb !== undefined || c.menor === true || !comImagem;
      // Sem o ritmo, quem monta o vídeo conta 30 quadros por segundo, e um de 60 sairia com o dobro do tamanho.
      const conversao = await Conversion.init({
        input: entrada, output: saida, tracks: soUma ? 'primary' : 'all', showWarnings: false, ...(inteiro ? {} : { trim: { start: de, end: ate } }),
        // Sem isto, um trecho copiado começaria no quadro inteiro anterior, às vezes vários segundos antes.
        copy: { boundaryTolerance: 0.1 },
        video: !plano.video ? { discard: true } : videoNovo ? { codec: codec!, width: videoNovo.largura, height: videoNovo.altura, fit: 'fill', quality: qualidade!, ...(videoNovo.fps < original.fps - 0.5 || videoNovo.fps > 32 ? { frameRate: videoNovo.fps } : {}), forceTranscode: true } : {},
        audio: !s ? { discard: true } : somNovo ? (faixa) => emSom(faixa.getSampleRate(), somNovo, doSom!, c.para) : {},
      });
      if (!conversao.isValid) { const motivo = conversao.discardedTracks.find((d) => d.reason !== 'discarded_by_user'); console.error('[converter]', motivo?.reason); throw new ErroMidia(NAO_ABRIU); }
      const perdidas = conversao.discardedTracks.filter((d) => d.reason !== 'discarded_by_user');
      if (perdidas.some((d) => d.track.isAudioTrack()) && !conversao.utilizedTracks.some((t) => t.isAudioTrack())) notas.push('O som ficou de fora: este computador não consegue abrir ele.');
      conversao.onProgress = (f) => andou(vez > 1 ? 0.9 + f * 0.1 : f);
      await conversao.execute();
      if (alvo instanceof BufferTarget) {
        const dados = new Uint8Array(alvo.buffer!);
        if (dados.length > tem && plano.video !== 'copiar' && s !== 'copiar' && vez < TENTATIVAS) { aperto = apertar(aperto, dados.length, c.ateMb!); continue; }
        if (dados.length > tem) throw new ErroMidia(`Tentei, mas não coube em ${c.ateMb} MB. Me diga um trecho, ou um tamanho maior.`);
        tamanho = await mandarTudo(p, dados);
      } else tamanho = ate2;
      if (codec && codec !== 'avc') notas.push(`O vídeo saiu em ${nomeDo(codec)}: este computador não faz H.264.`);
      if (c.para === 'mp4' && doSom === 'opus') notas.push('O som saiu em Opus: este computador não faz AAC, e o WhatsApp pode não tocar.');
      if (c.menor && tamanho > p.bytes * (dura / original.dura) * 0.9) notas.push('Ele já estava bem apertado: diminuir mais estragaria. Se precisar, me diga um tamanho, como "até 5 MB".');
      feito = videoNovo ?? { largura: comImagem ? original.largura : 0, altura: comImagem ? original.altura : 0 };
    }
    await fechar(p, tamanho);
    return { duracao: dura, ...feito, mini: video && abreVideo ? await miniDe(video, de + Math.min(1.2, dura / 2), original.largura, original.altura) : '', nota: [...new Set(notas)].join(' ') };
  } finally { entrada.dispose(); }
}
self.onmessage = async ({ data }: MessageEvent<PedidoDeConverter>) => {
  // Abrir um arquivo grande e fechar o novo podem levar um tempo, e sem notícia o servidor acha que a janela travou.
  const vivo = setInterval(() => responder({ feito: -1 }), 10_000);
  try { responder(await (data.mais?.length ? juntar(data) : converter(data))); } catch (e) {
    if (!(e instanceof ErroMidia || e instanceof ErroDeConversao)) console.error('[converter]', e);
    responder({ erro: e instanceof ErroMidia || e instanceof ErroDeConversao ? e.message : 'Não consegui converter esse arquivo.' });
  } finally { clearInterval(vivo); }
};
