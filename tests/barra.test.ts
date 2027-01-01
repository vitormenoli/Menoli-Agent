import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BARRA_VAZIA, lerEstadoDaBarra, lerPedidoDaBarra, lugarDaBarra, trocaDaBarra, type EstadoDaBarra, type PedidoDaBarra } from '../nucleo/barra';
import { configPadrao } from '../nucleo/config';
import { useEstado } from '../src/estado';
import { ligarBarra } from '../src/resumoBarra';

const falso = vi.hoisted(() => {
  class Eventos {
    ouvintes = new Map<string, Array<(...a: unknown[]) => void>>();
    on(n: string, f: (...a: unknown[]) => void) { this.ouvintes.set(n, [...(this.ouvintes.get(n) ?? []), f]); return this; }
    soltar(n: string, ...a: unknown[]) { (this.ouvintes.get(n) ?? []).forEach((f) => f(...a)); }
  }
  class Conteudo extends Eventos { mandados: unknown[][] = []; send(...a: unknown[]) { this.mandados.push(a); } }
  const janelas: Janela[] = [];
  class Janela extends Eventos {
    webContents = new Conteudo(); visivel = false; foco = false; protegida = false; morta = false; url = ''; b = { x: 0, y: 0, width: 0, height: 0 };
    constructor(readonly o: Record<string, unknown>) { super(); janelas.push(this); }
    isDestroyed() { return this.morta; } isFocused() { return this.foco; } destroy() { this.morta = true; this.soltar('closed'); }
    show() { this.visivel = true; } hide() { this.visivel = false; } focus() { this.foco = true; }
    blur() { if (this.foco) { this.foco = false; this.soltar('blur'); } }
    setAlwaysOnTop() { /* nada */ } setVisibleOnAllWorkspaces() { /* nada */ } setContentProtection(s: boolean) { this.protegida = s; }
    setBounds(b: { x: number; y: number; width: number; height: number }) { this.b = b; } getBounds() { return this.b; }
    async loadURL(u: string) { this.url = u; }
  }
  const tela = { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } };
  return { Janela, janelas, tela };
});
vi.mock('electron', () => ({ BrowserWindow: falso.Janela, screen: { getCursorScreenPoint: () => ({ x: 2000, y: 5 }), getDisplayNearestPoint: () => falso.tela } }));
const { Barra } = await import('../app/barra');

describe('o que a barra conta e pede', () => {
  it('nada estranho passa pelo aplicativo', () => {
    expect(lerEstadoDaBarra(null)).toEqual(BARRA_VAZIA);
    expect(lerEstadoDaBarra({ nome: 'Zé', tema: 'x"><b', cor: 'red', forma: '../a', estado: 'voando', etapa: 'outra', chama: 'tudo', resposta: 7, ligado: 'sim' })).toEqual({ ...BARRA_VAZIA, nome: 'Zé' });
    expect([{ tipo: 'pedir', texto: '  oi ' }, { tipo: 'pedir', texto: ' ' }, { tipo: 'altura', px: 'a' }, { tipo: 'altura', px: 90 }, { tipo: 'sair' }, 'fechar', null].map(lerPedidoDaBarra))
      .toEqual([{ tipo: 'pedir', texto: 'oi' }, null, null, { tipo: 'altura', px: 90 }, null, null, null]);
  });
  it('a página só tem três jeitos de falar com o aplicativo', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'app', 'ponteBarra.ts'), 'utf8').match(/ipcRenderer\.\w+\('[\w-]+'/g)).toHaveLength(3);
  });
  it('fica no alto, no meio do monitor, e cabe nele', () => {
    expect(lugarDaBarra({ x: 1920, y: 0, width: 1920, height: 1040 }, 90)).toEqual({ x: 2540, y: 208, width: 680, height: 90 });
    expect(lugarDaBarra({ x: 0, y: 30, width: 600, height: 500 }, 5000)).toEqual({ x: 0, y: 130, width: 600, height: 400 });
  });
  it('mostra só a troca feita por ela', () => {
    const v = (id: string, texto: string) => ({ id, de: 'voce' as const, texto }), a = (id: string, texto: string, erro?: boolean) => ({ id, de: 'assistente' as const, texto, ...(erro ? { erro } : {}) });
    const falas = [v('1v', 'oi'), a('1', 'segredo'), v('2v', 'oi'), a('2', 'Olá'), a('3', 'E mais'), v('4v', 'outra'), a('4', 'x')];
    expect(trocaDaBarra(falas, new Set(['1v', '1']), 'oi')).toEqual({ achou: true, resposta: 'Olá\n\nE mais', erro: false });
    expect(trocaDaBarra(falas.slice(0, 2), new Set(['1v', '1']), 'oi').achou).toBe(false);
    expect(trocaDaBarra([v('5v', 'a'), a('5', 'Não deu', true)], new Set(), 'a').erro).toBe(true);
  });
});

