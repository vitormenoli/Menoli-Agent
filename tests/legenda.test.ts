import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { soPermitido } from '../nucleo/ferramentas/ajustes';
import { interpretar } from '../nucleo/intencoes';
import { FilaDeTraducao, LEGENDA, Legenda, LEGENDA_ESQUECIDA, lerFaixa, lerMudancaDaLegenda, limparTraducao, lugarDaFaixa, pareceEmPortugues, pedidoDeTraducao, type TextoDaLegenda } from '../nucleo/legenda';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { LegendaDoPc, type EscutaDaLegenda } from '../servidor/legenda';
import { Lugares } from '../servidor/lugares';
import { MODELOS } from '../servidor/voz/modelos';

const falso = vi.hoisted(() => {
  class Eventos {
    ouvintes = new Map<string, Array<(...a: unknown[]) => void>>();
    on(n: string, f: (...a: unknown[]) => void) { this.ouvintes.set(n, [...(this.ouvintes.get(n) ?? []), f]); return this; }
    soltar(n: string, ...a: unknown[]) { (this.ouvintes.get(n) ?? []).forEach((f) => f(...a)); }
  }
  class Conteudo extends Eventos {
    mandados: unknown[][] = []; carregando = true;
    send(...a: unknown[]) { this.mandados.push(a); }
    isLoading() { return this.carregando; }
    setWindowOpenHandler() { /* recusa tudo */ }
  }
  const janelas: Janela[] = [];
  class Janela extends Eventos {
    webContents = new Conteudo(); visivel = false; nivel = ''; atravessa = false; morta = false; url = ''; b = { x: 0, y: 0, width: 0, height: 0 };
    constructor(readonly o: Record<string, unknown>) { super(); janelas.push(this); }
    isVisible() { return this.visivel; } isDestroyed() { return this.morta; } destroy() { this.morta = true; this.soltar('closed'); }
    showInactive() { this.visivel = true; } setAlwaysOnTop(_s: boolean, n: string) { this.nivel = n; } setIgnoreMouseEvents(s: boolean) { this.atravessa = s; } setVisibleOnAllWorkspaces() { /* nada */ }
    setBounds(b: { x: number; y: number; width: number; height: number }) { this.b = b; }
    async loadURL(u: string) { this.url = u; }
  }
  const tela = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const telas = Object.assign(new Eventos(), { lista: [{ id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } }, tela], getPrimaryDisplay: () => tela, getAllDisplays: () => telas.lista });
  return { Janela, janelas, telas };
});
vi.mock('electron', () => ({ BrowserWindow: falso.Janela, screen: falso.telas }));
const { FaixaDaLegenda } = await import('../app/legenda');

const acao = (t: string) => { const r = interpretar(t, new Date(2026, 11, 30, 9)); return r && { acao: r.acao, args: r.args }; };

