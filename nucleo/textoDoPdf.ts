import { type ItemDaLista, type Parte, type Trecho } from './marcas';

/** Um pedaço de texto de uma página, do jeito que o PDF guarda: só o desenho, sem dizer o que é título ou tabela. Em pontos, de cima para baixo. `y` é onde a letra apoia, `l` a largura e `a` o tamanho da letra. */
export interface PedacoDeTexto { t: string; x: number; y: number; l: number; a: number; n?: true; i?: true }
export interface PaginaDeTexto { largura: number; altura: number; pedacos: PedacoDeTexto[]; /** Uma imagem ocupa a folha, e o que está escrito nela só dá para ler olhando. */ foto?: true }
export const MAX_PEDACOS = 20_000;

/** Um texto como o leitor de PDF entrega. `m`: a posição e a inclinação dele na folha, contando de cima para baixo. */
export interface LetrasDoPdf { t: string; m: readonly number[]; l: number; n?: boolean; i?: boolean }
/** Uma folha escaneada ou salva deitada tem o texto de lado: ela volta a ficar em pé. Uma marca-d'água atravessada não é texto da página. */
export function endireitar(letras: readonly LetrasDoPdf[], largura: number, altura: number): PaginaDeTexto {
  const lidas = letras.flatMap((x) => {
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = x.m, graus = (Math.atan2(b, a) * 180) / Math.PI, lado = Math.round(graus / 90);
    return x.t.trim() && Math.abs(graus - lado * 90) <= 4 ? [{ ...x, a: Math.hypot(c, d), x: e, y: f, lado: (lado + 4) % 4 }] : [];
  });
  const quanto = [0, 0, 0, 0];
  for (const x of lidas) quanto[x.lado]! += x.t.length;
  const reto = quanto.indexOf(Math.max(...quanto)), deitada = reto % 2 === 1;
  const ps = lidas.map((p) => ({ ...p, x: [p.x, p.y, largura - p.x, altura - p.y][reto]!, y: [p.y, largura - p.x, altura - p.y, p.x][reto]!, virado: (p.lado - reto + 4) % 4 }));
  const retos = ps.filter((p) => !p.virado), de = Math.min(...retos.map((p) => p.x)), ate = Math.max(...retos.map((p) => p.x + p.l));
  const estilo = (p: LetrasDoPdf) => ({ ...(p.n ? { n: true as const } : {}), ...(p.i ? { i: true as const } : {}) });
  return { largura: deitada ? altura : largura, altura: deitada ? largura : altura, pedacos: ps.flatMap((p): PedacoDeTexto[] => {
    if (!p.virado) return [{ t: p.t, x: p.x, y: p.y, l: p.l, a: p.a, ...estilo(p) }];
    if (p.virado === 2) return [{ t: p.t, x: p.x - p.l, y: p.y, l: p.l, a: p.a, ...estilo(p) }];
    // O nome de uma coluna escrito em pé é da tabela. Um carimbo na beira da folha, não.
    const x = p.virado === 3 ? p.x - p.a : p.x;
    return x + p.a < de || x > ate ? [] : [{ t: p.t, x, y: p.virado === 3 ? p.y : p.y + p.l, l: p.a, a: p.a, ...estilo(p) }];
  }) };
}

/** O PDF veio da página, que leu um arquivo de fora: confere tudo. */
export function conferirTexto(v: unknown, paginas: number): PaginaDeTexto[] | null {
  if (!Array.isArray(v) || v.length > paginas) return null;
  const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e5 ? x : 0);
  return v.map((p) => {
    const o = Object(p) as Record<string, unknown>, l = Array.isArray(o.pedacos) ? o.pedacos.slice(0, MAX_PEDACOS) : [];
    return { ...(o.foto === true ? { foto: true as const } : {}), largura: n(o.largura) || 595, altura: n(o.altura) || 842, pedacos: l.flatMap((q): PedacoDeTexto[] => {
      const c = Object(q) as Record<string, unknown>, a = n(c.a), t = typeof c.t === 'string' ? limpo(c.t.slice(0, 2000)) : '';
      return t.trim() && a > 0.5 ? [{ t, x: n(c.x), y: n(c.y), l: Math.max(0, n(c.l)), a, ...(c.n === true ? { n: true as const } : {}), ...(c.i === true ? { i: true as const } : {}) }] : [];
    }) };
  });
}
// eslint-disable-next-line no-control-regex
const limpo = (t: string): string => t.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').replace(/[\t\n\u00a0\u2000-\u200a\u202f\u3000]/g, ' ');

