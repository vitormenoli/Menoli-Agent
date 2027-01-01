import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { atalhosDaBarra, citados, digitando, filtrar } from '../nucleo/atalhos';
import { SEM_HABILIDADES } from '../nucleo/habilidades';
import { procurarNomes } from '../servidor/ferramentas/arquivos';
import { Lugares } from '../servidor/lugares';
import { cuidarDaFila, juntar, MAX_NA_FILA, pararFila, porNaFila, tirarDaFila, type NaFila } from '../src/fila';
import { definirEnvio, dizer, receber, useEstado } from '../src/estado';
import type { DoCliente } from '../nucleo/protocolo';

const tudo = { aparelho: undefined, projetos: [{ id: 'p1', nome: 'Loja nova', pasta: 'D:\\loja' }, { id: 'p2', nome: 'Canal', pasta: 'D:\\canal' }], projeto: 'p2', rotinas: [{ id: 'r', nome: 'Começar a live', passos: [] }], habilidades: { ...SEM_HABILIDADES(), ligadas: ['s1'], suas: [{ id: 's1', nome: 'Revisor de roteiro', descricao: 'Revisa' }, { id: 's2', nome: 'Desligada', descricao: 'x' }], usando: '' } } as unknown as Parameters<typeof atalhosDaBarra>[0];

describe('o que a pessoa está digitando', () => {
  it('a barra só vale no começo do campo, e o @ no começo de uma palavra', () => {
    expect(digitando('/pla', 4)).toEqual({ tipo: '/', termo: 'pla', de: 0 });
    expect(digitando('/', 1)).toEqual({ tipo: '/', termo: '', de: 0 });
    for (const t of ['/planejar a festa', 'e/ou', 'veja /etc/hosts', '/home/eu', 'manda para ana@casa.com', 'custa 10 @ ']) expect(digitando(t, t.length), t).toBeNull();
    expect(digitando('revisa o @rot e me fala', 13)).toEqual({ tipo: '@', termo: 'rot', de: 9 });
    expect(digitando('@', 1)).toEqual({ tipo: '@', termo: '', de: 0 });
  });
});

describe('a barra', () => {
  it('mostra projetos, rotinas e só as habilidades ligadas', () => {
    const ids = atalhosDaBarra(tudo).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['planejar', 'nova', 'projeto-loja-nova', 'projeto-sair', 'comecar-a-live', 'revisor-de-roteiro', 'conectores']));
    expect(ids).not.toContain('projeto-canal');
    expect(ids).not.toContain('desligada');
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('/mudancas só aparece quando há o que ver, e abre o pedido mais novo', () => {
    const x = (id: string, mais: object) => ({ id, podeDesfazer: true, ...mais });
    const abre = (...atividades: object[]) => atalhosDaBarra({ ...tudo, atividades: atividades as never }).find((a) => a.id === 'mudancas')?.faz;
    const dif = { caminho: 'a', mais: 1, menos: 0 };
    expect(abre(x('1', { pedido: 'sem' }), x('2', { pedido: 'p2', dif }), x('3', { pedido: 'p1', dif }))).toEqual({ tipo: 'mudancas', id: 'p2' });
    expect(abre(x('1', { pedido: 'p1', dif, podeDesfazer: false }))).toBeUndefined();
    expect(abre()).toBeUndefined();
  });
  it('no celular não oferece o que é do computador', () => {
    const ids = atalhosDaBarra({ ...tudo, aparelho: {} as never }).map((a) => a.id);
    expect(ids).toContain('planejar');
    for (const id of ['agentes', 'conectores', 'pastas']) expect(ids).not.toContain(id);
  });
  it('quem começa com o que foi digitado vem primeiro, com ou sem acento', () => {
    const lista = atalhosDaBarra(tudo);
    expect(filtrar(lista, 'pro').map((a) => a.id).slice(0, 2)).toEqual(['projeto-loja-nova', 'projeto-sair']);
    expect(filtrar(lista, 'começar')[0]?.id).toBe('comecar-a-live');
    expect(filtrar(lista, 'zzz')).toEqual([]);
  });
});

