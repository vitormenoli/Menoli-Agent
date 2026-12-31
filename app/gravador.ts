import { BrowserWindow, desktopCapturer, ipcMain, powerSaveBlocker, screen, session, type Session } from 'electron';
import { createWriteStream, unlink, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { emOrdem, lerQualMonitor, lugarDaTela, qualTela, UM_SO, type QualMonitor } from '../nucleo/monitores';

interface Fontes { raiz: string; origem: string; anotar(linha: string): void; aoServidor(m: unknown): void; aoMudar(): void }
interface Ordem { n: number; caminho: string; monitor: QualMonitor; som: boolean; microfone: boolean; qualMicrofone: string; lado: number; quadros: number; taxa: number }
interface Obra { j: BrowserWindow; o: Ordem; arquivo: WriteStream; bytes: number; abriu: boolean; criou: boolean; monitor: number; monitores: number; lugar: string; motivo: string; fechando: boolean; acordado: number; fim: Promise<void>; avisar(): void }

/** O vídeo que está saindo não pode segurar o aplicativo aberto para sempre. */
const FECHAR = 3_000;

/**
 * Grava a tela em uma janela que nunca aparece, com uma sessão só dela: a permissão de ver a tela e o microfone não vale para nenhuma outra página.
 * O arquivo é escrito aos pedaços, então o que já foi gravado continua lá se algo cair no meio.
 */
export class Gravador {
  private obra: Obra | null = null;

  constructor(private readonly f: Fontes) {
    ipcMain.on('gravador', (e, m: unknown) => { if (this.ehDela(e.sender)) this.daPagina(m); });
  }

  get ligado(): boolean { return this.obra?.abriu === true && !this.obra.fechando; }
  ehDela(c: Electron.WebContents | null): boolean { return c !== null && this.obra !== null && !this.obra.j.isDestroyed() && c === this.obra.j.webContents; }

  receber(m: unknown): void {
    const p = Object(m) as Partial<Ordem> & { fazer?: string };
    if (p.fazer === 'gravar') void this.comecar({ n: Number(p.n), caminho: String(p.caminho), monitor: lerQualMonitor(p.monitor) ?? 0, som: p.som === true, microfone: p.microfone === true, qualMicrofone: String(p.qualMicrofone ?? ''), lado: Number(p.lado) || 0, quadros: Number(p.quadros) || 30, taxa: Number(p.taxa) || 8_000_000 });
    else if (p.fazer === 'parar' && p.n === this.obra?.o.n) this.parar('');
    else if (p.fazer === 'desistir' && p.n === this.obra?.o.n) this.parar('');
  }

  /** Um clique no menu perto do relógio ou na janelinha. Quem decide é o assistente, que também conta o resultado. */
  pedirParaParar(): void { if (this.ligado) this.f.aoServidor({ parar: true }); }

  /** Termina o vídeo antes de o aplicativo fechar. */
  async fechar(): Promise<void> {
    const { obra } = this;
    if (!obra) return;
    this.parar('');
    await Promise.race([obra.fim, new Promise((ok) => setTimeout(ok, FECHAR))]);
    this.largar(obra);
  }

  private async comecar(o: Ordem): Promise<void> {
    if (this.obra) return this.f.aoServidor({ n: o.n, erro: 'Ainda estou salvando o vídeo anterior. Espere um instante.' });
    // A mesma ordem dos prints: da esquerda para a direita.
    const telas = screen.getAllDisplays().sort((a, b) => emOrdem(a.bounds, b.bounds));
    const principal = screen.getPrimaryDisplay().id;
    const medidas = telas.map((t) => ({ x: t.bounds.x, y: t.bounds.y, largura: t.bounds.width, altura: t.bounds.height, principal: t.id === principal }));
    const onde = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
    const indice = qualTela(medidas, o.monitor, telas.findIndex((t) => t.id === onde));
    const alvo = telas[indice];
    if (!alvo) return this.f.aoServidor({ n: o.n, erro: telas.length < 2 ? UM_SO : `Não existe ${typeof o.monitor === 'number' ? `o monitor ${o.monitor}` : 'esse monitor'}. Este PC tem ${telas.length}.` });
    const ses = this.sessao(o, String(alvo.id));
    const j = new BrowserWindow({
      show: false, skipTaskbar: true, title: 'Gravação do Menoli',
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteGravador.cjs'), session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    let avisar!: () => void;
    const fim = new Promise<void>((ok) => { avisar = ok; });
    const obra: Obra = { j, o, arquivo: createWriteStream(o.caminho, { flags: 'wx' }), bytes: 0, abriu: false, criou: false, monitor: indice + 1, monitores: telas.length, lugar: lugarDaTela(medidas, indice), motivo: '', fechando: false, acordado: -1, fim, avisar };
    this.obra = obra;
    obra.arquivo.on('open', () => { obra.criou = true; });
    obra.arquivo.on('error', (e: NodeJS.ErrnoException) => { this.f.anotar(`[gravador] O arquivo falhou: ${e.code ?? 'erro'}.`); this.caiu(obra, e.code === 'ENOSPC' ? 'o disco encheu.' : 'não consegui escrever o vídeo no disco.'); });
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    j.webContents.on('render-process-gone', (_e, d) => { this.f.anotar(`[gravador] A página caiu: ${d.reason}.`); this.caiu(obra, 'a gravação caiu. O que já estava gravado ficou salvo.'); });
    j.on('closed', () => this.caiu(obra, 'a gravação fechou. O que já estava gravado ficou salvo.'));
    try {
      await j.loadURL(`${this.f.origem}/gravador.html`);
      // O "true" vale como o clique que o navegador exige para gravar a tela. O clique da pessoa já aconteceu no cartão.
      await j.webContents.executeJavaScript(`window.gravarATela(${JSON.stringify({ som: o.som, microfone: o.microfone, qualMicrofone: o.qualMicrofone, lado: o.lado, quadros: o.quadros, taxa: o.taxa })})`, true);
    } catch { this.caiu(obra, 'a página da gravação não abriu.'); }
  }

  /** Uma sessão nova a cada vez, que só deixa gravar o monitor pedido e, se for o caso, ouvir. */
  private sessao(o: Ordem, id: string): Session {
    const s = session.fromPartition(`gravador-${o.n}`);
    const daCasa = (url: string): boolean => { try { return new URL(url).origin === this.f.origem; } catch { return false; } };
    const pode = (c: Electron.WebContents | null, permissao: string, tipos: string[]): boolean => this.ehDela(c) && daCasa(c!.getURL()) && (permissao === 'display-capture' || (permissao === 'media' && o.microfone && tipos.length > 0 && tipos.every((t) => t === 'audio')));
    s.setPermissionRequestHandler((c, permissao, responder, d) => responder(pode(c, permissao, (d as { mediaTypes?: string[] }).mediaTypes ?? [])));
    s.setPermissionCheckHandler((c, permissao, _de, d) => pode(c, permissao, d.mediaType ? [d.mediaType] : []));
    let usada = false;
    s.setDisplayMediaRequestHandler((_pedido, responder) => {
      if (usada) return responder({});
      usada = true;
      void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then((fontes) => {
        const f = fontes.find((x) => x.display_id === id) ?? (fontes.length === 1 ? fontes[0] : undefined);
        responder(f ? { video: f, ...(o.som ? { audio: 'loopback' as const } : {}) } : {});
      }, () => responder({}));
    });
    return s;
  }

  private daPagina(m: unknown): void {
    const { obra } = this;
    const p = Object(m) as { fazer?: string; b?: unknown; mini?: unknown; motivo?: unknown; texto?: unknown };
    if (!obra) return;
    if (p.fazer === 'pedaco' && p.b instanceof ArrayBuffer) { obra.bytes += p.b.byteLength; obra.arquivo.write(Buffer.from(p.b)); }
    else if (p.fazer === 'abriu') {
      obra.abriu = true;
      // A tela apagada no meio deixaria o vídeo preto.
      obra.acordado = powerSaveBlocker.start('prevent-display-sleep');
      this.f.aoServidor({ n: obra.o.n, abriu: { monitor: obra.monitor, monitores: obra.monitores, lugar: obra.lugar } });
      this.f.aoMudar();
    } else if (p.fazer === 'fim') obra.arquivo.end(() => this.acabar(obra, { mini: p.mini, motivo: obra.motivo || p.motivo }));
    else if (p.fazer === 'falhou') { this.f.aoServidor({ n: obra.o.n, erro: String(p.texto).slice(0, 300) }); this.largar(obra); }
  }

  private parar(motivo: string): void {
    const { obra } = this;
    if (!obra) return;
    // Antes de começar não há vídeo para terminar.
    if (!obra.abriu) return this.largar(obra);
    if (obra.fechando) return;
    obra.fechando = true;
    obra.motivo = motivo;
    obra.j.webContents.send('gravador-parar');
    this.f.aoMudar();
  }

  private caiu(obra: Obra, motivo: string): void {
    if (this.obra !== obra) return;
    if (!obra.abriu) { this.f.aoServidor({ n: obra.o.n, erro: `Não consegui gravar: ${motivo}` }); return this.largar(obra); }
    // O serviço mexe no arquivo logo depois do aviso: ele só sai com tudo já escrito.
    obra.arquivo.end(() => this.acabar(obra, { motivo }));
  }

  private acabar(obra: Obra, r: { mini?: unknown; motivo?: unknown }): void {
    if (this.obra !== obra) return;
    this.f.aoServidor({ n: obra.o.n, fim: { bytes: obra.bytes, mini: r.mini, motivo: r.motivo } });
    this.largar(obra);
  }

  private largar(obra: Obra): void {
    if (this.obra !== obra) return;
    this.obra = null;
    if (obra.acordado >= 0) powerSaveBlocker.stop(obra.acordado);
    // Se nem começou, sobra um arquivo vazio que ele mesmo acabou de criar. Qualquer coisa já gravada fica.
    if (!obra.arquivo.writableEnded) obra.arquivo.end(() => { if (obra.criou && !obra.abriu && !obra.bytes) unlink(obra.o.caminho, () => undefined); });
    if (!obra.j.isDestroyed()) obra.j.destroy();
    obra.avisar();
    this.f.aoMudar();
  }
}
