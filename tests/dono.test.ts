import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { destoa, ehDono, falouAFrase, FRASES_DO_DONO, juntarVozes, semelhanca, type Rigor } from '../nucleo/dono';
import { Cofre } from '../servidor/cofre';
import { VozDoDono } from '../servidor/voz/dono';

const voz = (...n: number[]) => Float32Array.from(n);
const EU = voz(1, 0.1, 0);
const OUTRO = voz(0, 0.1, 1);

describe('comparar vozes', () => {
  it('mesma direção vale 1, e tamanhos diferentes nunca combinam', () => {
    expect(semelhanca(voz(1, 2), voz(2, 4))).toBeCloseTo(1);
    expect(semelhanca(voz(1, 0), voz(1, 0, 0))).toBe(0);
    expect(semelhanca(voz(0, 0), voz(0, 0))).toBe(0);
  });
  it('fala curta tem folga e a exigência muda o corte', () => {
    expect([ehDono(0.4, 3, 'normal'), ehDono(0.4, 0.8, 'normal'), ehDono(0.4, 3, 'solto'), ehDono(0.5, 3, 'rigoroso')]).toEqual([false, true, true, false]);
  });
  it('acha a frase que veio de outra pessoa', () => {
    expect(destoa([EU, EU, OUTRO, EU, EU])).toBe(2);
    expect(destoa([EU, EU, EU, EU, EU])).toBe(-1);
    expect(semelhanca(juntarVozes([EU, EU]), EU)).toBeCloseTo(1);
  });
  it('só vale a frase pedida, mesmo com um erro ou outro', () => {
    expect(falouAFrase('hoje quero organizar as minhas tarefas e deixar o dia mais leve', FRASES_DO_DONO[0])).toBe(true);
    expect(falouAFrase('e agora voltamos com o jogo no segundo tempo', FRASES_DO_DONO[0])).toBe(false);
  });
});

describe('só a minha voz', () => {
  let pasta: string;
  let cfg: { ligado: boolean; rigor: Rigor; nome: string; grafias: string[] };
  let dono: VozDoDono;
  let aprendeu: number;
  const cofre = () => new Cofre(join(pasta, 'voz-dono.bin'));
  // Gravar cifrado abre um PowerShell a cada vez, então só o teste de guardar usa o cofre de verdade.
  const semDisco = () => Object.assign(cofre(), { definir: async () => undefined });
  const novo = (onde: Cofre = semDisco()) => new VozDoDono({ cofre: onde, aoMudar: () => undefined, cfg: () => cfg, instalado: () => true });
  const fala = (texto: string, vetor?: Float32Array, segundos = 3) => dono.filtrar({ tipo: 'fala', texto, volume: 0.1, ms: 5, ...(vetor ? { vetor, segundos } : {}) }, () => { aprendeu++; });
  const ensinar = async () => { dono.comecar(); for (let i = 0; i < 5; i++) fala(dono.estado().aprendendo!.frase, EU); await vi.waitFor(() => expect(dono.estado().temPerfil).toBe(true), 8000); };
  beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'dono-')); cfg = { ligado: true, rigor: 'normal', nome: 'Menoli', grafias: [] }; aprendeu = 0; dono = novo(); });
  afterEach(() => { dono.convidar(false); rmSync(pasta, { recursive: true, force: true }); vi.useRealTimers(); });

  it('sem ensinar, ouve todo mundo e não carrega o modelo', () => {
    expect(fala('oi', OUTRO)).toEqual({ tipo: 'fala', texto: 'oi', volume: 0.1, ms: 5 });
    expect(dono.precisaDoModelo).toBe(false);
  });
  it('aprende, ignora os outros sem contar o que disseram e a medida nunca sai', async () => {
    await ensinar();
    expect(aprendeu).toBe(1);
    expect(fala('abre o navegador', OUTRO)).toEqual({ tipo: 'fala', texto: '', volume: 0.1, ms: 5, outra: true });
    expect(fala('abre o navegador', EU)).toEqual({ tipo: 'fala', texto: 'abre o navegador', volume: 0.1, ms: 5 });
    expect(JSON.stringify(dono.estado())).not.toMatch(/vetor|perfil":\s*[[{]/);
  });
  it('qualquer pessoa pode mandar parar', async () => {
    await ensinar();
    expect([fala('para', OUTRO), fala('Menoli, para', OUTRO), fala('Manolo para.', OUTRO)]).toMatchObject([{ texto: 'para' }, { texto: 'para' }, { texto: 'para' }]);
    expect(fala('manda isso agora mesmo para', OUTRO)).toMatchObject({ outra: true });
  });
  it('não aprende com a TV, com fala curta nem com outra pessoa no meio', async () => {
    dono.comecar();
    fala('o segundo tempo do jogo já vai começar', EU);
    fala(dono.estado().aprendendo!.frase, EU, 0.9);
    expect(dono.estado().aprendendo).toMatchObject({ feitas: 0, recado: expect.stringMatching(/inteira/) });
    for (let i = 0; i < 5; i++) fala(dono.estado().aprendendo!.frase, i === 2 ? OUTRO : EU);
    expect(dono.estado().aprendendo).toMatchObject({ feitas: 4, recado: expect.stringMatching(/diferente/) });
    fala(dono.estado().aprendendo!.frase, EU);
    await vi.waitFor(() => expect(dono.estado().temPerfil).toBe(true), 8000);
    expect(fala('oi', OUTRO)).toMatchObject({ outra: true });
  });
  it('convidado fala por 10 minutos e o filtro volta sozinho', async () => {
    await ensinar();
    vi.useFakeTimers();
    expect(dono.convidar(true)).toBe(true);
    expect(fala('oi', OUTRO)).toMatchObject({ texto: 'oi' });
    vi.advanceTimersByTime(10 * 60_000 + 1);
    expect(fala('oi', OUTRO)).toMatchObject({ outra: true });
    expect(dono.convidar(false)).toBe(true);
    cfg.ligado = false;
    expect([dono.convidar(true), dono.convidar(false)]).toEqual([false, false]);
  });
  it('guarda para a próxima vez, cifrado no Windows, e apaga de verdade', async () => {
    dono = novo(cofre());
    await ensinar();
    const arquivo = join(pasta, 'voz-dono.bin');
    if (process.platform === 'win32') expect(readFileSync(arquivo, 'utf8')).toMatch(/^dpapi:/);
    dono = novo(cofre());
    await dono.abrir();
    expect(fala('oi', OUTRO)).toMatchObject({ outra: true });
    await dono.esquecer();
    expect([existsSync(arquivo), dono.estado().temPerfil, fala('oi', OUTRO).tipo]).toEqual([false, false, 'fala']);
  });
}, 20_000);
