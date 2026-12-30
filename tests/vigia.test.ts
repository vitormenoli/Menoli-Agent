import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ferramentasDeVigia, Vigia, type AvisoVigia } from '../nucleo/ferramentas/vigia';
import { interpretar } from '../nucleo/intencoes';
import { estaVivo, OlheiroDoPc, processosDoPc } from '../servidor/ferramentas/vigia';
import { Lugares, type Acesso } from '../servidor/lugares';

const p = (t: string) => interpretar(t, new Date(2026, 11, 30, 15));

describe('frases', () => {
  it.each(['me avisa quando o download terminar', 'Avisa quando terminar de baixar, por favor', 'me avisa quando os downloads acabarem', 'fica de olho no download', 'me avisa assim que o jogo terminar de baixar'])('download: %s', (t) => expect(p(t)).toEqual({ acao: 'vigiar', args: { tipo: 'download' } }));
  it.each(['me avisa quando o render terminar', 'me avisa quando a renderização acabar pra mim', 'me avisa quando o vídeo ficar pronto', 'avisa quando o Premiere terminar de exportar', 'me avisa quando terminar de renderizar', 'fica de olho no render'])('render: %s', (t) => expect(p(t)).toEqual({ acao: 'vigiar', args: { tipo: 'arquivo' } }));
  it('com pasta e com programa', () => {
    expect(p('me avisa quando o render da pasta D:\\Exportados terminar')).toEqual({ acao: 'vigiar', args: { tipo: 'arquivo', alvo: 'D:\\Exportados' } });
    expect(p('me avisa quando o Blender fechar')).toEqual({ acao: 'vigiar', args: { tipo: 'programa', alvo: 'Blender' } });
  });
  it('ver e parar', () => {
    expect(p('o que você está vigiando?')?.acao).toBe('ver_vigias');
    expect(p('para de vigiar')).toEqual({ acao: 'parar_de_vigiar', args: {} });
    expect(p('para de vigiar o download')).toEqual({ acao: 'parar_de_vigiar', args: { alvo: 'download' } });
  });
  it('lembrete com hora continua lembrete, e o que não dá para saber não vira vigia', () => {
    expect(p('me avisa às 18h de desligar o render')?.acao).toBe('criar_lembrete');
    for (const t of ['me avisa quando ele fechar', 'me avisa quando a Ana chegar', 'me avisa quando o Blender terminar']) expect(p(t)?.acao).not.toBe('vigiar');
  });
});