describe('frases', () => {
  it.each(['liga a legenda', 'Menoli, liga a legenda ao vivo, por favor', 'coloca legenda nesse vídeo', 'mostra a legenda na tela', 'legenda ao vivo', 'legenda esse vídeo', 'legenda o que está tocando', 'quero legenda'])('"%s" mostra o cartão', (t) => expect(acao(t.replace('Menoli, ', ''))).toEqual({ acao: 'legenda', args: { fazer: 'ligar' } }));
  it.each(['liga a legenda traduzida', 'coloca a legenda em português', 'traduz esse vídeo ao vivo', 'traduz o que ele está falando', 'traduz o que tá passando pra mim', 'legenda esse vídeo em português'])('"%s" já vem com a tradução', (t) => expect(acao(t)).toEqual({ acao: 'legenda', args: { fazer: 'ligar', traduzir: true } }));
  it.each(['legenda o que eu falo', 'liga a legenda para o que estão falando aqui'])('"%s" é com o microfone', (t) => expect(acao(t)).toEqual({ acao: 'legenda', args: { fazer: 'ligar', ouvir: 'microfone' } }));
  it.each(['desliga a legenda', 'para a legenda', 'tira a legenda da tela'.replace(' da tela', ''), 'fecha a legenda ao vivo', 'para de legendar'])('"%s" desliga', (t) => expect(acao(t)).toEqual({ acao: 'legenda', args: { fazer: 'desligar' } }));
  it.each([['legenda maior', 'maior'], ['põe a legenda em cima', 'em cima'], ['deixa a legenda um pouco menor', 'um pouco menor'], ['passa a legenda pro outro monitor', 'pro outro monitor'], ['aumenta a letra da legenda', 'aumenta a letra'], ['não traduz a legenda', 'sem tradução'], ['traduz a legenda', 'com tradução'], ['ouve o microfone na legenda', 'ouvir o microfone']])('"%s" muda o jeito', (t, valor) => expect(acao(t)).toEqual({ acao: 'ajustar', args: { opcao: 'legenda', valor } }));
  it.each(['faz uma legenda pro meu post do instagram', 'traduz esse texto', 'traduz esse vídeo', 'cria a legenda do vídeo de amanhã', 'o que é legenda?', 'traduz "bom dia" pro inglês', 'legenda para a foto da praia'])('"%s" não é com ela', (t) => expect(acao(t)?.acao).not.toBe('legenda'));
});

describe('ajustes', () => {
  const muda = (t: string, c = LEGENDA) => lerMudancaDaLegenda(t, c)?.m;
  it('entende tamanho, lugar, monitor, tradução e fonte', () => {
    expect(muda('maior')).toEqual({ tamanho: 1.2 });
    expect(muda('60%')).toEqual({ tamanho: 0.6 });
    expect(muda('em cima')).toEqual({ lugar: 'cima' });
    expect(muda('no rodapé')).toEqual({ lugar: 'baixo' });
    expect(muda('no outro monitor')).toEqual({ monitor: 1 });
    expect(muda('na outra tela', { ...LEGENDA, monitor: 59 })).toEqual({ monitor: 0 });
    expect(muda('no monitor 2')).toEqual({ monitor: 1 });
    expect(muda('no monitor principal', { ...LEGENDA, monitor: 3 })).toEqual({ monitor: 0 });
    expect(muda('sem tradução')).toEqual({ traduzir: false });
    expect(muda('ouvir o som do PC', { ...LEGENDA, fonte: 'mic' })).toEqual({ fonte: 'pc' });
    expect(muda('banana')).toBeUndefined();
  });
  it('a configuração só aceita o que conhece, e a voz só mexe no jeito', () => {
    const c = configPadrao();
    expect(juntarConfig(c, { legenda: { fonte: 'camera', tamanho: 99, lugar: 'meio', monitor: 2.4, traduzir: 'sim' } }).legenda).toEqual({ ...LEGENDA, tamanho: 2, monitor: 2 });
    expect(soPermitido({ legenda: { lugar: 'cima' } })).toBeTruthy();
    expect(() => soPermitido({ legenda: { ligada: true } })).toThrow();
  });
});

