import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao } from '../nucleo/config';
import { ferramentasDeJanelas, type Janelas } from '../nucleo/ferramentas/janelas';
import { interpretar } from '../nucleo/intencoes';
import { ehAMinhaJanela, type AcaoDaMinhaJanela, type RespostaDaMinhaJanela } from '../nucleo/minhaJanela';

const falso = vi.hoisted(() => {
  const area = (x: number, width: number, height: number) => ({ x, y: 0, width, height });
  const A = { id: 1, bounds: area(0, 1920, 1080), workArea: area(0, 1920, 1040) };
  const B = { id: 2, bounds: area(1920, 1280, 720), workArea: area(1920, 1280, 680) };
  const lista = [A, B];
  return { A, B, lista, screen: { getAllDisplays: () => [...lista], getDisplayMatching: (r: { x: number }) => (r.x >= 1920 ? B : A) } };
});
vi.mock('electron', () => ({ screen: falso.screen }));
const { MinhaJanela } = await import('../app/minhaJanela');

const e = (frase: string) => interpretar(frase, new Date());
describe('a janela dele, por voz', () => {
  it.each<[string, AcaoDaMinhaJanela]>([
    ['fica em tela cheia', 'tela_cheia'], ['se coloca em tela cheia', 'tela_cheia'], ['Menoli, coloca você em tela cheia', 'tela_cheia'], ['tela cheia', 'tela_cheia'], ['coloca em tela cheia', 'tela_cheia'], ['entra em tela cheia', 'tela_cheia'], ['ocupa a tela toda', 'tela_cheia'],
    ['sai da tela cheia', 'sair_da_tela_cheia'], ['tira da tela cheia', 'sair_da_tela_cheia'], ['vai pro outro monitor', 'outro_monitor'], ['muda de monitor', 'outro_monitor'], ['se coloca no outro monitor', 'outro_monitor'],
    ['se minimiza', 'minimizar'], ['se maximiza', 'maximizar'], ['volta ao tamanho normal', 'restaurar'], ['fica do lado esquerdo', 'esquerda'], ['vai para a direita', 'direita'], ['vem pra frente', 'frente'],
  ])('"%s"', (frase, acao) => expect(e(frase.replace(/^Menoli, /, ''))).toEqual({ acao: 'mexer_janela', args: { janela: 'Menoli', acao } }));
  it('com um programa na frase, é com o programa', () => {
    expect(e('coloca o Chrome em tela cheia')).toEqual({ acao: 'mexer_janela', args: { janela: 'Chrome', acao: 'tela_cheia' } });
    expect(e('coloca o Discord no outro monitor')).toEqual({ acao: 'mexer_janela', args: { janela: 'Discord', acao: 'outro_monitor' } });
    for (const frase of ['coloca o vídeo em tela cheia', 'bota a música em tela cheia', 'vai para o site do outro monitor', 'como eu fico em tela cheia no jogo?']) expect(e(frase), frase).toBeNull();
  });
  it('reconhece a si mesmo pelo nome e por "você"', () => {
    expect(['Menoli', 'menoli agent', 'Jarbas', 'o Jarbas', 'janela do Jarbas', 'você', 'você mesmo', 'sua janela', 'a própria janela', 'sua própria janela', 'assistente'].filter((n) => !ehAMinhaJanela(n, 'Jarbas'))).toEqual([]);
    expect(['Chrome', 'Bloco de Notas', 'Menoli.txt', 'site do Menoli', 'Jarbas 2'].filter((n) => ehAMinhaJanela(n, 'Jarbas'))).toEqual([]);
  });
});

describe('arrumar janela', () => {
  const ctx = (nome = 'Menoli') => ({ deposito: { ler: () => ({ config: { ...configPadrao(), nome } }) } }) as never;
  const j = { id: '5', pid: 7, processo: 'Discord', nome: 'Discord', titulo: 'Discord', minimizada: false, protegida: false, ocupada: false };
  let pediu: string[]; let r: RespostaDaMinhaJanela;
  const pc = { listar: async () => [j], mover: async (_j: unknown, a: string) => { pediu.push(`fora:${a}`); return { antes: {}, ok: true }; }, repor: async () => undefined } as unknown as Janelas;
  const usar = async (args: object, nome?: string, comigo = true) => ferramentasDeJanelas(pc, comigo ? async (a) => { pediu.push(a); return r; } : undefined).find((f) => f.nome === 'mexer_janela')!.executar(args as never, ctx(nome));
  beforeEach(() => { pediu = []; r = ''; });

  it('a dele vai pelo aplicativo, e a dos outros pelo Windows', async () => {
    expect((await usar({ janela: 'Menoli', acao: 'tela_cheia' })).texto).toContain('estou em tela cheia');
    expect((await usar({ janela: 'Jarbas', acao: 'outro_monitor' }, 'Jarbas')).texto).toBe('Mudei de monitor.');
    await usar({ janela: 'Discord', acao: 'tela_cheia' });
    await usar({ janela: 'Discord', acao: 'sair_da_tela_cheia' });
    expect(pediu).toEqual(['tela_cheia', 'outro_monitor', 'fora:maximizar', 'fora:restaurar']);
  });
  it('conta quando não deu', async () => {
    r = 'um_monitor'; await expect(usar({ janela: 'você', acao: 'outro_monitor' })).rejects.toThrow('Só achei um monitor');
    r = 'nao_estava'; await expect(usar({ janela: 'você', acao: 'sair_da_tela_cheia' })).rejects.toThrow('não estava em tela cheia');
    await expect(usar({ janela: 'você', acao: 'tela_cheia' }, 'Menoli', false)).rejects.toThrow('aplicativo instalado');
  });
});

