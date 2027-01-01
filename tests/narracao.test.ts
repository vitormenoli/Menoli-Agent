import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { recusaDoEstudio, type PedidoDoEstudio, type TrabalhoDoEstudio } from '../nucleo/atelie';
import type { Args } from '../nucleo/esquema';
import type { Atelie } from '../nucleo/ferramentas/atelie';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentaDeSom } from '../nucleo/ferramentas/som';
import { interpretar } from '../nucleo/intencoes';
import {
  acharVoz, amostras, caberNaNarracao, escolherVozes, interpretarNarracao, legendaDa, lerRoteiro, lerVozes, MAX_NARRACAO, montar, semSilencio, usaPlaca, vozesProntas, type Dito,
} from '../nucleo/narracao';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { TOM, VOZES } from '../nucleo/vozes';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { EstudioDoPc, SEM_VOZES, type OpcoesDoEstudio, type Vozes } from '../servidor/atelie';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { abrirWav } from '../servidor/voz/estudio';
import { emWav } from '../servidor/voz/motor';

const falas = (t: string): string[] => { const r = lerRoteiro(t); return r.trechos.map((x) => `${r.pessoas[x.quem] ?? '-'}> ${x.texto}`); };
/** Um tom com silêncio nas pontas, como as vozes devolvem. */
const tom = (segundos: number, taxa: number, volume: number, ponta = 0.3): Int16Array => {
  const r = new Int16Array(Math.round((segundos + ponta * 2) * taxa)), de = Math.round(ponta * taxa);
  for (let i = de; i < r.length - de; i++) r[i] = Math.round(volume * Math.sin((i * 2 * Math.PI * 200) / taxa));
  return r;
};
const altura = (p: Int16Array): number => Math.sqrt(p.reduce((s, x) => s + x * x, 0) / p.length);

describe('o roteiro', () => {
  it('uma voz só: frases na ordem, com pausa maior entre parágrafos', () => {
    const r = lerRoteiro('# Café\n\nOi, gente. Hoje tem café!\n\nE acabou.');
    expect(r.pessoas).toEqual([]);
    expect(r.trechos.map((t) => t.texto)).toEqual(['Café', 'Oi, gente. Hoje tem café!', 'E acabou.']);
    const longa = 'Esta é uma frase de tamanho comum, com vírgula e tudo. ', esperas = lerRoteiro(`${longa.repeat(3)}\n\nFim.`).trechos.map((t) => t.espera), a = esperas[0], b = esperas[1], c = esperas.at(-1);
    expect(a).toBe(0);
    expect(b).toBeGreaterThan(100);
    expect(c).toBeGreaterThan(b!);
  });
  it('separa quem fala, com ou sem negrito, e a linha sem nome continua a fala', () => {
    expect(falas('Podcast do café\n\n**Ana:** Oi, Beto.\n- Beto: Oi!\nTudo bem?\nANA: Tudo.')).toEqual(['Ana> Oi, Beto.', 'Beto> Oi!', 'Beto> Tudo bem?', 'Ana> Tudo.']);
  });
  it('dois pontos no meio de um texto comum não é gente falando', () => {
    for (const t of ['Importante: leia tudo.\nExemplo: a casa azul.\nO resto é texto.', 'Ingredientes: farinha.\nFaça a massa.\nDeixe descansar.\nAsse por uma hora.', 'Ana: oi, sou só eu.\nAna: de novo.', 'Às 15:30: reunião.\nÀs 16:00: café.']) expect(lerRoteiro(t).pessoas, t).toEqual([]);
  });
  it('o que é para quem grava não é dito', () => {
    expect(falas('Ana: Oi! (risos) Tudo bem?\nBeto: [vinheta de abertura] Tudo (e contigo)?')).toEqual(['Ana> Oi! Tudo bem?', 'Beto> Tudo (e contigo)?']);
  });
  it('gente demais vira texto corrido, e nada para dizer fica vazio', () => {
    expect(lerRoteiro(Array.from('ABCDEF', (x) => `${x}a: oi`).join('\n')).pessoas).toEqual([]);
    expect(lerRoteiro(' \n---\n').trechos).toEqual([]);
  });
  it('corta no fim de uma frase, e lê o máximo rápido', () => {
    expect(caberNaNarracao('oi')).toEqual({ texto: 'oi', cortou: false });
    const t = 'Uma frase de tamanho normal aqui. '.repeat(2000), r = caberNaNarracao(t), de = performance.now();
    expect([r.cortou, r.texto.endsWith('.'), r.texto.length <= MAX_NARRACAO]).toEqual([true, true, true]);
    lerRoteiro(r.texto);
    expect(performance.now() - de).toBeLessThan(1000);
  });
});

