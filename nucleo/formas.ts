import { normalizar } from './texto';
import type { Desenho } from './tipos';

/** Uma peça do desenho. Tudo é número conferido: o desenho nunca vira código. */
export interface Peca {
  tipo: 'esfera' | 'caixa' | 'cilindro' | 'cone' | 'anel' | 'linha';
  /** Centro da peça. Na linha, o começo. */
  em: [number, number, number];
  /** Largura, altura e fundo. Na linha, o fim. No anel, o fundo é a grossura do tubo. */
  medida: [number, number, number];
  /** Graus em cada eixo. */
  giro: [number, number, number];
  grossura: number;
  cor?: string;
  brilho?: boolean;
  /** Repete a peça do outro lado: olhos, orelhas, braços. */
  espelho?: boolean;
}

export const MAX_PECAS = 48;
export const MAX_DESENHOS = 24;
export const TAMANHO_DO_TEXTO = 6000;
const TIPOS = ['esfera', 'caixa', 'cilindro', 'cone', 'anel', 'linha'] as const;
const QUANTOS = { esfera: 6, caixa: 6, cilindro: 6, cone: 6, anel: 6, linha: 7 } as const;

/** Lê o desenho que a IA escreveu, uma peça por linha. Devolve o motivo quando uma linha não serve, para ela corrigir. */
export function lerPecas(texto: string): { pecas: Peca[] } | { erro: string } {
  const pecas: Peca[] = [];
  const linhas = texto.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length > MAX_PECAS) return { erro: `São no máximo ${MAX_PECAS} peças, e vieram ${linhas.length}.` };
  for (const [i, linha] of linhas.entries()) {
    const [nome = '', ...resto] = linha.replace(/^[-*\d.)\s]+(?=[a-zà-ú])/i, '').replace(/,(?=\s|#)/g, ' ').split(/\s+/);
    const tipo = TIPOS.find((t) => t === normalizar(nome));
    if (!tipo) return { erro: `Linha ${i + 1}: "${nome.slice(0, 20)}" não existe. Use ${TIPOS.join(', ')}.` };
    const numeros: number[] = [];
    const p: Peca = { tipo, em: [0, 0, 0], medida: [1, 1, 1], giro: [0, 0, 0], grossura: 0.1 };
    for (const r of resto) {
      const n = Number(r);
      if (r !== '' && Number.isFinite(n)) numeros.push(n);
      else if (/^(?:cor=)?#[0-9a-f]{6}$/i.test(r)) p.cor = r.slice(-7).toLowerCase();
      else if (normalizar(r) === 'brilho') p.brilho = true;
      else if (normalizar(r) === 'espelho') p.espelho = true;
      else return { erro: `Linha ${i + 1}: não entendi "${r.slice(0, 20)}".` };
    }
    const precisa = QUANTOS[tipo];
    if (numeros.length < precisa || numeros.length > (tipo === 'linha' ? 7 : 9)) return { erro: `Linha ${i + 1}: ${tipo} precisa de ${precisa} números${tipo === 'linha' ? '' : ', mais 3 de giro se quiser'}, e vieram ${numeros.length}.` };
    const lugar = (n: number) => Math.min(10, Math.max(-10, n));
    const lado = (n: number) => Math.min(20, Math.max(0.01, Math.abs(n)));
    p.em = numeros.slice(0, 3).map(lugar) as Peca['em'];
    if (tipo === 'linha') { p.medida = numeros.slice(3, 6).map(lugar) as Peca['medida']; p.grossura = lado(numeros[6]!); } else {
      p.medida = numeros.slice(3, 6).map(lado) as Peca['medida'];
      p.giro = [0, 1, 2].map((k) => (numeros[6 + k] ?? 0) % 360) as Peca['giro'];
    }
    pecas.push(p);
  }
  return pecas.length ? { pecas } : { erro: 'O desenho veio vazio.' };
}

/** Onde os pontos de luz ficam em uma forma. */
export interface Nuvem {
  pos: Float32Array;
  /** Para onde a superfície olha, e quanto aquele ponto brilha. */
  dir: Float32Array;
  /** Cor própria e quanto ela vale (0 usa a cor do tema). */
  cor: Float32Array;
}

type V3 = [number, number, number];
interface Ponto { p: V3; n: V3 }
type Sorteio = () => number;

/** Mesmo sorteio toda vez, para a forma não mudar de um quadro para o outro. */
function sorteador(semente: number): Sorteio {
  let a = semente >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const VOLTA = Math.PI * 2;
const unitario = ([x, y, z]: V3): V3 => { const t = Math.hypot(x, y, z) || 1; return [x / t, y / t, z / t]; };
const girar = ([x, y, z]: V3, [a, b, c]: V3): V3 => {
  let t = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; [y, z] = t as [number, number];
  t = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]; [x, z] = t as [number, number];
  return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z];
};
const naEsfera = (s: Sorteio): V3 => { const y = s() * 2 - 1; const a = s() * VOLTA; const r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; };