const letrasDe = (l: readonly PedacoDeTexto[]): number => l.reduce((s, x) => s + (x.t.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0);
/** Quem digitaliza escreve "Digitalizado com..." na beirada, e quem assina carimba ali. Uma folha que só tem isso ainda precisa ser olhada. */
export function vazioNoMeio(p: PaginaDeTexto): boolean {
  return letrasDe(p.pedacos.filter((x) => x.y > p.altura * 0.1 && x.y < p.altura * 0.9 && x.x < p.largura * 0.93 && x.x + x.l > p.largura * 0.07)) < 12;
}
/** O texto que veio serve: não é uma foto, e as letras são letras. Algumas fontes só guardam o desenho. */
export function temTexto(p: PaginaDeTexto): boolean {
  const t = p.pedacos.map((x) => x.t).join('');
  return !p.foto && (t.match(/[\u{E000}-\u{F8FF}\uFFFD]/gu)?.length ?? 0) <= letrasDe(p.pedacos) * 0.3;
}
/** Sem ninguém para olhar a foto, ainda vale a pena entregar o que está escrito por cima dela. */
export const temAlgo = (p: PaginaDeTexto): boolean => letrasDe(p.pedacos) >= 60;

interface Corrida { texto: string; n: boolean; i: boolean }
/** Um pedaço de linha sem buraco grande no meio. Em uma tabela, é uma célula. */
interface Parcela { x: number; fim: number; y: number; a: number; corridas: Corrida[]; texto: string }
interface Linha { y: number; a: number; x: number; fim: number; parcelas: Parcela[] }

const meio = (l: readonly number[]): number => { const o = [...l].sort((a, b) => a - b); return o.length ? o[Math.floor((o.length - 1) / 2)]! : 0; };
const ELEVADOS: Readonly<Record<string, string>> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const maisUsado = (pesos: Map<number, number>): number => [...pesos].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;

/** Um espaço de três ou mais dentro do texto é uma coluna feita na barra de espaço. */
const abrirVaos = (p: PedacoDeTexto): PedacoDeTexto[] => {
  if (!/\S\s{3,}\S/.test(p.t)) return [p];
  return [...p.t.matchAll(/\S+(?:\s{1,2}\S+)*/g)].map((m) => ({ ...p, t: m[0], x: p.x + (p.l * m.index) / p.t.length, l: (p.l * m[0].length) / p.t.length }));
};

function lerParcelas(pagina: PaginaDeTexto): Parcela[] {
  const ps = pagina.pedacos.flatMap(abrirVaos).sort((a, b) => a.y - b.y || a.x - b.x), linhas: PedacoDeTexto[][] = [];
  let altura = 0, maior = 0;
  for (const p of ps) {
    const l = linhas.at(-1);
    if (l && p.y - altura <= 0.4 * Math.max(maior, p.a)) { l.push(p); if (p.a > maior) { maior = p.a; altura = p.y; } } else { linhas.push([p]); altura = p.y; maior = p.a; }
  }
  return linhas.flatMap((crua) => {
    const l: PedacoDeTexto[] = [];
    for (const p of crua.sort((a, b) => a.x - b.x || a.y - b.y)) {
      // A mesma palavra duas vezes no mesmo lugar é um negrito ou uma sombra feitos na mão.
      const igual = l.slice(-3).find((q) => q.t === p.t && Math.abs(q.x - p.x) < 0.15 * p.a && Math.abs(q.y - p.y) < 0.15 * p.a);
      if (igual) igual.n = true; else l.push({ ...p });
    }
    const vaos = l.slice(1).map((p, k) => p.x - l[k]!.x - l[k]!.l).filter((v, k) => v > 0.12 * l[k]!.a), a = Math.max(...l.map((p) => p.a));
    // Em uma linha esticada até a margem, todos os espaços são grandes do mesmo jeito.
    const esticada = vaos.length >= 4 && Math.max(...vaos) < 1.5 * a && Math.max(...vaos) < 1.7 * Math.min(...vaos), limite = esticada ? 1.6 : 0.85;
    const r: Parcela[] = [];
    for (const p of l) {
      const u = r.at(-1), vao = u ? p.x - u.fim : Infinity, solto = p.t.replace(/\s+$/, ''), fim = p.x + p.l * (solto.length / p.t.length);
      const perto = u && vao <= limite * Math.min(Math.max(p.a, 4), u.a);
      const elevado = perto && p.a < 0.8 * u.a && p.y < u.y - 0.15 * u.a && /^\s*\d{1,3}\s*$/.test(p.t);
      const texto = elevado ? [...p.t.trim()].map((c) => ELEVADOS[c]!).join('') : p.t;
      if (!perto) { r.push({ x: p.x, fim, y: p.y, a: p.a, corridas: [{ texto: texto.trimStart(), n: p.n === true, i: p.i === true }], texto: '' }); continue; }
      const c = u.corridas.at(-1)!, espaco = vao > 0.13 * p.a && !/\s$/.test(c.texto) && !/^\s/.test(texto) && !elevado ? ' ' : '';
      if (c.n === (p.n === true) && c.i === (p.i === true)) c.texto += espaco + texto; else { c.texto += espaco; u.corridas.push({ texto, n: p.n === true, i: p.i === true }); }
      if (p.a > u.a) { u.a = p.a; u.y = p.y; }
      u.fim = Math.max(u.fim, fim);
    }
    for (const u of r) { for (const c of u.corridas) c.texto = c.texto.replace(/ {2,}/g, ' ').replace(/(?:[.·…] ?){6,}/g, '.....').replace(/_{6,}/g, '____________________'); u.texto = u.corridas.map((c) => c.texto).join('').trim(); }
    return r.filter((u) => u.texto);
  });
}

function emLinhas(ps: readonly Parcela[]): Linha[] {
  const r: Linha[] = [];
  for (const p of [...ps].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const u = r.at(-1);
    if (u && p.y - u.y <= 0.4 * Math.max(u.a, p.a) && Math.max(u.a, p.a) < 1.3 * Math.min(u.a, p.a)) { u.parcelas.push(p); u.a = Math.max(u.a, p.a); u.x = Math.min(u.x, p.x); u.fim = Math.max(u.fim, p.fim); } else r.push({ y: p.y, a: p.a, x: p.x, fim: p.fim, parcelas: [p] });
  }
  for (const l of r) l.parcelas.sort((a, b) => a.x - b.x);
  return r;
}

/** Texto corrido, e não células: linhas compridas, quase todas cheias e uma logo embaixo da outra. */
function corre(l: readonly Parcela[]): boolean {
  const a = meio(l.map((p) => p.a)), grupos = new Map<number, Parcela[]>();
  for (const p of l) { const k = Math.round(p.x / (1.5 * a)); grupos.set(k, [...(grupos.get(k) ?? []), p]); }
  const g = [...grupos.values()].sort((x, y) => y.length - x.length)[0]!, larga = Math.max(...g.map((p) => p.fim - p.x)), passos = g.slice(1).map((p, k) => p.y - g[k]!.y).filter((d) => d > 0);
  return meio(g.map((p) => p.texto.length)) >= 18 && g.filter((p) => p.fim - p.x >= 0.6 * larga).length * 2 >= g.length && meio(passos) <= 1.75 * a;
}

/** As colunas de um artigo ou a barra do lado de um currículo, na ordem em que a pessoa lê. Uma tabela fica inteira. */
function emColunas(ps: readonly Parcela[], fundo = 0): Parcela[][] {
  if (ps.length < 6 || fundo > 4) return [[...ps]];
  const s = [...ps].sort((a, b) => a.y - b.y || a.x - b.x), de = Math.min(...s.map((p) => p.x)), larga = Math.max(...s.map((p) => p.fim)) - de, a = meio(s.map((p) => p.a));
  const inicios = new Map<number, number>();
  for (const p of s) { const k = Math.round(p.x / 2) * 2; if (k > de + 0.15 * larga && k < de + 0.85 * larga) inicios.set(k, (inicios.get(k) ?? 0) + 1); }
  let melhor: { nota: number; faixas: Array<{ de: number; ate: number; x: number }> } | null = null;
  for (const [k, vezes] of inicios) {
    if (vezes < 3) continue;
    const x = k - 2, faixas: Array<{ de: number; ate: number; x: number }> = [];
    let inicio = 0, nota = 0;
    for (let i = 0; i <= s.length; i++) {
      const livre = i < s.length && (s[i]!.fim < x - 0.5 * a || s[i]!.x >= x);
      // Um vão que atravessa a folha inteira separa dois assuntos: o que vem depois pode nem estar em colunas.
      if (livre && (i === inicio || s[i]!.y - s[i - 1]!.y < 2.6 * a)) continue;
      const aqui = s.slice(inicio, i), esq = aqui.filter((p) => p.fim < x), dir = aqui.filter((p) => p.x >= x);
      if (esq.length >= 3 && dir.length >= 3) {
        const casadas = (l: Parcela[], com: Parcela[]): number => l.filter((p) => com.some((q) => Math.abs(q.y - p.y) < 0.15 * a)).length / l.length, juntas = Math.max(casadas(esq, dir), casadas(dir, esq));
        if ((corre(esq) && corre(dir)) || (juntas < 0.5 && esq.length >= 4 && dir.length >= 4)) { faixas.push({ de: inicio, ate: i, x }); nota += aqui.length; }
      }
      inicio = livre ? i : i + 1;
    }
    if (nota && (!melhor || nota > melhor.nota)) melhor = { nota, faixas };
  }
  if (!melhor) return [s];
  const r: Parcela[][] = [];
  let i = 0;
  for (const f of melhor.faixas) {
    if (f.de > i) r.push(...emColunas(s.slice(i, f.de), fundo + 1));
    const aqui = s.slice(f.de, f.ate);
    r.push(...emColunas(aqui.filter((p) => p.fim < f.x), fundo + 1), ...emColunas(aqui.filter((p) => p.x >= f.x), fundo + 1));
    i = f.ate;
  }
  if (i < s.length) r.push(...emColunas(s.slice(i), fundo + 1));
  return r;
}

const molde = (t: string): string => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
const SO_NUMERO = /^[-–—|[(]*\s*(?:(?:p[áa]g(?:ina)?|page|folha|fl)\.?\s*(?:n[º°.]\s*)?)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s*(?:\/|de|of)\s*\d{1,4})?\s*[-–—|\])]*$/i;
const DIZ_PAGINA = /p[áa]g|page|folha|\bfl\b|\/|\bde\b|\bof\b/i;