describe('o pedido feito na barra', () => {
  let mandar: (m: PedidoDaBarra | { tipo: 'aberta'; sim: boolean }) => void;
  const vistos: EstadoDaBarra[] = [];
  const ultimo = () => vistos.at(-1)!;
  const voz = { falante: { calar: vi.fn() }, interromper: vi.fn(), pedir: vi.fn((t: string) => { useEstado.setState((s) => ({ falas: [...s.falas, { id: `${s.falas.length}v`, de: 'voce', texto: t, pronta: true }] })); return false; }) };
  const responder = (texto: string) => useEstado.setState((s) => ({ servidor: 'dormindo', falas: [...s.falas, { id: `r${s.falas.length}`, de: 'assistente', texto, pronta: true }] }));
  vi.stubGlobal('document', { documentElement: {} }); vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#77dd77' }));
  ligarBarra(voz as never, { contar: (e) => { vistos.push(e); }, aoPedir: (f) => { mandar = f; } });
  beforeEach(() => {
    mandar({ tipo: 'aberta', sim: false });
    useEstado.setState({ ...useEstado.getInitialState(), ligado: 'sim', retrato: { config: configPadrao(), desenhos: [] } as never, falas: [{ id: 'a', de: 'assistente', texto: 'Conversa de antes', pronta: true }] });
    vistos.length = 0; vi.clearAllMocks();
  });

  it('entra na conversa da janela grande, e a resposta volta para a barra', () => {
    responder('ninguém está olhando');
    expect(vistos).toHaveLength(0);
    mandar({ tipo: 'aberta', sim: true });
    expect(ultimo()).toMatchObject({ etapa: 'livre', pergunta: '', resposta: '', nome: 'Menoli' });
    mandar({ tipo: 'pedir', texto: 'que horas são' });
    expect(voz.pedir).toHaveBeenCalledWith('que horas são');
    expect(ultimo()).toMatchObject({ etapa: 'fazendo', pergunta: 'que horas são' });
    useEstado.setState({ servidor: 'trabalhando', passo: 'Olhando o relógio' });
    expect(ultimo()).toMatchObject({ etapa: 'fazendo', passo: 'Olhando o relógio' });
    responder('Meio-dia.');
    expect(ultimo()).toMatchObject({ etapa: 'pronta', resposta: 'Meio-dia.' });
    mandar({ tipo: 'aberta', sim: false }); mandar({ tipo: 'aberta', sim: true });
    expect(ultimo()).toMatchObject({ etapa: 'livre', pergunta: '', resposta: '' });
  });
  it('fechada no meio do trabalho, volta mostrando ele', () => {
    mandar({ tipo: 'aberta', sim: true }); mandar({ tipo: 'pedir', texto: 'faz o site' });
    useEstado.setState({ servidor: 'trabalhando' }); mandar({ tipo: 'aberta', sim: false });
    const n = vistos.length; responder('Pronto.'); expect(vistos).toHaveLength(n);
    mandar({ tipo: 'aberta', sim: true });
    expect(ultimo()).toMatchObject({ etapa: 'pronta', resposta: 'Pronto.' });
  });
  it('com ele ocupado, espera a vez, e "para" interrompe', () => {
    useEstado.setState({ servidor: 'trabalhando' });
    mandar({ tipo: 'aberta', sim: true }); mandar({ tipo: 'pedir', texto: 'depois me conta uma piada' });
    expect(voz.pedir).not.toHaveBeenCalled();
    expect(useEstado.getState().fila.map((x) => x.texto)).toEqual(['depois me conta uma piada']);
    expect(ultimo().etapa).toBe('fila');
    mandar({ tipo: 'pedir', texto: 'para' });
    expect(voz.interromper).toHaveBeenCalledTimes(1);
  });
  it('interrompido sem resposta, o campo volta a ficar livre', () => {
    mandar({ tipo: 'aberta', sim: true }); mandar({ tipo: 'pedir', texto: 'faz o site' });
    useEstado.setState({ servidor: 'pensando' }); useEstado.setState({ servidor: 'dormindo' });
    expect(ultimo()).toMatchObject({ etapa: 'livre', pergunta: '' });
  });
  it('sem conexão, avisa em vez de perder o pedido', () => {
    useEstado.setState({ ligado: 'caiu' });
    mandar({ tipo: 'aberta', sim: true }); mandar({ tipo: 'pedir', texto: 'oi' });
    expect(voz.pedir).not.toHaveBeenCalled();
    expect(ultimo()).toMatchObject({ etapa: 'erro', ligado: false });
    expect(ultimo().resposta).toMatch(/sem conexão/);
  });
  it('chama a janela grande para um cartão, e para a janela que o pedido abriu', () => {
    useEstado.setState({ janela: 'config' });
    mandar({ tipo: 'aberta', sim: true }); mandar({ tipo: 'pedir', texto: 'a' });
    expect(ultimo().chama).toBe('');
    useEstado.setState({ janela: 'nenhuma' }); responder('ok');
    mandar({ tipo: 'pedir', texto: 'mostra as conversas' }); useEstado.setState({ janela: 'conversa' });
    expect(ultimo().chama).toBe('janela');
    useEstado.setState({ janela: 'nenhuma', confirmacao: { id: 'c' } as never });
    expect(ultimo().chama).toBe('cartao');
  });
});

