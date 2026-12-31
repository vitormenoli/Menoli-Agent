import { mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ehSoSite, falarGatilho, gatilhoDoDisco, lerGatilho, type Gatilho, type ProgramaAberto } from '../nucleo/gatilhos';
import { pedidoDeRotina } from '../nucleo/rotinas';
import type { Rotina } from '../nucleo/tipos';
import WebSocket from 'ws';
import { juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { Gatilhos } from '../servidor/gatilhos';

describe('entender o acontecimento', () => {
  it.each<[string, Gatilho]>([
    ['quando eu abrir o OBS', { tipo: 'abriu', alvo: 'OBS' }],
    ['toda vez que eu abrir o Visual Studio Code', { tipo: 'abriu', alvo: 'Visual Studio Code' }],
    ['ao abrir o Premiere', { tipo: 'abriu', alvo: 'Premiere' }],
    ['sempre que o OBS fechar', { tipo: 'fechou', alvo: 'OBS' }],
    ['quando o Blender fechar', { tipo: 'fechou', alvo: 'Blender', umaVez: true }],
    ['só uma vez, quando eu abrir o OBS', { tipo: 'abriu', alvo: 'OBS', umaVez: true }],
    ['quando chegar um arquivo em Downloads', { tipo: 'chegou', alvo: 'Downloads' }],
    ['sempre que aparecer arquivo novo na pasta Vídeos', { tipo: 'chegou', alvo: 'Vídeos' }],
    ['quando terminar um download', { tipo: 'chegou', alvo: 'Downloads' }],
    ['quando eu ligar o PC', { tipo: 'ligou', alvo: '' }],
    ['quando eu voltar pro computador', { tipo: 'voltou', alvo: '' }],
  ])('%s', (texto, g) => {
    expect(lerGatilho(texto)).toEqual(g);
    // A frase que aparece no cartão precisa querer dizer a mesma coisa.
    expect(lerGatilho(falarGatilho(g))).toEqual(g);
  });

  it('o que não dá para notar não vira gatilho', () => {
    for (const t of ['quando eu abrir uma pasta', 'quando a live terminar', 'quando ele abrir', 'quando eu abrir o OBS amanhã às 8', 'se eu abrir o OBS', 'quando der', 'abre o OBS']) expect(lerGatilho(t), t).toBeNull();
    expect(ehSoSite(lerGatilho('quando eu abrir o YouTube')!)).toBe(true);
    expect(ehSoSite(lerGatilho('quando eu abrir o Chrome')!)).toBe(false);
  });

  it('só aceita do disco o que conhece', () => {
    expect(gatilhoDoDisco({ tipo: 'abriu', alvo: 'OBS', umaVez: true, outro: 1 })).toEqual({ tipo: 'abriu', alvo: 'OBS', umaVez: true });
    for (const v of [null, 'abriu', { tipo: 'abriu' }, { tipo: 'explodiu', alvo: 'x' }, { tipo: 'chegou', alvo: '  ' }]) expect(gatilhoDoDisco(v)).toBeNull();
  });

  it('a frase inteira vira o pedido de salvar', () => {
    const agora = new Date(2026, 11, 30, 10);
    expect(pedidoDeRotina('sempre que eu abrir o OBS, fecha o Discord e abre o Spotify', agora)).toEqual({ acao: 'salvar_rotina', args: { nome: 'OBS aberto', passos: 'fecha o Discord\nabre o Spotify', quando: 'sempre que OBS abrir' } });
    expect(pedidoDeRotina('quando eu fechar o Premiere abre o Spotify', agora)).toMatchObject({ acao: 'salvar_rotina', args: { passos: 'abre o Spotify', quando: 'sempre que Premiere fechar' } });
    expect(pedidoDeRotina('quando chegar arquivo em Downloads, me avisa', agora)).toMatchObject({ acao: 'salvar_rotina', args: { passos: 'diz Chegou arquivo em Downloads' } });
    // Só um aviso de agora é do vigia, que confere se o programa está aberto.
    expect(pedidoDeRotina('quando o Blender fechar, me avisa', agora)).toEqual({ acao: 'vigiar', args: { tipo: 'programa', alvo: 'Blender' } });
    // Um nome dito pela pessoa continua sendo um nome.
    expect(pedidoDeRotina('quando eu falar modo live, abre o OBS', agora)).toMatchObject({ acao: 'salvar_rotina', args: { nome: 'modo live' } });
  });
});

describe('notar o que aconteceu', () => {
  let rotinas: Rotina[];
  let relogio: number;
  let livre: boolean;
  let feitos: Array<[string, string[]]>;
  let avisos: string[];
  let contar: ((l: ProgramaAberto[]) => void) | null;
  let pasta: string;
  let g: Gatilhos;
  const nova = (id: string, gatilho: Gatilho, extra: Partial<Rotina> = {}): Rotina => ({ id, nome: id, passos: ['abre o OBS'], ligada: true, criadaEm: '2026-12-30T10:00:00Z', gatilho, ...extra });
  const abertos = (...nomes: string[]) => contar!(nomes.map((n) => { const [processo, nome = ''] = n.split('='); return { processo: processo!, nome }; }));
  const nomes = () => feitos.map(([id]) => id);

  beforeEach(() => {
    rotinas = []; relogio = 1_800_000_000_000; livre = true; feitos = []; avisos = []; contar = null;
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'gatilhos-')));
    g = new Gatilhos({
      rotinas: () => rotinas, agora: () => relogio,
      disparar: (id, chegaram) => { if (livre) feitos.push([id, chegaram]); return livre; },
      pausar: (r, porque) => { r.ligada = false; avisos.push(`pausou ${r.id}: ${porque}`); },
      pular: (r) => avisos.push(`pulou ${r.id}`),
      pasta: async () => pasta,
      programas: (aoMudar) => { contar = aoMudar; return { fechar: () => { contar = null; } }; },
    });
  });
  afterEach(() => { g.fechar(); rmSync(pasta, { recursive: true, force: true }); });

  it('só olha os programas quando uma rotina ligada espera por um', async () => {
    rotinas = [nova('a', { tipo: 'abriu', alvo: 'OBS' }, { ligada: false })];
    await g.tique();
    expect(contar).toBeNull();
    rotinas[0]!.ligada = true;
    await g.tique();
    expect(contar).not.toBeNull();
    rotinas = [];
    await g.tique();
    expect(contar).toBeNull();
  });

  it('o que já estava aberto não conta. Abrir e fechar contam uma vez cada', async () => {
    rotinas = [nova('abriu', { tipo: 'abriu', alvo: 'OBS' }), nova('fechou', { tipo: 'fechou', alvo: 'OBS' })];
    await g.tique();
    abertos('explorer', 'obs64=OBS Studio');
    abertos('explorer', 'obs64=OBS Studio', 'chrome');
    expect(feitos).toEqual([]);
    abertos('explorer');
    abertos('explorer', 'chrome');
    expect(nomes()).toEqual(['fechou']);
    abertos('explorer', 'obs64=OBS Studio');
    abertos('explorer', 'obs64=OBS Studio', 'chrome');
    expect(nomes()).toEqual(['fechou', 'abriu']);
  });

  it('um serviço parecido que fica aberto não segura a Steam', async () => {
    rotinas = [nova('abriu', { tipo: 'abriu', alvo: 'Steam' }), nova('fechou', { tipo: 'fechou', alvo: 'Steam' })];
    await g.tique();
    abertos('SteamService=Steam Client Service');
    expect(feitos).toEqual([]);
    abertos('SteamService=Steam Client Service', 'steam=Steam');
    expect(nomes()).toEqual(['abriu']);
    abertos('SteamService=Steam Client Service');
    expect(nomes()).toEqual(['abriu', 'fechou']);
  });

  it('uma rotina criada com o programa aberto espera a próxima vez', async () => {
    rotinas = [nova('a', { tipo: 'abriu', alvo: 'Discord' })];
    await g.tique();
    abertos('obs64=OBS Studio');
    rotinas = [...rotinas, nova('b', { tipo: 'abriu', alvo: 'OBS' })];
    await g.tique();
    abertos('obs64=OBS Studio', 'chrome');
    expect(feitos).toEqual([]);
  });

  it('arquivo novo só conta quando para de crescer, e os que baixam ficam de fora', async () => {
    rotinas = [nova('a', { tipo: 'chegou', alvo: 'Downloads' })];
    writeFileSync(join(pasta, 'velho.txt'), 'x');
    await g.tique();
    writeFileSync(join(pasta, 'foto.png.crdownload'), 'abc');
    writeFileSync(join(pasta, 'desktop.ini'), 'x');
    await g.tique(); await g.tique();
    expect(feitos).toEqual([]);
    renameSync(join(pasta, 'foto.png.crdownload'), join(pasta, 'foto.png'));
    await g.tique();
    writeFileSync(join(pasta, 'foto.png'), 'abcdef');
    await g.tique();
    expect(feitos).toEqual([]);
    await g.tique(); await g.tique();
    expect(feitos).toEqual([['a', [join(pasta, 'foto.png')]]]);
  });

  it('ocupado, espera a vez. Depois de dois minutos, avisa que pulou', async () => {
    rotinas = [nova('a', { tipo: 'voltou', alvo: '' })];
    livre = false;
    g.voltou();
    relogio += 60_000;
    livre = true;
    await g.tique();
    expect(nomes()).toEqual(['a']);
    livre = false;
    g.voltou();
    relogio += 121_000;
    await g.tique();
    expect(avisos).toEqual(['pulou a']);
    livre = true;
    await g.tique();
    expect(nomes()).toEqual(['a']);
  });

  it('uma rotina que se causa sozinha é pausada', () => {
    rotinas = [nova('a', { tipo: 'voltou', alvo: '' })];
    for (let i = 0; i < 12; i++) { g.voltou(); relogio += 5000; }
    expect(feitos).toHaveLength(8);
    expect(avisos).toEqual(['pausou a: rodou 8 vezes em 10 minutos']);
  });

  it('abrir o Menoli de novo logo depois não é ligar o PC', () => {
    rotinas = [nova('a', { tipo: 'ligou', alvo: '' }, { disparou: new Date(relogio - 60_000).toISOString() }), nova('b', { tipo: 'ligou', alvo: '' })];
    g.ligou();
    expect(nomes()).toEqual(['b']);
    relogio += 11 * 60_000;
    g.ligou();
    expect(nomes()).toEqual(['b', 'a', 'b']);
  });
});

