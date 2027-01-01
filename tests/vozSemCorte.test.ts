import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigVoz } from '../nucleo/tipos';
import { Falante } from '../src/voz/fala';
import { configPadrao } from '../nucleo/config';
import { TOM, vozLeveParecida } from '../nucleo/vozes';
import { esquecerEsperas, oQueFalta } from '../src/voz/reserva';

const TAXA = 1000;
/** Pedaço de som que a voz manda: quando chega, em ms depois do pedido, e quantos segundos traz. */
type Pedaco = readonly [chega: number, segundos: number];

let tocados: Array<[de: number, ate: number]>;
let ganhos: number[];
let pedidos: Array<{ texto: string; em: number; voz?: string; largou?: true }>;
let semLeve: boolean;
let trocas: number;
let roteiro: (n: number) => Pedaco[];
const agora = () => performance.now() / 1000;

class SomFalso {
  state = 'running';
  destination = {};
  get currentTime() { return agora(); }
  createAnalyser() { return { fftSize: 0, connect: () => undefined, disconnect: () => undefined, getFloatTimeDomainData: () => undefined }; }
  createGain() {
    const gain = { value: 1, cancelScheduledValues: () => undefined, setTargetAtTime: (v: number) => { ganhos.push(v); } };
    return { gain, connect: (x: unknown) => x, disconnect: () => undefined };
  }
  async decodeAudioData(b: ArrayBuffer) { return { sampleRate: TAXA, getChannelData: () => new Float32Array(b.byteLength / 2).fill(0.1) }; }
  createBuffer(_: number, n: number, taxa: number) { return { n, taxa, copyToChannel: () => undefined }; }
  createBufferSource() {
    let relogio: ReturnType<typeof setTimeout>;
    let trecho: [number, number];
    const f = {
      buffer: null as { n: number; taxa: number } | null, onended: null as (() => void) | null, connect: () => undefined,
      start(em: number) { trecho = [em, em + f.buffer!.n / f.buffer!.taxa]; tocados.push(trecho); relogio = setTimeout(() => f.onended?.(), Math.ceil((trecho[1] - agora()) * 1000)); },
      stop() { clearTimeout(relogio); if (trecho[0] >= agora()) tocados = tocados.filter((t) => t !== trecho); else trecho[1] = Math.min(trecho[1], agora()); },
    };
    return f;
  }
}

