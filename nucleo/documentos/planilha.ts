import { fazContas, type Valor } from './contas';
import { diaDoExcel, letraDaColuna, numeroDaColuna } from './excel';
import type { Inflar } from './inflar';
import { abrirEntidades, andarNoXml, atributo, todosOs } from './xml';
import { leitorDePecas } from './zip';

export interface Cel { coluna: number; linha: number; estilo: number; valor: Valor; formula?: string; /** Fórmula que o Excel guarda em pedaços: melhor não mexer. */ repartida?: true; tipo: 'texto' | 'numero' | 'vazia' }
export interface AbaLida { nome: string; caminho: string; xml: string; celulas: Map<string, Cel>; ultimaLinha: number; ultimaColuna: number }
export interface Lida { abas: AbaLida[]; /** O formato de número de cada estilo. */ formatos: string[] }

/** Uma planilha do banco pode ter um milhão de linhas. A IA não precisa de todas para entender o que é. */
const MAX_CELULAS = 200_000;

/** Os textos que as células dividem. A leitura em japonês, "rPh", não conta. */
function textosJuntos(xml: string): string[] {
  const lista: string[] = [];
  let atual = ''; let lendo = false; let fora = 0;
  andarNoXml(xml, {
    abre: (n, _, vazia) => { if (n === 'si') atual = ''; else if (n === 'rPh' && !vazia) fora++; else if (n === 't') lendo = !fora; },
    fecha: (n) => { if (n === 'si') lista.push(arrumar(atual)); else if (n === 'rPh') fora = Math.max(0, fora - 1); else if (n === 't') lendo = false; },
    texto: (t) => { if (lendo) atual += t; },
  });
  return lista;
}
const arrumar = (t: string): string => abrirEntidades(t).replaceAll('_x000D_', '');