describe('as vozes', () => {
  const leves = vozesProntas(true, new Set()), dele = vozesProntas(true, new Set(['imita']));
  it('só entram as que já foram baixadas', () => {
    expect(vozesProntas(false, new Set())).toEqual([]);
    expect(leves).toHaveLength(10);
    expect(dele.map((v) => v.id).slice(10)).toEqual([20, 21, 22, 23]);
    expect([7, 20, 26].map((id) => usaPlaca(VOZES.find((v) => v.id === id)!))).toEqual([false, true, false]);
  });
  it('acha pelo nome, pelo número e pelo jeito', () => {
    for (const [dito, id] of [['Homem calmo suave', 20], ['homem calmo', 20], ['a voz da mulher calma', 22], ['voz 8', 8], ['8', 8], ['a mulher jovem', 23]] as const) expect(acharVoz(dito, dele)?.id, dito).toBe(id);
    expect(acharVoz('uma voz feminina', leves)?.id).toBe(1);
    expect(acharVoz('masculina', leves)?.id).toBe(6);
    for (const t of ['', 'voz 15', 'Silvio Santos']) expect(acharVoz(t, leves), t).toBeUndefined();
  });
  it('a segunda pessoa ganha a voz mais diferente, do mesmo modelo', () => {
    expect(escolherVozes([], [], 20, dele).map((v) => v.id)).toEqual([20]);
    expect(escolherVozes(['P1', 'P2'], [], 20, dele).map((v) => v.id)).toEqual([20, 22]);
    expect(escolherVozes(['P1', 'P2'], [null, 8], 20, dele).map((v) => v.pacote)).toEqual(['leve', 'leve']);
    expect(new Set(escolherVozes(['P1', 'P2', 'P3', 'P4'], [], 7, leves)).size).toBe(4);
  });
  it('o nome sugere a voz, e a pessoa troca', () => {
    expect(escolherVozes(['Ana', 'Beto'], [], 20, dele).map((v) => v.id)).toEqual([22, 20]);
    expect(escolherVozes(['Beto', 'Ana'], [], 20, dele).map((v) => v.id)).toEqual([20, 22]);
    expect(escolherVozes(['Ana', 'Beto'], [20], 20, dele).map((v) => v.id)[0]).toBe(20);
    for (const v of escolherVozes(['Pedro', 'João', 'André'], [], 7, leves)) expect(TOM[v.id]).toBeLessThan(170);
  });
  it('a de sempre não foi baixada: fica a leve de sempre', () => {
    expect(escolherVozes([], [], 20, leves).map((v) => v.id)).toEqual([7]);
    expect(escolherVozes([], [99], 7, leves).map((v) => v.id)).toEqual([7]);
    expect(escolherVozes(['Ana', 'Beto'], [], 7, [])).toEqual([]);
  });
  it('entende a lista na ordem ou com o nome de quem fala', () => {
    expect(lerVozes('mulher calma e voz 8', ['Ana', 'Beto'], dele)).toEqual({ vozes: [22, 8], naoAchei: [] });
    expect(lerVozes('Beto: voz 8, Ana: a mulher calma', ['Ana', 'Beto'], dele).vozes).toEqual([22, 8]);
    expect(lerVozes('Beto: voz 8', ['Ana', 'Beto'], dele).vozes).toEqual([null, 8]);
    expect(lerVozes('voz do Faustão', [], dele)).toEqual({ vozes: [], naoAchei: ['voz do Faustão'] });
  });
});

