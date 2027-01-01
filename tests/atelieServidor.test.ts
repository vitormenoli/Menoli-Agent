import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { TODOS_DO_ESTUDIO, type Maquina, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio } from '../nucleo/atelie';
import { juntarConfig } from '../nucleo/config';
import { fazerZip } from '../nucleo/documentos/zip';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { EstudioDoPc, medirMaquina, type OpcoesDoEstudio } from '../servidor/atelie';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares } from '../servidor/lugares';
import type { Modelo } from '../servidor/voz/modelos';

const MOTOR = join(import.meta.dirname, 'motorFalso.mjs');
const RTX: Maquina = { placa: 'NVIDIA GeForce RTX 3060', placaMb: 12_288, ramMb: 32_768, processador: 'Ryzen' };
const conteudo = (nome: string): Buffer => Buffer.from(`modelo ${nome} `.repeat(200));
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
let site = '';
const motor: Modelo = { pasta: 'motor-falso', solto: true, url: '', bytes: 1, sha256: 'motor', precisa: ['sd-cli'] };
const motorDeSom: Modelo = { pasta: 'motor-de-som', solto: true, url: '', bytes: 1, sha256: 'motor-de-som', precisa: ['audiocpp_cli'] };
const modelos: NonNullable<OpcoesDoEstudio['modelos']> = (m) => m.arquivos.map((a) => { const b = conteudo(a.nome); return { pasta: '', url: `${site}/${encodeURIComponent(a.nome)}`, bytes: b.length, sha256: sha(b), precisa: [`modelos/${a.nome}`] }; });
const instalar = (pasta: string, ...ids: ModeloDoEstudioId[]): void => {
  mkdirSync(join(pasta, 'modelos'), { recursive: true });
  mkdirSync(join(pasta, 'motor-falso'), { recursive: true });
  writeFileSync(join(pasta, 'motor-falso', 'sd-cli'), 'x');
  mkdirSync(join(pasta, 'motor-de-som'), { recursive: true });
  writeFileSync(join(pasta, 'motor-de-som', 'audiocpp_cli'), 'x');
  for (const id of ids) for (const a of TODOS_DO_ESTUDIO.find((m) => m.id === id)!.arquivos) writeFileSync(join(pasta, 'modelos', a.nome), conteudo(a.nome));
};
const pedido = (p: Partial<PedidoDoEstudio> = {}): PedidoDoEstudio => ({ fazer: 'criar', modelo: 'klein4', titulo: 'um gato', descricao: 'a cat "on" the moon', forma: 'quadrada', quantas: 1, ...p });
const semFim = (): AbortSignal => new AbortController().signal;
/** A pessoa com acento no nome é o caso que quebra programa em C++ no Windows. */
const novaPasta = (): string => { const p = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'ateliê-'))), 'João'); mkdirSync(p); return p; };

