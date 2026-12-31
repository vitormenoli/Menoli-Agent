/** Abre o que veio comprimido em deflate, sem depender do Node: a tela e o celular também leem documentos. */
export interface Aberto { dados: Uint8Array; /** O tamanho pedido acabou, ou o arquivo está quebrado: veio só o começo. */ inteiro: boolean }
export type Inflar = (dados: Uint8Array, maximo: number, comCabecalho?: boolean) => Aberto;

const BASE_TAMANHO = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const MAIS_TAMANHO = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BASE_VOLTA = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const MAIS_VOLTA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDEM = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface Arvore { quantos: Uint16Array; simbolos: Uint16Array }
function arvore(tamanhos: ArrayLike<number>): Arvore {
  const quantos = new Uint16Array(16);
  for (let i = 0; i < tamanhos.length; i++) quantos[tamanhos[i]!]!++;
  quantos[0] = 0;
  const onde = new Uint16Array(16);
  for (let i = 1; i < 16; i++) onde[i] = onde[i - 1]! + quantos[i - 1]!;
  const simbolos = new Uint16Array(tamanhos.length);
  for (let i = 0; i < tamanhos.length; i++) if (tamanhos[i]) simbolos[onde[tamanhos[i]!]!++] = i;
  return { quantos, simbolos };
}
const FIXA_LETRAS = arvore(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const FIXA_VOLTAS = arvore(new Uint8Array(30).fill(5));

class Acabou extends Error {}

export const inflar: Inflar = (dados, maximo, comCabecalho = false) => {
  let saida = new Uint8Array(Math.min(maximo, Math.max(1024, dados.length * 4)));
  let n = 0;
  let p = comCabecalho ? 2 : 0;
  let bits = 0;
  let tem = 0;
  const ler = (quantos: number): number => {
    while (tem < quantos) { if (p >= dados.length) throw new Acabou(); bits |= dados[p++]! << tem; tem += 8; }
    const v = bits & ((1 << quantos) - 1);
    bits >>>= quantos; tem -= quantos;
    return v;
  };
  const simbolo = (a: Arvore): number => {
    let codigo = 0; let primeiro = 0; let indice = 0;
    for (let i = 1; i < 16; i++) {
      codigo |= ler(1);
      const c = a.quantos[i]!;
      if (codigo - c < primeiro) return a.simbolos[indice + codigo - primeiro]!;
      indice += c; primeiro = (primeiro + c) << 1; codigo <<= 1;
    }
    throw new Acabou();
  };
  const caiba = (mais: number): void => {
    if (n + mais > maximo) throw new Acabou();
    if (n + mais <= saida.length) return;
    const maior = new Uint8Array(Math.min(maximo, Math.max(saida.length * 2, n + mais)));
    maior.set(saida); saida = maior;
  };
  try {
    for (let ultimo = 0; !ultimo;) {
      ultimo = ler(1);
      const tipo = ler(2);
      if (tipo === 3) throw new Acabou();
      if (tipo === 0) {
        bits = 0; tem = 0;
        const quanto = (dados[p] ?? 0) | ((dados[p + 1] ?? 0) << 8);
        p += 4;
        if (p + quanto > dados.length) throw new Acabou();
        caiba(quanto);
        saida.set(dados.subarray(p, p + quanto), n);
        n += quanto; p += quanto;
        continue;
      }
      let letras = FIXA_LETRAS;
      let voltas = FIXA_VOLTAS;
      if (tipo === 2) {
        const nl = ler(5) + 257; const nv = ler(5) + 1; const nc = ler(4) + 4;
        const tamanhos = new Uint8Array(320);
        for (let i = 0; i < nc; i++) tamanhos[ORDEM[i]!] = ler(3);
        const codigos = arvore(tamanhos.slice(0, 19));
        tamanhos.fill(0);
        for (let i = 0; i < nl + nv;) {
          const s = simbolo(codigos);
          if (s < 16) { tamanhos[i++] = s; continue; }
          const repete = s === 16 ? tamanhos[i - 1] ?? 0 : 0;
          for (let vezes = s === 16 ? 3 + ler(2) : s === 17 ? 3 + ler(3) : 11 + ler(7); vezes > 0 && i < 320; vezes--) tamanhos[i++] = repete;
        }
        letras = arvore(tamanhos.subarray(0, nl));
        voltas = arvore(tamanhos.subarray(nl, nl + nv));
      }
      for (;;) {
        const s = simbolo(letras);
        if (s === 256) break;
        if (s < 256) { caiba(1); saida[n++] = s; continue; }
        const t = s - 257;
        if (t > 28) throw new Acabou();
        const quanto = BASE_TAMANHO[t]! + ler(MAIS_TAMANHO[t]!);
        const v = simbolo(voltas);
        if (v > 29) throw new Acabou();
        const atras = BASE_VOLTA[v]! + ler(MAIS_VOLTA[v]!);
        if (atras > n) throw new Acabou();
        caiba(quanto);
        for (let i = 0; i < quanto; i++, n++) saida[n] = saida[n - atras]!;
      }
    }
    return { dados: saida.subarray(0, n), inteiro: true };
  } catch (e) {
    if (!(e instanceof Acabou)) throw e;
    return { dados: saida.subarray(0, n), inteiro: false };
  }
};
