import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { decodePDFRawStream, degrees, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from '@cantoo/pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import type { Edicao } from '../nucleo/edicao';
import type { Args } from '../nucleo/esquema';
import { ErroFerramenta, type Contexto } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { entre, levar, passo, virar } from '../nucleo/arrumarPaginas';
import { comoFicou, escreverMontagem, interpretarPdf, lerArquivos, lerDito, lerGraus, lerMontagem, lerPaginas, lerPartes, nomeDoPdf, paginasDitas, soPergunta } from '../nucleo/mexerPdf';
import { ferramentasDeArquivos } from '../servidor/ferramentas/arquivos';
import { ferramentaDePdf } from '../servidor/ferramentas/pdf';
import { textoCorridoDoPdf } from '../servidor/lerPdf';
import { lerDocumento } from '../nucleo/documentos/ler';
import type { PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import type { PaginaDeTexto } from '../nucleo/textoDoPdf';
import { Lugares } from '../servidor/lugares';
import { comoEsta, lerJpeg } from '../servidor/pdf';
import { olhosDePdf } from '../servidor/pdfDigitalizado';

describe('o que a pessoa diz', () => {
  const de = (t: string, total = 10): string => lerPaginas(t, total).map((x) => x + 1).join(' ');
  it.each([
    ['1-3, 7', '1 2 3 7'], ['1 a 3 e 7', '1 2 3 7'], ['última', '10'], ['as duas últimas', '9 10'], ['últimas 3', '8 9 10'], ['2 em diante', '2 3 4 5 6 7 8 9 10'], ['da 5 até o fim', '5 6 7 8 9 10'], ['8-', '8 9 10'],
    ['ímpares', '1 3 5 7 9'], ['inverter', '10 9 8 7 6 5 4 3 2 1'], ['até a 3', '1 2 3'], ['3-1', '3 2 1'], ['depois da 8', '9 10'], ['a capa', '1'], ['', '1 2 3 4 5 6 7 8 9 10'],
  ])('páginas: %s', (dito, sai) => expect(de(dito)).toBe(sai));
  it('página que não existe e frase sem sentido são recusadas', () => {
    expect(() => de('12')).toThrow('Esse PDF tem 10 páginas, e a 12 não existe.');
    expect(() => de('abacate')).toThrow('Não entendi as páginas');
  });
  it('partes, giro e nomes', () => {
    expect(['cada', 'de 5 em 5', 'a cada 3 páginas', '1-3'].map(lerPartes)).toEqual([1, 5, 3, null]);
    expect(['esquerda', '', '180', 'cabeça pra baixo', '90 para a esquerda'].map(lerGraus)).toEqual([270, 90, 180, 180, 270]);
    expect(() => lerGraus('45')).toThrow('90 graus');
    expect([[0, 1, 2, 6], [0, 1], [9, 8]].map(paginasDitas)).toEqual(['1 a 3 e 7', '1 e 2', '10 e 9']);
    expect(nomeDoPdf('tirar', 'livro', [3])).toBe('livro (sem a página 4)');
  });
  it('vários arquivos em uma linha ou um por linha', () => {
    expect(lerArquivos('- a.pdf\n- b.pdf')).toEqual(['a.pdf', 'b.pdf']);
    expect(lerArquivos('a.pdf, b.pdf e c d.jpg')).toEqual(['a.pdf', 'b.pdf', 'c d.jpg']);
    expect(lerArquivos('João e Maria.pdf')).toEqual(['João e Maria.pdf']);
  });
  it.each([
    ['último PDF', { o: 'pdf' }], ['o pdf que eu baixei', { o: 'pdf' }], ['3 últimas fotos', { o: 'fotos', quantas: 3 }], ['as duas últimas fotos', { o: 'fotos', quantas: 2 }], ['última foto', { o: 'fotos', quantas: 1 }], ['últimas 5 fotos', { o: 'fotos', quantas: 5 }],
    ['PDFs da pasta Notas', { o: 'pasta', nome: 'notas', so: 'pdf' }], ['minhas fotos da pasta viagem', { o: 'pasta', nome: 'viagem', so: 'foto' }], ['a pasta Downloads', { o: 'pasta', nome: 'downloads', so: null }],
    ['colada', { o: 'colada', qual: 1 }], ['colada 2', { o: 'colada', qual: 2 }], ['fotos coladas', { o: 'colada', qual: null }], ['últimas fotos', { o: 'nome' }], ['contrato.pdf', { o: 'nome' }], ['ultimo.pdf', { o: 'nome' }],
  ])('%s', (linha, d) => expect(lerDito(linha)).toEqual(d));
  it.each<[string, Args]>([
    ['junta o Contrato Ação.pdf, anexo.pdf e foto.jpg em um pdf só', { fazer: 'juntar', arquivos: 'Contrato Ação.pdf\nanexo.pdf\nfoto.jpg' }], ['separa as páginas 1 a 3 do contrato.pdf', { fazer: 'separar', arquivos: 'contrato.pdf', paginas: 'as páginas 1 a 3' }],
    ['tira a última página do livro.pdf', { fazer: 'tirar', arquivos: 'livro.pdf', paginas: 'a última página' }], ['gira a página 2 do scan.pdf para a esquerda', { fazer: 'girar', arquivos: 'scan.pdf', paginas: 'a página 2', como: 'esquerda' }],
    ['diminui o contrato.pdf pra 5 MB', { fazer: 'diminuir', arquivos: 'contrato.pdf', como: '5 MB' }], ['comprime o último pdf', { fazer: 'diminuir', arquivos: 'último pdf', como: 'menor' }], ['transforma a.jpg e b.png em um pdf', { fazer: 'juntar', arquivos: 'a.jpg\nb.png' }],
    ['separa o livro.pdf em páginas', { fazer: 'separar', arquivos: 'livro.pdf', paginas: 'cada' }], ['numera as páginas do tcc.pdf', { fazer: 'numerar', arquivos: 'tcc.pdf' }], ['inverte a ordem das páginas do x.pdf', { fazer: 'ordenar', arquivos: 'x.pdf', paginas: 'inverter' }],
  ])('%s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'mexer_pdf', args }));
  it.each<[string, Args]>([
    ['passa o contrato.pdf para word', { arquivos: 'contrato.pdf', como: 'docx' }], ['transforma o Extrato Dezembro.pdf em planilha', { arquivos: 'Extrato Dezembro.pdf', como: 'xlsx' }], ['converte o último pdf pra excel', { arquivos: 'último pdf', como: 'xlsx' }],
    ['passa as páginas 2 a 4 do livro.pdf para word', { arquivos: 'livro.pdf', como: 'docx', paginas: 'as páginas 2 a 4' }], ['extrai o texto do contrato.pdf', { arquivos: 'contrato.pdf', como: 'docx' }], ['extrai as tabelas do extrato.pdf', { arquivos: 'extrato.pdf', como: 'xlsx' }],
    ['extrai o texto do contrato.pdf em txt', { arquivos: 'contrato.pdf', como: 'txt' }], ['salva o contrato.pdf em markdown', { arquivos: 'contrato.pdf', como: 'md' }], ['passa o texto do contrato.pdf para o bloco de notas', { arquivos: 'contrato.pdf', como: 'txt' }],
  ])('para outro formato: %s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'mexer_pdf', args: { fazer: 'texto', ...args } }));
  it.each(['abre o contrato.pdf no word', 'passa o contrato.pdf pro celular', 'passa o contrato.pdf para inglês', 'passa o contrato.pdf para a pasta Notas', 'transforma o rascunho.md em word', 'resume o contrato.pdf em word', 'passa o nome do contrato.pdf para word'])('não é passar para outro formato: %s', (t) => expect(interpretar(t, new Date())?.args.fazer).not.toBe('texto'));
  it.each([['junta os PDFs da pasta Notas', 'PDFs da pasta Notas'], ['junta as últimas 5 fotos em um PDF', 'últimas 5 fotos'], ['faz um pdf com as fotos coladas', 'fotos coladas']])('sem nome de arquivo: %s', (frase, arquivos) => expect(interpretarPdf(frase)?.args).toEqual({ fazer: 'juntar', arquivos }));
  it.each(['junta os pdfs', 'junta esses dois PDFs', 'faz um pdf com as últimas notícias', 'resume o contrato.pdf', 'tira a senha do x.pdf', 'apaga o contrato.pdf', 'separa o capítulo 2 do livro.pdf', 'tira o nome do contrato.pdf', 'junta tudo em pdf', 'salva em pdf'])('com a IA: %s', (frase) => expect(interpretarPdf(frase)).toBeNull());
});

const CINZA = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
/** O mesmo JPEG com a anotação da câmera: foto em pé guardada deitada. */
const EM_PE = ((): Buffer => {
  const exif = Buffer.from([0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]), lado = Buffer.alloc(4);
  lado.writeUInt16BE(0xffe1, 0); lado.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([CINZA.subarray(0, 2), lado, exif, CINZA.subarray(2)]);
})();
function png(lado: number): Buffer {
  const parte = (t: string, d: Buffer): Buffer => { const c = Buffer.concat([Buffer.from(t), d]), a = Buffer.alloc(4), b = Buffer.alloc(4); a.writeUInt32BE(d.length); b.writeUInt32BE(crc32(c)); return Buffer.concat([a, c, b]); };
  const cabeca = Buffer.alloc(13), linhas = Buffer.alloc((lado * 3 + 1) * lado);
  cabeca.writeUInt32BE(lado, 0); cabeca.writeUInt32BE(lado, 4); cabeca[8] = 8; cabeca[9] = 2;
  for (let y = 0, s = 7; y < lado; y++) for (let x = 1; x <= lado * 3; x++) linhas[y * (lado * 3 + 1) + x] = (s = (s * 16_807) % 2_147_483_647) & 255;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', cabeca), parte('IDAT', deflateSync(linhas)), parte('IEND', Buffer.alloc(0))]);
}
/** Cada página tem uma largura só dela (101, 102...) e um texto secreto. */
async function pdf(paginas: number, mais?: (d: PDFDocument) => void | Promise<void>): Promise<Buffer> {
  const d = await PDFDocument.create();
  for (let i = 1; i <= paginas; i++) d.addPage([100 + i, 200]).drawText(`segredo${i}`, { x: 5, y: 50, size: 10 });
  await mais?.(d);
  return Buffer.from(await d.save());
}
const larguras = async (c: string): Promise<number[]> => (await PDFDocument.load(readFileSync(c))).getPages().map((p) => Math.round(p.getWidth()));
/** Tudo o que está escrito em qualquer canto do arquivo, mesmo fora das páginas. O texto do pdf-lib sai em hexadecimal. */
async function escondido(c: string): Promise<string> {
  const d = await PDFDocument.load(readFileSync(c));
  return d.context.enumerateIndirectObjects().map(([, o]) => { if (!(o instanceof PDFRawStream)) return o.toString(); try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'); } catch { return ''; } }).join('\n').replace(/<([0-9A-F]+)>/gi, (_, h: string) => Buffer.from(h, 'hex').toString('latin1'));
}

describe('no disco', () => {
  let casa = '', docs = '';
  const lixo: string[][] = [], contados: string[] = [];
  const editar = vi.fn(async (_de: string | Buffer, _e: Edicao) => ({ pronta: CINZA, visto: { imagens: [], largura: 1, altura: 1 } as never }));
  const mostrarPaginas = vi.fn(async (_c: string, _s: AbortSignal) => true);
  /** O que a janela leu em cada página. Uma foto não tem letra. */
  let escrito: Array<PaginaDeTexto | null> = [], quem: { ia: Provedor; nuvem: boolean } | null = null;
  const texto = vi.fn(async (_c: string, quais: number[], _s: AbortSignal, _a: (f: number) => void) => (quais.length ? quais.map((n) => escrito[n - 1]!) : escrito));
  const desenhar = vi.fn(async (_c: string | Buffer, { de }: { de: number }, _s: AbortSignal) => ({ imagens: [{ tipo: 'image/jpeg', dados: `pagina${de}` }], paginas: { total: escrito.length, vistas: [de] } }) as never);
  let coladas: Array<{ tipo: 'image/jpeg'; dados: string }> = [];
  const por = (nome: string, b: Buffer): string => { const c = join(docs, nome); writeFileSync(c, b); return c; };
  const usar = async (args: Args, sinal = new AbortController().signal, mais: Partial<Contexto> = {}) => {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config.acessoArquivos = 'pc'; });
    const f = ferramentaDePdf({ midia: { editar, mostrarPaginas, texto, paginas: desenhar }, ia: () => quem, lugares: new Lugares(casa, [], false), lixeira: async (c) => { lixo.push(c); for (const x of c) rmSync(x, { recursive: true }); } });
    return f.executar(args, { deposito, sinal, origem: 'comando', pedido: '', conversa: 1, agora: () => new Date(), coladas: () => ({ imagens: coladas, agora: true }), contar: (t: string) => contados.push(t), ...mais } as unknown as Contexto);
  };
  beforeEach(() => { casa = realpathSync.native(mkdtempSync(join(tmpdir(), 'pdf-'))); docs = join(casa, 'Documents'); for (const p of ['Documents', 'Downloads', 'Pictures', 'Desktop']) mkdirSync(join(casa, p)); lixo.length = contados.length = 0; coladas = []; editar.mockClear(); });
  afterEach(() => rmSync(casa, { recursive: true, force: true }));

  it('separa só as páginas pedidas, sem levar as outras escondidas, e não mexe no original', async () => {
    const original = await pdf(5, (d) => {
      // Um link da página 2 para a 5 levaria a 5 inteira junto.
      const [, dois, , , cinco] = d.getPages(), link = d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [cinco!.ref, PDFName.of('Fit')] });
      dois!.node.set(PDFName.of('Annots'), d.context.obj([d.context.register(link)]));
    }), c = por('contrato.pdf', original), r = await usar({ fazer: 'separar', arquivos: 'contrato.pdf', paginas: '2, 4' }), novo = join(docs, 'contrato (páginas 2 e 4).pdf');
    expect(r.texto).toMatch(/^\*\*contrato \(páginas 2 e 4\)\.pdf\*\*: só as páginas 2 e 4\. 2 páginas, \d/);
    expect(await larguras(novo)).toEqual([102, 104]);
    const tudo = await escondido(novo);
    expect([1, 2, 3, 4, 5].filter((i) => tudo.includes(`segredo${i}`))).toEqual([2, 4]);
    expect(readFileSync(c)).toEqual(original);
    expect(r.rastro).toEqual([{ fez: 'criou', caminho: novo }]);
    expect(await r.desfazer!()).toContain('para a Lixeira');
    expect(readdirSync(docs)).toEqual(['contrato.pdf']);
  });

  it('tira, muda a ordem, gira e numera', async () => {
    const c = por('livro.pdf', await pdf(4));
    await usar({ fazer: 'tirar', arquivos: c, paginas: 'última' });
    expect(await larguras(join(docs, 'livro (sem a página 4).pdf'))).toEqual([101, 102, 103]);
    // As que não foram citadas vêm depois: ninguém pediu para tirar página.
    await usar({ fazer: 'ordenar', arquivos: c, paginas: '3, 1' });
    expect(await larguras(join(docs, 'livro (outra ordem).pdf'))).toEqual([103, 101, 102, 104]);
    await usar({ fazer: 'girar', arquivos: c, paginas: '2', como: 'esquerda' });
    expect((await PDFDocument.load(readFileSync(join(docs, 'livro (girado).pdf')))).getPages().map((p) => p.getRotation().angle)).toEqual([0, 270, 0, 0]);
    await usar({ fazer: 'numerar', arquivos: c });
    expect(await escondido(join(docs, 'livro (numerado).pdf'))).toMatch(/1 \/ 4[\s\S]*4 \/ 4/);
    await expect(usar({ fazer: 'tirar', arquivos: c, paginas: '1-4' })).rejects.toThrow('não sobraria nenhuma');
    await expect(usar({ fazer: 'ordenar', arquivos: c, paginas: '1-4' })).rejects.toThrow('já estão nessa ordem');
    await expect(usar({ fazer: 'separar', arquivos: c, paginas: '9' })).rejects.toThrow(new ErroFerramenta('Esse PDF tem 4 páginas, e a 9 não existe.'));
  });

  it('uma página por arquivo vai para uma pasta só delas, na ordem certa', async () => {
    por('tcc.pdf', await pdf(12));
    const r = await usar({ fazer: 'separar', arquivos: 'tcc' , paginas: 'cada' }), pasta = join(docs, 'tcc (páginas)');
    expect(readdirSync(pasta).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `tcc ${String(i + 1).padStart(2, '0')}.pdf`));
    expect(await larguras(join(pasta, 'tcc 11.pdf'))).toEqual([111]);
    expect(r.texto).toBe('Separei em 12 arquivos, de **tcc 01.pdf** a **tcc 12.pdf**. Estão na pasta **tcc (páginas)**.');
    // A pessoa guardou outra coisa lá dentro: desfazer levaria junto.
    writeFileSync(join(pasta, 'minha nota.txt'), 'oi');
    expect(await r.desfazer!()).toContain('deixei como está');
    expect(lixo).toEqual([]);
    await usar({ fazer: 'separar', arquivos: 'tcc.pdf', paginas: 'de 5 em 5' });
    expect(readdirSync(join(docs, 'tcc (páginas) (2)')).sort()).toEqual(['tcc 01-05.pdf', 'tcc 06-10.pdf', 'tcc 11-12.pdf']);
  });

  it('parar no meio não deixa metade das páginas', async () => {
    por('tcc.pdf', await pdf(12));
    const parar = new AbortController();
    parar.abort();
    await expect(usar({ fazer: 'separar', arquivos: 'tcc.pdf', paginas: 'cada' }, parar.signal)).rejects.toThrow('Cancelado.');
    expect(readdirSync(docs)).toEqual(['tcc.pdf']);
  });

  it('junta PDFs e fotos na ordem dita, e a foto de celular sai em pé', async () => {
    por('a.pdf', await pdf(2)); por('b.pdf', await pdf(1)); por('foto.jpg', CINZA); por('zap.webp', Buffer.from('RIFF1234WEBPVP8 '));
    const r = await usar({ fazer: 'juntar', arquivos: 'b.pdf\nfoto.jpg\na.pdf\nzap.webp' });
    expect(r.texto).toMatch(/^\*\*b \(junto\)\.pdf\*\*: 2 PDFs e 2 imagens em um arquivo só, com 5 páginas/);
    expect(await larguras(join(docs, 'b (junto).pdf'))).toEqual([101, 595, 101, 102, 595]);
    // Só o WEBP precisou da janela. O JPG entrou do jeito que é.
    expect(editar.mock.calls.map(([de, e]) => [de, e.formato])).toEqual([[join(docs, 'zap.webp'), 'jpg']]);
    expect(contados).toEqual(['Juntando 1 de 4', 'Juntando 2 de 4', 'Juntando 3 de 4', 'Juntando 4 de 4']);
    expect([lerJpeg(CINZA), lerJpeg(EM_PE)].map((j) => [j!.cores, j!.virada, j!.bilhetes.length])).toEqual([[1, 1, 0], [1, 6, 1]]);
    expect(comoEsta(Buffer.from('GIF89a'))).toBeNull();
  });

  it('sem a janela aberta, JPG e PNG entram mesmo assim, com o lado certo', async () => {
    editar.mockRejectedValue(new ErroFerramenta('Preciso da janela aberta para editar imagens.'));
    try {
      por('deitada.jpg', EM_PE); por('zap.webp', Buffer.from('RIFF1234WEBPVP8 '));
      await usar({ fazer: 'juntar', arquivos: 'deitada.jpg' });
      expect((await PDFDocument.load(readFileSync(join(docs, 'deitada.pdf')))).getPage(0).getRotation().angle).toBe(90);
      await expect(usar({ fazer: 'juntar', arquivos: 'deitada.jpg\nzap.webp' })).rejects.toThrow('preciso da janela do Menoli aberta. Sem ela, só JPG e PNG.');
      por('scan.pdf', await pdf(1, async (d) => { d.getPage(0).drawImage(await d.embedPng(png(200))); }));
      await expect(usar({ fazer: 'diminuir', arquivos: 'scan.pdf' })).rejects.toThrow('preciso da janela do Menoli aberta');
    } finally { editar.mockReset(); editar.mockResolvedValue({ pronta: CINZA, visto: { imagens: [], largura: 1, altura: 1 } as never }); }
  });

  it('a pasta inteira, as últimas fotos e as coladas', async () => {
    const pasta = join(docs, 'viagem'); mkdirSync(pasta);
    for (const n of ['foto 10.jpg', 'foto 2.jpg', 'foto 1.jpg']) writeFileSync(join(pasta, n), CINZA);
    writeFileSync(join(pasta, 'senhas.jpg'), CINZA); writeFileSync(join(pasta, 'leia.txt'), 'oi');
    expect((await usar({ fazer: 'juntar', arquivos: pasta })).texto).toContain('3 imagens em um arquivo só');
    writeFileSync(join(pasta, 'passagem.pdf'), await pdf(1));
    rmSync(join(pasta, 'Fotos.pdf'));
    await expect(usar({ fazer: 'juntar', arquivos: pasta })).rejects.toThrow('tem 1 PDF e 3 fotos');
    expect((await usar({ fazer: 'juntar', arquivos: join(pasta, '*') })).texto).toContain('1 PDF e 3 imagens');
    expect((await usar({ fazer: 'juntar', arquivos: join(pasta, '*.jpg') })).texto).toContain(': 3 imagens');
    for (const [i, n] of ['velha.jpg', 'um.jpg', 'dois.jpg'].entries()) { const c = join(casa, 'Pictures', n); writeFileSync(c, CINZA); utimesSync(c, 1_000 + i, 1_000 + i); }
    expect((await usar({ fazer: 'juntar', arquivos: 'fotos da pasta Viagem' })).texto).toContain(': 3 imagens');
    await expect(usar({ fazer: 'juntar', arquivos: 'PDFs da pasta Receitas' })).rejects.toThrow('Não achei nenhum PDF em uma pasta chamada "receitas"');
    const recibos = (ano: string) => { mkdirSync(join(docs, ano, 'Recibos'), { recursive: true }); writeFileSync(join(docs, ano, 'Recibos', 'x.jpg'), CINZA); };
    recibos('2025');
    expect((await usar({ fazer: 'juntar', arquivos: 'fotos da pasta recibos' })).texto).toContain('1 imagem');
    recibos('2026');
    await expect(usar({ fazer: 'juntar', arquivos: 'fotos da pasta recibos' })).rejects.toThrow('Achei mais de uma pasta "Recibos"');
    for (const ano of ['2025', '2026']) rmSync(join(docs, ano), { recursive: true });
    await usar({ fazer: 'juntar', arquivos: '2 últimas fotos' });
    expect(await larguras(join(casa, 'Pictures', 'Fotos.pdf'))).toHaveLength(2);
    coladas = [{ tipo: 'image/jpeg', dados: CINZA.toString('base64') }, { tipo: 'image/jpeg', dados: CINZA.toString('base64') }];
    await usar({ fazer: 'juntar', arquivos: 'fotos coladas' });
    expect(readdirSync(join(docs, 'Menoli'))).toEqual(['Fotos.pdf']);
    await expect(usar({ fazer: 'juntar', arquivos: 'colada 3' })).rejects.toThrow('só tem 2 imagens coladas');
  });

  it('diminui só as imagens, e diz quando não dá', async () => {
    const c = por('scan.pdf', await pdf(2, async (d) => { d.getPage(0).drawImage(await d.embedPng(png(200)), { x: 0, y: 0, width: 50, height: 50 }); }));
    expect(readFileSync(c).length).toBeGreaterThan(100_000);
    const r = await usar({ fazer: 'diminuir', arquivos: 'scan.pdf', como: 'menor' }), novo = join(docs, 'scan (menor).pdf');
    expect(readFileSync(novo).length).toBeLessThan(5_000);
    expect(await escondido(novo)).toContain('segredo1');
    expect(r.texto).toMatch(/\*\*scan \(menor\)\.pdf\*\*: foi de 1\d\d KB para \d KB\./);
    expect(editar.mock.calls[0]![1]).toMatchObject({ formato: 'jpg', mudancas: [{ o: 'caber', px: 1600 }], qualidade: 0.7 });
    await expect(usar({ fazer: 'diminuir', arquivos: novo })).rejects.toThrow('já está bem comprimido');
    await expect(usar({ fazer: 'diminuir', arquivos: c, como: '5 MB' })).rejects.toThrow('menos do que você pediu');
    await expect(usar({ fazer: 'diminuir', arquivos: c, como: 'azul' })).rejects.toThrow('Não entendi o tamanho');
  });

  it('tinta de gráfica e escala invertida ficam como estão ao diminuir', async () => {
    const mexer = (muda: (d: PDFDict) => void) => pdf(1, async (d) => {
      d.getPage(0).drawImage(await d.embedPng(png(120)));
      await d.flush();
      for (const [, o] of d.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) muda(o.dict);
    });
    por('invertida.pdf', await mexer((d) => d.set(PDFName.of('Decode'), d.context.obj([1, 0, 1, 0, 1, 0]))));
    por('tinta.pdf', await mexer((d) => d.set(PDFName.of('ColorSpace'), PDFName.of('DeviceCMYK'))));
    for (const n of ['invertida', 'tinta']) await expect(usar({ fazer: 'diminuir', arquivos: `${n}.pdf` })).rejects.toThrow('já está bem comprimido');
    expect(editar).not.toHaveBeenCalled();
  });

  it('avisa da assinatura digital, recusa senha e arquivo de segredo', async () => {
    por('assinado.pdf', await pdf(2, (d) => { d.context.register(d.context.obj({ Type: 'Sig', ByteRange: [0, 1, 2, 3], Contents: PDFString.of('x') })); }));
    expect((await usar({ fazer: 'tirar', arquivos: 'assinado.pdf', paginas: '1' })).texto).toContain('O original tem assinatura digital, e ela não vale na cópia.');
    const d = await PDFDocument.load(await pdf(1)); d.encrypt({ userPassword: 'x', ownerPassword: 'y' });
    por('fechado.pdf', Buffer.from(await d.save())); por('falso.pdf', Buffer.from('oi')); por('minhas senhas.pdf', await pdf(1));
    await expect(usar({ fazer: 'girar', arquivos: 'fechado.pdf' })).rejects.toThrow('tem senha ou está protegido');
    await expect(usar({ fazer: 'girar', arquivos: 'falso.pdf' })).rejects.toThrow('falso.pdf está quebrado');
    await expect(usar({ fazer: 'girar', arquivos: 'minhas senhas.pdf' })).rejects.toThrow('parece guardar senha');
    await expect(usar({ fazer: 'girar', arquivos: 'sumiu.pdf' })).rejects.toThrow('Não achei "sumiu.pdf".');
    await expect(usar({ fazer: 'juntar', arquivos: 'falso.pdf' })).rejects.toThrow('Juntar com o quê?');
  });

  it('monta a lista final, com o giro somado ao que a página já tinha', async () => {
    const c = por('scan.pdf', await pdf(4, (d) => { d.getPage(3).setRotation(degrees(270)); })), antes = readFileSync(c);
    const r = await usar({ fazer: 'montar', arquivos: c, paginas: '4@180, 2, 1@90' }), novo = join(docs, 'scan (arrumado).pdf'), d = await PDFDocument.load(readFileSync(novo));
    expect(r.texto).toMatch(/^\*\*scan \(arrumado\)\.pdf\*\*: as páginas ficaram do jeito que você montou\. 3 páginas/);
    expect(d.getPages().map((p) => [p.getWidth(), p.getRotation().angle])).toEqual([[104, 90], [102, 0], [101, 90]]);
    expect((await escondido(novo)).includes('segredo3')).toBe(false);
    expect(readFileSync(c)).toEqual(antes);
    await usar({ fazer: 'montar', arquivos: c, paginas: '1, 2, 4' });
    expect(readdirSync(docs)).toContain('scan (sem a página 3).pdf');
    await expect(usar({ fazer: 'montar', arquivos: c, paginas: '1-4' })).rejects.toThrow('As páginas já estão assim.');
    await expect(usar({ fazer: 'montar', arquivos: c, paginas: '' })).rejects.toThrow('não sobraria nada');
    await expect(usar({ fazer: 'montar', arquivos: c, paginas: '1, 9' })).rejects.toThrow('a 9 não existe');
  });

  it('mostra as páginas só na janela do PC', async () => {
    const c = por('scan.pdf', await pdf(2));
    expect((await usar({ fazer: 'ver', arquivos: 'scan.pdf' })).texto).toContain('Abri as páginas de **scan.pdf**');
    expect(mostrarPaginas.mock.calls.map(([x]) => x)).toEqual([c]);
    mostrarPaginas.mockResolvedValueOnce(false);
    await expect(usar({ fazer: 'ver', arquivos: 'scan.pdf' })).rejects.toThrow('precisa estar aberta');
    await expect(usar({ fazer: 'ver', arquivos: 'scan.pdf' }, undefined, { deLonge: true })).rejects.toThrow('você está longe dela');
    await expect(usar({ fazer: 'ver', arquivos: 'sumiu.pdf' })).rejects.toThrow('Não achei');
    expect(mostrarPaginas).toHaveBeenCalledTimes(2);
    expect(readdirSync(docs)).toEqual(['scan.pdf']);
  });

  const UMA = { tipo: 'image/jpeg' as const, dados: 'YQ==' };
  /** A janela desenha todas, menos a 2. */
  const paginas = vi.fn(async (_de: string | Buffer, { de, quantas }: { de: number; quantas: number; lado: number }, _s: AbortSignal) => {
    const vistas = [1, 2, 3, 4, 5, 6].filter((p) => p >= de && p < de + quantas && p !== 2);
    return { imagens: vistas.map(() => UMA), paginas: { total: 6, vistas } } as never;
  });
  const ler = async (c: string, args: Args, cerebro = 'ollama', origem = 'ia', pedido = '', sinal = new AbortController().signal) => {
    const deposito = new Deposito();
    deposito.mudar((x) => { x.config.acessoArquivos = 'pc'; x.config.cerebro = cerebro as never; });
    const f = ferramentasDeArquivos(async () => undefined, new Lugares(casa, [], false), undefined, undefined, undefined, olhosDePdf({ paginas })).find((x) => x.nome === 'ler_arquivo')!;
    return f.executar({ caminho: c, ...args }, { deposito, sinal, origem, pedido } as unknown as Contexto);
  };
  it('lê um PDF digitalizado olhando as páginas, algumas de cada vez', async () => {
    const d = await PDFDocument.create(), foto = await d.embedPng(png(420));
    for (let i = 0; i < 6; i++) d.addPage([300, 300]).drawImage(foto);
    const c = por('scan.pdf', Buffer.from(await d.save())), r = await ler(c, {});
    expect(r.imagens).toHaveLength(3);
    expect(r.texto).toContain('São 6, e as páginas 1, 3 e 4 vêm na próxima mensagem');
    expect(r.texto).toContain('Não consegui abrir a página 2.\nPara continuar, leia de novo com linha 5');
    const resto = await ler(c, { linha: 5 });
    expect([resto.imagens!.length, resto.texto.includes('Para continuar')]).toEqual([2, false]);
    await expect(ler(c, { linha: 7 })).rejects.toThrow('Esse PDF tem 6 páginas.');
    for (const [pagina, quantas, diz] of [['6', 1, 'a página 6 vem'], ['5-6', 2, 'as páginas 5 e 6 vêm'], ['4, 6', 1, 'a página 4 vem']] as const) expect(await ler(c, { pagina })).toMatchObject({ imagens: { length: quantas }, texto: expect.stringContaining(diz) });
    await expect(ler(c, { pagina: '7' })).rejects.toThrow('Esse PDF tem 6 páginas.');
    await expect(ler(c, { linha: 2, quantas: 1 })).rejects.toThrow('Não consegui desenhar essa página');
    await expect(ler(c, {}, 'opencode')).rejects.toThrow('a IA em uso não recebe imagens');
    await expect(ler(c, {}, 'ollama', 'comando')).rejects.toThrow('a IA em uso não recebe imagens');
    paginas.mockRejectedValueOnce(new ErroFerramenta('Preciso da janela aberta para abrir imagens.'));
    await expect(ler(c, {})).rejects.toThrow('a janela do Menoli precisa estar aberta');
  });

  it('respeita o espaço que sobrou no pedido', async () => {
    const olhar = olhosDePdf({ paginas }), sinal = new AbortController().signal;
    expect((await olhar(Buffer.from('x'), 3, 4, sinal, 2)).vistas).toEqual([3, 4]);
    expect(await olhar(Buffer.from('x'), 1, 9, sinal)).toMatchObject({ vistas: [1, 3, 4], cegas: [2] });
  });

  it('com texto, lembra a IA de que o desenho da página fica de fora', async () => {
    const c = por('texto.pdf', await pdf(2, (d) => { for (const p of d.getPages()) p.drawText('O contrato vence em dezembro e pode ser renovado por mais um ano, se os dois quiserem.', { size: 2 }); }));
    expect(await ler(c, {})).toMatchObject({ texto: expect.stringContaining('vence em dezembro'), notaDoApp: expect.stringContaining('ver_imagem') });
    for (const r of [await ler(c, { linha: 1 }), await ler(c, {}, 'opencode'), await ler(c, {}, 'ollama', 'comando')]) expect(r.notaDoApp).toBeUndefined();
  });

  describe('com páginas de texto e páginas que são só imagem', () => {
    /** As páginas 3 e 5 só têm desenho. A 2 tem texto, e a janela não consegue desenhar. */
    const misto = async (quanto = 1) => {
      const d = await PDFDocument.create();
      for (let i = 0; i < 6; i++) { const p = d.addPage([300, 900]); if (i === 2 || i === 4) p.drawRectangle({ x: 1, y: 1, width: 50, height: 50 }); else for (let k = 0; k < quanto; k++) p.drawText(`Visitas do mes ${i + 1}, linha ${k}, com tudo que a loja anotou e guardou sobre quem passou por ali`, { x: 5, y: 880 - k * 4, size: 3 }); }
      return por('visitas.pdf', Buffer.from(await d.save()));
    };
    const tudo = (i: number, k = 0) => `Visitas do mes ${i}, linha ${k}, com tudo que a loja anotou e guardou sobre quem passou por ali`;
    it('diz de que página é cada parte, e quais ele não leu', async () => {
      const r = await ler(await misto(), {}, 'ollama', 'ia', 'resume esse pdf');
      expect(r.texto).toBe([1, 2, 3, 4, 5, 6].map((i) => `[Página ${i} de 6]\n${i === 3 || i === 5 ? '(sem texto: é só imagem)' : tudo(i)}`).join('\n\n'));
      expect(r.imagens).toBeUndefined();
      expect(r.notaDoApp).toBe('As páginas 3 e 5 não têm texto, só imagem. Não adivinhe o que está lá: olhe com ver_imagem, dizendo caminho e pagina, ou conte para a pessoa que essas páginas ficaram de fora.');
    });
    it.each([
      ['o que está escrito na página 5 do visitas.pdf?', [5], 'A página 3 não tem texto'],
      ['o que mostra o gráfico da página 6 do visitas.pdf?', [6], 'As páginas 3 e 5 não têm texto'],
      ['explica as páginas 3 e 5', [3, 5], 'responda pelo que ela mostra'],
      ['que cor tem a última página?', [6], 'A imagem da página 6 vem na próxima mensagem'],
      ['resume a página 4', [], 'As páginas 3 e 5'], ['o gráfico da página 2', [], 'As páginas 3 e 5'], ['o gráfico da página 40', [], 'As páginas 3 e 5'],
    ])('%s', async (pedido, olhou, nota) => {
      const r = await ler(await misto(), {}, 'ollama', 'ia', pedido);
      expect(r.imagens?.length ?? 0).toBe(olhou.length);
      for (const p of olhou) expect(r.legenda).toMatch(new RegExp(`\\b${p}\\b`));
      expect(r.notaDoApp).toContain(nota);
    });
    it('em um arquivo comprido, a página pedida vai na frente, e o resto dá para pedir', async () => {
      const c = await misto(200), r = await ler(c, {}, 'ollama', 'ia', 'resume a página 4');
      expect(r.texto).toMatch(/^\[Página 4 de 6\]/);
      expect(r.texto).toContain('O começo vem com linha 1.');
      expect((await ler(c, { linha: 1, quantas: 2 })).texto).toMatch(/^1: \[Página 1 de 6\]\n2: Visitas do mes 1, linha 0/);
      expect((await ler(c, {}, 'ollama', 'comando', 'resume a página 4')).texto).toMatch(/^\[Página 1 de 6\]/);
    });
    it('pedindo só um pedaço, a página citada também vai, uma vez em cada pedido', async () => {
      const c = await misto(), pedido = 'o que está escrito na página 5 do visitas.pdf?', sinal = new AbortController().signal;
      const r = await ler(c, { quantas: 500 }, 'ollama', 'ia', pedido, sinal);
      expect([r.imagens?.length, r.texto.startsWith('1: [Página 1 de 6]'), r.notaDoApp]).toEqual([1, true, expect.stringContaining('A imagem da página 5 vem na próxima mensagem')]);
      expect([r.texto.includes('10: [Página 4'), /\[Página 5 de 6\]\n\d+: \(o que está nesta página vai na imagem/.test(r.texto), /\[Página 3 de 6\]\n\d+: \(sem texto: é só imagem\)/.test(r.texto)]).toEqual([true, true, true]);
      const outra = await ler(c, { linha: 3 }, 'ollama', 'ia', pedido, sinal);
      expect([outra.imagens, outra.notaDoApp]).toEqual([undefined, expect.stringMatching(/^A página 3 não tem texto/)]);
      expect((await ler(c, { linha: 3 }, 'ollama', 'ia', pedido)).imagens).toHaveLength(1);
      expect((await ler(c, { linha: 1, quantas: 2 }, 'opencode', 'ia', pedido)).imagens).toBeUndefined();
    });
    it('a IA pode pedir a página pelo número', async () => {
      const c = await misto(200), pedido = 'o que o arquivo diz?';
      const r = await ler(c, { pagina: '4' }, 'ollama', 'ia', pedido);
      expect([r.texto.startsWith('[Página 4 de 6]\nVisitas do mes 4, linha 0'), r.texto.includes('mes 5'), r.imagens]).toEqual([true, false, undefined]);
      const foto = await ler(c, { pagina: '5', linha: 1, quantas: 500 }, 'ollama', 'ia', pedido);
      expect([foto.texto, foto.imagens?.length, foto.notaDoApp]).toEqual(['[Página 5 de 6]\n(o que está nesta página vai na imagem da próxima mensagem)', 1, 'A imagem da página 5 vem na próxima mensagem: responda pelo que ela mostra.']);
      const duas = await ler(c, { pagina: '3-4' }, 'opencode', 'ia', pedido);
      expect([duas.texto.startsWith('[Página 3 de 6]\n(sem texto: é só imagem)\n\n[Página 4 de 6]'), duas.imagens]).toEqual([true, undefined]);
      await expect(ler(c, { pagina: '40' }, 'ollama', 'ia', pedido)).rejects.toThrow('Esse PDF tem 6 páginas, e a 40 não existe.');
    });
    it('sem janela ou com uma IA que não vê, continua lendo o texto', async () => {
      paginas.mockRejectedValueOnce(new ErroFerramenta('Preciso da janela aberta para abrir imagens.'));
      const r = await ler(await misto(), {}, 'ollama', 'ia', 'o que tem na página 5?');
      expect([r.imagens, r.notaDoApp]).toEqual([undefined, expect.stringContaining('As páginas 3 e 5 não têm texto')]);
      expect(await ler(await misto(), {}, 'opencode', 'ia', 'o que tem na página 5?')).toEqual({ externo: true, resumo: 'visitas.pdf', texto: expect.stringContaining('(sem texto: é só imagem)') });
    });
  });

  describe('passa o que está escrito para outro arquivo', () => {
    const p = (x: number, y: number, t: string) => ({ t, x, y, a: 11, l: t.length * 5.5 }), folha = (...pedacos: PaginaDeTexto['pedacos']): PaginaDeTexto => ({ largura: 595, altura: 842, pedacos });
    const TABELA = folha(p(60, 80, 'Gastos de dezembro'), ...[['Item', 'Valor'], ['Luz', '180,50'], ['Água', '92,10'], ['=1+1', '0012']].flatMap(([a, b], k) => [p(60, 120 + k * 18, a!), p(300, 120 + k * 18, b!)])), FOTO: PaginaDeTexto = { ...folha(), foto: true };
    /** Uma IA que lê a foto da página pedida. */
    const olha = (diz: (pagina: number) => string | Error, vistos: number[] = []) => ({ id: 'x', passo: async (q: PedidoPasso) => {
      const n = Number(/pagina(\d+)/.exec(JSON.stringify(q.mensagens))![1]), t = diz(n); vistos.push(n); await Promise.resolve();
      if (t instanceof Error) throw t;
      q.aoTexto(t); return { texto: t, chamadas: [] };
    } }) as unknown as Provedor;
    const ler = (nome: string): string => lerDocumento(readFileSync(join(docs, nome)), nome.slice(nome.lastIndexOf('.')));
    beforeEach(() => { escrito = []; quem = null; texto.mockClear(); desenhar.mockClear(); });

    it('uma pergunta sobre o arquivo não cria outro, mas o pedido cria', async () => {
      por('gastos.pdf', await pdf(1)); escrito = [TABELA];
      for (const f of ['O que tem na página 9 do gastos.pdf?', 'resume o gastos.pdf', 'quanto deu a luz no gastos.pdf?', 'What is on page 2?', 'e qual o total?']) expect(soPergunta(f), f).toBe(true);
      for (const f of ['passa o gastos.pdf para Word', 'quero o gastos.pdf em Excel', 'resume o gastos.pdf e salva em um arquivo novo', 'como passo isso para planilha?', 'o que tem no PDF em Word, por favor', 'sim', 'pode fazer', '']) expect(soPergunta(f), f).toBe(false);
      await expect(usar({ fazer: 'texto', arquivos: 'gastos.pdf' }, undefined, { origem: 'ia', pedido: 'O que tem na página 1 do gastos.pdf?' })).rejects.toThrow('não pediu outro arquivo');
      expect(readdirSync(docs)).toEqual(['gastos.pdf']);
      await usar({ fazer: 'texto', arquivos: 'gastos.pdf' }, undefined, { origem: 'ia', pedido: 'passa o gastos.pdf para Word' });
      expect(readdirSync(docs)).toEqual(['gastos.docx', 'gastos.pdf']);
    });
    it('Word, Excel e texto, sem passar por cima de nada', async () => {
      por('gastos.pdf', await pdf(1)); por('gastos.docx', Buffer.from('meu')); escrito = [TABELA];
      const r = await usar({ fazer: 'texto', arquivos: 'gastos.pdf' });
      expect(r).toMatchObject({ texto: '**gastos (2).docx**: 1 página e 1 tabela. Vai o texto: imagens, cores e a posição exata ficam no PDF.', fala: 'Pronto, passei para o Word.', rastro: [{ fez: 'criou', caminho: join(docs, 'gastos (2).docx') }] });
      for (const x of ['Gastos de dezembro', 'Luz', '180,50']) expect(ler('gastos (2).docx')).toContain(x);
      expect(readFileSync(join(docs, 'gastos.docx'), 'utf8')).toBe('meu');
      expect((await usar({ fazer: 'texto', arquivos: 'gastos.pdf', como: 'planilha' })).texto).toBe('**gastos.xlsx**: 1 tabela, com 3 linhas de dados. Confira os totais com o PDF.');
      expect(ler('gastos.xlsx')).toMatch(/Água.*92,1[\s\S]*=1\+1.*0012/);
      await usar({ fazer: 'texto', arquivos: 'gastos.pdf', como: 'txt' });
      expect(readFileSync(join(docs, 'gastos.txt'), 'utf8').replace(/\r/g, '')).toBe('Gastos de dezembro\n\nItem\tValor\nLuz\t180,50\nÁgua\t92,10\n=1+1\t0012\n');
      expect(await r.desfazer!()).toContain('para a Lixeira');
      expect(lixo).toEqual([[join(docs, 'gastos (2).docx')]]);
      await expect(usar({ fazer: 'texto', arquivos: 'gastos.pdf', como: 'csv' })).rejects.toThrow('Eu faço Word, Excel, texto simples e Markdown');
    });

    it('só as páginas pedidas, e a planilha precisa de uma tabela', async () => {
      por('livro.pdf', await pdf(3)); escrito = [folha(p(60, 100, 'Um.')), folha(p(60, 100, 'Dois.')), folha(p(60, 100, 'Três.'))];
      expect((await usar({ fazer: 'texto', arquivos: 'livro.pdf', paginas: '2-3', como: 'md' })).texto).toContain('**livro (páginas 2 e 3).md**: 2 páginas.');
      expect([texto.mock.calls[0]![1], readFileSync(join(docs, 'livro (páginas 2 e 3).md'), 'utf8')]).toEqual([[2, 3], 'Dois.\n\nTrês.\n']);
      await expect(usar({ fazer: 'texto', arquivos: 'livro.pdf', como: 'excel' })).rejects.toThrow('Não achei nenhuma tabela nesse PDF');
      await expect(usar({ fazer: 'texto', arquivos: 'livro.pdf', paginas: '9' })).rejects.toThrow('a 9 não existe');
      escrito = [folha(), folha(), folha()];
      await expect(usar({ fazer: 'texto', arquivos: 'livro.pdf' })).rejects.toThrow('Não achei nada escrito');
      texto.mockRejectedValueOnce(new ErroFerramenta('Preciso da janela aberta para abrir imagens.'));
      await expect(usar({ fazer: 'texto', arquivos: 'livro.pdf' })).rejects.toThrow('a janela do Menoli precisa estar aberta');
      expect(readdirSync(docs).sort()).toEqual(['livro (páginas 2 e 3).md', 'livro.pdf']);
    });

    it('a página que é foto vai para a IA, e só ela', async () => {
      const vistos: number[] = [];
      por('misto.pdf', await pdf(4)); escrito = [folha(p(60, 100, 'Começo')), FOTO, null, folha(p(60, 100, 'Fim'))]; quem = { ia: olha((n) => `Claro, aqui está:\n\n\`\`\`markdown\n# Recibo ${n}\n\nRecebi R$ 1.600,00.\n\`\`\``, vistos), nuvem: true };
      const r = await usar({ fazer: 'texto', arquivos: 'misto.pdf', como: 'md' });
      expect(r.texto).toContain('As páginas 2 e 3 são fotos, e quem leu foi a IA: confira nomes e números.');
      expect(readFileSync(join(docs, 'misto.md'), 'utf8')).toBe('Começo\n\n# Recibo 2\n\nRecebi R$ 1.600,00.\n\n# Recibo 3\n\nRecebi R$ 1.600,00.\n\nFim\n');
      expect(vistos.sort()).toEqual([2, 3]);
      expect(contados).toContain('A página 2 é foto. Lendo com a IA, 1 de 2');
    });

    it('sem IA, ou com a IA falhando, o lugar fica marcado e ele conta', async () => {
      por('misto.pdf', await pdf(3)); escrito = [folha(p(60, 100, 'Começo')), FOTO, { ...folha(p(60, 820, 'Assinado por Fulano em 01/12')), foto: true }];
      expect((await usar({ fazer: 'texto', arquivos: 'misto.pdf', como: 'md' })).texto).toContain('Não consegui ler as imagens das páginas 2 e 3. O lugar delas está marcado no arquivo.');
      expect(readFileSync(join(docs, 'misto.md'), 'utf8')).toBe('Começo\n\n*[A imagem da página 2 não foi lida.]*\n\n*[A imagem da página 3 não foi lida.]*\n\nAssinado por Fulano em 01/12\n');
      quem = { ia: olha((n) => (n === 2 ? new Error('caiu') : '[em branco]')), nuvem: false };
      const r = await usar({ fazer: 'texto', arquivos: 'misto.pdf', como: 'txt' });
      expect(r.texto).toContain('Não consegui ler a imagem da página 2. O lugar dela está marcado');
      expect(r.texto).not.toContain('quem leu foi a IA');
      por('scan.pdf', await pdf(2)); escrito = [FOTO, FOTO]; quem = { ia: olha(() => new Error('caiu')), nuvem: true };
      await expect(usar({ fazer: 'texto', arquivos: 'scan.pdf' })).rejects.toThrow('caiu');
      quem = null;
      await expect(usar({ fazer: 'texto', arquivos: 'scan.pdf' })).rejects.toThrow('cada página é uma foto');
      expect(readdirSync(docs)).not.toContain('scan.docx');
    });

    it('digitalizado comprido pede um pedaço, e cancelar não deixa arquivo', async () => {
      por('scan.pdf', await pdf(41)); escrito = Array.from({ length: 41 }, () => FOTO);
      const para = new AbortController(), vistos: number[] = []; quem = { ia: olha((n) => { if (n === 2) para.abort(); return `Página ${n}`; }, vistos), nuvem: false };
      await expect(usar({ fazer: 'texto', arquivos: 'scan.pdf' })).rejects.toThrow('tem 41 páginas. Como a IA lê uma por uma, eu faço até 40 de cada vez');
      await expect(usar({ fazer: 'texto', arquivos: 'scan.pdf', paginas: '1-5' }, para.signal)).rejects.toThrow();
      expect([vistos.length, readdirSync(docs)]).toEqual([2, ['scan.pdf']]);
    });

    it('para ouvir, narrar e estudar vai o texto corrido, só o começo de um digitalizado comprido, e ele conta', async () => {
      const ler = textoCorridoDoPdf({ midia: { texto, paginas: desenhar }, ia: () => quem }), ctx = { sinal: new AbortController().signal };
      escrito = [folha(p(60, 100, 'Começo')), FOTO]; quem = { ia: olha((n) => `# Aula ${n}\n\nA **célula** tem núcleo.`), nuvem: true };
      expect(await ler('a.pdf', ctx)).toEqual({ texto: 'Começo\n\nAula 2\n\nA célula tem núcleo.\n', aviso: 'Quem leu a página 2, que é foto, foi a IA: nome e número podem sair errados.' });
      escrito = Array.from({ length: 41 }, () => FOTO);
      const r = await ler('a.pdf', ctx);
      expect(r.texto).toContain('Aula 40'); expect(r.texto).not.toContain('Aula 41');
      expect(r.aviso).toBe('O PDF é digitalizado e tem 41 páginas: fui só até a 40. Quem leu as páginas, que são foto, foi a IA: nome e número podem sair errados.');
      escrito = [folha(p(60, 100, 'Só texto'))];
      expect(await ler('a.pdf', ctx)).toEqual({ texto: 'Só texto\n' });
    });
  });
});

describe('as páginas em miniatura', () => {
  const de = (t: string, total = 9) => lerMontagem(t, total), para = (...p: number[]) => new Set(p.map((x) => x - 1));
  it.each(['1-9', '3, 1-2, 5@90', '9-1', '1-3@180, 7, 6@270', '2, 4, 6'])('%s vai e volta igual', (t) => expect(escreverMontagem(de(t))).toBe(t));
  it.each(['0', '1-10', 'a', '1@45', '1;2', '1-2-3', '-1', '1@90@90'])('recusa %s', (t) => expect(() => de(t)).toThrow());
  it('leva, anda e gira só as escolhidas', () => {
    const l = de('1-5', 5), como = (x: typeof l): string => escreverMontagem(x);
    expect([como(levar(l, para(2, 4), 0)), como(levar(l, para(2, 4), 5)), como(levar(l, para(2, 4), 3))]).toEqual(['2, 4, 1, 3, 5', '1, 3, 5, 2, 4', '1, 3-2, 4-5']);
    expect([como(passo(l, para(3), -1)), como(passo(l, para(3), 1)), como(passo(l, para(1), -1)), como(passo(l, para(5), 1)), como(passo(l, para(), 1))]).toEqual(['1, 3-2, 4-5', '1-2, 4-3, 5', '1-5', '1-5', '1-5']);
    expect(como(virar(virar(l, para(2, 3)), para(3)))).toBe('1, 2@90, 3@180, 4-5');
    expect(entre(de('3, 1, 2, 5', 5), 4, 0)).toEqual([0, 1, 4]);
    expect(entre(l, 8, 2)).toEqual([2]);
  });
  it('o nome diz o que mudou', () => {
    const fez = (t: string, total = 6) => { const c = comoFicou(de(t, total), total); return c && nomeDoPdf(c.fazer, 'x', c.paginas); };
    expect([fez('1-6'), fez('1-4, 6'), fez('2'), fez('1, 2@90, 3-6'), fez('6-1'), fez('1, 2@90')]).toEqual([null, 'x (sem a página 5)', 'x (página 2)', 'x (girado)', 'x (arrumado)', 'x (arrumado)']);
  });
  it.each(['mostra as páginas do contrato.pdf', 'quero ver as páginas do contrato.pdf em miniatura', 'organiza as páginas do contrato.pdf', 'abre as páginas do contrato.pdf para eu escolher', 'quero escolher as páginas do contrato.pdf'])('%s', (t) => {
    expect(interpretar(t, new Date())).toMatchObject({ acao: 'mexer_pdf', args: { fazer: 'ver', arquivos: 'contrato.pdf' } });
  });
  it.each(['mostra as páginas do último PDF', 'quero arrumar as páginas do último pdf'])('%s', (t) => expect(interpretar(t, new Date())).toMatchObject({ acao: 'mexer_pdf', args: { fazer: 'ver', arquivos: expect.stringMatching(/último pdf/i) } }));
  it.each(['mostra as páginas do site', 'abre a página do contrato', 'abre o contrato.pdf', 'mostra a página 3 do contrato.pdf'])('não é para abrir as miniaturas: %s', (t) => {
    expect(JSON.stringify(interpretar(t, new Date()) ?? null)).not.toContain('"fazer":"ver"');
  });
});
