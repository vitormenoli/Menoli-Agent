import { inflar, type Inflar } from './inflar';

/** Word, Excel e PowerPoint são um zip com arquivos XML dentro. */
export interface Peca { nome: string; metodo: number; crc: number; tamanho: number; /** Como está no arquivo, sem abrir. */ crua: Uint8Array; /** O tipo e as permissões do Unix, quando o zip diz. */ modo?: number }
/** Um arquivo pequeno pode abrir em gigabytes, de propósito ou não. */
export const MAX_ABERTO = 24_000_000;
const MAX_PECAS = 5000;

const u16 = (b: Uint8Array, p: number): number => (b[p] ?? 0) | ((b[p + 1] ?? 0) << 8);
const u32 = (b: Uint8Array, p: number): number => (u16(b, p) | (u16(b, p + 2) << 16)) >>> 0;
const codificar = new TextEncoder();
const decodificar = new TextDecoder();

/** Vazio quando não é um zip. */
export function pecas(b: Uint8Array, maximo = MAX_PECAS): Peca[] {
  let fim = b.length - 22;
  for (const ate = Math.max(0, b.length - 66_000); fim >= ate && u32(b, fim) !== 0x06054b50; fim--);
  if (fim < 0 || u32(b, fim) !== 0x06054b50) return [];
  const saida: Peca[] = [];
  let p = u32(b, fim + 16);
  for (let i = Math.min(u16(b, fim + 10), maximo); i > 0 && u32(b, p) === 0x02014b50; i--) {
    const nome = decodificar.decode(b.subarray(p + 46, p + 46 + u16(b, p + 28)));
    const local = u32(b, p + 42);
    const de = local + 30 + u16(b, local + 26) + u16(b, local + 28);
    // O bit 0 é de senha.
    if (!(u16(b, p + 8) & 1)) saida.push({ nome, metodo: u16(b, p + 10), crc: u32(b, p + 16), tamanho: u32(b, p + 24), crua: b.subarray(de, de + u32(b, p + 20)), ...(b[p + 5] === 3 ? { modo: u16(b, p + 40) } : {}) });
    p += 46 + u16(b, p + 28) + u16(b, p + 30) + u16(b, p + 32);
  }
  return saida;
}

export function abrirPeca(p: Peca, abrir: Inflar = inflar, maximo = MAX_ABERTO): Uint8Array {
  if (p.metodo === 0) return p.crua.subarray(0, maximo);
  return p.metodo === 8 ? abrir(p.crua, maximo).dados : new Uint8Array();
}

/** Lê os textos de dentro, sem passar do limite somando todos. */
export function leitorDePecas(b: Uint8Array, abrir: Inflar = inflar): { nomes: string[]; ler(nome: string): string } {
  const todas = new Map(pecas(b).map((p) => [p.nome, p]));
  let resta = MAX_ABERTO;
  return {
    nomes: [...todas.keys()],
    ler: (nome) => {
      const p = todas.get(nome);
      if (!p || resta <= 0) return '';
      const dados = abrirPeca(p, abrir, resta);
      resta -= dados.length;
      return decodificar.decode(dados);
    },
  };
}

const TABELA = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = TABELA[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** O que é novo vai sem comprimir; o que já estava em outro zip passa como veio. */
export function fazerZip(conteudo: Array<[nome: string, dados: string | Uint8Array] | Peca>, comprimir?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const prontas = conteudo.map((c): Peca => {
    if (!Array.isArray(c)) return c;
    const dados = typeof c[1] === 'string' ? codificar.encode(c[1]) : c[1];
    const menor = comprimir?.(dados);
    const vale = menor && menor.length < dados.length;
    return { nome: c[0], metodo: vale ? 8 : 0, crc: crc32(dados), tamanho: dados.length, crua: vale ? menor : dados };
  });
  const nomes = prontas.map((p) => codificar.encode(p.nome));
  const total = prontas.reduce((s, p, i) => s + 76 + 2 * nomes[i]!.length + p.crua.length, 22);
  const b = new Uint8Array(total);
  const v = new DataView(b.buffer);
  /** O pedaço que o cabeçalho de cada arquivo e o índice têm igual. */
  const ficha = (p: number, x: Peca, nome: Uint8Array): void => {
    v.setUint16(p, 20, true); v.setUint16(p + 2, 0x0800, true); v.setUint16(p + 4, x.metodo, true);
    v.setUint16(p + 8, 0x21, true); // 1º de janeiro de 1980: o mesmo conteúdo dá sempre o mesmo arquivo.
    v.setUint32(p + 10, x.crc, true); v.setUint32(p + 14, x.crua.length, true); v.setUint32(p + 18, x.tamanho, true); v.setUint16(p + 22, nome.length, true);
  };
  let p = 0;
  const locais = prontas.map((x, i) => {
    const aqui = p;
    v.setUint32(p, 0x04034b50, true); ficha(p + 4, x, nomes[i]!);
    b.set(nomes[i]!, p + 30); b.set(x.crua, p + 30 + nomes[i]!.length);
    p += 30 + nomes[i]!.length + x.crua.length;
    return aqui;
  });
  const indice = p;
  prontas.forEach((x, i) => {
    v.setUint32(p, 0x02014b50, true); v.setUint16(p + 4, 20, true); ficha(p + 6, x, nomes[i]!);
    v.setUint32(p + 42, locais[i]!, true); b.set(nomes[i]!, p + 46);
    p += 46 + nomes[i]!.length;
  });
  v.setUint32(p, 0x06054b50, true); v.setUint16(p + 8, prontas.length, true); v.setUint16(p + 10, prontas.length, true);
  v.setUint32(p + 12, p - indice, true); v.setUint32(p + 16, indice, true);
  return b;
}
