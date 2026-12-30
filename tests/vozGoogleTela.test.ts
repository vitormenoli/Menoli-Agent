import { beforeEach, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';

vi.mock('../src/voz/audio', () => ({ nivel: { fala: 0 }, audio: () => ({}) }));
const doSistema: string[] = [];
Object.assign(globalThis, {
  window: globalThis,
  SpeechSynthesisUtterance: class { onend: (() => void) | null = null; constructor(readonly text: string) {} },
  speechSynthesis: { getVoices: () => [], cancel: () => undefined, speak: (f: { text: string; onend: (() => void) | null }) => { doSistema.push(f.text); setTimeout(() => f.onend?.()); } },
});
const { Falante } = await import('../src/voz/fala');

const cfg = juntarConfig(configPadrao(), { voz: { falar: 'google' } }).voz;
let pedidos: string[] = [];
let reserva: object;
let soltar: Array<() => void> = [];
let erros: string[] = [];
beforeEach(() => {
  pedidos = []; soltar = []; erros = []; doSistema.length = 0; reserva = { reserva: 'navegador' };
  vi.stubGlobal('fetch', async (_u: string, o: { body: string }) => {
    pedidos.push((JSON.parse(o.body) as { texto: string }).texto);
    await new Promise<void>((ok) => soltar.push(ok));
    return new Response(JSON.stringify({ erro: 'Falhou.', ...reserva }), { status: 503 });
  });
});
const falante = () => new Falante({ cfg: () => cfg, token: 't', aoMudar: () => undefined, aoErro: (t) => erros.push(t) });
const frases = ['Esta é a primeira frase. ', 'Esta é a segunda frase. ', 'Esta é a terceira frase. ', 'E esta é a quarta frase.'];

it('nada se perde, e as frases que esperam vão juntas para gastar menos da cota', async () => {
  const f = falante();
  for (const t of frases) f.adicionar(t);
  f.terminar();
  await vi.waitFor(() => { soltar.splice(0).forEach((x) => x()); expect(doSistema.join(' ')).toContain('quarta'); });
  expect(pedidos.length).toBeLessThan(frases.length);
  for (const n of ['primeira', 'segunda', 'terceira', 'quarta']) expect(pedidos.join(' ').split(n)).toHaveLength(2);
  expect(doSistema).toEqual(pedidos);
  expect(erros).toEqual([]);
});

it('outra falha não vira voz do sistema: mostra o erro', async () => {
  reserva = {};
  falante().falar('Uma frase qualquer aqui.');
  await vi.waitFor(() => { soltar.splice(0).forEach((x) => x()); expect(erros).toEqual(['Falhou.']); });
  expect(doSistema).toEqual([]);
});
