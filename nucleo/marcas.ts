import { linguaDe } from './cores';
import { diagramaDaCerca } from './diagrama';

/** O Markdown que as IAs usam nas respostas, em pedaços para a tela desenhar. Nada vira HTML: o que não é reconhecido continua texto. */
export type Trecho =
  | { tipo: 'texto' | 'codigo'; texto: string }
  | { tipo: 'forte' | 'inclinado' | 'riscado'; dentro: Trecho[] }
  | { tipo: 'link'; endereco: string; dentro: Trecho[] };
export interface ItemDaLista { nivel: number; /** O número escrito, quando a lista é numerada. */ numero?: number; /** De uma lista de conferir. */ feito?: boolean; trechos: Trecho[] }
export type Parte =
  | { tipo: 'paragrafo' | 'citacao'; trechos: Trecho[] }
  | { tipo: 'titulo'; nivel: number; trechos: Trecho[] }
  | { tipo: 'codigo'; texto: string; /** Só quando dá para colorir. */ lingua?: string; /** O texto em Mermaid que dá para desenhar. */ diagrama?: string; /** Um diagrama que ainda está chegando. */ chegando?: true }
  | { tipo: 'lista'; itens: ItemDaLista[] }
  | { tipo: 'tabela'; cabeca: Trecho[][]; linhas: Trecho[][][]; /** A primeira linha já é dado, e não o nome das colunas. */ semNomes?: true }
  | { tipo: 'linha' };

const ANTES = `(?<=^|[\\s(\\["'“])`;
const DEPOIS = `(?=$|[\\s)\\]"'”]|[.,;:!?…](?:\\s|$))`;
/** Na ordem: código, link, endereço solto, negrito, negrito com sublinhado, riscado e os dois inclinados. Nome de arquivo e conta com asterisco ficam como estão. */
const MARCAS = new RegExp([
  '(`+)(?!`)([\\s\\S]*?[^`])\\1(?!`)',
  '!?\\[([^\\]\\n]{0,300})\\]\\((https?:\\/\\/[^\\s()<>]+(?:\\([^\\s()]*\\)[^\\s()<>]*)?)(?: "[^"\\n]*")?\\)',
  '(https?:\\/\\/[^\\s<>"\'`|]+)',
  '\\*\\*(?=\\S)([\\s\\S]*?\\S)\\*\\*',
  `${ANTES}__(?=[^\\s_])([^\\n]*?\\S)__${DEPOIS}`,
  '~~(?=\\S)([^\\n]*?\\S)~~',
  `${ANTES}\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*${DEPOIS}`,
  `${ANTES}_(?=[^\\s_])([^_\\n]*?[^\\s_])_${DEPOIS}`,
].join('|'), 'gm');

/** O parêntese de um endereço, como os da Wikipédia, fecharia o link antes da hora. */
export const noLink = (endereco: string): string => endereco.replace(/\(/g, '%28').replace(/\)/g, '%29');

