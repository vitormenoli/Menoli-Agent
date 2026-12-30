import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { inflateRawSync, inflateSync, constants } from 'node:zlib';

export const TEM_TEXTO = new Set(['.txt', '.md', '.csv', '.docx', '.pdf']);
export const MAX_ARQUIVO = 8_000_000;
/** Um arquivo pequeno pode abrir em gigabytes, de propósito ou não. */
const MAX_ABERTO = 8_000_000;
const MAX_TEXTO = 400_000;
const MAX_PAGINAS = 60;
const MAX_OBJETO = 200_000;
const MAX_OBJETOS = 50_000;
/** A leitura segura o servidor enquanto roda, então um PDF estranho não pode passar disto. */
const PRAZO_PDF = 800;

/** O texto de um arquivo, só para procurar nele. Vazio quando não dá: protegido por senha, digitalizado ou quebrado. */
export async function textoDe(caminho: string): Promise<string> {
  const f = await open(caminho, 'r');
  let dados: Buffer;
  try {
    const { size } = await f.stat();
    const tipo = extname(caminho).toLowerCase();
    const simples = tipo !== '.docx' && tipo !== '.pdf';
    if (!TEM_TEXTO.has(tipo) || (!simples && size > MAX_ARQUIVO)) return '';
    const n = Math.min(size, simples ? MAX_TEXTO : MAX_ARQUIVO);
    const { buffer, bytesRead } = await f.read(Buffer.alloc(n), 0, n, 0);
    dados = buffer.subarray(0, bytesRead);
    if (simples) return decodificar(dados);
    return (tipo === '.docx' ? textoDeDocx(dados) : textoDePdf(dados)).slice(0, MAX_TEXTO);
  } catch { return ''; } finally { await f.close(); }
}

/** O Excel e o Bloco de Notas antigos não gravam em UTF-8. */
function decodificar(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  const t = b.toString('utf8');
  // A leitura pode cortar a última letra no meio, então um erro só no fim não conta.
  return t.slice(0, -2).includes('\ufffd') ? new TextDecoder('windows-1252').decode(b) : t;
}

