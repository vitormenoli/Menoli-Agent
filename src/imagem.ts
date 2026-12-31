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

/** Linhas numeradas de 100 em 100, nas mesmas posições que a IA usa para editar. */
function riscarRegua({ t, c }: ReturnType<typeof tela>): void {
  const letra = Math.max(11, Math.round(t.width / 85));
  c.font = `700 ${letra}px sans-serif`;
  c.textBaseline = 'top';
  c.lineWidth = Math.max(1, Math.round(Math.max(t.width, t.height) / 1200));
  const numero = (n: number, x: number, y: number) => {
    c.fillStyle = '#ffffffd9';
    c.fillRect(x, y, c.measureText(String(n)).width + 4, letra + 3);
    c.fillStyle = '#d00050';
    c.fillText(String(n), x + 2, y + 2);
  };
  c.strokeStyle = '#ff005a80';
  c.beginPath();
  for (let n = 100; n < 1000; n += 100) {
    const [x, y] = [(t.width * n) / 1000, (t.height * n) / 1000];
    c.moveTo(x, 0); c.lineTo(x, t.height);
    c.moveTo(0, y); c.lineTo(t.width, y);
  }
  c.stroke();
  for (let n = 100; n < 1000; n += 100) { numero(n, (t.width * n) / 1000 + 1, 0); numero(n, 0, (t.height * n) / 1000 + 1); }
}

/** Refaz como JPEG: tira o que vem escondido na foto, como o lugar, e deixa num tamanho que a IA aceita. */
export async function prepararImagem(arquivo: Blob, ladoDaMini = 240, regua = false): Promise<{ dados: string; mini: string; largura: number; altura: number }> {
  let foto: ImageBitmap;
  try { foto = await createImageBitmap(arquivo); } catch { throw new ErroMidia('Não consegui abrir essa imagem. Tente em PNG ou JPG.'); }
  try {
    const { width: l, height: a } = foto;
    const desenhar = (lado: number, comRegua = false) => { const e = Math.min(1, lado / Math.max(l, a)); const p = tela(l * e, a * e); p.c.drawImage(foto, 0, 0, p.t.width, p.t.height); if (comRegua) riscarRegua(p); return p.t; };
    for (const [lado, q] of [[LADO, 0.88], [LADO, 0.7], [1280, 0.7]] as const) {
      const dados = await paraBase64(await jpeg(desenhar(lado, regua), q));
      if (dados.length <= MAX_IMAGEM) return { dados, mini: `data:image/jpeg;base64,${await paraBase64(await jpeg(desenhar(ladoDaMini), 0.75))}`, largura: l, altura: a };
    }
    throw new ErroMidia('Essa imagem é pesada demais.');
  } finally { foto.close(); }
}