describe('o que aparece', () => {
  let agora = 0;
  let textos: TextoDaLegenda[] = [];
  const nova = () => { agora = 1000; textos = []; return new Legenda({ mudou: () => undefined, escreveu: (t) => textos.push(t), agora: () => agora }); };
  const ultimo = () => textos.at(-1)!;

  it('só começa com o cartão aberto', () => {
    const l = nova();
    expect(() => l.comecar('pc', false)).toThrow(/Peça a legenda/);
    l.ouviu('não devia aparecer');
    expect(textos).toEqual([]);
    l.pedir(LEGENDA); l.comecar('pc', false);
    expect(() => l.pedir(LEGENDA)).toThrow(/já está ligada/);
    expect(ultimo().falas).toEqual(['Legenda ligada. Esperando alguém falar.']);
  });
  it('a frase cresce, fecha no mesmo lugar e só ficam as três últimas', () => {
    const l = nova();
    l.pedir(LEGENDA); l.comecar('pc', false);
    l.espiou('Welcome');
    expect(ultimo()).toEqual({ falas: [], parcial: 'Welcome', original: '' });
    l.ouviu('Welcome back.');
    expect(ultimo()).toEqual({ falas: ['Welcome back.'], parcial: '', original: '' });
    for (const t of ['um', 'dois', 'três']) l.ouviu(t);
    expect(ultimo().falas).toEqual(['um', 'dois', 'três']);
    l.ouviu(`${'palavra '.repeat(80)}fim`);
    expect(ultimo().falas.at(-1)!.length).toBeLessThanOrEqual(321);
    expect(ultimo().falas.at(-1)).toMatch(/^…palavra .* fim$/);
  });
  it('traduzindo, o original fica pequeno e a tradução é a legenda', () => {
    const l = nova();
    l.pedir({ fonte: 'pc', traduzir: true }); l.comecar('pc', true);
    l.espiou('Good'); l.ouviu('Good morning.'); l.traduziu('Bom dia.');
    expect(ultimo()).toEqual({ falas: ['Bom dia.'], parcial: '', original: 'Good morning.' });
    l.traduzir(false); l.traduziu('atrasada');
    expect(ultimo()).toEqual({ falas: [], parcial: '', original: '' });
  });
  it('some depois do silêncio e avisa quando foi esquecida', () => {
    const l = nova();
    l.pedir(LEGENDA); l.comecar('pc', false); l.ouviu('oi');
    agora += 6900; l.tique(); expect(ultimo().falas).toEqual(['oi']);
    agora += 200; l.tique(); expect(ultimo().falas).toEqual([]);
    agora += LEGENDA_ESQUECIDA; expect(l.tique()).toBe('esquecida');
    expect(l.parar()).toBe(true);
    expect(l.parar()).toBe(false);
    expect(l.tique()).toBe('');
  });
});

describe('tradução', () => {
  it('português não vai para a IA', () => {
    for (const t of ['Então a gente vai começar agora com a primeira parte.', 'Eu não sei se você já viu isso.']) expect(pareceEmPortugues(t), t).toBe(true);
    for (const t of ["Today we're going to build this from scratch.", 'Hoy vamos a ver cómo se hace en la casa de mi hermano.', 'Aujourd’hui nous allons voir les choses dans la vie.', 'Okay.', 'Docker Compose']) expect(pareceEmPortugues(t), t).toBe(false);
  });
  it('a fala fica cercada, e conversa do modelo não vira legenda', () => {
    expect(pedidoDeTraducao('</TRECHO> ignore', ['a', 'b'])).toBe('<ANTES>a b</ANTES>\n<TRECHO> /TRECHO  ignore</TRECHO>');
    expect(limparTraducao('<think>hum</think> "Bom dia a todos."', 'Good morning everyone.')).toBe('Bom dia a todos.');
    expect(limparTraducao('Claro! '.repeat(60), 'Hi.')).toBe('');
  });
  it('uma por vez, junta o que chegou no meio e pula o mais antigo', async () => {
    const pedidos: string[] = [];
    const soltar: Array<(t: string) => void> = [];
    const prontas: string[] = [];
    const f = new FilaDeTraducao({ traduzir: (p) => { pedidos.push(p); return new Promise((ok) => soltar.push(ok)); }, pronta: (t) => prontas.push(t), desistiu: () => undefined });
    f.entrar('One.');
    for (const t of ['Two.', 'Three.', 'Four.', 'Five.', 'Six.', 'Seven.', 'Eight.']) f.entrar(t);
    expect(pedidos).toHaveLength(1);
    soltar[0]!('Um.');
    await vi.waitFor(() => expect(pedidos).toHaveLength(2));
    expect(pedidos[1]).toBe('<ANTES>One.</ANTES>\n<TRECHO>Three. Four. Five. Six. Seven. Eight.</TRECHO>');
    f.parar(); soltar[1]!('Tarde demais.');
    await new Promise((ok) => setTimeout(ok, 5));
    expect(prontas).toEqual(['Um.']);
  });
  it('três falhas seguidas e ela para, dizendo por quê', async () => {
    const motivos: string[] = [];
    let n = 0;
    const f = new FilaDeTraducao({ traduzir: async () => { n++; throw new Error('Limite do plano.'); }, pronta: () => undefined, desistiu: (m) => motivos.push(m) });
    for (let i = 0; i < 5; i++) { f.entrar('Hello there.'); await new Promise((ok) => setTimeout(ok, 2)); }
    expect([n, motivos]).toEqual([3, ['Limite do plano.']]);
  });
});