describe('o @', () => {
  it('um agente sozinho vira um pedido para ele, e um arquivo entra com o caminho inteiro', () => {
    expect(citados([{ id: '1', nome: 'Revisor' }], [], 'rev', true)[0]?.texto).toBe('Pede para o agente Revisor: ');
    expect(citados([{ id: '1', nome: 'Revisor' }], [], 'rev', false)[0]?.texto).toBe('o agente Revisor ');
    expect(citados([], [{ caminho: 'C:\\site\\app.ts', pasta: false }, { caminho: 'C:\\site', pasta: true }], 'app#L10-40', false).map((x) => x.texto)).toEqual(['"C:\\site\\app.ts" (linhas 10 a 40) ', '"C:\\site" ']);
    const muitos = Array.from({ length: 9 }, (_, i) => ({ caminho: `/p/ata${i}.md`, pasta: false }));
    const ata = { uri: 'n://1', nome: 'Ata de terça', descricao: 'Reunião', conector: { id: 'notas', nome: 'Notas' } };
    expect(citados([], muitos, 'ata', false)).toHaveLength(9);
    expect(citados([], muitos, 'ata', false, [ata]).slice(-2)).toMatchObject([{ nome: 'ata4.md' }, { id: 'recurso:notas:n://1', nome: 'Ata de terça', dica: 'Notas: Reunião', texto: '@[Notas: Ata de terça] ' }]);
    expect(digitando('resume @[Notas: Ata de terça] ', 30)).toBeNull();
    expect(citados([], [{ caminho: 'C:\\Meus vídeos\\corte.mp4', pasta: false }, { caminho: '/home/eu/site/', pasta: true }], 'x', false)).toEqual([
      { id: 'C:\\Meus vídeos\\corte.mp4', nome: 'corte.mp4', dica: 'C:\\Meus vídeos', texto: '"C:\\Meus vídeos\\corte.mp4" ' },
      { id: '/home/eu/site/', nome: 'site', dica: 'Pasta em /home/eu', texto: '"/home/eu/site" ' },
    ]);
  });
  it('acha pelo nome só dentro da pasta, e não mostra o que guarda senha', async () => {
    const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-campo-')));
    mkdirSync(join(pasta, 'roteiros'));
    mkdirSync(join(pasta, 'node_modules'));
    for (const n of ['roteiros/roteiro novo.md', 'roteiros/id_rsa', 'node_modules/roteiro.js', 'foto.png']) writeFileSync(join(pasta, n), 'x');
    const sinal = new AbortController().signal;
    const achar = async (t: string) => (await procurarNomes(t, [pasta], new Lugares(pasta, [], false), sinal)).map((x) => `${x.pasta ? 'pasta ' : ''}${x.caminho.slice(pasta.length + 1).replaceAll('\\', '/')}`).sort();
    expect(await achar('roteiro')).toEqual(['pasta roteiros', 'roteiros/roteiro novo.md']);
    expect(await achar('id_rsa')).toEqual([]);
    expect(await achar('')).toEqual(['foto.png', 'pasta roteiros', 'roteiros/roteiro novo.md']);
    await rm(pasta, { recursive: true, force: true });
  });
});

