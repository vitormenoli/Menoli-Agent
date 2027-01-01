import { lerAvi } from '../nucleo/avi';
import { emMp4 } from './emMp4';
import { ErroMidia, prepararImagem } from './imagem';

/** Roda fora da página: passar um vídeo para MP4 pararia a tela. `mini`: um quadro do meio, em JPEG. */
export type DoFilme = { pronta: Blob; largura: number; altura: number; duracao: number; mini: string } | { erro: string };

const responder = (m: DoFilme): void => { (self as unknown as { postMessage(m: DoFilme): void }).postMessage(m); };
self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  try {
    const avi = lerAvi(new Uint8Array(await data.arrayBuffer()));
    if (!avi) throw new ErroMidia('O vídeo não chegou inteiro. Tente de novo.');
    const { pronta, meio } = await emMp4(avi), folha = new OffscreenCanvas(avi.largura, avi.altura);
    folha.getContext('2d')!.drawImage(meio, 0, 0);
    meio.close();
    const { mini } = await prepararImagem(await folha.convertToBlob({ type: 'image/jpeg', quality: 0.9 }), 480);
    responder({ pronta, largura: avi.largura, altura: avi.altura, duracao: avi.quadros.length / avi.fps, mini: mini.slice(mini.indexOf(',') + 1) });
  } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : 'Não consegui passar o vídeo para MP4.' }); }
};
