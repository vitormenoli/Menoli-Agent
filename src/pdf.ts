import { AnnotationMode, getDocument, OPS, PasswordException, PDFWorker, Util } from 'pdfjs-dist';
import { endireitar, vazioNoMeio, type LetrasDoPdf, type PaginaDeTexto } from '../nucleo/textoDoPdf';
import { ErroMidia } from './imagem';

/** Um PDF aberto nesta janela, só para olhar. */
export interface PdfAberto {
  total: number;
  /** Uma página desenhada, com o maior lado em `lado` pixels. `giro`: além do que ela já tem. */
  desenhar(pagina: number, lado: number, sinal: AbortSignal, giro?: number): Promise<HTMLCanvasElement>;
  /** O que está escrito em uma página, com o lugar de cada pedaço. Só em um PDF aberto com `comLetras`. */
  texto(pagina: number, sinal: AbortSignal): Promise<PaginaDeTexto>;
  fechar(): void;
}

/** Um mapa ou uma planta traz fotos gigantes dentro: acima disto elas ficam de fora, e a janela não trava. */
const MAIOR_FOTO = 120_000_000;

/** `onde`: o endereço que o servidor deu para este arquivo. Ele vem em pedaços, e só os das páginas vistas. */
export async function abrirPdf(onde: string, bytes: number, sinal: AbortSignal, comLetras = false): Promise<PdfAberto> {
  const base = new URL('/pdf/', location.origin).href, oficina = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
  const worker = PDFWorker.create({ port: oficina }), tarefa = getDocument({
    url: onde, worker, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/`,
    useSystemFonts: true, enableXfa: false, disableAutoFetch: true, disableStream: true, disableRange: bytes < 1_000_000, rangeChunkSize: 262_144, maxImageSize: MAIOR_FOTO, useWorkerFetch: true, fontExtraProperties: comLetras, verbosity: 0,
  });
  const fechar = (): void => { void tarefa.destroy().catch(() => undefined).finally(() => { worker.destroy(); oficina.terminate(); }); };
  sinal.addEventListener('abort', fechar, { once: true });
  try {
    const d = await tarefa.promise, fontes = new Map<string, { n: boolean; i: boolean }>();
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
      async texto(pagina, parar) {
        const p = await d.getPage(pagina);
        try {
          const v = p.getViewport({ scale: 1 }), cru = (await p.getTextContent()).items.flatMap((x) => ('str' in x && x.str.trim() ? [x] : []));
          parar.throwIfAborted();
          // O nome de uma letra, que diz se ela é negrito, só chega com o desenho da página. Ele demora, então só quando aparece uma letra nova.
          if (cru.some((x) => !fontes.has(x.fontName))) {
            await p.getOperatorList();
            for (const { fontName: f } of cru) if (!fontes.has(f)) { const o = (p.commonObjs.has(f) ? p.commonObjs.get(f) : null) as { name?: string; bold?: boolean; black?: boolean; italic?: boolean } | null, nome = o?.name ?? ''; fontes.set(f, { n: o?.bold === true || o?.black === true || /bold|black|heavy|negrito/i.test(nome), i: o?.italic === true || /italic|oblique/i.test(nome) }); }
          }
          const letras: LetrasDoPdf[] = cru.map((x) => ({ t: x.str, m: Util.transform(v.transform, x.transform) as number[], l: x.width, ...fontes.get(x.fontName)! }));
          const escrito = (await p.getAnnotations()).flatMap((a) => preenchido(a as Campo, (x, y) => v.convertToViewportPoint(x, y) as number[])), folha = endireitar([...letras, ...escrito], v.width, v.height);
          // O que foi preenchido por cima de uma foto não conta: sem os nomes dos campos, a folha ainda precisa ser olhada.
          if (!vazioNoMeio(escrito.length ? endireitar(letras, v.width, v.height) : folha)) return folha;
          const { fotos, riscos } = desenhado(await p.getOperatorList()), [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = p.view;
          parar.throwIfAborted();
          return fotos > Math.abs((x2 - x1) * (y2 - y1)) * 0.12 || riscos > 60 ? { ...folha, foto: true } : folha;
        } finally { p.cleanup(); }
      },
    };
  } catch (e) {
    fechar();
    if (sinal.aborted) throw new DOMException('Cancelado', 'AbortError');
    throw new ErroMidia(e instanceof PasswordException ? 'Esse PDF abre com senha, então eu não consigo ver as páginas.' : 'Esse PDF está quebrado ou não é um PDF de verdade.');
  }
}

const IMAGENS = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup]);
/** Quanto da folha é imagem, em pontos ao quadrado, e quantos desenhos ela tem: há quem salve cada letra como um desenho. */
function desenhado({ fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] }): { fotos: number; riscos: number } {
  const antes: number[] = [];
  let escala = 1, fotos = 0, riscos = 0;
  const vezes = (m: unknown): void => { const [a = 1, b = 0, c = 0, d = 1] = Array.from((m ?? []) as ArrayLike<number>); escala *= Math.abs(a * d - b * c); };
  for (const [i, f] of fnArray.entries()) {
    if (f === OPS.save) antes.push(escala);
    else if (f === OPS.restore || f === OPS.paintFormXObjectEnd) escala = antes.pop() ?? escala;
    else if (f === OPS.transform) vezes(argsArray[i]);
    else if (f === OPS.paintFormXObjectBegin) { antes.push(escala); vezes((argsArray[i] as unknown[] | null)?.[0]); }
    else if (f === OPS.constructPath) riscos++;
    else if (IMAGENS.has(f)) fotos += escala;
  }
  return { fotos, riscos };
}

interface Campo { subtype?: string; hidden?: boolean; password?: boolean; fieldType?: string; fieldValue?: unknown; checkBox?: boolean; exportValue?: unknown; radioButton?: boolean; buttonValue?: unknown; rect?: number[]; contentsObj?: { str?: string } }
/** O que a pessoa digitou em um formulário ou escreveu por cima da página não faz parte do texto dela. */
function preenchido(a: Campo, naFolha: (x: number, y: number) => number[]): LetrasDoPdf[] {
  if (a.hidden || a.password || !a.rect) return [];
  const v = a.fieldValue, dito = a.subtype === 'FreeText' ? a.contentsObj?.str : a.fieldType === 'Tx' || a.fieldType === 'Ch' ? (Array.isArray(v) ? v.join(', ') : v) : a.checkBox || a.radioButton ? (v !== undefined && v !== null && v !== 'Off' && v === (a.radioButton ? a.buttonValue : a.exportValue) ? '☑' : '☐') : '';
  if (typeof dito !== 'string' || !dito.trim()) return [];
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = [...naFolha(a.rect[0]!, a.rect[1]!), ...naFolha(a.rect[2]!, a.rect[3]!)], x = Math.min(x1, x2), cima = Math.min(y1, y2), altura = Math.abs(y2 - y1), linhas = dito.split(/\r\n?|\n/), a1 = Math.max(4, Math.min(11, (altura / linhas.length) * 0.7));
  return linhas.map((t, k) => ({ t, m: [a1, 0, 0, -a1, x + 2, cima + (altura / linhas.length) * (k + 0.5) + a1 * 0.35], l: Math.min(Math.abs(x2 - x1), t.length * a1 * 0.5) }));
}