const PRONTOS: Record<number, string> = { 9: '0%', 10: '0.00%', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' };
function formatosDe(styles: string): string[] {
  const nossos = new Map<number, string>();
  const lista: string[] = [];
  let dentro = false;
  andarNoXml(styles, {
    abre: (n, a) => {
      if (n === 'numFmt') nossos.set(Number(atributo(a, 'numFmtId')), atributo(a, 'formatCode') ?? '');
      else if (n === 'cellXfs') dentro = true;
      else if (n === 'xf' && dentro) { const id = Number(atributo(a, 'numFmtId') ?? 0); lista.push(nossos.get(id) ?? PRONTOS[id] ?? ''); }
    },
    fecha: (n) => { if (n === 'cellXfs') dentro = false; },
  });
  return lista;
}
/** O código sem o que está entre aspas e sem cor: só aí "d" quer dizer dia. */
const limpo = (f: string): string => f.replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]|_./gi, '').split(';')[0]!;
export const ehData = (f: string): boolean => /[dyhs]|m{1,4}/i.test(limpo(f)) && !/[#0?]/.test(limpo(f).replace(/\.0+/, ''));

export function lerPlanilha(b: Uint8Array, abrir: Inflar): Lida {
  const z = leitorDePecas(b, abrir);
  const ligadas = new Map(todosOs(z.ler('xl/_rels/workbook.xml.rels'), 'Relationship').map((a) => [atributo(a, 'Id'), atributo(a, 'Target') ?? '']));
  const formatos = formatosDe(z.ler('xl/styles.xml'));
  const textos = textosJuntos(z.ler('xl/sharedStrings.xml'));
  const abas = todosOs(z.ler('xl/workbook.xml'), 'sheet').flatMap((a): AbaLida[] => {
    const alvo = ligadas.get(atributo(a, 'r:id') ?? '') ?? '';
    const caminho = alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo}`;
    return /worksheets\//.test(caminho) ? [lerAba(atributo(a, 'name') ?? '', caminho, z.ler(caminho), textos)] : [];
  });
  return { abas, formatos };
}

function lerAba(nome: string, caminho: string, xml: string, textos: string[]): AbaLida {
  const aba: AbaLida = { nome, caminho, xml, celulas: new Map(), ultimaLinha: 0, ultimaColuna: -1 };
  let onde: RegExpExecArray | null = null;
  let c = ''; let v: string | null = null; let f: string | null = null; let escrito = ''; let repartida = false; let fora = 0;
  let lendo: 'v' | 'f' | 't' | '' = '';
  andarNoXml(xml, {
    abre: (n, a, vazia) => {
      if (n === 'c') { c = a; onde = /^([A-Z]{1,3})(\d{1,7})$/.exec(atributo(a, 'r') ?? ''); v = f = null; escrito = ''; repartida = false; } else if (!onde) return;
      else if (n === 'v') { lendo = 'v'; v = ''; } else if (n === 'f') { lendo = 'f'; f = ''; repartida = /\st="(?:shared|array|dataTable)"/.test(a); } else if (n === 't' && !fora) lendo = 't'; else if (n === 'rPh' && !vazia) fora++;
    },
    texto: (t) => { if (lendo === 'v') v += t; else if (lendo === 'f') f += t; else if (lendo === 't') escrito += t; },
    fecha: (n) => {
      if (n === 'v' || n === 'f' || n === 't') lendo = '';
      if (n === 'rPh') fora = Math.max(0, fora - 1);
      if (n !== 'c' || !onde || aba.celulas.size >= MAX_CELULAS) return;
      const tipo = atributo(c, 't');
      const numero = v === null || v.trim() === '' ? NaN : Number(v);
      const valor: Valor = tipo === 's' ? textos[numero] ?? null : tipo === 'inlineStr' ? arrumar(escrito) : v === null ? null : tipo === 'str' || tipo === 'e' || tipo === 'd' ? arrumar(v) : tipo === 'b' ? v === '1' : Number.isFinite(numero) ? numero : null;
      const cel: Cel = { coluna: numeroDaColuna(onde[1]!), linha: Number(onde[2]), estilo: Number(atributo(c, 's') ?? 0), valor, tipo: valor === null && f === null ? 'vazia' : typeof valor === 'number' ? 'numero' : 'texto', ...(f === null ? {} : { formula: abrirEntidades(f), ...(repartida ? { repartida: true as const } : {}) }) };
      aba.celulas.set(`${onde[1]}${onde[2]}`, cel);
      if (cel.tipo !== 'vazia') { aba.ultimaLinha = Math.max(aba.ultimaLinha, cel.linha); aba.ultimaColuna = Math.max(aba.ultimaColuna, cel.coluna); }
      onde = null;
    },
  });
  return aba;
}

/** O Menoli, o LibreOffice e outros nem sempre gravam o resultado das contas. */
export function comContas(l: Lida): (aba: string, coluna: number, linha: number) => Valor | undefined {
  const por = new Map(l.abas.map((a) => [a.nome.toLowerCase(), a]));
  return fazContas((aba, c, r) => {
    const cel = por.get(aba.toLowerCase())?.celulas.get(`${letraDaColuna(c)}${r}`);
    if (!cel) return { valor: null };
    return cel.formula ? { formula: cel.formula } : { valor: cel.valor };
  });
}

const dois = (n: number): string => String(n).padStart(2, '0');
export function mostrar(v: Valor, formato: string): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (typeof v === 'string') return v;
  if (ehData(formato) && v >= 0 && v < 2_958_466) {
    const f = limpo(formato).toLowerCase();
    const minutos = Math.round((v % 1) * 1440);
    const hora = /h/.test(f) || minutos ? `${dois(Math.floor(minutos / 60) % 24)}:${dois(minutos % 60)}` : '';
    if (!/[dy]/.test(f) && !/mmm/.test(f)) return f.includes('[h]') ? `${Math.floor(v * 24)}:${dois(minutos % 60)}` : hora;
    const d = new Date((Math.floor(v + minutos / 1440 / 1e6) - (diaDoExcel(1970, 1, 1) ?? 25569)) * 86_400_000);
    return `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}${hora && /h/.test(f) ? ` ${hora}` : ''}`;
  }
  const n = Number(v.toPrecision(12));
  if (/%/.test(limpo(formato))) return `${(Number((n * 100).toPrecision(12))).toLocaleString('pt-BR', { maximumFractionDigits: 4, useGrouping: false })}%`;
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false });
}
