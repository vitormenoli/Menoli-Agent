import { partes, type Parte } from '../marcas';
import { fazContas, type Valor } from './contas';
import { CABECA, COR, escapar, FICHA, LIGACOES, RAIZ, semMarcas, TIPOS } from './xml';
import { fazerZip } from './zip';

export type Formato = 'geral' | 'milhar' | 'decimal' | 'reais' | 'dolar' | 'porcento' | 'porcentoExato' | 'data' | 'hora' | 'dataHora';
export type Celula = { tipo: 'vazia' } | { tipo: 'texto'; texto: string } | { tipo: 'numero'; valor: number; formato: Formato } | { tipo: 'formula'; formula: string };
interface Linha { celulas: Celula[]; como: 'cabeca' | 'total' | 'comum' | 'solta' }
interface Aba { nome: string; linhas: Linha[]; /** O cabeçalho está na primeira linha: dá para prender e filtrar. */ tabela: boolean }

const FORMATOS: Record<Formato, [id: number, codigo?: string]> = {
  geral: [0], milhar: [3], decimal: [4], reais: [164, '"R$" #,##0.00;[Red]-"R$" #,##0.00'], dolar: [165, '"US$" #,##0.00;[Red]-"US$" #,##0.00'], porcento: [9], porcentoExato: [10],
  data: [166, 'dd/mm/yyyy'], hora: [167, 'hh:mm'], dataHora: [168, 'dd/mm/yyyy hh:mm'],
};

