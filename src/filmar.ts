import { AudioSampleSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny';
import { desempacotar, fundoEm, MEDIDAS, QUADROS_POR_SEGUNDO as FPS, reamostrar, TAXA_DO_FILME, taxaDoVideo, volumeEm, type Cena } from '../nucleo/filmagem';
import { porSom } from './emMp4';
import type { DoFilme } from './filme';
import { ErroMidia, prepararImagem } from './imagem';
import { blocoDaVez, carregarLetra, corDe as cor, LETRA, letreiro } from './letreiro';

/** Roda fora da página: desenha a narração quadro a quadro e entrega um MP4. Enquanto trabalha, conta quanto já fez. */
export type DaFilmagem = DoFilme | { feito: number };
const responder = (m: DaFilmagem): void => { (self as unknown as { postMessage(m: DaFilmagem): void }).postMessage(m); };

const BARRAS = 41;

/** Cada imagem já cortada no tamanho do quadro, com uma sobra para a câmera chegar perto sem perder nitidez. */
async function preparar(b: Uint8Array, largura: number, altura: number): Promise<OffscreenCanvas> {
  const foto = await createImageBitmap(new Blob([b as Uint8Array<ArrayBuffer>])).catch(() => { throw new ErroMidia('Uma das imagens de fundo não abriu. Troque por PNG ou JPG.'); });
  const t = new OffscreenCanvas(Math.round(largura * 1.1), Math.round(altura * 1.1)), c = t.getContext('2d')!, e = Math.max(t.width / foto.width, t.height / foto.height);
  c.imageSmoothingQuality = 'high';
  c.drawImage(foto, (t.width - foto.width * e) / 2, (t.height - foto.height * e) / 2, foto.width * e, foto.height * e);
  foto.close();
  return t;
}

function desenhista(c: OffscreenCanvasRenderingContext2D, cena: Cena, fundos: readonly OffscreenCanvas[], pcm: Int16Array): (t: number) => void {
  const { width: L, height: A } = c.canvas, { altura } = LETRA[cena.forma], daVez = blocoDaVez(cena.blocos), escrever = letreiro(c, LETRA[cena.forma], cena.pessoas);
  const sombra = c.createLinearGradient(0, 0, 0, A);
  for (const [onde, forca] of [[0, 0.3], [altura - 0.3, 0.1], [altura, 0.55], [1, 0.75]] as const) sombra.addColorStop(Math.max(0, onde), `rgb(0 0 0 / ${forca})`);
  return (t) => {
    const { atual, visivel } = daVez(t), quem = atual?.quem ?? 0;
    c.globalAlpha = 1;
    c.fillStyle = '#080b09';
    c.fillRect(0, 0, L, A);
    if (fundos.length) {
      c.imageSmoothingQuality = 'high';
      for (const { qual, forca, zoom } of fundoEm(t, cena.trocas, cena.dura)) { c.globalAlpha = forca; c.drawImage(fundos[qual]!, (L - L * zoom) / 2, (A - A * zoom) / 2, L * zoom, A * zoom); }
      c.globalAlpha = 1;
      c.fillStyle = sombra;
      c.fillRect(0, 0, L, A);
    } else {
      // Sem imagem, é a voz que se vê.
      const meio = A * (cena.forma === 'deitada' ? 0.42 : 0.38), passo = (L * 0.72) / BARRAS, maximo = A * (cena.forma === 'deitada' ? 0.26 : 0.13), agora = volumeEm(pcm, cena.taxa, t, 0.12);
      const luz = c.createRadialGradient(L / 2, meio, 0, L / 2, meio, Math.max(L, A) * 0.55);
      luz.addColorStop(0, `${cor(quem)}${Math.round(22 + agora * 26).toString(16).padStart(2, '0')}`);
      luz.addColorStop(1, `${cor(quem)}00`);
      c.fillStyle = luz;
      c.fillRect(0, 0, L, A);
      c.fillStyle = cor(quem);
      for (let i = 0; i < BARRAS; i++) {
        const longe = Math.abs(i - (BARRAS - 1) / 2), v = volumeEm(pcm, cena.taxa, t - longe * 0.022, 0.05) * (1 - (longe / BARRAS) * 1.5), h = Math.max(passo * 0.46, v * maximo * 2);
        c.globalAlpha = 0.35 + 0.65 * (1 - longe / BARRAS * 2);
        c.beginPath();
        c.roundRect(L * 0.14 + i * passo + passo * 0.27, meio - h / 2, passo * 0.46, h, passo * 0.23);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    escrever(t, visivel);
  };
}

async function filmar(b: Uint8Array): Promise<DoFilme> {
  const tudo = desempacotar(b);
  if (!tudo) throw new ErroMidia('A narração não chegou inteira. Tente de novo.');
  const { cena, pcm, fundos } = tudo, { largura, altura } = MEDIDAS[cena.forma];
  await carregarLetra();
  const prontos = await Promise.all(fundos.map((f) => preparar(f, largura, altura)));
  const bitrate = taxaDoVideo(cena.dura), codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: largura, height: altura, bitrate, frameRate: FPS });
  if (!codec) throw new ErroMidia('Este navegador não consegue montar o vídeo em MP4.');
  const folha = new OffscreenCanvas(largura, altura), c = folha.getContext('2d', { alpha: false })!, desenhar = desenhista(c, cena, prontos, pcm);
  const alvo = new BufferTarget(), saida = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: alvo }), filme = new CanvasSource(folha, { codec, bitrate });
  saida.addVideoTrack(filme, { frameRate: FPS });
  const codecDoSom = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 1, sampleRate: TAXA_DO_FILME, quality: QUALITY_HIGH });
  if (!codecDoSom) throw new ErroMidia('Este navegador não consegue pôr o som no vídeo.');
  const trilha = new AudioSampleSource({ codec: codecDoSom, quality: QUALITY_HIGH }), som = { canais: 1, taxa: TAXA_DO_FILME, pcm: reamostrar(pcm, cena.taxa, TAXA_DO_FILME) };
  saida.addAudioTrack(trilha);
  await saida.start();
  const quadros = Math.ceil(cena.dura * FPS), bom = cena.blocos[Math.floor(cena.blocos.length / 2)], capa = Math.min(quadros - 1, Math.round((bom ? (bom.de + Math.min(bom.ate, bom.de + 1)) / 2 : 0) * FPS));
  let mini = '', segundo = 0, contou = Date.now();
  try {
    for (let i = 0; i < quadros; i++) {
      desenhar(i / FPS);
      await filme.add(i / FPS, 1 / FPS);
      if (i === capa) { const p = await prepararImagem(await folha.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), 480); mini = p.mini.slice(p.mini.indexOf(',') + 1); }
      for (; segundo <= i / FPS + 1 && segundo * som.taxa < som.pcm.length; segundo++) await porSom(trilha, som, segundo);
      if (Date.now() - contou > 700) { contou = Date.now(); responder({ feito: i / quadros }); }
    }
    filme.close();
    trilha.close();
    await saida.finalize();
  } catch (e) { await saida.cancel().catch(() => undefined); throw e; }
  return { pronta: new Blob([alvo.buffer!], { type: 'video/mp4' }), largura, altura, duracao: cena.dura, mini };
}

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  try { responder(await filmar(new Uint8Array(await data.arrayBuffer()))); } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : 'Não consegui montar o vídeo.' }); }
};