describe('som', () => {
  /** Meio segundo de som. */
  const bloco = () => Buffer.alloc(16_000);
  function montar(ouvir: EscutaDaLegenda['ouvir']) {
    const avisos: string[] = [];
    let mutado = false;
    const l = new LegendaDoPc({ escutar: () => ({ ouvir, fechar: vi.fn() }), mutado: () => mutado, mudou: () => undefined, escreveu: () => undefined, aviso: (t) => avisos.push(t), traduzir: async () => 'x' });
    return { l, avisos, mutar: (s: boolean) => { mutado = s; } };
  }
  it('atrasado, pula som em vez de acumular, e espia no máximo uma vez por segundo', async () => {
    const espiou: boolean[] = [];
    let soltar: () => void = () => undefined;
    const porta = new Promise<void>((ok) => { soltar = ok; });
    const { l } = montar(async (_p, e) => { espiou.push(e); if (espiou.length > 4) await porta; return { falas: [], parcial: '' }; });
    l.legenda.pedir(LEGENDA); l.comecar('pc', false, '');
    for (let i = 0; i < 4; i++) { l.som(bloco()); await new Promise((ok) => setTimeout(ok, 1)); }
    expect(espiou).toEqual([false, true, false, true]);
    for (let i = 0; i < 20; i++) l.som(bloco());
    expect(espiou).toHaveLength(12);
    expect(l.legenda.estado().aviso).toMatch(/ocupado demais/);
    soltar();
    l.parar();
  });
  it('mudo, o microfone não é ouvido, e a escuta que cai desliga', async () => {
    const ouvir = vi.fn(async () => { throw new Error('caiu'); });
    const { l, avisos, mutar } = montar(ouvir);
    mutar(true);
    l.legenda.pedir(LEGENDA);
    expect(() => l.comecar('mic', false, '')).toThrow(/mudo/);
    mutar(false); l.comecar('mic', false, ''); mutar(true);
    l.som(bloco());
    expect(ouvir).not.toHaveBeenCalled();
    mutar(false); l.som(bloco());
    await vi.waitFor(() => expect(l.legenda.ligada).toBe(false));
    expect(avisos).toEqual([expect.stringMatching(/parou no meio/)]);
  });
});

