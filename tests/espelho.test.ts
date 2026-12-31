import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const falso = vi.hoisted(() => {
  class Eventos {
    ouvintes = new Map<string, Array<(...a: unknown[]) => void>>();
    on(n: string, f: (...a: unknown[]) => void) { this.ouvintes.set(n, [...(this.ouvintes.get(n) ?? []), f]); return this; }
    once(n: string, f: (...a: unknown[]) => void) { return this.on(n, f); }
    soltar(n: string, ...a: unknown[]) { (this.ouvintes.get(n) ?? []).forEach((f) => f(...a)); }
  }
  class Conteudo extends Eventos { mandados: Array<Record<string, unknown>> = []; send(_c: string, m: Record<string, unknown>) { this.mandados.push(m); } setWindowOpenHandler() { /* recusa */ } }
  const janelas: Janela[] = [];
  class Janela extends Eventos {
    webContents = new Conteudo(); visivel = false; protegida = false; morta = false; url = ''; b = { x: 0, y: 0, width: 0, height: 0 };
    constructor(readonly o: Record<string, unknown>) { super(); janelas.push(this); }
    isDestroyed() { return this.morta; } destroy() { this.morta = true; this.visivel = false; this.soltar('closed'); } hide() { this.visivel = false; } isVisible() { return this.visivel; }
    showInactive() { this.visivel = true; } setAlwaysOnTop() { /* por cima */ } setContentProtection(s: boolean) { this.protegida = s; }
    setBounds(b: { x: number; y: number; width: number; height: number }) { this.b = { ...b }; } getBounds() { return { ...this.b }; }
    async loadURL(u: string) { this.url = u; }
  }
  const tela = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const mouse = { x: 0, y: 0 };
  return { Janela, janelas, mouse, screen: { on: () => undefined, getPrimaryDisplay: () => tela, getAllDisplays: () => [tela], getDisplayMatching: () => tela, getCursorScreenPoint: () => ({ ...mouse }) } };
});
vi.mock('electron', () => ({ BrowserWindow: falso.Janela, screen: falso.screen }));
const { FotoDaWebcam } = await import('../app/webcam');

let pasta: string; let w: InstanceType<typeof FotoDaWebcam>; let servidor: Array<Record<string, unknown>>;
const nova = () => new FotoDaWebcam({ raiz: '/app', arquivo: join(pasta, 'camera.json'), origem: 'http://127.0.0.1:1', anotar: () => undefined, aoServidor: (m) => { servidor.push(m as never); }, aoMudar: () => undefined });
const j = () => falso.janelas.at(-1)!;
const pagina = (m: object) => w.daPagina(j().webContents as never, m);
const ligar = (naTela = true, proporcao = 16 / 9) => { w.receber({ fazer: 'ligar', camera: 0, naTela }); pagina({ fazer: 'pronta' }); pagina({ fazer: 'abriu', proporcao }); };

beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'espelho-')); falso.janelas.length = 0; servidor = []; w = nova(); });
afterEach(() => { w.fechar(); rmSync(pasta, { recursive: true, force: true }); });

describe('a imagem da câmera no canto da tela', () => {
  it('só aparece depois que a câmera abre, embaixo à esquerda, no formato dela e sem tirar o foco', () => {
    w.receber({ fazer: 'ligar', camera: 1, naTela: true }); pagina({ fazer: 'pronta' });
    expect(j().visivel).toBe(false);
    expect(j().webContents.mandados).toEqual([{ tipo: 'mostrar', naTela: true }, { tipo: 'ligar', camera: 1 }]);
    pagina({ fazer: 'abriu', proporcao: 4 / 3 });
    expect([j().visivel, j().b, w.ligada]).toEqual([true, { x: 16, y: 1040 - 192 - 16, width: 256, height: 192 }, true]);
    expect(j().o).toMatchObject({ focusable: false, skipTaskbar: true, alwaysOnTop: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    expect(servidor).toEqual([{ sempre: 'abriu' }]);
  });
  it('formato estranho vira 16 por 9', () => { ligar(true, Number.NaN); expect(j().b.height).toBe(144); w.fechar(); ligar(true, 99); expect(j().b.height).toBe(144); });
  it('escondida, a câmera continua ligada; os botões falam com o servidor', () => {
    ligar(false);
    expect([j().visivel, w.ligada]).toEqual([false, true]);
    w.receber({ fazer: 'mostrar', naTela: true }); expect(j().visivel).toBe(true);
    pagina({ fazer: 'esconder' }); expect(servidor.at(-1)).toEqual({ sempre: 'escondeu' });
    w.receber({ fazer: 'mostrar', naTela: false }); expect([j().visivel, w.ligada, j().morta]).toEqual([false, true, false]);
    pagina({ fazer: 'desligar' }); expect([servidor.at(-1), w.ligada, j().morta]).toEqual([{ sempre: 'desligou' }, false, true]);
  });
  it('sai da frente no jogo e enquanto a mãozinha trabalha, e volta', () => {
    ligar();
    w.liberarATela('jogo', true); w.liberarATela('mao', true); expect(j().visivel).toBe(false);
    w.liberarATela('mao', false); expect(j().visivel).toBe(false);
    w.liberarATela('jogo', false); expect([j().visivel, w.ligada]).toEqual([true, true]);
    w.receber({ fazer: 'desligar' }); w.liberarATela('jogo', true); ligar(); expect(j().visivel).toBe(false);
  });
  it('fica fora da foto da tela que o Menoli tira, também se abrir no meio dela', () => {
    ligar(); w.esconderDaFoto(true); expect(j().protegida).toBe(true);
    w.receber({ fazer: 'desligar' }); ligar(); expect(j().protegida).toBe(true);
    w.esconderDaFoto(false); expect(j().protegida).toBe(false);
  });
  it('a pessoa arrasta para outro canto, e ela volta para lá', () => {
    ligar();
    falso.mouse.x = 100; falso.mouse.y = 900; pagina({ fazer: 'arrastar', fase: 'comeca' });
    falso.mouse.x = 1700; falso.mouse.y = 60; pagina({ fazer: 'arrastar', fase: 'move' }); pagina({ fazer: 'arrastar', fase: 'fim' });
    const lugar = { ...j().b };
    expect(lugar.x).toBeGreaterThan(1500); expect(lugar.y).toBeLessThan(60);
    expect(JSON.parse(readFileSync(join(pasta, 'camera.json'), 'utf8'))).toMatchObject({ direita: true, baixo: false });
    w.fechar(); w = nova(); ligar(); expect(j().b).toEqual(lugar);
  });
  it('a foto sai da câmera ligada, com a imagem na tela ou não', () => {
    ligar(); w.receber({ fazer: 'foto', n: 7, camera: 0 });
    expect(j().webContents.mandados.at(-1)).toEqual({ tipo: 'foto', camera: 0 });
    pagina({ fazer: 'foto', foto: 'X' }); expect(servidor.at(-1)).toEqual({ n: 7, foto: 'X' });
    expect(falso.janelas).toHaveLength(1);
  });
});
