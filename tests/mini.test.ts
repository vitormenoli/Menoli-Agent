import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { Deposito } from '../nucleo/deposito';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { cortarFrase, guardarLugar, lerEstadoMini, lerLugar, MINI_VAZIA, ondeFica, quemAparece, type EstadoMini, type Monitor } from '../nucleo/mini';
import { parado } from '../src/mini/desenho';

const falso = vi.hoisted(() => {
  class Eventos {
    ouvintes = new Map<string, Array<(...a: unknown[]) => void>>();
    on(n: string, f: (...a: unknown[]) => void) { this.ouvintes.set(n, [...(this.ouvintes.get(n) ?? []), f]); return this; }
    soltar(n: string, ...a: unknown[]) { (this.ouvintes.get(n) ?? []).forEach((f) => f(...a)); }
  }
  class Conteudo extends Eventos {
    mainFrame = {}; mandados: unknown[][] = []; carregando = true;
    send(...a: unknown[]) { this.mandados.push(a); }
    isLoading() { return this.carregando; }
    setWindowOpenHandler() { /* recusa tudo */ }
  }
  const janelas: Janela[] = [];
  class Janela extends Eventos {
    webContents = new Conteudo(); visivel = false; topo = false; cheia = false; protegida = false; morta = false; url = ''; como = ''; b = { x: 0, y: 0, width: 160, height: 160 };
    constructor(readonly o: Record<string, unknown>) { super(); janelas.push(this); }
    isVisible() { return this.visivel; } isMinimized() { return false; } isFullScreen() { return this.cheia; } isDestroyed() { return this.morta; }
    restore() { /* nada */ } destroy() { this.morta = true; this.soltar('closed'); }
    showInactive() { this.visivel = true; this.como = 'sem foco'; } hide() { this.visivel = false; }
    setAlwaysOnTop(s: boolean) { this.topo = s; } setContentProtection(s: boolean) { this.protegida = s; } setVisibleOnAllWorkspaces() { /* nada */ }
    setBounds(b: { x: number; y: number; width: number; height: number }) { this.b = b; } getBounds() { return this.b; }
    async loadURL(u: string) { this.url = u; }
  }
  const tela = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const telas = Object.assign(new Eventos(), { mouse: { x: 0, y: 0 }, lista: [tela], getPrimaryDisplay: () => tela, getAllDisplays: () => telas.lista, getCursorScreenPoint: () => telas.mouse, getDisplayMatching: () => telas.lista.at(-1) });
  return { Janela, janelas, telas, ipc: new Eventos() };
});
vi.mock('electron', () => ({ BrowserWindow: falso.Janela, ipcMain: falso.ipc, screen: falso.telas }));
const { Mini } = await import('../app/mini');

const e = (m: Partial<EstadoMini> = {}): EstadoMini => ({ ...MINI_VAZIA, ...m });

describe('frases', () => {
  it.each([['modo mini', 'mini'], ['Fica pequeno.', 'mini'], ['mini Menoli', 'mini'], ['fica no cantinho', 'mini'], ['fica grande', 'grande'], ['volta ao tamanho normal', 'grande'], ['sai do modo mini', 'grande'], ['some da tela', 'sumir'], ['aparece', 'aparecer'], ['volta pra tela', 'aparecer']])('"%s" é %s', (t, valor) => expect(interpretar(t, new Date())).toEqual({ acao: 'ajustar', args: { opcao: 'janela', valor } }));
  it.each(['fica maior', 'fica quieto', 'faz um resumo pequeno', 'some esses valores', 'aparece um erro quando eu abro o jogo', 'minimiza tudo'])('"%s" não é com a janela dele', (t) => expect(interpretar(t, new Date())?.args.opcao).not.toBe('janela'));
});

