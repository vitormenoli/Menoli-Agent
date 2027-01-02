/**
 * As horas e os valores em dinheiro de uma frase, ditos por extenso ou escritos, nas seis línguas mais pedidas ao
 * intérprete. Serve para conferir a tradução: "a quarter to seven" não pode virar "duas e meia".
 */
export type LinguaDosNumeros = 'pt' | 'en' | 'es' | 'fr' | 'it' | 'de';
export const sabeNumeros = (l: string): l is LinguaDosNumeros => Object.hasOwn(TABELAS, l);
/** `horas`: minutos desde o meio-dia ou a meia-noite, porque "às sete" serve para os dois. `dinheiro`: só a quantia. `numeros`: todos os ditos, para "custa oitenta" poder virar "80 reais". */
export interface Valores { horas: number[]; dinheiro: number[]; numeros: number[] }

// ---------------------------------------------------------------- números

const emOrdem = (t: string, de = 1, passo = 1): Array<[string, number]> => t.split(' ').flatMap((p, i) => p.split('|').map((x): [string, number] => [x, de + i * passo]));
const TABELAS: Record<LinguaDosNumeros, { n: Array<[string, number]>; cem: string; mil: string; liga: string }> = {
  pt: { n: [...emOrdem('um|uma dois|duas tres quatro cinco seis|meia-duzia sete oito nove dez onze doze treze quatorze|catorze quinze dezesseis dezessete dezoito dezenove'), ...emOrdem('vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem|cento', 20, 10), ...emOrdem('duzentos|duzentas trezentos|trezentas quatrocentos|quatrocentas quinhentos|quinhentas seiscentos|seiscentas setecentos|setecentas oitocentos|oitocentas novecentos|novecentas', 200, 100)], cem: '', mil: 'mil', liga: 'e' },
  en: { n: [...emOrdem('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'), ...emOrdem('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10)], cem: 'hundred', mil: 'thousand', liga: 'and' },
  es: { n: [...emOrdem('un|uno|una dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno|veintiun|veintiuna veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve'), ...emOrdem('treinta cuarenta cincuenta sesenta setenta ochenta noventa cien|ciento', 30, 10), ...emOrdem('doscientos|doscientas trescientos|trescientas cuatrocientos|cuatrocientas quinientos|quinientas seiscientos|seiscientas setecientos|setecientas ochocientos|ochocientas novecientos|novecientas', 200, 100)], cem: '', mil: 'mil', liga: 'y' },
  fr: { n: [...emOrdem('un|une deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize'), ...emOrdem('vingt|vingts trente quarante cinquante soixante', 20, 10)], cem: 'cent|cents', mil: 'mille', liga: 'et' },
  it: { n: emOrdem('un|uno|una|un\' due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove'), cem: '', mil: 'mila|mille', liga: 'e' },
  de: { n: emOrdem('ein|eins|eine|einen|einem zwei|zwo drei vier funf sechs sieben acht neun zehn elf zwolf dreizehn vierzehn funfzehn sechzehn siebzehn achtzehn neunzehn'), cem: '', mil: 'tausend', liga: 'und' },
};
// Em italiano e alemão o número inteiro é uma palavra só: "ventiquattro", "fünfundvierzig", "duecentocinquanta".
{
  const it = new Map(TABELAS.it.n), simples = (n: number): string => [...it].find(([, v]) => v === n)![0], DEZENAS = ['venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
  for (let n = 20; n < 1000; n++) {
    const c = Math.floor(n / 100), r = n % 100, d = Math.floor(r / 10), u = r % 10;
    const dezena = r < 20 ? (r ? simples(r) : '') : u === 1 || u === 8 ? DEZENAS[d - 2]!.slice(0, -1) + simples(u) : DEZENAS[d - 2]! + (u ? simples(u) : '');
    it.set((c ? (c > 1 ? simples(c) : '') + 'cento' : '') + (r === 1 ? 'uno' : dezena.replace(/un$/, 'uno')), n);
  }
  TABELAS.it.n = [...it];
  const de = new Map(TABELAS.de.n), UM = ['', 'ein', 'zwei', 'drei', 'vier', 'funf', 'sechs', 'sieben', 'acht', 'neun'], DEZ = ['zwanzig', 'dreissig', 'vierzig', 'funfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'], base = new Map(de);
  for (let n = 20; n < 1000; n++) {
    const c = Math.floor(n / 100), r = n % 100, u = r % 10, resto = r < 20 ? (r ? [...base].find(([, v]) => v === r)![0].replace(/^ein$/, 'eins') : '') : `${u ? `${UM[u]!}und` : ''}${DEZ[Math.floor(r / 10) - 2]!}`;
    de.set((c ? `${UM[c]!}hundert` : '') + resto, n);
    if (c === 1) de.set(`hundert${resto}`, n);
  }
  TABELAS.de.n = [...de];
}
const LIDAS = new Map((Object.keys(TABELAS) as LinguaDosNumeros[]).map((l) => [l, { n: new Map(TABELAS[l].n), cem: new Set(TABELAS[l].cem.split('|')), mil: new Set(TABELAS[l].mil.split('|')), liga: TABELAS[l].liga }]));

/** "1.250,00", "1,250.00", "58,90" e "58.9". Três casas depois do único sinal é milhar. */
function lerEscrito(t: string): number {
  const ultimo = Math.max(t.lastIndexOf(','), t.lastIndexOf('.')), casas = ultimo < 0 ? 0 : t.length - ultimo - 1;
  return ultimo < 0 || casas === 3 ? Number(t.replace(/[.,]/g, '')) : Number(`${t.slice(0, ultimo).replace(/[.,]/g, '')}.${t.slice(ultimo + 1)}`);
}

const ESCRITO = /^\d+(?:[.,]\d+)*$/;

/** Se esta parte continua o número que já vinha: "vinte" aceita "cinco", "sete" não aceita "quinze". */
function continua(v: number, n: number, l: LinguaDosNumeros): boolean {
  const r = v % 100;
  if (l === 'fr' && ((n === 20 && r === 4) || (n >= 10 && n < 20 && (r === 60 || r === 80)) || (n > 6 && n < 10 && (r === 10 || r === 70 || r === 90)))) return true;
  return n < 100 && ((v >= 100 && r === 0) || (n < 10 && r >= 20 && r % 10 === 0));
}

function lerNumero(p: readonly string[], i: number, l: LinguaDosNumeros): { valor: number; fim: number } | null {
  const t = LIDAS.get(l)!;
  if (ESCRITO.test(p[i]!)) {
    const valor = lerEscrito(p[i]!);
    return valor < 1000 && t.mil.has(p[i + 1] ?? '-') ? { valor: valor * 1000, fim: i + 2 } : { valor, fim: i + 1 };
  }
  let milhar = 0, v = -1, fim = i;
  for (let j = i; j < p.length; j++) {
    if (fim > i && p[j] === t.liga) j++;
    const x = p[j] ?? '-', n = t.n.get(x), sozinho = l !== 'en' || p[j - 1] === 'a';
    if (n !== undefined && (v < 0 || continua(v, n, l))) v = v < 0 ? n : l === 'fr' && n === 20 && v % 100 === 4 ? v + 76 : v + n;
    else if (t.cem.has(x) && (v < 0 ? sozinho : v < 10)) v = Math.max(1, v) * 100;
    else if (t.mil.has(x) && !milhar && (v >= 0 || sozinho)) { milhar = Math.max(1, v) * 1000; v = -1; }
    else {
      // "Duemila" e "zweitausendfünfhundert": o milhar no meio da palavra.
      const junto = milhar || v >= 0 ? null : /^(.*?)(?:mila|mille|tausend)(.*)$/.exec(x), antes = junto?.[1] ? t.n.get(junto[1]) : 1, depois = junto?.[2] ? t.n.get(junto[2]) : 0;
      if (!junto || antes === undefined || depois === undefined) break;
      milhar = antes * 1000;
      v = depois || -1;
    }
    fim = j + 1;
  }
  return fim > i ? { valor: milhar + Math.max(0, v), fim } : null;
}

/** Troca cada número por <7>, e cada hora escrita por <6:45>. O acento some, menos o de "à" e "às", que dizem que é hora. */
function marcar(texto: string, l: LinguaDosNumeros): string {
  const s = texto.toLowerCase().replace(/(?<!\p{L})(às|à)(?!\p{L})/gu, ' @$1 ').normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/’/g, "'")
    .replace(/(\p{L})'(?=\p{L})/gu, "$1' ").replace(/\b([ap])\. ?m\b\.?/g, '$1m').replace(/r\$/g, '$').replace(/[$€£]/g, ' $& ')
    .replace(/(?<![\d.,:])(\d{1,2})(?:[:h]|\.(?=\d\d ?uhr))(\d\d)(?!\d|[:.,]\d)(?:min)?/g, (x, h: string, m: string) => (Number(h) < 25 && Number(m) < 60 ? ` <${Number(h)}:${m}> ` : x))
    .replace(/(?<![\d.,:])(\d{1,2})h(?![\p{L}\d])/gu, (x, h: string) => (Number(h) < 25 ? ` <${Number(h)}:00> ` : x))
    .replace(/(\d)(?=\p{L})/gu, '$1 ').replace(/(\p{L})-(?=\p{L})/gu, '$1 ').replace(/[!?;¿¡()"“”«»]|[.,](?!\d)|:(?!\d)/g, ' $& ');
  const p = s.match(/<\d+:\d\d>|[^\s<>]+/g) ?? [], saida: string[] = [];
  for (let i = 0; i < p.length;) {
    const n = lerNumero(p, i, l);
    if (n) { saida.push(`<${Math.round(n.valor * 100) / 100}>`); i = n.fim; } else saida.push(p[i++]!);
  }
  return ` ${saida.join(' ')} `;
}

// ---------------------------------------------------------------- horas e dinheiro

const H = '<(?<h>\\d{1,2})>', M = '<(?<m>\\d{1,2})>';
/** `q`: um quarto. `meia`: meia hora. `antes`: os minutos são os que faltam. */
const HORAS: Record<LinguaDosNumeros, readonly string[]> = {
  pt: [
    `(?:${M}(?: minutos)?|(?:<1> )?(?<q>quarto)) (?<antes>para|pra|pras) (?:@?as |a |o )${H}`, `<(?<m>5|10|15|20|25)> (?<antes>pra|pras) ${H}`, `(?:@?as|@a|pelas|sao|eram|la pelas|faltam) <(?<m>5|10|15|20|25)>(?: minutos)? (?<antes>para) ${H}`,
    `(?:@as|@a|pelas|sao|eram) ${H}(?: horas?)?(?: e (?:${M}|(?<meia>meia)))?`, `(?:as|das) ${H}(?: horas?)?(?: e (?:${M}|(?<meia>meia)))?(?= (?:[.,!?;|]|$|@?as <|horas|em ponto|da (?:manha|tarde|noite|madrugada)))`,
    `${H}(?: horas?)?(?: e (?:${M}|(?<meia>meia)))?(?: horas)? (?:em ponto|da (?:manha|tarde|noite|madrugada))`, `${H} e (?<meia>meia)`, '(?<doze>meio dia|meia noite)(?: e (?<meia>meia))?',
  ],
  en: [
    // "From six thirty to ten" e "half past six to ten" são o começo e o fim, e não o que falta para as dez.
    `(?:(?:a )?(?<q>quarter)|<(?<m>\\d{1,2})> minutes|(?<!(?:<[\\d:]+>|past|after|from|between) )<(?<m2>5|10|15|20|25)>) (?<antes>to|till|til|before) ${H}`, `(?:a )?(?<q>quarter) (?<antes>of) ${H}`, `(?:(?:a )?(?<q>quarter)|(?<meia>half)|${M}(?: minutes)?) (?:past|after) ${H}`,
    `${H} (?:oh|o) ${M}`, `(?:at|by|until|till|from|around|about|before|after) ${H} <(?<m>[1-5]\\d)>`, `${H} <(?<m>[1-5]\\d)>(?= (?:am|pm|in the|(?:to|till|til|until|-|–) <))`, `${H} (?:o' clock|am|pm|in the (?:morning|afternoon|evening))`,
    `(?:at|by|until|till|around) ${H}(?= (?:[.,!?;]|$|at night|tonight|tomorrow|today|sharp|and|or|on|for|to) )`, '(?<doze>noon|midday|midnight)',
  ],
  es: [
    `(?<!(?:para|de|somos) )(?:<(?<m>5|10|15|20|25)>(?: minutos)?|(?:<1> )?(?<q>cuarto)) (?<antes>para) (?:las|la) ${H}`,
    `(?:(?:a|desde|hasta|sobre|son|es|para|hacia|tipo|de) )?(?:las|la) ${H}(?: horas)?(?: (?:y|con) (?:${M}|(?<q>cuarto)|(?<meia>media))| (?<antes>menos) (?:<(?<m2>\\d{1,2})>|(?<q2>cuarto)))`,
    `(?:a|desde|hasta|sobre|son|es|para|hacia) (?:las|la) ${H}`, `(?:las|la) ${H}(?= (?:horas|en punto|de la (?:manana|tarde|noche|madrugada)))`, `${H} (?:y (?:(?<q>cuarto)|(?<meia>media))|(?<antes>menos) (?:${M}|(?<q2>cuarto)))`, '(?<doze>mediodia|medio dia|medianoche|media noche)(?: y (?<meia>media))?',
  ],
  fr: [
    `${H} heures? (?:et (?:(?<q>quart)|(?<meia>demie?))|(?<antes>moins) (?:(?:le )?(?<q2>quart)|${M}))`, `(?:@a|vers|est|avant|apres|des) ${H} heures?(?: ${M})?`, `${H} heures? (?:${M}|du (?:matin|soir)|de l' apres|pile)`, '(?<doze>midi|minuit)(?: et (?:(?<q>quart)|(?<meia>demie?)))?',
  ],
  it: [
    `(?:alle|dalle|le|l'|all'|ore) ${H}(?: e (?:(?:<1> )?(?<q>quarto)|${M}|(?<meia>mezz[ao]))| (?<antes>meno) (?:(?:<1> )?(?<q2>quarto)|<(?<m2>\\d{1,2})>))`, `(?:alle|dalle|all'|ore|sono le|verso le|entro le|per le) ${H}`, `le ${H}(?= (?:in punto|di (?:mattina|sera|notte)|del (?:mattino|pomeriggio)))`, '(?<doze>mezzogiorno|mezzanotte)(?: e (?<meia>mezz[ao]))?',
  ],
  de: [
    `(?:(?<q>viertel)|${M}(?: minuten)?) (?<antes>vor) ${H}`, `(?:(?<q>viertel)|${M}(?: minuten)?) nach ${H}`, `(?<antes>halb) ${H}`, `dreiviertel (?<tres>)${H}`, `${H} uhr(?: ${M})?`, `(?:um|gegen|bis|ab) ${H}(?= (?:[.,!?;]|$|morgens|abends|nachmittags|fruh|am) )`, '(?<doze>mittags?|mitternacht)',
  ],
};
/** "Das 6:30 a 10": o fim vem logo depois de uma hora certa, e a frase acaba ali ou diz quando. */
const ATE: Record<LinguaDosNumeros, string> = { pt: 'a|ate|@a', en: 'to|till|til|until', es: 'a|hasta', fr: '@a|a', it: 'a', de: 'bis' };
const FINS = new Map((Object.keys(ATE) as LinguaDosNumeros[]).map((l) => [l, new RegExp(`(?<= (?:\\||<\\d+:\\d\\d>) (?:${ATE[l]}|-|–) )${H}(?: (?:(?:e|y|et|und) )?<(?<m>[1-5]\\d)>)?(?= (?:[.,!?;|]|$|[ap]m|in the|at|on|every|daily|da|de la|do|todos?|todas?|cada|tous|le|il|di|tag\\p{L}*|uhr) |\\s*$)`, 'gu')]));
const LEITORES = new Map((Object.keys(HORAS) as LinguaDosNumeros[]).map((l) => [l, HORAS[l].map((x) => new RegExp(` ${x}(?= )`, 'g'))]));
const MOEDA = "(?:reais|reales|real|dol+ar(?:es|s|i|o)?|euros?|pounds?|libras?|livres?|sterlin\\p{L}*|pfund|pesos|bucks|\\$|€|£)";
const CENTAVOS = '(?:centavos?|centimos?|centimes?|cents?|centesimi|pence)';
const DINHEIRO = [new RegExp(` <(?<n>[\\d.]+)> (?:de )?${MOEDA}(?: (?:e |and |y |et |und |con )?<(?<c>\\d{1,2})>(?: ${CENTAVOS}|(?= (?:[.,!?;]|$))))?(?= )`, 'gu'), /(?<= [$€£]) <(?<n>[\d.]+)>/g];

export function valoresDitos(texto: string, l: LinguaDosNumeros): Valores {
  const horas = new Set<number>(), dinheiro = new Set<number>();
  let s = marcar(texto, l);
  const numeros = [...new Set([...s.matchAll(/<(\d+(?:\.\d+)?)>/g)].map((x) => Number(x[1])))];
  const por = (h: number, m: number): void => { if (h < 25 && m > -60 && m < 60) horas.add((((h * 60 + m) % 720) + 720) % 720); };
  for (const re of DINHEIRO) for (const { groups: g } of s.matchAll(re)) dinheiro.add(Math.round((Number(g!.n) + (g!.c ? Number(g!.c) / 100 : 0)) * 100) / 100);
  for (const [, h, m] of s.matchAll(/<(\d+):(\d\d)>/g)) por(Number(h), Number(m));
  // A forma mais completa vem primeiro e sai da frase, para "seis menos quinze" não virar também "seis".
  for (const re of LEITORES.get(l)!) s = s.replace(re, (...x) => {
    const g = x.at(-1) as Record<string, string | undefined>, m = g.meia ? 30 : g.q || g.q2 ? 15 : Number(g.m ?? g.m2 ?? 0);
    por(g.doze ? 12 : Number(g.h), g.antes === 'halb' ? -30 : g.tres !== undefined ? -15 : g.antes ? -m : m);
    return ' |';
  });
  for (const { groups: g } of s.matchAll(FINS.get(l)!)) por(Number(g!.h), Number(g!.m ?? 0));
  return { horas: [...horas].sort((a, b) => a - b), dinheiro: [...dinheiro].sort((a, b) => a - b), numeros };
}

/** "sumiu": a frase tem hora ou valor, e a tradução nenhum que dê para ler. "falta": a tradução não tem uma das horas ou dos valores. "outro": ela tem uma hora ou um valor que ninguém disse. Dinheiro que não veio de nenhum número da frase é inventado, mesmo com o resto certo. */
export function compararValores(a: Valores, b: Valores): '' | 'falta' | 'sumiu' | 'outro' {
  let pior: '' | 'falta' | 'sumiu' = '';
  for (const q of ['horas', 'dinheiro'] as const) {
    if (a[q].every((x) => b[q].includes(x))) continue;
    if (b[q].some((x) => !a[q].includes(x))) return 'outro';
    // "Six forty-five" pode virar só os números, sem nada que diga que é hora.
    const solto = (x: number): boolean => b.numeros.includes(q === 'dinheiro' ? x : Math.floor(x / 60) || 12);
    if (!b[q].length && !a[q].some(solto)) pior = 'sumiu'; else pior ||= 'falta';
  }
  return b.dinheiro.some((x) => !a.dinheiro.includes(x) && !a.numeros.includes(x)) ? 'outro' : pior;
}

export const horaEscrita = (m: number): string => `${Math.floor(m / 60) || 12}:${String(m % 60).padStart(2, '0')}`;
export const valorEscrito = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ','));
