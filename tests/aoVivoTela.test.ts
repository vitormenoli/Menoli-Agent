import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { DoAoVivo } from '../nucleo/aoVivo';
import type { DoCliente } from '../nucleo/protocolo';
import type { Som } from '../src/voz/fala';

let microfone: (b: Float32Array) => void = () => undefined;
vi.mock('../src/voz/audio', () => ({
  nivel: { fala: 0 }, audio: () => ({ state: 'running' }), paraWav: () => new Blob(), DetectorDeFala: class {},
  abrirMicrofone: async (_i: string, _n: string, aoBloco: typeof microfone) => { microfone = aoBloco; return { nome: 'teste', trocado: false, temSom: true, sinalEm: Date.now(), fechar: () => undefined }; },
}));
const tocados: Array<{ som: Som; parou: boolean; acabar(): void }> = [];
vi.mock('../src/voz/fala', async (original) => ({
  ...(await original<typeof import('../src/voz/fala')>()),
  tocarSom: (som: Som, aoFim: () => void) => { const t = { som, parou: false, acabar: aoFim }; tocados.push(t); return { pausar: () => undefined, retomar: () => undefined, parar: () => { t.parou = true; aoFim(); } }; },
}));

class Tomada {
  static todas: Tomada[] = [];
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  binaryType = '';
  mandados: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) { Tomada.todas.push(this); setTimeout(() => this.onopen?.()); }
  send(m: unknown): void { this.mandados.push(m); if (this.url.endsWith('/voz') && typeof m === 'string') this.chega({ tipo: 'pronto' }); }
  close(): void { this.readyState = 3; setTimeout(() => this.onclose?.()); }
  chega(m: object): void { this.onmessage?.({ data: m instanceof ArrayBuffer ? m : JSON.stringify(m) }); }
}
const faladas: string[] = [];
Object.assign(globalThis, {
  window: globalThis, location: { origin: 'http://127.0.0.1:1' }, WebSocket: Tomada, requestAnimationFrame: () => 0,
  AudioContext: class { state = 'running'; close(): void { /* nada */ } },
  SpeechSynthesisUtterance: class { constructor(readonly text: string) {} },
  speechSynthesis: { getVoices: () => [], cancel: () => undefined, speak: (f: { text: string }) => void faladas.push(f.text) },
});

const { definirEnvio, useEstado } = await import('../src/estado');
const { entregar } = await import('../src/ligacao');
const { ControleDeVoz } = await import('../src/voz/controle');

let pedidos: string[] = [];
let controle: InstanceType<typeof ControleDeVoz>;
const ajustar = (voz: object) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz }) } }));
const escuta = () => Tomada.todas.findLast((t) => t.url.endsWith('/voz') && t.readyState === 1)!;
const vivas = () => Tomada.todas.filter((t) => t.url.endsWith('/ao-vivo'));
const falar = (texto: string) => escuta().chega({ tipo: 'fala', texto, volume: 0.1, ms: 900 });
const respiro = (ms = 10) => new Promise((ok) => setTimeout(ok, ms));
async function chamar(texto = 'Menoli, me conta uma piada.'): Promise<{ t: Tomada; diz(m: DoAoVivo): void }> {
  const antes = vivas().length;
  falar(texto);
  await vi.waitFor(() => expect(vivas()).toHaveLength(antes + 1), 5000);
  const t = vivas().at(-1)!;
  await respiro();
  return { t, diz: (m) => t.chega(m) };
}
const pronto: DoAoVivo = { tipo: 'pronto', hoje: 60, limite: 1800 };

beforeAll(async () => {
  controle = new ControleDeVoz('t');
  await respiro();
  const config = juntarConfig(configPadrao(), { voz: { ouvir: 'embutido', falar: 'navegador', sempreOuvindo: true, paciencia: 'rapida', aoVivo: true } });
  useEstado.setState({ retrato: { config, vozes: { instaladas: true }, semCensura: { estado: 'desligado' } } as never });
  await vi.waitFor(() => expect(useEstado.getState().atento).toBe(true));
});
beforeEach(async () => {
  controle.encerrarAoVivo();
  definirEnvio((m: DoCliente) => { if (m.tipo === 'falar') pedidos.push(m.texto); });
  ajustar({ mutado: false, aoVivo: true, semNome: false, falar: 'navegador' });
  await respiro();
  // Só para o teste: esquece a folga depois de uma falha.
  Object.assign(controle, { semAoVivoAte: 0, avisouFalha: false });
  useEstado.setState({ falas: [], recados: [] });
  pedidos = []; faladas.length = 0; tocados.length = 0;
}, 10_000);

