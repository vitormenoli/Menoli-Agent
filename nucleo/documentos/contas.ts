/** Faz as contas mais comuns de uma planilha, para o resultado já aparecer em quem só mostra o arquivo. O que não está aqui fica para o Excel. */
export type Valor = number | string | boolean | null;
/** O que tem na célula: um valor, ou uma fórmula ainda por fazer. */
export type Onde = (aba: string, coluna: number, linha: number) => { valor: Valor } | { formula: string };

class NaoSei extends Error {}
/** Um erro da própria conta, como dividir por zero: o SEERRO pega este. */
class DeuErro extends Error {}
interface Faixa { faixa: Valor[][] }
type Item = Valor | Faixa;
type Conta = () => Item;

const colunaDe = (l: string): number => [...l].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0) - 1;
const ehFaixa = (v: Item): v is Faixa => typeof v === 'object' && v !== null;
const PECAS = /\s*(?:(\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|"((?:[^"]|"")*)"|((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?\$?([A-Z]{1,3})\$?(\d{1,7})(?::\$?([A-Z]{1,3})\$?(\d{1,7}))?(?![\p{L}\d(])|([A-Z][A-Z\d.]*)\s*\(|(TRUE|FALSE)\b|(<>|<=|>=|[-+*/^&=<>(),%]))/uy;
const MAX_CELULAS = 200_000;

export function fazContas(onde: Onde): (aba: string, coluna: number, linha: number) => Valor | undefined {
  const prontas = new Map<string, Valor | NaoSei | DeuErro>();
  const andando = new Set<string>();
  let gastas = 0;

  const celula = (aba: string, c: number, l: number): Valor => {
    const chave = `${aba}!${c},${l}`;
    const pronta = prontas.get(chave);
    if (pronta instanceof Error) throw pronta;
    if (pronta !== undefined) return pronta;
    if (andando.has(chave) || andando.size > 400 || ++gastas > MAX_CELULAS) throw new NaoSei();
    const o = onde(aba, c, l);
    if ('valor' in o) return o.valor;
    andando.add(chave);
    try {
      const v = conta(o.formula, aba);
      prontas.set(chave, v);
      return v;
    } catch (e) {
      const erro = e instanceof DeuErro ? e : new NaoSei();
      prontas.set(chave, erro);
      throw erro;
    } finally { andando.delete(chave); }
  };

  const um = (v: Item): Valor => { if (!ehFaixa(v)) return v; if (v.faixa.length === 1 && v.faixa[0]!.length === 1) return v.faixa[0]![0]!; throw new NaoSei(); };
  const num = (v: Item): number => { const x = um(v); if (typeof x === 'number') return x; if (typeof x === 'string') throw new DeuErro(); return Number(x ?? 0); };
  const certo = (n: number): number => { if (!Number.isFinite(n)) throw new DeuErro(); return n; };

  /** Primeiro lê a fórmula inteira, depois faz a conta: o SE e o SEERRO só olham o lado que interessa. */
  const ler = (formula: string, aba: string): Conta => {
    PECAS.lastIndex = 0;
    let peca: RegExpExecArray | null = null;
    let p = 0;
    const anda = (): void => {
      PECAS.lastIndex = p;
      peca = PECAS.exec(formula);
      if (peca) p = PECAS.lastIndex; else if (formula.slice(p).trim()) throw new NaoSei();
    };
    const sinal = (...s: string[]): string | null => { const x = peca?.[10]; return x !== undefined && s.includes(x) ? x : null; };
    /** Uma fila de contas do mesmo peso, da esquerda para a direita. */
    const fila = (menor: () => Conta, sinais: string[], faz: (s: string, a: Item, b: Item) => Valor) => (): Conta => {
      let a = menor();
      for (let s = sinal(...sinais); s; s = sinal(...sinais)) { anda(); const [x, y, qual] = [a, menor(), s]; a = () => faz(qual, x(), y()); }
      return a;
    };
    const base = (): Conta => {
      const x = peca as RegExpExecArray | null;
      if (!x) throw new NaoSei();
      const menos = sinal('-', '+');
      if (menos) { anda(); const v = base(); return () => (menos === '-' ? -num(v()) : num(v())); }
      if (sinal('(')) { anda(); const v = compara(); if (!sinal(')')) throw new NaoSei(); anda(); return porcento(v); }
      if (x[1] !== undefined) { anda(); const n = Number(x[1]); return porcento(() => n); }
      if (x[2] !== undefined) { anda(); const t = x[2].replaceAll('""', '"'); return () => t; }
      if (x[9] !== undefined) { anda(); return () => x[9] === 'TRUE'; }
      if (x[8] !== undefined) {
        const nome = x[8];
        const args: Conta[] = [];
        anda();
        if (sinal(')')) anda();
        else for (;;) { args.push(compara()); if (sinal(',')) { anda(); continue; } if (!sinal(')')) throw new NaoSei(); anda(); break; }
        return porcento(() => aplicar(nome, args));
      }
      if (x[4] === undefined) throw new NaoSei();
      const daAba = x[3] ? x[3].slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'") : aba;
      const [c1, l1, c2, l2] = [colunaDe(x[4]), Number(x[5]), colunaDe(x[6] ?? x[4]), Number(x[7] ?? x[5])];
      if ((Math.abs(c2 - c1) + 1) * (Math.abs(l2 - l1) + 1) > MAX_CELULAS / 4) throw new NaoSei();
      anda();
      return porcento(() => {
        const faixa: Valor[][] = [];
        for (let l = Math.min(l1, l2); l <= Math.max(l1, l2); l++) { const linha: Valor[] = []; for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) linha.push(celula(daAba, c, l)); faixa.push(linha); }
        return { faixa };
      });
    };
    const porcento = (v: Conta): Conta => { let r = v; while (sinal('%')) { anda(); const x = r; r = () => num(x()) / 100; } return r; };
    const eleva = fila(base, ['^'], (_, a, b) => certo(num(a) ** num(b)));
    const vezes = fila(eleva, ['*', '/'], (s, a, b) => certo(s === '*' ? num(a) * num(b) : num(a) / num(b)));
    const soma = fila(vezes, ['+', '-'], (s, a, b) => limpo(s === '+' ? num(a) + num(b) : num(a) - num(b)));
    const junta = fila(soma, ['&'], (_, a, b) => emTexto(um(a)) + emTexto(um(b)));
    const compara: () => Conta = fila(junta, ['=', '<>', '<', '>', '<=', '>='], (s, a, b) => {
      const o = compararValores(um(a), um(b));
      return s === '=' ? o === 0 : s === '<>' ? o !== 0 : s === '<' ? o < 0 : s === '>' ? o > 0 : s === '<=' ? o <= 0 : o >= 0;
    });
    anda();
    const v = compara();
    if (peca) throw new NaoSei();
    return v;
  };
  const conta = (formula: string, aba: string): Valor => um(ler(formula, aba)());

  const aplicar = (nome: string, args: Conta[]): Valor => {
    const arg = (i: number): Item => { const v = args[i]; if (!v) throw new NaoSei(); return v(); };
    if (nome === 'IFERROR') { try { return um(arg(0)); } catch (e) { if (e instanceof DeuErro) return um(arg(1)); throw e; } }
    if (nome === 'IF') return num(arg(0)) ? um(arg(1)) : args.length > 2 ? um(arg(2)) : false;
    const todos = args.map((v) => v());
    const numeros = (): number[] => todos.flatMap((v) => (ehFaixa(v) ? v.faixa.flat().filter((y) => typeof y === 'number') : [num(v)]));
    const total = (l: number[]): number => limpo(l.reduce((s, y) => s + y, 0));
    const media = (l: number[]): number => certo(limpo(total(l) / l.length));
    switch (nome) {
      case 'SUM': return total(numeros());
      case 'AVERAGE': return media(numeros());
      case 'MAX': return Math.max(...(numeros().length ? numeros() : [0]));
      case 'MIN': return Math.min(...(numeros().length ? numeros() : [0]));
      case 'COUNT': return numeros().length;
      case 'COUNTA': return todos.flatMap((v) => (ehFaixa(v) ? v.faixa.flat() : [v])).filter((y) => y !== null).length;
      case 'ROUND': { const f = 10 ** num(arg(1)); const n = num(arg(0)); return limpo((Math.sign(n) * Math.round(Math.abs(n) * f + 1e-9)) / f); }
      case 'ABS': return Math.abs(num(arg(0)));
      case 'SQRT': return certo(Math.sqrt(num(arg(0))));
      case 'INT': return Math.floor(num(arg(0)));
      case 'AND': return todos.every((v) => Boolean(num(v)));
      case 'OR': return todos.some((v) => Boolean(num(v)));
      case 'NOT': return !num(arg(0));
      case 'CONCATENATE': return todos.map((v) => emTexto(um(v))).join('');
      case 'COUNTIF': case 'SUMIF': case 'AVERAGEIF': {
        const olha = todos[0]!;
        const soma = args.length > 2 ? todos[2]! : olha;
        if (!ehFaixa(olha) || !ehFaixa(soma) || args.length < 2) throw new NaoSei();
        const serve = criterio(um(todos[1]!));
        const achados = olha.faixa.flatMap((l, i) => l.flatMap((v, k) => (serve(v) ? [soma.faixa[i]?.[k] ?? null] : [])));
        if (nome === 'COUNTIF') return achados.length;
        const l = achados.filter((v) => typeof v === 'number');
        return nome === 'SUMIF' ? total(l) : media(l);
      }
      default: throw new NaoSei();
    }
  };

  return (aba, c, l) => { try { return celula(aba, c, l); } catch (e) { if (e instanceof Error) return undefined; throw e; } };
}