function area(p: Peca): number {
  const [l, a, f] = p.medida;
  switch (p.tipo) {
    case 'esfera': return Math.PI * ((((l * a) ** 1.6 + (l * f) ** 1.6 + (a * f) ** 1.6) / 3) ** (1 / 1.6));
    case 'caixa': return 2 * (l * a + l * f + a * f);
    case 'cilindro': return Math.PI * ((l + f) / 2) * (a + (l + f) / 4);
    case 'cone': return Math.PI * ((l + f) / 4) * (Math.hypot(a, (l + f) / 4) + (l + f) / 4);
    case 'anel': return Math.PI * ((l + a) / 2) * Math.PI * Math.min(f, l);
    case 'linha': return Math.PI * p.grossura * (Math.hypot(l - p.em[0], a - p.em[1], f - p.em[2]) + p.grossura);
  }
}

function naPeca(p: Peca, s: Sorteio): Ponto {
  const [l, a, f] = p.medida.map((x) => x / 2) as V3;
  let q: V3;
  let n: V3;
  switch (p.tipo) {
    case 'esfera': { const u = naEsfera(s); q = [u[0] * l, u[1] * a, u[2] * f]; n = [u[0] / l, u[1] / a, u[2] / f]; break; }
    case 'caixa': {
      const faces = [a * f, l * f, l * a];
      let sorte = s() * (faces[0]! + faces[1]! + faces[2]!);
      const eixo = (sorte -= faces[0]!) < 0 ? 0 : (sorte -= faces[1]!) < 0 ? 1 : 2;
      const u: V3 = [s() * 2 - 1, s() * 2 - 1, s() * 2 - 1];
      const lado = s() < 0.5 ? -1 : 1;
      u[eixo] = lado;
      // Um terço dos pontos vai para as quinas: é o que faz a caixa parecer caixa.
      if (s() < 0.33) { const outro = (eixo + (s() < 0.5 ? 1 : 2)) % 3; u[outro] = s() < 0.5 ? -1 : 1; }
      q = [u[0] * l, u[1] * a, u[2] * f]; n = [0, 0, 0]; n[eixo] = lado; break;
    }
    case 'cilindro': case 'cone': {
      const ang = s() * VOLTA;
      const cone = p.tipo === 'cone';
      const raio = (l + f) / 2;
      const deLado = cone ? Math.hypot(raio, 2 * a) : 4 * a;
      const tampa = s() * (deLado + (cone ? raio : 2 * raio)) > deLado;
      if (tampa) { const r = Math.sqrt(s()); const y = cone || s() < 0.5 ? -1 : 1; q = [Math.cos(ang) * r * l, y * a, Math.sin(ang) * r * f]; n = [0, y, 0]; break; }
      const h = cone ? 1 - Math.sqrt(s()) : s();
      const r = cone ? 1 - h : 1;
      q = [Math.cos(ang) * r * l, (h * 2 - 1) * a, Math.sin(ang) * r * f]; n = [Math.cos(ang) / l, cone ? 0.5 / a : 0, Math.sin(ang) / f]; break;
    }
    case 'anel': { const u = s() * VOLTA; const v = s() * VOLTA; const c = Math.cos(v); q = [Math.cos(u) * (l + c * f), Math.sin(u) * (a + c * f), Math.sin(v) * f]; n = [Math.cos(u) * c, Math.sin(u) * c, Math.sin(v)]; break; }
    case 'linha': {
      const u = naEsfera(s);
      const t = s();
      const r = p.grossura / 2;
      const c = p.em.map((x, i) => x + (p.medida[i]! - x) * t) as V3;
      return { p: [c[0] + u[0] * r, c[1] + u[1] * r, c[2] + u[2] * r], n: u };
    }
  }
  const g = p.giro.map((x) => (x * Math.PI) / 180) as V3;
  q = girar(q, g);
  return { p: [q[0] + p.em[0], q[1] + p.em[1], q[2] + p.em[2]], n: girar(unitario(n), g) };
}