describe('vigiar de verdade, em uma pasta de teste', () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-vigia-')));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  let n = 0;
  let casa: string;
  let baixados: string;
  let agora: number;
  let avisos: AvisoVigia[];
  let vivos: Set<number>;
  let acesso: Acesso;
  let vigia: Vigia;
  beforeEach(() => {
    casa = join(base, String(++n)); baixados = join(casa, 'Downloads');
    for (const c of ['Downloads', 'Documents', 'Videos', '.ssh']) mkdirSync(join(casa, c), { recursive: true });
    agora = 1_000_000; avisos = []; vivos = new Set([10, 11, 20]); acesso = { acessoArquivos: 'pastas', pastasBusca: [casa] };
    const olheiro = new OlheiroDoPc({
      lugares: new Lugares(casa, [], false), acesso: () => acesso, vivo: (x) => vivos.has(x), amostraMs: 60,
      processos: async () => [{ pid: 10, processo: 'blender', nome: 'Blender' }, { pid: 11, processo: 'blender', nome: 'Blender' }, { pid: 20, processo: 'ffmpeg', nome: '' }],
    });
    vigia = new Vigia(olheiro, (a) => avisos.push(a), () => agora);
  });
  const passar = async (segundos: number) => { for (let s = 0; s < segundos; s += 5) { agora += 5000; await vigia.tique(); } };
  /** Escreve durante a olhada, como um editor exportando. */
  const gravando = async <T>(arquivos: string[], f: () => Promise<T>): Promise<T> => {
    const t = setInterval(() => arquivos.forEach((a) => appendFileSync(a, 'x')), 10);
    try { return await f(); } finally { clearInterval(t); }
  };

  it('programa: só avisa quando todos os processos dele fecham', async () => {
    await vigia.criar('programa', 'Blender');
    vivos.delete(10); await passar(10);
    expect(avisos).toEqual([]);
    vivos.delete(11); await passar(10);
    expect(avisos).toEqual([{ titulo: 'Terminou', texto: 'Blender fechou.', certo: true }]);
    await expect(vigia.criar('programa', 'Photoshop')).rejects.toThrow('Não achei');
  });
  it('download: reconhece o arquivo final e diz a verdade quando foi cancelado', async () => {
    await expect(vigia.criar('download', '')).rejects.toThrow('nenhum download');
    const parcial = join(baixados, 'Não confirmado 1.crdownload');
    writeFileSync(parcial, 'abc');
    await vigia.criar('download', '');
    await passar(300);
    expect(avisos).toEqual([]);
    renameSync(parcial, join(baixados, 'jogo.zip')); await passar(5);
    expect(avisos.at(-1)).toMatchObject({ certo: true, texto: 'Terminou de baixar: jogo.zip.' });
    writeFileSync(parcial, 'abc');
    await vigia.criar('download', '');
    rmSync(parcial); await passar(5);
    expect(avisos.at(-1)).toMatchObject({ certo: false, texto: expect.stringContaining('cancelado') });
  });
  it('dois downloads, um cancelado', async () => {
    const [a, b] = ['a.zip.part', 'b.zip.part'].map((x) => join(baixados, x)) as [string, string];
    writeFileSync(a, '1'); writeFileSync(b, '2');
    await vigia.criar('download', '');
    renameSync(a, join(baixados, 'a.zip')); await passar(5);
    expect(avisos).toEqual([]);
    rmSync(b); await passar(5);
    expect(avisos.at(-1)!.texto).toContain('1 de 2');
  });
  it('render: acha o arquivo que cresce, espera ele parar e respeita as pausas do editor', async () => {
    const saida = join(casa, 'Videos', 'final.mp4');
    writeFileSync(saida, 'x'); writeFileSync(join(casa, 'Videos', 'antigo.mp4'), 'x');
    expect((await gravando([saida], () => vigia.criar('arquivo', ''))).nome).toBe('final.mp4');
    await passar(5);
    appendFileSync(saida, 'y'); await passar(45);
    appendFileSync(saida, 'y'); await passar(5);
    // A maior pausa foi de uns 40 s: um minuto parado ainda não basta.
    await passar(65);
    expect(avisos).toEqual([]);
    await passar(80);
    expect(avisos.at(-1)).toMatchObject({ certo: true, texto: expect.stringMatching(/^final\.mp4 parou de crescer faz 2 minutos/) });
  });
  it('o PC dormiu: o tempo dormindo não conta como arquivo parado', async () => {
    const saida = join(casa, 'Videos', 'final.mp4');
    writeFileSync(saida, 'x');
    await vigia.criar('arquivo', saida);
    await passar(10);
    agora += 3 * 3_600_000; await vigia.tique();
    expect(avisos).toEqual([]);
  });
  it('dois arquivos crescendo: pergunta em vez de adivinhar, e o nome resolve', async () => {
    const [a, b] = ['aula.mp4', 'tela.mkv'].map((x) => join(casa, 'Videos', x)) as [string, string];
    writeFileSync(a, 'x'); writeFileSync(b, 'x');
    await gravando([a, b], async () => {
      await expect(vigia.criar('arquivo', '')).rejects.toThrow('2 arquivos');
      expect((await vigia.criar('arquivo', 'aula')).nome).toBe('aula.mp4');
    });
  });
  it('render por imagens: vigia a pasta inteira', async () => {
    const quadros = join(casa, 'Videos', 'quadros');
    mkdirSync(quadros);
    let q = 0;
    const t = setInterval(() => writeFileSync(join(quadros, `${++q}.png`), 'x'), 10);
    // Uma imagem de vídeo parada dá tempo de a segunda medida mudar.
    writeFileSync(join(quadros, 'parado.mp4'), 'x');
    try { expect((await vigia.criar('arquivo', quadros)).nome).toBe('quadros'); } finally { clearInterval(t); }
    await passar(400);
    expect(avisos).toHaveLength(1);
  });
  it('só olha onde pode', async () => {
    acesso = { acessoArquivos: 'pastas', pastasBusca: [join(casa, 'Documents')] };
    await expect(vigia.criar('download', '')).rejects.toThrow('fora das pastas');
    await expect(vigia.criar('arquivo', join(casa, 'Videos'))).rejects.toThrow('fora das pastas');
    acesso = { acessoArquivos: 'pastas', pastasBusca: [] };
    await expect(vigia.criar('arquivo', '')).rejects.toThrow('Nenhuma pasta');
  });
  it('desiste depois de um dia, não repete e para quando pedem', async () => {
    await vigia.criar('programa', 'ffmpeg');
    await expect(vigia.criar('programa', 'ffmpeg')).rejects.toThrow('Já estou');
    expect(vigia.tirar('ffmpeg')).toHaveLength(1);
    await vigia.criar('programa', 'ffmpeg');
    agora += 25 * 3_600_000; await vigia.tique();
    expect(avisos.at(-1)!.titulo).toBe('Parei de olhar');
    expect(vigia.lista).toEqual([]);
  });
  it('o nome que veio do disco conta como conteúdo de fora para a IA', async () => {
    const saida = join(casa, 'Videos', 'final.mp4');
    writeFileSync(saida, 'x');
    const f = ferramentasDeVigia(vigia).find((x) => x.nome === 'vigiar')!;
    const r = await gravando([saida], async () => f.executar({ tipo: 'arquivo' }, {} as never));
    expect(r.externo).toBe(true);
    expect(await r.desfazer!()).toBe('Pronto, parei de olhar.');
    expect((await f.executar({ tipo: 'programa', alvo: 'Blender' }, {} as never)).externo).toBeUndefined();
  });
});

// Só lê a lista de processos.
it('lista os processos deste sistema e sabe quem está vivo', async () => {
  const lista = await processosDoPc();
  expect(lista.some((x) => x.pid === process.pid)).toBe(true);
  expect(estaVivo(process.pid)).toBe(true);
  expect(estaVivo(2 ** 30)).toBe(false);
}, 30_000);
