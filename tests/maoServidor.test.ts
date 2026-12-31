import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import type { Alvo, Carregador } from '../servidor/maoWindows';
import { Embalo, giro } from '../src/cena/giro';

/** No lugar do Windows: anota o que foi pedido e responde o que o teste mandar. */
class CarregadorFalso implements Carregador {
  feitos: string[] = [];
  alvo: Alvo = 'janela';
  existe = true;
  quebra = false;
  encerrados = 0;
  espera: Promise<void> | null = null;
  async pegar(x: number, y: number, eu: string) { this.feitos.push(`pegar ${x} ${y} ${eu}`); await this.espera; return this.alvo; }
  async mover(x: number, y: number, f: number) { this.feitos.push(`mover ${x} ${y} ${f}`); await this.espera; if (this.quebra) throw new Error('caiu'); return this.existe; }
  async soltar() { this.feitos.push('soltar'); }
  encerrar() { this.encerrados++; }
}

describe('do cartão à janela', () => {
  let pasta: string, app: Aplicativo, porta: number, ws: WebSocket, windows: CarregadorFalso;
  let chegou: DoServidor[], aoApp: Array<{ fazer: string; alvo?: string; config?: unknown }>;
  const mandar = (m: DoCliente) => ws.send(JSON.stringify(m));
  const falar = (texto: string) => mandar({ tipo: 'falar', id: String(Math.random()), texto });
  const estado = () => chegou.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.mao] : [])).at(-1);
  const aviso = () => chegou.flatMap((m) => (m.tipo === 'aviso' ? [m.texto] : [])).at(-1);
  const etapa = (e: string) => vi.waitFor(() => expect(estado()?.etapa).toBe(e));
  const pedidos = () => aoApp.map((m) => m.fazer);
  const modelo = () => { mkdirSync(join(pasta, 'modelos'), { recursive: true }); writeFileSync(join(pasta, 'modelos', 'hand_landmarker.task'), 'modelo'); };

  const montar = async (comCamera = true) => {
    app = new Aplicativo({
      deposito: new DepositoEmArquivo(join(pasta, 'dados.json')), cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [],
      ...(comCamera ? { camera: { foto: () => undefined, mandar: (m) => aoApp.push(m as never), carregador: () => windows } } : {}),
    });
    porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
    await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
    mandar({ tipo: 'entrar', token: 't' });
    await etapa('parado');
  };
  const ligar = async () => {
    falar('quero controlar com a mão');
    await etapa('pedido');
    mandar({ tipo: 'mao', fazer: 'comecar' });
    await etapa('abrindo');
    app.daCamera({ fazer: 'abriu' });
    await etapa('ligada');
  };

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-mao-'));
    mkdirSync(join(pasta, 'web'));
    for (const f of ['index.html', 'mao.html']) writeFileSync(join(pasta, 'web', f), '<!doctype html>');
    [chegou, aoApp, windows] = [[], [], new CarregadorFalso()];
  });
  afterEach(async () => { ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

  it('a câmera só abre no clique, depois do cartão', async () => {
    modelo();
    await montar();
    mandar({ tipo: 'mao', fazer: 'comecar' });
    await vi.waitFor(() => expect(aviso()).toMatch(/Peça/));
    falar('quero controlar com a mão');
    await etapa('pedido');
    expect(pedidos()).not.toContain('abrir');
    app.daCamera({ fazer: 'abriu' });
    app.daCamera({ fazer: 'pegar', x: 1, y: 1, eu: '0' });
    mandar({ tipo: 'mao', fazer: 'comecar' });
    await etapa('abrindo');
    expect(aoApp.at(-1)).toEqual({ fazer: 'abrir', config: { alcance: 1, camera: 0 } });
    expect(windows.feitos).toEqual([]);
  });

  it('sem o modelo, não liga; sem o aplicativo do Windows, nem mostra o cartão', async () => {
    await montar();
    falar('quero controlar com a mão');
    await etapa('pedido');
    expect(estado()).toMatchObject({ tem: true, modelo: { instaladas: false, total: 7_819_105 } });
    mandar({ tipo: 'mao', fazer: 'comecar' });
    await vi.waitFor(() => expect(aviso()).toMatch(/Falta baixar/));
    expect(pedidos()).not.toContain('abrir');
    ws.close(); await app.fechar();
    chegou = [];
    await montar(false);
    falar('quero controlar com a mão');
    await vi.waitFor(() => expect(JSON.stringify(chegou)).toMatch(/aplicativo para Windows/));
    expect(estado()).toMatchObject({ etapa: 'parado', tem: false });
  });

  it('só leva o que a mão pegou, e o que chega estranho é ignorado', async () => {
    modelo();
    await montar();
    await ligar();
    app.daCamera({ fazer: 'mover', x: 5, y: 5, f: 1 });
    await new Promise((ok) => setTimeout(ok, 30));
    expect(windows.feitos).toEqual([]);
    windows.alvo = 'protegida';
    app.daCamera({ fazer: 'pegar', x: 10, y: 20, eu: '77' });
    await vi.waitFor(() => expect(aoApp.at(-1)).toEqual({ fazer: 'alvo', alvo: 'protegida' }));
    app.daCamera({ fazer: 'mover', x: 5, y: 5, f: 1 });
    windows.alvo = 'janela';
    app.daCamera({ fazer: 'pegar', x: 11, y: 21, eu: '77' });
    await vi.waitFor(() => expect(aoApp.at(-1)).toEqual({ fazer: 'alvo', alvo: 'janela' }));
    for (const m of [null, 'x', { fazer: 'apagar' }, { fazer: 'mover', x: '1', y: 2, f: 1 }, { fazer: 'mover', x: 1, y: 2, f: 900 }, { fazer: 'mover', x: NaN, y: 2, f: 1 }]) app.daCamera(m);
    app.daCamera({ fazer: 'mover', x: 100, y: 200, f: 1.5 });
    app.daCamera({ fazer: 'soltar' });
    await vi.waitFor(() => expect(windows.feitos).toEqual(['pegar 10 20 77', 'pegar 11 21 77', 'mover 100 200 1.5', 'soltar']));
  });

  it('se o Windows atrasa, só o último lugar conta, e uma janela que fechou sai da mão', async () => {
    modelo();
    await montar();
    await ligar();
    let soltar!: () => void;
    windows.espera = new Promise((ok) => { soltar = ok; });
    app.daCamera({ fazer: 'pegar', x: 1, y: 1, eu: '0' });
    for (let i = 1; i <= 50; i++) app.daCamera({ fazer: 'mover', x: i, y: i, f: 1 });
    soltar();
    await vi.waitFor(() => expect(windows.feitos).toEqual(['pegar 1 1 0', 'mover 50 50 1']));
    windows.existe = false;
    app.daCamera({ fazer: 'mover', x: 60, y: 60, f: 1 });
    await vi.waitFor(() => expect(aoApp.at(-1)).toEqual({ fazer: 'alvo', alvo: 'nada' }));
    app.daCamera({ fazer: 'mover', x: 70, y: 70, f: 1 });
    await new Promise((ok) => setTimeout(ok, 30));
    expect(windows.feitos).toHaveLength(3);
  });

  it('desliga por voz, pelo botão, pela câmera e quando algo quebra', async () => {
    modelo();
    await montar();
    await ligar();
    falar('desliga a câmera');
    await etapa('parado');
    expect(aoApp.at(-1)).toEqual({ fazer: 'fechar' });
    expect(windows.encerrados).toBe(1);
    app.daCamera({ fazer: 'pegar', x: 1, y: 1, eu: '0' });
    expect(windows.feitos).toEqual([]);
    await ligar();
    mandar({ tipo: 'mao', fazer: 'parar' });
    await etapa('parado');
    await ligar();
    app.daCamera({ fazer: 'fechou', motivo: 'Nenhuma câmera respondeu.', erro: true });
    await etapa('parado');
    expect(aviso()).toBe('Nenhuma câmera respondeu.');
    await ligar();
    windows.quebra = true;
    app.daCamera({ fazer: 'pegar', x: 1, y: 1, eu: '0' });
    app.daCamera({ fazer: 'mover', x: 2, y: 2, f: 1 });
    await etapa('parado');
    expect(aviso()).toMatch(/desliguei a câmera/);
    expect(windows.encerrados).toBe(4);
  });

  it('só a página da câmera pode pedir a câmera, e o modelo só existe depois de baixado', async () => {
    await montar();
    const ver = async (c: string) => { const r = await fetch(`http://127.0.0.1:${porta}${c}`); return { status: r.status, pode: r.headers.get('permissions-policy') ?? '', csp: r.headers.get('content-security-policy') ?? '' }; };
    const [camera, casa] = [await ver('/mao.html'), await ver('/')];
    expect(camera).toMatchObject({ status: 200, pode: expect.stringContaining('camera=(self)') });
    expect(camera.pode).toContain('microphone=()');
    expect(camera.csp).toContain("connect-src 'self';");
    expect(casa.pode).toContain('camera=()');
    expect(casa.csp).not.toContain('wasm-unsafe-eval');
    expect((await ver('/mao.html?x')).pode).toContain('camera=()');
    expect((await ver('/mao/modelo')).status).toBe(404);
    modelo();
    expect((await ver('/mao/modelo')).status).toBe(200);
  });
});