/** O cabeçalho, o rodapé e o número da página voltam em todas as folhas, e no meio de um texto corrido só atrapalham. */
function tirarRepetidos(paginas: Array<{ p: PaginaDeTexto; parcelas: Parcela[] }>): string[] {
  const vezes = new Map<string, Set<number>>(), cada = paginas.map(({ p, parcelas }) => {
    const l = emLinhas(parcelas), cima = l.filter((x) => x.y < 0.13 * p.altura).slice(0, 4), baixo = l.filter((x) => x.y > 0.88 * p.altura).slice(-4);
    // O cabeçalho de uma tabela que continua também fica no alto de toda folha. Ele não sai.
    const daTabela = (x: Linha): boolean => { const k = l.indexOf(x), d = l[k + 1]; return x.parcelas.length > 1 && !!d && d.parcelas.length > 1 && d.y - x.y < 2.4 * x.a; };
    return [...cima.filter((x) => !daTabela(x)).map((x) => ({ x, onde: 'c' })), ...baixo.filter((x) => !daTabela(x)).map((x) => ({ x, onde: 'b' }))].map(({ x, onde }) => ({ x, texto: x.parcelas.map((q) => q.texto).join(' '), onde }));
  });
  for (const [k, l] of cada.entries()) for (const { texto, onde, x } of l) { const c = `${onde}${Math.round(x.y / 12)}${molde(texto)}`; vezes.set(c, (vezes.get(c) ?? new Set()).add(k)); }
  const fora = new Set<string>(), saiu: Array<{ y: number; a: number }> = [], ficam = paginas.map((x) => x.parcelas);
  for (const [k, l] of cada.entries()) {
    const tira = new Set<Parcela>();
    for (const { x, texto, onde } of l) {
      const volta = Math.max(...[-1, 0, 1].map((d) => vezes.get(`${onde}${Math.round(x.y / 12) + d}${molde(texto)}`)?.size ?? 0)), numero = SO_NUMERO.test(texto);
      // Em um livro, a página da esquerda tem um cabeçalho e a da direita, outro.
      if (paginas.length === 1) { if (onde === 'b' && /^\D{0,3}1\D{0,3}$/.test(texto) && numero) for (const p of x.parcelas) tira.add(p); } else if ((volta >= Math.max(2, Math.ceil(paginas.length * 0.3)) || (numero && (DIZ_PAGINA.test(texto) || volta > 1)))) { for (const p of x.parcelas) tira.add(p); if (!numero) { fora.add(texto.slice(0, 80)); if (onde === 'c') saiu.push({ y: x.y, a: x.a }); } }
    }
    if (tira.size) ficam[k] = paginas[k]!.parcelas.filter((p) => !tira.has(p));
  }
  // Se o que volta é boa parte do documento, ele é o documento: um modelo preenchido, um cartão por folha.
  const letras = (l: ReadonlyArray<readonly Parcela[]>): number => l.reduce((s, ps) => s + ps.reduce((n, p) => n + p.texto.length, 0), 0);
  if (letras(ficam) < 0.7 * letras(paginas.map((x) => x.parcelas))) return [];
  for (const [k, l] of ficam.entries()) paginas[k]!.parcelas = l;
  // Em um livro, o nome do capítulo muda, e o lugar dele não.
  const lugares = saiu.filter((s) => saiu.filter((q) => Math.abs(q.y - s.y) < 2 && Math.abs(q.a - s.a) < 0.3).length * 2 >= paginas.length);
  for (const [k, { parcelas }] of paginas.entries()) {
    const l = emLinhas(parcelas), x = l[0], d = l[1];
    if (!x || !d || d.y - x.y < 1.8 * x.a || !lugares.some((s) => Math.abs(s.y - x.y) < 2 && Math.abs(s.a - x.a) < 0.3)) continue;
    fora.add(x.parcelas.map((p) => p.texto).join(' ').slice(0, 80));
    paginas[k]!.parcelas = parcelas.filter((p) => !x.parcelas.includes(p));
  }
  return [...fora];
}