/** O contrário de `girar`, na ordem inversa. */
const desgirar = (v: V3, [a, b, c]: V3): V3 => girar(girar(girar(v, [0, 0, -c]), [0, -b, 0]), [-a, 0, 0]);

/** O ponto está dentro desta peça? Serve para tirar o que ficaria escondido no meio do corpo. */
function dentro(p: Peca, q: V3): boolean {
  if (p.tipo === 'anel' || p.tipo === 'linha' || p.brilho) return false;
  const d = desgirar([q[0] - p.em[0], q[1] - p.em[1], q[2] - p.em[2]], p.giro.map((x) => (x * Math.PI) / 180) as V3);
  const [x, y, z] = d.map((v, i) => v / ((p.medida[i]! / 2) * 0.96)) as V3;
  if (p.tipo === 'esfera') return x * x + y * y + z * z < 1;
  if (Math.abs(y) >= 1) return false;
  if (p.tipo === 'caixa') return Math.abs(x) < 1 && Math.abs(z) < 1;
  return Math.hypot(x, z) < (p.tipo === 'cone' ? (1 - y) / 2 : 1);
}

function esfera(i: number, n: number): Ponto {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - y * y);
  const a = Math.PI * (3 - Math.sqrt(5)) * i;
  const d: V3 = [Math.cos(a) * r, y, Math.sin(a) * r];
  const raio = i % 5 === 0 ? 1.28 : 1.62;
  return { p: [d[0] * raio, d[1] * raio, d[2] * raio], n: d };
}

/** Ponto e brilho de cada forma que sai de uma conta. */
const CONTAS: Record<string, (s: Sorteio) => Ponto & { luz?: number }> = {
  galaxia: (s) => {
    if (s() < 0.2) { const u = naEsfera(s); const r = 0.42 * Math.cbrt(s()); return { p: [u[0] * r, u[1] * r * 0.7, u[2] * r], n: u, luz: 0.15 }; }
    const r = 0.25 + 1.6 * Math.sqrt(s());
    const espalha = () => (s() + s() + s() - 1.5) * 0.24;
    const a = Math.floor(s() * 3) * (VOLTA / 3) + r * 2.3 + espalha() * 1.6;
    return { p: [Math.cos(a) * r + espalha(), espalha() * 0.45 * (2 - r), Math.sin(a) * r + espalha()], n: [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4] };
  },
  dna: (s) => {
    const y = s() * 2 - 1;
    const a = y * Math.PI * 1.7;
    const u = naEsfera(s);
    if (s() < 0.3) {
      const h = Math.round(y * 11) / 11;
      const b = h * Math.PI * 1.7;
      const t = s() * 2 - 1;
      return { p: [Math.cos(b) * t * 0.72 + u[0] * 0.03, h * 1.7 + u[1] * 0.03, Math.sin(b) * t * 0.72 + u[2] * 0.03], n: u, luz: 0.35 };
    }
    const lado = s() < 0.5 ? 0 : Math.PI;
    return { p: [Math.cos(a + lado) * 0.75 + u[0] * 0.1, y * 1.72 + u[1] * 0.1, Math.sin(a + lado) * 0.75 + u[2] * 0.1], n: u };
  },
  coracao: (s) => {
    const t = s() * VOLTA;
    const f = (s() * 2 - 1);
    const k = Math.sqrt(1 - f * f);
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5;
    return { p: [x * k * 0.1, y * k * 0.1, f * 0.62], n: unitario([x * k, y * k, f * 14]) };
  },
  cristal: (s) => {
    const cantos: V3[] = [[1.12, 0, 0], [0, 0, 1.12], [-1.12, 0, 0], [0, 0, -1.12]];
    const i = Math.floor(s() * 4);
    const a = cantos[i]!;
    const b = cantos[(i + 1) % 4]!;
    const topo: V3 = [0, s() < 0.5 ? 1.75 : -1.75, 0];
    let u = s(); let v = s();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    if (s() < 0.35) { if (s() < 0.6) v = 0; else u = 1 - v; }
    // a → b é a cintura; o resto sobe para a ponta.
    const w = 1 - u - v;
    return { p: [a[0] * w + topo[0] * u + b[0] * v, topo[1] * u, a[2] * w + b[2] * v], n: unitario([a[0] + b[0], Math.sign(topo[1]) * 0.7, a[2] + b[2]]), luz: u + v > 0.999 || v === 0 ? 0.5 : 0 };
  },
};

