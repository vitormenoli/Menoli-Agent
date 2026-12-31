import { MAX_IMAGEM } from '../nucleo/anexos';

// Nada aqui usa a página, para servir também na oficina, que roda separada.

/** Erro que já vem escrito para a pessoa. */
export class ErroMidia extends Error {}

export const LADO = 1920;

export const paraBase64 = async (b: Blob): Promise<string> => {
  const url = await new Promise<string>((ok, falha) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.onerror = () => falha(l.error); l.readAsDataURL(b); });
  return url.slice(url.indexOf(',') + 1);
};

export const jpeg = (t: OffscreenCanvas, quality: number): Promise<Blob> => t.convertToBlob({ type: 'image/jpeg', quality }).catch(() => { throw new ErroMidia('Não consegui preparar a imagem.'); });

export function tela(largura: number, altura: number): { t: OffscreenCanvas; c: OffscreenCanvasRenderingContext2D } {
  const t = new OffscreenCanvas(Math.max(1, Math.round(largura)), Math.max(1, Math.round(altura)));
  const c = t.getContext('2d')!;
  // Fundo branco: no JPEG, o que era transparente viraria preto.
  c.fillStyle = '#fff';
  c.fillRect(0, 0, t.width, t.height);
  c.imageSmoothingQuality = 'high';
  return { t, c };
}

/** Refaz como JPEG: tira o que vem escondido na foto, como o lugar, e deixa num tamanho que a IA aceita. */
export async function prepararImagem(arquivo: Blob, ladoDaMini = 240): Promise<{ dados: string; mini: string; largura: number; altura: number }> {
  let foto: ImageBitmap;
  try { foto = await createImageBitmap(arquivo); } catch { throw new ErroMidia('Não consegui abrir essa imagem. Tente em PNG ou JPG.'); }
  try {
    const { width: l, height: a } = foto;
    const desenhar = (lado: number) => { const e = Math.min(1, lado / Math.max(l, a)); const { t, c } = tela(l * e, a * e); c.drawImage(foto, 0, 0, t.width, t.height); return t; };
    for (const [lado, q] of [[LADO, 0.88], [LADO, 0.7], [1280, 0.7]] as const) {
      const dados = await paraBase64(await jpeg(desenhar(lado), q));
      if (dados.length <= MAX_IMAGEM) return { dados, mini: `data:image/jpeg;base64,${await paraBase64(await jpeg(desenhar(ladoDaMini), 0.75))}`, largura: l, altura: a };
    }
    throw new ErroMidia('Essa imagem é pesada demais.');
  } finally { foto.close(); }
}
