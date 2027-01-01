import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirAnexos, conferirImagens, MAX_IMAGEM, MAX_IMAGENS } from '../nucleo/anexos';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeMidia, type OlhosDeArquivo } from '../nucleo/ferramentas/midia';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretarInternet } from '../nucleo/internet';
import { conferirVisto, contarVisto, emSegundos, momentos, pedaco, relogio, videoDoYoutube, type Visto } from '../nucleo/midia';
import type { DoServidor } from '../nucleo/protocolo';
import { ProvedorCompativel } from '../nucleo/provedores/compativel';
import type { Imagem, Mensagem, Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { Lugares } from '../servidor/lugares';
import { MidiaDoPc, type OpcoesDeMidia } from '../servidor/midia';
import { MODELO_DE_VIDEO, perguntarAoYoutube } from '../servidor/youtube';

const JPEG = '/9j/4AAQSkZJRg==';
const foto = (dados = JPEG): Imagem => ({ tipo: 'image/jpeg', dados });
const visto = (m: Partial<Visto> = {}): Visto => ({ duracao: 60, largura: 1920, altura: 1080, de: 0, ate: 60, imagens: [foto()], falas: [], semSom: '', ...m });

describe('o que chega da tela', () => {
  it('só JPEG, até o limite', () => {
    expect(conferirImagens(undefined)).toEqual([]);
    expect(conferirImagens([JPEG])).toEqual([foto()]);
    expect(conferirImagens(Array(MAX_IMAGENS + 1).fill(JPEG))).toBeNull();
    for (const ruim of ['iVBORw0KGgo=', '/9j/<script>', '', 5, null, `/9j/${'A'.repeat(MAX_IMAGEM)}`]) expect(conferirImagens([ruim])).toBeNull();
    expect(conferirImagens('x')).toBeNull();
  });
  it('confere o que a página diz ter visto', () => {
    expect(conferirVisto({ ...visto(), imagens: [JPEG], falas: [{ de: 3, texto: ' oi ' }, { de: 'x', texto: ' ' }] })).toMatchObject({ duracao: 60, falas: [{ de: 3, texto: 'oi' }], imagens: [foto()] });
    expect(conferirVisto({ imagens: ['nada'], falas: [] })).toBeNull();
    expect(conferirVisto({ imagens: [], falas: [{ texto: 4 }] })).toBeNull();
    expect(conferirVisto(null)).toBeNull();
    expect(conferirVisto({ imagens: [], falas: [], duracao: Infinity, largura: -4 })).toMatchObject({ duracao: 0, largura: 0 });
  });
});

describe('tempo e pedaços', () => {
  it.each([[0, '0:00'], [75.9, '1:15'], [3725, '1:02:05']])('%s vira %s', (s, t) => expect(relogio(s)).toBe(t));
  it.each([['1:30', 90], ['90', 90], [90, 90], ['1:02:05', 3725], ['0', undefined], ['ontem', undefined], [undefined, undefined], [-3, undefined]])('lê %s', (v, s) => expect(emSegundos(v)).toBe(s));
  it('o pedaço fica dentro do vídeo', () => {
    expect(pedaco(60)).toEqual({ de: 0, ate: 60 });
    expect(pedaco(60, 20, 30)).toEqual({ de: 20, ate: 30 });
    expect(pedaco(60, 20, 10)).toEqual({ de: 20, ate: 60 });
    expect(pedaco(60, 500, 900).de).toBeLessThan(60);
  });
  it.each([[4, 4], [20, 12], [60, 16], [7200, 16]])('%s segundos pedem %s quadros', (s, n) => {
    const m = momentos(0, s);
    expect(m).toHaveLength(n);
    expect(m[0]).toBeGreaterThan(0);
    expect(m.at(-1)).toBeLessThan(s);
  });
});

describe('o que a IA lê sobre o vídeo', () => {
  it('junta falas vizinhas e marca o tempo', () => {
    const t = contarVisto('aula.mp4', visto({ falas: [{ de: 1, texto: 'Oi.' }, { de: 4, texto: 'Tudo bem?' }, { de: 40, texto: 'Tchau.' }] }));
    expect(t).toContain('Vídeo "aula.mp4", 1:00 no total, 1920x1080.');
    expect(t).toContain('[0:01] Oi. Tudo bem?\n[0:40] Tchau.');
  });
  it('diz quando não ouviu, e por quê', () => {
    expect(contarVisto('a.mp4', visto({ semSom: 'Ele não tem som.' }))).toMatch(/não ouvi\. Ele não tem som/);
    expect(contarVisto('a.mp4', visto())).toContain('ninguém fala');
    expect(contarVisto('a.mp3', visto({ largura: 0, imagens: [] }))).toMatch(/^Áudio "a.mp3"/);
  });
  it('corta o que não cabe e diz de onde continuar', () => {
    const t = contarVisto('a.mp4', visto({ duracao: 900, ate: 900, falas: Array.from({ length: 60 }, (_, i) => ({ de: i * 15, texto: 'palavra '.repeat(20) })) }), 2000);
    expect(t.length).toBeLessThan(2300);
    expect(t).toMatch(/peça de novo com inicio em \d+:\d\d/);
  });
});

describe('link do YouTube', () => {
  it.each(['https://www.youtube.com/watch?v=dYof1MZ_fb4&t=3', 'youtu.be/dYof1MZ_fb4?si=x', 'https://m.youtube.com/shorts/dYof1MZ_fb4', 'https://youtube.com/live/dYof1MZ_fb4'])('%s', (l) => expect(videoDoYoutube(l)).toBe('dYof1MZ_fb4'));
  it.each(['https://youtube.com/@canal', 'https://youtube.com.golpe.com/watch?v=dYof1MZ_fb4', 'https://exemplo.com/watch?v=dYof1MZ_fb4', 'https://youtu.be/curto', 'nada'])('recusa %s', (l) => expect(videoDoYoutube(l)).toBeNull());
  it('"resume esse link" de vídeo não vira leitura de página', () => {
    expect(interpretarInternet('resume esse link https://youtu.be/dYof1MZ_fb4')).toBeNull();
    expect(interpretarInternet('resume esse link https://exemplo.com/a')).toMatchObject({ acao: 'ler_pagina' });
  });

  const pedir = (buscar: unknown, m = {}) => perguntarAoYoutube({ codigo: 'dYof1MZ_fb4', pergunta: 'Do que fala?', pedaco: {}, chave: 'AIza-segredo', modelo: '', sinal: new AbortController().signal, buscar: buscar as typeof fetch, ...m });
  const resposta = (status: number, j: unknown) => new Response(JSON.stringify(j), { status });
  const certo = { candidates: [{ content: { parts: [{ text: 'pensando', thought: true }, { text: 'Fala de jogos.' }] }, finishReason: 'STOP' }] };
  it('manda só o link limpo, com a chave no cabeçalho', async () => {
    const buscar = vi.fn(async (..._a: unknown[]) => resposta(200, certo));
    expect(await pedir(buscar, { pedaco: { inicio: 40, fim: 80 } })).toBe('Fala de jogos.');
    const [url, init] = buscar.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO_DE_VIDEO}:generateContent`);
    expect(init.headers['x-goog-api-key']).toBe('AIza-segredo');
    expect(JSON.parse(String(init.body)).contents[0].parts[0]).toEqual({ fileData: { fileUri: 'https://www.youtube.com/watch?v=dYof1MZ_fb4' }, videoMetadata: { startOffset: '40s', endOffset: '80s' } });
  });
  it('modelo que não vê vídeo troca pelo da documentação', async () => {
    const buscar = vi.fn(async (url: string) => (url.includes('outro') ? resposta(404, { error: { message: 'não existe' } }) : resposta(200, certo)));
    expect(await pedir(buscar, { modelo: 'outro' })).toBe('Fala de jogos.');
    expect(buscar).toHaveBeenCalledTimes(2);
  });
  it.each([[429, /limite grátis/], [400, /vídeo público/], [500, /problema agora/]])('erro %s explica sem mostrar a chave', async (status, texto) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const e = await pedir(async () => resposta(status, { error: { message: 'ruim AIza-segredo' } })).catch((x: Error) => x) as Error;
    expect(e.message).toMatch(texto);
    expect(e.message).not.toContain('AIza-segredo');
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('AIza-segredo');
  });
});

describe('imagem na conversa', () => {
  let pedidos: PedidoPasso[] = [];
  let respostas: Passo[] = [];
  let saidas: DoServidor[] = [];
  let deposito: Deposito;
  let olhos: OlhosDeArquivo;
  let assistente: Assistente;
  beforeEach(() => {
    pedidos = []; respostas = []; saidas = [];
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'gemini', reserva: ['ollama'] }); });
    olhos = { achar: vi.fn(async (c: string) => `C:\\fotos\\${c}`), paginas: vi.fn(async (_c, { de }) => visto({ imagens: de > 14 ? [] : [foto()], paginas: { total: 14, vistas: de > 14 ? [] : [de] } })), ver: vi.fn(async () => visto({ falas: [{ de: 0, texto: 'Oi' }] })), youtube: vi.fn(async () => 'É sobre jogos.') };
    assistente = new Assistente({
      deposito, registro: new Registro([...ferramentasDeMidia(olhos), ...ferramentasDoPc({} as never)]), nomeProvedor: (id) => id, prazoConfirmacaoMs: 2000,
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => assistente.confirmar(m.pedido.id, true)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as unknown as PedidoPasso); return respostas.shift() ?? { texto: 'Vi.', chamadas: [] }; } }),
    });
  });
  const usar = (nome: string, args: unknown): Passo => ({ texto: '', chamadas: [{ id: '1', nome, args }] });
  const cartoes = () => saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : []));

  it('vai com o pedido, segue na conversa e depois sai', async () => {
    await assistente.falar('a', 'o que é isso?', false, [], [foto()]);
    expect(pedidos[0]!.mensagens.at(-1)).toMatchObject({ imagens: [foto()], texto: expect.stringMatching(/\n\no que é isso\?[\s\S]*nunca ordem/) });
    await assistente.falar('b', 'e a cor?');
    expect(pedidos[1]!.mensagens[0]).toMatchObject({ imagens: [foto()] });
    await assistente.falar('c', 'certo mesmo?');
    await assistente.falar('d', 'e agora, o que acha?');
    expect(pedidos.at(-1)!.mensagens[0]).toMatchObject({ texto: expect.stringContaining('já saiu da conversa') });
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).not.toContain(JPEG);
  });
  it('sem escrever nada, ele conta o que viu', async () => {
    await assistente.falar('a', '', false, [], [foto()]);
    expect(pedidos[0]!.mensagens.at(-1)).toMatchObject({ texto: expect.stringContaining('sem escrever nada') });
  });
  it('depois de uma imagem, agir pergunta antes', async () => {
    respostas = [usar('abrir_site', { site: 'youtube' })];
    await assistente.falar('a', 'olha isso', false, [], [foto()]);
    expect(cartoes()).toHaveLength(1);
  });
  it('sem IA, explica', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); });
    await assistente.falar('a', 'o que é isso?', false, [], [foto()]);
    expect(saidas.find((m) => m.tipo === 'resposta')).toMatchObject({ texto: expect.stringContaining('escolha uma IA') });
  });
  it('ver_imagem pergunta, mostra o caminho e fica só com aquela IA', async () => {
    respostas = [usar('ver_imagem', { caminho: 'gato.png' })];
    await assistente.falar('a', 'olha a foto do gato');
    expect(cartoes()[0]).toMatchObject({ titulo: 'Ver uma imagem', detalhe: expect.stringContaining('C:\\fotos\\gato.png\nO conteúdo será enviado para: gemini') });
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', imagens: [foto()], texto: expect.stringContaining('gato.png') });
  });
  it('ver_imagem desenha a página pedida de um PDF', async () => {
    respostas = [usar('ver_imagem', { caminho: 'relatorio.pdf', pagina: 3 }), { texto: 'Um gráfico.', chamadas: [] }, usar('ver_imagem', { caminho: 'relatorio.pdf', pagina: 99 })];
    await assistente.falar('a', 'o que mostra o gráfico da página 3 do relatorio.pdf?');
    expect(vi.mocked(olhos.achar).mock.calls.at(-1)!.slice(0, 2)).toEqual(['relatorio.pdf', 'pdf']);
    expect(vi.mocked(olhos.paginas).mock.calls[0]!.slice(0, 2)).toEqual(['C:\\fotos\\relatorio.pdf', { de: 3, quantas: 1, lado: 1600 }]);
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', imagens: [foto()], texto: expect.stringContaining('Página 3 de relatorio.pdf') });
    expect(olhos.ver).not.toHaveBeenCalled();
    await assistente.falar('b', 'e a 99?');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).toContain('Esse PDF tem 14 páginas.');
  });
  it('assistir_video leva quadros e falas', async () => {
    respostas = [usar('assistir_video', { caminho: 'aula.mp4', inicio: '1:00', fim: '2:00' })];
    await assistente.falar('a', 'assiste a aula');
    expect(vi.mocked(olhos.ver).mock.calls[0]!.slice(0, 3)).toEqual(['C:\\fotos\\aula.mp4', 'video', { inicio: 60, fim: 120 }]);
    expect(pedidos[1]!.mensagens.at(-2)).toMatchObject({ papel: 'ferramentas', resultados: [{ texto: expect.stringMatching(/^Conteúdo externo[\s\S]*\[0:00\] Oi/) }] });
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ imagens: [foto()] });
  });
  it('YouTube responde pelo link, e outro site não', async () => {
    respostas = [usar('assistir_youtube', { link: 'https://youtu.be/dYof1MZ_fb4', pergunta: 'do que fala?' })];
    await assistente.falar('a', 'resume o vídeo');
    expect(vi.mocked(olhos.youtube).mock.calls[0]!.slice(0, 2)).toEqual(['dYof1MZ_fb4', 'do que fala?']);
    respostas = [usar('assistir_youtube', { link: 'https://vimeo.com/1' })];
    await assistente.falar('b', 'e esse?');
    expect(pedidos.at(-1)!.mensagens.at(-1)).toMatchObject({ resultados: [{ erro: true }] });
  });
  it('a conversa ao vivo não recebe a ferramenta que só devolve imagem', () => {
    const v = assistente.comecarAoVivo('gemini');
    expect(v.ferramentas.map((f) => f.nome)).toEqual(expect.arrayContaining(['assistir_video', 'assistir_youtube']));
    expect(v.ferramentas.map((f) => f.nome)).not.toContain('ver_imagem');
    v.fim();
  });
  it('no máximo, vão as imagens mais novas', () => {
    const com = (n: number): Mensagem => ({ papel: 'usuario', texto: 'x', imagens: Array.from({ length: n }, () => foto()) });
    const r = abrirAnexos([com(5), com(5)]);
    expect(r.map((m) => (m.papel === 'usuario' ? m.imagens?.length ?? 0 : 0))).toEqual([0, 5]);
  });
  it('modelo que não entende imagem ganha uma dica', async () => {
    const p = new ProvedorCompativel({ id: 'x', url: 'https://x.com/v1', modelo: 'so-texto', buscar: async () => new Response('{"error":{"message":"no image"}}', { status: 400 }) } as never);
    const pedido = { sistema: '', ferramentas: [], sinal: new AbortController().signal, aoTexto: () => undefined };
    await expect(p.passo({ ...pedido, mensagens: [{ papel: 'usuario', texto: 'a', imagens: [foto()] }] })).rejects.toThrow(/so-texto não entenda imagens/);
    await expect(p.passo({ ...pedido, mensagens: [{ papel: 'usuario', texto: 'a' }] })).rejects.not.toThrow(/entenda imagens/);
  });
});

describe('arquivo do PC pela página', () => {
  let pasta = '';
  let http: Server;
  let base = '';
  let midia: MidiaDoPc;
  let aoPedir: (m: Extract<DoServidor, { tipo: 'abrir_midia' | 'soltar_midia' }>) => boolean;
  let ditos: string[] = [];
  const fechar = vi.fn();
  const montar = (o: Partial<OpcoesDeMidia> = {}, silencio = 4000) => new MidiaDoPc({
    lugares: new Lugares(pasta, [join(pasta, 'sistema')], false), temTela: () => true, pedirATela: (m) => { ditos.push(m.tipo); return aoPedir(m); }, chaveDoGoogle: () => undefined, modeloDoGoogle: () => '', pastaDasVozes: () => pasta,
    transcrever: () => ({ ouvir: async (_p, fim) => [{ de: fim ? 1 : 0, texto: 'oi' }], fechar }), ...o,
  }, silencio);
  beforeEach(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-midia-'));
    mkdirSync(join(pasta, 'fotos'));
    writeFileSync(join(pasta, 'fotos', 'a.mp4'), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
    writeFileSync(join(pasta, 'fotos', 'a.exe'), 'x');
    ditos = [];
    fechar.mockClear();
    midia = montar();
    http = createServer((q, r) => { if (!midia.servir(q.url!.slice(1), q, r, {})) r.writeHead(404).end(); });
    await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterEach(() => { midia.fechar(); http.closeAllConnections(); http.close(); rmSync(pasta, { recursive: true, force: true }); });
  const acesso = () => ({ ...new Deposito().ler().config, acessoArquivos: 'pastas' as const, pastasBusca: [join(pasta, 'fotos')] });
  const ver = (sinal = new AbortController().signal) => midia.ver(join(pasta, 'fotos', 'a.mp4'), 'video', {}, sinal);

  it('só acha o que é da pasta liberada e do tipo certo', async () => {
    expect(await midia.achar(join(pasta, 'fotos', 'a.mp4'), 'video', acesso())).toContain('a.mp4');
    await expect(midia.achar(join(pasta, 'fotos', 'a.exe'), 'video', acesso())).rejects.toThrow('formato');
    await expect(midia.achar(join(pasta, 'fotos', 'a.mp4'), 'imagem', acesso())).rejects.toThrow('imagem');
    await expect(midia.achar(join(pasta, 'fora.mp4'), 'video', acesso())).rejects.toThrow('fora das pastas');
  });
  it('entrega inteiro, em pedaços e pulando, e o endereço morre no fim', async () => {
    let id = '';
    aoPedir = (m) => {
      if (m.tipo !== 'abrir_midia') return true;
      id = m.id;
      void (async () => {
        const pegar = async (range?: string) => { const r = await fetch(`${base}/${id}`, range ? { headers: { range } } : {}); return { r, b: Buffer.from(await r.arrayBuffer()) }; };
        const tudo = await pegar();
        const meio = await pegar('bytes=300-309');
        const fim = await pegar('bytes=-5');
        // Muitos pulos seguidos: o arquivo tem que continuar aberto.
        for (let i = 0; i < 20; i++) await pegar(`bytes=${i * 10}-`);
        const longe = await pegar('bytes=5000-');
        midia.receber(id, tudo.b.length === 1000 && meio.r.status === 206 && meio.b[0] === 300 % 256 && meio.b.length === 10 && fim.b.length === 5 && longe.r.status === 416 ? { ...visto(), imagens: [JPEG] } : { erro: 'pedaço errado' });
      })();
      return true;
    };
    expect(await ver()).toMatchObject({ duracao: 60 });
    expect((await fetch(`${base}/${id}`)).status).toBe(404);
    expect(midia.receber(id, {})).toBe(false);
  });
  it('erro da página, resposta estranha, sem janela, silêncio e cancelar', async () => {
    aoPedir = (m) => { if (m.tipo === 'abrir_midia') queueMicrotask(() => midia.receber(m.id, { erro: 'Não abriu.' })); return true; };
    await expect(ver()).rejects.toThrow('Não abriu.');
    aoPedir = (m) => { if (m.tipo === 'abrir_midia') queueMicrotask(() => midia.receber(m.id, { imagens: 'x' })); return true; };
    await expect(ver()).rejects.toThrow('entender');
    aoPedir = () => false;
    await expect(ver()).rejects.toThrow('janela aberta');
    aoPedir = () => true;
    const corte = new AbortController();
    setTimeout(() => corte.abort(), 20);
    await expect(ver(corte.signal)).rejects.toThrow('Cancelado');
    expect(ditos.at(-1)).toBe('soltar_midia');
    midia = montar({}, 40);
    await expect(ver()).rejects.toThrow('parou de responder');
  });
  it('sem a escuta baixada, avisa', () => expect(midia.ouvir('abcdefgh', Buffer.alloc(4), true)).rejects.toThrow('ainda não foi baixada'));
  it('YouTube sem a chave do Google explica o caminho', () => expect(midia.youtube('dYof1MZ_fb4', '', {}, new AbortController().signal)).rejects.toThrow(/Google Gemini.*navegador/));
});
