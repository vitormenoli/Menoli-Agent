import { AnnotationMode, getDocument, PasswordException, PDFWorker } from 'pdfjs-dist';
import { ErroMidia } from './imagem';

/** Um PDF aberto nesta janela, só para olhar. */
export interface PdfAberto {
  total: number;
  /** Uma página desenhada, com o maior lado em `lado` pixels. `giro`: além do que ela já tem. */
  desenhar(pagina: number, lado: number, sinal: AbortSignal, giro?: number): Promise<HTMLCanvasElement>;
  fechar(): void;
}

/** Um mapa ou uma planta traz fotos gigantes dentro: acima disto elas ficam de fora, e a janela não trava. */
const MAIOR_FOTO = 120_000_000;

/** `onde`: o endereço que o servidor deu para este arquivo. Ele vem em pedaços, e só os das páginas vistas. */
export async function abrirPdf(onde: string, bytes: number, sinal: AbortSignal): Promise<PdfAberto> {
  const base = new URL('/pdf/', location.origin).href, oficina = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
  const worker = PDFWorker.create({ port: oficina }), tarefa = getDocument({
    url: onde, worker, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/`,
    useSystemFonts: true, enableXfa: false, disableAutoFetch: true, disableStream: true, disableRange: bytes < 1_000_000, rangeChunkSize: 262_144, maxImageSize: MAIOR_FOTO, useWorkerFetch: true, verbosity: 0,
  });
  const fechar = (): void => { void tarefa.destroy().catch(() => undefined).finally(() => { worker.destroy(); oficina.terminate(); }); };
  sinal.addEventListener('abort', fechar, { once: true });
  try {
    const d = await tarefa.promise;
    return {
      total: d.numPages, fechar,
      async desenhar(pagina, lado, parar, giro = 0) {
        const p = await d.getPage(pagina), inteira = p.getViewport({ scale: 1, rotation: (p.rotate + giro) % 360 }), escala = lado / Math.max(inteira.width, inteira.height);
        const canvas = document.createElement('canvas'), viewport = p.getViewport({ scale: escala, rotation: (p.rotate + giro) % 360 });
        canvas.width = Math.max(1, Math.round(viewport.width)); canvas.height = Math.max(1, Math.round(viewport.height));
        const desenho = p.render({ canvas, viewport, background: '#fff', annotationMode: AnnotationMode.ENABLE }), corta = (): void => desenho.cancel();
        parar.addEventListener('abort', corta, { once: true });
        try { parar.throwIfAborted(); await desenho.promise; } finally { parar.removeEventListener('abort', corta); p.cleanup(); }
        return canvas;
      },
    };
  } catch (e) {
    fechar();
    if (sinal.aborted) throw new DOMException('Cancelado', 'AbortError');
    throw new ErroMidia(e instanceof PasswordException ? 'Esse PDF abre com senha, então eu não consigo ver as páginas.' : 'Esse PDF está quebrado ou não é um PDF de verdade.');
  }
}