/** O arquivo guarda as funções em inglês. Quem usa o Excel em português escreve em português. */
const FUNCOES: Record<string, string> = {
  SOMA: 'SUM', MEDIA: 'AVERAGE', SE: 'IF', MAXIMO: 'MAX', MINIMO: 'MIN', 'CONT.SE': 'COUNTIF', 'CONT.SES': 'COUNTIFS', SOMASE: 'SUMIF', SOMASES: 'SUMIFS', 'CONT.NUM': 'COUNT', 'CONT.VALORES': 'COUNTA',
  'CONTAR.VAZIO': 'COUNTBLANK', PROCV: 'VLOOKUP', PROCH: 'HLOOKUP', ARRED: 'ROUND', 'ARREDONDAR.PARA.CIMA': 'ROUNDUP', 'ARREDONDAR.PARA.BAIXO': 'ROUNDDOWN', HOJE: 'TODAY', AGORA: 'NOW', E: 'AND', OU: 'OR', NAO: 'NOT', SEERRO: 'IFERROR',
  CONCATENAR: 'CONCATENATE', MEDIASE: 'AVERAGEIF', MEDIASES: 'AVERAGEIFS', INDICE: 'INDEX', CORRESP: 'MATCH', ESQUERDA: 'LEFT', DIREITA: 'RIGHT', 'EXT.TEXTO': 'MID', 'NUM.CARACT': 'LEN', TEXTO: 'TEXT', ANO: 'YEAR', MES: 'MONTH', DIA: 'DAY', DATA: 'DATE',
  'DIA.DA.SEMANA': 'WEEKDAY', DIATRABALHO: 'WORKDAY', DIATRABALHOTOTAL: 'NETWORKDAYS', MOD: 'MOD', ABS: 'ABS', RAIZ: 'SQRT', POTENCIA: 'POWER', MAIOR: 'LARGE', MENOR: 'SMALL', MED: 'MEDIAN', MAIUSCULA: 'UPPER', MINUSCULA: 'LOWER', ARRUMAR: 'TRIM', PGTO: 'PMT', VP: 'PV', VF: 'FV', TAXA: 'RATE',
  SUBTOTAL: 'SUBTOTAL', SOMARPRODUTO: 'SUMPRODUCT', ORDEM: 'RANK', TRUNCAR: 'TRUNC', INT: 'INT', HORA: 'HOUR', MINUTO: 'MINUTE', VERDADEIRO: 'TRUE', FALSO: 'FALSE', ESCOLHER: 'CHOOSE', DESLOC: 'OFFSET', ESERROS: 'ISERROR', 'E.NAO.DISP': 'ISNA',
};
/** Estas falam com a internet ou com outro programa: a planilha poderia mandar os dados embora só de abrir. */
const PERIGOSA = /\b(?:WEBSERVICE|SERVICOWEB|FILTERXML|IMAGE|IMAGEM|HYPERLINK|RTD|CALL|REGISTER(?:\.ID)?|EXEC|DDE\w*|EVALUATE|IMPORT\w*)\s*\(|https?:|\\\\|\[|\|/i;
const semAcento = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '');

/** Nulo quando não é uma fórmula que dá para gravar: aí vai como texto. */
export function lerFormula(cru: string): string | null {
  const t = cru.trim().replace(/^=\s*/, '');
  if (!/^=\s*[-+(A-Za-zÀ-ú0-9"$']/.test(cru.trim()) || t.length > 4000 || PERIGOSA.test(semAcento(t)) || !/[A-Za-z]+\$?\d|\(|\d\s*[-+*/^]\s*\d/.test(t)) return null;
  let fundo = 0;
  // O que está entre aspas não muda.
  const pedacos = t.split(/("(?:[^"]|"")*")/);
  const fora = pedacos.filter((_, i) => i % 2 === 0).join('');
  if (fora.includes('"')) return null;
  for (const c of fora) { if (c === '(') fundo++; else if (c === ')' && --fundo < 0) return null; }
  if (fundo) return null;
  const brasileira = fora.includes(';');
  // Sem ponto e vírgula, a vírgula separa os valores dentro de uma função. Fora de uma, "B2*0,1" só pode ser um décimo.
  const abertos: boolean[] = [];
  let estranha = false;
  const decimais = (p: string): string => [...p].map((c, i) => {
    if (c === '(') abertos.push(/[\wÀ-ú]\s*$/.test(p.slice(0, i))); else if (c === ')') abertos.pop();
    if (c !== ',') return c;
    const entre = /\d$/.test(p.slice(0, i)) && /^\d/.test(p.slice(i + 1));
    if (abertos.at(-1)) return entre && /[*/]\s*0$/.test(p.slice(0, i)) ? '.' : c;
    if (!entre) estranha = true;
    return '.';
  }).join('');
  const pronta = pedacos.map((p, i) => {
    if (i % 2) return p;
    let r = brasileira ? p.replace(/(\d),(\d)/g, '$1.$2').replaceAll(';', ',') : decimais(p);
    r = r.replace(/([A-Za-zÀ-ú][\wÀ-ú.]*)(\s*)\(/g, (_, nome: string) => { const n = semAcento(nome).toUpperCase(); return `${FUNCOES[n] ?? n}(`; });
    return r.replace(/\b(verdadeiro|falso)\b/gi, (v) => (v.toLowerCase() === 'falso' ? 'FALSE' : 'TRUE'));
  }).join('');
  return estranha ? null : pronta;
}

/** Os dias do Excel contam a partir de 30/12/1899. */
export const diaDoExcel = (ano: number, mes: number, dia: number): number | null => {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia && ano >= 1900 && ano < 10000 ? Math.round(d.getTime() / 86_400_000) + 25569 : null;
};

/** `semConta`: um arquivo de fora não escreve fórmula na planilha de ninguém. */
export function lerCelula(cru: string, semConta = false): Celula {
  const t = cru.trim();
  if (!t) return { tipo: 'vazia' };
  const texto: Celula = { tipo: 'texto', texto: cru.trim() };
  if (t.startsWith('=')) { if (semConta) return texto; const formula = lerFormula(t); return formula ? { tipo: 'formula', formula } : texto; }
  const data = /^(?:(\d{1,2})\/(\d{1,2})\/(\d{4})|(\d{4})-(\d{2})-(\d{2}))(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(t);
  if (data) {
    const dia = data[3] ? diaDoExcel(Number(data[3]), Number(data[2]), Number(data[1])) : diaDoExcel(Number(data[4]), Number(data[5]), Number(data[6]));
    if (dia === null || Number(data[7] ?? 0) > 23 || Number(data[8] ?? 0) > 59) return texto;
    return data[7] ? { tipo: 'numero', valor: dia + (Number(data[7]) * 60 + Number(data[8])) / 1440, formato: 'dataHora' } : { tipo: 'numero', valor: dia, formato: 'data' };
  }
  const hora = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (hora) return Number(hora[1]) < 24 && Number(hora[2]) < 60 ? { tipo: 'numero', valor: (Number(hora[1]) * 60 + Number(hora[2])) / 1440, formato: 'hora' } : texto;
  const m = /^(-|\+)?\s*(R\$|US\$|\$)?\s*(-)?\s*(\d[\d.,]*)\s*(%)?$/.exec(t);
  if (!m) return texto;
  const n = m[4]!;
  // Código, CPF e telefone começam com zero ou são compridos: como número, perderiam os dígitos.
  if (/^0\d/.test(n) || n.replace(/\D/g, '').length > 15) return texto;
  let limpo: string | null = null;
  let milhar = false;
  if (/^\d+$/.test(n)) limpo = n;
  else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(n)) { limpo = n.replaceAll('.', '').replace(',', '.'); milhar = true; }
  else if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(n)) { limpo = n.replaceAll(',', ''); milhar = true; }
  else if (/^\d+[.,]\d+$/.test(n)) limpo = n.replace(',', '.');
  if (limpo === null) return texto;
  if (!m[2] && !m[5] && !milhar && m[1] === '+') return texto;
  const valor = Number(limpo) * (m[1] === '-' || m[3] ? -1 : 1);
  const casas = limpo.split('.')[1]?.length ?? 0;
  if (m[5]) return { tipo: 'numero', valor: Number((valor / 100).toPrecision(15)), formato: casas ? 'porcentoExato' : 'porcento' };
  return { tipo: 'numero', valor, formato: m[2] === 'R$' ? 'reais' : m[2] ? 'dolar' : milhar ? (casas ? 'decimal' : 'milhar') : casas === 2 ? 'decimal' : 'geral' };
}

/** Lê um CSV com vírgula, ponto e vírgula ou tab, com aspas ou não. */
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const dica = /^sep=(.)\n/i.exec(t);
  const corpo = dica ? t.slice(dica[0].length) : t;
  const primeira = corpo.slice(0, corpo.indexOf('\n') < 0 ? undefined : corpo.indexOf('\n')).replace(/"(?:[^"]|"")*"/g, '');
  const sep = dica?.[1] ?? [';', '\t', ','].map((s) => [s, primeira.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < corpo.length; i++) {
    const c = corpo[i]!;
    if (aspas) { if (c !== '"') campo += c; else if (corpo[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
    else if (c === '"' && !campo.trim()) { aspas = true; campo = ''; }
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n') { linhas.push([...linha, campo]); linha = []; campo = ''; }
    else campo += c;
  }
  if (campo || linha.length) linhas.push([...linha, campo]);
  return linhas;
}

export function nomeDeAba(cru: string, usados: string[]): string {
  const base = cru.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31).trim() || `Planilha${usados.length + 1}`;
  let nome = base;
  for (let i = 2; usados.some((u) => u.toLowerCase() === nome.toLowerCase()); i++) nome = `${base.slice(0, 31 - ` (${i})`.length)} (${i})`;
  return nome;
}

function tabelaDe(linhas: string[][], temCabeca: boolean, semConta = false): Linha[] {
  return linhas.map((l, i): Linha => {
    const cabeca = temCabeca && i === 0;
    const celulas = l.map((c): Celula => (cabeca ? (c.trim() ? { tipo: 'texto', texto: c.trim() } : { tipo: 'vazia' }) : lerCelula(c, semConta)));
    return { celulas, como: cabeca ? 'cabeca' : i === linhas.length - 1 && i > 1 && /^\s*(?:total|soma)\b/i.test(l[0] ?? '') ? 'total' : 'comum' };
  });
}

/** A IA às vezes manda só as linhas da tabela, sem o risco de baixo do cabeçalho: "| Mercado | 500 |". */
function comRisco(t: string): string {
  const linhas = t.split('\n');
  const eh = (l: string | undefined) => l !== undefined && /^\s*\|.*\|\s*$/.test(l);
  return linhas.flatMap((l, i) => (eh(l) && !eh(linhas[i - 1]) && !/^[\s|:-]*$/.test(linhas[i + 1] ?? 'x') ? [l, `|${' --- |'.repeat(Math.max(1, l.replace(/\\\|/g, '').split('|').length - 2))}`] : [l])).join('\n');
}

/** Aceita CSV ou Markdown: cada título é uma aba, e cada tabela vai para a aba dela. */
export function abasDe(cru: string): Aba[] {
  const texto = comRisco(cru.replace(/^\ufeff/, ''));
  const ps = partes(texto);
  const soCodigo = ps.length === 1 && ps[0]?.tipo === 'codigo' ? ps[0].texto : null;
  if (soCodigo !== null || !ps.some((p) => p.tipo === 'tabela')) {
    // Um bloco de CSV por título também vale.
    const blocos = soCodigo !== null ? [{ nome: '', csv: soCodigo }] : blocosDeCsv(texto);
    const usados: string[] = [];
    return blocos.map(({ nome, csv }) => {
      const cru = lerCsv(csv);
      const cabeca = cru.length > 1 && cru[0]!.some((c) => c.trim()) && cru[0]!.every((c) => { const x = lerCelula(c); return x.tipo === 'texto' || x.tipo === 'vazia'; });
      const certo = nomeDeAba(nome, usados);
      usados.push(certo);
      return { nome: certo, linhas: tabelaDe(cru, cabeca), tabela: cabeca };
    });
  }
  return abasDasPartes(ps);
}

function abasDasPartes(ps: readonly Parte[], semConta = false): Aba[] {
  const abas: Aba[] = [];
  let atual: Aba | null = null;
  const nova = (nome: string): Aba => { atual = { nome: nomeDeAba(nome, abas.map((a) => a.nome)), linhas: [], tabela: false }; abas.push(atual); return atual; };
  const solta = (t: string): Linha => ({ celulas: [lerCelula(t, semConta)], como: 'solta' });
  ps.forEach((p, i) => {
    if (p.tipo === 'titulo') {
      // Título seguido de outro título é só o nome do documento.
      if (ps[i + 1]?.tipo !== 'titulo') nova(semMarcas(p.trechos));
      return;
    }
    const aba = atual ?? nova('');
    if (p.tipo === 'linha') return;
    if (p.tipo === 'tabela') {
      if (!aba.linhas.length) aba.tabela = !p.semNomes; else aba.linhas.push({ celulas: [], como: 'solta' });
      aba.linhas.push(...tabelaDe([p.cabeca, ...p.linhas].map((l) => l.map(semMarcas)), !p.semNomes, semConta));
    } else {
      if (aba.linhas.length) aba.linhas.push({ celulas: [], como: 'solta' });
      aba.linhas.push(...(p.tipo === 'codigo' ? p.texto.split('\n') : p.tipo === 'lista' ? p.itens.map((x) => semMarcas(x.trechos)) : semMarcas(p.trechos).split('\n')).map(solta));
    }
  });
  return abas.filter((a) => a.linhas.length || abas.length === 1);
}

function blocosDeCsv(texto: string): Array<{ nome: string; csv: string }> {
  const saida: Array<{ nome: string; csv: string }> = [];
  for (const l of texto.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const t = /^#{1,3}\s+([^;,\t]+)$/.exec(l);
    if (t) { saida.push({ nome: t[1]!, csv: '' }); continue; }
    if (!saida.length) saida.push({ nome: '', csv: '' });
    const b = saida.at(-1)!;
    if (l.trim() || b.csv) b.csv += `${l}\n`;
  }
  return saida.filter((b, i) => b.csv.trim() || (i === 0 && saida.length === 1)).map((b) => ({ ...b, csv: b.csv.replace(/^```\w*\n|\n```\s*$/g, '') }));
}

export const letraDaColuna = (n: number): string => { let r = ''; for (let k = n + 1; k > 0; k = Math.floor((k - 1) / 26)) r = String.fromCharCode(65 + ((k - 1) % 26)) + r; return r; };
export const numeroDaColuna = (l: string): number => [...l.toUpperCase()].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0) - 1;

const SIMPLES: Formato[] = ['geral', 'milhar', 'decimal'];
/** A coluna inteira fala do mesmo jeito: 98.4 embaixo de 230,55 vira 98,40. */
function juntos(a: Formato | undefined, b: Formato): Formato {
  if (a === undefined || a === b) return b;
  if (SIMPLES.includes(a) && SIMPLES.includes(b)) return a === 'decimal' || b === 'decimal' ? 'decimal' : 'milhar';
  if (a.startsWith('porcento') && b.startsWith('porcento')) return 'porcentoExato';
  return a;
}
/** A conta herda o formato do que ela usa: somar uma coluna em reais dá reais. */
function formatosDasColunas(linhas: Linha[]): Map<number, Formato> {
  const por = new Map<number, Formato>();
  const formulas = new Map<number, string>();
  for (const l of linhas) l.celulas.forEach((c, k) => {
    if (c.tipo === 'numero') por.set(k, juntos(por.get(k), c.formato));
    if (c.tipo === 'formula' && !formulas.has(k)) formulas.set(k, c.formula);
  });
  for (let vez = 0; vez < 4; vez++) for (const [k, f] of formulas) {
    if (por.has(k)) continue;
    if (/^COUNT/i.test(f)) { por.set(k, 'geral'); continue; }
    const usadas = [...f.replace(/"[^"]*"/g, '').matchAll(/\$?([A-Z]{1,3})\$?\d+/g)].map((m) => por.get(numeroDaColuna(m[1]!)));
    const forte = usadas.find((u) => u === 'reais' || u === 'dolar') ?? (usadas.every((u) => u === usadas[0]) && usadas[0] !== 'data' ? usadas[0] : undefined);
    if (forte) por.set(k, forte);
  }
  return por;
}

export function celulaDeConta(onde: string, estilo: number | null, formula: string, v: Valor | undefined): string {
  const tipo = typeof v === 'string' ? ' t="str"' : typeof v === 'boolean' ? ' t="b"' : '';
  return `<c r="${onde}"${estilo === null ? '' : ` s="${estilo}"`}${tipo}><f>${escapar(formula)}</f>${v === undefined || v === null ? '' : `<v>${typeof v === 'string' ? escapar(v) : Number(v)}</v>`}</c>`;
}

const LARGO = 60;
/** As partes vêm de um documento de fora: lá, "=A1+B1" é só o que está escrito. */
export function fazerExcel(texto: string | readonly Parte[], nome: string, quando = new Date(), comprimir?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const abas = typeof texto === 'string' ? abasDe(texto) : abasDasPartes(texto, true);
  if (!abas.length) abas.push({ nome: 'Planilha1', linhas: [], tabela: false });
  /** Cada combinação usada vira um estilo, uma vez só. */
  const estilos: string[] = [];
  const estilo = (formato: Formato, como: Linha['como'], quebra: boolean): number => {
    const fonte = como === 'cabeca' ? 2 : como === 'total' ? 1 : 0;
    const x = `<xf numFmtId="${FORMATOS[formato][0]}" fontId="${fonte}" fillId="${como === 'cabeca' ? 2 : 0}" borderId="${como === 'solta' ? 0 : como === 'total' ? 2 : 1}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${como === 'cabeca' ? 'center' : 'top'}"${quebra ? ' wrapText="1"' : ''}/></xf>`;
    const k = estilos.indexOf(x);
    return (k < 0 ? estilos.push(x) - 1 : k) + 1;
  };
  // O resultado vai junto: a prévia do celular e a do Explorador mostram o que está gravado, sem fazer conta.
  const resultado = fazContas((aba, k, r) => {
    const c = abas.find((x) => x.nome.toLowerCase() === aba.toLowerCase())?.linhas[r - 1]?.celulas[k];
    return !c || c.tipo === 'vazia' ? { valor: null } : c.tipo === 'formula' ? { formula: c.formula } : { valor: c.tipo === 'numero' ? c.valor : c.texto };
  });
  const folhas = abas.map((aba, i) => {
    const formatos = formatosDasColunas(aba.linhas);
    const larguras: number[] = [];
    let direita = 0;
    const linhas = aba.linhas.map((l, r) => {
      const celulas = l.celulas.map((c, k) => {
        const onde = `${letraDaColuna(k)}${r + 1}`;
        if (c.tipo === 'vazia') return l.como === 'solta' ? '' : `<c r="${onde}" s="${estilo('geral', l.como, false)}"/>`;
        direita = Math.max(direita, k + 1);
        const letras = c.tipo === 'texto' ? Math.max(...c.texto.split('\n').map((x) => x.length)) + (l.como === 'cabeca' ? 3 : 0) : c.tipo === 'formula' ? 12 : c.formato === 'reais' || c.formato === 'dolar' ? 14 : c.formato === 'dataHora' ? 16 : Math.max(8, String(c.valor).length + 1);
        if (l.como !== 'solta' || aba.linhas.every((x) => x.como === 'solta')) larguras[k] = Math.max(larguras[k] ?? 0, Math.min(LARGO, letras));
        if (c.tipo === 'texto') return `<c r="${onde}" s="${estilo('geral', l.como, l.como !== 'solta' && (c.texto.includes('\n') || c.texto.length > LARGO))}" t="inlineStr"><is><t>${escapar(c.texto.slice(0, 32_000))}</t></is></c>`;
        if (c.tipo === 'numero') return `<c r="${onde}" s="${estilo(SIMPLES.includes(c.formato) && SIMPLES.includes(formatos.get(k)!) ? formatos.get(k)! : c.formato, l.como, false)}"><v>${c.valor}</v></c>`;
        return celulaDeConta(onde, estilo(formatos.get(k) ?? 'geral', l.como, false), c.formula, resultado(aba.nome, k, r + 1));
      }).join('');
      return `<row r="${r + 1}"${l.como === 'cabeca' ? ' ht="20" customHeight="1"' : ''}>${celulas}</row>`;
    }).join('');
    const cols = Array.from({ length: direita }, (_, k) => `<col min="${k + 1}" max="${k + 1}" width="${Math.max(9, (larguras[k] ?? 9) + 2)}" customWidth="1"/>`).join('');
    const presa = aba.tabela && aba.linhas.length > 1;
    // O filtro vai só até onde a primeira tabela acaba, e sem a linha do total.
    const fim = aba.linhas.findIndex((l, k) => k > 0 && l.como !== 'comum');
    const ate = fim < 0 ? aba.linhas.length : fim;
    const filtro = presa && ate > 2 ? `<autoFilter ref="A1:${letraDaColuna(aba.linhas[0]!.celulas.length - 1)}${ate}"/>` : '';
    return `${CABECA}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0">${presa ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>' : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${linhas}</sheetData>${filtro}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${direita > 7 ? 'landscape' : 'portrait'}"/></worksheet>`;
  });
  const lado = (n: string, cor = COR.borda, e = 'thin') => `<${n} style="${e}"><color rgb="FF${cor}"/></${n}>`;
  const proprios = Object.values(FORMATOS).filter((f) => f[1]);
  const styles = `${CABECA}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${proprios.length}">${proprios.map(([id, c]) => `<numFmt numFmtId="${id}" formatCode="${escapar(c!)}"/>`).join('')}</numFmts>`
    + `<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF${COR.titulo}"/><name val="Calibri"/><family val="2"/></font></fonts>`
    + `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${COR.fundo}"/><bgColor indexed="64"/></patternFill></fill></fills>`
    + `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border>${lado('left')}${lado('right')}${lado('top')}${lado('bottom')}<diagonal/></border><border>${lado('left')}${lado('right')}${lado('top', COR.forte, 'medium')}${lado('bottom')}<diagonal/></border></borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${estilos.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${estilos.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return fazerZip([
    ['[Content_Types].xml', TIPOS([['xl/workbook.xml', 'officedocument.spreadsheetml.sheet.main'], ['xl/styles.xml', 'officedocument.spreadsheetml.styles'], ...folhas.map((_, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, 'officedocument.spreadsheetml.worksheet']), ['docProps/core.xml', 'package.core-properties']])],
    ['_rels/.rels', RAIZ('xl/workbook.xml')],
    ['docProps/core.xml', FICHA(nome, quando)],
    ['xl/workbook.xml', `${CABECA}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${abas.map((a, i) => `<sheet name="${escapar(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', LIGACOES([...abas.map((_, i) => ({ tipo: 'worksheet', alvo: `worksheets/sheet${i + 1}.xml` })), { tipo: 'styles', alvo: 'styles.xml' }])],
    ['xl/styles.xml', styles],
    ...folhas.map((f, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, f]),
  ], comprimir);
}
