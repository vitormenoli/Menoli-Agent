import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';

let falarNoMicrofone: (b: Float32Array) => void = () => undefined;
let fechou = 0;
vi.mock('../src/voz/audio', () => ({
  nivel: { fala: 0 }, audio: () => ({ state: 'running' }), paraWav: () => new Blob(), DetectorDeFala: class {},
  abrirMicrofone: async (_i: string, _n: string, aoBloco: typeof falarNoMicrofone) => { falarNoMicrofone = aoBloco; return { nome: 'teste', trocado: false, temSom: true, sinalEm: Date.now(), fechar: () => { fechou++; } }; },
}));

/** Só abre e responde quando o teste manda, como um servidor que ainda carrega o modelo. */
class Tomada {
  static todas: Tomada[] = [];
  readonly OPEN = 1;
  readyState = 0;
  bufferedAmount = 0;
  binaryType = '';
  mandados: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { Tomada.todas.push(this); }
  abre(): void { this.readyState = 1; this.onopen?.(); }
  send(m: unknown): void { this.mandados.push(typeof m === 'string' ? 'token' : Math.round((new Int16Array(m as ArrayBuffer)[0]! / 0x7fff) * 10)); }
  close(): void { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.()); }
  chega(m: object): void { this.onmessage?.({ data: JSON.stringify(m) }); }
}
let acabarDeFalar: () => void = () => undefined;
Object.assign(globalThis, {
  window: globalThis, location: { origin: 'http://127.0.0.1:1' }, WebSocket: Tomada, requestAnimationFrame: () => 0,
  AudioContext: class { state = 'running'; close(): void { /* nada */ } },
  SpeechSynthesisUtterance: class { constructor(readonly text: string) {} },
  speechSynthesis: { getVoices: () => [], cancel: () => undefined, speak: (f: { onend: () => void }) => { acabarDeFalar = () => f.onend(); } },
});
const { definirEnvio, useEstado } = await import('../src/estado');
const { entregar } = await import('../src/ligacao');
const { ControleDeVoz } = await import('../src/voz/controle');

const respiro = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
const dizer = (n: number) => falarNoMicrofone(new Float32Array([n / 10]));
const ultima = () => Tomada.todas.at(-1)!;
let controle: InstanceType<typeof ControleDeVoz>;
let pedidos: string[] = [];
const ajustar = (voz: object) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz }) } }));
beforeAll(async () => {
  controle = new ControleDeVoz('t');
  await respiro();
  useEstado.setState({ retrato: { config: juntarConfig(configPadrao(), { voz: { ouvir: 'embutido', falar: 'navegador', sempreOuvindo: false, paciencia: 'rapida' } }), vozes: { instaladas: true }, semCensura: { estado: 'desligado' } } as never });
  await respiro();
});
beforeEach(async () => {
  definirEnvio((m: DoCliente) => { if (m.tipo === 'falar') pedidos.push(m.texto); if (m.tipo === 'configurar') useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, m.config) } })); });
  controle.parar();
  await respiro();
  pedidos = []; fechou = 0; Tomada.todas = [];
  useEstado.setState({ avisoVoz: '' });
});

it('o clique já ouve, e o que foi dito enquanto o modelo carregava chega inteiro e em ordem', async () => {
  controle.alternar();
  await respiro();
  expect(useEstado.getState().escutando).toBe(true);
  dizer(1); dizer(2);
  expect(ultima().mandados).toEqual([]);
  ultima().abre();
  dizer(3);
  expect(ultima().mandados).toEqual(['token', 1, 2, 3]);
  ultima().chega({ tipo: 'pronto' });
  ultima().chega({ tipo: 'comecou' });
  ultima().chega({ tipo: 'fala', texto: 'que horas são', volume: 0.1, ms: 300 });
  await vi.waitFor(() => expect(pedidos).toEqual(['que horas são']), 4000);
});

it('modelo lento não fecha a janela no meio, e o prazo só conta depois de carregar', async () => {
  vi.useFakeTimers();
  try {
    controle.alternar();
    await vi.advanceTimersByTimeAsync(10);
    ultima().abre();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(useEstado.getState().escutando).toBe(true);
    ultima().chega({ tipo: 'pronto' });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(useEstado.getState().escutando).toBe(true);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(useEstado.getState()).toMatchObject({ escutando: false, atento: false });
    expect(fechou).toBe(1);
  } finally { vi.useRealTimers(); }
});

it('se quem transcreve não carregar, fecha o microfone e explica', async () => {
  controle.alternar();
  await respiro();
  ultima().abre();
  ultima().chega({ tipo: 'erro', texto: 'As vozes ainda não foram baixadas.' });
  await respiro();
  expect(useEstado.getState()).toMatchObject({ escutando: false, atento: false, avisoVoz: 'As vozes ainda não foram baixadas.' });
  expect(fechou).toBe(1);
  controle.alternar();
  await respiro();
  ultima().close();
  await respiro();
  expect(useEstado.getState()).toMatchObject({ escutando: false, avisoVoz: 'A escuta não conseguiu começar.' });
  expect(fechou).toBe(2);
});

it('ouvindo o nome, um servidor que demora a voltar não deixa ele surdo', async () => {
  ajustar({ sempreOuvindo: true });
  await respiro();
  ultima().abre();
  ultima().chega({ tipo: 'pronto' });
  await respiro();
  vi.useFakeTimers();
  try {
    // Cai, e as duas voltas seguintes ainda encontram o servidor fora.
    for (let n = 1; n <= 3; n++) {
      ultima().close();
      await vi.advanceTimersByTimeAsync(10);
      expect(useEstado.getState().atento).toBe(false);
      await vi.advanceTimersByTimeAsync(3100);
      expect(Tomada.todas).toHaveLength(n + 1);
    }
    ultima().abre();
    ultima().chega({ tipo: 'pronto' });
    expect(useEstado.getState()).toMatchObject({ atento: true, avisoVoz: '' });
  } finally { vi.useRealTimers(); ajustar({ sempreOuvindo: false }); }
});

it('outro clique com o microfone ainda abrindo desiste', async () => {
  for (let n = 0; n < 4; n++) controle.alternar();
  await respiro();
  expect(useEstado.getState()).toMatchObject({ escutando: false, atento: false });
  expect(fechou).toBe(2);
  controle.alternar(); controle.alternar(); controle.alternar();
  await respiro();
  expect(useEstado.getState()).toMatchObject({ escutando: true, atento: true });
});

it('clicar enquanto ele responde a um pedido escrito abre o microfone de verdade', async () => {
  entregar({ tipo: 'resposta', id: 'r1', texto: 'Uma resposta comprida.' } as DoServidor);
  await respiro();
  expect(useEstado.getState().falando).toBe(true);
  controle.alternar();
  await respiro();
  expect(Tomada.todas).toHaveLength(1);
  expect(useEstado.getState()).toMatchObject({ falando: false, escutando: true, atento: true });
  acabarDeFalar();
});

it('no modo só pelo botão, o clique no microfone mutado já abre para falar', async () => {
  controle.mutar(true);
  await respiro();
  controle.desmutar();
  await respiro();
  expect(useEstado.getState().retrato!.config.voz.mutado).toBe(false);
  expect(useEstado.getState().escutando).toBe(true);
  // Pelo outro botão, que só muta e desmuta, ele não abre sozinho.
  controle.mutar(true);
  await respiro();
  controle.mutar(false);
  await respiro();
  expect(useEstado.getState()).toMatchObject({ escutando: false, atento: false });
  ajustar({ mutado: false });
});
