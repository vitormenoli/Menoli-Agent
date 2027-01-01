import { AudioSampleSink, AudioSampleSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type InputAudioTrack, Mp4OutputFormat, Output, QUALITY_HIGH, type VideoSample, VideoSampleSink } from 'mediabunny';
import { arrumar, emendar, naOrigem, nivelar, type Area, type Recorte } from '../nucleo/cortes';
import { MEDIDAS, QUADROS_POR_SEGUNDO, reamostrar, TAXA_DO_FILME, taxaDoVideo } from '../nucleo/filmagem';
import { porSom } from './emMp4';
import { abrirVideo, NAO_ABRIU } from './abrirVideo';
import type { DoFilme } from './filme';
import { ErroMidia, prepararImagem } from './imagem';
import { blocoDaVez, carregarLetra, corDe, fonteDe, LETRA, letreiro } from './letreiro';

/** Roda fora da página: monta um corte de um vídeo que está no disco, lendo só o pedaço dele. */
export interface PedidoDeRecorte { onde: string; recorte: Recorte }
export type DoRecorte = DoFilme | { feito: number };
const responder = (m: DoRecorte): void => { (self as unknown as { postMessage(m: DoRecorte): void }).postMessage(m); };

/** Com tela sobrando, o título fica o tempo todo. Por cima do vídeo, só no começo. */
const TITULO_S = 3.5;

/** O som dos pedaços, um depois do outro, na altura certa. Nulo quando não tem. */
async function somDos(faixa: InputAudioTrack | null, { pedacos, dura }: Recorte): Promise<{ canais: number; taxa: number; pcm: Int16Array<ArrayBuffer> } | null> {
  if (!faixa || !await faixa.canDecode()) return null;
  const sink = new AudioSampleSink(faixa);
  let taxa = 0, lados: Float32Array[] = [], antes = 0;
  const emendas: number[] = [];
  for (const [a, b] of pedacos) {
    for await (const s of sink.samples(a, b)) {
      if (!taxa) { taxa = s.sampleRate; lados = Array.from({ length: Math.min(2, s.numberOfChannels) }, () => new Float32Array(Math.ceil(dura * taxa))); }
      const n = s.numberOfFrames, um = new Float32Array(n), fim = Math.round((antes + b - a) * taxa), comeco = Math.round(antes * taxa), onde = comeco + Math.round((s.timestamp - a) * taxa);
      // Em som de cinema, a fala vem no canal do meio, e precisa entrar nos dois lados.
      for (let c = 0; c < s.numberOfChannels && c < 3; c++) {
        s.copyTo(um, { planeIndex: c, format: 'f32-planar' });
        for (const [k, lado] of lados.entries()) if (c === 2 || c === k) for (let i = Math.max(0, comeco - onde); i < n && onde + i < fim && onde + i < lado.length; i++) lado[onde + i]! += um[i]! * (c === 2 ? 0.7 : 1);
      }
      s.close();
    }
    antes += b - a;
    if (taxa) emendas.push(Math.round(antes * taxa));
  }
  if (!taxa) return null;
  emendar(lados, emendas.slice(0, -1), taxa);
  nivelar(lados, taxa);
  const prontos = lados.map((l) => { const x = new Int16Array(l.length); for (let i = 0; i < l.length; i++) x[i] = Math.round(Math.max(-1, Math.min(1, l[i]!)) * 32767); return taxa === TAXA_DO_FILME ? x : reamostrar(x, taxa, TAXA_DO_FILME); });
  const canais = prontos.length, pcm = new Int16Array(prontos[0]!.length * canais);
  prontos.forEach((l, k) => { for (let i = 0; i < l.length; i++) pcm[i * canais + k] = l[i]!; });
  return { canais, taxa: TAXA_DO_FILME, pcm };
}

/** O título em até 3 linhas, cada uma com a própria faixa. */
function faixaDoTitulo(c: OffscreenCanvasRenderingContext2D, titulo: string, meio: number, tamanho: number): (forca: number) => void {
  const { width: L, height: A } = c.canvas, largo = L * 0.84;
  let px = tamanho, linhas: string[] = [];
  for (; ; px = Math.floor(px * 0.92)) {
    c.font = fonteDe(px);
    linhas = [];
    for (const p of titulo.split(' ')) { const u = linhas.at(-1), junto = u === undefined ? p : `${u} ${p}`; if (u !== undefined && c.measureText(junto).width <= largo) linhas[linhas.length - 1] = junto; else linhas.push(p); }
    if (px < 30 || (linhas.length <= 3 && linhas.every((l) => c.measureText(l).width <= largo))) break;
  }
  const larguras = linhas.map((l) => c.measureText(l).width), vao = px * 1.34, topo = Math.max(A * 0.07 + vao / 2, A * meio - ((linhas.length - 1) * vao) / 2);
  return (forca) => {
    if (forca <= 0) return;
    c.save();
    c.globalAlpha = forca;
    c.font = fonteDe(px);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = corDe(0);
    linhas.forEach((_, i) => { const w = larguras[i]! + px * 0.7; c.beginPath(); c.roundRect((L - w) / 2, topo + i * vao - vao * 0.52, w, vao * 1.04, px * 0.2); c.fill(); });
    c.fillStyle = '#080b09';
    linhas.forEach((l, i) => c.fillText(l, L / 2, topo + i * vao + px * 0.05));
    c.restore();
  };
}