function seguro(endereco: string): string | null {
  try { const u = new URL(endereco); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}

/** Alguns modelos escrevem "R\\$ 50". Dentro de código a barra fica: em várias linguagens ela é necessária. */
const DINHEIRO = /(?<=\b(?:R|US))\\+(?=\$)/g;

export function trechos(texto: string, fundo = 0): Trecho[] {
  const saida: Trecho[] = [];
  const por = (cru: string): void => {
    const t = cru.replace(DINHEIRO, '');
    if (!t) return;
    const antes = saida.at(-1);
    if (antes?.tipo === 'texto') antes.texto += t; else saida.push({ tipo: 'texto', texto: t });
  };
  let fim = 0;
  if (fundo < 4) for (const m of texto.matchAll(MARCAS)) {
    por(texto.slice(fim, m.index));
    fim = m.index + m[0].length;
    const dentro = (t: string): Trecho[] => trechos(t, fundo + 1);
    if (m[2] !== undefined) saida.push({ tipo: 'codigo', texto: m[2].replace(/^ (.*\S.*) $/s, '$1') });
    else if (m[3] !== undefined) { const e = seguro(m[4]!); if (e) saida.push({ tipo: 'link', endereco: e, dentro: m[3].trim() ? dentro(m[3]) : [{ tipo: 'texto', texto: m[4]! }] }); else por(m[0]); }
    else if (m[5] !== undefined) {
      // O ponto no fim é da frase, não do endereço. O parêntese só fica se abriu lá dentro.
      let e = m[5].replace(/[.,;:!?*_~]+$/, '');
      while (e.endsWith(')') && e.split('(').length < e.split(')').length) e = e.slice(0, -1).replace(/[.,;:!?*_~]+$/, '');
      const certo = seguro(e);
      if (certo) saida.push({ tipo: 'link', endereco: certo, dentro: [{ tipo: 'texto', texto: e }] }); else por(e);
      por(m[5].slice(e.length));
    } else if (m[6] !== undefined || m[7] !== undefined) saida.push({ tipo: 'forte', dentro: dentro((m[6] ?? m[7])!) });
    else if (m[8] !== undefined) saida.push({ tipo: 'riscado', dentro: dentro(m[8]) });
    else saida.push({ tipo: 'inclinado', dentro: dentro((m[9] ?? m[10])!) });
  }
  por(texto.slice(fim));
  return saida;
}

const ITEM = /^(\s*)(?:([-*+•])|(\d{1,4})[.)])\s+(?:\[([ xX])\]\s+)?(\S.*)$/;
const TITULO = /^\s{0,3}(#{1,6})\s+(\S.*?)\s*#*$/;
const LINHA = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const DIVISA = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const CERCA = /^\s*(```+|~~~+)/;

const celulas = (l: string): string[] => l.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));

export function partes(texto: string): Parte[] {
  // Três crases no meio da linha também abrem um bloco: os modelos pequenos escrevem assim.
  const linhas = texto.replace(/\r\n?/g, '\n').replace(/([^\s`])[ \t]*```(?=[^`\n]*(?:\n|```))/g, '$1\n```').split('\n');
  const saida: Parte[] = [];
  let solto: string[] = [];
  const fechar = (): void => { const t = solto.join('\n').trim(); if (t) saida.push({ tipo: 'paragrafo', trechos: trechos(t) }); solto = []; };
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]!;
    const cerca = CERCA.exec(l);
    if (cerca) {
      fechar();
      const resto = l.slice(cerca[0].length);
      const naMesma = resto.indexOf(cerca[1]!);
      if (naMesma >= 0) { saida.push({ tipo: 'codigo', texto: resto.slice(0, naMesma).trim() }); const sobra = resto.slice(naMesma + cerca[1]!.length).trim(); if (sobra) solto.push(sobra); continue; }
      const dentro = /^\s*[\w+#.-]*\s*$/.test(resto) ? [] : [resto];
      // Sem o fechamento, ainda está chegando: mostra o que já veio.
      while (++i < linhas.length && !linhas[i]!.trimStart().startsWith(cerca[1]!)) dentro.push(linhas[i]!);
      const codigo = dentro.join('\n').replace(/^\n+|\s+$/g, '');
      const naCerca = dentro[0] === resto;
      const lingua = naCerca ? '' : linguaDe(resto);
      const diagrama = naCerca || lingua ? '' : diagramaDaCerca(resto, codigo);
      if (codigo) saida.push({ tipo: 'codigo', texto: codigo, ...(lingua ? { lingua } : {}), ...(diagrama ? { diagrama, ...(i < linhas.length ? {} : { chegando: true as const }) } : {}) });
      const depois = linhas[i]?.trimStart().slice(cerca[1]!.length).trim();
      if (depois) solto.push(depois);
      continue;
    }
    if (!l.trim()) { fechar(); continue; }
    const titulo = TITULO.exec(l);
    if (titulo) { fechar(); saida.push({ tipo: 'titulo', nivel: titulo[1]!.length, trechos: trechos(titulo[2]!) }); continue; }
    if (LINHA.test(l)) { fechar(); saida.push({ tipo: 'linha' }); continue; }
    if (l.includes('|') && DIVISA.test(linhas[i + 1] ?? '') && linhas[i + 1]!.includes('|')) {
      fechar();
      const cabeca = celulas(l);
      const corpo: Trecho[][][] = [];
      for (i += 2; i < linhas.length && linhas[i]!.includes('|') && linhas[i]!.trim(); i++) { const c = celulas(linhas[i]!); corpo.push(cabeca.map((_, k) => trechos(c[k] ?? ''))); }
      i--;
      saida.push({ tipo: 'tabela', cabeca: cabeca.map((c) => trechos(c)), linhas: corpo });
      continue;
    }
    if (/^\s{0,3}>/.test(l)) {
      fechar();
      const dentro = [];
      for (; i < linhas.length && /^\s{0,3}>/.test(linhas[i]!); i++) dentro.push(linhas[i]!.replace(/^\s{0,3}> ?/, ''));
      i--;
      const t = dentro.join('\n').trim();
      if (t) saida.push({ tipo: 'citacao', trechos: trechos(t) });
      continue;
    }
    if (ITEM.test(l)) {
      fechar();
      const crus: Array<{ recuo: number; item: ItemDaLista; texto: string }> = [];
      for (; i < linhas.length; i++) {
        const m = ITEM.exec(linhas[i]!);
        if (m) crus.push({ recuo: m[1]!.replaceAll('\t', '    ').length, texto: m[5]!, item: { nivel: 0, ...(m[3] ? { numero: Number(m[3]) } : {}), ...(m[4] ? { feito: m[4] !== ' ' } : {}), trechos: [] } });
        // A continuação de um item vem mais para dentro. Uma linha vazia entre dois itens não acaba a lista.
        else if (/^\s{2,}\S/.test(linhas[i]!) && !CERCA.test(linhas[i]!)) crus.at(-1)!.texto += `\n${linhas[i]!.trim()}`;
        else if (!linhas[i]!.trim() && ITEM.test(linhas[i + 1] ?? '')) continue;
        else break;
      }
      i--;
      const pilha: number[] = [];
      saida.push({ tipo: 'lista', itens: crus.map(({ recuo, item, texto: t }) => {
        while (pilha.length && recuo < pilha.at(-1)!) pilha.pop();
        if (!pilha.length || recuo > pilha.at(-1)! + 1) pilha.push(recuo);
        return { ...item, nivel: Math.min(pilha.length - 1, 5), trechos: trechos(t) };
      }) });
      continue;
    }
    solto.push(l);
  }
  fechar();
  return ligarNotas(saida);
}

