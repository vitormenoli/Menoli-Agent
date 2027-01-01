import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { decodePDFRawStream, degrees, EncryptedPDFError, PageSizes, PDFArray, PDFContentStream, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, rgb, StandardFonts, type PDFObject, type PDFPage } from '@cantoo/pdf-lib';
import { ErroDePdf } from '../nucleo/mexerPdf';

/** Este arquivo vira um só no pacote (dist-servidor/pdf.js), com a biblioteca dentro. Só é aberto quando alguém mexe em um PDF. */
export type Foto = { tipo: 'jpg' | 'png'; dados: Uint8Array };
export type Entrada = Foto | { tipo: 'pdf'; dados: Uint8Array; nome: string };
/** Redesenha uma imagem com o maior lado em `lado` pixels. Nulo quando ela não abriu. */
export type Encolher = (foto: Foto, lado: number, qualidade: number) => Promise<Foto | null>;

const nome = (t: string): PDFName => PDFName.of(t);
const A4 = PageSizes.A4;
/** Do que quase não se nota ao que ainda dá para ler. */
const APERTOS = [[2000, 0.8], [1600, 0.7], [1300, 0.6], [1000, 0.5]] as const;
const MENOR_IMAGEM = 24_000;

async function abrir(dados: Uint8Array, qual = 'Esse PDF'): Promise<PDFDocument> {
  let d: PDFDocument;
  try { d = await PDFDocument.load(dados, { updateMetadata: false }); } catch (e) {
    throw new ErroDePdf(e instanceof EncryptedPDFError ? `${qual} tem senha ou está protegido contra mudanças, então eu não mexo nele.` : `${qual} está quebrado ou não é um PDF de verdade.`);
  }
  let n = 0;
  try { n = d.getPageCount(); } catch { /* sem a lista de páginas */ }
  if (!n) throw new ErroDePdf(`${qual} está quebrado ou não tem nenhuma página.`);
  return d;
}
const salvar = (d: PDFDocument): Promise<Uint8Array> => d.save({ updateFieldAppearances: false });
const objetos = (d: PDFDocument): Array<[PDFRef, PDFObject]> => d.context.enumerateIndirectObjects();

/** Uma assinatura digital vale para o arquivo inteiro: qualquer mudança desfaz. */
function temAssinatura(d: PDFDocument): boolean {
  return objetos(d).some(([, o]) => o instanceof PDFDict && o.lookup(nome('ByteRange')) instanceof PDFArray && o.has(nome('Contents')));
}
export async function conhecer(dados: Uint8Array, qual?: string): Promise<{ paginas: number; assinado: boolean }> {
  const d = await abrir(dados, qual);
  return { paginas: d.getPageCount(), assinado: temAssinatura(d) };
}