describe('o som', () => {
  it('o que foi gravado volta igual', () => {
    const pcm = tom(0.1, 24_000, 5000), lido = abrirWav(emWav(pcm.buffer as ArrayBuffer, 24_000));
    expect(lido.taxa).toBe(24_000);
    expect([...amostras(lido.pcm)]).toEqual([...pcm]);
  });
  it('tira o silêncio das pontas e guarda uma folga', () => {
    expect(semSilencio(tom(1, 24_000, 8000), 24_000).length / 24_000).toBeCloseTo(1.09, 1);
    expect(semSilencio(new Int16Array(5000), 24_000)).toHaveLength(0);
  });
  const ditos = (): Dito[] => [
    { quem: 0, texto: 'Oi, gente.', espera: 0, taxa: 24_000, pcm: tom(1, 24_000, 2500) },
    { quem: 1, texto: 'Oi!', espera: 300, taxa: 44_100, pcm: tom(0.5, 44_100, 20_000) },
    { quem: 0, texto: '…', espera: 300, taxa: 24_000, pcm: new Int16Array(2000) },
    { quem: 0, texto: 'Tchau.', espera: 500, taxa: 24_000, pcm: tom(1, 24_000, 2500) },
  ];
  it('junta vozes de taxas diferentes, na mesma altura e sem estourar', () => {
    const p = montar(ditos());
    expect(p.taxa).toBe(44_100);
    expect(p.tempos.map((t) => t.texto)).toEqual(['Oi, gente.', 'Oi!', 'Tchau.']);
    const [a, b, c] = p.tempos, trecho = (t: typeof a): number => altura(p.pcm.subarray(Math.round((t!.de + 0.1) * p.taxa), Math.round((t!.ate - 0.1) * p.taxa)));
    expect(Math.abs(20 * Math.log10(trecho(a) / trecho(b)))).toBeLessThan(1);
    expect(trecho(a)).toBeCloseTo(trecho(c), -2);
    expect(p.pcm.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeLessThan(32_000);
    expect(b!.de - a!.ate).toBeCloseTo(0.3, 2);
    expect(p.pcm.length / p.taxa).toBeCloseTo(c!.ate + 0.25, 2);
  });
  it('a legenda segue o áudio, em blocos curtos', () => {
    const longa = 'Esta frase é comprida de propósito, para precisar de mais de um bloco, porque ninguém lê três linhas de uma vez na tela do celular.';
    const srt = legendaDa({ taxa: 1, pcm: new Int16Array(0), tempos: [{ de: 0, ate: 1.5, quem: 0, texto: 'Oi, gente.' }, { de: 3661.25, ate: 3669, quem: 0, texto: longa }] });
    expect(srt).toMatch(/^1\n00:00:00,000 --> 00:00:01,500\nOi, gente\.\n\n2\n01:01:01,250 --> /);
    expect(srt).toMatch(/--> 01:01:09,000\n/);
    const linhas = srt.split('\n').filter((l) => l && !/^\d+$|-->/.test(l));
    expect(Math.max(...linhas.map((l) => l.length))).toBeLessThan(50);
    expect(linhas.slice(1).join(' ')).toBe(longa);
  });
});

describe('o que a pessoa fala', () => {
  it('um arquivo vira narração sem IA', () => {
    for (const [dito, arquivo] of [['narra o roteiro.docx em áudio', 'roteiro.docx'], ['Narre o arquivo Aula 3.pdf', 'Aula 3.pdf'], ['grava uma narração do roteiro final.txt', 'roteiro final.txt'], ['transforma o Café da Manhã.pdf em áudio', 'Café da Manhã.pdf'], ['faz um áudio do texto.md', 'texto.md'], ['passa o D:\\Roteiros\\um.txt para mp3', 'D:\\Roteiros\\um.txt']] as const) expect(interpretarNarracao(dito), dito).toEqual({ acao: 'criar_som', args: { tipo: 'narracao', arquivo } });
    expect(interpretarNarracao('narra o roteiro.docx com a voz da mulher calma')?.args).toEqual({ tipo: 'narracao', arquivo: 'roteiro.docx', vozes: 'mulher calma' });
    expect(interpretar('narra o roteiro.docx em áudio', new Date())).toMatchObject({ acao: 'criar_som', args: { arquivo: 'roteiro.docx' } });
  });
  it('o resto fica com quem já cuida', () => {
    for (const t of ['lê o roteiro.docx', 'passa o roteiro.txt', 'faz um podcast sobre o relatorio.pdf', 'narra o resumo do contrato.pdf', 'narra uma história de terror', 'transforma a foto.png em desenho', 'grava a tela', 'grava um áudio', 'transforma o texto.docx em pdf', 'narra o jogo']) expect(interpretarNarracao(t), t).toBeNull();
  });
});

describe('o que não vai', () => {
  it('sexual com criança não, e assunto sério sim', () => {
    expect(recusaDoEstudio('narracao', 'uma cena de sexo com a menina de 12 anos')).toContain('Isso eu não crio');
    for (const t of ['A educação sexual protege o adolescente do abuso sexual.', 'Denuncie a exploração sexual infantil pelo Disque 100.', 'A criança do sexo feminino cresce mais cedo.', `A menina foi à escola. ${'Era um dia comum na cidade. '.repeat(60)} Anos depois, a cena de sexo do filme deu o que falar.`]) expect(recusaDoEstudio('narracao', t), t.slice(0, 40)).toBeNull();
    // Para criar imagem continua valendo qualquer combinação.
    expect(recusaDoEstudio('criar', 'educação sexual infantil')).not.toBeNull();
  });
});

describe('a ferramenta', () => {
  const montarF = (x: Partial<Atelie> = {}, prontas = vozesProntas(true, new Set(['imita']))) => {
    const pedir = vi.fn((p: PedidoDoEstudio) => ({ t: { id: 't', fazer: p.fazer, titulo: p.titulo, modelo: p.modelo, estado: 'pronto', agora: '', feito: 1, inicio: '', vezes: 1, segundos: 64, imagens: [{ id: 'i', nome: 'Narração 1.wav', tipo: 'som' }] } as TrabalhoDoEstudio, caminhos: ['/m/Narração 1.wav'], esperar: async () => true }));
    const ler = vi.fn(async () => ({ titulo: 'roteiro.docx', texto: 'Oi, gente.\n\nTchau.' })), lixeira = vi.fn(async () => undefined);
    const f = ferramentaDeSom({
      existe: false, nuvem: true, medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }), instalados: () => [], preferido: () => ({ imagem: '', video: '', musica: '', efeito: '' }), usar: async () => undefined, partida: async () => ({ caminho: '' }), pedir, quantoLeva: () => 2, foto: async () => null, lixeira,
      mostrar: () => undefined, pararTudo: () => 0, semIa: () => false, narrar: { prontas: () => prontas, deSempre: () => 20, ler }, ...x,
    });
    return { f, pedir, ler, lixeira, rodar: (a: Args) => f.executar({ tipo: 'narracao', ...a }, { pedido: 'narra aí', sinal: new AbortController().signal } as Contexto) };
  };
  it('narra um arquivo, mesmo sem o Estúdio neste sistema e sem pedir nada na nuvem', async () => {
    const { f, pedir, rodar, lixeira } = montarF();
    const r = await rodar({ arquivo: 'roteiro' });
    expect(pedir.mock.calls[0]![0]).toMatchObject({ fazer: 'narracao', modelo: 'vozes', titulo: 'Narração de roteiro.docx', descricao: 'Oi, gente.\n\nTchau.', vozes: [20] });
    expect(r.texto).toBe('Pronto, a narração tem 1 min 4 s, com a voz Homem calmo suave. Está na pasta Menoli, dentro de Músicas, com a legenda em SRT do lado.');
    // O que está escrito no arquivo não vai para a IA.
    expect(r.paraIa).not.toContain('Tchau');
    expect(await f.exigeSempre!({ tipo: 'narracao', texto: 'oi' }, {} as never, {} as never)).toBeNull();
    await r.desfazer!();
    expect(lixeira).toHaveBeenCalledWith(['/m/Narração 1.wav']);
  });
  it('podcast: uma voz para cada um, com a que não existe avisada', async () => {
    const { pedir, rodar, ler } = montarF();
    const r = await rodar({ texto: 'Ana: Oi.\nBeto: Oi!', vozes: 'mulher jovem, voz do Faustão' });
    expect(pedir.mock.calls[0]![0].vozes).toEqual([23, 20]);
    expect(r.texto).toContain('Ana com a voz Mulher jovem e Beto com a voz Homem calmo suave');
    expect(r.texto).toContain('Não achei a voz voz do Faustão');
    expect(ler).not.toHaveBeenCalled();
  });
  it('sem voz baixada explica, sem texto pergunta, e o que demora vem depois', async () => {
    expect((await montarF({}, []).rodar({ texto: 'oi' })).texto).toContain('Baixe em Configurações, na aba Voz');
    await expect(montarF().rodar({})).rejects.toThrow('O que eu narro?');
    await expect(montarF().rodar({ texto: '---' })).rejects.toThrow('Não achei nada para dizer');
    const lenta = montarF();
    lenta.pedir.mockImplementation((p) => ({ t: { id: 't', fazer: p.fazer, titulo: '', modelo: 'vozes', estado: 'rodando', agora: 'Gravando a narração', feito: 0.2, inicio: '', vezes: 100, imagens: [] }, caminhos: [], esperar: async () => false }));
    const r = await lenta.rodar({ texto: 'Uma frase. '.repeat(900) });
    expect(r.texto).toMatch(/^Ainda estou gravando, com a voz Homem calmo suave\. São cerca de \d+ minutos de áudio, e costuma levar 3 minutos\. Aviso quando ficar pronta\.$/);
  });
});