describe('a fila', () => {
  const inicio = useEstado.getState();
  let mandados: string[];
  let largar: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    useEstado.setState({ ...inicio, ligado: 'sim', servidor: 'pensando', fila: [], filaParada: '', falas: [] }, true);
    mandados = [];
    largar = cuidarDaFila((x: NaFila) => { mandados.push(x.texto); useEstado.setState({ servidor: 'pensando' }); });
  });
  afterEach(() => { largar(); vi.useRealTimers(); });
  const terminou = () => { useEstado.setState({ servidor: 'dormindo' }); vi.advanceTimersByTime(400); };

  it('manda um de cada vez, na ordem, quando ele termina', () => {
    porNaFila(' um ', [], []); porNaFila('dois', [], []);
    vi.advanceTimersByTime(2000);
    expect(mandados).toEqual([]);
    terminou();
    expect(mandados).toEqual(['um']);
    terminou();
    expect(mandados).toEqual(['um', 'dois']);
  });
  it('espera a voz calar e o cartão fechar', () => {
    porNaFila('um', [], []);
    useEstado.setState({ falando: true, confirmacao: { id: 'c' } as never });
    terminou();
    useEstado.setState({ falando: false }); vi.advanceTimersByTime(400);
    expect(mandados).toEqual([]);
    useEstado.setState({ confirmacao: null }); vi.advanceTimersByTime(400);
    expect(mandados).toEqual(['um']);
  });
  it('interrompido ou com erro, o resto espera a pessoa', () => {
    porNaFila('um', [], []); pararFila('interrompido');
    terminou();
    expect(mandados).toEqual([]);
    expect(useEstado.getState().filaParada).toBe('interrompido');
    // Pôr mais um é sinal de que ela quer continuar.
    porNaFila('dois', [], []); vi.advanceTimersByTime(400);
    expect(mandados).toEqual(['um']);
    useEstado.setState({ falas: [{ id: 'x', de: 'assistente', texto: 'Sem internet.', pronta: true, erro: true }] });
    terminou();
    expect(mandados).toEqual(['um']);
    expect(useEstado.getState().filaParada).toBe('erro');
    tirarDaFila(useEstado.getState().fila[0]!.id);
    expect(useEstado.getState()).toMatchObject({ fila: [], filaParada: '' });
  });
  describe('juntar ao pedido em andamento', () => {
    let foi: DoCliente[];
    beforeEach(() => { foi = []; definirEnvio((m) => { foi.push(m); }); });
    afterEach(() => definirEnvio(() => undefined));
    const fila = () => useEstado.getState().fila;

    it('"aliás" vai na hora, e só sai da fila quando entra mesmo', () => {
      dizer('faz um cartaz');
      const { id } = foi[0] as Extract<DoCliente, { tipo: 'falar' }>;
      porNaFila('aliás, em azul', [], []);
      const vez = fila()[0]!.id;
      expect(foi[1]).toEqual({ tipo: 'juntar', vez, texto: 'aliás, em azul' });
      expect(fila()).toHaveLength(1);
      receber({ tipo: 'juntou', id, texto: 'aliás, em azul' });
      receber({ tipo: 'juntar_fim', vez, deu: true, texto: 'aliás, em azul' });
      expect(fila()).toEqual([]);
      expect(useEstado.getState().falas.find((f) => f.id === `${id}v`)!.texto).toBe('faz um cartaz\n\naliás, em azul');
      terminou();
      expect(mandados).toEqual([]);
    });
    it('se não entrou, vai na vez dele, e só quem clicou fica sabendo', () => {
      porNaFila('aliás, em azul', [], []);
      receber({ tipo: 'juntar_fim', vez: fila()[0]!.id, deu: false, texto: '' });
      const antes = useEstado.getState().recados.length;
      juntar(fila()[0]!);
      expect(useEstado.getState().juntando).toBe(fila()[0]!.id);
      receber({ tipo: 'juntar_fim', vez: fila()[0]!.id, deu: false, texto: '' });
      expect(useEstado.getState().juntando).toBe(0);
      expect(useEstado.getState().recados.length).toBe(antes + 1);
      terminou();
      expect(mandados).toEqual(['aliás, em azul']);
    });
    it('outro pedido, um com anexo ou um depois de outros só espera', () => {
      porNaFila('aliás, usa isto', ['texto colado'], []); porNaFila('abre o YouTube', [], []); porNaFila('aliás, em azul', [], []);
      expect(foi).toEqual([]);
    });
  });
  it('tem limite', () => {
    for (let i = 0; i < MAX_NA_FILA; i++) expect(porNaFila(`${i}`, [], [])).toBe(true);
    expect(porNaFila('mais', [], [])).toBe(false);
  });
});
