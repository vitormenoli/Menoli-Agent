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
import { interpretarPdf, lerArquivos, lerDito, lerGraus, lerPaginas, lerPartes, nomeDoPdf, paginasDitas } from '../nucleo/mexerPdf';
import { ferramentasDeArquivos } from '../servidor/ferramentas/arquivos';
import { ferramentaDePdf } from '../servidor/ferramentas/pdf';
import { Lugares } from '../servidor/lugares';
import { comoEsta, fotosDasPaginas, lerJpeg } from '../servidor/pdf';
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
  let coladas: Array<{ tipo: 'image/jpeg'; dados: string }> = [];
  const por = (nome: string, b: Buffer): string => { const c = join(docs, nome); writeFileSync(c, b); return c; };
  const usar = async (args: Args, sinal = new AbortController().signal) => {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config.acessoArquivos = 'pc'; });
    const f = ferramentaDePdf({ midia: { editar }, lugares: new Lugares(casa, [], false), lixeira: async (c) => { lixo.push(c); for (const x of c) rmSync(x, { recursive: true }); } });
    return f.executar(args, { deposito, sinal, origem: 'comando', pedido: '', conversa: 1, agora: () => new Date(), coladas: () => ({ imagens: coladas, agora: true }), contar: (t: string) => contados.push(t) } as unknown as Contexto);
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

  it('lê um PDF digitalizado olhando as páginas, algumas de cada vez', async () => {
    const d = await PDFDocument.create(), foto = await d.embedPng(png(420));
    for (let i = 0; i < 6; i++) { const p = d.addPage([300, 300]); if (i !== 1) p.drawImage(foto); if (i === 2) p.setRotation(degrees(90)); }
    const c = por('scan.pdf', Buffer.from(await d.save()));
    const ler = async (args: Args, cerebro = 'ollama', origem = 'ia') => {
      const deposito = new Deposito();
      deposito.mudar((x) => { x.config.acessoArquivos = 'pc'; x.config.cerebro = cerebro as never; });
      const f = ferramentasDeArquivos(async () => undefined, new Lugares(casa, [], false), undefined, undefined, undefined, olhosDePdf({ editar })).find((x) => x.nome === 'ler_arquivo')!;
      return f.executar({ caminho: c, ...args }, { deposito, sinal: new AbortController().signal, origem } as unknown as Contexto);
    };
    const r = await ler({});
    expect(r.imagens).toHaveLength(3);
    expect(r.texto).toContain('São 6, e as páginas 1, 3 e 4 vêm na próxima mensagem');
    expect(r.texto).toContain('Não consegui abrir a página 2.\nPara continuar, leia de novo com linha 5');
    expect(editar.mock.calls.map(([, e]) => e.mudancas.map((m) => m.o).join())).toEqual(['caber', 'girar,caber', 'caber']);
    const resto = await ler({ linha: 5 });
    expect([resto.imagens!.length, resto.texto.includes('Para continuar')]).toEqual([2, false]);
    await expect(ler({ linha: 7 })).rejects.toThrow('Esse PDF tem 6 páginas.');
    await expect(ler({}, 'opencode')).rejects.toThrow('a IA em uso não recebe imagens');
    await expect(ler({}, 'ollama', 'comando')).rejects.toThrow('a IA em uso não recebe imagens');
    editar.mockRejectedValueOnce(new ErroFerramenta('Preciso da janela aberta para editar imagens.'));
    await expect(ler({})).rejects.toThrow('a janela do Menoli precisa estar aberta');
  });

  it('respeita o espaço que sobrou no pedido, e explica o PDF protegido', async () => {
    const d = await PDFDocument.create(), a = await d.embedPng(png(420)), b = await d.embedPng(png(430));
    for (const fotos of [[a], [a, b], [a]]) { const p = d.addPage([300, 300]); fotos.forEach((f) => p.drawImage(f)); }
    const olhar = olhosDePdf({ editar }), dados = await d.save(), sinal = new AbortController().signal;
    expect((await olhar(dados, 1, 4, sinal, 2)).vistas).toEqual([1]);
    expect((await olhar(dados, 1, 4, sinal, 4)).vistas).toEqual([1, 2, 3]);
    await expect(olhar(new Uint8Array(Buffer.from('%PDF-1.4 quebrado')), 1, 4, sinal)).rejects.toThrow('protegido ou quebrado');
  });

  it('acha a foto de cada página digitalizada', async () => {
    const b = await pdf(2, async (d) => { d.getPage(1).drawImage(await d.embedPng(png(420))); });
    const r = await fotosDasPaginas(b, 0, 5);
    expect([r.total, r.paginas.map((f) => [f.pagina, f.fotos.map((x) => x.tipo)])]).toEqual([2, [[1, []], [2, ['png']]]]);
  });
});
