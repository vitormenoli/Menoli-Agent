import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINI_VAZIA, quemAparece } from '../nucleo/mini';

const falso = vi.hoisted(() => {
  class Eventos {
    ouvintes = new Map<string, Array<(...a: unknown[]) => void>>();
    on(n: string, f: (...a: unknown[]) => void) { this.ouvintes.set(n, [...(this.ouvintes.get(n) ?? []), f]); return this; }
    soltar(n: string, ...a: unknown[]) { (this.ouvintes.get(n) ?? []).forEach((f) => f(...a)); }
  }
  class Conteudo extends Eventos { mandados: Array<Record<string, unknown>> = []; send(_c: string, m: Record<string, unknown>) { this.mandados.push(m); } setWindowOpenHandler() { /* recusa */ } }
  const janelas: Janela[] = [];
  class Janela extends Eventos {
    webContents = new Conteudo(); visivel = false; nivel = ''; atravessa = false; protegida = false; morta = false; url = ''; b = { x: 0, y: 0, width: 0, height: 0 };
    constructor(readonly o: Record<string, unknown>) { super(); janelas.push(this); }
    isDestroyed() { return this.morta; } destroy() { this.morta = true; this.soltar('closed'); } hide() { this.visivel = false; }
    showInactive() { this.visivel = true; } setAlwaysOnTop(_s: boolean, n: string) { this.nivel = n; } setIgnoreMouseEvents(s: boolean) { this.atravessa = s; } setContentProtection(s: boolean) { this.protegida = s; }
    setBounds(b: { x: number; y: number; width: number; height: number }) { this.b = b; }
    async loadURL(u: string) { this.url = u; }
  }
  const telas = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }];
  const atalhos = new Map<string, () => void>();
  return { Janela, janelas, atalhos, livre: { esc: true }, tela: { screenToDipPoint: (p: object) => p, getDisplayNearestPoint: (p: { x: number }) => telas[p.x < 1920 ? 0 : 1] } };
});
vi.mock('electron', () => ({ BrowserWindow: falso.Janela, screen: falso.tela, globalShortcut: { register: (t: string, f: () => void) => { if (falso.livre.esc) falso.atalhos.set(t, f); return falso.livre.esc; }, unregister: (t: string) => { falso.atalhos.delete(t); } } }));
const { Maozinha } = await import('../app/maozinha');

const PONTA = { x: 150, y: 40 };
let m: InstanceType<typeof Maozinha>; let servidor: Array<Record<string, unknown>>; let mudou: boolean[]; let linhas: string[];
const [mao, faixa] = [() => falso.janelas[0]!, () => falso.janelas[1]!];
const comecar = (x = 0) => { m.receber({ fazer: 'comecar', nome: 'Menoli', area: { x, y: 0, l: 1000, a: 800 } }); };
const carregar = () => falso.janelas.slice(-2).forEach((j) => j.webContents.soltar('did-finish-load'));
const dedo = () => ({ x: mao().b.x + PONTA.x, y: mao().b.y + PONTA.y });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  falso.janelas.length = 0; falso.atalhos.clear(); falso.livre.esc = true; servidor = []; mudou = []; linhas = [];
  m = new Maozinha({ raiz: '/app', origem: 'http://127.0.0.1:1', anotar: (l) => linhas.push(l), aoServidor: (x) => servidor.push(x as never), aoMudar: (s) => mudou.push(s) });
});
afterEach(() => { m.fechar(); vi.useRealTimers(); });