describe('no servidor', () => {
  it('cria falando, roda quando o programa abre, e recusa pasta que não foi liberada', async () => {
    const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'gatilhos-app-')));
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos', acessoArquivos: 'pastas', pastasBusca: [] }); });
    let contar: ((l: ProgramaAberto[]) => void) | null = null;
    const app = new Aplicativo({
      deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [],
      lugares: new Lugares(pasta, [], false), abertos: (aoMudar) => { contar = aoMudar; return { fechar: () => { contar = null; } }; },
    });
    const porta = await app.iniciar(0);
    const s = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    const falas: string[] = [];
    const mandar = (m: DoCliente) => s.send(JSON.stringify(m));
    s.on('message', (cru) => {
      const m = JSON.parse(cru.toString()) as DoServidor;
      if (m.tipo === 'resposta') falas.push(m.texto);
      if (m.tipo === 'confirmacao') mandar({ tipo: 'confirmar', id: m.pedido.id, aceita: true });
    });
    try {
      await new Promise((ok) => s.once('open', ok));
      mandar({ tipo: 'entrar', token: 't' });
      mandar({ tipo: 'falar', id: '1', texto: 'sempre que eu abrir o OBS, diz Boa live' });
      await vi.waitFor(() => expect(falas.at(-1)).toContain('sempre que OBS abrir'), { timeout: 8000 });
      await vi.waitFor(() => expect(contar).not.toBeNull(), { timeout: 8000 });
      contar!([{ processo: 'explorer', nome: '' }]);
      contar!([{ processo: 'explorer', nome: '' }, { processo: 'obs64', nome: 'OBS Studio' }]);
      await vi.waitFor(() => expect(falas.at(-1)).toBe('Boa live'), { timeout: 8000 });
      mandar({ tipo: 'falar', id: '2', texto: `sempre que chegar arquivo na pasta ${join(tmpdir(), 'nao-liberada')}, diz Oi` });
      await vi.waitFor(() => expect(falas).toHaveLength(3), { timeout: 8000 });
      expect(deposito.ler().rotinas).toHaveLength(1);
    } finally {
      s.close();
      await app.fechar();
      rmSync(pasta, { recursive: true, force: true });
    }
    expect(contar).toBeNull();
  }, 30_000);
});
