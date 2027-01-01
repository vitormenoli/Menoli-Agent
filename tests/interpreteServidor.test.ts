import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { InterpreteDoPc, type EscutaDoInterprete } from '../servidor/interprete';
import { Lugares } from '../servidor/lugares';
import { MODELOS } from '../servidor/voz/modelos';

const PEDACO = 16_000;
const som = (t = '') => { const b = Buffer.alloc(PEDACO); b.write(t); return b; };
const ultimo = <T,>(l: T[]): T | undefined => l.at(-1);

describe('o som no servidor', () => {
  const montar = (o: { ouvir?: EscutaDoInterprete['ouvir']; mutado?: () => boolean } = {}) => {
    const avisos: string[] = [], pedidos: string[] = [], novidades: unknown[] = [];
    let fechou = 0, sinal: AbortSignal | undefined;
    const i = new InterpreteDoPc({
      escutar: () => ({ ouvir: o.ouvir ?? (async (pcm) => { const t = Buffer.from(pcm).toString('utf8').replace(/\0/g, ''); return { falas: t ? [t] : [], parcial: '', falando: false }; }), fechar: () => { fechou++; } }),
      mutado: o.mutado ?? (() => false), quemSou: () => ({ nome: 'Menoli', grafias: [] }), mudou: () => undefined, escreveu: (c) => novidades.push(c), aviso: (t) => avisos.push(t),
      traduzir: async (_s, p, _para, s) => { pedidos.push(p); sinal = s; return 'PT\nHi.'; },
    });
    const ligar = () => { i.interprete.pedir('en'); i.comecar('en', true, 'ollama'); };
    const espera = () => new Promise((ok) => setTimeout(ok, 5));
    return { i, ligar, avisos, pedidos, novidades, espera, fechou: () => fechou, sinal: () => sinal };
  };

  it('a frase entra, a tradução sai, e as falas só vão quando mudam', async () => {
    const m = montar(); m.ligar();
    m.i.som(som('Oi, tudo bem?')); await m.espera();
    m.i.som(som()); await m.espera();
    expect(m.i.interprete.conversa().falas).toEqual([{ id: 1, lado: 'voce', original: 'Oi, tudo bem?', traducao: 'Hi.' }]);
    expect(m.novidades.some((n) => !('falas' in (n as object)))).toBe(true);
    expect(ultimo(m.novidades.filter((n) => 'falas' in (n as object)))).toMatchObject({ falas: [{ traducao: 'Hi.' }] });
  });
  it('obedece a ordem dita com o nome, e ela não é traduzida', async () => {
    const m = montar({ ouvir: async (pcm) => ({ falas: Buffer.from(pcm).toString('utf8').replace(/\0/g, '').split('|').filter(Boolean), parcial: '', falando: false }) }); m.ligar();
    m.i.som(som('Até mais, foi um prazer.|Menoli, espera um pouco.')); await m.espera();
    expect(m.i.interprete.estado().pausado).toBe(true);
    expect(m.pedidos).toHaveLength(1);
    m.i.som(som('Menoli, pode parar.')); await m.espera();
    expect(m.i.ligada).toBe(true);
    m.i.interprete.pausar(false);
    m.i.som(som('Menoli, pode parar.')); await m.espera();
    expect(m.i.ligada).toBe(false);
    expect([m.pedidos.length, m.fechou(), m.sinal()!.aborted]).toEqual([1, 1, true]);
  });
  it('no mudo nada é ouvido, e com ele não começa', async () => {
    let mudo = true;
    const ouvir = vi.fn<EscutaDoInterprete['ouvir']>(async () => ({ falas: [], parcial: '', falando: false }));
    const m = montar({ ouvir, mutado: () => mudo });
    m.i.interprete.pedir('en');
    expect(() => m.i.comecar('en', true, 'x')).toThrow(/no mudo/);
    mudo = false; m.i.comecar('en', true, 'x'); mudo = true;
    m.i.som(som('segredo')); m.i.som(som('segredo'));
    expect(ouvir).not.toHaveBeenCalled();
  });
  it('a escuta que cai encerra com o motivo, e sem som nenhum ele não fica aberto', async () => {
    const m = montar({ ouvir: async () => { throw new Error('caiu'); } }); m.ligar();
    m.i.som(som('oi')); await m.espera();
    expect([m.i.ligada, m.avisos]).toEqual([false, [expect.stringMatching(/escuta parou no meio/)]]);
    vi.useFakeTimers();
    try { const n = montar(); n.ligar(); vi.advanceTimersByTime(14_000); n.i.tique(); expect(n.i.ligada).toBe(true); vi.advanceTimersByTime(2000); n.i.tique(); expect([n.i.ligada, n.avisos[0]]).toEqual([false, expect.stringMatching(/microfone não chegou/)]); } finally { vi.useRealTimers(); }
  });
});