/** 0,1 + 0,2 não pode aparecer como 0,30000000000000004. */
const limpo = (n: number): number => Number(n.toPrecision(14));
const emTexto = (v: Valor): string => (v === null ? '' : typeof v === 'boolean' ? (v ? 'VERDADEIRO' : 'FALSO') : typeof v === 'number' ? String(limpo(v)).replace('.', ',') : v);
function compararValores(a: Valor, b: Valor): number {
  const x = a === null ? (typeof b === 'string' ? '' : 0) : a;
  const y = b === null ? (typeof a === 'string' ? '' : 0) : b;
  if (typeof x === 'string' && typeof y === 'string') return x.toLowerCase().localeCompare(y.toLowerCase(), 'pt-BR');
  if (typeof x === 'string') return 1;
  if (typeof y === 'string') return -1;
  return Number(x) - Number(y);
}
function criterio(v: Valor): (x: Valor) => boolean {
  const m = typeof v === 'string' ? /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(v)! : null;
  const s = m?.[1] ?? '=';
  const cru = m ? m[2]! : v;
  const n = typeof cru === 'string' && cru.trim() !== '' && !Number.isNaN(Number(cru.replace(',', '.'))) ? Number(cru.replace(',', '.')) : cru;
  if (typeof n === 'string' && /[*?~]/.test(n)) throw new NaoSei();
  return (x) => {
    if (s === '=' || s === '<>') return (x !== null && typeof x === typeof n && compararValores(x, n) === 0) === (s === '=');
    if (typeof x !== typeof n || x === null) return false;
    const o = compararValores(x, n);
    return s === '<' ? o < 0 : s === '>' ? o > 0 : s === '<=' ? o <= 0 : o >= 0;
  };
}
