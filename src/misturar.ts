import { ADTS, AudioSampleSink, BlobSource, FLAC, Input, MP3, MP4, OGG, QTFF, WAVE } from 'mediabunny';
import { reamostrar } from '../nucleo/filmagem';
import { abrirMistura, MAX_MUSICA_S, misturar, vozParaMistura } from '../nucleo/trilha';
import { ErroMidia } from './imagem';

/** Roda fora da página: abre a música, abaixa ela enquanto alguém fala e devolve o som inteiro, cru. */
export type DaMistura = { pronta: Blob; duracao: number } | { feito: number } | { erro: string };
const responder = (m: DaMistura): void => { (self as unknown as { postMessage(m: DaMistura): void }).postMessage(m); };
const NAO_ABRIU = 'não consegui abrir essa música. Use um MP3 ou WAV.';

/** A música em um canal só. */
async function abrir(arquivo: Uint8Array): Promise<{ taxa: number; pcm: Int16Array }> {
  const entrada = new Input({ source: new BlobSource(new Blob([arquivo as Uint8Array<ArrayBuffer>])), formats: [MP3, WAVE, MP4, QTFF, OGG, FLAC, ADTS] });
  try {
    const faixa = await entrada.getPrimaryAudioTrack();
    if (!faixa || !await faixa.canDecode()) throw new ErroMidia(NAO_ABRIU);
    const partes: Int16Array[] = [];
    let taxa = 0, total = 0;
    for await (const s of new AudioSampleSink(faixa).samples()) {
      taxa ||= s.sampleRate;
      const n = s.numberOfFrames, canais = s.numberOfChannels, soma = new Float32Array(n), um = new Float32Array(n), parte = new Int16Array(n);
      for (let c = 0; c < canais; c++) { s.copyTo(um, { planeIndex: c, format: 'f32-planar' }); for (let i = 0; i < n; i++) soma[i]! += um[i]!; }
      s.close();
      for (let i = 0; i < n; i++) parte[i] = Math.round(Math.max(-1, Math.min(1, soma[i]! / canais)) * 32767);
      partes.push(parte);
      total += n;
      if (total > MAX_MUSICA_S * taxa) break;
    }
    const pcm = new Int16Array(total);
    let onde = 0;
    for (const p of partes) { pcm.set(p, onde); onde += p.length; }
    return { taxa, pcm };
  } finally { entrada.dispose(); }
}

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  // Um arquivo grande leva alguns segundos, e sem notícia o servidor acha que a janela travou.
  const vivo = setInterval(() => responder({ feito: 0.5 }), 5000);
  try {
    const p = abrirMistura(new Uint8Array(await data.arrayBuffer()));
    if (!p) throw new ErroMidia('a música não chegou inteira.');
    const musica = await abrir(p.musica).catch((e: unknown) => { throw e instanceof ErroMidia ? e : new ErroMidia(NAO_ABRIU); });
    responder({ feito: 0.5 });
    const { taxa, voz } = vozParaMistura(p.voz, p.taxa), som = musica.taxa ? misturar(voz, reamostrar(musica.pcm, musica.taxa, taxa), taxa, p.tempos, p.volume) : null;
    if (!som) throw new ErroMidia('essa música é curta demais ou não tem som.');
    responder({ pronta: new Blob([som]), duracao: som.length / taxa });
  } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : 'não consegui juntar a música.' }); } finally { clearInterval(vivo); }
};