/** O trabalhador de mentira: o som traz o texto escrito nele, e a voz devolve o pedido que recebeu. */
const FALSO = `import { parentPort as p } from 'node:worker_threads'; p.on('message', (m) => { if (m.tipo === 'sair') process.exit(0);
  if (m.tipo === 'pedaco') { const t = Buffer.from(m.pcm).toString('utf8').replace(/\\0/g, '').trim(); p.postMessage({ tipo: 'pedaco', id: m.id, falas: t ? [{ de: 0, texto: t }] : [] }); }
  if (m.tipo === 'falar') { const b = Buffer.from(JSON.stringify(m).padEnd(400)); p.postMessage({ tipo: 'som', id: m.id, taxa: 16000, pcm: new Uint8Array(b).buffer }); } }); p.postMessage({ tipo: 'pronto' });`;

describe('no aplicativo', () => {
  let pasta = '', fechar: Array<() => unknown> = [];
  beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'menoli-interprete-')); });
  afterEach(async () => { for (const f of fechar.reverse()) await f(); fechar = []; rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const montar = async (o: { semIa?: boolean } = {}) => {
    const pedidos: string[] = [];
    const ia = createServer((q, r) => {
      if (!q.url!.startsWith('/v1/')) return void r.writeHead(404).end();
      let corpo = '';
      q.on('data', (c) => { corpo += String(c); });
      q.on('end', () => { pedidos.push(corpo); r.setHeader('content-type', 'text/event-stream'); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: /TRECHO foi dito em inglês/.test(corpo) ? 'EN\nClaro, fica na rua ao lado.' : 'PT\nWhere is the pharmacy?' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); });
    });
    await new Promise<void>((ok) => ia.listen(0, '127.0.0.1', ok));
    fechar.push(() => { ia.close(); ia.closeAllConnections(); });
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(pasta, 'vozes', m.pasta), { recursive: true }); writeFileSync(join(pasta, 'vozes', m.pasta, f), 'x'); }
    writeFileSync(join(pasta, 'falso.mjs'), FALSO);
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config.cerebro = o.semIa ? 'comandos' : 'ollama'; d.config.voz.velocidade = 1.4; d.config.provedores.ollama = { modelo: 'x', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}/v1` }; });
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], trabalhadorDeVoz: pathToFileURL(join(pasta, 'falso.mjs')), sistema: 'win32', lugares: new Lugares(pasta, [], false) });
    const porta = await app.iniciar(0);
    fechar.push(() => app.fechar());
    const abrir = async (caminho: string, token = 't') => {
      const ws = new WebSocket(`ws://127.0.0.1:${porta}${caminho}`, { origin: `http://127.0.0.1:${porta}` });
      const chegou: DoServidor[] = []; let fechou = 0;
      ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor)); ws.on('close', (c) => { fechou = c; });
      await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
      ws.send(JSON.stringify({ tipo: 'entrar', token }));
      fechar.push(() => ws.close());
      return { ws, chegou, fechou: () => fechou };
    };
    const tela = await abrir('/ws');
    return {
      pedidos, deposito, abrir, tela, mandar: (m: DoCliente) => tela.ws.send(JSON.stringify(m)),
      estado: () => ultimo(tela.chegou.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.interprete] : []))), falas: () => ultimo(tela.chegou.flatMap((m) => (m.tipo === 'interprete' && m.falas ? [m.falas] : []))),
      aviso: () => ultimo(tela.chegou.flatMap((m) => (m.tipo === 'aviso' ? [m.texto] : []))), resposta: (id: string) => ultimo(tela.chegou.flatMap((m) => (m.tipo === 'resposta' && m.id === id ? [m.texto] : []))),
      falar: async (corpo: object) => JSON.parse(Buffer.from(await (await fetch(`http://127.0.0.1:${porta}/api/falar`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}`, 'content-type': 'application/json' }, body: JSON.stringify(corpo) })).arrayBuffer()).subarray(44).toString('utf8')) as Record<string, unknown>,
    };
  };

  it('do cartão à tradução: só o clique abre o som, cada fala vai para o lado certo e nada fica no disco', async () => {
    const t = await montar();
    await vi.waitFor(() => expect(t.estado()?.etapa).toBe('parado'));
    t.mandar({ tipo: 'interprete', fazer: 'comecar', lingua: 'en', comVoz: true, para: 'ollama' });
    await vi.waitFor(() => expect(t.aviso()).toMatch(/Peça o intérprete de novo/));
    const cedo = await t.abrir('/interprete');
    await vi.waitFor(() => expect(cedo.fechou()).toBe(4403));

    t.mandar({ tipo: 'falar', id: 'a', texto: 'seja meu intérprete de inglês' });
    await vi.waitFor(() => expect(t.estado()).toMatchObject({ etapa: 'pedido', lingua: 'en' }));
    t.mandar({ tipo: 'interprete', fazer: 'comecar', lingua: 'en', comVoz: true, para: 'gemini' });
    await vi.waitFor(() => expect(t.aviso()).toMatch(/A IA mudou/));
    expect(t.estado()!.etapa).toBe('pedido');
    t.mandar({ tipo: 'interprete', fazer: 'comecar', lingua: 'en', comVoz: true, para: 'ollama' });
    await vi.waitFor(() => expect(t.estado()!.etapa).toBe('ligado'));
    const errado = await t.abrir('/interprete', 'x');
    await vi.waitFor(() => expect(errado.fechou()).toBe(4401));
    const linha = await t.abrir('/interprete');
    linha.ws.send(som('Onde fica a farmácia?')); linha.ws.send(som());
    await vi.waitFor(() => expect(t.falas()).toEqual([{ id: 1, lado: 'voce', original: 'Onde fica a farmácia?', traducao: 'Where is the pharmacy?' }]));
    linha.ws.send(som('Sure, it is on the next street.')); linha.ws.send(som());
    await vi.waitFor(() => expect(t.falas()![1]).toEqual({ id: 2, lado: 'outra', original: 'Sure, it is on the next street.', traducao: 'Claro, fica na rua ao lado.' }));
    const pedido = JSON.parse(ultimo(t.pedidos)!) as { tools?: unknown; messages: Array<{ content: string }> };
    expect(pedido.tools).toBeUndefined();
    expect(ultimo(pedido.messages)!.content).toContain('Onde fica a farmácia? = Where is the pharmacy?');

    // Com ele ligado, quem também usaria o microfone espera.
    for (const [id, texto] of [['b', 'começa a reunião'], ['c', 'liga a legenda'], ['d', 'liga o ditado']] as const) {
      t.mandar({ tipo: 'falar', id, texto });
      await vi.waitFor(() => expect(t.resposta(id), texto).toMatch(/intérprete está ligado/));
    }
    linha.ws.close();
    await vi.waitFor(() => expect(t.estado()!.etapa).toBe('parado'));
    expect(t.aviso()).toMatch(/fechou, então encerrei o intérprete/);
    expect(t.falas()).toEqual([]);
    for (const f of readdirSync(pasta, { recursive: true, withFileTypes: true })) if (f.isFile()) expect(readFileSync(join(f.parentPath, f.name), 'utf8'), f.name).not.toMatch(/pharmacy|farmácia/);
  }, 20_000);

  it('a voz fala na língua certa, sem ler número e nome em português', async () => {
    const t = await montar();
    expect(await t.falar({ texto: 'It costs 90 dollars, Menoli.', lingua: 'en' })).toMatchObject({ lingua: 'en', velocidade: 1.05, texto: expect.stringContaining('90 dollars') as string });
    const nossa = await t.falar({ texto: 'Custa R$ 90.', lingua: 'pt' });
    expect(nossa).toMatchObject({ velocidade: 1.4, texto: expect.stringMatching(/noventa|90 reais/) as string });
    expect(nossa.lingua).toBeUndefined();
  });
  it('sem IA ele diz o que falta, e a língua que ele não sabe não abre o cartão', async () => {
    const t = await montar({ semIa: true });
    t.mandar({ tipo: 'falar', id: 'a', texto: 'liga o intérprete' });
    await vi.waitFor(() => expect(t.resposta('a')).toMatch(/preciso de uma IA/));
    t.mandar({ tipo: 'configurar', config: { cerebro: 'ollama' } });
    await vi.waitFor(() => expect(t.deposito.ler().config.cerebro).toBe('ollama'));
    t.mandar({ tipo: 'falar', id: 'b', texto: 'liga o intérprete de japonês' });
    await vi.waitFor(() => expect(t.resposta('b')).toMatch(/ainda não sei ouvir e falar.*inglês, espanhol/));
    expect(t.estado()?.etapa).toBe('parado');
  });
});