describe('a fila', () => {
  let pasta = '', e: EstudioDoPc, programas = '', ditas: Array<[string, number]> = [];
  const PLACA = { livre: true }, sozinhas: TrabalhoDoEstudio[] = [];
  const nova = (v: Partial<Vozes> = {}, o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => e = new EstudioDoPc({
    pasta: () => join(pasta, 'estudio'), saida: async () => { const p = join(pasta, 'Músicas'); mkdirSync(p, { recursive: true }); return p; }, mudou: () => undefined, salvou: () => undefined, emMp4: async () => null, descartar: async () => undefined, sozinho: (t) => { sozinhas.push({ ...t }); },
    pc: { programas: async () => programas, memoriaLivre: async () => '9000' }, liberar: async () => undefined, nuvem: false, tempos: join(pasta, 'tempos.json'), medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }), motor: null, motorDeSom: null, agora: () => new Date(2027, 0, 1, 5, 30, 7), esperaDaPlaca: 5,
    narrar: { prontas: () => vozesProntas(true, new Set(['imita'])), deSempre: () => 7, podeUsar: async () => PLACA.livre, dizer: async (t, voz) => { ditas.push([t, voz]); return { taxa: 24_000, pcm: tom(0.2, 24_000, 6000, 0.05) }; }, ...v }, ...o,
  } as OpcoesDoEstudio);
  const pedido = (descricao: string, vozes?: number[]): PedidoDoEstudio => ({ fazer: 'narracao', modelo: 'vozes', titulo: 'teste', descricao, forma: 'quadrada', quantas: 1, ...(vozes ? { vozes } : {}) });
  const semFim = (): AbortSignal => new AbortController().signal;
  beforeEach(() => { pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'narração-'))); programas = ''; ditas = []; PLACA.livre = true; sozinhas.length = 0; });
  afterEach(() => { e.fechar(); rmSync(pasta, { recursive: true, force: true }); });

  it('grava sem nenhum modelo, com a legenda do lado, e aparece na galeria', async () => {
    nova();
    expect(e.existe).toBe(false);
    const w = e.pedir(pedido('Ana: Oi, gente.\nBeto: Oi!\nAna: Tchau.', [22, 20])), x = e.pedir(pedido('Só eu.'));
    expect(await w.esperar(semFim(), 9000) && await x.esperar(semFim(), 9000)).toBe(true);
    expect([w.t.estado, w.t.agora, x.t.estado]).toEqual(['pronto', '', 'pronto']);
    expect(ditas).toEqual([['Oi, gente.', 22], ['Oi!', 20], ['Tchau.', 22], ['Só eu.', 7]]);
    expect(readdirSync(join(pasta, 'Músicas')).sort()).toEqual(['Narração 2027-01-01 05h30m07 (2).srt', 'Narração 2027-01-01 05h30m07 (2).wav', 'Narração 2027-01-01 05h30m07.srt', 'Narração 2027-01-01 05h30m07.wav']);
    const som = abrirWav(readFileSync(w.caminhos[0]!));
    expect(som.pcm.length / 2 / som.taxa).toBeGreaterThan(1);
    expect(readFileSync(w.caminhos[0]!.replace('.wav', '.srt'), 'utf8')).toContain('Oi, gente.');
    await e.olhar();
    expect(e.estado().galeria.map((g) => g.tipo)).toEqual(['som', 'som']);
    expect(e.estado().vozes).toHaveLength(14);
    expect(e.quantoLeva('vozes')).toBeGreaterThan(0);
  });
  it('com um jogo aberto, a voz leve não espera e a da placa espera', async () => {
    programas = '"obs64.exe","1","Console","1","9.000 K"';
    nova();
    const leve = e.pedir(pedido('Oi.', [8]));
    await leve.esperar(semFim(), 9000);
    expect(leve.t.estado).toBe('pronto');
    const daPlaca = e.pedir(pedido('Oi.', [20]));
    await vi.waitFor(() => expect(daPlaca.t.estado).toBe('esperando'));
    e.parar(daPlaca.t.id);
  });
  it('placa ocupada no começo troca por uma leve e diz; no meio, espera e continua com a mesma', async () => {
    PLACA.livre = false;
    nova();
    const a = e.pedir(pedido('Ana: Oi.\nBeto: Oi.', [20, 7]));
    await a.esperar(semFim(), 9000);
    expect(a.t.agora).toBe('A placa de vídeo estava ocupada, então usei uma voz leve.');
    expect(ditas[0]![1]).toBeLessThan(11);
    expect(ditas[0]![1]).not.toBe(7);
    PLACA.livre = true;
    ditas = [];
    nova({ dizer: async (t, voz) => { ditas.push([t, voz]); if (ditas.length === 1) PLACA.livre = false; return { taxa: 24_000, pcm: tom(0.1, 24_000, 6000) }; } });
    const b = e.pedir(pedido('Um.\n\nDois.', [20]));
    await vi.waitFor(() => expect(b.t.agora).toBe('Esperando a placa de vídeo ficar livre'));
    expect(ditas).toHaveLength(1);
    PLACA.livre = true;
    await b.esperar(semFim(), 9000);
    expect([b.t.estado, ditas.map((d) => d[1])]).toEqual(['pronto', [20, 20]]);
  });
  it('uma falha tenta de novo, duas contam o motivo, e parar para na hora', async () => {
    let vezes = 0;
    nova({ dizer: async () => { if (++vezes < 2) throw new Error('caiu'); return { taxa: 24_000, pcm: tom(0.1, 24_000, 6000) }; } });
    const a = e.pedir(pedido('Oi.'));
    await a.esperar(semFim(), 9000);
    expect([a.t.estado, vezes]).toEqual(['pronto', 2]);
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    nova({ dizer: async () => { throw new Error('caiu'); } });
    const b = e.pedir(pedido('Oi.'));
    await b.esperar(semFim(), 9000);
    expect([b.t.estado, b.t.agora]).toEqual(['erro', 'A voz parou no meio. Tente de novo ou escolha outra voz.']);
    erro.mockRestore();
    nova({ dizer: async () => ({ taxa: 24_000, pcm: new Int16Array(4000) }) });
    const c = e.pedir(pedido('Oi.'));
    await c.esperar(semFim(), 9000);
    expect(c.t.agora).toContain('mudo');
    nova({ dizer: (_t, _v, sinal) => new Promise((_ok, falha) => { sinal.addEventListener('abort', () => falha(new Error('parou'))); }) });
    const d = e.pedir(pedido('Oi.'));
    await vi.waitFor(() => expect(d.t.estado).toBe('rodando'));
    e.parar(d.t.id);
    expect(await d.esperar(semFim(), 2000)).toBe(true);
    expect([d.t.estado, readdirSync(join(pasta, 'Músicas')).filter((n) => n.endsWith('.wav'))]).toEqual(['parado', ['Narração 2027-01-01 05h30m07.wav']]);
  });
  it('sem voz baixada, e com o que não pode, nem entra na fila', () => {
    nova({ prontas: () => [] });
    expect(() => e.pedir(pedido('Oi.'))).toThrow(SEM_VOZES);
    expect(() => e.pedir(pedido('cena de sexo com uma menina de 12 anos'))).toThrow('Isso eu não crio');
  });
});

