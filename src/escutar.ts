import { AudioSampleSink } from 'mediabunny';
import { MAX_VIDEO_S } from '../nucleo/cortes';
import { reamostrar } from '../nucleo/filmagem';
import { abrirVideo, NAO_ABRIU } from './abrirVideo';
import { ErroMidia } from './imagem';

/** Roda fora da página: lê o som de um vídeo aos poucos, direto do disco, e manda para a escuta do PC. Um vídeo de horas nunca fica inteiro na memória. */
export interface PedidoDeEscuta { onde: string; som: string; token: string; inicio: number; fim: number; soMedir: boolean }
export type DaEscuta = { duracao: number; largura: number; altura: number; semSom: string } | { feito: number } | { erro: string };
const responder = (m: DaEscuta): void => { (self as unknown as { postMessage(m: DaEscuta): void }).postMessage(m); };

const TAXA = 16_000, PEDACO_S = 20;

/**
 * Passa para 16 kHz sem juntar tudo. Cada leva é um número inteiro de segundos da origem, então a conta fecha em qualquer taxa,
 * e leva um segundo a mais de cada lado para o filtro não ver uma emenda.
 */
class Afinador {
  private cru: Int16Array = new Int16Array(0);
  private antes = 0;
  constructor(private readonly taxa: number) {}
  /** O que já dá para ouvir. No fim, sai o que sobrou. */
  por(parte: Int16Array, fim: boolean): Int16Array<ArrayBuffer> | null {
    const tudo = new Int16Array(this.cru.length + parte.length);
    tudo.set(this.cru);
    tudo.set(parte, this.cru.length);
    this.cru = tudo;
    const novo = tudo.length - this.antes, segundos = fim ? novo / this.taxa : Math.floor(novo / this.taxa) - 1;
    if (!fim && segundos < PEDACO_S) return null;
    const usa = fim ? novo : segundos * this.taxa, sai = reamostrar(tudo.subarray(0, this.antes + usa + (fim ? 0 : this.taxa)), this.taxa, TAXA);
    const de = (this.antes / this.taxa) * TAXA, r = sai.slice(de, fim ? undefined : de + segundos * TAXA);
    this.cru = tudo.slice(this.antes + usa - (fim ? 0 : this.taxa));
    this.antes = fim ? 0 : this.taxa;
    return r;
  }
}

async function escutar(p: PedidoDeEscuta): Promise<void> {
  const entrada = abrirVideo(p.onde);
  try {
    const video = await entrada.getPrimaryVideoTrack().catch(() => { throw new ErroMidia(NAO_ABRIU); }), faixa = await entrada.getPrimaryAudioTrack();
    const duracao = await entrada.getDurationFromMetadata() ?? await entrada.computeDuration(), medidas = { duracao, largura: video ? await video.getDisplayWidth() : 0, altura: video ? await video.getDisplayHeight() : 0 };
    if (video && !await video.canDecode()) throw new ErroMidia('A imagem desse vídeo está em um formato que eu não abro. Converta para MP4 e tente de novo.');
    if (!faixa) return responder({ ...medidas, semSom: 'Ele não tem som.' });
    if (!await faixa.canDecode()) { if (p.soMedir) return responder({ ...medidas, semSom: 'O som está em um formato que eu não abro.' }); throw new ErroMidia('O som dele está em um formato que eu não abro. Converta para MP4, ou para MP3 se for só som, e tente de novo.'); }
    if (p.soMedir) return responder({ ...medidas, semSom: '' });
    const fim = Math.min(duracao, p.fim || Infinity), total = Math.max(0.1, fim - p.inicio);
    if (total > MAX_VIDEO_S) throw new ErroMidia(`Ele passa de ${MAX_VIDEO_S / 3600} horas. Me diga um trecho, como "de 1:03:20 a 1:04:10", ou divida ele antes.`);
    let afinador: Afinador | undefined, taxa = 0, escrito = 0, indo: Promise<void> = Promise.resolve();
    const mandar = async (som: Int16Array<ArrayBuffer>, acabou: boolean, ate: number): Promise<void> => {
      // Um pedaço na escuta e outro sendo lido: nunca mais do que isso na memória.
      await indo;
      indo = (async () => {
        const r = await fetch(`${p.som}${acabou ? '/fim' : ''}`, { method: 'POST', body: som, headers: { authorization: `Bearer ${p.token}` } });
        if (!r.ok) throw new ErroMidia((await r.json().catch(() => ({})) as { erro?: string }).erro ?? 'A escuta falhou. Tente de novo.');
        // Sem ler a resposta, o pedaço enviado ficaria na memória até o fim.
        await r.arrayBuffer();
        responder({ feito: Math.min(1, ate / total) });
      })();
      indo.catch(() => undefined);
    };
    for await (const s of new AudioSampleSink(faixa).samples(p.inicio, fim)) {
      taxa ||= s.sampleRate;
      afinador ??= new Afinador(taxa);
      const n = s.numberOfFrames, canais = s.numberOfChannels, soma = new Float32Array(n), um = new Float32Array(n);
      for (let c = 0; c < canais; c++) { s.copyTo(um, { planeIndex: c, format: 'f32-planar' }); for (let i = 0; i < n; i++) soma[i]! += um[i]!; }
      const onde = Math.round((s.timestamp - p.inicio) * taxa), pula = Math.max(0, escrito - onde), falta = Math.max(0, onde - escrito);
      s.close();
      if (pula >= n) continue;
      // Um buraco no som é silêncio: sem ele, tudo o que vem depois ficaria adiantado.
      const parte = new Int16Array(falta + n - pula);
      for (let i = pula; i < n; i++) parte[falta + i - pula] = Math.round(Math.max(-1, Math.min(1, soma[i]! / canais)) * 32767);
      escrito += parte.length;
      const pronto = afinador.por(parte, false);
      if (pronto) await mandar(pronto, false, escrito / taxa);
    }
    const resto = afinador?.por(new Int16Array(0), true);
    await mandar(resto?.length ? resto : new Int16Array(TAXA / 10), true, total);
    await indo;
    responder({ ...medidas, semSom: '' });
  } finally { entrada.dispose(); }
}

self.onmessage = async ({ data }: MessageEvent<PedidoDeEscuta>) => {
  try { await escutar(data); } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : NAO_ABRIU }); }
};
