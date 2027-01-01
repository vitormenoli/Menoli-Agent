import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrabalhoDoEstudio } from '../nucleo/atelie';
import { frasesDe, type Frase } from '../nucleo/cortes';
import type { PedidoDeFala, Textos } from '../nucleo/falado';
import { contarFala, ferramentaDeFala, ficouPronto, tituloDaFala } from '../nucleo/ferramentas/fala';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { lerDocumento } from '../nucleo/documentos/ler';
import type { Notas } from '../nucleo/notas';
import type { Ouvida } from '../nucleo/ouvidas';
import { EstudioDoPc, type OpcoesDoEstudio } from '../servidor/atelie';
import { Escutas } from '../servidor/escutas';
import type { Escutado } from '../servidor/midia';

const novaPasta = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), 'fala-')));
const semFim = (): AbortSignal => new AbortController().signal;
const falada = (textos: readonly string[]): Ouvida[] => textos.flatMap((t, f) => t.split(' ').map((p, i): Ouvida => [p, f * 12 + i * 0.4, f * 12 + i * 0.4 + 0.35]));
const DITO = ['Oi, gente, hoje tem live.', 'Vamos instalar o Docker.', 'E no fim eu respondo.'];
const TEXTOS: Textos = { titulos: ['Docker do zero'], descricao: 'Aprenda.', capitulos: [], hashtags: ['#docker'], marcadores: ['docker'], comentario: 'E aí?' };
const ouvido = (v: Partial<Escutado> = {}): Escutado => ({ dura: 60, largura: 64, altura: 64, palavras: falada(DITO), semSom: false, ...v });