function textoDeDocx(b: Buffer): string {
  let fim = b.length - 22;
  while (fim >= 0 && b.readUInt32LE(fim) !== 0x06054b50) fim--;
  if (fim < 0) return '';
  let p = b.readUInt32LE(fim + 16);
  for (let i = b.readUInt16LE(fim + 10); i > 0 && b.readUInt32LE(p) === 0x02014b50; i--) {
    const nome = b.toString('utf8', p + 46, p + 46 + b.readUInt16LE(p + 28));
    if (nome === 'word/document.xml') {
      const local = b.readUInt32LE(p + 42);
      const inicio = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const cru = b.subarray(inicio, inicio + b.readUInt32LE(p + 20));
      const xml = (b.readUInt16LE(p + 10) === 0 ? cru : inflateRawSync(cru, { maxOutputLength: MAX_ABERTO })).toString('utf8');
      return xml.replace(/<\/w:p>|<w:(?:tab|br)\b/g, ' $&').replace(/<[^<>]*>/g, '')
        .replace(/&(lt|gt|quot|apos|amp);/g, (_, n: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n]!);
    }
    p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return '';
}

const MAX_LETRAS = 140_000;

interface Fonte { bytes: number; letras: Map<number, string> }

/** Lê o texto dos PDFs comuns (Word, navegador, bancos). PDF digitalizado é só imagem, e aí não tem texto nenhum. */
export function textoDePdf(b: Buffer, prazoMs = PRAZO_PDF): string {
  const limite = Date.now() + prazoMs;
  const passou = () => Date.now() > limite;
  const cru = b.toString('latin1');
  if (/\/Encrypt\s/.test(cru)) return '';
  let resta = MAX_ABERTO;
  const objetos = new Map<number, { texto: string; de: number }>();
  const abrir = (o: { texto: string; de: number } | undefined): string => {
    if (!o || o.de < 0 || resta <= 0 || passou()) return '';
    const fim = cru.indexOf('endstream', o.de);
    if (fim < 0) return '';
    const dados = b.subarray(o.de, fim);
    if (!/\/Filter/.test(o.texto)) { resta -= dados.length; return dados.toString('latin1'); }
    if (!/\/Filter\s{0,20}\[?\s{0,20}\/FlateDecode\s{0,20}[\]/>]/.test(o.texto)) return '';
    try {
      const r = inflateSync(dados, { maxOutputLength: resta, finishFlush: constants.Z_SYNC_FLUSH }).toString('latin1');
      resta -= r.length;
      return r;
    } catch { return ''; }
  };

  const marca = /(\d{1,9})\s{1,3}\d{1,5}\s{1,3}obj\b/g;
  for (let m = marca.exec(cru); m && objetos.size < MAX_OBJETOS && !passou(); m = marca.exec(cru)) {
    const inicio = m.index + m[0].length;
    const fim = cru.indexOf('endobj', inicio);
    const s = cru.indexOf('stream', inicio);
    const temDados = s >= 0 && (fim < 0 || s < fim);
    const texto = cru.slice(inicio, Math.min(temDados ? s : fim < 0 ? cru.length : fim, inicio + MAX_OBJETO));
    objetos.set(Number(m[1]), { texto, de: temDados ? s + (cru[s + 6] === '\r' ? 8 : 7) : -1 });
    if (temDados) { const depois = cru.indexOf('endstream', s); if (depois < 0) break; marca.lastIndex = depois; }
  }
  // Os PDFs mais novos guardam vários objetos juntos, dentro de um só.
  for (const o of [...objetos.values()]) {
    if (passou()) break;
    if (!/\/Type\s*\/ObjStm\b/.test(o.texto)) continue;
    const primeiro = Number(/\/First\s+(\d+)/.exec(o.texto)?.[1] ?? NaN);
    const dentro = abrir(o);
    const pares = dentro.slice(0, Math.min(primeiro, MAX_OBJETO)).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < pares.length && objetos.size < MAX_OBJETOS; i += 2) {
      const de = primeiro + pares[i + 1]!;
      const ate = i + 3 < pares.length ? primeiro + pares[i + 3]! : dentro.length;
      objetos.set(pares[i]!, { texto: dentro.slice(de, Math.min(ate, de + MAX_OBJETO)), de: -1 });
    }
  }

  const seguir = (texto: string, chave: string): string => {
    const m = new RegExp(`/${chave}\\s*(?:(\\d{1,9})\\s+\\d{1,5}\\s+R|(?=<<))`).exec(texto);
    return !m ? '' : m[1] ? objetos.get(Number(m[1]))?.texto ?? '' : texto.slice(m.index);
  };
  const fontes = new Map<number, Fonte | null>();
  const fonte = (n: number): Fonte | null => {
    if (!fontes.has(n)) {
      const mapa = /\/ToUnicode\s+(\d{1,9})/.exec(objetos.get(n)?.texto ?? '');
      fontes.set(n, mapa ? lerMapa(abrir(objetos.get(Number(mapa[1]))), passou) : null);
    }
    return fontes.get(n)!;
  };

  const partes: string[] = [];
  let paginas = 0;
  for (const { texto } of [...objetos.values()]) {
    if (passou()) break;
    if (!/\/Type\s*\/Page\b/.test(texto)) continue;
    if (++paginas > MAX_PAGINAS || resta <= 0) break;
    const recursos = seguir(texto, 'Resources') || seguir(seguir(texto, 'Parent'), 'Resources');
    const nomes = new Map<string, number>();
    for (const m of seguir(recursos, 'Font').matchAll(/\/([^\s/<>[\]()]{1,60})\s+(\d{1,9})\s+\d{1,5}\s+R/g)) if (!nomes.has(m[1]!)) nomes.set(m[1]!, Number(m[2]));
    const conteudo = /\/Contents\s*(\[[^\]]{0,20000}\]|\d{1,9}\s+\d{1,5}\s+R)/.exec(texto)?.[1] ?? '';
    const cenas = [...conteudo.matchAll(/(\d{1,9})\s+\d{1,5}\s+R/g)].map((m) => abrir(objetos.get(Number(m[1]))));
    partes.push(textoDaPagina(cenas.join('\n'), (nome) => (nomes.has(nome) ? fonte(nomes.get(nome)!) : null), passou));
  }
  return partes.join(' ');
}