describe('no aplicativo', () => {
  class Janela {
    cheia = false; maxima = false; minimizada = false; morta = false; visivel = true; b = { x: 100, y: 50, width: 1000, height: 700 };
    isDestroyed = () => this.morta; isFullScreen = () => this.cheia; isMaximized = () => this.maxima;
    setFullScreen = (s: boolean) => { this.cheia = s; if (s) this.visivel = true; };
    maximize = () => { this.maxima = true; }; unmaximize = () => { this.maxima = false; }; minimize = () => { this.minimizada = true; };
    getBounds = () => this.b; setBounds = (r: typeof this.b) => { this.b = r; }; once = (_e: string, f: () => void) => f();
  }
  let j: Janela; let guardada: boolean; let mini: number; let eu: InstanceType<typeof MinhaJanela>;
  beforeEach(() => {
    j = new Janela(); guardada = false; mini = 0; falso.lista.splice(0, 9, falso.A, falso.B);
    eu = new MinhaJanela({ janela: () => j as never, mostrar: () => { guardada = false; j.visivel = true; j.minimizada = false; }, guardada: () => guardada, miniOutroMonitor: () => { mini++; return true; } });
  });

  it('entra e sai da tela cheia, por voz e pelo F11', async () => {
    expect([await eu.mexer('sair_da_tela_cheia'), await eu.mexer('tela_cheia'), j.cheia]).toEqual(['nao_estava', '', true]);
    expect([await eu.mexer('sair_da_tela_cheia'), j.cheia]).toEqual(['', false]);
    eu.alternar(); expect(j.cheia).toBe(true);
    eu.alternar(); expect(j.cheia).toBe(false);
  });
  it('do modo mini, volta grande para a tela cheia. O monitor quem troca é a janelinha', async () => {
    guardada = true;
    expect([await eu.mexer('minimizar'), await eu.mexer('sair_da_tela_cheia'), await eu.mexer('outro_monitor'), mini, guardada]).toEqual(['guardada', 'nao_estava', '', 1, true]);
    expect([await eu.mexer('tela_cheia'), guardada, j.cheia]).toEqual(['', false, true]);
  });
  it('troca de monitor cabendo nele, e segue em tela cheia ou maximizada', async () => {
    expect(await eu.mexer('outro_monitor')).toBe('');
    expect(j.b).toEqual({ x: 2020, y: 0, width: 1000, height: 680 });
    await eu.mexer('outro_monitor');
    expect(j.b).toEqual({ x: 100, y: 0, width: 1000, height: 680 });
    await eu.mexer('tela_cheia'); await eu.mexer('outro_monitor');
    expect([j.b.x, j.cheia]).toEqual([2020, true]);
    await eu.mexer('maximizar'); await eu.mexer('outro_monitor');
    expect([j.b.x, j.cheia, j.maxima]).toEqual([100, false, true]);
  });
  it('no Windows, espera a saída da tela cheia terminar antes de trocar de monitor', async () => {
    const de = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      // O Windows devolve a janela ao lugar antigo se ela muda na mesma hora em que sai da tela cheia.
      let saindo = false;
      j.setFullScreen = (s) => { if (j.cheia && !s) { saindo = true; setTimeout(() => { saindo = false; }); } j.cheia = s; };
      j.setBounds = (r) => { if (!saindo) j.b = r; };
      await eu.mexer('tela_cheia'); await eu.mexer('outro_monitor');
      expect([j.b.x, j.cheia]).toEqual([2020, true]);
    } finally { Object.defineProperty(process, 'platform', { value: de }); }
  });
  it('fica de um lado, minimiza e volta', async () => {
    await eu.mexer('tela_cheia'); await eu.mexer('direita');
    expect([j.b, j.cheia]).toEqual([{ x: 960, y: 0, width: 960, height: 1040 }, false]);
    await eu.mexer('esquerda'); expect(j.b).toEqual({ x: 0, y: 0, width: 960, height: 1040 });
    await eu.mexer('minimizar'); expect(j.minimizada).toBe(true);
    await eu.mexer('frente'); expect(j.minimizada).toBe(false);
  });
  it('com um monitor só, diz. E ação inventada ou janela fechada não faz nada', async () => {
    falso.lista.length = 1;
    expect(await eu.mexer('outro_monitor')).toBe('um_monitor');
    expect(await eu.mexer('formatar')).toBe('falhou');
    j.morta = true; expect(await eu.mexer('tela_cheia')).toBe('falhou');
  });
  it.each(['win32', 'darwin', 'linux'])('em %s, só some depois de sair da tela cheia', async (sistema) => {
    const de = process.platform;
    Object.defineProperty(process, 'platform', { value: sistema });
    try {
      let sumiu = 0;
      eu.foraDaCheia(() => { sumiu++; }); expect(sumiu).toBe(1);
      let saiu = () => undefined as void;
      j.once = (_e, f) => { saiu = f; };
      await eu.mexer('tela_cheia');
      eu.foraDaCheia(() => { sumiu++; });
      expect([j.cheia, sumiu]).toEqual([false, sistema === 'win32' ? 2 : 1]);
      saiu(); await vi.waitFor(() => expect(sumiu).toBe(2));
    } finally { Object.defineProperty(process, 'platform', { value: de }); }
  });
  it('o teleprompter devolve a janela como ela estava', async () => {
    eu.roteiro(true); expect([j.cheia, eu.noRoteiro]).toEqual([true, true]);
    eu.roteiro(false); expect([j.cheia, eu.noRoteiro]).toEqual([false, false]);
    await eu.mexer('tela_cheia');
    eu.roteiro(true); eu.roteiro(false);
    expect([j.cheia, eu.noRoteiro]).toEqual([true, false]);
  });
});