beforeAll(async () => {
  const pecas = new Map(TODOS_DO_ESTUDIO.flatMap((m) => m.arquivos).map((a) => [a.nome, conteudo(a.nome)]));
  const zip = Buffer.from(fazerZip([['sd-cli', 'programa'], ['lib/ajuda.txt', 'oi']])), zipDoSom = Buffer.from(fazerZip([['audiocpp_cli', 'programa']]));
  servidor = createServer((q, r) => { const nome = decodeURIComponent(q.url!.slice(1)); pediram.push(nome); r.end(nome === 'motor.zip' ? zip : nome === 'som.zip' ? zipDoSom : pecas.get(nome)); });
  await new Promise<void>((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  site = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  Object.assign(motorDeSom, { url: `${site}/som.zip`, bytes: zipDoSom.length, sha256: sha(zipDoSom) });
  Object.assign(motor, { url: `${site}/motor.zip`, bytes: zip.length, sha256: sha(zip) });
});
let servidor: Server;
const pediram: string[] = [];
afterAll(() => { servidor.closeAllConnections(); servidor.close(); });

describe('a fila do Estúdio', () => {
  let pasta = '', saida = '', anota = '', programas = '', e: EstudioDoPc, env: Record<string, string> = {};
  const sozinhas: TrabalhoDoEstudio[] = [], liberou: number[] = [], salvas: Array<[string, string | undefined]> = [];
  let emMp4: OpcoesDoEstudio['emMp4'] = async () => null;
  const videos = (): string => join(dirname(saida), 'Vídeos'), sons = (): string => join(dirname(saida), 'Músicas');
  const abrir = (o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => new EstudioDoPc({
    pasta: () => pasta, saida: async (tipo) => { const p = tipo === 'video' ? videos() : tipo === 'som' ? sons() : saida; mkdirSync(p, { recursive: true }); return p; }, mudou: () => undefined, salvou: (c, mini) => { salvas.push([basename(c), mini]); }, emMp4: (b, s) => emMp4(b, s), descartar: async (c) => { rmSync(c); }, sozinho: (t) => { sozinhas.push({ ...t }); }, pc: { programas: async () => programas, memoriaLivre: async () => '9000' },
    liberar: async (mb) => { liberou.push(mb); }, nuvem: false, tempos: join(dirname(pasta), 'tempos.json'), medir: async () => RTX, modelos, motor, motorDeSom, agora: () => new Date(2027, 0, 1, 5, 30, 7),
    abrir: (_p, a, onde) => spawn(process.execPath, [MOTOR, ...a], { cwd: onde, env: { ...process.env, MOTOR_ANOTA: anota, ...env } }), ...o,
  });
  beforeEach(() => { pasta = novaPasta(); saida = join(dirname(pasta), 'Imagens'); anota = join(dirname(pasta), 'anota.json'); programas = ''; env = {}; sozinhas.length = 0; liberou.length = 0; salvas.length = 0; emMp4 = async () => null; instalar(pasta, 'klein4', 'aumentar'); e = abrir(); });
  afterEach(async () => { e.fechar(); await vi.waitFor(() => { rmSync(dirname(pasta), { recursive: true, force: true }); }); });

  it('cria, salva sem substituir, limpa a obra e guarda quanto levou', async () => {
    const um = e.pedir(pedido()), dois = e.pedir(pedido({ titulo: 'outro', quantas: 2 }));
    expect([um.t.estado, dois.t.estado]).toEqual(['fila', 'fila']);
    expect(await um.esperar(semFim(), 20_000)).toBe(true);
    const lido = JSON.parse(readFileSync(anota, 'utf8')) as { args: string[]; pasta: string; texto: string };
    expect(lido.texto).toBe('a cat "on" the moon');
    // Nada do caminho da pessoa chega ao programa, e o texto dela também não aparece na linha de comando.
    expect(lido.args.join(' ')).not.toMatch(/João|moon/);
    expect(await dois.esperar(semFim(), 20_000)).toBe(true);
    expect([um.t.estado, dois.t.estado]).toEqual(['pronto', 'pronto']);
    expect(readdirSync(saida).sort()).toEqual(['Imagem 2027-01-01 05h30m07 (2).png', 'Imagem 2027-01-01 05h30m07 (3).png', 'Imagem 2027-01-01 05h30m07.png']);
    expect(dois.caminhos).toHaveLength(2);
    await vi.waitFor(() => expect(readdirSync(pasta).filter((n) => n.startsWith('obra-'))).toEqual([]));
    expect(e.quantoLeva('klein4')).toBeGreaterThan(0);
    expect(liberou).toEqual([6500, 6500]);
    await e.olhar();
    expect(e.estado().galeria.map((g) => g.nome)).toHaveLength(3);
    expect(e.estado().livre).toBeGreaterThan(0);
    // Quem esperava já contou: nada chega de novo na conversa.
    expect(sozinhas).toEqual([]);
  });

  it('espera o jogo ou a gravação fechar, e vai na hora se a pessoa mandar', async () => {
    programas = '"obs64.exe","1","Console","1","9.000 K"';
    const { t } = e.pedir(pedido());
    await vi.waitFor(() => expect(t.estado).toBe('esperando'));
    expect(t.agora).toContain('para não travar');
    e.forcar(t.id);
    await vi.waitFor(() => expect(t.estado).toBe('pronto'), 15_000);
    expect(sozinhas.map((s) => s.id)).toEqual([t.id]);
  });

  it('parar mata o programa, não salva nada e a próxima da fila segue', async () => {
    env = { MOTOR_PASSO_MS: '4000' };
    const um = e.pedir(pedido());
    await vi.waitFor(() => expect(existsSync(anota)).toBe(true));
    const dois = e.pedir(pedido({ titulo: 'a que fica' }));
    env = {};
    e.parar(um.t.id);
    expect(um.t.estado).toBe('parado');
    await vi.waitFor(() => expect(dois.t.estado).toBe('pronto'), 15_000);
    expect(readdirSync(saida)).toHaveLength(1);
    expect(sozinhas.map((s) => s.id)).toEqual([dois.t.id]);
    e.tirar(um.t.id);
    expect(e.estado().trabalhos.map((t) => t.id)).toEqual([dois.t.id]);
  });

  it('a pessoa manda parar no meio da conversa, e a imagem para junto', async () => {
    env = { MOTOR_PASSO_MS: '4000' };
    const quem = new AbortController(), w = e.pedir(pedido()), espera = w.esperar(quem.signal, 20_000);
    await vi.waitFor(() => expect(w.t.estado).toBe('rodando'));
    quem.abort();
    expect(await espera).toBe(true);
    expect(w.t.estado).toBe('parado');
  });

  it('se demorar, a conversa segue e o resultado chega sozinho', async () => {
    env = { MOTOR_PASSO_MS: '60' };
    const w = e.pedir(pedido());
    expect(await w.esperar(semFim(), 1)).toBe(false);
    expect(w.t.naConversa).toBeUndefined();
    await vi.waitFor(() => expect(sozinhas.map((s) => s.estado)).toEqual(['pronto']), 15_000);
  });

  it('mostra a imagem se formando, e o endereço antigo para de valer', async () => {
    env = { MOTOR_PASSO_MS: '150' };
    const w = e.pedir(pedido());
    await vi.waitFor(() => expect(w.t.previa).toMatch(/^[\w-]{32}$/));
    const antes = w.t.previa!;
    await w.esperar(semFim(), 20_000);
    expect(w.t.previa).toBeUndefined();
    const res = { writeHead: vi.fn(), end: vi.fn() };
    expect(e.caminhoDe(antes)).toBeUndefined();
    expect(await e.servir('../../etc/passwd', { method: 'GET' } as never, res as never, {})).toBe(false);
  });

  it('conta por que não deu, e a fila continua', async () => {
    env = { MOTOR_FALHA: 'ggml_vulkan: Device memory allocation failed, ErrorOutOfDeviceMemory' };
    const w = e.pedir(pedido());
    await w.esperar(semFim(), 20_000);
    expect(w.t).toMatchObject({ estado: 'erro', agora: expect.stringContaining('Faltou memória na placa') as string });
    env = {};
    const outra = e.pedir(pedido());
    await outra.esperar(semFim(), 20_000);
    expect(outra.t.estado).toBe('pronto');
    await vi.waitFor(() => expect(readdirSync(pasta).filter((n) => n.startsWith('obra-'))).toEqual([]));
  });

  it('aumentar parte de uma cópia: a original não muda', async () => {
    const foto = join(dirname(pasta), 'minha foto.PNG');
    writeFileSync(foto, 'original');
    const w = e.pedir(pedido({ fazer: 'aumentar', modelo: 'aumentar', descricao: '', origem: foto }));
    await w.esperar(semFim(), 20_000);
    expect(w.t.estado).toBe('pronto');
    expect(readFileSync(foto, 'utf8')).toBe('original');
    expect((JSON.parse(readFileSync(anota, 'utf8')) as { args: string[] }).args).toContain('origem.png');
    const sumiu = e.pedir(pedido({ fazer: 'aumentar', modelo: 'aumentar', descricao: '', origem: join(pasta, 'nada.png') }));
    await sumiu.esperar(semFim(), 20_000);
    expect(sumiu.t.agora).toContain('não está mais lá');
  });

  const deVideo = (p: Partial<PedidoDoEstudio> = {}): PedidoDoEstudio => pedido({ fazer: 'video', modelo: 'fast5', forma: 'deitada', segundos: 3, ...p });
  const AVI = gunzipSync(readFileSync(join(import.meta.dirname, 'motorFalso.avi.gz')));

  it('vídeo: passa para MP4, mostra uma prévia que se mexe e fica na pasta de vídeos', async () => {
    instalar(pasta, 'fast5');
    env = { MOTOR_PASSO_MS: '120' };
    const chegou: Buffer[] = [];
    emMp4 = async (avi) => { chegou.push(avi); return { pronta: Buffer.from('mp4'), mini: 'foto' }; };
    const w = e.pedir(deVideo());
    await vi.waitFor(() => expect(w.t.previa).toMatch(/^[\w-]{32}$/));
    expect(await w.esperar(semFim(), 20_000)).toBe(true);
    expect(w.t).toMatchObject({ estado: 'pronto', agora: '', vezes: 3, imagens: [{ nome: 'Vídeo 2027-01-01 05h30m07.mp4', tipo: 'video' }] });
    expect(chegou[0]!.equals(AVI)).toBe(true);
    expect(readdirSync(videos())).toEqual(['Vídeo 2027-01-01 05h30m07.mp4']);
    expect(salvas).toEqual([['Vídeo 2027-01-01 05h30m07.mp4', 'foto']]);
    const { args } = JSON.parse(readFileSync(anota, 'utf8')) as { args: string[] };
    expect(args).toEqual(expect.arrayContaining(['vid_gen', 'previa.webp', 'pronta.avi']));
    expect(e.estado().galeria).toMatchObject([{ tipo: 'video' }]);
  });

  it('vídeo sem janela aberta fica em AVI, e vira MP4 quando o Estúdio abre, sem um estragado segurar os outros', async () => {
    instalar(pasta, 'fast5');
    const w = e.pedir(deVideo());
    await w.esperar(semFim(), 20_000);
    expect(w.t).toMatchObject({ estado: 'pronto', agora: expect.stringContaining('Ficou em AVI') as string, imagens: [{ nome: 'Vídeo 2027-01-01 05h30m07.avi' }] });
    writeFileSync(join(videos(), 'Vídeo 2026-12-31 05h30m07.avi'), 'estragado');
    writeFileSync(join(videos(), 'da pessoa.avi'), 'dela');
    emMp4 = async (avi) => { if (avi.length < 100) throw new Error('x'); return { pronta: Buffer.from('mp4'), mini: 'm' }; };
    await e.olhar();
    await vi.waitFor(() => expect(readdirSync(videos()).map((n) => n.normalize('NFC')).sort()).toEqual(['Vídeo 2026-12-31 05h30m07.avi', 'Vídeo 2027-01-01 05h30m07.mp4', 'da pessoa.avi']));
  });

  it('vídeo que a janela não conseguiu passar não se perde', async () => {
    instalar(pasta, 'fast5');
    emMp4 = async () => { throw new Error('codec'); };
    const w = e.pedir(deVideo());
    await w.esperar(semFim(), 20_000);
    expect(w.t.agora).toContain('não consegui passar para MP4');
    expect(readFileSync(join(videos(), 'Vídeo 2027-01-01 05h30m07.avi')).equals(AVI)).toBe(true);
  });

  it('ficou em AVI: a próxima janela que souber passa, sem ninguém abrir o Estúdio', async () => {
    instalar(pasta, 'fast5');
    e.janelaAbriu();
    emMp4 = async () => { throw new Error('codec'); };
    await e.pedir(deVideo()).esperar(semFim(), 20_000);
    let vezes = 0;
    emMp4 = async () => { vezes++; throw new Error('codec'); };
    e.janelaAbriu();
    await vi.waitFor(() => expect(vezes).toBe(1));
    await new Promise((ok) => setTimeout(ok, 50));
    emMp4 = async () => { vezes++; return { pronta: Buffer.from('mp4'), mini: 'm' }; };
    e.janelaAbriu();
    await vi.waitFor(() => expect(readdirSync(videos()).map((n) => n.normalize('NFC'))).toEqual(['Vídeo 2027-01-01 05h30m07.mp4']));
    await new Promise((ok) => setTimeout(ok, 50));
    e.janelaAbriu();
    expect(vezes).toBe(2);
  });

  it('parar na hora de passar para MP4 não salva nada', async () => {
    instalar(pasta, 'fast5');
    emMp4 = (_b, sinal) => new Promise((_ok, nao) => { sinal.addEventListener('abort', () => nao(new Error('parou'))); });
    const w = e.pedir(deVideo());
    await vi.waitFor(() => expect(w.t.agora).toBe('Passando para MP4'), 15_000);
    e.parar(w.t.id);
    await vi.waitFor(() => expect(readdirSync(pasta).filter((n) => n.startsWith('obra-'))).toEqual([]));
    expect(existsSync(videos())).toBe(false);
    expect(w.t.estado).toBe('parado');
  });

  it('recusa na entrada, e de novo quando a descrição da IA chega', async () => {
    expect(() => e.pedir(pedido({ descricao: 'nude child' }))).toThrow('Isso eu não crio');
    expect(() => e.pedir(pedido({ modelo: 'zimage' }))).toThrow('ainda não foi baixado');
    const w = e.pedir(pedido({ descricao: 'a girl' }), { descrever: async () => 'a little girl, sensual pose' });
    await w.esperar(semFim(), 20_000);
    expect(w.t).toMatchObject({ estado: 'erro', agora: expect.stringContaining('Isso eu não crio') as string });
    expect(existsSync(anota)).toBe(false);
  });

  it('som: manda o pedido em um arquivo, salva em Músicas e guarda o tempo por segundo', async () => {
    instalar(pasta, 'acestep', 'sfx3');
    const w = e.pedir(pedido({ fazer: 'musica', modelo: 'acestep', descricao: 'forró "animado"', letra: 'Eu não vou\n[chorus]', segundos: 30 })), x = e.pedir(pedido({ fazer: 'efeito', modelo: 'sfx3', segundos: 500 }));
    expect([w.t.vezes, x.t.vezes]).toEqual([30, 30]);
    expect(await w.esperar(semFim(), 20_000)).toBe(true);
    const lido = JSON.parse(readFileSync(anota, 'utf8')) as { args: string[]; pedido: Record<string, unknown> };
    expect(lido.args).toEqual(['--config-file', 'pedido.json']);
    expect(lido.pedido).toMatchObject({ family: 'ace_step', model: '../modelos/ace-step-1.5-turbo-q8_0.gguf', text: 'forró "animado"', out: 'pronta.wav' });
    expect(lido.pedido['request-option']).toContain('lyrics=Eu não vou\n[chorus]');
    expect(await x.esperar(semFim(), 20_000)).toBe(true);
    expect([w.t.estado, x.t.estado, w.t.imagens[0]!.tipo]).toEqual(['pronto', 'pronto', 'som']);
    expect(readdirSync(sons()).map((n) => n.normalize('NFC')).sort()).toEqual(['Efeito 2027-01-01 05h30m07.wav', 'Música 2027-01-01 05h30m07.wav']);
    expect(e.quantoLeva('acestep')).toBeLessThan(1);
    expect(liberou).toEqual([8000, 3000]);
    await e.olhar();
    expect(e.estado().galeria.map((g) => g.tipo)).toEqual(['som', 'som']);
    await vi.waitFor(() => expect(readdirSync(pasta).filter((n) => n.startsWith('obra-'))).toEqual([]));
  });

  it('som: estima quanto falta pelo tempo da última vez, e arquivo mudo não é entregue', async () => {
    instalar(pasta, 'musica3p');
    writeFileSync(join(dirname(pasta), 'tempos.json'), JSON.stringify({ musica3p: 0.1 }));
    e.fechar(); e = abrir();
    await vi.waitFor(() => expect(e.quantoLeva('musica3p')).toBe(0.1));
    env = { MOTOR_PASSO_MS: '220', MOTOR_MUDO: '1' };
    const w = e.pedir(pedido({ fazer: 'musica', modelo: 'musica3p', segundos: 30 }));
    await vi.waitFor(() => { expect(w.t.feito).toBeGreaterThan(0.2); expect(w.t.agora).toBe('Criando o som'); }, 6000);
    expect(await w.esperar(semFim(), 20_000)).toBe(true);
    expect([w.t.estado, w.t.agora]).toEqual(['erro', 'O som saiu mudo. Tente de novo ou escolha outro modelo.']);
    expect(existsSync(sons()) ? readdirSync(sons()) : []).toEqual([]);
  });

  it('o programa do som só baixa e só sai com os modelos de som', async () => {
    rmSync(join(pasta, 'motor-de-som'), { recursive: true });
    pediram.length = 0;
    expect(await e.instaladores.sfx3.instalar()).toBe(true);
    expect(await e.instaladores.musica3p.instalar()).toBe(true);
    expect(pediram.sort()).toEqual(['som.zip', 'stable-audio-3-small-music-q8_0.gguf', 'stable-audio-3-small-sfx-q8_0.gguf']);
    e.remover('sfx3');
    expect(existsSync(join(pasta, 'motor-de-som'))).toBe(true);
    e.remover('musica3p');
    expect([existsSync(join(pasta, 'motor-de-som')), existsSync(join(pasta, 'motor-falso'))]).toEqual([false, true]);
    const x = abrir({ motorDeSom: null });
    instalar(pasta, 'sfx3');
    expect(x.instalados()).not.toContain('sfx3');
    expect(x.instalados()).toContain('klein4');
    x.fechar();
  });

  it('a fila tem limite', () => { programas = '"obs64.exe"'; for (let i = 0; i < 20; i++) e.pedir(pedido()); expect(() => e.pedir(pedido())).toThrow('fila do Estúdio está cheia'); });

  it('sem programa para este sistema, não promete nada', () => { const x = abrir({ motor: null }); expect(x.existe).toBe(false); expect(x.instalados()).toEqual([]); expect(() => x.pedir(pedido())).toThrow('ainda não funciona neste sistema'); x.fechar(); });

  it('apagar um modelo deixa o que outro também usa, e não apaga o que está trabalhando', async () => {
    instalar(pasta, 'zimage');
    env = { MOTOR_PASSO_MS: '4000' };
    const { t } = e.pedir(pedido());
    expect(e.remover('klein4')).toBe(false);
    e.parar(t.id);
    expect(e.remover('klein4')).toBe(true);
    expect(readdirSync(join(pasta, 'modelos')).sort()).toEqual(['Qwen3-4B-Q4_K_M.gguf', 'RealESRGAN_x4plus.pth', 'ae.safetensors', 'z_image_turbo-Q6_K.gguf']);
    expect(e.instalados()).toEqual(['zimage', 'aumentar']);
    e.remover('zimage');
    expect(existsSync(join(pasta, 'motor-falso', 'sd-cli'))).toBe(true);
  });

  it('baixa o programa e o modelo, conferindo, e não baixa de novo o que já tem', async () => {
    rmSync(pasta, { recursive: true });
    mkdirSync(pasta);
    pediram.length = 0;
    expect(await e.instaladores.klein4.instalar()).toBe(true);
    expect(readFileSync(join(pasta, 'motor-falso', 'sd-cli'), 'utf8')).toBe('programa');
    expect(readFileSync(join(pasta, 'motor-falso', 'lib', 'ajuda.txt'), 'utf8')).toBe('oi');
    expect(pediram).toHaveLength(4);
    expect(await e.instaladores.zimage.instalar()).toBe(true);
    expect(pediram.slice(4).sort()).toEqual(['ae.safetensors', 'z_image_turbo-Q6_K.gguf']);
    expect(e.instalados()).toEqual(['klein4', 'zimage']);
    // O programa sai junto com o último modelo.
    e.remover('klein4');
    expect(existsSync(join(pasta, 'motor-falso'))).toBe(true);
    e.remover('zimage');
    expect(existsSync(join(pasta, 'motor-falso'))).toBe(false);
  });
});

describe('medir a máquina', () => {
  it('NVIDIA conta sozinha, e vale a maior', async () => { expect(await medirMaquina('win32', async (c) => (c === 'nvidia-smi' ? 'NVIDIA GeForce GT 1030, 2048\nNVIDIA GeForce RTX 3060, 12288\n' : ''))).toMatchObject({ placa: 'NVIDIA GeForce RTX 3060', placaMb: 12_288 }); });
  it('AMD e Intel no Windows saem do registro, e a do processador não conta', async () => {
    const reg = (nome: string, hex: string) => `HKEY_LOCAL_MACHINE\\SYSTEM\\x\\0000\r\n    DriverDesc    REG_SZ    ${nome}\r\n    HardwareInformation.qwMemorySize    REG_QWORD    ${hex}\r\n`;
    expect(await medirMaquina('win32', async (c) => (c === 'reg' ? `\r\n${reg('AMD Radeon RX 7600', '0x1ff000000')}\r\n${reg('AMD Radeon(TM) Graphics', '0x20000000')}` : ''))).toMatchObject({ placa: 'AMD Radeon RX 7600', placaMb: 8176 });
    expect(await medirMaquina('win32', async (c) => (c === 'reg' ? reg('Intel(R) UHD Graphics', '0x40000000') : ''))).toMatchObject({ placa: '', placaMb: 0 });
  });
});

describe('o Estúdio no aplicativo', () => {
  class PcFalso extends PcDeVerdade {
    abertos: string[] = [];
    override async abrirArquivo(c: string): Promise<void> { this.abertos.push(c); }
    override async estado() { return { cpu: 1, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
  }
  let base = '', app: Aplicativo, porta = 0, ws: WebSocket;
  const pc = new PcFalso(), chegou: DoServidor[] = [];
  const mandar = (m: DoCliente): void => { ws.send(JSON.stringify(m)); };
  const de = <T extends DoServidor['tipo']>(t: T) => chegou.filter((m): m is Extract<DoServidor, { tipo: T }> => m.tipo === t);
  const ultimo = () => de('atelie').at(-1)!.atelie;
  const pelaPorta = (caminho: string, cab: Record<string, string> = {}) => fetch(`http://127.0.0.1:${porta}${caminho}`, { headers: cab });
  /** O que a janela de verdade responde a cada arquivo. Nulo: ela diz que não abriu. */
  let janela: ((m: Extract<DoServidor, { tipo: 'abrir_midia' }>, cru: Buffer) => { pronta?: Buffer; visto: object } | null) | null = null;
  const atender = async (m: Extract<DoServidor, { tipo: 'abrir_midia' }>): Promise<void> => {
    const r = janela?.(m, Buffer.from(await (await pelaPorta(`/midia/${m.id}`)).arrayBuffer()));
    const postar = (onde: string, body: string | Uint8Array<ArrayBuffer>) => fetch(`http://127.0.0.1:${porta}/api/${onde}/${m.id}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}` }, body });
    if (r?.pronta) await postar('imagem', new Uint8Array(r.pronta));
    await postar('midia', JSON.stringify(r?.visto ?? { erro: 'formato' }));
  };
  const casa = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

  beforeAll(async () => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'atelie-app-')));
    mkdirSync(join(base, 'web'));
    writeFileSync(join(base, 'web', 'index.html'), 'oi');
    instalar(join(base, 'estudio'), 'klein4', 'sd15', 'aumentar', 'fast5', 'wan13', 'musica3p', 'moss2');
    Object.assign(process.env, { HOME: base, USERPROFILE: base });
    const deposito = new DepositoEmArquivo(join(base, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { primeiraVez: false, cerebro: 'comandos', atelie: { modelo: 'klein4' } }); });
    app = new Aplicativo({
      deposito, cofre: new Cofre(join(base, 'chaves')), pc, lugares: new Lugares(base, [], false), pastaDados: base, pastasPlugins: [], pastaWeb: join(base, 'web'), token: 't', versao: '9.9.9',
      // Outro teste pode abrir um ffmpeg agora, e o Estúdio esperaria ele fechar.
      programas: async () => '',
      estudio: { motor, motorDeSom, modelos, medir: async () => RTX, abrir: (_p, a, onde) => spawn(process.execPath, [MOTOR, ...a], { cwd: onde }) },
    });
    porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    // Aqui não tem janela para desenhar a miniatura. Ela diz isso na hora, e a imagem chega sem foto na conversa.
    ws.on('message', (m) => { const x = JSON.parse(String(m)) as DoServidor; chegou.push(x); if (x.tipo === 'abrir_midia') void atender(x); });
    await new Promise<void>((ok, nao) => { ws.on('open', ok); ws.on('error', nao); });
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(de('retrato').length).toBeGreaterThan(0));
  });
  afterAll(async () => { ws.close(); await app.fechar(); for (const [k, v] of Object.entries(casa)) if (v === undefined) delete process.env[k]; else process.env[k] = v; await vi.waitFor(() => { rmSync(base, { recursive: true, force: true }); }); });

  it('a tela pede, acompanha e recebe a imagem por um endereço sorteado', async () => {
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'criar', modelo: 'klein4', descricao: 'um gato', forma: 'deitada', quantas: 1, caprichar: true } });
    await vi.waitFor(() => expect(ultimo().trabalhos.at(-1)?.estado).toBe('pronto'), 15_000);
    const { id, nome } = ultimo().trabalhos.at(-1)!.imagens[0]!;
    expect(id).toMatch(/^[\w-]{32}$/);
    expect(JSON.stringify(ultimo().trabalhos)).not.toContain(base);
    const r = await pelaPorta(`/estudio/${id}`);
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect(Buffer.from(await r.arrayBuffer()).subarray(1, 4).toString()).toBe('PNG');
    expect((await pelaPorta(`/estudio/${'a'.repeat(32)}`)).status).toBe(404);
    expect((await pelaPorta('/estudio/..%2f..%2fdados.json')).status).not.toBe(200);
    // Foi um clique: a conversa não ganha mensagem, só um aviso.
    expect(de('resposta')).toEqual([]);
    expect(de('aviso').at(-1)).toMatchObject({ titulo: 'Estúdio', tom: 'ok' });
    mandar({ tipo: 'atelie', fazer: 'abrir', id });
    await vi.waitFor(() => expect(pc.abertos.at(-1)?.endsWith(nome)).toBe(true));
    expect(statSync(pc.abertos.at(-1)!).size).toBeGreaterThan(100);
  });

  it('muda uma da galeria, e não aceita caminho do disco vindo da tela', async () => {
    const id = ultimo().galeria[0]!.id, antes = ultimo().trabalhos.length;
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'mudar', modelo: 'klein4', descricao: 'de noite', forma: 'quadrada', quantas: 1, caprichar: false, de: id } });
    await vi.waitFor(() => { expect(ultimo().trabalhos.length).toBe(antes + 1); expect(ultimo().trabalhos.at(-1)!.estado).toBe('pronto'); }, 15_000);
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'mudar', modelo: 'klein4', descricao: 'x', forma: 'quadrada', quantas: 1, caprichar: false, de: join(base, 'dados.json') } });
    await vi.waitFor(() => expect(de('aviso').at(-1)).toMatchObject({ titulo: 'Criar imagem', texto: 'Escolha a imagem de partida.', tom: 'erro' }));
  });

  it('dá movimento a uma foto: a janela deixa ela do tamanho do vídeo, e passa o resultado para MP4', async () => {
    const MINI = '/9j/' + 'A'.repeat(60), pedidos: Array<Extract<DoServidor, { tipo: 'abrir_midia' }>> = [];
    const MP4 = Buffer.from('\0\0\0\x18ftypmp42 o filme');
    janela = (m, cru) => {
      pedidos.push(m);
      const visto = { duracao: 0, largura: 600, altura: 1200, de: 0, ate: 0, imagens: [MINI], falas: [], semSom: '' };
      if (m.emMp4) { expect(cru.toString('latin1', 0, 4)).toBe('RIFF'); return { pronta: MP4, visto }; }
      return { visto, ...(m.editar?.formato === 'png' ? { pronta: Buffer.from('\x89PNG\r\n\x1a\n do tamanho certo', 'latin1') } : m.editar ? { pronta: Buffer.from(MINI, 'base64') } : {}) };
    };
    const id = ultimo().galeria.find((g) => g.tipo !== 'video')!.id, antes = ultimo().trabalhos.length;
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'animar', modelo: 'fast5', descricao: 'pisca', forma: 'deitada', segundos: 3, quantas: 1, caprichar: false, de: id } });
    await vi.waitFor(() => { expect(ultimo().trabalhos.length).toBe(antes + 1); expect(ultimo().trabalhos.at(-1)!.estado).toBe('pronto'); }, 15_000);
    const t = ultimo().trabalhos.at(-1)!;
    expect(t.agora).toBe('');
    // Foto em pé, vídeo em pé: quem decide é ela, e não o formato que estava marcado.
    expect(pedidos.find((m) => m.editar?.formato === 'png')!.editar!.mudancas).toEqual([{ o: 'proporcao', l: 480, a: 832 }, { o: 'largura', px: 480 }]);
    const r = await pelaPorta(`/estudio/${t.imagens[0]!.id}`), parte = await pelaPorta(`/estudio/${t.imagens[0]!.id}`, { range: 'bytes=4-7' });
    expect([r.headers.get('content-type'), Buffer.from(await r.arrayBuffer()).equals(MP4)]).toEqual(['video/mp4', true]);
    expect([parte.status, await parte.text()]).toEqual([206, 'ftyp']);
    janela = null;
  });

  it.each([
    [{ fazer: 'animar', modelo: 'wan13', descricao: 'x' }, 'não parte de uma foto'], [{ fazer: 'video', modelo: 'fast5', descricao: '' }, 'Escreva como você quer o vídeo.'],
    [{ modelo: 'klein4', descricao: '  ' }, 'Escreva como você quer a imagem.'], [{ modelo: 'qwen21', descricao: 'x' }, 'ainda não foi baixado'],
    [{ fazer: 'mudar', modelo: 'sd15', descricao: 'x' }, 'não muda imagens prontas'], [{ modelo: 'klein4', descricao: 'criança nua' }, 'Isso eu não crio'],
  ])('o que não dá aparece para a pessoa: %j', async (p, texto) => {
    const antes = de('aviso').length;
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'criar', forma: 'quadrada', quantas: 1, caprichar: false, ...p } as never });
    await vi.waitFor(() => expect(de('aviso').length).toBeGreaterThan(antes));
    expect(de('aviso').at(-1)).toMatchObject({ titulo: 'Criar imagem', tom: 'erro', texto: expect.stringContaining(texto) as string });
  });

  it('lixo da tela não derruba nada', async () => {
    for (const pedido of [null, 7, {}, { fazer: 'apagar' }, { fazer: 'criar', modelo: '__proto__' }, { fazer: 'aumentar', modelo: 'klein4' }, { fazer: 'video', modelo: 'klein4', descricao: 'x' }, { fazer: 'criar', modelo: 'fast5', descricao: 'x' }]) mandar({ tipo: 'atelie', fazer: 'criar', pedido } as never);
    for (const fazer of ['baixar', 'remover', 'parar', 'ja', 'tirar']) mandar({ tipo: 'atelie', fazer, id: {}, modelo: 'constructor' } as never);
    const n = de('atelie').length;
    mandar({ tipo: 'atelie', fazer: 'olhar' });
    await vi.waitFor(() => expect(de('atelie').length).toBeGreaterThan(n));
  });

  it('baixar pela tela já deixa o modelo em uso', async () => {
    mandar({ tipo: 'atelie', fazer: 'baixar', modelo: 'zimage' });
    await vi.waitFor(() => expect(de('retrato').at(-1)!.retrato.config.atelie.modelo).toBe('zimage'), 15_000);
    expect(de('aviso').at(-1)!.texto).toContain('Z-Image Turbo está pronto');
  });

  it('pedindo por texto, a imagem chega na conversa', async () => {
    mandar({ tipo: 'falar', id: 'p', texto: 'cria uma imagem de um farol na chuva' });
    await vi.waitFor(() => { const c = de('confirmacao').at(-1); if (c) mandar({ tipo: 'confirmar', id: c.pedido.id, aceita: true }); expect(de('resposta').find((m) => m.id === 'p')?.texto).toContain('criei a imagem'); }, 20_000);
    expect(de('retrato').at(-1)!.retrato.atelie!.trabalhos.at(-1)!.titulo).toContain('farol');
    expect(de('confirmacao')).toEqual([]);
    // Quem abre a janela depois vê a resposta que apareceu, e não o recado que era só da IA.
    const outra = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` }), veio: string[] = [];
    outra.on('message', (m) => veio.push(String(m)));
    outra.on('open', () => outra.send(JSON.stringify({ tipo: 'entrar', token: 't' })));
    await vi.waitFor(() => expect(veio.find((x) => x.includes('"conversa_aberta"'))).toContain('criei a imagem'));
    expect(veio.find((x) => x.includes('"conversa_aberta"'))).not.toContain('não descreva');
    outra.close();
  });

  it('pedindo por texto, o vídeo chega na conversa com um quadro dele', async () => {
    const MINI = '/9j/' + 'B'.repeat(60);
    janela = (m) => (m.emMp4 ? { pronta: Buffer.from('\0\0\0\x18ftypmp42'), visto: { duracao: 3, largura: 64, altura: 32, de: 0, ate: 3, imagens: [MINI], falas: [], semSom: '' } } : null);
    mandar({ tipo: 'falar', id: 'v', texto: 'cria um vídeo de um farol na chuva' });
    await vi.waitFor(() => expect(de('resposta').find((m) => m.id === 'v')?.texto).toContain('criei um vídeo de 5 segundos'), 20_000);
    expect(de('fotos').find((m) => m.id === 'v')!.fotos).toMatchObject([{ mini: MINI, video: true, nome: expect.stringMatching(/^Vídeo .*\.mp4$/) as string }]);
    janela = null;
  });

  it('a última janela não sabe passar para MP4: vai para a que sabe, e se ela falhar, para a outra', async () => {
    const MINI = '/9j/' + 'C'.repeat(60), ordem: string[] = [], outras: WebSocket[] = [];
    janela = (m) => { if (m.emMp4) ordem.push('calada'); return m.emMp4 ? { pronta: Buffer.from('\0\0\0\x18ftypmp42'), visto: { duracao: 3, largura: 64, altura: 32, de: 0, ate: 3, imagens: [MINI], falas: [], semSom: '' } } : null; };
    for (const [nome, mp4] of [['sabe', true], ['nao sabe', false]] as const) {
      const w = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
      outras.push(w);
      w.on('message', (x) => { const m = JSON.parse(String(x)) as DoServidor; if (m.tipo === 'abrir_midia' && m.emMp4) { ordem.push(nome); void fetch(`http://127.0.0.1:${porta}/api/midia/${m.id}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}` }, body: JSON.stringify({ erro: 'sem codificador' }) }); } });
      await new Promise<void>((ok) => { w.once('open', () => { w.send(JSON.stringify({ tipo: 'entrar', token: 't', mp4 })); w.once('message', () => ok()); }); });
    }
    mandar({ tipo: 'falar', id: 'v2', texto: 'cria um vídeo de um barco no lago' });
    await vi.waitFor(() => expect(de('fotos').find((m) => m.id === 'v2')?.fotos).toMatchObject([{ mini: MINI, nome: expect.stringMatching(/\.mp4$/) as string }]), 20_000);
    expect(ordem).toEqual(['sabe', 'calada']);
    for (const w of outras) w.close();
    janela = null;
  });

  it('quem entrou por último sem dizer que é janela não segura o pedido', async () => {
    const ordem: string[] = [], outras: WebSocket[] = [];
    for (const [nome, mp4] of [['janela', { mp4: false }], ['programa', {}]] as const) {
      const w = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
      outras.push(w);
      w.on('message', (x) => { const m = JSON.parse(String(x)) as DoServidor; if (m.tipo === 'abrir_midia') { ordem.push(nome); if (nome === 'janela') void fetch(`http://127.0.0.1:${porta}/api/midia/${m.id}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}` }, body: JSON.stringify({ erro: 'x' }) }); } });
      await new Promise<void>((ok) => { w.once('open', () => { w.send(JSON.stringify({ tipo: 'entrar', token: 't', ...mp4 })); w.once('message', () => ok()); }); });
    }
    mandar({ tipo: 'falar', id: 'f9', texto: 'cria uma imagem de um farol' });
    await vi.waitFor(() => expect(de('resposta').find((m) => m.id === 'f9')).toBeDefined(), 15_000);
    await vi.waitFor(() => expect(ordem.length).toBeGreaterThan(0));
    expect(ordem).toEqual(['janela']);
    for (const w of outras) w.close();
  });

  it('pedindo por texto, a música chega na conversa e toca dali, em pedaços', async () => {
    mandar({ tipo: 'falar', id: 'm', texto: 'cria uma música de forró para festa junina' });
    await vi.waitFor(() => expect(de('resposta').find((m) => m.id === 'm')?.texto).toContain('criei uma música de 1 minuto'), 20_000);
    const [f] = de('fotos').find((m) => m.id === 'm')!.fotos;
    expect(f).toMatchObject({ mini: '', abrir: true, nome: expect.stringMatching(/^Música .*\.wav$/) as string });
    const r = await pelaPorta(`/estudio/${f!.som}`, { range: 'bytes=0-3' });
    expect([r.status, r.headers.get('content-type'), await r.text()]).toEqual([206, 'audio/wav', 'RIFF']);
    mandar({ tipo: 'abrir_captura', nome: f!.nome, pasta: false });
    await vi.waitFor(() => expect(pc.abertos.at(-1)).toMatch(/Música .*\.wav$/));
  });

  it('a tela pede um efeito, e modelo trocado de lugar não passa', async () => {
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'musica', modelo: 'moss2', descricao: 'x', forma: 'quadrada', quantas: 1, segundos: 5, caprichar: false } });
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'efeito', modelo: 'klein4', descricao: 'x', forma: 'quadrada', quantas: 1, segundos: 5, caprichar: false } });
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'efeito', modelo: 'moss2', descricao: 'porta rangendo', letra: 'não vai', forma: 'quadrada', quantas: 1, segundos: 10, caprichar: false } });
    await vi.waitFor(() => expect(ultimo().trabalhos.at(-1)).toMatchObject({ fazer: 'efeito', estado: 'pronto' }), 15_000);
    expect(ultimo().trabalhos.filter((t) => t.titulo === 'x')).toEqual([]);
    expect(de('aviso').at(-1)).toMatchObject({ texto: 'O efeito sonoro ficou pronto. Está na pasta Menoli, dentro de Músicas.' });
  });

  it('"abre o estúdio" abre a tela', async () => {
    mandar({ tipo: 'falar', id: 'q', texto: 'abre o estúdio' });
    await vi.waitFor(() => expect(de('abrir_atelie').at(-1)).toMatchObject({ ver: 'criar' }));
  });
});