it('o nome abre, o microfone muda de destino, e o texto dos dois lados aparece', async () => {
  const { t, diz } = await chamar();
  expect(JSON.parse(String(t.mandados[0]))).toEqual({ tipo: 'entrar', token: 't', texto: 'me conta uma piada.' });
  const daqui = escuta().mandados.length;
  microfone(new Float32Array([0.5]));
  expect(t.mandados.at(-1)).toBeInstanceOf(ArrayBuffer);
  expect(escuta().mandados).toHaveLength(daqui);
  diz(pronto);
  expect(useEstado.getState().aoVivo).toMatchObject({ hoje: 60, limite: 1800 });
  diz({ tipo: 'ouviu', texto: 'me conta' }); diz({ tipo: 'ouviu', texto: ' uma piada' }); diz({ tipo: 'falou', texto: 'Lá vai.' }); diz({ tipo: 'turno' });
  expect(useEstado.getState().falas.map((f) => [f.de, f.texto])).toEqual([['voce', 'me conta uma piada'], ['assistente', 'Lá vai.']]);
  diz({ tipo: 'fim', falhou: false });
  expect(useEstado.getState()).toMatchObject({ aoVivo: null, atento: true, escutando: false });
  expect(pedidos).toEqual([]);
  microfone(new Float32Array([0.5]));
  expect(escuta().mandados).toHaveLength(daqui + 1);
});
it('sem o nome não abre, nem com "atender sem eu falar o nome"', async () => {
  const antes = vivas().length;
  ajustar({ semNome: true });
  falar('Acho que vai chover hoje de tarde.');
  await vi.waitFor(() => expect(pedidos).toHaveLength(1), 5000);
  expect(vivas()).toHaveLength(antes);
});
it('comando simples segue por aqui', async () => {
  const { diz } = await chamar('Menoli, volume quarenta por cento.');
  diz({ tipo: 'local' });
  expect(pedidos).toEqual(['volume quarenta por cento.']);
});
it('na falha, o pedido segue pela voz deste PC, avisa uma vez e descansa', async () => {
  const { diz } = await chamar();
  diz({ tipo: 'fim', falhou: true, texto: 'O limite acabou.' });
  expect(pedidos).toEqual(['me conta uma piada.']);
  expect(useEstado.getState().recados.map((r) => r.texto)).toEqual(['O limite acabou. Continuo com a voz deste PC.']);
  const n = vivas().length;
  falar('Menoli, me conta outra piada.');
  await vi.waitFor(() => expect(pedidos).toHaveLength(2), 5000);
  expect(vivas()).toHaveLength(n);
  expect(useEstado.getState().recados).toHaveLength(1);
});
it('se ele já tinha começado a fazer algo, a queda não repete o pedido', async () => {
  const { t, diz } = await chamar();
  diz(pronto); diz({ tipo: 'agindo' });
  t.close();
  await respiro();
  expect(useEstado.getState().aoVivo).toBeNull();
  expect(pedidos).toEqual([]);
});
it('mutar, desligar a opção e o botão fecham na hora', async () => {
  for (const fechar of [() => controle.mutar(true), () => ajustar({ aoVivo: false }), () => controle.alternar()]) {
    const { t, diz } = await chamar();
    diz(pronto);
    fechar();
    expect(t.readyState).toBe(3);
    expect(useEstado.getState().aoVivo).toBeNull();
    ajustar({ mutado: true }); await respiro();
    ajustar({ mutado: false, aoVivo: true });
    await vi.waitFor(() => expect(useEstado.getState().atento).toBe(true));
  }
}, 15_000);
it('toca o som que chega, para quando a pessoa interrompe, e fica calado no "só texto"', async () => {
  const { t, diz } = await chamar();
  diz(pronto);
  const som = () => t.chega(new Int16Array([100, 200]).buffer);
  som(); diz({ tipo: 'turno' });
  expect(tocados[0]!.som.completo).toBe(true);
  som();
  expect(tocados).toHaveLength(1);
  expect(tocados[0]!.som).toMatchObject({ n: 4, completo: false });
  expect(useEstado.getState().falando).toBe(true);
  diz({ tipo: 'interrompeu' });
  expect(tocados[0]!.parou).toBe(true);
  expect(useEstado.getState().falando).toBe(false);
  ajustar({ falar: 'desligado' });
  som();
  expect(tocados).toHaveLength(1);
});
it('aviso falado espera a conversa acabar', async () => {
  const { diz } = await chamar();
  diz(pronto);
  faladas.length = 0;
  entregar({ tipo: 'aviso', titulo: 'Lembrete', texto: 'Beber água.', tom: 'info', falar: true });
  await respiro();
  expect(faladas).toEqual([]);
  diz({ tipo: 'fim', falhou: false });
  await vi.waitFor(() => expect(faladas.join(' ')).toContain('Beber água'));
});
