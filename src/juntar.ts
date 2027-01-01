import { AudioSample, AudioSampleSource, BufferTarget, Conversion, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, MkvOutputFormat, NullTarget, Output, Quality, StreamTarget, VideoSampleSource } from 'mediabunny';
import { apertar, comoUmSo, planejar } from '../nucleo/conversao';
import { abrirVideo } from './abrirVideo';
import { fechar, type Feito, formatoDe, mandar, mandarTudo, miniDe, NAO_ABRIU, nomeDo, olhar, PEDACO, type PedidoDeConverter, responder, TENTATIVAS } from './arquivoNovo';
import { ErroMidia } from './imagem';

const TAXA = 48_000, ORDEM = ['primeiro', 'segundo', 'terceiro', 'quarto', 'quinto'];
const qual = (i: number): string => (ORDEM[i] ? `O ${ORDEM[i]}` : `O número ${i + 1}`);

/** O som inteiro, sem buraco: quem edita depois não acha a fala fora do lugar. */
class Trilha {
  private escritos = 0;
  constructor(private readonly fonte: AudioSampleSource, private readonly canais: number) {}
  private async por(data: Float32Array<ArrayBuffer>): Promise<void> {
    const s = new AudioSample({ data, format: 'f32', numberOfChannels: this.canais, sampleRate: TAXA, timestamp: this.escritos / TAXA });
    this.escritos += data.length / this.canais;
    try { await this.fonte.add(s); } finally { s.close(); }
  }
  /** Silêncio até este ponto, em segundos. */
  async calar(ate: number): Promise<void> {
    for (let falta = Math.round(ate * TAXA) - this.escritos; falta > 0; falta = Math.round(ate * TAXA) - this.escritos) await this.por(new Float32Array(Math.min(falta, TAXA) * this.canais));
  }
  /** `em`: onde este pedaço começa. `fim`: dali para a frente já é o próximo arquivo. */
  async tocar(s: AudioSample, em: number, fim: number): Promise<void> {
    // Menos de um centésimo é só arredondamento: um silêncio ali viraria um estalo.
    if (em * TAXA - this.escritos > TAXA / 100) await this.calar(em);
    const cabem = Math.min(s.numberOfFrames, Math.round(fim * TAXA) - this.escritos);
    if (cabem <= 0) return;
    const tudo = new Float32Array(s.numberOfFrames * this.canais);
    s.copyTo(tudo, { planeIndex: 0, format: 'f32' });
    await this.por(tudo.slice(0, cabem * this.canais));
  }
}