/** De código para letra: é o que o leitor de PDF usa quando você copia um texto. */
function lerMapa(t: string, passou: () => boolean): Fonte | null {
  if (!t) return null;
  const letras = new Map<number, string>();
  const letra = (hex: string) => { let r = ''; for (let i = 0; i + 3 < hex.length; i += 4) r += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return r; };
  const blocos = (nome: string) => t.split(`begin${nome}`).slice(1).map((b) => b.slice(0, Math.max(0, b.indexOf(`end${nome}`))));
  let postas = 0;
  for (const bloco of blocos('bfchar')) for (const m of bloco.matchAll(/<([0-9a-f]{1,8})>\s*<([0-9a-f]{1,40})>/gi)) {
    if (++postas > MAX_LETRAS || passou()) break;
    letras.set(parseInt(m[1]!, 16), letra(m[2]!));
  }
  for (const bloco of blocos('bfrange')) {
    for (const m of bloco.matchAll(/<([0-9a-f]{1,8})>\s*<([0-9a-f]{1,8})>\s*(?:<([0-9a-f]{1,40})>|\[([^\]]{0,20000})\])/gi)) {
      if (postas > MAX_LETRAS || passou()) break;
      const de = parseInt(m[1]!, 16);
      const ate = Math.min(parseInt(m[2]!, 16), de + 65535);
      if (m[4] !== undefined) [...m[4].matchAll(/<([0-9a-f]{1,40})>/gi)].forEach((x, i) => { postas++; letras.set(de + i, letra(x[1]!)); });
      else { const base = letra(m[3]!); for (let c = de; c <= ate && postas++ < MAX_LETRAS; c++) letras.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - de)); }
    }
  }
  const espaco = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(t)?.[1];
  return { bytes: (espaco?.length ?? 4) > 2 ? 2 : 1, letras };
}

function textoDaPagina(t: string, fonte: (nome: string) => Fonte | null, passou: () => boolean): string {
  let pecas = 0;
  let saida = '';
  let atual: Fonte | null = null;
  let nome = '';
  let pendente = '';
  const traduzir = (b: string): string => {
    if (!atual) return b;
    let r = '';
    for (let i = 0; i < b.length; i += atual.bytes) r += atual.letras.get(atual.bytes === 2 ? (b.charCodeAt(i) << 8) | (b.charCodeAt(i + 1) || 0) : b.charCodeAt(i)) ?? '';
    return r;
  };
  const peca = /\/([^\s/<>[\]()]+)|<([0-9A-Fa-f\s]*)>|(-?[\d.]+)|([A-Za-z'"][A-Za-z*]*|T\*)|\(/g;
  for (let m = peca.exec(t); m && saida.length < MAX_TEXTO; m = peca.exec(t)) {
    if (++pecas % 500 === 0 && passou()) break;
    if (m[1] !== undefined) nome = m[1];
    else if (m[2] !== undefined) pendente += traduzir(Buffer.from(m[2].replace(/\s/g, ''), 'hex').toString('latin1'));
    else if (m[3] !== undefined) { if (Number(m[3]) < -200 && pendente) pendente += ' '; }
    else if (m[4] !== undefined) {
      if (m[4] === 'Tf') atual = fonte(nome);
      else if (['Td', 'TD', 'Tm', 'T*', 'ET', "'", '"'].includes(m[4])) saida += ' ';
      if (['Tj', 'TJ', "'", '"'].includes(m[4])) saida += pendente;
      pendente = '';
    } else {
      const s = lerParenteses(t, peca.lastIndex);
      pendente += traduzir(s.texto);
      peca.lastIndex = s.fim;
    }
  }
  return saida;
}

function lerParenteses(t: string, i: number): { texto: string; fim: number } {
  let texto = '';
  for (let fundo = 1; i < t.length; i++) {
    const c = t[i]!;
    if (c === '\\') {
      const octal = /^[0-7]{1,3}/.exec(t.slice(i + 1, i + 4))?.[0];
      if (octal) { texto += String.fromCharCode(parseInt(octal, 8) & 255); i += octal.length; continue; }
      const e = t[++i] ?? '';
      texto += ({ n: '\n', r: '\r', t: '\t', b: '', f: '', '\n': '', '\r': '' } as Record<string, string>)[e] ?? e;
      continue;
    }
    if (c === '(') fundo++;
    else if (c === ')' && --fundo === 0) return { texto, fim: i + 1 };
    texto += c;
  }
  return { texto, fim: t.length };
}