const GATO = `esfera 0 0.45 0 1.5 1.3 1.2
cone -0.5 1.2 0 0.5 0.7 0.3 0 0 14 espelho
esfera 0 -0.75 -0.15 1.25 1.5 1.05
esfera -0.3 0.55 0.55 0.24 0.32 0.12 brilho espelho
esfera 0 0.3 0.62 0.14 0.09 0.1 brilho
linha 0.25 0.28 0.55 0.95 0.38 0.5 0.03 espelho
linha 0.25 0.2 0.55 0.95 0.12 0.5 0.03 espelho
esfera -0.32 -1.4 0.35 0.42 0.26 0.6 espelho
linha 0.5 -1.3 -0.4 1.15 -0.95 -0.5 0.17
linha 1.15 -0.95 -0.5 1.1 -0.25 -0.5 0.16`;
const ROBO = `caixa 0 0.75 0 1.4 1 1
caixa 0 -0.6 0 1.6 1.4 0.9
esfera -0.32 0.8 0.52 0.32 0.32 0.12 brilho espelho
caixa 0 0.45 0.52 0.6 0.09 0.06 brilho
linha 0 1.25 0 0 1.6 0 0.07
esfera 0 1.68 0 0.2 0.2 0.2 brilho
cilindro -1.05 -0.6 0 0.34 1.2 0.34 espelho
esfera -1.05 -1.3 0 0.42 0.42 0.42 espelho
caixa -0.42 -1.55 0.05 0.46 0.45 0.7 espelho
anel 0 -0.5 0.47 0.5 0.5 0.07 brilho`;
const FOGUETE = `cilindro 0 -0.1 0 0.9 1.7 0.9
cone 0 1.2 0 0.9 0.9 0.9
anel 0 0.35 0.45 0.42 0.42 0.08 brilho
esfera 0 0.35 0.44 0.34 0.34 0.08 brilho
caixa -0.62 -0.75 0 0.4 0.8 0.08 0 0 -24 espelho
caixa 0 -0.75 0.6 0.08 0.7 0.4
cone 0 -1.4 0 0.62 0.9 0.62 180 0 0 brilho
cone 0 -1.3 0 0.32 0.6 0.32 180 0 0 brilho`;
const OLHO = `esfera 0 0 0 1.9 1.9 1.9
anel 0 0 0.86 0.95 0.95 0.12 brilho
esfera 0 0 0.92 0.42 0.42 0.16 brilho
linha -1.85 0 0 -0.95 0.98 0 0.06 espelho
linha -0.95 0.98 0 0 1.25 0 0.06 espelho
linha -1.85 0 0 -0.95 -0.98 0 0.06 espelho
linha -0.95 -0.98 0 0 -1.25 0 0.06 espelho`;
/** Só para a prévia: na tela, o personagem é um boneco de verdade. */
const BONECO = `caixa 0 0.6 0 1.5 1.36 1.3
caixa 0 1.25 0 1.6 0.42 1.4 brilho
esfera -0.33 0.6 0.66 0.26 0.32 0.08 brilho espelho
caixa 0 0.22 0.66 0.36 0.08 0.06 brilho
caixa 0 -0.9 0 1.5 1.35 0.8
caixa -1 -0.95 0 0.4 1.2 0.46 espelho`;
const FANTASMA = `esfera 0 0.55 0 1.7 1.7 1.4
cilindro 0 -0.35 0 1.7 1.7 1.4
cone -0.58 -1.4 0 0.52 0.5 0.6 180 0 0 espelho
cone 0 -1.4 0 0.52 0.5 0.6 180 0 0
esfera -0.32 0.55 0.66 0.3 0.42 0.12 brilho espelho
esfera 0 0.05 0.72 0.3 0.24 0.1 brilho`;

export interface Forma {
  id: string;
  nome: string;
  chamada: RegExp;
  /** Tem cara de frente: balança em vez de rodar, para não mostrar as costas. */
  frente?: boolean;
  /** Tombada para a câmera, em radianos, para não ser vista de lado. */
  tomba?: number;
  pecas?: Peca[];
}
const pronta = (t: string): Peca[] => { const r = lerPecas(t); if ('erro' in r) throw new Error(r.erro); return r.pecas; };