const doDicionario = (d: PDFDict | undefined, chave: string): PDFDict | undefined => { const x = d?.lookup(nome(chave)); return x instanceof PDFDict ? x : undefined; };
const numero = (d: PDFDict, chave: string): number | undefined => { const x = d.lookup(nome(chave)); return x instanceof PDFNumber ? x.asNumber() : undefined; };
/** O que a página manda desenhar. Nulo quando não dá para ler. */
function escrito(p: PDFPage): string | null {
  try {
    const c = p.node.Contents(), lista = c instanceof PDFArray ? c.asArray().map((r) => p.doc.context.lookup(r)) : c ? [c] : [];
    return lista.map((s) => Buffer.from(s instanceof PDFContentStream ? s.getUnencodedContents() : decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1')).join('\n');
  } catch { return null; }
}
/** As imagens e os desenhos guardados que a página usa mesmo. Alguns programas dão a mesma lista a todas as páginas. */
function usados(p: PDFPage): { lista: PDFDict; nomes: Set<string> } | null {
  const lista = doDicionario(p.node.Resources(), 'XObject'), texto = lista && escrito(p);
  if (!lista || texto === null || texto === undefined) return null;
  const nomes = new Set<string>(), fila = [texto];
  for (const t of fila) for (const m of t.matchAll(/\/([^\s/[\]()<>{}%]+)\s+Do\b/g)) {
    const n = PDFName.of(m[1]!).decodeText();
    if (nomes.has(n)) continue;
    nomes.add(n);
    // Um desenho guardado sem lista própria usa a da página.
    const x = lista.lookup(nome(n));
    if (x instanceof PDFRawStream && x.dict.lookup(nome('Subtype')) === nome('Form') && !x.dict.has(nome('Resources'))) try { fila.push(Buffer.from(decodePDFRawStream(x).decode()).toString('latin1')); } catch { return null; }
  }
  return { lista, nomes };
}

/**
 * Deixa cada página só com o que é dela. Um link para outra página, um campo de formulário repetido ou uma lista comum de imagens
 * levariam junto o que a pessoa pediu para tirar, escondido dentro do arquivo.
 */
function soltarAsPaginas(d: PDFDocument): void {
  try { if (d.catalog.has(nome('AcroForm'))) d.getForm().flatten({ updateFieldAppearances: false }); } catch { /* segue com os desenhos que os campos já têm */ }
  for (const p of d.getPages()) {
    for (const k of ['B', 'StructParents', 'AA', 'Metadata', 'PieceInfo']) p.node.delete(nome(k));
    const notas = p.node.lookup(nome('Annots'));
    if (notas instanceof PDFArray) {
      const ficam = notas.asArray().filter((r) => {
        const a = d.context.lookup(r);
        if (!(a instanceof PDFDict)) return false;
        const acao = doDicionario(a, 'A');
        if (a.has(nome('Dest')) || (acao && acao.lookup(nome('S')) !== nome('URI'))) return false;
        if (acao?.has(nome('Next'))) acao.delete(nome('Next'));
        for (const k of ['P', 'Parent', 'AA', 'StructParent', 'IRT']) a.delete(nome(k));
        return true;
      });
      p.node.set(nome('Annots'), d.context.obj(ficam));
    }
    const u = usados(p), recursos = p.node.Resources();
    if (u && recursos && u.lista.keys().some((k) => !u.nomes.has(k.decodeText()))) {
      const [meus, lista] = [recursos.clone(d.context), u.lista.clone(d.context)];
      for (const k of lista.keys()) if (!u.nomes.has(k.decodeText())) lista.delete(k);
      meus.set(nome('XObject'), lista);
      p.node.set(nome('Resources'), meus);
    }
  }
}
/** Página que entrou sem estar na lista seria conteúdo escondido. Melhor não entregar. */
function conferirSobras(d: PDFDocument): void {
  const soltas = objetos(d).filter(([, o]) => o instanceof PDFDict && o.lookup(nome('Type')) === nome('Page')).length;
  if (soltas > d.getPageCount()) throw new ErroDePdf('Não consegui separar as páginas desse PDF sem levar junto partes das outras.');
}

/** Um PDF novo para cada lista de páginas. Serve para separar, tirar e mudar a ordem. */
export async function escolher(dados: Uint8Array, listas: readonly (readonly number[])[], guardar: (pdf: Uint8Array, i: number) => Promise<void>): Promise<void> {
  const d = await abrir(dados), titulo = d.getTitle();
  soltarAsPaginas(d);
  for (const [i, lista] of listas.entries()) {
    const novo = await PDFDocument.create();
    if (titulo) novo.setTitle(titulo);
    // A mesma página pedida duas vezes precisa de duas cópias.
    for (const p of await novo.copyPages(d, [...lista])) novo.addPage(p);
    conferirSobras(novo);
    await guardar(await salvar(novo), i);
  }
}

async function porFoto(d: PDFDocument, f: Foto): Promise<void> {
  const i = f.tipo === 'jpg' ? await d.embedJpg(f.dados) : await d.embedPng(f.dados), deitada = i.width > i.height, folha: [number, number] = deitada ? [A4[1], A4[0]] : [A4[0], A4[1]];
  // Uma imagem pequena fica no tamanho dela: esticada, só mostraria os quadradinhos.
  const e = Math.min(folha[0] / i.width, folha[1] / i.height, 1), [l, a] = [i.width * e, i.height * e];
  const p = d.addPage(folha), virada = f.tipo === 'jpg' ? lerJpeg(f.dados)?.virada ?? 1 : 1;
  p.drawImage(i, { x: (folha[0] - l) / 2, y: (folha[1] - a) / 2, width: l, height: a });
  // O celular guarda a foto deitada e anota para que lado ela estava.
  const giro = { 3: 180, 6: 90, 8: 270 }[virada];
  if (giro) p.setRotation(degrees(giro));
}
export async function juntar(entradas: AsyncIterable<Entrada> | Iterable<Entrada>): Promise<{ pdf: Uint8Array; paginas: number }> {
  const novo = await PDFDocument.create();
  for await (const e of entradas) {
    if (e.tipo === 'pdf') {
      const d = await abrir(e.dados, e.nome);
      soltarAsPaginas(d);
      for (const p of await novo.copyPages(d, d.getPageIndices())) novo.addPage(p);
    } else await porFoto(novo, e).catch(() => { throw new ErroDePdf('Uma das imagens está quebrada.'); });
  }
  return { pdf: await salvar(novo), paginas: novo.getPageCount() };
}

export async function girar(dados: Uint8Array, paginas: readonly number[], graus: number): Promise<Uint8Array> {
  const d = await abrir(dados), todas = d.getPages();
  for (const i of new Set(paginas)) { const p = todas[i]; p?.setRotation(degrees((((p.getRotation().angle + graus) % 360) + 360) % 360)); }
  return salvar(d);
}

export async function numerar(dados: Uint8Array): Promise<Uint8Array> {
  const d = await abrir(dados), letra = await d.embedFont(StandardFonts.Helvetica), todas = d.getPages(), T = 10, B = 20;
  for (const [i, p] of todas.entries()) {
    const texto = `${i + 1} / ${todas.length}`, w = letra.widthOfTextAtSize(texto, T), c = p.getCropBox(), giro = ((p.getRotation().angle % 360) + 360) % 360;
    // "Embaixo" é na folha como ela aparece, e não como foi guardada.
    const [x, y] = giro === 90 ? [c.x + c.width - B, c.y + (c.height - w) / 2] : giro === 180 ? [c.x + (c.width + w) / 2, c.y + c.height - B] : giro === 270 ? [c.x + B, c.y + (c.height + w) / 2] : [c.x + (c.width - w) / 2, c.y + B];
    p.drawText(texto, { x, y, size: T, font: letra, color: rgb(0.25, 0.25, 0.25), rotate: degrees(giro) });
  }
  return salvar(d);
}

// ---------------------------------------------------------------- As imagens de dentro

/** O último jeito de guardar, com os de fora já desfeitos: alguns programas embrulham o JPEG em texto. */
function miolo(s: PDFRawStream): { filtro: string; dados: Uint8Array; jeito: PDFDict | undefined } {
  const f = s.dict.lookup(nome('Filter')), j = s.dict.lookup(nome('DecodeParms'));
  const filtros = f instanceof PDFArray ? f.asArray() : f ? [f] : [], jeitos = j instanceof PDFArray ? j.asArray() : j ? [j] : [], ultimo = filtros.at(-1), jeito = s.dict.context.lookup(jeitos[filtros.length - 1]);
  const r = { filtro: ultimo instanceof PDFName ? ultimo.decodeText() : '', dados: s.contents, jeito: jeito instanceof PDFDict ? jeito : undefined };
  if (filtros.length < 2) return r;
  const fora = s.dict.clone(s.dict.context);
  fora.set(nome('Filter'), s.dict.context.obj(filtros.slice(0, -1)));
  if (jeitos.length) fora.set(nome('DecodeParms'), s.dict.context.obj(jeitos.slice(0, filtros.length - 1)));
  try { return { ...r, dados: decodePDFRawStream(PDFRawStream.of(fora, s.contents)).decode() }; } catch { return { ...r, filtro: '' }; }
}
/** Quantas cores por ponto. Zero: um tipo que não dá para levar para PNG. */
function cores(dict: PDFDict): number {
  const c = dict.lookup(nome('ColorSpace'));
  if (c instanceof PDFName) return { DeviceRGB: 3, DeviceGray: 1, CalRGB: 3, CalGray: 1 }[c.decodeText()] ?? 0;
  if (!(c instanceof PDFArray)) return 0;
  const tipo = c.lookup(0), perfil = c.lookup(1);
  if (tipo === nome('ICCBased') && perfil instanceof PDFRawStream) { const n = numero(perfil.dict, 'N'); return n === 1 || n === 3 ? n : 0; }
  return tipo === nome('CalRGB') ? 3 : tipo === nome('CalGray') ? 1 : 0;
}
const pedaco = (tipo: string, b: Uint8Array): Buffer => { const c = Buffer.concat([Buffer.from(tipo, 'latin1'), b]), t = Buffer.alloc(4), s = Buffer.alloc(4); t.writeUInt32BE(b.length); s.writeUInt32BE(crc32(c)); return Buffer.concat([t, c, s]); };
function comoPng(s: PDFRawStream, l: number, a: number, { dados: guardado, jeito }: ReturnType<typeof miolo>): Uint8Array | null {
  const n = cores(s.dict), previsto = (jeito && numero(jeito, 'Predictor')) ?? 1;
  if (!n || numero(s.dict, 'BitsPerComponent') !== 8 || l * a > 120_000_000) return null;
  let dados: Uint8Array;
  // O PDF e o PNG guardam as linhas do mesmo jeito.
  if (previsto >= 10) { if (((jeito && numero(jeito, 'Colors')) ?? 1) !== n || ((jeito && numero(jeito, 'Columns')) ?? 1) !== l) return null; dados = guardado; }
  else if (previsto === 1) {
    const linha = l * n; let cru: Buffer;
    try { cru = inflateSync(guardado, { maxOutputLength: linha * a + 4096 }); } catch { return null; }
    if (cru.length < linha * a) return null;
    const com = Buffer.alloc((linha + 1) * a);
    for (let y = 0; y < a; y++) cru.copy(com, y * (linha + 1) + 1, y * linha, (y + 1) * linha);
    dados = deflateSync(com, { level: 1 });
  } else return null;
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(l, 0); cabeca.writeUInt32BE(a, 4); cabeca[8] = 8; cabeca[9] = n === 3 ? 2 : 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pedaco('IHDR', cabeca), pedaco('IDAT', dados), pedaco('IEND', new Uint8Array())]);
}
interface Guardada { s: PDFRawStream; largura: number; altura: number }
function comoImagem(o: unknown): Guardada | null {
  if (!(o instanceof PDFRawStream) || o.dict.lookup(nome('Subtype')) !== nome('Image') || String(o.dict.lookup(nome('ImageMask'))) === 'true') return null;
  const largura = numero(o.dict, 'Width') ?? 0, altura = numero(o.dict, 'Height') ?? 0;
  return largura > 0 && altura > 0 ? { s: o, largura, altura } : null;
}
function comoFoto(g: Guardada): Foto | null {
  const m = miolo(g.s);
  if (m.filtro === 'DCTDecode') return { tipo: 'jpg', dados: m.dados };
  const png = m.filtro === 'FlateDecode' ? comoPng(g.s, g.largura, g.altura, m) : null;
  return png && { tipo: 'png', dados: png };
}
/** O que o próprio JPEG diz: lados, quantas cores por ponto e como a câmera estava virada. `bilhetes`: onde fica o que a câmera anotou. */
export function lerJpeg(b: Uint8Array): { largura: number; altura: number; cores: number; virada: number; bilhetes: Array<[number, number]> } | null {
  const bilhetes: Array<[number, number]> = [];
  let virada = 1;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1]!, fim = i + 2 + ((b[i + 2]! << 8) | b[i + 3]!);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { largura: (b[i + 7]! << 8) | b[i + 8]!, altura: (b[i + 5]! << 8) | b[i + 6]!, cores: b[i + 9]!, virada, bilhetes };
    if (m === 0xff) { i++; continue; }
    if (m === 0xe1) { bilhetes.push([i, fim]); virada = viradaDoExif(b.subarray(i + 4, fim)) ?? virada; }
    i = fim;
  }
  return null;
}
/** Uma foto que o PDF aceita sem refazer. Nulo nos outros formatos. */
export function comoEsta(b: Uint8Array): { foto: Foto; largura: number; altura: number; virada: number } | null {
  if (b[0] === 0xff && b[1] === 0xd8) { const j = lerJpeg(b); return j && { foto: { tipo: 'jpg', dados: b }, ...j }; }
  if (b.length < 30 || Buffer.from(b.subarray(0, 8)).toString('latin1') !== '\x89PNG\r\n\x1a\n') return null;
  const v = new DataView(b.buffer, b.byteOffset);
  return { foto: { tipo: 'png', dados: b }, largura: v.getUint32(16), altura: v.getUint32(20), virada: 1 };
}
function viradaDoExif(b: Uint8Array): number | null {
  if (Buffer.from(b.subarray(0, 4)).toString('latin1') !== 'Exif' || b.length < 22) return null;
  const v = new DataView(b.buffer, b.byteOffset + 6, b.length - 6), direto = v.getUint16(0) === 0x4949;
  try {
    const onde = v.getUint32(4, direto), n = v.getUint16(onde, direto);
    for (let i = 0; i < n; i++) if (v.getUint16(onde + 2 + i * 12, direto) === 0x0112) { const x = v.getUint16(onde + 10 + i * 12, direto); return x >= 1 && x <= 8 ? x : null; }
  } catch { /* um bilhete quebrado não diz nada */ }
  return null;
}
/** Dentro de um PDF, o lado de cima é o que está guardado. A anotação da câmera faria a página virar a imagem. */
function semBilhetes(b: Uint8Array, bilhetes: ReadonlyArray<readonly [number, number]>): Uint8Array {
  if (!bilhetes.length) return b;
  const partes: Uint8Array[] = []; let de = 0;
  for (const [i, f] of bilhetes) { partes.push(b.subarray(de, i)); de = f; }
  return Buffer.concat([...partes, b.subarray(de)]);
}
/** A imagem que pode virar um JPEG comum sem trocar de cor. Tinta de gráfica, cor especial e escala invertida ficam como estão. */
function paraRefazer(g: Guardada): Foto | null {
  if (g.s.dict.has(nome('Decode'))) return null;
  const f = comoFoto(g);
  if (f?.tipo !== 'jpg') return f;
  const j = lerJpeg(f.dados);
  return j && (j.cores === 1 || j.cores === 3) && cores(g.s.dict) === j.cores ? { tipo: 'jpg', dados: semBilhetes(f.dados, j.bilhetes) } : null;
}

