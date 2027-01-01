import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrabalhoDoEstudio } from '../nucleo/atelie';
import { RespostaPerdida, type Frase, type Momento, type PedidoDeCortes, type Recorte } from '../nucleo/cortes';
import { contarCortes, ferramentaDeCortes } from '../nucleo/ferramentas/cortes';
import type { Contexto } from '../nucleo/ferramentas/registro';
import type { Ouvida } from '../nucleo/ouvidas';
import { EstudioDoPc, type OpcoesDoEstudio } from '../servidor/atelie';
import { Lugares, type Acesso } from '../servidor/lugares';
import { MidiaDoPc, type OpcoesDeMidia } from '../servidor/midia';
import { VideosDoPc } from '../servidor/videos';
import { MODELOS } from '../servidor/voz/modelos';

const novaPasta = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), 'cortes-')));
const semFim = (): AbortSignal => new AbortController().signal;
const MP4 = Buffer.from('\0\0\0\x18ftypmp42');
/** Uma fala de 10 s a cada 12 s, com 20 palavras. */
const falada = (frases: number): Ouvida[] => Array.from({ length: frases }, (_, f) => Array.from({ length: 20 }, (_, i): Ouvida => [`p${f}_${i}${i === 19 ? '.' : ''}`, f * 12 + i * 0.5, f * 12 + i * 0.5 + 0.45])).flat();