/** A esfera é a padrão. O personagem é o boneco do canal, que tem corpo próprio. */
export const FORMAS: readonly Forma[] = [
  { id: 'esfera', nome: 'Esfera', chamada: /^(?:esfera|bola|bolinha|nucleo|orbe|normal|padrao|original|de sempre)$/ },
  { id: 'personagem', nome: 'Personagem', chamada: /^(?:personagem|bonec[oa]|bonequinho|avatar|gente|pessoa)$/, frente: true, pecas: pronta(BONECO) },
  { id: 'galaxia', nome: 'Galáxia', chamada: /^(?:galaxia|via lactea)$/, tomba: 0.72 },
  { id: 'dna', nome: 'DNA', chamada: /^(?:dna|helice)$/ },
  { id: 'coracao', nome: 'Coração', chamada: /^coracao$/, frente: true },
  { id: 'cristal', nome: 'Cristal', chamada: /^(?:cristal|diamante|gema|joia)$/ },
  { id: 'cubo', nome: 'Cubo', chamada: /^(?:cubo|caixa|bloco|quadrado)$/, pecas: pronta('caixa 0 0 0 2 2 2 18 0 0\ncaixa 0 0 0 0.9 0.9 0.9 18 0 0 brilho') },
  { id: 'olho', nome: 'Olho', chamada: /^olho$/, frente: true, pecas: pronta(OLHO) },
  { id: 'gato', nome: 'Gato', chamada: /^(?:gat[oa]|gatinh[oa])$/, frente: true, pecas: pronta(GATO) },
  { id: 'robo', nome: 'Robô', chamada: /^(?:robo|robozinho)$/, frente: true, pecas: pronta(ROBO) },
  { id: 'foguete', nome: 'Foguete', chamada: /^(?:foguete|nave)$/, pecas: pronta(FOGUETE) },
  { id: 'fantasma', nome: 'Fantasma', chamada: /^(?:fantasma|fantasminha)$/, frente: true, pecas: pronta(FANTASMA) },
];

const semArtigo = (t: string): string => normalizar(t).replace(/[.!?]+$/, '').replace(/^(?:(?:para|pra|em|de|do|da|ser|um|uma|uns|umas|o|a|os|as|seu|sua|meu|minha|forma|formato|desenho)\s+)+/, '').trim();

/** "um gatinho" → gato. Um desenho com o mesmo nome vem antes da forma pronta. */
export function acharForma(texto: string, desenhos: readonly Desenho[] = []): { id: string; nome: string } | null {
  const n = semArtigo(texto);
  const d = desenhos.find((x) => semArtigo(x.nome) === n);
  if (d) return { id: d.id, nome: d.nome };
  const f = FORMAS.find((x) => x.id === n || x.chamada.test(n));
  return f ? { id: f.id, nome: f.nome } : null;
}

function dasPecas(pecas: readonly Peca[], n: number, s: Sorteio): Nuvem {
  const todas = pecas.flatMap((p) => p.espelho ? [{ p, x: 1 }, { p, x: -1 }] : [{ p, x: 1 }]);
  // Peça pequena, como um olho, ganha mais pontos do que a área dela daria.
  const pesos = todas.map(({ p }) => Math.max(area(p), 0.001) ** 0.66 * (p.brilho ? 2.2 : 1));
  const soma = pesos.reduce((x, y) => x + y, 0);
  const pos = new Float32Array(n * 3);
  const dir = new Float32Array(n * 4);
  const cor = new Float32Array(n * 4);
  let i = 0;
  let acumulado = 0;
  todas.forEach(({ p, x }, k) => {
    acumulado += pesos[k]!;
    const ate = k === todas.length - 1 ? n : Math.round((acumulado / soma) * n);
    const c = p.cor ? [1, 3, 5].map((j) => (parseInt(p.cor!.slice(j, j + 2), 16) / 255) ** 2.2) : [0, 0, 0];
    for (; i < ate; i++) {
      let q = naPeca(p, s);
      for (let vez = 0; vez < 5 && !p.brilho && todas.some((o) => o.p !== p && dentro(o.p, [q.p[0] * x * o.x, q.p[1], q.p[2]])); vez++) q = naPeca(p, s);
      pos.set([q.p[0] * x, q.p[1], q.p[2]], i * 3);
      dir.set([q.n[0] * x, q.n[1], q.n[2], p.brilho ? 1 : 0], i * 4);
      cor.set([c[0]!, c[1]!, c[2]!, p.cor ? 1 : 0], i * 4);
    }
  });
  return { pos, dir, cor };
}