const CAIXA = /^[☐☑☒✅]/u;
const PONTO = /^([☐☑☒✅•◦▪▫‣⁃∙●○■□◆◇➢➤➔✓✔❖\u{E000}-\u{F8FF}]|[-–*·](?=\s|$)|o(?=\s*$))\s*/u;
const NUMERO = /^(\d{1,3})[.)](?:\s+|$)/;
const OUTRO_COMECO = /^(?:_{4,}|\d{1,3}(?:\.\d{1,3})+\.?\s|\(?[a-zA-Z]{1,2}\)\s|[IVXLC]{1,6}\s?[-–.)]\s|§|art(?:igo)?\.?\s*\d|cl[áa]usula\s|par[áa]grafo\s)/i;
const ACABOU = /[.!?:;…]["”')\]]*$/;
/** Nestas o traço é da palavra, e não da divisão da linha. */
const FICA_O_TRACO = /^(?:se|me|te|nos|vos|lhes?|l[oa]s?|n[oa]s?|[oa]s?|feiras?|m[oó]r|mirim|gu?a[cç]u)(?![\p{L}])/iu, COMPOSTA = /(?:^|[\s(])(?:segunda|ter[çc]a|quarta|quinta|sexta|ex|vice|p[óo]s|pr[ée]|pr[óo]|rec[ée]m|bem|mal|n[ãa]o|guarda|arco|m[ãa]e|porta|auto|anti|micro|sub|super|inter|co)-$/i;

/** O texto de uma parcela sem o sinal da lista. */
function semComeco(cs: readonly Corrida[], letras: number): Corrida[] {
  let falta = letras;
  const r: Corrida[] = [];
  for (const c of cs) { if (falta >= c.texto.length) { falta -= c.texto.length; continue; } const texto = c.texto.slice(falta); falta = 0; r.push({ ...c, texto: r.length ? texto : texto.trimStart() }); }
  return r;
}
const juntarCorridas = (l: readonly Parcela[], com = ' '): Corrida[] => l.flatMap((p, k) => (k ? [{ texto: com, n: false, i: false }, ...p.corridas] : p.corridas));

function emTrechos(cs: readonly Corrida[], semNegrito = false): Trecho[] {
  const l: Corrida[] = [];
  for (const c of cs) {
    const n = c.n && !semNegrito, so = !c.texto.trim(), u = l.at(-1);
    if (u && ((u.n === n && u.i === c.i) || so)) u.texto += c.texto; else l.push({ texto: c.texto, n, i: c.i });
  }
  const r: Trecho[] = [], por = (texto: string): void => { if (!texto) return; const u = r.at(-1); if (u?.tipo === 'texto') u.texto += texto; else r.push({ tipo: 'texto', texto }); };
  for (const [k, c] of l.entries()) {
    const t = k === 0 ? c.texto.trimStart() : c.texto, nu = k === l.length - 1 ? t.trimEnd() : t;
    if ((!c.n && !c.i) || !/[\p{L}\p{N}]/u.test(nu)) { por(nu); continue; }
    const [, antes, dentro, depois] = /^(\s*)([\s\S]*?)(\s*)$/.exec(nu)!;
    por(antes!);
    const texto: Trecho = { tipo: 'texto', texto: dentro! }, i: Trecho = c.i ? { tipo: 'inclinado', dentro: [texto] } : texto;
    r.push(c.n ? { tipo: 'forte', dentro: [i] } : i);
    por(depois!);
  }
  return r;
}

/** O que já foi lido, com o que ainda falta decidir: o título depende do tamanho das letras do documento inteiro. */
type Bloco = { tipo: 'texto'; corridas: Corrida[]; a: number; /** Negrito, curto e no meio da folha. */ centrado: boolean } | { tipo: 'item'; ponto: boolean; feito?: boolean; numero: number; /** Como ele está escrito: "1." ou "1)". */ marca: string; x: number; corridas: Corrida[]; a: number } | { tipo: 'tabela'; linhas: Corrida[][][]; xs: number[] } | { tipo: 'pronto'; partes: Parte[] };

const escrito = (cs: readonly Corrida[]): string => cs.map((c) => c.texto).join('');
/** Emenda a linha seguinte. A palavra cortada no fim da linha volta a ser uma só. */
function emendar(cs: Corrida[], mais: readonly Corrida[], com = ' '): void {
  const u = cs.at(-1)!, antes = escrito(cs).trimEnd(), depois = escrito(mais).trimStart();
  u.texto = u.texto.trimEnd();
  const macio = antes.endsWith('\u00ad'), cortada = macio || (/\p{L}-$/u.test(antes) && /^\p{Ll}/u.test(depois));
  if (com === ' ' && cortada) { if (macio || !(FICA_O_TRACO.test(depois) || COMPOSTA.test(antes))) u.texto = u.texto.slice(0, -1); } else u.texto += com;
  cs.push(...mais.map((c, k) => (k ? { ...c } : { ...c, texto: c.texto.trimStart() })));
}

/** As células pelo lugar delas: onde nenhuma linha escreve é a divisa entre duas colunas. Nulo quando não é uma tabela. */
function acharTabela(ls: readonly Linha[], i: number): { ate: number; bloco: Extract<Bloco, { tipo: 'tabela' }> } | null {
  const celulas = (l: Linha): boolean => l.parcelas.length > 1 && !comecoDeItem(l);
  if (!celulas(ls[i]!)) return null;
  let j = i;
  while (j + 1 < ls.length) {
    const [u, l] = [ls[j]!, ls[j + 1]!], passo = l.y - u.y;
    if (Math.max(l.a, u.a) > 1.3 * Math.min(l.a, u.a)) break;
    if (celulas(l) ? passo > 4.5 * l.a : passo > 1.5 * l.a) break;
    j++;
  }
  // Um vão bem maior do que os outros separa a tabela do que está em volta.
  const passos = ls.slice(i + 1, j + 1).map((l, k) => l.y - ls[i + k]!.y), comum = [...passos].sort((p, q) => p - q)[Math.floor(passos.length * 0.75)] ?? 0, salto = passos.findIndex((p) => p > 1.55 * Math.max(comum, 1.25 * ls[i]!.a));
  if (salto >= 0) j = i + salto;
  while (j > i && !celulas(ls[j]!) && ls[j]!.y - ls[j - 1]!.y > 1.5 * ls[j]!.a) j--;
  let aqui = ls.slice(i, j + 1);
  const cheias = aqui.filter(celulas);
  if (cheias.length < 2) return null;
  const a = meio(aqui.map((l) => l.a)), pontas = cheias.flatMap((l) => l.parcelas.flatMap((p) => [[p.x, 1], [p.fim, -1]] as const)).sort((p, q) => p[0] - q[0] || q[1] - p[1]), sobra = Math.floor(cheias.length * 0.1);
  const colunas: Array<[number, number]> = [];
  let conta = 0;
  for (const [x, d] of pontas) {
    const antes = conta;
    conta += d;
    if (antes <= sobra && conta > sobra) { const u = colunas.at(-1); if (u && x - u[1] < 0.5 * a) continue; colunas.push([x, x]); } else if (antes > sobra && conta <= sobra) colunas.at(-1)![1] = x;
  }
  if (colunas.length < 2 || colunas.length > 30) return null;
  const qual = (p: Parcela): number => { let m = 0, n = -Infinity; for (const [k, [de, ate]] of colunas.entries()) { const v = Math.min(p.fim, ate) - Math.max(p.x, de); if (v > n) { n = v; m = k; } } return m; };
  const atravessa = (p: Parcela): boolean => colunas.filter(([de, ate]) => Math.min(p.fim, ate) - Math.max(p.x, de) > Math.min(1.5 * a, 0.5 * (ate - de))).length > 1;
  // Uma frase que passa por cima das colunas já não é da tabela.
  const fora = aqui.findIndex((l, k) => k > 0 && l.parcelas.length === 1 && atravessa(l.parcelas[0]!));
  if (fora > 0) { aqui = aqui.slice(0, fora); j = i + fora - 1; if (aqui.filter(celulas).length < 2) return null; }
  const cruas = aqui.map((l) => { const c: Parcela[][] = colunas.map(() => []); for (const p of l.parcelas) c[qual(p)]!.push(p); return { y: l.y, a: l.a, c, tem: c.filter((x) => x.length).length }; });
  const passoCheio = meio(cruas.slice(1).flatMap((l, k) => (l.c[0]!.length && cruas[k]!.c[0]!.length ? [l.y - cruas[k]!.y] : []))) || Infinity;
  const grupos: Array<typeof cruas> = [], cabeAte = colunas.map(([, ate], k) => (colunas[k + 1] ? colunas[k + 1]![0] - 0.7 * a : ate));
  /** A célula de cima encheu, e a palavra seguinte não cabia mais nela. */
  const encheu = (g: typeof cruas, l: (typeof cruas)[number]): boolean => l.c.every((c, k) => {
    if (!c.length) return true;
    const cima = g.findLast((q) => q.c[k]!.length)?.c[k]!.at(-1), p = c[0]!, letras = p.texto.search(/\s/);
    return cima !== undefined && cima.fim + (0.25 * a) + ((p.fim - p.x) * (letras < 0 ? p.texto.length : letras)) / p.texto.length > cabeAte[k]!;
  });
  for (const [k, l] of cruas.entries()) {
    const u = cruas[k - 1], g = grupos.at(-1), passo = u ? l.y - u.y : Infinity, depois = cruas[k + 1] ? cruas[k + 1]!.y - l.y : Infinity;
    const falta = !l.c[0]!.length || l.tem * 2 < colunas.length || (g !== undefined && l.tem < g[0]!.tem);
    const continua = g && u && (passo < 0.9 * l.a || (passo <= 1.45 * l.a && falta && (passo < 0.85 * passoCheio || encheu(g, l)) && !(passo > 1.3 * depois)) || (!u.c[0]!.length && !g.some((q) => q.c[0]!.length) && g.length < 4 && passo <= 1.45 * l.a && l.c[0]!.length && g[0] !== cruas[0] && passo < 0.85 * passoCheio));
    if (continua) g.push(l); else grupos.push([l]);
  }
  if (grupos.length < 2) return null;
  const linhas = grupos.map((g) => colunas.map((_, k) => { const cs: Corrida[] = []; for (const l of g) { const mais = juntarCorridas(l.c[k]!); if (!mais.length) continue; if (cs.length) emendar(cs, mais); else cs.push(...mais.map((c) => ({ ...c }))); } return cs; }));
  return { ate: j, bloco: { tipo: 'tabela', linhas, xs: colunas.map((c) => c[0]) } };
}

interface Comeco { ponto: boolean; feito?: boolean; numero: number; /** Como ele está escrito: "1." ou "1)". */ marca: string; x: number; /** Onde começa o texto dele. */ xTexto: number; corridas: Corrida[] }
function comecoDeItem(l: Linha): Comeco | null {
  const p = l.parcelas[0]!, sinal = PONTO.exec(p.texto), num = sinal ? null : NUMERO.exec(p.texto), m = sinal ?? num;
  if (!m || l.parcelas.length > 2) return null;
  const sozinho = m[0].length >= p.texto.length, resto = sozinho ? l.parcelas.slice(1) : l.parcelas;
  if (!resto.length || (!sozinho && l.parcelas.length > 1) || (sozinho && resto[0]!.x - p.fim > 5 * l.a)) return null;
  const corridas = sozinho ? juntarCorridas(resto) : semComeco(p.corridas, m[0].length);
  return corridas.length ? { ponto: sinal !== null, ...(CAIXA.test(p.texto) ? { feito: !p.texto.startsWith('☐') } : {}), numero: num ? Number(num[1]) : 0, marca: m[0].trim(), x: p.x, xTexto: sozinho ? resto[0]!.x : p.x + ((p.fim - p.x) * m[0].length) / p.texto.length, corridas } : null;
}

function emBlocos(ls: readonly Linha[], entre: number): Bloco[] {
  const r: Bloco[] = [], direita = Math.max(...ls.map((l) => l.fim)), esquerda = Math.min(...ls.map((l) => l.x));
  // Em uma coluna bem estreita, como a de um currículo, cada linha costuma ser uma coisa.
  const estreita = meio(ls.map((l) => l.parcelas.reduce((s, p) => s + p.texto.length, 0))) < 22;
  let primeira: Linha | null = null, item: Comeco | null = null;
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!, t = acharTabela(ls, i);
    if (t) { r.push(t.bloco); i = t.ate; primeira = item = null; continue; }
    const c = comecoDeItem(l), u = r.at(-1), antes = ls[i - 1], texto = l.parcelas.map((p) => p.texto).join(' '), corridas = juntarCorridas(l.parcelas, '\t');
    if (c) { r.push({ tipo: 'item', ponto: c.ponto, ...(c.feito === undefined ? {} : { feito: c.feito }), numero: c.numero, marca: c.marca, x: c.x, corridas: c.corridas.map((k) => ({ ...k })), a: l.a }); primeira = l; item = c; continue; }
    if (u && (u.tipo === 'texto' || u.tipo === 'item') && antes && primeira) {
      const passo = l.y - antes.y, folga = passo > Math.max(entre, 1.05) * 1.3 * Math.max(l.a, antes.a), mesmo = Math.abs(l.a - antes.a) <= 0.08 * antes.a, negritos = (x: readonly Corrida[]): boolean => x.every((k) => k.n || !k.texto.trim());
      const centro = Math.abs(l.x + l.fim - antes.x - antes.fim) < 1.2 * l.a && Math.abs(l.x - antes.x) > 0.5 * l.a && l.x > esquerda + l.a && l.fim < direita - 0.5 * l.a;
      const margem = item ? item.xTexto : ls[i - 2] && primeira !== antes ? antes.x : null, entrou = margem !== null && l.x > margem + 0.8 * l.a && !centro, saiu = l.x < antes.x - (primeira === antes ? 5 : 0.8) * l.a && !centro;
      const palavra = (texto.search(/\s/) < 0 ? texto.length : texto.search(/\s/)) * ((l.fim - l.x) / Math.max(1, texto.length)), cabia = antes.fim + palavra + 0.3 * l.a < direita - 0.6 * l.a;
      const deFora = item !== null && l.x < item.x + 0.4 * l.a && cabia;
      if (passo > 0 && !folga && mesmo && !entrou && !saiu && !deFora && !OUTRO_COMECO.test(texto) && negritos(antes.parcelas.flatMap((p) => p.corridas)) === negritos(corridas)) {
        const fechou = ACABOU.test(escrito(u.corridas)), maiuscula = /^[\p{Lu}\p{N}"“(]/u.test(texto), titulo = l.a > 1.12 * meio(ls.map((x) => x.a));
        if (!(cabia || (estreita && maiuscula)) || (!maiuscula && !fechou) || titulo) { emendar(u.corridas, corridas); continue; }
        if (!fechou && u.tipo === 'texto') { emendar(u.corridas, corridas, '\n'); continue; }
      } else if (passo > 0 && !folga && mesmo && !entrou && !saiu && !deFora && !OUTRO_COMECO.test(texto) && !cabia && !ACABOU.test(escrito(u.corridas))) { emendar(u.corridas, corridas); continue; }
    }
    r.push({ tipo: 'texto', corridas: corridas.map((k) => ({ ...k })), a: l.a, centrado: Math.abs(l.x + l.fim - esquerda - direita) < 2 * l.a && l.x > esquerda + 2 * l.a && corridas.every((k) => k.n || !k.texto.trim()) });
    primeira = l; item = null;
  }
  return r;
}

const NUMERICA = /^(?:R\$|US\$|€|£)?\s?-?\(?[\d.,/:%\s-]+\)?\s?(?:%|[CD])?$/;
/** A primeira linha é o nome das colunas, ou já é dado? */
function semNomes(l: readonly Corrida[][][]): boolean {
  const [a, ...resto] = l as [Corrida[][], ...Corrida[][][]], forte = (x: readonly Corrida[][]): boolean => x.every((c) => !escrito(c).trim() || c.every((k) => k.n || !k.texto.trim()));
  if (forte(a) && !resto.every(forte)) return false;
  return a.length === 2 || a.some((c, k) => NUMERICA.test(escrito(c).trim()) && escrito(c).trim() !== '' && resto.filter((x) => NUMERICA.test(escrito(x[k]!).trim())).length * 2 >= resto.length) || a.filter((c) => escrito(c).trim()).length * 2 < a.length;
}

export interface TextoDoPdf { partes: Parte[]; /** O cabeçalho e o rodapé que saíram. */ repetidos: string[] }
/** As páginas viram um texto só, com títulos, parágrafos, listas e tabelas. Uma página que já vem pronta, lida de uma foto, entra no lugar dela. */
export function montarTexto(paginas: ReadonlyArray<PaginaDeTexto | Parte[]>): TextoDoPdf {
  const lidas = paginas.map((p) => (Array.isArray(p) ? null : { p, parcelas: lerParcelas(p) })), repetidos = tirarRepetidos(lidas.filter((x) => x !== null));
  const faixas = lidas.map((x) => (x ? emColunas(x.parcelas).map(emLinhas).filter((l) => l.length) : null));
  const tamanhos = new Map<number, number>(), passos = new Map<number, number>();
  for (const l of faixas.flatMap((f) => f ?? [])) for (const [k, x] of l.entries()) {
    const a = Math.round(x.a * 2) / 2, letras = x.parcelas.reduce((s, p) => s + p.texto.length, 0), d = k ? (x.y - l[k - 1]!.y) / x.a : 0;
    tamanhos.set(a, (tamanhos.get(a) ?? 0) + letras);
    if (d > 0.9 && d < 2.6 && x.parcelas.length === 1 && l[k - 1]!.parcelas.length === 1 && Math.abs(l[k - 1]!.a - x.a) < 0.5) { const p = Math.round(d * 20) / 20; passos.set(p, (passos.get(p) ?? 0) + 1); }
  }
  const corpo = maisUsado(tamanhos), entre = (passos.size ? maisUsado(passos) : 0) || 1.25, blocos: Bloco[] = [];
  for (const [k, f] of faixas.entries()) {
    if (!f) { blocos.push({ tipo: 'pronto', partes: paginas[k] as Parte[] }); continue; }
    for (const l of f) for (const [q, b] of emBlocos(l, entre).entries()) {
      const u = blocos.at(-1);
      // A frase que continua na coluna ou na folha seguinte.
      if (q === 0 && b.tipo === 'texto' && (u?.tipo === 'texto' || u?.tipo === 'item') && Math.abs(u.a - b.a) < 0.6 && !ACABOU.test(escrito(u.corridas).trimEnd()) && /^["“(]?\p{Ll}/u.test(escrito(b.corridas))) { emendar(u.corridas, b.corridas); continue; }
      // A tabela que continua: o nome das colunas, quando vem de novo, não entra duas vezes.
      if (q === 0 && b.tipo === 'tabela' && u?.tipo === 'tabela' && u.xs.length === b.xs.length && u.xs.every((x, n) => Math.abs(x - b.xs[n]!) < 3 * corpo)) { const nomes = (x: Corrida[][]): string => x.map(escrito).join('|'); u.linhas.push(...(nomes(b.linhas[0]!) === nomes(u.linhas[0]!) ? b.linhas.slice(1) : b.linhas)); continue; }
      blocos.push(b);
    }
  }
  const grandes: number[] = [];
  const ehTitulo = (b: Bloco): boolean => (b.tipo === 'texto' || (b.tipo === 'item' && !b.ponto)) && b.a >= 1.15 * corpo && escrito(b.corridas).length <= 250 && /\p{L}/u.test(escrito(b.corridas));
  // "CAPÍTULO I" no meio da folha é um título, mesmo com a letra do tamanho das outras.
  const ehCentro = (b: Bloco): boolean => b.tipo === 'texto' && b.centrado && escrito(b.corridas).length <= 120 && /\p{L}{3}/u.test(escrito(b.corridas)) && !/[.:;,]\s*$/.test(escrito(b.corridas));
  for (const b of blocos) if ('a' in b && ehTitulo(b) && !grandes.some((g) => Math.abs(g - b.a) <= 0.06 * g)) grandes.push(b.a);
  grandes.sort((x, y) => y - x);
  const partes: Parte[] = [];
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i]!;
    if (b.tipo === 'pronto') { partes.push(...b.partes); continue; }
    if (b.tipo === 'tabela') { const sem = semNomes(b.linhas), [cabeca, ...linhas] = b.linhas.map((l, k) => l.map((c) => emTrechos(c, !k && !sem))) as [Trecho[][], ...Trecho[][][]]; partes.push({ tipo: 'tabela', cabeca, linhas, ...(sem ? { semNomes: true as const } : {}) }); continue; }
    const comNumero = (x: Extract<Bloco, { tipo: 'item' }>): Corrida[] => [{ texto: `${x.marca} `, n: x.corridas[0]!.n, i: false }, ...x.corridas];
    if (ehTitulo(b) || ehCentro(b)) { const cs = b.tipo === 'item' ? comNumero(b) : b.corridas, qual = grandes.findIndex((g) => Math.abs(g - b.a) <= 0.06 * g); partes.push({ tipo: 'titulo', nivel: Math.min(4, (qual < 0 ? grandes.length : qual) + 1), trechos: emTrechos(cs, true) }); continue; }
    if (b.tipo === 'texto') { partes.push({ tipo: 'paragrafo', trechos: emTrechos(b.corridas) }); continue; }
    const itens: Array<Extract<Bloco, { tipo: 'item' }>> = [b], pilha = [b.x], niveis = [0], conta = [b.numero];
    for (let j = i + 1; j < blocos.length; j++) {
      const c = blocos[j]!;
      if (c.tipo !== 'item' || ehTitulo(c)) break;
      let q = pilha.length - 1;
      while (q > 0 && c.x < pilha[q]! - 0.5 * c.a) q--;
      const fundo = c.x > pilha[q]! + 0.8 * c.a && q < 5;
      if (fundo) q++;
      // "1, 2, 3" é uma lista. "4, 7, 2026" são parágrafos que começam com um número.
      if (!c.ponto && c.numero !== (fundo ? 1 : (conta[q] ?? 0) + 1)) break;
      if (q === 0 && c.ponto !== b.ponto) break;
      if (fundo) pilha[q] = c.x;
      pilha.length = q + 1; conta.length = q + 1; conta[q] = c.numero;
      itens.push(c); niveis.push(q);
    }
    if (!b.ponto && itens.length < 2) { partes.push({ tipo: 'paragrafo', trechos: emTrechos(comNumero(b)) }); continue; }
    partes.push({ tipo: 'lista', itens: itens.map((x, k): ItemDaLista => ({ nivel: niveis[k]!, ...(x.ponto ? {} : { numero: x.numero }), ...(x.feito === undefined ? {} : { feito: x.feito }), trechos: emTrechos(x.corridas) })) });
    i += itens.length - 1;
  }
  return { partes: partes.filter((p) => !('trechos' in p) || p.trechos.length), repetidos };
}

const escritos = (ts: readonly Trecho[], com: (tipo: string, t: string) => string): string => ts.map((t) => ('texto' in t ? com(t.tipo, t.texto) : t.tipo === 'link' && com('link', '') ? `[${escritos(t.dentro, com)}](${t.endereco})` : com(t.tipo, escritos(t.dentro, com)))).join('');
const SINAIS: Readonly<Record<string, string>> = { forte: '**', inclinado: '*', riscado: '~~', codigo: '`' };
/** Em Markdown, para quem vai abrir em outro programa ou para a IA. */
export function emMarkdown(ps: readonly Parte[]): string {
  // Um sinal que já estava no original não pode virar negrito, risco nem etiqueta.
  const letras = (x: string): string => x.replace(/(?<![\p{L}\p{N}*_])(?=[*_]+[^\s*_])|^(?=_{3,}$)|(?=<[a-z/!])/giu, '\\');
  const t = (ts: readonly Trecho[]): string => escritos(ts, (tipo, x) => (tipo === 'link' ? '-' : SINAIS[tipo] ? `${SINAIS[tipo]}${x}${SINAIS[tipo]}` : tipo === 'texto' ? letras(x) : x)), celula = (ts: readonly Trecho[]): string => t(ts).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  return ps.map((p): string => {
    switch (p.tipo) {
      case 'titulo': return `${'#'.repeat(p.nivel)} ${t(p.trechos).replace(/\s*\n\s*/g, ' ')}`;
      case 'paragrafo': return t(p.trechos).replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/gm, (_, a: string, s: string) => (/^\d/.test(s) ? `${a}${s.slice(0, -1)}\\${s.at(-1)!}` : `${a}\\${s}`)).replace(/(?<!\s)\n/g, '  \n');
      case 'citacao': return t(p.trechos).replace(/^/gm, '> ');
      case 'codigo': return `\`\`\`\n${p.texto}\n\`\`\``;
      case 'linha': return '---';
      case 'lista': return p.itens.map((i) => `${'   '.repeat(i.nivel)}${i.feito === undefined ? (i.numero === undefined ? '-' : `${i.numero}.`) : `- [${i.feito ? 'x' : ' '}]`} ${t(i.trechos).replace(/\s*\n\s*/g, ' ')}`).join('\n');
      case 'tabela': return [`| ${p.cabeca.map(celula).join(' | ')} |`, `|${p.cabeca.map(() => ' --- ').join('|')}|`, ...p.linhas.map((l) => `| ${l.map(celula).join(' | ')} |`)].join('\n');
    }
  }).join('\n\n') + '\n';
}
/** Sem marca nenhuma, para o Bloco de Notas. */
export function emTextoPuro(ps: readonly Parte[]): string {
  const t = (ts: readonly Trecho[]): string => escritos(ts, (tipo, x) => (tipo === 'link' ? '' : x));
  return ps.map((p): string => {
    switch (p.tipo) {
      case 'codigo': return p.texto;
      case 'linha': return '';
      case 'lista': return p.itens.map((i) => `${'  '.repeat(i.nivel)}${i.feito === undefined ? (i.numero === undefined ? '-' : `${i.numero}.`) : i.feito ? '[x]' : '[ ]'} ${t(i.trechos)}`).join('\n');
      case 'tabela': return [p.cabeca, ...p.linhas].map((l) => l.map((c) => t(c).replace(/\s*\n\s*/g, ' ')).join('\t')).join('\n');
      default: return t(p.trechos);
    }
  }).filter((x) => x.trim()).join('\n\n') + '\n';
}
