import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { EstadoDoEstudio, PedidoDaTela, TrabalhoDoEstudio } from '../nucleo/atelie';
import { juntarConfig } from '../nucleo/config';
import type { Conversao, PedidoDeConversao } from '../nucleo/conversao';
import { ferramentaDeConversao } from '../nucleo/ferramentas/conversao';
import type { Contexto } from '../nucleo/ferramentas/registro';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { EstudioDoPc, type OpcoesDoEstudio } from '../servidor/atelie';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares, type Acesso } from '../servidor/lugares';
import { MidiaDoPc, type Destino, type OpcoesDeMidia } from '../servidor/midia';
import { VideosDoPc } from '../servidor/videos';

const novaPasta = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), 'converter-')));
const semFim = (): AbortSignal => new AbortController().signal;
const visto = (v: object = {}): object => ({ duracao: 90, largura: 640, altura: 360, de: 0, ate: 0, imagens: [], falas: [], semSom: '', ...v });

describe('o arquivo novo chega da janela em pedaços', () => {
  let casa = '', midia: MidiaDoPc, destino: Destino & { arquivo: Awaited<ReturnType<typeof open>> }, vezes: string[] = [], mais: string[] = [], tamanhos: number[] | undefined, atender: (id: string, vez: number) => Promise<void> = async () => undefined;
  const c: Conversao = { para: 'mp4', ateMb: 20 }, rodar = (sinal = semFim(), andou: (f: number) => void = () => undefined) => midia.converter(['live.mkv', ...mais].map((n) => join(casa, n)), c, destino, sinal, andou);
  const saiu = (): string => readFileSync(join(casa, 'novo'), 'utf8');
  beforeEach(async () => {
    casa = novaPasta(); vezes = []; mais = [];
    writeFileSync(join(casa, 'live.mkv'), 'o original');
    destino = { arquivo: await open(join(casa, 'novo'), 'wx+'), teto: 50 };
    midia = new MidiaDoPc({
      lugares: new Lugares(casa, [], false), temTela: () => true, chaveDoGoogle: () => undefined, modeloDoGoogle: () => '', pastaDasVozes: () => casa, transcrever: () => { throw new Error('não'); },
      // Duas janelas abertas: quem já tentou não tenta de novo.
      pedirATela: (m, foram) => { if (m.tipo !== 'abrir_midia') return true; if ((foram?.size ?? 0) >= 2) return false; foram?.add({}); expect(m.converter).toEqual(c); vezes.push(m.id); tamanhos = m.mais; void atender(m.id, vezes.length); return true; },
    } as OpcoesDeMidia, 300);
  });
  afterEach(async () => { midia.fechar(); await destino.arquivo.close(); rmSync(casa, { recursive: true, force: true }); });

  it('cada um no lugar dele, mesmo fora de ordem, e o original não muda', async () => {
    const andou: number[] = [];
    atender = async (id) => { expect(await midia.guardarPedaco(id, 4, Buffer.from('FIM'))).toBe(true); midia.andou(id, 0.5); expect(await midia.guardarPedaco(id, 0, Buffer.from('meio'))).toBe(true); expect(midia.fecharPedacos(id, 7)).toBe(true); expect(await midia.guardarPedaco(id, 7, Buffer.from('x'))).toBe(false); midia.receber(id, visto({ nota: 'Som em Opus.' })); };
    expect(await rodar(semFim(), (f) => andou.push(f))).toMatchObject({ duracao: 90, largura: 640, nota: 'Som em Opus.' });
    expect([saiu(), destino.inteiro, andou, readFileSync(join(casa, 'live.mkv'), 'utf8')]).toEqual(['meioFIM', 7, [0.5], 'o original']);
    expect(await midia.guardarPedaco(vezes[0]!, 0, Buffer.from('tarde'))).toBe(false);
  });
  it('com mais de um, a janela sabe o tamanho de cada um e lê o que pedir', async () => {
    mais = ['meio.webm', 'fim.mp4'];
    writeFileSync(join(casa, 'meio.webm'), 'o do meio'); writeFileSync(join(casa, 'fim.mp4'), 'fim');
    const lidos: unknown[] = [];
    atender = async (id) => {
      for (const qual of [0, 1, 2, 3]) {
        const partes: Buffer[] = [], res = { writeHead: () => res, write: (b: Buffer) => { partes.push(b); return true; }, end: (b?: Buffer) => { if (b) partes.push(b); fim(); return res; }, destroy: () => fim(), destroyed: false, once: () => res, on: () => res };
        let fim = (): void => undefined;
        const acabou = new Promise<void>((ok) => { fim = ok; }), tem = midia.servir(id, { method: 'GET', headers: {} } as never, res as never, {}, qual);
        if (tem) await acabou;
        lidos.push(tem && Buffer.concat(partes).toString());
      }
      await midia.guardarPedaco(id, 0, Buffer.from('tudo')); midia.fecharPedacos(id, 4); midia.receber(id, visto());
    };
    await rodar();
    expect([tamanhos, lidos, saiu()]).toEqual([[9, 3], ['o original', 'o do meio', 'fim', false], 'tudo']);
    expect(midia.servir(vezes[0]!, { method: 'GET', headers: {} } as never, {} as never, {}, 1)).toBe(false);
  });
  it('um deles sumiu: não começa', async () => {
    mais = ['nada.mp4'];
    await expect(rodar()).rejects.toThrow();
    expect(vezes).toEqual([]);
  });
  it('a janela que some no meio passa a vez, e o que ela mandou some', async () => {
    atender = async (id, vez) => { await midia.guardarPedaco(id, 0, Buffer.from(vez === 1 ? 'pedaço da primeira' : 'certo')); if (vez === 2) { midia.fecharPedacos(id, 5); midia.receber(id, visto()); } };
    await rodar();
    expect([vezes.length, saiu()]).toEqual([2, 'certo']);
  });
  it('faltou um pedaço: não vale', async () => {
    atender = async (id) => { await midia.guardarPedaco(id, 0, Buffer.from('abc')); expect(midia.fecharPedacos(id, 9)).toBe(false); expect(midia.fecharPedacos(id, NaN)).toBe(false); midia.receber(id, visto()); };
    await expect(rodar()).rejects.toThrow('não chegou inteiro');
  });
  it('não passa do teto, nem escreve fora do arquivo', async () => {
    const foi: unknown[] = [];
    atender = async (id) => { foi.push(await midia.guardarPedaco(id, 48, Buffer.from('abc')).catch((e: Error) => e.message), await midia.guardarPedaco(id, -1, Buffer.from('a')), await midia.guardarPedaco(id, NaN, Buffer.from('a')), await midia.guardarPedaco(id, 1.5, Buffer.from('a')), await midia.guardarPedaco('outro', 0, Buffer.from('a'))); midia.receber(id, { erro: 'parei' }); };
    await rodar().catch(() => undefined);
    expect(foi.slice(0, 5)).toEqual(['O arquivo novo passou do tamanho esperado.', false, false, false, false]);
  });
  it('parar solta a janela na hora', async () => {
    const corte = new AbortController();
    atender = async (id) => { await midia.guardarPedaco(id, 0, Buffer.from('abc')); corte.abort(); };
    await expect(rodar(corte.signal)).rejects.toThrow();
    expect(await midia.guardarPedaco(vezes[0]!, 3, Buffer.from('d'))).toBe(false);
  });
});