describe('a fala de um vídeo no Estúdio', () => {
  let pasta = '', e: EstudioDoPc;
  const sozinhas: TrabalhoDoEstudio[] = [];
  const nova = (o: Partial<OpcoesDoEstudio> = {}): EstudioDoPc => e = new EstudioDoPc({
    pasta: () => join(pasta, 'estudio'), saida: async () => { const p = join(pasta, 'Vídeos'); mkdirSync(p, { recursive: true }); return p; }, mudou: () => undefined, salvou: () => undefined, emMp4: async () => null, descartar: async () => undefined, sozinho: (t) => { sozinhas.push({ ...t }); },
    pc: { programas: async () => '', memoriaLivre: async () => '9000' }, liberar: async () => undefined, nuvem: false, tempos: join(pasta, 'tempos.json'), medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }), motor: null, motorDeSom: null, esperaDaPlaca: 5,
    temEscuta: () => true, videos: async () => [], recortar: async () => null, escutar: async (_c, _t, _s, andou) => { andou(0.5); return ouvido(); },
    daFala: {
      textos: async () => TEXTOS, procurar: async () => [{ de: 12, texto: 'pelo assunto' }],
      traduzir: async (linhas, idioma) => ({ linhas: linhas.map((l) => ({ ...l, texto: `${idioma}: ${l.texto}` })), faltou: idioma === 'espanhol' ? 2 : 0 }),
    }, ...o,
  } as OpcoesDoEstudio);
  const pronto = async (p: Partial<PedidoDeFala> = {}) => {
    const fala: PedidoDeFala = { fazer: 'publicar', caminho: join(pasta, 'live de quinta.mp4'), nome: 'live de quinta.mp4', idiomas: [], ...p }, w = e.pedir({ fazer: 'fala', modelo: 'escuta', titulo: tituloDaFala(fala), descricao: '', forma: 'deitada', quantas: 1, fala });
    await w.esperar(semFim(), 9000);
    return w;
  };
  const arquivos = (): string[] => (existsSync(join(pasta, 'Vídeos')) ? readdirSync(join(pasta, 'Vídeos')).sort() : []), ler = (nome: string): string => readFileSync(join(pasta, 'Vídeos', nome), 'utf8');
  beforeEach(() => { pasta = novaPasta(); sozinhas.length = 0; vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { e.fechar(); rmSync(pasta, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it('sai a legenda, a tradução e os textos, com o nome do vídeo', async () => {
    nova();
    const w = await pronto({ idiomas: ['en', 'es'] });
    expect([w.t.estado, w.t.agora, w.t.feito]).toEqual(['pronto', 'Na legenda em espanhol, 2 linhas ficaram sem tradução.', 1]);
    expect(arquivos()).toEqual(['live de quinta (espanhol).srt', 'live de quinta (inglês).srt', 'live de quinta - para publicar.txt', 'live de quinta.srt']);
    expect(w.t.fala).toMatchObject({ fazer: 'publicar', textos: TEXTOS, arquivos: [{ nome: 'live de quinta.srt' }, { nome: 'live de quinta (inglês).srt' }, { nome: 'live de quinta (espanhol).srt' }, { nome: 'live de quinta - para publicar.txt' }] });
    expect(ler('live de quinta.srt')).toContain('00:00:12,000 --> ');
    expect(ler('live de quinta (inglês).srt')).toContain('inglês: Vamos instalar o Docker.');
    expect(e.caminhoDe(w.t.fala!.arquivos[0]!.id)).toBe(w.caminhos[0]);
    expect(w.t.imagens).toEqual([]);
    // De novo, igual: serve a que já está lá. Com outra no lugar, nada é escrito por cima.
    expect((await pronto({ fazer: 'legenda' })).t.fala!.arquivos.map((a) => a.nome)).toEqual(['live de quinta.srt']);
    expect(arquivos()).toHaveLength(4);
    writeFileSync(join(pasta, 'Vídeos', 'live de quinta.srt'), 'a que eu corrigi');
    await pronto({ fazer: 'legenda' });
    expect(arquivos()).toContain('live de quinta (2).srt');
  });
  it('quando os capítulos não saem, ele conta', async () => {
    nova({ escutar: async () => ouvido({ dura: 300 }) });
    expect((await pronto()).t.agora).toContain('Os capítulos não saíram');
  });
  it('sem IA ou com ela caída, a legenda sai do mesmo jeito e ele diz o que faltou', async () => {
    nova({ daFala: { notas: () => null, textos: () => null, traduzir: () => null, procurar: () => null } });
    const sem = await pronto({ idiomas: ['en'] });
    expect(sem.t.agora).toContain('Sem uma IA ligada eu não traduzo para inglês. Saiu só a legenda');
    expect(arquivos()).toEqual(['live de quinta.srt']);
    const caiu = async (): Promise<never> => { throw new Error('rede'); };
    nova({ daFala: { notas: caiu, textos: caiu, traduzir: caiu, procurar: caiu } });
    const w = await pronto({ idiomas: ['en'] });
    expect(w.t).toMatchObject({ estado: 'pronto', agora: 'A tradução para inglês não saiu: a IA não respondeu. Saiu só a legenda: a IA não respondeu na hora de escrever os textos. Peça de novo, que eu já ouvi.' });
    expect((await pronto({ fazer: 'achar', procura: 'hospedagem' })).t).toMatchObject({ agora: 'Procurei só pela palavra: a IA não respondeu.', fala: { achadas: [] } });
  });
  it('as notas de um áudio saem em um documento, e o curto aparece inteiro', async () => {
    const notas: Notas = { resumo: 'Hoje tem live.', pontos: [{ de: 12, texto: 'Instalar o Docker.' }], decisoes: [], tarefas: [{ texto: 'Responder', quem: 'eu', prazo: 'no fim' }], duvidas: [] }, foi: string[] = [];
    nova({ saida: async (tipo) => { foi.push(tipo); const p = join(pasta, 'Vídeos'); mkdirSync(p, { recursive: true }); return p; }, daFala: { notas: async () => notas, textos: () => null, traduzir: () => null, procurar: () => null } });
    writeFileSync(join(pasta, 'reunião.ogg'), 'x');
    utimesSync(join(pasta, 'reunião.ogg'), 5000, 5000);
    const w = await pronto({ fazer: 'notas', caminho: join(pasta, 'reunião.ogg'), nome: 'reunião.ogg' });
    expect([w.t.estado, w.t.agora, arquivos(), foi]).toEqual(['pronto', '', ['reunião - notas.docx'], ['som']]);
    expect(w.t.fala).toMatchObject({ notas, dito: DITO.join(' '), pasta: 'Músicas', quando: 5_000_000 });
    expect(w.t.fala!.video).toBeUndefined();
    const doc = lerDocumento(readFileSync(join(pasta, 'Vídeos', 'reunião - notas.docx')), '.docx');
    for (const t of ['Hoje tem live.', 'Responder', 'O que foi dito', 'Vamos instalar o Docker.']) expect(doc).toContain(t);
    expect(contarFala(w.t.fala!)).toContain('dentro de Músicas: reunião - notas.docx.');
    expect(ficouPronto(w.t.fala!)).toBe('As notas de reunião.ogg ficaram prontas');
    // O mesmo pedido de novo não enche a pasta.
    await pronto({ fazer: 'notas', caminho: join(pasta, 'reunião.ogg'), nome: 'reunião.ogg' });
    expect(arquivos()).toHaveLength(1);
  });
  it('sem IA as notas viram só a transcrição, e ele diz por quê', async () => {
    nova({ daFala: { notas: () => null, textos: () => null, traduzir: () => null, procurar: () => null } });
    const w = await pronto({ fazer: 'notas' });
    expect([w.t.agora, arquivos(), ficouPronto(w.t.fala!)]).toEqual(['Saiu só a transcrição: o resumo, os pontos e as tarefas quem escreve é a IA, e nenhuma está ligada.', ['live de quinta - transcrição.docx'], 'A transcrição de live de quinta.mp4 ficou pronta']);
  });
  it('acha pela palavra antes de perguntar para a IA, e não cria arquivo', async () => {
    nova();
    expect((await pronto({ fazer: 'achar', procura: 'docker' })).t.fala!.achadas).toEqual([{ de: 12, texto: 'Vamos instalar o Docker.' }]);
    expect((await pronto({ fazer: 'achar', procura: 'hospedagem' })).t.fala).toMatchObject({ procura: 'hospedagem', achadas: [{ de: 12, texto: 'pelo assunto' }] });
    expect(arquivos()).toEqual([]);
  });
  it.each<[string, Partial<OpcoesDoEstudio>, string]>([
    ['sem janela aberta', { escutar: async () => null }, 'preciso da janela do Menoli aberta'],
    ['ninguém fala', { escutar: async () => ouvido({ palavras: [] }) }, 'Não ouvi ninguém falando'],
  ])('%s: explica o que falta', async (_, o, frase) => {
    nova(o);
    const w = await pronto();
    expect([w.t.estado, arquivos()]).toEqual(['erro', []]);
    expect(w.t.agora).toContain(frase);
  });
  it('sem a escuta nem entra na fila, e parar no meio guarda a legenda que já saiu', async () => {
    nova({ temEscuta: () => false });
    await expect(pronto()).rejects.toThrow('preciso ouvir o arquivo');
    let id = '';
    nova({ daFala: { notas: () => null, textos: async (_f, _d, sinal) => { setTimeout(() => e.parar(id), 10); return new Promise((_ok, nao) => sinal.addEventListener('abort', () => nao(new DOMException('x', 'AbortError')))); }, traduzir: () => null, procurar: () => null } });
    const fala: PedidoDeFala = { fazer: 'publicar', caminho: join(pasta, 'a.mp4'), nome: 'a.mp4', idiomas: [] }, w = e.pedir({ fazer: 'fala', modelo: 'escuta', titulo: 'x', descricao: '', forma: 'deitada', quantas: 1, fala });
    id = w.t.id;
    await w.esperar(semFim(), 9000);
    expect([w.t.estado, arquivos()]).toEqual(['parado', ['a.srt']]);
  });
});

describe('o que ele já ouviu', () => {
  let casa = '', video = '', ouviu = 0, pode = true;
  const nova = (r: Escutado | null = ouvido()): Escutas => new Escutas({ pasta: join(casa, 'escutas'), pode: () => pode, ouvir: async () => { ouviu++; return r; } }), ouvir = (x: Escutas, trecho = {}) => x.ouvir(video, trecho, semFim(), () => undefined);
  beforeEach(() => { casa = novaPasta(); video = join(casa, 'live.mp4'); writeFileSync(video, 'um vídeo'); ouviu = 0; pode = true; });
  afterEach(() => { rmSync(casa, { recursive: true, force: true }); });

  it('não ouve duas vezes, e um trecho sai do que já foi ouvido', async () => {
    await ouvir(nova());
    // Depois de reabrir o aplicativo.
    const x = nova();
    expect(await ouvir(x)).toEqual(ouvido());
    expect((await ouvir(x, { de: 11, ate: 20 }))!.palavras.map(([t]) => t).join(' ')).toBe('Vamos instalar o Docker.');
    expect([ouviu, await x.quantas()]).toEqual([1, 1]);
    // Medir nunca usa o guardado, e um trecho sozinho não fica guardado como se fosse o vídeo.
    await ouvir(x, { soMedir: true });
    expect(ouviu).toBe(2);
  });
  it('o vídeo que mudou, o trecho e o que não tem fala não valem para depois', async () => {
    const x = nova();
    await ouvir(x, { de: 1, ate: 5 });
    await ouvir(nova(ouvido({ palavras: [] })));
    expect(await x.quantas()).toBe(0);
    await ouvir(x);
    writeFileSync(video, 'outro vídeo maior');
    expect(await x.guardada(video)).toBeNull();
    await ouvir(x);
    utimesSync(video, 5000, 5000);
    expect(await x.guardada(video)).toBeNull();
    rmSync(video);
    const todas = [];
    for await (const g of x.todas()) todas.push(g);
    expect(todas).toEqual([]);
  });
  it('quando nada pode ficar guardado, não fica, e dá para esquecer tudo', async () => {
    const x = nova();
    pode = false;
    await ouvir(x);
    expect(existsSync(join(casa, 'escutas'))).toBe(false);
    pode = true;
    await ouvir(x);
    expect((await x.guardada(video))?.dura).toBe(60);
    await x.esquecer();
    expect([await x.quantas(), existsSync(video)]).toEqual([0, true]);
    await ouvir(x);
    writeFileSync(join(casa, 'escutas', readdirSync(join(casa, 'escutas'))[0]!), '{"palavras":[["a"');
    expect(await x.guardada(video)).toBeNull();
  });
});

describe('a ferramenta', () => {
  const ctx = { sinal: semFim(), origem: 'ia' } as unknown as Contexto, frases = frasesDe(falada(DITO));
  const feito: Partial<TrabalhoDoEstudio> = { estado: 'pronto', agora: '', feito: 1, fala: { fazer: 'publicar', nome: 'live.mp4', textos: TEXTOS, arquivos: [{ id: '1', nome: 'live.srt' }] } };
  const montar = (t: Partial<TrabalhoDoEstudio> = feito, { escuta = true, semIa = false, acabou = true, ja = null as Frase[] | null, todas = [] as Array<{ nome: string; frases: Frase[] }> } = {}) => {
    const pedir = vi.fn((p: { fala?: PedidoDeFala; titulo: string }) => { void p; return { t: { id: 't', imagens: [], ...t }, caminhos: t.estado === 'pronto' ? ['/v/live.srt'] : [], esperar: async () => acabou }; }), lixeira = vi.fn(async () => undefined), peloAssunto = vi.fn(async () => (semIa ? null : [{ de: 12, texto: 'pela IA' }]));
    const f = ferramentaDeFala({ pedir, semIa: () => semIa, lixeira } as never, { achar: async (d) => ({ caminho: `/v/${d}`, nome: d }), temEscuta: () => escuta, frases: async () => ja, async *todas() { yield* todas; }, peloAssunto });
    return { pedir, lixeira, peloAssunto, f, rodar: (a: Record<string, unknown>, origem = 'ia') => Promise.resolve(f.executar({ fazer: 'publicar', arquivo: 'live.mp4', ...a }, { ...ctx, origem } as Contexto)) };
  };
  it('publicar entra na fila do Estúdio, e os textos voltam com botão de copiar', async () => {
    const m = montar(), r = await m.rodar({ idiomas: 'inglês e espanhol' });
    expect(m.pedir.mock.calls[0]![0]).toMatchObject({ fazer: 'fala', titulo: 'Preparar live.mp4 para publicar', fala: { caminho: '/v/live.mp4', idiomas: ['en', 'es'] } });
    expect(r).toMatchObject({ externo: true, fala: 'Os textos para publicar live.mp4 ficaram prontos.', rastro: [{ fez: 'criou', caminho: '/v/live.srt' }] });
    expect(r.texto).toBe('**Títulos**\n\n1. Docker do zero\n\n**Descrição**\n\n```\nAprenda.\n\n#docker\n```\n\n**Marcadores**\n\n```\ndocker\n```\n\n**Primeiro comentário**\n\n```\nE aí?\n```\n\nNa pasta Menoli, dentro de Vídeos: live.srt.');
    expect(await r.desfazer!()).toContain('Lixeira');
    expect(m.lixeira).toHaveBeenCalledWith(['/v/live.srt']);
    // Pela IA, os textos vão inteiros para a tela: ela não precisa repetir. Sem a IA, o próprio texto já é a resposta.
    expect([r.naTela, r.paraIa!.includes('não repita')]).toEqual([r.texto, true]);
    const direto = await montar().rodar({}, 'comando');
    expect([direto.naTela, direto.texto]).toEqual([undefined, r.texto]);
  });
  it('o que já foi ouvido responde na hora, sem fila e sem precisar da escuta', async () => {
    const m = montar(feito, { ja: frases, escuta: false }), r = await m.rodar({ fazer: 'achar', procura: ' docker ' });
    expect(r.texto).toBe('Falaram de "docker" em live.mp4:\n\n- **0:12**: "Vamos instalar o Docker."');
    expect(r.paraIa).toContain('use fazer_cortes');
    expect([m.pedir.mock.calls.length, m.peloAssunto.mock.calls.length]).toEqual([0, 0]);
    expect((await m.rodar({ fazer: 'achar', procura: 'hospedagem' })).texto).toContain('"pela IA"');
    expect((await montar(feito, { ja: frases, semIa: true }).rodar({ fazer: 'achar', procura: 'hospedagem' })).texto).toBe('Não ouvi ninguém falar de "hospedagem" em live.mp4.');
  });
  it('sem dizer o vídeo, procura em todos os que já ouviu', async () => {
    const todas = [{ nome: 'a.mp4', frases }, { nome: 'b.mp4', frases: frasesDe(falada(['O Docker outra vez.'])) }], m = montar(feito, { todas });
    expect((await m.rodar({ arquivo: '', fazer: 'achar', procura: 'docker' })).texto).toBe('Falaram de "docker" no que eu já ouvi, em 2 momentos:\n\n- **0:12** em a.mp4: "Vamos instalar o Docker."\n- **0:00** em b.mp4: "O Docker outra vez."');
    expect((await m.rodar({ arquivo: '', fazer: 'achar', procura: 'bolo' })).texto).toBe('Não ouvi ninguém falar de "bolo" no que eu já ouvi. Foram 2 arquivos. Se está em outro, me diga o nome dele.');
    await expect(montar().rodar({ arquivo: '', fazer: 'achar', procura: 'docker' })).rejects.toThrow('Ainda não ouvi nenhum vídeo nem áudio');
  });
  it('diz o que falta', async () => {
    expect((await montar(feito, { escuta: false }).rodar({})).texto).toContain('a escuta ainda não foi baixada');
    await expect(montar().rodar({ arquivo: '' })).rejects.toThrow('De qual arquivo?');
    await expect(montar().rodar({ fazer: 'achar' })).rejects.toThrow('o que procurar');
    await expect(montar().rodar({ fazer: 'legenda', idiomas: 'klingon' })).rejects.toThrow('Não sei traduzir a legenda para "klingon"');
    await expect(montar(feito, { semIa: true }).rodar({ fazer: 'legenda', idiomas: 'inglês' })).rejects.toThrow('preciso de uma IA ligada');
    expect((await montar({ estado: 'rodando', agora: 'Ouvindo o vídeo', feito: 0.1 }, { acabou: false }).rodar({})).texto).toBe('Estou ouvindo live.mp4. Aviso quando ficar pronto.');
    await expect(montar({ estado: 'erro', agora: 'Não ouvi ninguém falando nesse vídeo.' }).rodar({})).rejects.toThrow('Não ouvi ninguém');
  });
  it('o cartão e o aviso contam a mesma coisa', () => {
    const d = (a: Record<string, unknown>): string => montar().f.detalhe!({ arquivo: 'live.mp4', ...a } as never, {} as never, {} as never) as string;
    expect([d({ fazer: 'publicar' }), d({ fazer: 'legenda', idiomas: 'inglês' }), d({ fazer: 'achar', procura: 'x' }), d({ fazer: 'achar', procura: 'x', arquivo: '' })]).toEqual(['Títulos, descrição, capítulos e legenda de live.mp4', 'Legenda de live.mp4\nLegenda também em inglês', 'Procurar "x" em live.mp4', 'Procurar "x" no que já foi ouvido']);
    expect([ficouPronto({ fazer: 'legenda', nome: 'a', arquivos: [{ id: '', nome: '' }] }), ficouPronto({ fazer: 'achar', nome: 'a', arquivos: [], achadas: [] })]).toEqual(['A legenda de a ficou pronta', 'Não achei isso em a']);
    expect(contarFala({ fazer: 'legenda', nome: 'a', arquivos: [{ id: '', nome: 'a.srt' }] })).toBe('Na pasta Menoli, dentro de Vídeos: a.srt.');
  });
});
