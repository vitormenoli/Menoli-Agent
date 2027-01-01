import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TODOS_DO_ESTUDIO, type Maquina, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio } from '../nucleo/atelie';
import type { Args } from '../nucleo/esquema';
import type { Atelie } from '../nucleo/ferramentas/atelie';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentaDeSom } from '../nucleo/ferramentas/som';
import { desempacotar } from '../nucleo/filmagem';
import { vozesProntas } from '../nucleo/narracao';
import { EstudioDoPc, type OpcoesDoEstudio } from '../servidor/atelie';
import type { Modelo } from '../servidor/voz/modelos';

const MOTOR = join(import.meta.dirname, 'motorFalso.mjs'), HISTORIA = 'Era uma vez um menino.\n\nEle achou uma pipa.\n\nA pipa voou longe.';
const RTX: Maquina = { placa: 'RTX 3060', placaMb: 12_288, ramMb: 32_768, processador: '' };
const motor: Modelo = { pasta: 'motor-falso', solto: true, url: '', bytes: 1, sha256: 'motor', precisa: ['sd-cli'] };
const semFim = (): AbortSignal => new AbortController().signal;

describe('a fila', () => {
  let pasta = '', e: EstudioDoPc, programas = '', env: Record<string, string> = {}, ditas: string[] = [], cena: ReturnType<typeof desempacotar> = null;
  const sozinhas: Array<[TrabalhoDoEstudio, string[], string[]]> = [], pediu: string[][] = [], andou: Array<[string, number]> = [], placa: string[] = [];
  const nova = (o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => e = new EstudioDoPc({
    pasta: () => join(pasta, 'estudio'), saida: async (tipo) => { const p = join(pasta, tipo === 'imagem' ? 'Imagens' : tipo === 'video' ? 'Vídeos' : 'Músicas'); mkdirSync(p, { recursive: true }); return p; },
    mudou: () => { const t = e?.estado().trabalhos[0]; if (t && andou.at(-1)?.[0] !== t.agora) andou.push([t.agora, t.feito]); }, salvou: () => undefined, emMp4: async () => null, descartar: async () => undefined, sozinho: (t, c, i) => { sozinhas.push([{ ...t }, c, i]); },
    pc: { programas: async () => programas, memoriaLivre: async () => '9000' }, liberar: async () => { placa.push('pegou'); }, devolver: () => { placa.push('devolveu'); }, nuvem: false, tempos: join(pasta, 'tempos.json'), medir: async () => RTX, motor, motorDeSom: null, agora: () => new Date(2027, 0, 1, 5, 30, 7), esperaDaPlaca: 5,
    modelos: (m) => m.arquivos.map((a) => ({ pasta: '', url: '', bytes: 1, sha256: a.sha256, precisa: [`modelos/${a.nome}`] })),
    abrir: (_p, a, onde) => spawn(process.execPath, [MOTOR, ...a], { cwd: onde, env: { ...process.env, MOTOR_ANOTA: join(pasta, `anota-${placa.length}.json`), ...env } }),
    narrar: { prontas: () => vozesProntas(true, new Set()), deSempre: () => 7, podeUsar: async () => true, dizer: async (t) => { ditas.push(t); placa.push('voz'); return { taxa: 24_000, pcm: new Int16Array(12_000).fill(6000) }; } },
    escreverCenas: async (partes) => { pediu.push(partes); return partes.map((_, i) => `scene ${i + 1}`); },
    filmar: async (b) => { cena = desempacotar(b); return { pronta: Buffer.from('MP4'), mini: 'mini' }; }, ...o,
  });
  const pedido = (p: Partial<PedidoDoEstudio> = {}): PedidoDoEstudio => ({ fazer: 'narracao', modelo: 'vozes', titulo: 'a pipa', descricao: HISTORIA, forma: 'em_pe', quantas: 1, filme: true, cenas: { modelo: 'klein4', estilo: 'aquarela', quantas: 3 }, ...p });
  const instalar = (...ids: ModeloDoEstudioId[]): void => {
    for (const p of ['modelos', 'motor-falso']) mkdirSync(join(pasta, 'estudio', p), { recursive: true });
    writeFileSync(join(pasta, 'estudio', 'motor-falso', 'sd-cli'), 'x');
    for (const id of ids) for (const a of TODOS_DO_ESTUDIO.find((m) => m.id === id)!.arquivos) writeFileSync(join(pasta, 'estudio', 'modelos', a.nome), 'x');
  };
  const anotados = (): Array<{ args: string[]; texto: string }> => readdirSync(pasta).filter((n) => n.startsWith('anota-')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((n) => JSON.parse(readFileSync(join(pasta, n), 'utf8')) as { args: string[]; texto: string });
  beforeEach(() => { pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'história-'))); programas = ''; env = {}; ditas = []; cena = null; for (const l of [sozinhas, pediu, andou, placa]) l.length = 0; instalar('klein4'); });
  afterEach(async () => { e.fechar(); await vi.waitFor(() => { rmSync(pasta, { recursive: true, force: true }); }); });

  it('escreve as cenas, desenha uma por parte, narra e monta, com cada imagem na hora dela', async () => {
    nova();
    const w = e.pedir(pedido());
    expect(await w.esperar(semFim(), 30_000)).toBe(true);
    expect([w.t.estado, w.t.agora, w.t.filme, w.t.cenas]).toEqual(['pronto', '', true, 3]);
    expect(pediu).toEqual([['Era uma vez um menino.', 'Ele achou uma pipa.', 'A pipa voou longe.']]);
    const a = anotados(), semente = (x: { args: string[] }): string => x.args[x.args.indexOf('-s') + 1]!;
    expect(a.map((x) => x.texto)).toEqual(['scene 1', 'scene 2', 'scene 3']);
    expect(new Set(a.map(semente)).size).toBe(1);
    // A placa é devolvida depois de cada imagem, e a voz só começa quando a última acabou.
    expect(placa).toEqual(['pegou', 'devolveu', 'pegou', 'devolveu', 'pegou', 'devolveu', 'voz', 'voz', 'voz']);
    expect(cena!.cena).toMatchObject({ forma: 'em_pe', trocas: [0, expect.closeTo(0.5 + 0.52 - 0.15, 0), expect.closeTo(2 * 1.02 - 0.15, 0)] });
    expect(cena!.fundos).toHaveLength(3);
    expect(readdirSync(join(pasta, 'Imagens'))).toHaveLength(3);
    expect([w.cenas.length, w.caminhos.map((c) => basename(c))]).toEqual([3, ['Narração 2027-01-01 05h30m07.mp4']]);
    // Do começo ao fim, o andamento é o do pedido inteiro e nunca volta.
    const nomes = andou.map(([n]) => n);
    for (const n of ['Escrevendo as cenas', 'Desenhando a cena 1 de 3', 'Desenhando a cena 3 de 3', 'Gravando a narração', 'Montando o vídeo']) expect(nomes).toContain(n);
    const feitos = andou.slice(nomes.indexOf('Desenhando a cena 1 de 3'), nomes.lastIndexOf('Montando o vídeo') + 1).map(([, f]) => f);
    expect(feitos).toEqual([...feitos].sort((x, y) => x - y));
    expect(readdirSync(join(pasta, 'estudio')).filter((n) => n.startsWith('obra-'))).toEqual([]);
    expect(e.quantoLeva('klein4')).toBeGreaterThan(0);
  });

  it('o modelo que sai do disco demora mais só na primeira cena: a conta não multiplica isso', async () => {
    const agora = vi.spyOn(Date, 'now'), passa = (min: number): void => { const t = Date.now(); agora.mockImplementation(() => t + min * 60_000); };
    const aprender = async (s: number, vezes = 1): Promise<void> => (e as unknown as { aprender(id: string, s: number, vezes: number): Promise<void> }).aprender('klein4', s, vezes);
    const sabe = (): unknown => { const { tempos, aMais, soFrios } = e.estado(); return [tempos.klein4, aMais.klein4, soFrios]; };
    try {
      nova();
      await aprender(100);
      // Uma vez só, e fria: serve para outra imagem, e não para multiplicar.
      expect([sabe(), e.quantoLeva('klein4')]).toEqual([[100, undefined, ['klein4']], 100]);
      await aprender(22);
      expect([sabe(), e.quantoLeva('klein4', 4)]).toEqual([[22, undefined, []], 88]);
      passa(21);
      // Os 78 a mais ganham uma folga: o disco nem sempre lê no mesmo tempo.
      expect([sabe(), e.quantoLeva('klein4', 4)]).toEqual([[22, 94, []], 182]);
      // Com o aplicativo aberto de novo, o modelo está frio outra vez, e ele ainda sabe.
      e.fechar();
      nova();
      await vi.waitFor(() => expect(sabe()).toEqual([22, 94, []]));
    } finally { agora.mockRestore(); }
    const levas: number[] = [], feitos: number[] = [];
    const w = e.pedir(pedido()), relogio = setInterval(() => { if (w.t.leva) levas.push(w.t.leva); feitos.push(w.t.feito); }, 5);
    await w.esperar(semFim(), 30_000);
    clearInterval(relogio);
    // 116 + 22 + 22, mais a voz e a montagem. Não 350.
    expect(levas[0]).toBeGreaterThan(159);
    expect(levas[0]).toBeLessThan(166);
    expect(feitos.slice(1, -1)).toEqual([...feitos.slice(1, -1)].sort((x, y) => x - y));
  });

  it('a cena que falha deixa a anterior no lugar; a primeira que falha para tudo', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    nova({ abrir: (_p, a, onde) => spawn(process.execPath, readFileSync(join(onde, 'descricao.txt'), 'utf8') === 'scene 2' ? ['-e', 'process.exit(3)'] : [MOTOR, ...a], { cwd: onde }) });
    const w = e.pedir(pedido());
    await w.esperar(semFim(), 30_000);
    expect([w.t.estado, w.t.agora, w.t.cenas]).toEqual(['pronto', 'A cena 2 não saiu, e a anterior ficou no lugar dela.', 2]);
    expect(cena!.cena.trocas).toHaveLength(2);
    expect(cena!.cena.trocas[1]).toBeGreaterThan(1.5);
    e.fechar();
    nova({ abrir: (_p, _a, onde) => spawn(process.execPath, ['-e', 'process.exit(3)'], { cwd: onde }) });
    ditas = [];
    const x = e.pedir(pedido());
    await x.esperar(semFim(), 30_000);
    expect([x.t.estado, ditas]).toEqual(['erro', []]);
    erro.mockRestore();
  });

  it('o jogo que abriu no meio passa na frente, e parar não deixa vídeo nem som', async () => {
    nova({ escreverCenas: async (p) => { programas = '"obs64.exe","1","Console","1","9.000 K"'; return p.map(() => 'x'); } });
    const w = e.pedir(pedido());
    await vi.waitFor(() => expect(w.t.estado).toBe('esperando'));
    expect(w.t.agora).toContain('para não travar');
    e.forcar(w.t.id);
    await vi.waitFor(() => expect(w.t.agora).toMatch(/^Desenhando a cena 2/), 15_000);
    e.parar(w.t.id);
    expect(await w.esperar(semFim(), 3000)).toBe(true);
    await new Promise((ok) => setTimeout(ok, 50));
    const tem = (p: string): number => (existsSync(join(pasta, p)) ? readdirSync(join(pasta, p)).length : 0);
    expect([w.t.estado, ditas, tem('Vídeos'), tem('Músicas')]).toEqual(['parado', [], 0, 0]);
  });

  it('sem resposta da IA, sem modelo ou comprido demais, diz por quê e não desenha nada', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    nova({ escreverCenas: async () => { throw new Error('caiu'); } });
    const w = e.pedir(pedido());
    await w.esperar(semFim(), 9000);
    expect([w.t.estado, w.t.agora, placa]).toEqual(['erro', 'A IA não respondeu na hora de escrever as cenas. Tente de novo, ou escolha você as imagens.', []]);
    expect(() => e.pedir(pedido({ cenas: { modelo: 'zimage', estilo: '' } }))).toThrow('ainda não foi baixado');
    expect(() => e.pedir(pedido({ descricao: 'Uma frase bem comum aqui. '.repeat(600) }))).toThrow('O vídeo vai até 10 minutos, e esse texto dá uns 17');
    const x = e.pedir(pedido());
    expect(e.remover('klein4')).toBe(false);
    e.parar(x.t.id);
    erro.mockRestore();
  });

  it('ninguém esperando: o vídeo chega com as cenas', async () => {
    nova();
    const w = e.pedir(pedido({ cenas: { modelo: 'klein4', estilo: '', quantas: 2 } }));
    await vi.waitFor(() => expect(sozinhas).toHaveLength(1), 20_000);
    expect(sozinhas[0]![1]).toEqual(w.caminhos);
    expect(sozinhas[0]![2]).toHaveLength(2);
  });
});