describe('converter no Estúdio', () => {
  let pasta = '', e: EstudioDoPc, programas = '', pedidos: Conversao[] = [];
  const avisos: string[] = [];
  const nova = (converter: OpcoesDoEstudio['converter'], o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => e = new EstudioDoPc({
    pasta: () => join(pasta, 'estudio'), saida: async (t: string) => { const p = join(pasta, t); mkdirSync(p, { recursive: true }); return p; }, mudou: () => undefined, salvou: () => undefined, emMp4: async () => null, descartar: async () => undefined, sozinho: (t: TrabalhoDoEstudio) => { avisos.push(t.estado); },
    pc: { programas: async () => programas, memoriaLivre: async () => '9000' }, liberar: async () => undefined, nuvem: false, tempos: join(pasta, 'tempos.json'), medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }), motor: null, motorDeSom: null, esperaDaPlaca: 5,
    videos: async () => [], ...(converter ? { converter } : {}), ...o,
  } as OpcoesDoEstudio);
  const faz = (dados = 'novo', nota = ''): NonNullable<OpcoesDoEstudio['converter']> => async (_c, como, d, _s, andou) => { pedidos.push(como); andou(0.5); await d.arquivo.write(Buffer.from(dados), 0, dados.length, 0); d.ate = d.inteiro = dados.length; return visto({ nota }) as never; };
  const pedir = (c: Partial<PedidoDeConversao> = {}) => e.pedir({ fazer: 'converter', modelo: 'conversor', titulo: 'Converter', descricao: '', forma: 'deitada', quantas: 1, conversao: { caminho: join(pasta, 'live.mkv'), nome: 'live.mkv', para: 'mp4', ...c } });
  const pronto = async (c: Partial<PedidoDeConversao> = {}) => { const w = pedir(c); await w.esperar(semFim(), 9000); return w; };
  const tem = (onde: string): string[] => (existsSync(join(pasta, onde)) ? readdirSync(join(pasta, onde)).sort() : []);
  beforeEach(() => { pasta = novaPasta(); programas = ''; pedidos = []; avisos.length = 0; writeFileSync(join(pasta, 'live.mkv'), 'x'.repeat(100)); vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { e.fechar(); rmSync(pasta, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it('sai com outro nome, na pasta certa, sem passar por cima de nada', async () => {
    nova(faz('novo', 'O som saiu em Opus.'));
    const w = await pronto({ ateMb: 20 });
    expect([w.t.estado, w.t.agora, w.t.feito]).toEqual(['pronto', 'O som saiu em Opus.', 1]);
    expect(pedidos).toEqual([{ para: 'mp4', ateMb: 20 }]);
    expect(w.t.convertido).toEqual({ nome: 'live - menor.mp4', para: 'mp4', antes: 100, depois: 4, dura: 90, largura: 640, altura: 360, nota: 'O som saiu em Opus.' });
    expect((await pronto({ ateMb: 20 })).t.convertido!.nome).toBe('live - menor (2).mp4');
    await pronto({ para: 'mp3' }); await pronto({ para: 'gif', de: 1, ate: 3 });
    expect([tem('video'), tem('som'), tem('imagem')]).toEqual([['live - menor (2).mp4', 'live - menor.mp4'], ['live.mp3'], ['live - trecho.gif']]);
    expect(readFileSync(join(pasta, 'live.mkv'), 'utf8')).toBe('x'.repeat(100));
  });
  it.each<[string, OpcoesDoEstudio['converter'], string]>([
    ['sem janela', async () => null, 'preciso da janela do Menoli aberta'],
    ['deu errado no meio', async (_c, _p, d) => { await d.arquivo.write(Buffer.from('abc')); throw new Error('codec'); }, ''],
  ])('%s: não sobra arquivo pela metade', async (_, converter, frase) => {
    nova(converter);
    const w = await pronto();
    expect(w.t.estado).toBe('erro');
    expect(w.t.agora).toContain(frase);
    expect(tem('video')).toEqual([]);
  });
  it('juntar: um nome só, conta todos, e diz qual sumiu', async () => {
    let caminhos: readonly string[] = [];
    nova(async (cs, ...resto) => { caminhos = cs; return faz()!(cs, ...resto); });
    writeFileSync(join(pasta, 'fim.mp4'), 'y'.repeat(50));
    const mais = [{ caminho: join(pasta, 'fim.mp4'), nome: 'fim.mp4' }], w = await pronto({ mais });
    expect(w.t.convertido).toMatchObject({ nome: 'live - junto.mp4', antes: 150, juntou: 2 });
    expect([caminhos, pedidos]).toEqual([[join(pasta, 'live.mkv'), join(pasta, 'fim.mp4')], [{ para: 'mp4' }]]);
    expect((await pronto({ mais: [{ caminho: join(pasta, 'nada.mp4'), nome: 'nada.mp4' }] })).t).toMatchObject({ estado: 'erro', agora: 'O nada.mp4 não está mais lá.' });
    // Refaz a imagem de todos: com o OBS gravando, espera.
    programas = '"obs64.exe","1","Console","1","9.000 K"';
    const espera = pedir({ mais });
    await vi.waitFor(() => expect(espera.t.estado).toBe('esperando'));
  });
  it('o arquivo sumiu', async () => {
    nova(faz());
    expect((await pronto({ caminho: join(pasta, 'nada.mkv') })).t).toMatchObject({ estado: 'erro', agora: 'Esse arquivo não está mais lá.' });
  });
  it('parar apaga o pedaço e não cria nada', async () => {
    nova(async (_c, _p, d, sinal) => { await d.arquivo.write(Buffer.from('abc')); return new Promise((_ok, nao) => sinal.addEventListener('abort', () => nao(new DOMException('x', 'AbortError')))); });
    const w = pedir();
    await vi.waitFor(() => expect(tem('video')).toHaveLength(1));
    expect(tem('video')[0]).toMatch(/^live\.[0-9a-f]{8}\.parcial$/);
    e.parar(w.t.id);
    await w.esperar(semFim(), 5000);
    expect(w.t.estado).toBe('parado');
    await vi.waitFor(() => expect(tem('video')).toEqual([]));
  });
  it('com o OBS gravando, só trocar o formato não espera; diminuir espera', async () => {
    programas = '"obs64.exe","1","Console","1","9.000 K"';
    nova(faz());
    expect((await pronto()).t.estado).toBe('pronto');
    const w = pedir({ ateMb: 20 });
    await vi.waitFor(() => expect(w.t.estado).toBe('esperando'));
    expect(pedidos).toHaveLength(1);
  });
  it('sem quem converta, diz na hora', () => { nova(undefined); expect(() => pedir()).toThrow('não consigo converter'); });
});

describe('o último vídeo é o original', () => {
  let casa = '';
  const acesso = { autonomo: 'tudo' } as unknown as Acesso;
  const guardar = (nome: string, minutos: number): void => { const p = join(casa, nome); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'x'); const d = new Date(2027, 0, 1, 12, minutos); utimesSync(p, d, d); };
  beforeEach(() => { casa = novaPasta(); });
  afterEach(() => { rmSync(casa, { recursive: true, force: true }); });
  it('e não o que acabou de sair menor', async () => {
    const pasta = process.platform === 'darwin' ? 'Movies' : 'Videos', videos = new VideosDoPc(new Lugares(casa, [], false));
    guardar(join(pasta, 'live.mp4'), 1); guardar(join(pasta, 'Menoli', 'live - menor.mp4'), 2); guardar(join(pasta, 'Menoli', 'live - trecho - sem som (2).mp4'), 3);
    expect(await videos.achar('último vídeo', acesso)).toBe(join(casa, pasta, 'live.mp4'));
    expect(await videos.achar('live - menor.mp4', acesso)).toBe(join(casa, pasta, 'Menoli', 'live - menor.mp4'));
    guardar(join(pasta, 'parte 2.mkv'), 5); guardar(join(pasta, 'Menoli', 'live - junto.mp4'), 6); guardar(join(pasta, 'parte 3.mp4'), 7); guardar(join('Downloads', 'fala.mp3'), 8);
    expect((await videos.ultimos(2, false, acesso)).map((c) => c.slice(casa.length + 1))).toEqual([join(pasta, 'parte 2.mkv'), join(pasta, 'parte 3.mp4')]);
    expect([(await videos.ultimos(9, false, acesso)).length, (await videos.ultimos(9, true, acesso)).length]).toEqual([3, 1]);
    guardar(join(pasta, 'velho.avi'), 4);
    await expect(videos.achar(join(casa, pasta, 'velho.avi'), acesso)).rejects.toThrow('AVI é um formato que eu não consigo abrir. Eu abro MP4');
  });
});

describe('a ferramenta', () => {
  const ctx = { sinal: semFim(), origem: 'ia' } as unknown as Contexto;
  const montar = (t: Partial<TrabalhoDoEstudio> = {}, acabou = true) => {
    const feito = { estado: 'pronto', agora: '', feito: 1, imagens: [], convertido: { nome: 'live - menor.mp4', para: 'mp4', antes: 90e6, depois: 18e6, dura: 62, largura: 1280, altura: 720, nota: '' }, ...t };
    const pedir = vi.fn((p: { titulo: string; conversao?: PedidoDeConversao }) => { void p; return { t: feito, caminhos: ['/v/live - menor.mp4'], esperar: async () => acabou }; }), lixeira = vi.fn(async () => undefined);
    const f = ferramentaDeConversao({ pedir, foto: async () => ({ nome: 'live', mini: 'm' }), lixeira } as never, { achar: async (d) => ({ caminho: `/v/${d}`, nome: d }), ultimos: async (n, som) => ['1', '2', '3'].slice(0, n).map((x) => ({ caminho: `/v/${x}`, nome: `${x}.${som ? 'mp3' : 'mp4'}` })) });
    return { pedir, lixeira, f, rodar: async (a: Record<string, unknown>) => f.executar({ arquivo: 'live.mkv', ...a } as never, ctx) };
  };
  it('junta o que foi pedido, conta o resultado e desfaz pela Lixeira', async () => {
    const m = montar(), r = await m.rodar({ tamanho: 'discord', altura: '720p', trecho: '0:10 a 0:30', sem_som: true });
    expect(m.pedir.mock.calls[0]![0]).toMatchObject({ titulo: 'Deixar live.mkv com até 20 MB, em MP4, em 720p, sem som, de 0:10 a 0:30', conversao: { caminho: '/v/live.mkv', nome: 'live.mkv', para: 'mp4', ateMb: 20, altura: 720, semSom: true, de: 10, ate: 30 } });
    expect(r.texto).toBe('**live - menor.mp4**: 17 MB, 1280x720, 1:02. O original tem 86 MB e continua igual. Está na pasta Menoli, dentro de Vídeos.');
    expect(r).toMatchObject({ fala: 'live - menor.mp4 ficou pronto.', rastro: [{ fez: 'criou', caminho: '/v/live - menor.mp4' }], fotos: [{ nome: 'live' }] });
    expect(await r.desfazer!()).toContain('Lixeira');
    expect(m.lixeira).toHaveBeenCalledWith(['/v/live - menor.mp4']);
  });
  it('junta os que foram ditos, na ordem, ou os últimos', async () => {
    const m = montar({ convertido: { nome: 'live - junto.mp4', para: 'mp4', antes: 9, depois: 9, dura: 9, largura: 640, altura: 360, juntou: 3, nota: '' } }), r = await m.rodar({ juntar: 'meio.webm; fim.mp4' });
    expect(m.pedir.mock.calls[0]![0]).toMatchObject({ titulo: 'Juntar 3 vídeos, a partir de live.mkv', conversao: { nome: 'live.mkv', para: 'mp4', mais: [{ caminho: '/v/meio.webm', nome: 'meio.webm' }, { caminho: '/v/fim.mp4', nome: 'fim.mp4' }] } });
    expect(r.texto).toContain('Juntei 3, e eles continuam iguais.');
    await m.rodar({ arquivo: 'os últimos 2 áudios' });
    expect(m.pedir.mock.calls[1]![0]).toMatchObject({ titulo: 'Juntar 1.mp3 e 2.mp3', conversao: { caminho: '/v/1', para: 'mp3', mais: [{ nome: '2.mp3' }] } });
    expect([m.f.detalhe!({ arquivo: 'a.mp4', juntar: 'b.mp4' } as never, {} as never), m.f.detalhe!({ arquivo: 'últimos 2 vídeos' } as never, {} as never)]).toEqual(['Juntar a.mp4 e b.mp4', 'Juntar últimos 2 vídeos']);
    await expect(m.rodar({ arquivo: 'últimos 5 vídeos' })).rejects.toThrow('Só achei 3');
    await expect(m.rodar({ juntar: 'fala.mp3' })).rejects.toThrow('Junte só vídeos, ou só áudios.');
    expect((await montar({ estado: 'rodando' }, false).rodar({ juntar: 'b.mp4' })).texto).toBe('Estou juntando os 2. Aviso quando ficar pronto.');
  });
  it('o que vai demorar responde cedo, e o que está quase pronto ele espera', async () => {
    for (const [feito, esperas] of [[0.05, [6000]], [0.6, [6000, 14_000]]] as const) {
      const quanto: number[] = [], f = ferramentaDeConversao({ pedir: () => ({ t: { estado: 'rodando', agora: 'Convertendo', feito, imagens: [] }, caminhos: [], esperar: async (_: AbortSignal, ms: number) => { quanto.push(ms); return false; } }), foto: async () => null, lixeira: async () => undefined } as never, { achar: async (d) => ({ caminho: `/v/${d}`, nome: d }), ultimos: async () => [] });
      expect((await f.executar({ arquivo: 'live.mkv' } as never, ctx)).texto).toContain('Aviso quando ficar pronto');
      expect(quanto).toEqual(esperas);
    }
  });
  it('o que demora avisa depois, e o erro é o do trabalho', async () => {
    expect((await montar({ estado: 'rodando' }, false).rodar({})).texto).toBe('Estou convertendo live.mkv. Aviso quando ficar pronto.');
    expect((await montar({ estado: 'esperando', agora: 'Esperando o OBS fechar' }, false).rodar({})).texto).toBe('Esperando o OBS fechar. Começo sozinho depois. Aviso quando ficar pronto.');
    await expect(montar({ estado: 'erro', agora: 'Não coube.' }).rodar({})).rejects.toThrow('Não coube.');
    await expect(montar({ estado: 'parado' }).rodar({})).rejects.toThrow('Cancelado.');
  });
  it.each([[{ tamanho: 'pouquinho' }, 'Não entendi o tamanho'], [{ altura: 'bonita' }, 'Não entendi a resolução'], [{ trecho: 'a parte boa' }, 'Não entendi o trecho'], [{ arquivo: '' }, 'De qual arquivo?'], [{ arquivo: 'a.mp3', para: 'mp4' }, 'só tem som']])('%j', async (a, frase) => {
    const m = montar();
    await expect(m.rodar(a)).rejects.toThrow(frase);
    expect(m.pedir).not.toHaveBeenCalled();
  });
});

describe('no aplicativo', () => {
  let base = '', app: Aplicativo, porta = 0, ws: WebSocket;
  const chegou: DoServidor[] = [], casa = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }, videos = process.platform === 'darwin' ? 'Movies' : 'Videos';
  const mandar = (m: DoCliente): void => { ws.send(JSON.stringify(m)); }, ultimo = (): EstadoDoEstudio => chegou.filter((m) => m.tipo === 'atelie').at(-1)!.atelie;
  const postar = (onde: string, body: string | Buffer, h: Record<string, string> = {}): Promise<Response> => fetch(`http://127.0.0.1:${porta}${onde}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}`, ...h }, body: body as never });
  /** A janela de mentira: lê o original pela rede e devolve ele ao contrário, em dois pedaços. */
  const atender = async (m: Extract<DoServidor, { tipo: 'abrir_midia' }>): Promise<void> => {
    const cru = Buffer.from(await (await fetch(`http://127.0.0.1:${porta}/midia/${m.id}`)).arrayBuffer()).reverse();
    pedida = m.converter;
    respostas.push((await postar(`/api/pedaco/${m.id}`, cru.subarray(4), { 'x-onde': '4' })).status, (await postar(`/api/pedaco/${m.id}`, cru.subarray(0, 4), { 'x-onde': '0' })).status, (await postar(`/api/pedaco/${m.id}`, 'x')).status, (await postar(`/api/pedaco/${m.id}/fim`, '999')).status, (await postar(`/api/pedaco/${m.id}/fim`, String(cru.length))).status);
    await postar(`/api/midia/${m.id}`, JSON.stringify(visto()));
  };
  let pedida: Conversao | undefined;
  const respostas: number[] = [];
  beforeAll(async () => {
    base = novaPasta();
    for (const p of ['web/assets', videos]) mkdirSync(join(base, p), { recursive: true });
    for (const [a, t] of [['index.html', 'oi'], ['assets/converter-Ab_1-x.js', '1'], ['assets/midia-Ab.js', '1']] as const) writeFileSync(join(base, 'web', a), t);
    writeFileSync(join(base, videos, 'aula.webm'), '0123456789');
    Object.assign(process.env, { HOME: base, USERPROFILE: base });
    const deposito = new DepositoEmArquivo(join(base, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { primeiraVez: false, cerebro: 'comandos' }); });
    app = new Aplicativo({ deposito, cofre: new Cofre(join(base, 'chaves')), pc: new PcDeVerdade(), lugares: new Lugares(base, [], false), pastaDados: base, pastasPlugins: [], pastaWeb: join(base, 'web'), token: 't', versao: '9.9.9', programas: async () => '' } as never);
    porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    ws.on('message', (m) => { const x = JSON.parse(String(m)) as DoServidor; chegou.push(x); if (x.tipo === 'abrir_midia') void atender(x); });
    await new Promise<void>((ok, nao) => { ws.on('open', ok); ws.on('error', nao); });
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  });
  afterAll(async () => { ws.close(); await app.fechar(); for (const [k, v] of Object.entries(casa)) if (v === undefined) delete process.env[k]; else process.env[k] = v; await vi.waitFor(() => { rmSync(base, { recursive: true, force: true }); }); });

  const criar = (conversao: object): void => mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'converter', modelo: 'conversor', descricao: '', forma: 'deitada', quantas: 1, caprichar: false, conversao } as unknown as PedidoDaTela });
  it('a tela escolhe da lista, acompanha e recebe o arquivo por um endereço sorteado', async () => {
    mandar({ tipo: 'atelie', fazer: 'olhar' } as unknown as DoCliente);
    await vi.waitFor(() => expect(ultimo().videos?.length).toBe(1), 5000);
    criar({ de: ultimo().videos![0]!.id, para: 'mp4', tamanho: '20 MB', semSom: true, trecho: { de: '0:10', ate: '' } });
    await vi.waitFor(() => expect(ultimo().trabalhos.at(-1)?.estado).toBe('pronto'), 9000);
    const t = ultimo().trabalhos.at(-1)!;
    expect(pedida).toEqual({ para: 'mp4', ateMb: 20, semSom: true, de: 10 });
    expect(respostas).toEqual([200, 200, 404, 404, 200]);
    expect(t.convertido).toMatchObject({ nome: 'aula - trecho - menor - sem som.mp4', antes: 10, depois: 10 });
    expect(JSON.stringify(t)).not.toContain(base);
    const r = await fetch(`http://127.0.0.1:${porta}/estudio/${t.imagens[0]!.id}`);
    expect([r.status, r.headers.get('content-type'), await r.text()]).toEqual([200, 'video/mp4', '9876543210']);
    expect(chegou.filter((m) => m.tipo === 'aviso').at(-1)).toMatchObject({ titulo: 'Estúdio', texto: 'aula - trecho - menor - sem som.mp4 ficou pronto.' });
  });
  it.each([[{ tamanho: 'xis' }, 'Escreva o tamanho em MB'], [{ trecho: { de: 'aqui', ate: '' } }, 'Escreva o começo e o fim'], [{ trecho: { de: '0:30', ate: '0:10' } }, 'depois do começo'], [{ de: 'nenhum' }, '']])('%j não começa', async (a, frase) => {
    const antes = ultimo().trabalhos.length, avisos = chegou.length;
    criar({ de: ultimo().videos![0]!.id, para: 'mp4', tamanho: '', semSom: false, ...a });
    await vi.waitFor(() => expect(JSON.stringify(chegou.slice(avisos))).toContain(frase || '"tom":"erro"'));
    expect(ultimo().trabalhos.length).toBe(antes);
  });
  it('só quem tem a chave manda pedaços, e só para quem espera', async () => {
    expect((await postar('/api/pedaco/' + 'a'.repeat(32), 'x', { 'x-onde': '0' })).status).toBe(404);
    expect((await postar('/api/pedaco/' + 'a'.repeat(32), 'x', { 'x-onde': '0', authorization: 'Bearer errado' })).status).toBe(401);
    expect((await postar('/api/pedaco/' + 'a'.repeat(32), 'x', { 'x-onde': '0', origin: 'https://mau.example' })).status).toBe(403);
  });
  it('WebAssembly só no código que converte', async () => {
    const csp = async (onde: string): Promise<string> => (await fetch(`http://127.0.0.1:${porta}${onde}`)).headers.get('content-security-policy')!;
    expect(await csp('/assets/converter-Ab_1-x.js')).toContain("script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;");
    for (const outro of ['/', '/assets/midia-Ab.js', '/assets/converter-Ab_1-x.js?x=1', '/assets/../assets/midia-Ab.js']) { const x = await csp(outro); expect(x, outro).not.toContain('wasm'); expect(x, outro).not.toContain('worker-src'); }
  });
});