it('"volta ao normal" só é sobre a janela quando ele está pequeno', () => {
  let pequeno = false;
  const a = new Assistente({ deposito: new Deposito(), registro: new Registro([]), emitir: () => undefined, provedor: async () => { throw new Error('sem IA'); }, pequeno: () => pequeno } as unknown as ConstructorParameters<typeof Assistente>[0]);
  expect(a.comando('volta ao normal')).toBeNull();
  pequeno = true;
  expect(a.comando('Volta ao normal, por favor.')).toEqual([{ acao: 'ajustar', args: { opcao: 'janela', valor: 'grande' } }]);
  expect(a.comando('volta ao normal a cor do site')).toBeNull();
});

describe('o que ela mostra', () => {
  it('corta a frase e tira a formatação', () => {
    expect(cortarFrase('**Pronto!** Veja [o site](https://exemplo.com)\n- item')).toBe('Pronto! Veja o site - item');
    const longa = cortarFrase('palavra '.repeat(5000));
    expect(longa.length).toBeLessThanOrEqual(90);
    expect(longa).toMatch(/palavra…$/);
  });
  it('confere o que veio da página', () => {
    expect(lerEstadoMini(null)).toEqual(MINI_VAZIA);
    expect(lerEstadoMini({ estado: 'x', frase: 5, cor: 'url(x)', microfone: 'sim', cartao: 'sim', ditado: { programa: 'Word\n', extra: 1 }, token: 'abc' })).toEqual({ ...MINI_VAZIA, ditado: { programa: 'Word', aviso: '' } });
  });
  it('só fica parada em espera', () => expect((['dormindo', 'ouvindo', 'pensando', 'trabalhando', 'falando', 'erro'] as const).filter(parado)).toEqual(['dormindo']));
});

describe('quem aparece', () => {
  it('segue o modo, o cartão, o jogo e o ditado', () => {
    const ditado = { programa: 'Word', aviso: '' };
    expect(quemAparece('grande', e())).toEqual({ grande: null, mini: false });
    expect(quemAparece('mini', e())).toEqual({ grande: false, mini: true });
    expect(quemAparece('sumida', e())).toEqual({ grande: false, mini: false });
    expect(quemAparece('mini', e({ cartao: true }))).toEqual({ grande: true, mini: false });
    expect(quemAparece('sumida', e({ cartao: true }))).toEqual({ grande: true, mini: false });
    expect(quemAparece('mini', e({ jogo: true })).mini).toBe(false);
    expect(quemAparece('mini', e({ jogo: true }), true).mini).toBe(true);
    for (const modo of ['grande', 'mini', 'sumida'] as const) expect(quemAparece(modo, e({ ditado, jogo: true })).mini).toBe(true);
  });
});

describe('o canto', () => {
  const a: Monitor = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const b: Monitor = { id: 2, workArea: { x: -1280, y: 100, width: 1280, height: 984 } };
  it('começa embaixo, à direita', () => expect(ondeFica(null, [a, b], 160)).toEqual({ x: 1744, y: 864 }));
  it('lembra o monitor e a distância do canto, mesmo se a resolução mudar', () => {
    const l = guardarLugar({ x: -1270, y: 120 }, b, 160);
    expect(l).toMatchObject({ tela: 2, direita: false, baixo: false, dx: 10, dy: 20 });
    expect(ondeFica(l, [a, b], 160)).toEqual({ x: -1270, y: 120 });
    const d = guardarLugar({ x: 1700, y: 800 }, a, 160);
    expect(ondeFica(d, [{ id: 1, workArea: { x: 0, y: 0, width: 1280, height: 680 } }], 160)).toEqual({ x: 1060, y: 440 });
  });
  it('sem o monitor, vai para o principal; com outro número, reconhece pelo lugar', () => {
    const l = guardarLugar({ x: -1270, y: 120 }, b, 160);
    expect(ondeFica(l, [a], 160)).toEqual({ x: 10, y: 20 });
    expect(ondeFica(l, [a, { ...b, id: 9 }], 160)).toEqual({ x: -1270, y: 120 });
  });
  it('nunca sai da tela, e um arquivo estragado não vale', () => {
    expect(ondeFica({ ...guardarLugar({ x: 0, y: 0 }, a, 160), dx: 9999, dy: 9999 }, [a], 160)).toEqual({ x: 1760, y: 880 });
    for (const ruim of [null, 5, {}, { tela: 1 }, { ...guardarLugar({ x: 0, y: 0 }, a, 160), dx: 'x' }]) expect(lerLugar(ruim)).toBeNull();
  });
});