describe('a barra no aplicativo', () => {
  let grande: InstanceType<typeof falso.Janela>;
  let barra: InstanceType<typeof Barra>;
  const mostrar = vi.fn(), porCima = vi.fn();
  const dela = () => falso.janelas.at(-1)!;
  const avisos = () => grande.webContents.mandados.map((m) => m[1]);
  beforeEach(() => {
    falso.janelas.length = 0; mostrar.mockClear(); porCima.mockClear(); grande = new falso.Janela({});
    barra = new Barra({ raiz: 'raiz', origem: 'http://127.0.0.1:1', grande: () => grande as never, mostrar, porCima, anotar: () => undefined });
  });
  const abrir = () => { barra.alternar(); if (!dela().visivel) dela().webContents.soltar('did-finish-load'); };

  it('só aparece com a página pronta, com o teclado nela, no monitor do mouse e sem token', () => {
    barra.alternar();
    expect(dela()).toMatchObject({ visivel: false, url: 'http://127.0.0.1:1/barra.html' });
    dela().webContents.soltar('did-finish-load');
    expect(dela()).toMatchObject({ visivel: true, foco: true, b: { x: 2540, y: 208, width: 680, height: 80 } });
    expect(dela().o).toMatchObject({ skipTaskbar: true, alwaysOnTop: true, frame: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    barra.daPagina({ tipo: 'altura', px: 300 }); expect(dela().b.height).toBe(300);
  });
  it('o mesmo atalho abre, devolve o teclado e fecha, sempre na mesma janela', () => {
    abrir(); dela().foco = false; barra.contar({ etapa: 'pronta' });
    barra.alternar(); expect(dela()).toMatchObject({ visivel: true, foco: true });
    barra.alternar(); expect(dela().visivel).toBe(false);
    abrir(); expect(falso.janelas).toHaveLength(2);
    expect(avisos()).toEqual([{ tipo: 'aberta', sim: true }, { tipo: 'aberta', sim: false }, { tipo: 'aberta', sim: true }]);
  });
  it('clicar fora fecha, menos com trabalho ou resposta na tela', () => {
    abrir(); barra.contar({ etapa: 'fazendo' }); dela().blur(); expect(dela().visivel).toBe(true);
    dela().focus(); barra.contar({ etapa: 'pronta' }); dela().blur(); expect(dela().visivel).toBe(true);
    dela().focus(); barra.contar({ etapa: 'livre' }); dela().blur(); expect(dela().visivel).toBe(false);
  });
  it('sai da frente do cartão, e a janela grande aparece sem ganhar o teclado', () => {
    abrir(); barra.contar({ chama: 'cartao' });
    expect(dela().visivel).toBe(false); expect(porCima).toHaveBeenCalledTimes(1); expect(mostrar).not.toHaveBeenCalled();
    abrir(); barra.contar({ chama: 'cartao' }); expect(porCima).toHaveBeenCalledTimes(2);
    abrir(); barra.contar({ chama: '' }); barra.contar({ chama: 'janela' }); expect(mostrar).toHaveBeenCalledTimes(1);
  });
  it('fechada, não traz janela nenhuma para a frente', () => {
    abrir(); barra.fechar(); barra.contar({ chama: 'cartao' });
    expect(porCima).not.toHaveBeenCalled();
  });
  it('some das fotos que ele mesmo tira, e uma queda não deixa nada preso', () => {
    abrir(); barra.esconderDaFoto(true); expect(dela().protegida).toBe(true); barra.esconderDaFoto(false); expect(dela().protegida).toBe(false);
    dela().webContents.soltar('render-process-gone', {}, { reason: 'crashed' });
    expect(dela().morta).toBe(true);
    abrir(); expect(falso.janelas).toHaveLength(3); expect(dela().visivel).toBe(true);
  });
});
