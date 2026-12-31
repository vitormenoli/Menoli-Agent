import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Responder = (r: object) => void;
/** O mínimo do Electron: nenhuma janela abre e nenhuma tela é gravada. */
const falso = vi.hoisted(() => {
  const telas = [{ id: 7, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } }, { id: 5, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
  const sessoes: Array<Record<string, unknown>> = [];
  return { telas, janelas: [] as unknown[], sessoes, abre: true, ouvinte: null as ((e: object, m: unknown) => void) | null, acordado: 0 };
});
class Janela extends EventEmitter {
  morta = false; ordens: string[] = []; mandados: string[] = [];
  webContents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: () => undefined, getURL: () => 'http://127.0.0.1:1/gravador.html', send: (m: string) => { this.mandados.push(m); },
    executeJavaScript: async (c: string) => { this.ordens.push(c); },
  });
  constructor(readonly o: Record<string, unknown>) { super(); falso.janelas.push(this); }
  async loadURL() { if (!falso.abre) throw new Error('não abriu'); }
  isDestroyed() { return this.morta; }
  destroy() { this.morta = true; this.emit('closed'); }
}
vi.mock('electron', () => ({
  BrowserWindow: Janela,
  ipcMain: { on: (_c: string, f: (e: object, m: unknown) => void) => { falso.ouvinte = f; } },
  desktopCapturer: { getSources: async () => falso.telas.map((t) => ({ id: `screen:${t.id}`, display_id: String(t.id) })) },
  powerSaveBlocker: { start: () => ++falso.acordado, stop: () => { falso.acordado--; } },
  screen: { getAllDisplays: () => [...falso.telas], getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => falso.telas[0], getPrimaryDisplay: () => falso.telas[1] },
  session: { fromPartition: () => { const s: Record<string, unknown> = {}; for (const f of ['setPermissionRequestHandler', 'setPermissionCheckHandler', 'setDisplayMediaRequestHandler']) s[f] = (h: unknown) => { s[f.slice(3)] = h; }; falso.sessoes.push(s); return s; } },
}));
const { Gravador } = await import('../app/gravador');

let pasta: string; let caminho: string; let g: InstanceType<typeof Gravador>; let servidor: Array<Record<string, unknown>>;
const j = () => falso.janelas.at(-1) as Janela;
const pagina = (m: object) => falso.ouvinte!({ sender: j().webContents }, m);
const gravar = async (o: object = {}) => { g.receber({ fazer: 'gravar', n: 1, caminho, monitor: 0, som: false, microfone: false, lado: 1080, quadros: 30, taxa: 8e6, ...o }); await vi.waitFor(() => expect(falso.abre ? j().ordens : servidor).toHaveLength(1)); };
const bytes = (t: string) => new Uint8Array(Buffer.from(t)).buffer;

beforeEach(() => {
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'gravador-'))); caminho = join(pasta, 'Gravação.mp4');
  Object.assign(falso, { abre: true, acordado: 0 }); falso.janelas.length = 0; falso.sessoes.length = 0; servidor = [];
  g = new Gravador({ raiz: '/app', origem: 'http://127.0.0.1:1', anotar: () => undefined, aoServidor: (m) => { servidor.push(m as never); }, aoMudar: () => undefined });
});
afterEach(async () => { await g.fechar(); rmSync(pasta, { recursive: true, force: true }); });