async function recortar({ onde, recorte }: PedidoDeRecorte): Promise<DoFilme> {
  const entrada = abrirVideo(onde);
  try {
    const video = await entrada.getPrimaryVideoTrack().catch(() => null);
    if (!video || !await video.canDecode()) throw new ErroMidia(NAO_ABRIU);
    const { largura, altura } = MEDIDAS[recorte.forma], l = await video.getDisplayWidth(), a = await video.getDisplayHeight(), lugar = arrumar(recorte.forma, recorte.quadro, l, a);
    const [, som] = await Promise.all([carregarLetra(), entrada.getPrimaryAudioTrack().then((f) => somDos(f, recorte))]);
    // O dobro de quadros levaria o dobro do tempo, e as redes mostram em 30.
    const fps = Math.min(QUADROS_POR_SEGUNDO, Math.max(12, Math.round((await video.computePacketStats(120)).averagePacketRate) || QUADROS_POR_SEGUNDO));
    const bitrate = taxaDoVideo(recorte.dura), codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: largura, height: altura, bitrate, frameRate: fps });
    if (!codec) throw new ErroMidia('Este navegador não consegue montar o vídeo em MP4.');
    const folha = new OffscreenCanvas(largura, altura), c = folha.getContext('2d', { alpha: false })!;
    c.imageSmoothingQuality = 'high';
    const letra = LETRA[recorte.forma], daVez = blocoDaVez(recorte.blocos), escrever = letreiro(c, { ...letra, altura: lugar.legenda });
    const titulo = recorte.titulo ? faixaDoTitulo(c, recorte.titulo, lugar.titulo, letra.tamanho * (recorte.forma === 'em_pe' ? 0.72 : 0.86)) : null;
    // O fundo é o próprio vídeo, bem pequeno e desfocado: esticado de volta, vira só luz e cor.
    const longe = lugar.sobra ? new OffscreenCanvas(Math.round(largura / 12), Math.round(altura / 12)) : null, d = longe?.getContext('2d', { alpha: false });
    if (d) d.filter = 'blur(5px)';
    const enche = arrumar(recorte.forma, 'meio', l, a).de, por = (s: VideoSample, onde: OffscreenCanvasRenderingContext2D, de: Area, x: number, y: number, w: number, h: number): void => s.draw(onde, de.x, de.y, de.l, de.a, x, y, w, h);
    const vestir = (s: VideoSample): void => {
      if (longe && d) {
        por(s, d, enche, -6, -6, longe.width + 12, longe.height + 12);
        c.drawImage(longe, 0, 0, largura, altura);
        c.fillStyle = 'rgb(0 0 0 / 0.42)';
        c.fillRect(0, 0, largura, altura);
      }
      por(s, c, lugar.de, lugar.em.x, lugar.em.y, lugar.em.l, lugar.em.a);
    };
    const alvo = new BufferTarget(), saida = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: alvo }), filme = new CanvasSource(folha, { codec, bitrate });
    saida.addVideoTrack(filme, { frameRate: fps });
    const codecDoSom = som && await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: som.canais, sampleRate: som.taxa, quality: QUALITY_HIGH });
    if (som && !codecDoSom) throw new ErroMidia('Este navegador não consegue pôr o som no vídeo.');
    const trilha = codecDoSom ? new AudioSampleSource({ codec: codecDoSom, quality: QUALITY_HIGH }) : null;
    if (trilha) saida.addAudioTrack(trilha);
    await saida.start();
    const quadros = Math.max(1, Math.round(recorte.dura * fps)), capa = Math.min(quadros - 1, Math.round(1.2 * fps)), tempos = Array.from({ length: quadros }, (_, i) => naOrigem(recorte.pedacos, (i + 0.5) / fps));
    let mini = '', segundo = 0, contou = Date.now(), i = 0, ultimo: VideoSample | null = null;
    try {
      for await (const s of new VideoSampleSink(video).samplesAtTimestamps(tempos)) {
        if (s) { ultimo?.close(); ultimo = s; }
        // Antes do primeiro quadro do vídeo ainda não há o que mostrar.
        if (ultimo) vestir(ultimo); else { c.fillStyle = '#080b09'; c.fillRect(0, 0, largura, altura); }
        const t = i / fps;
        titulo?.(lugar.sobra ? 1 : Math.min(1, (TITULO_S - t) / 0.3));
        escrever(t, daVez(t).visivel);
        await filme.add(t, 1 / fps);
        if (i === capa) { const p = await prepararImagem(await folha.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), 480); mini = p.mini.slice(p.mini.indexOf(',') + 1); }
        if (trilha && som) for (; segundo <= t + 1 && segundo * som.taxa * som.canais < som.pcm.length; segundo++) await porSom(trilha, som, segundo);
        i++;
        if (Date.now() - contou > 700) { contou = Date.now(); responder({ feito: i / quadros }); }
      }
      if (trilha && som) for (; segundo * som.taxa * som.canais < som.pcm.length; segundo++) await porSom(trilha, som, segundo);
      filme.close();
      trilha?.close();
      await saida.finalize();
    } catch (e) { await saida.cancel().catch(() => undefined); throw e; } finally { ultimo?.close(); }
    return { pronta: new Blob([alvo.buffer!], { type: 'video/mp4' }), largura, altura, duracao: i / fps, mini };
  } finally { entrada.dispose(); }
}

self.onmessage = async ({ data }: MessageEvent<PedidoDeRecorte>) => {
  // Achar o começo do trecho em um arquivo grande pode levar um tempo, e sem notícia o servidor acha que a janela travou.
  const vivo = setInterval(() => responder({ feito: -1 }), 10_000);
  try { responder(await recortar(data)); } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : 'Não consegui montar o corte.' }); } finally { clearInterval(vivo); }
};