/** Vários arquivos em um só, na ordem em que vieram. Cada um é lido do disco aos poucos, e nenhum muda. */
export async function juntar(p: PedidoDeConverter): Promise<Feito> {
  const { conversao: c } = p, tamanhos = [p.bytes, ...p.mais!], entradas = tamanhos.map((_, i) => abrirVideo(i ? `${p.onde}/${i}` : p.onde));
  let contou = 0;
  const andou = (feito: number): void => { if (Date.now() - contou > 700) { contou = Date.now(); responder({ feito: Math.min(1, Math.max(0, feito)) }); } };
  try {
    const partes: Array<Awaited<ReturnType<typeof olhar>>> = [], notas: string[] = [], tem = c.ateMb ? c.ateMb * 1_000_000 : Infinity;
    for (const [i, entrada] of entradas.entries()) {
      const o = await olhar(entrada, tamanhos[i]!).catch((e: unknown) => { throw e instanceof ErroMidia ? new ErroMidia(`${qual(i)} não abriu. Ele pode estar incompleto, ou em um formato que eu não conheço.`) : e; });
      if (o.video && !await o.video.canDecode()) throw new ErroMidia(`${qual(i)} está em ${nomeDo(o.original.video!)}, e este computador não consegue abrir para juntar.`);
      partes.push(o);
    }
    const um = comoUmSo(partes.map((x) => x.original), c.menor), muda = partes.filter((x) => x.video && (x.original.largura * um.altura !== x.original.altura * um.largura)).length;
    for (let aperto = 1, vez = 1; ; vez++) {
      const plano = planejar(um, c, aperto), v = plano.video === 'copiar' ? null : plano.video, s = plano.som === 'copiar' ? null : plano.som, grande = !c.ateMb && (c.para === 'wav' ? um.dura * 200_000 > 3.5e9 : tamanhos.reduce((a, b) => a + b, 0) > 0.5e9);
      let ate = 0;
      const alvo = (c.ateMb ?? Infinity) <= 400 ? new BufferTarget() : new StreamTarget(new WritableStream({ write: async ({ data, position }) => { await mandar(p, position, data); ate = Math.max(ate, position + data.length); } }), { chunked: true, chunkSize: PEDACO });
      const saida = new Output({ format: formatoDe(c.para, grande), target: alvo }), qualidade = v && new Quality({ bitrate: v.taxa }), somBom = s && (c.para === 'wav' ? null : new Quality({ bitrate: s.taxa }));
      const codec = v && await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: v.largura, height: v.altura, frameRate: v.fps, quality: qualidade! });
      if (v && !codec) throw new ErroMidia('Este computador não consegue montar o vídeo em MP4.');
      const doSom = !s ? null : c.para === 'wav' ? 'pcm-s16' as const : await getFirstEncodableAudioCodec(c.para === 'mp3' ? ['mp3'] : c.para === 'ogg' ? ['opus'] : c.para === 'm4a' ? ['aac'] : ['aac', 'opus'], { numberOfChannels: s.canais, sampleRate: TAXA, quality: somBom! });
      if (s && !doSom) throw new ErroMidia(c.para === 'm4a' ? 'Este computador não consegue fazer M4A. Peça em MP3, que eu faço.' : 'Este computador não consegue montar o som.');
      const filme = v && new VideoSampleSource({ codec: codec!, quality: qualidade! }), fonte = doSom && new AudioSampleSource({ codec: doSom, ...(somBom ? { quality: somBom } : {}) }), trilha = fonte && new Trilha(fonte, s!.canais);
      if (filme) saida.addVideoTrack(filme, { frameRate: v.fps });
      if (fonte) saida.addAudioTrack(fonte);
      await saida.start();
      try {
        let inicio = 0;
        for (const [i, { original: o, video }] of partes.entries()) {
          // Cada um começa em um quadro certo: sem isto, a emenda faria o ritmo tremer.
          const dura = v ? Math.max(1, Math.round(o.dura * v.fps)) / v.fps : o.dura, comeca = inicio, fim = inicio + dura, temSom = o.som !== null && trilha !== null, somAte = temSom ? await (await entradas[i]!.getPrimaryAudioTrack())!.computeDuration() : 0;
          const conversao = await Conversion.init({
            input: entradas[i]!, output: new Output({ format: new MkvOutputFormat(), target: new NullTarget() }), tracks: 'primary', showWarnings: false, trim: { start: 0, end: o.dura },
            // O que sai daqui vai para o arquivo novo, no lugar dele. Este só serve para abrir, pôr no tamanho e acertar o ritmo.
            video: !v || !video ? { discard: true } : { codec: codec!, width: v.largura, height: v.altura, fit: 'contain', frameRate: v.fps, forceTranscode: true, allowTransformationMetadata: false, process: async (q) => {
              if (q.timestamp < dura - 0.5 / v.fps) {
                const novo = q.clone();
                novo.setTimestamp(comeca + Math.max(0, q.timestamp));
                try { await filme!.add(novo); } finally { novo.close(); }
                if (trilha && (!temSom || q.timestamp > somAte + 10)) await trilha.calar(comeca + q.timestamp);
              }
              andou((comeca + q.timestamp) / um.dura);
              return null;
            } },
            audio: !temSom ? { discard: true } : { codec: 'pcm-s16', forceTranscode: true, sampleRate: TAXA, numberOfChannels: s!.canais, sampleFormat: 'f32', process: async (q) => { await trilha.tocar(q, comeca + Math.max(0, q.timestamp), fim); if (!v) andou((comeca + q.timestamp) / um.dura); return null; } },
          });
          if (!conversao.isValid) { console.error('[juntar]', conversao.discardedTracks.find((d) => d.reason !== 'discarded_by_user')?.reason); throw new ErroMidia(NAO_ABRIU); }
          if (temSom && !conversao.utilizedTracks.some((t) => t.isAudioTrack())) notas.push(`${qual(i)} ficou sem som: este computador não consegue abrir o som dele.`);
          await conversao.execute();
          await trilha?.calar(fim);
          inicio = fim;
        }
        filme?.close();
        fonte?.close();
        await saida.finalize();
      } catch (e) { await saida.cancel().catch(() => undefined); throw e; }
      let tamanho = ate;
      if (alvo instanceof BufferTarget) {
        const dados = new Uint8Array(alvo.buffer!);
        if (dados.length > tem && vez < TENTATIVAS) { aperto = apertar(aperto, dados.length, c.ateMb!); continue; }
        if (dados.length > tem) throw new ErroMidia(`Tentei, mas não coube em ${c.ateMb} MB. Me diga um tamanho maior.`);
        tamanho = await mandarTudo(p, dados);
      }
      if (codec && codec !== 'avc') notas.push(`O vídeo saiu em ${nomeDo(codec)}: este computador não faz H.264.`);
      if (c.para === 'mp4' && doSom === 'opus') notas.push('O som saiu em Opus: este computador não faz AAC, e o WhatsApp pode não tocar.');
      if (muda) notas.push(`${muda === 1 ? 'Um deles tem' : `${muda} deles têm`} outro formato de tela e ${muda === 1 ? 'ficou' : 'ficaram'} com faixas pretas.`);
      await fechar(p, tamanho);
      const { video, original } = partes[0]!;
      return { duracao: um.dura, largura: v?.largura ?? 0, altura: v?.altura ?? 0, mini: video ? await miniDe(video, Math.min(1.2, original.dura / 2), original.largura, original.altura) : '', nota: [...new Set(notas)].join(' ') };
    }
  } finally { for (const e of entradas) e.dispose(); }
}