/** Os silêncios no meio do que tocou, em segundos. */
const buracos = (): number[] => tocados.slice(1).map(([de], i) => de - tocados[i]![1]).filter((x) => x > 0.03).map((x) => Math.round(x * 100) / 100);
const novo = (voz: Partial<ConfigVoz> = {}) => {
  const c = { ...configPadrao().voz, falar: 'embutido' as const, vozEmbutida: 11, tom: 0, volume: 1, ...voz };
  const erros: string[] = [];
  const f = new Falante({ cfg: () => c, token: 't', aoMudar: () => undefined, aoErro: (e) => erros.push(e), aoTrocar: () => { trocas++; } });
  return { f, erros };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  tocados = []; ganhos = []; pedidos = []; semLeve = false; trocas = 0;
  esquecerEsperas();
  vi.stubGlobal('AudioContext', SomFalso);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('fetch', async (_: string, o: { body: string; signal?: AbortSignal }) => {
    const { texto, voz } = JSON.parse(o.body) as { texto: string; voz?: string };
    const p: (typeof pedidos)[number] = { texto, em: agora(), ...(voz ? { voz } : {}) };
    pedidos.push(p);
    o.signal?.addEventListener('abort', () => { p.largou = true; });
    if (voz) {
      // A voz leve sai do processador, inteira.
      await new Promise((ok) => setTimeout(ok, 250));
      return semLeve ? new Response('{"erro":"Faltam as vozes."}', { status: 503 }) : new Response(new Uint8Array(Math.round(texto.length / 14 * TAXA) * 2), { headers: { 'content-type': 'audio/wav' } });
    }
    const pedacos = roteiro(pedidos.length - 1);
    const inicio = performance.now();
    await new Promise((ok) => setTimeout(ok, pedacos[0]![0]));
    return new Response(new ReadableStream<Uint8Array>({
      async start(c) {
        for (const [em, s] of pedacos) {
          const falta = inicio + em - performance.now();
          if (falta > 0) await new Promise((ok) => setTimeout(ok, falta));
          if (p.largou) return c.error(new DOMException('Largou.', 'AbortError'));
          c.enqueue(new Uint8Array(Math.round(s * TAXA) * 2).fill(1));
        }
        c.close();
      },
    }), { headers: { 'x-taxa': String(TAXA) } });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const LONGA = 'Eu olhei a pasta inteira e achei três arquivos que ainda usam o endereço antigo do servidor.';
/** Pedaços de 0,4 s que levam `cada` ms para ficar prontos. */
const pedacos = (n: number, cada: number): Pedaco[] => Array.from({ length: n }, (_, i) => [300 + i * cada, 0.4] as const);

/** O que a voz de estúdio manda no PC com uma RTX 3060: pedaços que crescem, a `ritmo` segundos de som por segundo. */
const deVerdade = (total: number, ritmo: number): Pedaco[] => {
  const r: Pedaco[] = [];
  let em = 180, feito = 0;
  for (let p = 0.08; feito < total; p = Math.min(0.96, p * 2)) { if (feito) em += p / ritmo * 1000; r.push([em, p]); feito += p; }
  return r;
};

describe('a voz não corta no meio da frase', () => {
  it.each([1, 1.05, 1.4, 1.8])('com os tempos medidos na placa e a velocidade %s, não tem buraco nem na primeira frase', async (velocidade) => {
    roteiro = () => deVerdade(11, 2.2);
    const { f } = novo({ velocidade });
    for (let i = 0; i < 3; i++) {
      tocados = [];
      const em = agora();
      f.falar(LONGA);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(buracos()).toEqual([]);
      expect(tocados[0]![0] - em).toBeLessThan(0.5);
    }
  });
  it('com outro programa na placa, uma pausa no máximo, mesmo com a fala acelerada', async () => {
    roteiro = () => deVerdade(6, 0.81);
    const { f } = novo({ velocidade: 1.4 });
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(buracos().length).toBeLessThanOrEqual(1);
    tocados = [];
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(buracos()).toEqual([]);
  });
  it('com a placa folgada, começa logo e toca sem buraco', async () => {
    roteiro = () => pedacos(12, 200);
    novo().f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(buracos()).toEqual([]);
    expect(tocados[0]![0]).toBeLessThan(0.5);
  });
  it('com a placa disputada, uma parada só, e as frases seguintes já esperam o bastante', async () => {
    // 0,4 s de som a cada 0,5 s: a voz sai mais devagar do que toca.
    roteiro = () => pedacos(16, 500);
    const { f } = novo();
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(buracos().length).toBeLessThanOrEqual(1);
    expect(Math.max(0, ...buracos())).toBeLessThan(0.5);
    for (let i = 0; i < 2; i++) {
      tocados = [];
      f.falar(LONGA);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(tocados.length).toBeGreaterThan(0);
      expect(buracos()).toEqual([]);
    }
  });
  it('um engasgo solto vira uma pausa, não uma fila de cortes', async () => {
    roteiro = () => [[300, 0.4], [1500, 0.4], [1900, 0.4], [2300, 0.4], [2700, 0.4], [3100, 0.4]];
    novo().f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(buracos()).toHaveLength(1);
  });
  it('quando a placa volta ao normal, a espera some', async () => {
    roteiro = () => pedacos(12, 500);
    const { f } = novo();
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(20_000);
    roteiro = () => pedacos(12, 150);
    for (let i = 0; i < 4; i++) { f.falar(LONGA); await vi.advanceTimersByTimeAsync(20_000); }
    tocados = [];
    const em = agora();
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(tocados[0]![0] - em).toBeLessThan(0.4);
  });
  it('a frase seguinte só é pedida quando a atual ficou pronta, para não dividirem a placa', async () => {
    roteiro = () => pedacos(10, 200);
    novo().f.falar(`${LONGA} Você quer que eu troque os três agora?`);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1]!.em - pedidos[0]!.em).toBeGreaterThanOrEqual(2.1);
    expect(buracos()).toEqual([]);
  });
  it('se a voz para no meio, avisa em vez de esperar para sempre', async () => {
    roteiro = () => [[300, 0.05]];
    const { f } = novo();
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(3000);
    expect(tocados).toHaveLength(1);
    expect(f.falando).toBe(false);
  });
});

describe('a placa de vídeo ocupada por outro programa', () => {
  const ESTUDIO = { vozEmbutida: 20, velocidade: 1.4 };
  /** O maior silêncio desde o pedido, contando o que vem antes do primeiro som. */
  const silencio = (desde: number) => Math.max(tocados[0]![0] - desde, ...buracos(), 0);
  const ouviu = (i = 0) => pedidos.slice(i).map((p) => p.voz ?? 'estudio');

  it('a voz leve assume antes do primeiro corte e fala a resposta inteira', async () => {
    roteiro = () => deVerdade(5, 0.4);
    const { f, erros } = novo(ESTUDIO);
    const em = agora();
    f.falar(`${LONGA} Troquei os três e rodei os testes de novo. Passou tudo, e nada mais usa o endereço velho.`);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(ouviu()).toEqual(['estudio', '7', '7', '7']);
    expect(pedidos[0]!.largou).toBe(true);
    expect(pedidos[1]!.texto).toBe(LONGA);
    expect(silencio(em)).toBeLessThan(2.5);
    expect(buracos().filter((x) => x > 0.35)).toEqual([]);
    expect([trocas, erros, f.falando]).toEqual([1, [], false]);
  });
  it.each([0.25, 0.35, 0.5, 0.7, 0.9])('a %s do tempo real, ninguém fica mais de 2,5 s no silêncio', async (ritmo) => {
    roteiro = () => deVerdade(6, ritmo);
    const { f } = novo(ESTUDIO);
    for (let i = 0; i < 3; i++) {
      tocados = [];
      const em = agora();
      f.falar(LONGA);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(silencio(em)).toBeLessThan(2.5);
      expect(buracos().length).toBeLessThanOrEqual(1);
    }
  });
  it('se a placa some no meio da frase, continua de onde parou, sem repetir tudo', async () => {
    roteiro = () => [...deVerdade(3, 2.2), [30_000, 1]];
    const { f } = novo({ vozEmbutida: 20 });
    f.falar('Eu olhei a pasta inteira, achei três arquivos com o endereço antigo, troquei os três e rodei os testes.');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(pedidos[1]!.voz).toBe('7');
    expect(pedidos[1]!.texto.length).toBeLessThan(90);
    expect('Eu olhei a pasta inteira, achei três arquivos com o endereço antigo, troquei os três e rodei os testes.').toContain(pedidos[1]!.texto);
    expect(Math.max(...buracos())).toBeLessThan(2.5);
    expect(f.falando).toBe(false);
  });
  it('a voz de estúdio volta quando a placa libera, e o aviso sai uma vez só', async () => {
    roteiro = () => deVerdade(6, 0.4);
    const { f } = novo(ESTUDIO);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(15_000);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(20_000);
    expect(ouviu()).toEqual(['estudio', '7', '7']);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(40_000);
    expect(ouviu(3)).toEqual(['estudio', '7']);
    roteiro = () => deVerdade(6, 2.2);
    await vi.advanceTimersByTimeAsync(30_000);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(15_000);
    expect(ouviu(5)).toEqual(['estudio']);
    expect(trocas).toBe(1);
  });
  it('o primeiro som que não chega também passa para a voz leve', async () => {
    roteiro = () => [[60_000, 1]];
    const { f } = novo(ESTUDIO);
    const em = agora();
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(15_000);
    expect(ouviu()).toEqual(['estudio', '7']);
    expect(silencio(em)).toBeLessThan(4);
  });
  it('sem a voz leve, fala a de estúdio com pausas curtas em vez de ficar mudo', async () => {
    semLeve = true;
    roteiro = () => deVerdade(5, 0.5);
    const { f, erros } = novo(ESTUDIO);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(40_000);
    expect(ouviu()).toEqual(['estudio', '7', 'estudio']);
    expect(Math.max(...buracos())).toBeLessThan(2.3);
    expect(tocados.reduce((s, [a, b]) => s + b - a, 0)).toBeGreaterThan(4.5);
    f.falar(LONGA); await vi.advanceTimersByTimeAsync(40_000);
    expect(ouviu(3)).toEqual(['estudio']);
    expect(erros).toEqual([]);
  });
  it('calar no meio da troca não deixa a voz leve começar depois', async () => {
    roteiro = () => deVerdade(6, 0.3);
    const { f } = novo(ESTUDIO);
    f.falar(LONGA);
    while (pedidos.length < 2) await vi.advanceTimersByTimeAsync(50);
    f.calar();
    const n = tocados.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect([tocados.length, f.falando]).toEqual([n, false]);
  });
});

describe('a voz que assume e de onde ela continua', () => {
  it('homem por homem, mulher por mulher', () => {
    expect([20, 11, 15, 26].map(vozLeveParecida)).toEqual([7, 7, 7, 7]);
    for (const id of [12, 13, 21, 24]) expect(TOM[vozLeveParecida(id)]).toBeGreaterThan(180);
  });
  it('volta para a última vírgula ou para umas palavras antes', () => {
    const t = 'Primeiro eu abri o projeto, depois rodei os testes e vi que dois deles estavam quebrados desde ontem';
    expect(oQueFalta(t, 0)).toBe(t); expect(oQueFalta(t, 0.1)).toBe(t);
    expect(oQueFalta(t, 0.5)).toBe('depois rodei os testes e vi que dois deles estavam quebrados desde ontem');
    expect(oQueFalta(t, 0.95)).toBe('deles estavam quebrados desde ontem');
  });
});

describe('barulho enquanto ele fala', () => {
  it('abaixa a voz na hora e só pausa se o som continuar', async () => {
    roteiro = () => pedacos(12, 100);
    const { f } = novo();
    f.falar(LONGA);
    await vi.advanceTimersByTimeAsync(1500);
    f.abaixar();
    expect(ganhos.at(-1)).toBeLessThan(0.5);
    expect(f.emPausa).toBe(false);
    f.retomar();
    expect(ganhos.at(-1)).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(buracos()).toEqual([]);
  });
});