/** Só as imagens são refeitas: o texto continua texto. Sem `alvo`, vai até o segundo aperto. */
export async function diminuir(dados: Uint8Array, encolher: Encolher, alvo: number | null, andou: (feito: number) => void = () => undefined): Promise<Uint8Array> {
  let melhor: Uint8Array | null = null;
  const apertos = alvo ? APERTOS : [APERTOS[1]];
  for (const [vez, [lado, qualidade]] of apertos.entries()) {
    // Sempre a partir do original: comprimir o que já foi comprimido só estraga.
    const d = await abrir(dados), todas = objetos(d), mascaras = new Set<string>();
    for (const [, o] of todas) if (o instanceof PDFRawStream) { const m = o.dict.get(nome('SMask')); if (m instanceof PDFRef) mascaras.add(m.tag); }
    const imagens = todas.flatMap(([ref, o]) => { const g = comoImagem(o); return g && !mascaras.has(ref.tag) && g.s.contents.length > MENOR_IMAGEM ? [[ref, g] as const] : []; });
    for (const [i, [ref, g]] of imagens.entries()) {
      andou((vez + i / imagens.length) / apertos.length);
      const mascara = g.s.dict.lookup(nome('SMask'));
      // Cor transparente escolhida por número não sobrevive a um JPEG.
      if (g.s.dict.lookup(nome('Mask')) instanceof PDFArray || (mascara instanceof PDFRawStream && mascara.dict.has(nome('Matte')))) continue;
      const foto = paraRefazer(g), nova = foto && await encolher(foto, lado, qualidade), lados = nova && nova.tipo === 'jpg' ? lerJpeg(nova.dados) : null;
      if (!nova || !lados || nova.dados.length > g.s.contents.length * 0.92) continue;
      const dict = g.s.dict.clone(d.context);
      for (const k of ['DecodeParms', 'Decode', 'Intent', 'Metadata']) dict.delete(nome(k));
      for (const [k, v] of Object.entries({ Width: lados.largura, Height: lados.altura, BitsPerComponent: 8, Length: nova.dados.length })) dict.set(nome(k), PDFNumber.of(v));
      dict.set(nome('ColorSpace'), nome('DeviceRGB')); dict.set(nome('Filter'), nome('DCTDecode'));
      d.context.assign(ref, PDFRawStream.of(dict, nova.dados));
    }
    const pronto = await salvar(d);
    if (!melhor || pronto.length < melhor.length) melhor = pronto;
    if (alvo && melhor.length <= alvo) break;
  }
  return melhor!;
}