describe('a mãozinha na tela', () => {
  it('só diz que está pronta com as duas janelinhas à vista', () => {
    comecar();
    mao().webContents.soltar('did-finish-load');
    expect(servidor).toEqual([]);
    faixa().webContents.soltar('did-finish-load');
    expect(servidor).toEqual([{ fazer: 'pronta' }]);
    expect(mao()).toMatchObject({ visivel: true, atravessa: true, nivel: 'screen-saver' });
    expect(faixa()).toMatchObject({ visivel: true, atravessa: false, nivel: 'screen-saver', url: 'http://127.0.0.1:1/maozinha.html#faixa' });
    for (const j of falso.janelas) expect(j.o).toMatchObject({ focusable: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    expect(mudou).toEqual([true]);
  });
  it('aparece com o personagem que a pessoa escolheu, e troca na hora', () => {
    m.vestir({ forma: 'personagem', pecas: '', cor: '#ffb347' });
    comecar(); carregar();
    const corpos = () => mao().webContents.mandados.filter((x) => x.tipo === 'corpo').map((x) => `${x.forma} ${x.cor}`);
    expect(corpos()).toEqual(['personagem #ffb347']);
    m.vestir({ forma: 'personagem', pecas: '', cor: '#ffb347' });
    m.vestir({ forma: 'gato', pecas: '', cor: '#ffb347' });
    expect(corpos()).toEqual(['personagem #ffb347', 'gato #ffb347']);
  });
  it('anda até o ponto e a ponta do dedo para bem em cima dele', () => {
    comecar(); carregar();
    m.receber({ fazer: 'ir', x: 300, y: 200, texto: 'Salvar', ms: 400 });
    const de = dedo(); vi.advanceTimersByTime(200); const meio = dedo();
    expect(Math.hypot(meio.x - 300, meio.y - 200)).toBeLessThan(Math.hypot(de.x - 300, de.y - 200));
    vi.advanceTimersByTime(230);
    expect(dedo()).toEqual({ x: 300, y: 200 });
    expect(mao().webContents.mandados.at(-1)).toEqual({ tipo: 'jeito', jeito: 'aponta', texto: 'Salvar' });
    m.receber({ fazer: 'levar', x: 500, y: 200, ms: 100 }); vi.advanceTimersByTime(130);
    expect(dedo()).toEqual({ x: 500, y: 200 });
  });
  it('perto da beirada o texto troca de lado, e a faixa sai de cima do alvo', () => {
    comecar(); carregar();
    const embaixo = faixa().b.y;
    m.receber({ fazer: 'ir', x: 1900, y: 300, texto: 'x', ms: 0 });
    expect(mao().webContents.mandados).toContainEqual({ tipo: 'lado', esquerda: true });
    m.receber({ fazer: 'ir', x: 960, y: embaixo + 10, texto: 'x', ms: 0 });
    expect(faixa().b.y).toBe(24);
    m.receber({ fazer: 'ir', x: 960, y: 40, texto: 'x', ms: 0 });
    expect(faixa().b.y).toBe(embaixo);
    m.receber({ fazer: 'ir', x: 2500, y: 300, texto: 'x', ms: 0 });
    expect(faixa().b.x).toBeGreaterThan(1920);
  });
  it('Esc e o botão param, e o Esc sai da frente quando é da própria mão', () => {
    comecar(); carregar(); servidor = [];
    falso.atalhos.get('Escape')!();
    m.parar();
    expect(servidor).toEqual([{ fazer: 'parar' }, { fazer: 'parar' }]);
    m.receber({ fazer: 'esc', livre: true, n: 7 });
    expect(falso.atalhos.size).toBe(0);
    expect(servidor.at(-1)).toEqual({ fazer: 'ok', n: 7 });
    m.receber({ fazer: 'esc', livre: false, n: 8 });
    expect(falso.atalhos.size).toBe(1);
  });
  it('no fim devolve o Esc e some, e começar de novo aproveita as janelinhas', () => {
    comecar(); carregar(); m.receber({ fazer: 'fim' });
    expect([falso.atalhos.size, faixa().visivel, m.ligada]).toEqual([0, false, false]);
    comecar();
    expect(servidor.filter((x) => x.fazer === 'pronta')).toHaveLength(2);
    m.receber({ fazer: 'fim' }); vi.advanceTimersByTime(800);
    expect(falso.janelas.map((j) => j.morta)).toEqual([true, true]);
    m.parar(); expect(servidor.at(-1)).toEqual({ fazer: 'pronta' });
    comecar(); expect(falso.janelas).toHaveLength(4);
  });
  it('se a mãozinha cair, avisa o servidor e fecha tudo', () => {
    comecar(); carregar();
    faixa().webContents.soltar('render-process-gone', {}, { reason: 'crashed' });
    expect(servidor.at(-1)).toEqual({ fazer: 'caiu' });
    expect(falso.janelas.every((j) => j.morta)).toBe(true);
    expect([m.ligada, falso.atalhos.size, mudou.at(-1)]).toEqual([false, 0, false]);
  });
  it('sem o Esc, a faixa não promete o Esc', () => {
    falso.livre.esc = false; comecar(); carregar();
    expect(faixa().webContents.mandados).toContainEqual({ tipo: 'faixa', nome: 'Menoli', esc: false });
    expect(linhas).toHaveLength(1);
  });
  it('sai só das fotos do próprio Menoli', () => {
    m.esconderDaFoto(true); comecar(); expect(mao().protegida).toBe(true);
    m.esconderDaFoto(false); expect(mao().protegida).toBe(false);
  });
  it('as páginas não falam com o servidor, e a ponte só sabe parar', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'src', 'maozinha', 'maozinha.ts'), 'utf8')).not.toMatch(/react|three|ligacao|WebSocket|innerHTML|fetch/i);
    expect(readFileSync(join(import.meta.dirname, '..', 'app', 'ponteMaozinha.ts'), 'utf8').match(/ipcRenderer\.\w+\('[\w-]+'/g)).toEqual(["ipcRenderer.on('maozinha'", "ipcRenderer.send('maozinha-parar'"]);
  });
  it('a ponta do dedo é a mesma no desenho', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'src', 'maozinha', 'maozinha.css'), 'utf8')).toMatch(new RegExp(`\\.onda \\{[^}]*left: ${PONTA.x}px; top: ${PONTA.y}px;`));
  });
});

it('com a mãozinha trabalhando, o cartão aparece por cima e a janelinha do canto sai', () => {
  const e = { ...MINI_VAZIA };
  expect(quemAparece('grande', { ...e, cartao: true }, false, true)).toEqual({ grande: true, mini: false });
  expect(quemAparece('grande', e, false, true)).toEqual({ grande: null, mini: false });
  expect(quemAparece('mini', e, false, true)).toEqual({ grande: false, mini: false });
  expect(quemAparece('mini', { ...e, reuniao: { tempo: 0, desde: 1 } }, false, true).mini).toBe(true);
});
