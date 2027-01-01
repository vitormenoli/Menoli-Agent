import { type Input, type InputVideoTrack, Mp3OutputFormat, Mp4OutputFormat, OggOutputFormat, type OutputFormat, Quality, VideoSampleSink, WavOutputFormat } from 'mediabunny';
import { ritmoCerto, type Conversao, type FormatoDeMidia, type Original } from '../nucleo/conversao';
import { ErroMidia, prepararImagem } from './imagem';

/** Roda fora da página: lê o arquivo do disco aos poucos e manda o novo para o servidor do mesmo jeito, para um arquivo de vários GB também caber. */
export interface PedidoDeConverter { onde: string; /** Para onde vai cada pedaço do arquivo novo. */ para: string; token: string; bytes: number; /** O tamanho dos que vêm depois dele, em /1, /2. */ mais?: number[]; conversao: Conversao }
export type DaConversao = { duracao: number; largura: number; altura: number; mini: string; nota: string } | { feito: number } | { erro: string };
/** O arquivo novo já chegou no servidor. */
export type Feito = Exclude<DaConversao, { feito: number } | { erro: string }>;
export const responder = (m: DaConversao): void => { (self as unknown as { postMessage(m: DaConversao): void }).postMessage(m); };


export const NAO_ABRIU = 'Não consegui abrir esse arquivo. Ele pode estar incompleto, ou em um formato que eu não conheço.';
export const PEDACO = 8 * 1024 * 1024, TENTATIVAS = 4;
/** As que o MP3 tem. Fora delas, vai para a mais comum. */
const TAXAS_DO_MP3 = [48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8000];
const NOMES: Readonly<Record<string, string>> = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1', vp8: 'VP8', aac: 'AAC', opus: 'Opus', mp3: 'MP3' };
export const nomeDo = (codec: string): string => NOMES[codec] ?? codec.toUpperCase();


export async function mandar({ para, token }: PedidoDeConverter, onde: number, dados: Uint8Array<ArrayBuffer>): Promise<void> {
  const r = await fetch(para, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream', 'x-onde': String(onde) }, body: dados });
  if (!r.ok) throw new ErroMidia(((await r.json().catch(() => ({}))) as { erro?: string }).erro ?? 'O arquivo novo não chegou inteiro. Tente de novo.');
  // Sem ler a resposta, o navegador segura o pedaço inteiro na memória até o fim: juntando dois vídeos grandes, passava de 3 GB.
  await r.arrayBuffer();
}
export async function mandarTudo(p: PedidoDeConverter, dados: Uint8Array<ArrayBuffer>): Promise<number> {
  for (let i = 0; i < dados.length; i += PEDACO) await mandar(p, i, dados.subarray(i, i + PEDACO));
  return dados.length;
}
export const fechar = async ({ para, token }: PedidoDeConverter, tamanho: number): Promise<void> => {
  const r = await fetch(`${para}/fim`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: String(tamanho) });
  if (!r.ok) throw new ErroMidia('O arquivo novo não chegou inteiro. Tente de novo.');
};

export async function olhar(entrada: Input, bytes: number): Promise<{ original: Original; video: InputVideoTrack | null }> {
  const [video, som] = await Promise.all([entrada.getPrimaryVideoTrack(), entrada.getPrimaryAudioTrack()]).catch(() => { throw new ErroMidia(NAO_ABRIU); });
  if (!video && !som) throw new ErroMidia(NAO_ABRIU);
  const [dura, l, a, ritmo, vc, sc, canais] = await Promise.all([entrada.computeDuration(), video?.getDisplayWidth() ?? 0, video?.getDisplayHeight() ?? 0, video?.computePacketStats(120).then((s) => s.averagePacketRate) ?? 0, video?.getCodec() ?? null, som?.getCodec() ?? null, som?.getNumberOfChannels() ?? 0]);
  return { video, original: { dura, bytes, largura: l, altura: a, fps: ritmoCerto(ritmo), video: video ? vc ?? 'desconhecido' : null, som: som ? sc ?? 'desconhecido' : null, canais } };
}

/** Um quadro do começo, para a conversa. */
export async function miniDe(video: InputVideoTrack, onde: number, largura: number, altura: number): Promise<string> {
  const s = await new VideoSampleSink(video).getSample(onde).catch(() => null);
  if (!s) return '';
  try {
    const escala = Math.min(1, 960 / Math.max(largura, altura)), folha = new OffscreenCanvas(Math.max(2, Math.round(largura * escala)), Math.max(2, Math.round(altura * escala)));
    s.draw(folha.getContext('2d')!, 0, 0, folha.width, folha.height);
    const { mini } = await prepararImagem(await folha.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), 480);
    return mini.slice(mini.indexOf(',') + 1);
  } catch { return ''; } finally { s.close(); }
}

export const formatoDe = (f: FormatoDeMidia, grande: boolean): OutputFormat => (f === 'mp3' ? new Mp3OutputFormat() : f === 'wav' ? new WavOutputFormat({ large: grande }) : f === 'ogg' ? new OggOutputFormat() : new Mp4OutputFormat({ fastStart: grande ? false : 'in-memory' }));

export async function emSom(taxa: Promise<number> | number, { taxa: bits, canais }: { taxa: number; canais: number }, codec: 'mp3' | 'aac' | 'opus' | 'pcm-s16', para: FormatoDeMidia): Promise<object> {
  const t = await taxa;
  return { codec, forceTranscode: true, numberOfChannels: canais, ...(codec === 'pcm-s16' ? {} : { quality: new Quality({ bitrate: bits }) }), ...(codec === 'opus' || (codec === 'aac' && t !== 44_100 && t !== 48_000) || (para === 'mp3' && !TAXAS_DO_MP3.includes(t)) ? { sampleRate: 48_000 } : {}) };
}

