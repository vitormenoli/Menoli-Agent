import { BrowserWindow, session } from 'electron';

const PRAZO = 30_000;
const CM = 1 / 2.54;
const paginas = new Map<string, string>();
let vez = 0;

/** Uma sessão só para isto, sem disco e sem rede: a página que vira PDF não busca nada, nem o que alguém tenha escrito nela. */
function sessao(): Electron.Session {
  const s = session.fromPartition('impressora');
  if (!s.protocol.isProtocolHandled('documento')) {
    s.protocol.handle('documento', (p) => {
      const html = paginas.get(new URL(p.url).hostname);
      return html === undefined ? new Response(null, { status: 404 }) : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    });
    s.webRequest.onBeforeRequest((d, ok) => ok({ cancel: !d.url.startsWith('documento://') }));
    s.setPermissionRequestHandler((_c, _p, ok) => ok(false));
  }
  return s;
}

/** Monta o PDF em uma janela que nunca aparece, com o código da página desligado. Nulo quando não deu. */
export async function imprimir(html: string): Promise<Uint8Array | null> {
  const nome = `p${++vez}`;
  paginas.set(nome, html);
  const j = new BrowserWindow({ show: false, width: 800, height: 1100, webPreferences: { session: sessao(), javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webgl: false, images: false, backgroundThrottling: false } });
  j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  let prazo: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      j.loadURL(`documento://${nome}/`).then(() => j.webContents.printToPDF({
        pageSize: 'A4', printBackground: true, margins: { top: 2 * CM, bottom: 2 * CM, left: 2 * CM, right: 2 * CM },
        displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;padding:0 2cm;font:8pt sans-serif;color:#6b7280;text-align:right"><span class="pageNumber"></span></div>',
        generateTaggedPDF: true, generateDocumentOutline: true,
      })).then((b) => new Uint8Array(b)),
      new Promise<null>((ok) => { prazo = setTimeout(() => ok(null), PRAZO); }),
    ]);
  } catch { return null; } finally {
    clearTimeout(prazo);
    paginas.delete(nome);
    j.destroy();
  }
}
