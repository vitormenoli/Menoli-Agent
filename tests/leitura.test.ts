import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { interpretarVarios } from '../nucleo/intencoes';
import { daParaLer, interpretarLeitura, ordemDeLeitura, partesDaLeitura, pedeColado } from '../nucleo/leitura';
import type { DoServidor } from '../nucleo/protocolo';
import { ListaVista } from '../servidor/ferramentas/assunto';
import { ferramentasDeLeitura, type LerPdf } from '../servidor/ferramentas/leitura';
import { Lugares } from '../servidor/lugares';
import { Leitura } from '../src/voz/leitura';

describe('o que a pessoa pede', () => {
  it('ler um arquivo, pelo nome ou pelo número da lista', () => {
    expect(interpretarLeitura('lê o arquivo contrato.pdf pra mim')).toMatchObject({ args: { arquivo: 'contrato.pdf' } });
    expect(interpretarLeitura('Leia em voz alta o documento Plano de Aula')).toMatchObject({ args: { arquivo: 'Plano de Aula' } });
    expect(interpretarLeitura('lê o 2')).toMatchObject({ args: { numero: 2 } });
    expect(interpretarLeitura('lê esse arquivo pra mim')).toMatchObject({ args: { arquivo: '' } });
    expect(interpretarVarios('lê o arquivo notas.txt', new Date())).toEqual([{ acao: 'ler_em_voz_alta', args: { arquivo: 'notas.txt' } }]);
  });
  it('ler e resumir, ou ler outra coisa, continua com a IA', () => {
    for (const t of ['lê o arquivo contrato.pdf e resume', 'lê minhas tarefas', 'leia sobre o Egito', 'lê https://site.com/guia.pdf', 'lê a página exemplo.com', 'lê a nota 3', 'lembra de ler o livro']) expect(interpretarLeitura(t), t).toBeNull();
  });
  it('o texto colado', () => {
    for (const t of ['lê o que eu colei', 'Lê o texto que eu colei pra mim', 'leia em voz alta o que eu colei']) expect(pedeColado(t, false), t).toBe(true);
    expect(pedeColado('lê isso', true)).toBe(true);
    expect(pedeColado('lê isso', false)).toBe(false);
    expect(pedeColado('resume o que eu colei', true)).toBe(false);
    expect(pedeColado('lê o que eu colei e resume', true)).toBe(false);
  });
  it('as ordens durante a leitura', () => {
    const casos: Array<[string, string | null]> = [['pausa', 'pausar'], ['espera', 'pausar'], ['continua', 'continuar'], ['continua a leitura', 'continuar'], ['mais devagar', 'devagar'], ['lê mais rápido', 'rapido'], ['volta um pouco', 'voltar'], ['para', 'parar'], ['para de ler', 'parar'], ['que horas são', null], ['abre o bloco de notas', null]];
    for (const [t, o] of casos) expect(ordemDeLeitura(t), t).toBe(o);
  });
});

describe('texto em pedaços', () => {
  it('junta a linha quebrada do PDF e a palavra cortada', () => {
    const p = partesDaLeitura('O contrato de aluguel começa no primeiro dia do mês e ter-\nmina depois de doze meses completos.\n\n-----\n\nFim.');
    expect(p.join(' ')).toContain('termina depois');
    expect(p.at(-1)).toBe('Fim.');
    expect(p.some((x) => /^-+$/.test(x))).toBe(false);
  });
  it('não perde nada de um texto comprido e mantém pedaços curtos', () => {
    const frases = Array.from({ length: 400 }, (_, i) => `Esta é a frase número ${i} do texto comprido.`);
    const p = partesDaLeitura(frases.join(' '));
    for (const i of [0, 199, 399]) expect(p.join(' ')).toContain(`número ${i} `);
    expect(Math.max(...p.map((x) => x.length))).toBeLessThan(200);
  });
  it('reconhece texto que não dá para ler', () => {
    expect(daParaLer('Olá, este é um texto comum em português.')).toBe(true);
    expect(daParaLer('')).toBe(false);
    expect(daParaLer('\u0001\u0002\u0003\u0004\u0005 \u0006\u0007')).toBe(false);
    expect(daParaLer('xkcd bdfg hjkl mnpq rstv')).toBe(false);
  });
  it('guarda onde parou e repete a frase cortada', () => {
    const l = new Leitura('t', 'Primeira frase aqui.\n\nSegunda frase aqui.\n\nTerceira frase aqui.', { juntar: () => false, aoMudar: () => undefined, aoAcabar: () => undefined, aoCalar: () => undefined });
    expect(l.proxima()).toBe('Primeira frase aqui.'); l.comecou();
    l.proxima(); l.comecou(); l.proxima();
    expect(l.onde).toBe(1);
    l.calou();
    expect(l.proxima()).toBe('Segunda frase aqui.');
    l.recuar(2);
    expect(l.proxima()).toBe('Primeira frase aqui.');
  });
});