/**
 * Em um PDF digitalizado, cada página é uma foto, ou algumas tiras dela, de cima para baixo. Devolve as de cada página, na ordem em que são desenhadas.
 * Sem nenhuma: a página não tem imagem, ou ela está em um tipo que o navegador não abre, como o de fax.
 */
export async function fotosDasPaginas(dados: Uint8Array, de: number, quantas: number): Promise<{ total: number; paginas: Array<{ pagina: number; fotos: Foto[]; giro: number }> }> {
  const d = await abrir(dados), todas = d.getPages();
  return {
    total: todas.length,
    paginas: todas.slice(de, de + quantas).map((p, i) => {
      const u = usados(p), lista = u?.lista ?? doDicionario(p.node.Resources(), 'XObject'), nomes = u ? [...u.nomes] : lista?.keys().map((k) => k.decodeText()) ?? [];
      const imagens = nomes.flatMap((n) => comoImagem(lista!.lookup(nome(n))) ?? []).filter((g) => g.largura >= 400 && g.altura >= 100), maior = Math.max(0, ...imagens.map((g) => g.largura * g.altura));
      // Um carimbo ou um logotipo em cima da página digitalizada já aparece nela.
      const fotos = imagens.filter((g) => g.largura * g.altura * 4 >= maior).slice(0, 6).flatMap((g) => comoFoto(g) ?? []).map((f): Foto => (f.tipo === 'jpg' ? { tipo: 'jpg', dados: semBilhetes(f.dados, lerJpeg(f.dados)?.bilhetes ?? []) } : f));
      return { pagina: de + i + 1, fotos, giro: ((p.getRotation().angle % 360) + 360) % 360 };
    }),
  };
}