describe('a ferramenta', () => {
  const montar = (x: Partial<Atelie> = {}) => {
    const mostrou: string[] = [], pedir = vi.fn((p: PedidoDoEstudio) => ({ t: { id: 't', fazer: p.fazer, titulo: '', modelo: 'vozes', estado: 'rodando', agora: 'Desenhando a cena 1 de 6', feito: 0.1, inicio: '', vezes: 1, cenas: 6, leva: 840, imagens: [] } as TrabalhoDoEstudio, caminhos: [] as string[], cenas: [] as string[], esperar: async () => false }));
    const lixeira = vi.fn(async () => undefined), fundos = vi.fn(async () => []);
    const f = ferramentaDeSom({
      existe: true, nuvem: false, medir: async () => RTX, instalados: () => ['zimage'], preferido: () => ({ imagem: '', video: '', musica: '', efeito: '' }), usar: async () => undefined, partida: async () => ({ caminho: '' }), pedir, quantoLeva: (_id, vezes = 1) => 2 * vezes, foto: async () => null, lixeira, fundos,
      mostrar: (v) => { mostrou.push(v); }, pararTudo: () => 0, semIa: () => false, narrar: { prontas: () => vozesProntas(true, new Set()), deSempre: () => 7, ler: async () => ({ titulo: 'conto.txt', texto: HISTORIA }) }, ...x,
    });
    return { f, pedir, mostrou, lixeira, fundos, rodar: (a: Args) => f.executar({ tipo: 'narracao', video: 'em_pe', ...a }, { pedido: 'faz um vídeo contando a história da pipa', sinal: new AbortController().signal } as Contexto) };
  };
  it('pede as cenas com o estilo, e não espera o fim', async () => {
    const x = montar(), r = await x.rodar({ texto: HISTORIA, fundo: 'criar 6', descricao: 'watercolor, a boy with a red cap' });
    expect(x.pedir.mock.calls[0]![0]).toMatchObject({ filme: true, forma: 'em_pe', cenas: { modelo: 'zimage', quantas: 6, estilo: 'watercolor, a boy with a red cap' } });
    expect(x.pedir.mock.calls[0]![0]).not.toHaveProperty('fundos');
    expect(x.fundos).not.toHaveBeenCalled();
    expect(r.texto).toBe('Comecei. Desenho 6 cenas, gravo a narração, com a Voz 7, e monto o vídeo. Costuma levar 14 minutos. Aviso quando ficar pronto.');
    expect(r.paraIa).toContain('não crie as imagens por fora');
  });
  it('pronto: conta as cenas, e desfazer leva tudo', async () => {
    const x = montar();
    x.pedir.mockImplementation((p) => ({ t: { id: 't', fazer: p.fazer, titulo: '', modelo: 'vozes', estado: 'pronto', agora: '', feito: 1, inicio: '', vezes: 1, segundos: 9, filme: true, cenas: 2, imagens: [] } as TrabalhoDoEstudio, caminhos: ['/v/a.mp4'], cenas: ['/i/1.png', '/i/2.png'], esperar: async () => true }) as never);
    const r = await x.rodar({ texto: HISTORIA, fundo: 'criar' });
    expect(r.texto).toContain('As 2 cenas que eu desenhei também ficaram em Imagens.');
    expect(r.paraIa).toContain('As cenas, na ordem:\n/i/1.png\n/i/2.png');
    expect(r.rastro?.map((y) => y.caminho)).toEqual(['/v/a.mp4', '/i/1.png', '/i/2.png']);
    expect(await r.desfazer!()).toBe('Mandei o vídeo e as imagens para a Lixeira.');
    expect(x.lixeira).toHaveBeenCalledWith(['/v/a.mp4', '/i/1.png', '/i/2.png']);
  });
  it('sem modelo indica um; sem IA ou sem caber, diz; sem vídeo, não desenha', async () => {
    const semModelo = montar({ instalados: () => [] }), r = await semModelo.rodar({ texto: HISTORIA, fundo: 'criar' });
    expect(r.texto).toMatch(/Abri o Estúdio com a lista: para esta máquina eu indico o .+ GB\. Baixar é só com o seu clique\.$/);
    expect([semModelo.mostrou, semModelo.pedir.mock.calls.length]).toEqual([['modelos'], 0]);
    await expect(montar({ semIa: () => true }).rodar({ texto: HISTORIA, fundo: 'criar' })).rejects.toThrow('preciso de uma IA ligada');
    await expect(montar({ medir: async () => ({ placa: '', placaMb: 0, ramMb: 4000, processador: '' }) }).rodar({ texto: HISTORIA, fundo: 'criar' })).rejects.toThrow('não cabe');
    const som = montar();
    await som.rodar({ texto: HISTORIA, fundo: 'criar', video: '' });
    expect(som.pedir.mock.calls[0]![0]).not.toHaveProperty('cenas');
  });
  it('na nuvem, pergunta antes', async () => {
    const { f } = montar({ nuvem: true }), a = { tipo: 'narracao', texto: 'oi', video: 'em_pe', fundo: 'criar' };
    expect(await f.exigeSempre!(a, {} as never, {} as never)).toBe('Neste servidor isso demora.');
    expect(await f.exigeSempre!({ ...a, fundo: '' }, {} as never, {} as never)).toBeNull();
    expect(await f.detalhe!(a, {} as never, {} as never)).toContain('com as cenas desenhadas agora');
  });
});