const plano = (t: readonly Trecho[]): string => t.map((x) => ('texto' in x ? x.texto : plano(x.dentro))).join('');

/** Um texto que termina com uma lista de fontes numerada: cada [2] no meio dele abre a segunda. */
function ligarNotas(lista: Parte[]): Parte[] {
  const onde = lista.findLastIndex((p) => p.tipo === 'titulo' && /^(?:fontes|páginas lidas|referências)\W*$/i.test(plano(p.trechos)));
  const fontes = lista[onde + 1];
  if (onde < 0 || fontes?.tipo !== 'lista') return lista;
  const enderecos = new Map(fontes.itens.flatMap((x) => { const l = x.trechos.find((t) => t.tipo === 'link'); return x.numero !== undefined && l ? [[x.numero, l.endereco] as const] : []; }));
  if (!enderecos.size) return lista;
  const nos = (ts: readonly Trecho[]): Trecho[] => ts.flatMap((t): Trecho[] => {
    if (t.tipo === 'link' || t.tipo === 'codigo') return [t];
    if (!('texto' in t)) return [{ ...t, dentro: nos(t.dentro) }];
    return t.texto.split(/(\[\d{1,2}\])/).flatMap((x, i): Trecho[] => {
      const endereco = i % 2 ? enderecos.get(Number(x.slice(1, -1))) : undefined;
      return !x ? [] : [endereco ? { tipo: 'link', endereco, dentro: [{ tipo: 'texto', texto: x }] } : { tipo: 'texto', texto: x }];
    });
  });
  return lista.map((p, i): Parte => {
    if (i >= onde) return p;
    if (p.tipo === 'lista') return { ...p, itens: p.itens.map((x) => ({ ...x, trechos: nos(x.trechos) })) };
    if (p.tipo === 'tabela') return { ...p, cabeca: p.cabeca.map(nos), linhas: p.linhas.map((l) => l.map(nos)) };
    return 'trechos' in p ? { ...p, trechos: nos(p.trechos) } : p;
  });
}

/** Tem mais do que parágrafos curtos: não cabe na legenda grande do centro. */
export const temForma = (p: readonly Parte[]): boolean => p.some((x) => x.tipo !== 'paragrafo');