describe('arquivo', () => {
  let casa: string;
  let enviados: DoServidor[] = [];
  const lista = new ListaVista();
  let achados: string[] = [];
  const config = () => juntarConfig(configPadrao(), { voz: { falar: 'embutido' }, acessoArquivos: 'pastas', pastasBusca: [join(casa, 'docs')] });
  const ler = (args: Record<string, string | number>, c = config(), lerPdf?: LerPdf) => {
    const f = ferramentasDeLeitura(new Lugares(casa, [join(casa, 'fechada')], false), lista, async () => ({ achados }), (m) => enviados.push(m), lerPdf).find((x) => x.nome === 'ler_em_voz_alta')!;
    return f.executar(args, { deposito: { ler: () => ({ config: c }) }, sinal: new AbortController().signal } as unknown as Contexto);
  };
  beforeAll(async () => {
    casa = await realpath(await mkdtemp(join(tmpdir(), 'leitura-')));
    await mkdir(join(casa, 'docs')); await mkdir(join(casa, 'fora'));
    await writeFile(join(casa, 'docs', 'notas.txt'), 'O segredo do bolo é a paciência.');
    await writeFile(join(casa, 'docs', 'notas-2.txt'), 'Outra nota qualquer.');
    await writeFile(join(casa, 'docs', 'vazio.txt'), '');
    await writeFile(join(casa, 'docs', '.env'), 'CHAVE=1');
    await writeFile(join(casa, 'fora', 'x.txt'), 'fora');
  });
  afterAll(() => rm(casa, { recursive: true, force: true }));
  beforeEach(() => { enviados = []; achados = []; });

  it('manda o texto só para a tela: a resposta que a IA vê não tem o conteúdo', async () => {
    const r = await ler({ arquivo: join(casa, 'docs', 'notas.txt') });
    expect(enviados).toEqual([{ tipo: 'leitura', titulo: 'notas.txt', texto: 'O segredo do bolo é a paciência.' }]);
    expect(JSON.stringify(r)).not.toContain('paciência');
  });
  it('fora das pastas, segredo, vazio e voz desligada não leem nada', async () => {
    await expect(ler({ arquivo: join(casa, 'fora', 'x.txt') })).rejects.toThrow('fora das pastas');
    await expect(ler({ arquivo: join(casa, 'docs', '.env') })).rejects.toThrow();
    await expect(ler({ arquivo: join(casa, 'docs', 'vazio.txt') })).rejects.toThrow('Não consegui tirar');
    await expect(ler({ arquivo: join(casa, 'docs', 'notas.txt') }, juntarConfig(config(), { voz: { falar: 'desligado' } }))).rejects.toThrow('desligada');
    expect(enviados).toEqual([]);
  });
  it('um PDF que é só foto vai para quem sabe olhar, e a pessoa fica sabendo que foi a IA', async () => {
    await writeFile(join(casa, 'docs', 'recibo.pdf'), '%PDF-1.4 sem texto');
    const arquivo = join(casa, 'docs', 'recibo.pdf'), olhar = vi.fn(async () => ({ texto: 'Recebi de João a quantia de mil reais.', aviso: 'Quem leu foi a IA.' }));
    const r = await ler({ arquivo }, config(), olhar);
    expect(enviados).toEqual([{ tipo: 'leitura', titulo: 'recibo.pdf', texto: 'Recebi de João a quantia de mil reais.' }]);
    expect(r.texto).toMatch(/^Lendo recibo\.pdf.*Quem leu foi a IA\.$/);
    expect(JSON.stringify(r)).not.toContain('João');
    await expect(ler({ arquivo }, config(), async () => ({ texto: '' }))).rejects.toThrow('Não consegui tirar');
    await ler({ arquivo: join(casa, 'docs', 'notas.txt') }, config(), olhar);
    expect(olhar).toHaveBeenCalledTimes(1);
  });
  it('com dois parecidos pergunta, e o número escolhe', async () => {
    achados = ['notas.txt', 'notas-2.txt'].map((n) => join(casa, 'docs', n));
    await expect(ler({ arquivo: 'nota' })).rejects.toThrow('Achei mais de um');
    await ler({ numero: 2 });
    expect(enviados).toMatchObject([{ titulo: 'notas-2.txt' }]);
  });
  it('a lista não fura as pastas liberadas', async () => {
    lista.guardar([join(casa, 'fora', 'x.txt')]);
    await expect(ler({ numero: 1 })).rejects.toThrow('fora das pastas');
  });
});