describe('a janelinha no aplicativo', () => {
  let pasta: string;
  let grande: InstanceType<typeof falso.Janela>;
  let mini: InstanceType<typeof Mini>;
  const mostrar = vi.fn(() => { grande.visivel = true; });
  const dela = () => falso.janelas.at(-1)!;
  const carregar = () => { dela().webContents.carregando = false; dela().webContents.soltar('did-finish-load'); };
  const vem = (canal: string, ...a: unknown[]) => falso.ipc.soltar(canal, { sender: dela().webContents, senderFrame: dela().webContents.mainFrame }, ...a);
  let saindo = false;
  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-mini-'));
    falso.janelas.length = 0; falso.ipc.ouvintes.clear(); falso.telas.ouvintes.clear(); mostrar.mockClear();
    grande = new falso.Janela({}); grande.visivel = true;
    mini = new Mini({ raiz: 'raiz', arquivo: join(pasta, 'mini.json'), origem: 'http://127.0.0.1:1', grande: () => grande as never, mostrar, aoMudar: () => undefined, saindo: () => saindo, anotar: () => undefined });
  });
  afterEach(() => { saindo = false; rmSync(pasta, { recursive: true, force: true }); });

  it('abre sem foco, com as mesmas travas, sem token no endereço, e esconde a grande', () => {
    mini.pedir('mini'); carregar();
    expect(dela().o).toMatchObject({ focusable: false, skipTaskbar: true, alwaysOnTop: true, frame: false, transparent: true, width: 160, height: 160, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false } });
    expect(dela()).toMatchObject({ url: 'http://127.0.0.1:1/mini.html', visivel: true, como: 'sem foco', b: { x: 1744, y: 864 } });
    expect(grande.visivel).toBe(false);
    expect(mini.ehDela(dela().webContents as never)).toBe(true);
  });
  it('o cartão traz a grande por cima, sem foco, e depois ela volta a ficar pequena', () => {
    mini.pedir('mini'); carregar();
    mini.contar(e({ cartao: true }));
    expect(grande).toMatchObject({ visivel: true, topo: true, como: 'sem foco' });
    expect(dela().visivel).toBe(false);
    mini.contar(e({ frase: 'Feito.' }));
    expect(grande).toMatchObject({ visivel: false, topo: false });
    expect(dela().visivel).toBe(true);
    expect(dela().webContents.mandados.at(-1)).toEqual(['mini', e({ frase: 'Feito.' })]);
    expect(mostrar).not.toHaveBeenCalled();
  });
  it('clique duplo volta, e só a própria janelinha pode pedir', () => {
    mini.pedir('mini'); carregar();
    falso.ipc.soltar('mini-voltar', { sender: grande.webContents, senderFrame: grande.webContents.mainFrame });
    falso.ipc.soltar('mini-voltar', { sender: dela().webContents, senderFrame: {} });
    expect(mini.modo).toBe('mini');
    vem('mini-voltar');
    expect(mini.modo).toBe('grande');
    expect(mostrar).toHaveBeenCalledOnce();
    expect(dela().visivel).toBe(false);
  });
  it('some, aparece e respeita quem mexeu na grande', () => {
    mini.pedir('mini'); carregar();
    mini.pedir('sumir');
    expect([grande.visivel, dela().visivel]).toEqual([false, false]);
    mini.pedir('aparecer');
    expect([mini.modo, dela().visivel]).toEqual(['mini', true]);
    mini.abriramGrande();
    expect([mini.modo, dela().visivel]).toEqual(['grande', false]);
    // Fechada no X, ela não reaparece porque ele falou.
    grande.visivel = false;
    mini.contar(e({ frase: 'Oi' }));
    mini.pedir('ver');
    expect(grande.visivel).toBe(false);
    mini.pedir('qualquer');
    expect(mini.modo).toBe('grande');
  });
  it('some no jogo, e fica se for pedida durante ele', () => {
    mini.pedir('mini'); carregar();
    mini.contar(e({ jogo: true }));
    expect(dela().visivel).toBe(false);
    mini.pedir('mini');
    expect(dela().visivel).toBe(true);
    mini.contar(e()); mini.contar(e({ jogo: true }));
    expect(dela().visivel).toBe(false);
  });
  it('no ditado aparece mesmo com a grande aberta, e o Parar chega à página', () => {
    mini.contar(e({ ditado: { programa: 'Word', aviso: '' } })); carregar();
    expect([grande.visivel, dela().visivel]).toEqual([true, true]);
    vem('mini-parar-ditado');
    expect(grande.webContents.mandados).toContainEqual(['parar-ditado']);
    mini.contar(e());
    expect([grande.visivel, dela().visivel]).toEqual([true, false]);
  });
  it('arrasta, guarda o canto e não cresce', () => {
    mini.pedir('mini'); carregar();
    falso.telas.mouse = { x: 1750, y: 870 }; vem('mini-arrastar', 'comeca');
    falso.telas.mouse = { x: 26, y: 36 }; vem('mini-arrastar', 'move'); vem('mini-arrastar', 'fim');
    expect(dela().b).toEqual({ x: 20, y: 30, width: 160, height: 160 });
    expect(JSON.parse(readFileSync(join(pasta, 'mini.json'), 'utf8'))).toMatchObject({ direita: false, baixo: false, dx: 20, dy: 30 });
  });
  it('um arquivo de canto estragado não atrapalha', () => {
    writeFileSync(join(pasta, 'mini.json'), '{ruim');
    expect(() => new Mini({ raiz: 'r', arquivo: join(pasta, 'mini.json'), origem: 'x', grande: () => null, mostrar, aoMudar: () => undefined, saindo: () => saindo, anotar: () => undefined })).not.toThrow();
  });
  it('fica fora só das fotos dele, com duas ao mesmo tempo', () => {
    mini.pedir('mini'); carregar();
    expect(dela().protegida).toBe(false);
    mini.esconderDaFoto(true); mini.esconderDaFoto(true); mini.esconderDaFoto(false);
    expect(dela().protegida).toBe(true);
    mini.esconderDaFoto(false);
    expect(dela().protegida).toBe(false);
  });
  it('se ela cair ou não abrir, a grande volta', () => {
    mini.pedir('mini'); carregar();
    dela().webContents.soltar('render-process-gone', {}, { reason: 'crashed' });
    expect(mini.modo).toBe('grande');
    expect(mostrar).toHaveBeenCalledOnce();
  });
  it('fechada por outro programa, a grande volta. Saindo do aplicativo, não', () => {
    mini.pedir('mini'); carregar();
    dela().destroy();
    expect(mini.modo).toBe('grande');
    expect(mostrar).toHaveBeenCalledOnce();
    mini.pedir('mini'); carregar();
    saindo = true;
    dela().destroy();
    expect(mostrar).toHaveBeenCalledOnce();
  });
  it('com o teleprompter em tela cheia, não fica pequeno', () => {
    grande.cheia = true;
    mini.pedir('mini');
    expect(mini.modo).toBe('grande');
  });
});

it('a janelinha não leva React, a cena 3D nem a ligação com o servidor', () => {
  for (const f of ['mini.ts', 'desenho.ts']) expect(readFileSync(join(import.meta.dirname, '..', 'src', 'mini', f), 'utf8')).not.toMatch(/react|three|ligacao|WebSocket|estado'/i);
  expect(readFileSync(join(import.meta.dirname, '..', 'app', 'ponteMini.ts'), 'utf8').match(/ipcRenderer\.\w+\('[\w-]+'/g)).toHaveLength(5);
});