describe('o núcleo na mão', () => {
  beforeEach(() => Object.assign(giro, { segura: false, dx: 0, dy: 0, f: 1 }));
  it('vira com a mão, segue no embalo e volta para o lugar', () => {
    const e = new Embalo();
    for (let i = 0; i < 20; i++) { giro.segura = true; giro.dx += 12; e.passar(1 / 60); }
    expect(e.y).toBeCloseTo(240 * 0.0075, 5);
    expect(e.x).toBe(0);
    giro.segura = false;
    const solta = e.y;
    e.passar(1 / 60);
    expect(e.y).toBeGreaterThan(solta);
    for (let i = 0; i < 60 * 15; i++) e.passar(1 / 60);
    // Parou em uma volta inteira: parece a posição de sempre.
    expect(Math.abs(Math.sin(e.y / 2))).toBeLessThan(0.01);
  });
  it('as duas mãos aumentam até um limite, e solto volta ao tamanho normal', () => {
    const e = new Embalo();
    giro.segura = true; giro.f = 9;
    for (let i = 0; i < 120; i++) e.passar(1 / 60);
    expect(e.escala).toBeCloseTo(2.2, 1);
    giro.segura = false;
    for (let i = 0; i < 300; i++) e.passar(1 / 60);
    expect(e.escala).toBeCloseTo(1, 2);
  });
});