/** Centraliza e ajusta para caber dentro dos anéis, seja qual for a medida que a IA usou. */
function caber(v: Nuvem): Nuvem {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.pos.length; i++) { const e = i % 3; min[e] = Math.min(min[e]!, v.pos[i]!); max[e] = Math.max(max[e]!, v.pos[i]!); }
  const meio = min.map((m, e) => (m + max[e]!) / 2);
  let longe = 0;
  for (let i = 0; i < v.pos.length; i += 3) longe = Math.max(longe, Math.hypot(v.pos[i]! - meio[0]!, v.pos[i + 1]! - meio[1]!, v.pos[i + 2]! - meio[2]!));
  const escala = 1.74 / (longe || 1);
  for (let i = 0; i < v.pos.length; i++) v.pos[i] = (v.pos[i]! - meio[i % 3]!) * escala;
  return v;
}

/** Espalha `n` pontos na forma. Id desconhecido, como o de um desenho apagado, vira a esfera. */
export function nuvemDe(id: string, desenhos: readonly Desenho[], n: number): Nuvem & { esfera: boolean; frente: boolean; tomba: number } {
  const s = sorteador(7);
  const desenho = desenhos.find((d) => d.id === id);
  const forma = FORMAS.find((f) => f.id === id);
  const lido = desenho ? lerPecas(desenho.pecas) : null;
  const pecas = lido && 'pecas' in lido ? lido.pecas : forma?.pecas;
  if (pecas) return { ...caber(dasPecas(pecas, n, s)), esfera: false, frente: desenho ? true : forma?.frente === true, tomba: 0 };
  const conta = CONTAS[id];
  const v: Nuvem = { pos: new Float32Array(n * 3), dir: new Float32Array(n * 4), cor: new Float32Array(n * 4) };
  for (let i = 0; i < n; i++) {
    const q: Ponto & { luz?: number } = conta ? conta(s) : esfera(i, n);
    v.pos.set(q.p, i * 3);
    v.dir.set([...q.n, q.luz ?? 0], i * 4);
  }
  return { ...(conta ? caber(v) : v), esfera: !conta, frente: forma?.frente === true, tomba: forma?.tomba ?? 0 };
}

/** "Vira um gato", "muda de forma", "volta a ser a esfera". O que não é forma conhecida fica para a IA desenhar. */
export function interpretarForma(texto: string, desenhos: readonly Desenho[] = []): { acao: string; args: Record<string, string> } | null {
  const n = normalizar(texto).replace(/[.!?]+$/, '').replace(/^(?:agora|por favor|entao)\s+|\s+(?:agora|por favor|pfv|pra mim|ai)$/g, '').trim();
  if (/^(?:quais|que) (?:sao (?:as )?(?:suas )?)?(?:formas|formatos|desenhos)(?: (?:voce|vc) (?:tem|sabe|pode|consegue).*)?$|^em (?:que|o que) (?:voce|vc) (?:pode|consegue|sabe) (?:virar|se transformar)$/.test(n)) return { acao: 'ver_formas', args: {} };
  if (/^(?:muda|mude|troca|troque) (?:de|a sua|sua|o seu|seu|a|o) (?:forma|formato|corpo|aparencia|visual)$|^(?:vira|vire) (?:outra coisa|outra forma)$/.test(n)) return { acao: 'mudar_forma', args: { forma: 'outra' } };
  const m = /^(?:vira|vire|se transforma|se transforme|transforma|transforme|volta|volte|(?:muda|mude|troca|troque|fica|fique)(?: (?:a |o )?(?:sua |seu )?(?:forma|formato|corpo|visual))? (?:para|pra|com|de|em|na|no)|usa a forma|use a forma)\s+(.+)$/.exec(n);
  if (!m) return null;
  const f = acharForma(m[1]!.replace(/^(?:a|para|pra) (?:ser|forma|a forma)\s+/, ''), desenhos);
  // "Volta para o normal" pode ser a voz ou o volume: só conta quando fala da forma.
  if (!f || (/^(?:normal|padrao|original|de sempre)$/.test(semArtigo(m[1]!)) && !/\bform(?:a|ato)\b|\bcorpo\b|\bvisual\b/.test(n))) return null;
  return { acao: 'mudar_forma', args: { forma: f.nome } };
}