it('no aplicativo: a frase narra o arquivo, a tela cria com duas vozes, e a legenda vai junto para a Lixeira', async () => {
  const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'narra-'))), docs = join(pasta, 'docs');
  mkdirSync(docs);
  writeFileSync(join(docs, 'roteiro.txt'), 'Oi, gente.\n\nHoje tem café.');
  const deposito = new DepositoEmArquivo(join(pasta, 'dados.json')), ditas: Array<[string, number]> = [];
  deposito.mudar((d) => { Object.assign(d.config, { primeiraVez: false, cerebro: 'comandos', pastasBusca: [docs] }); });
  const sons = join(pasta, 'Músicas');
  const app = new Aplicativo({
    deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], lugares: new Lugares(pasta, [], false),
    estudio: { medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }) }, narrar: { prontas: () => vozesProntas(true, new Set()), dizer: async (t, v) => { ditas.push([t, v]); return { taxa: 24_000, pcm: tom(0.1, 24_000, 6000) }; } },
  });
  const porta = await app.iniciar(0), chegou: DoServidor[] = [];
  (app as unknown as { atelie: { trabalho: { o: OpcoesDoEstudio } } }).atelie.trabalho.o.saida = async () => { mkdirSync(sons, { recursive: true }); return sons; };
  let retrato: Partial<Retrato> = {};
  const c = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
  try {
    c.on('message', (m) => { const r = JSON.parse(String(m)) as DoServidor & { retrato?: Retrato }; if (r.retrato) retrato = r.retrato; chegou.push(r); });
    await new Promise((ok) => c.on('open', ok));
    const mandar = (m: DoCliente): void => c.send(JSON.stringify(m));
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(retrato.versao).toBe('0'));
    mandar({ tipo: 'falar', id: 'a', texto: 'narra o roteiro.txt com a voz 8' });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'resposta' && m.texto.includes('Pronto, a narração tem'))).toBe(true));
    expect(ditas).toEqual([['Oi, gente.', 8], ['Hoje tem café.', 8]]);
    const fotos = chegou.find((m) => m.tipo === 'fotos');
    expect(fotos).toMatchObject({ fotos: [{ som: expect.any(String) }] });
    mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'narracao', modelo: 'vozes', descricao: 'Ana: Oi.\nBeto: Oi.', forma: 'quadrada', quantas: 1, caprichar: false, vozes: [1, 99] } });
    await vi.waitFor(() => expect(readdirSync(sons).filter((n) => n.endsWith('.srt'))).toHaveLength(2));
    expect(ditas[2]).toEqual(['Oi.', 1]);
    // A tela não inventa voz: a que não existe é trocada por uma que existe.
    expect(vozesProntas(true, new Set()).some((v) => v.id === ditas[3]![1] && v.id !== 1)).toBe(true);
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'aviso' && m.texto.startsWith('A narração ficou pronta.'))).toBe(true));
    mandar({ tipo: 'falar', id: 'b', texto: 'narra o segredo.txt' });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'resposta' && m.texto.includes('Não achei'))).toBe(true));
    expect(readdirSync(sons).every((n) => existsSync(join(sons, n)) && basename(n).startsWith('Narração '))).toBe(true);
  } finally { c.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true }); }
});