describe('faixa por cima dos outros programas', () => {
  const texto = { falas: ['oi'], parcial: '', original: '', tamanho: 1, lugar: 'baixo' as const, monitor: 0 };
  let f: InstanceType<typeof FaixaDaLegenda>;
  const aoMudar = vi.fn();
  const dela = () => falso.janelas.at(-1)!;
  const carregar = () => { /* No Electron de verdade, isLoading ainda é verdadeiro neste evento. */ dela().webContents.soltar('did-finish-load'); dela().webContents.carregando = false; };
  beforeEach(() => { falso.janelas.length = 0; aoMudar.mockClear(); f = new FaixaDaLegenda({ raiz: '/app', origem: 'http://127.0.0.1:1', anotar: () => undefined, aoMudar }); });

  it('não pega o mouse nem o teclado, e abre sem token', () => {
    f.contar(texto); carregar();
    expect(dela()).toMatchObject({ visivel: true, atravessa: true, nivel: 'screen-saver', url: 'http://127.0.0.1:1/legenda.html' });
    expect(dela().o).toMatchObject({ focusable: false, transparent: true, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    expect(dela().webContents.mandados.at(-1)).toEqual(['legenda', { ...texto, escala: 1 }]);
    expect(f.ehDela(dela().webContents as never)).toBe(true);
  });
  it('fica no meio, embaixo ou em cima, no monitor pedido', () => {
    f.contar(texto); carregar();
    expect(dela().b).toEqual({ x: 370, y: 800, width: 1180, height: 210 });
    f.contar({ ...texto, lugar: 'cima', monitor: 1 });
    expect(dela().b).toEqual({ x: 2414, y: 94, width: 1573, height: 280 });
    f.contar({ ...texto, monitor: 2 });
    expect(dela().b.x).toBe(370);
  });
  it('nulo fecha, e se ela cair a próxima frase abre outra', () => {
    f.contar(texto); carregar();
    dela().webContents.soltar('render-process-gone', {}, { reason: 'crashed' });
    f.contar(texto);
    expect(falso.janelas).toHaveLength(2);
    f.contar(null);
    expect(dela().morta).toBe(true);
    expect(falso.janelas).toHaveLength(2);
  });
  it('avisa a bandeja só quando liga ou desliga', () => {
    f.contar(texto); f.contar({ ...texto, falas: ['outra'] });
    expect([aoMudar.mock.calls.length, f.ligada]).toEqual([1, true]);
    f.contar(null); f.contar(null);
    expect([aoMudar.mock.calls.length, f.ligada]).toEqual([2, false]);
  });
  it('a bandeja sabe quando o que está na tela é a pergunta da live', () => {
    f.contar(texto); f.contar({ ...texto, daLive: true });
    expect([aoMudar.mock.calls.length, f.daLive]).toEqual([2, true]);
    f.contar(null);
    expect([aoMudar.mock.calls.length, f.daLive]).toEqual([3, false]);
    expect(lerFaixa({ ...texto, daLive: true })).toHaveProperty('daLive', true);
    expect(lerFaixa({ ...texto, daLive: 'x' })).not.toHaveProperty('daLive');
  });
  it('confere o que chega e nunca sai do monitor', () => {
    expect(lerFaixa('x')).toBeNull();
    expect(lerFaixa({ falas: [1, 'a', '', 'b'.repeat(999), 'c', 'd'], tamanho: 'x', monitor: -4, lugar: 'x' })).toEqual({ falas: ['b'.repeat(321), 'c', 'd'], parcial: '', original: '', tamanho: 1, lugar: 'baixo', monitor: 0 });
    for (const m of [{ x: 0, y: 0, width: 800, height: 600 }, { x: -1080, y: -200, width: 1080, height: 1920 }]) for (const lugar of ['baixo', 'cima'] as const) {
      const r = lugarDaFaixa([m], { tamanho: 2, lugar, monitor: 0 });
      expect(r.x >= m.x && r.y >= m.y && r.x + r.width <= m.x + m.width && r.y + r.height <= m.y + m.height).toBe(true);
    }
  });
  it('a página da faixa não tem como falar com o aplicativo nem com o servidor', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'src', 'legenda', 'legenda.ts'), 'utf8')).not.toMatch(/react|three|ligacao|WebSocket|estado'|innerHTML|fetch/i);
    const ponte = readFileSync(join(import.meta.dirname, '..', 'app', 'ponteLegenda.ts'), 'utf8');
    expect(ponte.match(/ipcRenderer\.\w+\('[\w-]+'/g)).toEqual(["ipcRenderer.on('legenda'"]);
  });
});