it('grava em uma janela escondida, escreve os pedaços em ordem e solta tudo no fim', async () => {
  await gravar();
  expect(j().o).toMatchObject({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  expect(j().ordens[0]).not.toContain(pasta);
  pagina({ fazer: 'abriu' });
  // O monitor do mouse, contando da esquerda para a direita.
  expect([servidor.at(-1), g.ligado, falso.acordado]).toEqual([{ n: 1, abriu: { monitor: 2, monitores: 2, lugar: 'da direita' } }, true, 1]);
  falso.ouvinte!({ sender: {} }, { fazer: 'pedaco', b: bytes('de outra página') });
  pagina({ fazer: 'pedaco', b: bytes('um ') }); pagina({ fazer: 'pedaco', b: bytes('dois') });
  g.pedirParaParar(); expect(servidor.at(-1)).toEqual({ parar: true });
  g.receber({ fazer: 'parar', n: 9 }); expect(j().mandados).toEqual([]);
  g.receber({ fazer: 'parar', n: 1 }); expect(j().mandados).toEqual(['gravador-parar']);
  pagina({ fazer: 'fim', mini: 'x', motivo: '' });
  await vi.waitFor(() => expect(servidor.at(-1)).toEqual({ n: 1, fim: { bytes: 7, mini: 'x', motivo: '' } }));
  expect([readFileSync(caminho, 'utf8'), j().morta, g.ligado, falso.acordado]).toEqual(['um dois', true, false, 0]);
});

it('se não chega a gravar, não deixa um vídeo vazio na pasta', async () => {
  await gravar(); pagina({ fazer: 'falhou', texto: 'O Windows não deixou.' });
  expect(servidor.at(-1)).toEqual({ n: 1, erro: 'O Windows não deixou.' });
  await vi.waitFor(() => expect(existsSync(caminho)).toBe(false));
  await gravar({ n: 2 }).catch(() => undefined); g.receber({ fazer: 'desistir', n: 2 });
  await vi.waitFor(() => expect([existsSync(caminho), j().morta]).toEqual([false, true]));
  falso.abre = false; servidor = []; await gravar({ n: 3 });
  expect(servidor[0]).toMatchObject({ n: 3, erro: expect.stringContaining('não abriu') });
  await vi.waitFor(() => expect(existsSync(caminho)).toBe(false));
});

it('nunca toca em um arquivo que já existe, nem apaga o que já gravou quando cai', async () => {
  writeFileSync(caminho, 'meu vídeo');
  g.receber({ fazer: 'gravar', n: 1, caminho });
  await vi.waitFor(() => expect(servidor.at(-1)).toMatchObject({ n: 1, erro: expect.any(String) }));
  await new Promise((ok) => setTimeout(ok, 30));
  expect(readFileSync(caminho, 'utf8')).toBe('meu vídeo');
  caminho = join(pasta, 'outro.mp4');
  await gravar({ n: 2 }); pagina({ fazer: 'abriu' }); pagina({ fazer: 'pedaco', b: bytes('metade') });
  j().webContents.emit('render-process-gone', {}, { reason: 'crashed' });
  await vi.waitFor(() => expect(servidor.at(-1)).toMatchObject({ n: 2, fim: { bytes: 6 } }));
  await vi.waitFor(() => expect(readFileSync(caminho, 'utf8')).toBe('metade'));
});

it('a sessão só libera a tela pedida, uma vez, e o microfone só quando a pessoa quis', async () => {
  await gravar({ monitor: 1 });
  const pode = (s: Record<string, unknown>, c: unknown, permissao: string, tipos: string[] = []) => { let r = false; (s.PermissionRequestHandler as (c: unknown, p: string, f: (x: boolean) => void, d: object) => void)(c, permissao, (x) => { r = x; }, { mediaTypes: tipos }); return r; };
  const s = falso.sessoes[0]!;
  expect([pode(s, j().webContents, 'display-capture'), pode(s, {}, 'display-capture'), pode(s, j().webContents, 'media', ['audio']), pode(s, j().webContents, 'media', ['video']), pode(s, j().webContents, 'clipboard-read')]).toEqual([true, false, false, false, false]);
  const pedir = () => new Promise<object>((ok) => (s.DisplayMediaRequestHandler as (p: object, f: Responder) => void)({}, ok));
  expect(await pedir()).toEqual({ video: { id: 'screen:5', display_id: '5' } });
  expect(await pedir()).toEqual({});
  g.receber({ fazer: 'desistir', n: 1 });
  caminho = join(pasta, 'outra.mp4');
  await gravar({ n: 2, microfone: true, som: true });
  expect([pode(falso.sessoes[1]!, j().webContents, 'media', ['audio']), pode(falso.sessoes[1]!, j().webContents, 'media', ['audio', 'video'])]).toEqual([true, false]);
});

it.each([['outro', 1, 'da esquerda'], ['principal', 1, 'da esquerda'], ['direita', 2, 'da direita'], [1, 1, 'da esquerda']])('monitor "%s"', async (monitor, numero, lugar) => {
  await gravar({ monitor });
  pagina({ fazer: 'abriu' });
  expect(servidor.at(-1)).toEqual({ n: 1, abriu: { monitor: numero, monitores: 2, lugar } });
});
it('um monitor que não existe não abre janela nenhuma', () => {
  g.receber({ fazer: 'gravar', n: 1, caminho, monitor: 3 });
  g.receber({ fazer: 'gravar', n: 2, caminho, monitor: 'meio' });
  expect(servidor).toEqual([{ n: 1, erro: 'Não existe o monitor 3. Este PC tem 2.' }, { n: 2, erro: 'Não existe esse monitor. Este PC tem 2.' }]);
  expect(falso.janelas).toHaveLength(0);
});