describe('os cortes no Estúdio', () => {
  let pasta = '', e: EstudioDoPc, recortes: Recorte[] = [], pedidos: Array<{ de?: number; ate?: number; soMedir?: boolean }> = [];
  const sozinhas: TrabalhoDoEstudio[] = [];
  const nova = (o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => e = new EstudioDoPc({
    pasta: () => join(pasta, 'estudio'), saida: async () => { const p = join(pasta, 'Vídeos'); mkdirSync(p, { recursive: true }); return p; }, mudou: () => undefined, salvou: () => undefined, emMp4: async () => null, descartar: async () => undefined, sozinho: (t) => { sozinhas.push({ ...t }); },
    pc: { programas: async () => '', memoriaLivre: async () => '9000' }, liberar: async () => undefined, nuvem: false, tempos: join(pasta, 'tempos.json'), medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }), motor: null, motorDeSom: null, agora: () => new Date(2027, 0, 1, 5, 30, 7), esperaDaPlaca: 5,
    temEscuta: () => true, videos: async () => [],
    escutar: async (_c, como, _s, andou) => { pedidos.push(como); andou(0.5); return { dura: 120, largura: 1920, altura: 1080, palavras: como.soMedir ? [] : falada(10), semSom: false }; },
    acharMomentos: async (_f: readonly Frase[], quantos: number): Promise<Momento[]> => [1, 5, 8].slice(0, quantos).map((i, n) => ({ de: i, ate: i + 1, nota: 90 - n, titulo: `Título ${n + 1}`, descricao: `Sobre ${n + 1}. #dev` })),
    recortar: async (_c, r, _s, andou) => { recortes.push(r); andou(0.5); return { pronta: MP4, mini: 'mini' }; }, ...o,
  } as OpcoesDoEstudio);
  const pedir = (c: Partial<PedidoDeCortes> = {}) => e.pedir({ fazer: 'cortes', modelo: 'escuta', titulo: 'Cortes de live.mp4', descricao: '', forma: 'em_pe', quantas: 1, cortes: { caminho: join(pasta, 'live.mp4'), quantos: 2, quadro: 'inteiro', ...c } });
  const pronto = async (c: Partial<PedidoDeCortes> = {}) => { const w = pedir(c); await w.esperar(semFim(), 9000); return w; };
  beforeEach(() => { pasta = novaPasta(); recortes = []; pedidos = []; sozinhas.length = 0; vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { e.fechar(); rmSync(pasta, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it('ouve uma vez, escolhe, e cada momento vira um vídeo com a legenda do lado', async () => {
    nova();
    const w = await pronto();
    expect([w.t.estado, w.t.agora, w.t.feito]).toEqual(['pronto', '', 1]);
    expect(pedidos).toEqual([{}]);
    expect(readdirSync(join(pasta, 'Vídeos')).sort()).toEqual(['Corte 2027-01-01 05h30m07 (2).mp4', 'Corte 2027-01-01 05h30m07 (2).srt', 'Corte 2027-01-01 05h30m07.mp4', 'Corte 2027-01-01 05h30m07.srt']);
    expect(w.t.cortes?.map((c) => [c.titulo, c.descricao, Math.round(c.de)])).toEqual([['Título 1', 'Sobre 1. #dev', 12], ['Título 2', 'Sobre 2. #dev', 60]]);
    // As duas falas de cada corte têm dois segundos de silêncio no meio: sai quase tudo.
    expect(w.t.cortes![0]!.dura).toBeLessThan(21.5);
    expect(recortes[0]).toMatchObject({ forma: 'em_pe', quadro: 'inteiro', titulo: 'Título 1' });
    expect(readFileSync(w.caminhos[0]!.replace('.mp4', '.srt'), 'utf8')).toContain('p1_0 p1_1');
    await e.olhar();
    expect(e.estado().galeria.map((g) => g.tipo)).toEqual(['video', 'video']);
    expect(contarCortes(w.t)).toContain('1. **Título 1** (de 0:11 a 0:34, fica com 21 s)\nSobre 1. #dev');
  });
  it('o trecho dito não passa pela IA para ser escolhido, só para ganhar um título', async () => {
    nova();
    const w = await pronto({ quantos: 1, de: 12, ate: 34, comPausas: true });
    expect(pedidos).toEqual([{ de: 11, ate: 35 }]);
    expect(w.t.cortes).toEqual([expect.objectContaining({ de: 12, ate: 34, dura: 22, titulo: 'Título 1' })]);
    nova({ acharMomentos: async () => { throw new Error('caiu'); } });
    expect((await pronto({ quantos: 1, de: 12, ate: 34 })).t).toMatchObject({ estado: 'pronto', cortes: [{ titulo: '' }] });
    const meu = await pronto({ quantos: 1, de: 12, ate: 500, titulo: 'O meu título' });
    expect(meu.t.cortes![0]).toMatchObject({ titulo: 'O meu título', ate: 120 });
    expect((await pronto({ quantos: 1, de: 300, ate: 320 })).t).toMatchObject({ estado: 'erro', agora: 'Esse vídeo tem 2:00, então não chega em 5:00.' });
  });
  it('sem a escuta, corta o trecho sem legenda e avisa', async () => {
    nova({ temEscuta: () => false });
    expect(() => pedir()).toThrow('preciso ouvir o vídeo');
    const w = await pronto({ quantos: 1, de: 5, ate: 20 });
    expect(pedidos).toEqual([{ de: 4, ate: 21, soMedir: true }]);
    expect(w.t.agora).toContain('Ficou sem legenda');
    expect(readdirSync(join(pasta, 'Vídeos'))).toEqual(['Corte 2027-01-01 05h30m07.mp4']);
  });
  it.each<[string, Partial<OpcoesDoEstudio>, string]>([
    ['sem janela aberta', { escutar: async () => null }, 'preciso da janela do Menoli aberta'],
    ['só som', { escutar: async () => ({ dura: 60, largura: 0, altura: 0, palavras: falada(2), semSom: false }) }, 'só tem som'],
    ['ninguém fala', { escutar: async () => ({ dura: 60, largura: 64, altura: 64, palavras: [], semSom: false }) }, 'Não ouvi ninguém falando'],
    ['a IA caiu', { acharMomentos: async () => { throw new Error('rede'); } }, 'A IA não respondeu'],
    ['a IA se perdeu', { acharMomentos: async () => { throw new RespostaPerdida('x'); } }, 'se perdeu na hora de escolher'],
    ['sem IA', { acharMomentos: async () => null }, 'preciso de uma IA ligada'],
    ['nada serviu', { acharMomentos: async () => [] }, 'um trecho que funcione sozinho'],
  ])('%s: explica o que falta', async (_, o, frase) => {
    nova(o);
    const w = await pronto();
    expect(w.t.estado).toBe('erro');
    expect(w.t.agora).toContain(frase);
    expect(existsSync(join(pasta, 'Vídeos')) ? readdirSync(join(pasta, 'Vídeos')) : []).toEqual([]);
  });
  it('um corte que falha não leva os outros, e menos momentos do que o pedido é dito', async () => {
    let vez = 0;
    nova({ recortar: async (_c, r) => { if (!vez++) throw new Error('codec'); recortes.push(r); return { pronta: MP4, mini: 'm' }; } });
    const w = await pronto();
    expect([w.t.estado, w.t.agora, w.caminhos.length]).toEqual(['pronto', 'Um corte não saiu.', 1]);
    nova();
    expect((await pronto({ quantos: 5 })).t.agora).toBe('Só 3 trechos funcionavam sozinhos.');
  });
  it('parar no meio guarda o que já saiu e não começa o próximo', async () => {
    let id = '';
    nova({ recortar: async (_c, r, sinal) => { recortes.push(r); if (recortes.length === 2) { setTimeout(() => e.parar(id), 20); await new Promise((_ok, nao) => sinal.addEventListener('abort', () => nao(new DOMException('x', 'AbortError')))); } return { pronta: MP4, mini: 'm' }; } });
    const w = pedir({ quantos: 3 });
    id = w.t.id;
    await w.esperar(semFim(), 9000);
    expect([w.t.estado, w.caminhos.length, recortes.length]).toEqual(['parado', 1, 2]);
  });
  it('quanto falta só aparece quando dá para saber: da segunda vez, já ouvindo', async () => {
    const falta: number[] = [], olhar = (): void => { const t = e.estado().trabalhos.at(-1)!; falta.push(Math.round((t.leva ?? 0) * (1 - t.feito))); };
    const ouvir: OpcoesDoEstudio['escutar'] = async (_c, _como, _s, andou) => { andou(0.5); olhar(); return { dura: 120, largura: 1920, altura: 1080, palavras: falada(10), semSom: false }; };
    nova({ escutar: ouvir });
    await pronto();
    expect(JSON.parse(readFileSync(join(pasta, 'tempos.json'), 'utf8'))).toHaveProperty('escuta');
    writeFileSync(join(pasta, 'tempos.json'), '{"escuta":2}');
    nova({ escutar: ouvir, recortar: async (_c, _r, _s, andou) => { andou(0.05); olhar(); return { pronta: MP4, mini: 'm' }; } });
    await vi.waitFor(() => expect(e.estado().tempos).toHaveProperty('escuta', 2));
    await pronto();
    // Dois cortes de uns 35 s, a 2 s cada segundo. Depois de escolher, conta o tamanho certo deles.
    expect([falta[0], falta[1]]).toEqual([0, 140]);
    expect(falta[2]).toBeGreaterThan(75);
    expect(falta[2]).toBeLessThan(90);
    expect(falta[3]).toBeLessThan(falta[2]!);
  });
  it('recusa o que é sério antes de ouvir', () => {
    nova();
    expect(() => pedir({ assunto: 'sexo com criança' })).toThrow();
    expect(pedidos).toEqual([]);
  });
});

describe('a ferramenta', () => {
  const ctx = { sinal: semFim(), origem: 'ia' } as unknown as Contexto;
  const feito: Partial<TrabalhoDoEstudio> = { estado: 'pronto', agora: '', feito: 1, imagens: [{ id: '1', nome: 'Corte 1.mp4' }] as never, cortes: [{ titulo: 'Oi', descricao: 'd #x', de: 12, ate: 40, dura: 25 }] };
  const montar = (t: Partial<TrabalhoDoEstudio> = feito, { escuta = true, semIa = false, acabou = true } = {}) => {
    const pedir = vi.fn((p: { cortes?: PedidoDeCortes }) => { void p; return { t: { id: 't', imagens: [], ...t }, caminhos: t.estado === 'pronto' ? ['/v/Corte 1.mp4'] : [], esperar: async () => acabou }; }), lixeira = vi.fn(async () => undefined);
    const f = ferramentaDeCortes({ pedir, semIa: () => semIa, foto: async () => null, lixeira } as never, { achar: async (d) => ({ caminho: `/v/${d}`, nome: d }), temEscuta: () => escuta });
    return { pedir, lixeira, f, rodar: (a: Record<string, unknown>) => Promise.resolve(f.executar({ arquivo: 'live.mp4', ...a }, ctx)) };
  };
  it('os melhores momentos saem sem as pausas, e o trecho dito sai como foi gravado', async () => {
    const m = montar(), r = await m.rodar({ quantos: 99, assunto: 'piadas', forma: 'quadrada', quadro: 'meio' });
    expect(m.pedir.mock.calls[0]![0]).toMatchObject({ fazer: 'cortes', forma: 'quadrada', titulo: '10 cortes de live.mp4', cortes: { caminho: '/v/live.mp4', quantos: 10, quadro: 'meio', assunto: 'piadas' } });
    expect(m.pedir.mock.calls[0]![0].cortes).not.toHaveProperty('comPausas');
    expect(r).toMatchObject({ fala: 'O corte ficou pronto.', rastro: [{ fez: 'criou', caminho: '/v/Corte 1.mp4' }] });
    expect(r.texto).toBe('O corte ficou pronto, na pasta Menoli, dentro de Vídeos.\n\n**Oi** (de 0:12 a 0:40, fica com 25 s)\nd #x');
    expect(r.naTela).toBe('**Oi** (de 0:12 a 0:40, fica com 25 s)\nd #x');
    expect(await r.desfazer!()).toContain('Lixeira');
    expect(m.lixeira).toHaveBeenCalledWith(['/v/Corte 1.mp4']);
    await m.rodar({ trecho: '3:20 a 4:10' });
    expect(m.pedir.mock.calls[1]![0]).toMatchObject({ forma: 'em_pe', cortes: { quantos: 1, de: 200, ate: 250, comPausas: true } });
    await m.rodar({ trecho: '3:20 a 4:10', pausas: 'tirar' });
    expect(m.pedir.mock.calls[2]![0].cortes).not.toHaveProperty('comPausas');
  });
  it('diz o que falta antes de procurar o arquivo', async () => {
    expect((await montar(feito, { escuta: false }).rodar({})).texto).toContain('a escuta ainda não foi baixada');
    await expect(montar(feito, { semIa: true }).rodar({})).rejects.toThrow('preciso de uma IA ligada');
    await expect(montar().rodar({ trecho: 'a parte boa' })).rejects.toThrow('Não entendi o trecho');
    await expect(montar().rodar({ trecho: '4:10 a 3:20' })).rejects.toThrow('depois do começo');
    await expect(montar().rodar({ trecho: '1:00 a 9:00' })).rejects.toThrow('até 3 minutos');
    expect((await montar(feito, { semIa: true, escuta: false }).rodar({ trecho: '3:20 a 4:10' })).texto).toContain('O corte ficou pronto');
  });
  it('o que demora avisa que continua, e o erro chega como foi escrito', async () => {
    expect((await montar({ estado: 'rodando', agora: 'Ouvindo o vídeo', feito: 0.1 }, { acabou: false }).rodar({ quantos: 1 })).texto).toBe('Estou ouvindo live.mp4 para escolher o melhor momento. Aviso quando ficar pronto.');
    await expect(montar({ estado: 'erro', agora: 'Esse arquivo só tem som.' }).rodar({})).rejects.toThrow('só tem som');
  });
  it('o cartão diz o que vai ser cortado', () => {
    const d = (a: Record<string, unknown>): string => montar().f.detalhe!({ arquivo: 'live.mp4', ...a } as never, {} as never, {} as never) as string;
    expect([d({}), d({ quantos: 1, assunto: 'x' }), d({ trecho: '3:20 a 4:10' })]).toEqual(['Cortar live.mp4: os 3 melhores momentos', 'Cortar live.mp4: o melhor momento\nx', 'Cortar live.mp4 de 3:20 a 4:10']);
  });
});

describe('os vídeos da pessoa', () => {
  // No Mac a pasta de vídeos se chama Movies.
  const VIDEOS = process.platform === 'darwin' ? 'Movies' : 'Videos';
  let casa = '';
  const pc: Acesso = { acessoArquivos: 'pc', pastasBusca: [] }, por = (c: string, quando: number, texto = 'x'): void => { const x = join(casa, c); mkdirSync(dirname(x), { recursive: true }); writeFileSync(x, texto); utimesSync(x, quando, quando); };
  beforeEach(() => {
    casa = novaPasta();
    por(`${VIDEOS}/Lives/Quinta/live de quinta.mkv`, 3000);
    por(`${VIDEOS}/aula.mp4`, 2000);
    por(`${VIDEOS}/Menoli/Corte 2027-01-01 05h30m07.mp4`, 9000);
    por(`${VIDEOS}/vazio.mp4`, 9000, '');
    por('Downloads/podcast.mp3', 9000);
    por('Downloads/Corte do cabelo.mp4', 1000);
  });
  afterEach(() => { rmSync(casa, { recursive: true, force: true }); });
  it('lista do mais novo para o mais antigo, sem os cortes que ele mesmo fez', async () => {
    const v = new VideosDoPc(new Lugares(casa, [], false));
    expect((await v.listar(pc)).map((x) => x.nome)).toEqual(['podcast.mp3', 'live de quinta.mkv', 'aula.mp4', 'Corte do cabelo.mp4']);
    expect((await v.listar({ acessoArquivos: 'pastas', pastasBusca: [join(casa, 'Downloads')] })).map((x) => x.nome)).toEqual(['podcast.mp3', 'Corte do cabelo.mp4']);
  });
  it('com as gravações de som vêm também os áudios, menos o que ele mesmo criou e as músicas', async () => {
    por('Downloads/Áudio do zap.ogg', 9100);
    por('Documents/Gravações de som/Reunião.m4a', 2500);
    por('Downloads/Narração 2027-01-01 05h30m07.wav', 9900);
    por('Music/forró.mp3', 9900);
    const v = new VideosDoPc(new Lugares(casa, [], false));
    expect((await v.listar(pc)).map((x) => x.nome)).toEqual(['Áudio do zap.ogg', 'podcast.mp3', 'live de quinta.mkv', 'Reunião.m4a', 'aula.mp4', 'Corte do cabelo.mp4']);
    const ultimo = async (dito: string, som = true): Promise<string> => basename(await v.achar(dito, pc, som));
    expect([await ultimo('último áudio'), await ultimo('a última mensagem de voz'), await ultimo('última gravação'), await ultimo('última gravação', false), await ultimo('último vídeo'), await ultimo('podcast.mp3')]).toEqual(['Áudio do zap.ogg', 'Áudio do zap.ogg', 'Áudio do zap.ogg', 'live de quinta.mkv', 'live de quinta.mkv', 'podcast.mp3']);
  });
  it('o último vídeo nunca é um corte, e um áudio não serve', async () => {
    const v = new VideosDoPc(new Lugares(casa, [], false));
    expect(await v.achar('último vídeo', { acessoArquivos: 'pastas', pastasBusca: [join(casa, VIDEOS, 'Lives')] })).toContain('live de quinta.mkv');
    expect(await v.achar('aula', pc)).toContain('aula.mp4');
    await expect(v.achar('podcast.mp3', pc)).rejects.toThrow('só tem som');
  });
});

describe('a escuta e a montagem pela página', () => {
  let casa = '', midia: MidiaDoPc, aoPedir: (m: { id: string; escutar?: string; recortar?: Recorte; inicio?: number; fim?: number }) => Promise<void> = async () => undefined;
  const visto = (v: object = {}): object => ({ duracao: 90, largura: 640, altura: 360, de: 0, ate: 0, imagens: [], falas: [], semSom: '', ...v }), fechar = vi.fn();
  beforeEach(() => {
    casa = novaPasta();
    writeFileSync(join(casa, 'live.mp4'), 'um vídeo');
    for (const m of MODELOS) for (const a of m.precisa) { const c = join(casa, 'vozes', m.pasta, a); mkdirSync(dirname(c), { recursive: true }); writeFileSync(c, 'x'); }
    fechar.mockClear();
    midia = new MidiaDoPc({
      lugares: new Lugares(casa, [], false), temTela: () => true, pedirATela: (m) => { if (m.tipo === 'abrir_midia') void aoPedir(m as never); return true; }, chaveDoGoogle: () => undefined, modeloDoGoogle: () => '', pastaDasVozes: () => join(casa, 'vozes'),
      transcrever: () => ({ ouvir: async (_p, fim) => [{ de: 0, texto: 'oi', palavras: [[fim ? 'tchau' : 'oi', fim ? 21 : 1, fim ? 21.5 : 1.5]] as Ouvida[] }], fechar }),
    } as OpcoesDeMidia, 400);
  });
  afterEach(() => { midia.fechar(); rmSync(casa, { recursive: true, force: true }); });

  it('as palavras chegam com a hora do vídeo inteiro, mesmo ouvindo só um trecho', async () => {
    const andou: number[] = [];
    aoPedir = async (m) => { expect(m).toMatchObject({ escutar: 'ouvir', inicio: 30, fim: 60 }); await midia.ouvir(m.id, Buffer.alloc(32), false); midia.andou(m.id, 0.5); await midia.ouvir(m.id, Buffer.alloc(32), true); midia.receber(m.id, visto()); };
    expect(await midia.escutar(join(casa, 'live.mp4'), { de: 30, ate: 60 }, semFim(), (f) => andou.push(f))).toEqual({ dura: 90, largura: 640, altura: 360, palavras: [['oi', 31, 31.5], ['tchau', 51, 51.5]], semSom: false });
    expect(andou).toEqual([0.5]);
    expect(fechar).toHaveBeenCalledTimes(1);
  });
  it('a janela que some no meio solta a escuta', async () => {
    aoPedir = async (m) => { await midia.ouvir(m.id, Buffer.alloc(32), false); };
    await expect(midia.escutar(join(casa, 'live.mp4'), {}, semFim(), () => undefined)).rejects.toThrow();
    await vi.waitFor(() => expect(fechar).toHaveBeenCalled());
  });
  it('o corte volta como MP4, e o vídeo da pessoa não muda', async () => {
    const r: Recorte = { forma: 'em_pe', quadro: 'inteiro', pedacos: [[1, 2]], dura: 1, titulo: '', blocos: [] } as never;
    aoPedir = async (m) => { expect(m.recortar).toEqual(r); midia.receberPronta(m.id, MP4); midia.receber(m.id, visto({ imagens: [`/9j/${'A'.repeat(60)}`] })); };
    expect(await midia.recortar(join(casa, 'live.mp4'), r, semFim(), () => undefined)).toMatchObject({ pronta: MP4, mini: expect.stringMatching(/^\/9j/) as string });
    expect(readFileSync(join(casa, 'live.mp4'), 'utf8')).toBe('um vídeo');
  });
});