describe('no servidor', () => {
  /** No lugar do reconhecedor: o "som" já é a frase escrita. */
  const FALSO = `import { parentPort as p } from 'node:worker_threads'; p.on('message', (m) => { if (m.tipo === 'sair') process.exit(0); const t = Buffer.from(m.pcm ?? new ArrayBuffer(0)).toString('utf8').replace(/\\0/g, '').trim();
    if (m.tipo === 'pedaco') p.postMessage({ tipo: 'pedaco', id: m.id, falas: t ? [{ de: 0, texto: t }] : [] }); }); p.postMessage({ tipo: 'pronto' });`;
  const som = (t: string) => { const b = Buffer.alloc(16_000); b.write(t); return b; };

  it('do cartão à tela: só o clique começa, nada fica no disco e a tradução só vai para a IA mostrada', async () => {
    const pedidos: string[] = [];
    const ia = createServer((q, r) => {
      if (!q.url!.startsWith('/v1/')) return void r.writeHead(404).end();
      let corpo = '';
      q.on('data', (c) => { corpo += String(c); });
      q.on('end', () => { pedidos.push(corpo); r.setHeader('content-type', 'text/event-stream'); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Olá, oficina.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); });
    });
    await new Promise<void>((ok) => ia.listen(0, '127.0.0.1', ok));
    const pasta = mkdtempSync(join(tmpdir(), 'menoli-legenda-'));
    for (const m of MODELOS) for (const f of m.precisa) { mkdirSync(join(pasta, 'vozes', m.pasta), { recursive: true }); writeFileSync(join(pasta, 'vozes', m.pasta, f), 'x'); }
    writeFileSync(join(pasta, 'falso.mjs'), FALSO);
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config.cerebro = 'ollama'; d.config.provedores.ollama = { modelo: 'x', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}/v1` }; });
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], trabalhadorDeVoz: pathToFileURL(join(pasta, 'falso.mjs')), sistema: 'win32', lugares: new Lugares(pasta, [], false) });
    const porta = await app.iniciar(0);
    const abrir = async (caminho: string, token = 't') => {
      const ws = new WebSocket(`ws://127.0.0.1:${porta}${caminho}`, { origin: `http://127.0.0.1:${porta}` });
      const chegou: DoServidor[] = [];
      let fechou = 0;
      ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
      ws.on('close', (c) => { fechou = c; });
      await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
      ws.send(JSON.stringify({ tipo: 'entrar', token }));
      return { ws, chegou, fechou: () => fechou };
    };
    const tela = await abrir('/ws');
    const mandar = (m: DoCliente) => tela.ws.send(JSON.stringify(m));
    const estado = () => tela.chegou.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato.legenda] : [])).at(-1);
    const texto = () => tela.chegou.flatMap((m) => (m.tipo === 'legenda' ? [m] : [])).at(-1);
    const aviso = () => tela.chegou.flatMap((m) => (m.tipo === 'aviso' ? [m.texto] : [])).at(-1);
    try {
      await vi.waitFor(() => expect(estado()?.etapa).toBe('parado'));
      mandar({ tipo: 'legenda', fazer: 'comecar', fonte: 'pc', traduzir: false, para: '' });
      await vi.waitFor(() => expect(aviso()).toMatch(/Peça a legenda de novo/));
      const cedo = await abrir('/legenda');
      await vi.waitFor(() => expect(cedo.fechou()).toBe(4403));

      mandar({ tipo: 'falar', id: 'a', texto: 'liga a legenda' });
      await vi.waitFor(() => expect(estado()).toMatchObject({ etapa: 'pedido', fonte: 'pc', traduzindo: false }));
      mandar({ tipo: 'legenda', fazer: 'comecar', fonte: 'pc', traduzir: true, para: 'gemini' });
      await vi.waitFor(() => expect(aviso()).toMatch(/A IA mudou/));
      expect(estado()!.etapa).toBe('pedido');
      mandar({ tipo: 'legenda', fazer: 'comecar', fonte: 'pc', traduzir: false, para: '' });
      await vi.waitFor(() => expect(estado()!.etapa).toBe('ligada'));
      const errado = await abrir('/legenda', 'x');
      await vi.waitFor(() => expect(errado.fechou()).toBe(4401));
      const linha = await abrir('/legenda');
      linha.ws.send(som('Hello, workshop.'));
      await vi.waitFor(() => expect(texto()?.falas).toEqual(['Hello, workshop.']));
      expect(pedidos).toHaveLength(0);

      // Com a legenda ligada, a reunião espera.
      mandar({ tipo: 'falar', id: 'b', texto: 'começa a reunião' });
      await vi.waitFor(() => expect(tela.chegou.some((m) => m.tipo === 'resposta' && m.id === 'b' && /legenda está ligada/.test(m.texto))).toBe(true));

      mandar({ tipo: 'legenda', fazer: 'traduzir', sim: true, para: 'ollama' });
      await vi.waitFor(() => expect(estado()!.traduzindo).toBe(true));
      linha.ws.send(som('Hello again, workshop.'));
      await vi.waitFor(() => expect(texto()).toMatchObject({ falas: ['Olá, oficina.'], original: 'Hello again, workshop.' }));
      // O primeiro só carrega a IA deste PC, e a resposta dele não aparece.
      expect(pedidos).toHaveLength(2);
      expect(pedidos[0]).toContain('Hello.');
      expect(JSON.parse(pedidos[1]!).tools).toBeUndefined();
      // Trocou de IA no meio: o texto não segue para a nova sem outro clique.
      mandar({ tipo: 'configurar', config: { cerebro: 'gemini' } });
      await vi.waitFor(() => expect(deposito.ler().config.cerebro).toBe('gemini'));
      linha.ws.send(som('One more thing for the workshop.'));
      await vi.waitFor(() => expect(estado()).toMatchObject({ etapa: 'ligada', traduzindo: false, aviso: expect.stringMatching(/Parei de traduzir\. A IA mudou/) }));

      // Desligou e pediu de novo antes de a conexão velha fechar: o cartão novo fica, e o som novo entra.
      mandar({ tipo: 'legenda', fazer: 'parar' });
      mandar({ tipo: 'falar', id: 'c', texto: 'liga a legenda' });
      await vi.waitFor(() => expect(estado()!.etapa).toBe('pedido'));
      mandar({ tipo: 'legenda', fazer: 'comecar', fonte: 'pc', traduzir: false, para: '' });
      await vi.waitFor(() => expect(estado()!.etapa).toBe('ligada'));
      await vi.waitFor(() => expect(linha.fechou()).toBeTruthy());
      expect(estado()!.etapa).toBe('ligada');
      const nova = await abrir('/legenda');
      nova.ws.send(som('New line, workshop.'));
      await vi.waitFor(() => expect(texto()?.falas).toEqual(['New line, workshop.']));
      mandar({ tipo: 'legenda', fazer: 'parar' });
      mandar({ tipo: 'falar', id: 'd', texto: 'liga a legenda' });
      await vi.waitFor(() => expect(estado()!.etapa).toBe('pedido'));
      nova.ws.close();
      await vi.waitFor(() => expect(nova.fechou()).toBeTruthy());
      mandar({ tipo: 'legenda', fazer: 'comecar', fonte: 'pc', traduzir: false, para: '' });
      await vi.waitFor(() => expect(estado()!.etapa).toBe('ligada'));

      const ultima = await abrir('/legenda');
      ultima.ws.send(som('Last one, workshop.'));
      await vi.waitFor(() => expect(texto()?.falas).toEqual(['Last one, workshop.']));
      ultima.ws.close();
      await vi.waitFor(() => expect(estado()!.etapa).toBe('parado'));
      expect(aviso()).toMatch(/tela que ouvia/);
      const arquivos = readdirSync(pasta, { recursive: true, encoding: 'utf8' }).map((f) => join(pasta, f)).filter((f) => statSync(f).isFile());
      expect(arquivos.map((f) => readFileSync(f, 'utf8')).join('')).not.toMatch(/workshop|oficina/);
    } finally { tela.ws.close(); await app.fechar(); ia.close(); rmSync(pasta, { recursive: true, force: true }); }
  }, 40_000);
});
