import { AudioSampleSource, BufferTarget, CanvasSource, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny';
import fonte from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url';
import { desempacotar, fundoEm, MEDIDAS, QUADROS_POR_SEGUNDO as FPS, reamostrar, TAXA_DO_FILME, taxaDoVideo, volumeEm, type Bloco, type Cena } from '../nucleo/filmagem';
import { porSom } from './emMp4';
import type { DoFilme } from './filme';
import { ErroMidia, prepararImagem } from './imagem';

/** Roda fora da página: desenha a narração quadro a quadro e entrega um MP4. Enquanto trabalha, conta quanto já fez. */
export type DaFilmagem = DoFilme | { feito: number };
const responder = (m: DaFilmagem): void => { (self as unknown as { postMessage(m: DaFilmagem): void }).postMessage(m); };

/** Uma cor para cada pessoa da conversa. */
const CORES = ['#77dd77', '#6cb8ff', '#ffc65c', '#ff9ab0'];
const LETRA: Readonly<Record<Cena['forma'], { tamanho: number; altura: number }>> = { em_pe: { tamanho: 108, altura: 0.64 }, deitada: { tamanho: 66, altura: 0.84 }, quadrada: { tamanho: 78, altura: 0.76 } };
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
  const { width: L, height: A } = c.canvas, { tamanho, altura } = LETRA[cena.forma], cor = (quem: number): string => CORES[quem % CORES.length]!;
  const fonteDe = (px: number): string => `700 ${px}px Menoli, 'Segoe UI', 'Helvetica Neue', sans-serif`;
  const sombra = c.createLinearGradient(0, 0, 0, A);
  for (const [onde, forca] of [[0, 0.3], [altura - 0.3, 0.1], [altura, 0.55], [1, 0.75]] as const) sombra.addColorStop(Math.max(0, onde), `rgb(0 0 0 / ${forca})`);
  /** Uma palavra comprida demais diminui o bloco inteiro dela. */
  const tamanhos = new Map<Bloco, number>();
  const tamanhoDe = (b: Bloco): number => {
    const tem = tamanhos.get(b);
    if (tem) return tem;
    c.font = fonteDe(tamanho);
    const maior = Math.max(...b.linhas.map((l) => c.measureText(l.map((p) => p.texto).join(' ')).width)), px = Math.floor(tamanho * Math.min(1, (L * 0.88) / maior));
    tamanhos.set(b, px);
    return px;
  };
  let atual = 0;
  return (t) => {
    while (atual < cena.blocos.length - 1 && cena.blocos[atual + 1]!.de <= t) atual++;
    const b = cena.blocos[atual], visivel = b && t >= b.de - 0.001 && t < b.ate ? b : undefined, quem = b?.quem ?? 0;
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
    if (!visivel) return;
    const px = tamanhoDe(visivel), vao = px * 1.2, topo = A * altura - ((visivel.linhas.length - 1) * vao) / 2, entra = Math.min(1, (t - visivel.de) / 0.12);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = '#050706';
    const nome = cena.pessoas[visivel.quem];
    if (nome) {
      const p = Math.round(px * 0.46);
      c.font = fonteDe(p);
      const largo = c.measureText(nome).width, y = topo - vao * 1.02;
      c.fillStyle = cor(visivel.quem);
      c.beginPath();
      c.roundRect((L - largo) / 2 - p * 0.7, y - p * 0.82, largo + p * 1.4, p * 1.64, p * 0.82);
      c.fill();
      c.fillStyle = '#080b09';
      c.fillText(nome, (L - largo) / 2, y + p * 0.06);
    }
    c.font = fonteDe(px);
    c.lineWidth = px * 0.2;
    c.save();
    c.translate(L / 2, A * altura);
    c.scale(0.94 + 0.06 * entra, 0.94 + 0.06 * entra);
    c.translate(-L / 2, -A * altura);
    const espaco = c.measureText(' ').width, dita = visivel.linhas.flat().findLast((p) => t >= p.de - 0.03 && t < p.ate + 0.06);
    visivel.linhas.forEach((l, i) => {
      const larguras = l.map((p) => c.measureText(p.texto).width), y = topo + i * vao;
      let x = (L - larguras.reduce((n, w) => n + w, 0) - espaco * (l.length - 1)) / 2;
      const postas = l.map((p, j) => { const r = { p, x }; x += larguras[j]! + espaco; return r; });
      for (const { p, x: onde } of postas) c.strokeText(p.texto, onde, y);
      for (const { p, x: onde } of postas) { c.fillStyle = p === dita ? cor(visivel.quem) : '#fff'; c.fillText(p.texto, onde, y); }
    });
    c.restore();
  };
}

async function filmar(b: Uint8Array): Promise<DoFilme> {
  const tudo = desempacotar(b);
  if (!tudo) throw new ErroMidia('A narração não chegou inteira. Tente de novo.');
  const { cena, pcm, fundos } = tudo, { largura, altura } = MEDIDAS[cena.forma];
  const letra = new FontFace('Menoli', `url(${fonte})`, { weight: '300 700' });
  // Sem ela, entra a letra do sistema.
  await letra.load().then((f) => (self as unknown as { fonts: FontFaceSet }).fonts.add(f)).catch(() => undefined);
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
