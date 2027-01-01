import { normalizar } from './texto';

/**
 * Como se diz em voz alta o que está escrito com número e símbolo. As vozes locais leem "R$ 1.250,00" como outra coisa.
 * Só muda o que elas erram: número inteiro simples, como "3 arquivos", fica como está. A tela e a legenda não passam por aqui.
 */
const ATE_19 = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
const GRUPOS: ReadonlyArray<readonly [string, string]> = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões'], ['trilhão', 'trilhões']];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ORDINAIS = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono', 'décimo'];

const noFeminino = (t: string): string => t.replace(/\bum$/, 'uma').replace(/\bdois$/, 'duas').replace(/entos\b/g, 'entas');
function ate999(n: number): string {
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100), d = n % 100;
  return [c ? CENTENAS[c]! : '', d >= 20 ? [DEZENAS[Math.floor(d / 10)]!, d % 10 ? ATE_19[d % 10]! : ''].filter(Boolean).join(' e ') : d ? ATE_19[d]! : ''].filter(Boolean).join(' e ');
}
/** 1250: "mil duzentos e cinquenta". Aceita até 999 trilhões. */
export function numeroPorExtenso(n: number, feminino = false): string {
  if (!n) return 'zero';
  const partes: Array<{ texto: string; valor: number }> = [];
  for (let i = 0, resto = n; resto; i++, resto = Math.floor(resto / 1000)) {
    const g = resto % 1000, dito = ate999(g);
    if (g) partes.unshift({ valor: g, texto: !i ? (feminino ? noFeminino(dito) : dito) : i === 1 ? (g === 1 ? 'mil' : `${feminino ? noFeminino(dito) : dito} mil`) : `${dito} ${GRUPOS[i]![g === 1 ? 0 : 1]}` });
  }
  // "Mil e duzentos", mas "mil duzentos e cinquenta".
  return partes.reduce((t, p, i) => (!i ? p.texto : `${t}${i === partes.length - 1 && (p.valor < 100 || p.valor % 100 === 0) ? ' e ' : ' '}${p.texto}`), '');
}

/** "1.250,90", "1250.9" e, do inglês, "1,250.90". Com vírgula e sem ponto, "12,345" é doze e pouco. */
function lerNumero(t: string): { inteiro: number; casas: string } | null {
  const m = /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/.exec(t) ?? /^([1-9]\d{0,2}(?:,\d{3})+)\.(\d+)$/.exec(t) ?? /^(\d+)(?:[.,](\d+))?$/.exec(t);
  if (!m) return null;
  const inteiro = Number(m[1]!.replace(/[.,]/g, ''));
  return inteiro < 1e15 ? { inteiro, casas: m[2] ?? '' } : null;
}
/** "12,5": "doze vírgula cinco". "3,05": "três vírgula zero cinco". */
function comVirgula(inteiro: number, casas: string, feminino = false): string {
  const util = casas.replace(/0+$/, '');
  if (!util) return numeroPorExtenso(inteiro, feminino);
  const zeros = /^0*/.exec(util)![0].length, resto = util.slice(zeros);
  return `${numeroPorExtenso(inteiro)} vírgula ${'zero '.repeat(zeros)}${resto.length > 3 ? [...resto].map((d) => ATE_19[Number(d)]).join(' ') : numeroPorExtenso(Number(resto))}`;
}

interface Moeda { um: string; varios: string; centavo: string; centavos: string; feminino?: true }
const MOEDAS: Readonly<Record<string, Moeda>> = {
  'R$': { um: 'real', varios: 'reais', centavo: 'centavo', centavos: 'centavos' },
  'US$': { um: 'dólar', varios: 'dólares', centavo: 'centavo', centavos: 'centavos' },
  '€': { um: 'euro', varios: 'euros', centavo: 'centavo', centavos: 'centavos' },
  '£': { um: 'libra', varios: 'libras', centavo: 'centavo', centavos: 'centavos', feminino: true },
};
function dinheiro(m: Moeda, numero: string, vezes: string): string | null {
  const v = lerNumero(numero);
  if (!v) return null;
  const { inteiro, casas } = v;
  // "Um milhão e meio de reais", "dois vírgula três bilhões de reais", "dez mil reais".
  if (vezes && vezes !== 'mil' && casas === '5' && inteiro) return `${numeroPorExtenso(inteiro)} ${vezes} e meio de ${m.varios}`;
  if (vezes) return `${comVirgula(inteiro, casas, m.feminino && vezes === 'mil')} ${vezes}${vezes === 'mil' ? '' : ' de'} ${m.varios}`;
  if (casas.length > 2) return `${comVirgula(inteiro, casas)} ${m.varios}`;
  const cent = Number(casas.padEnd(2, '0')), inteiros = `${numeroPorExtenso(inteiro, m.feminino)} ${inteiro && inteiro % 1e6 === 0 ? 'de ' : ''}${inteiro === 1 ? m.um : m.varios}`, centavos = `${numeroPorExtenso(cent)} ${cent === 1 ? m.centavo : m.centavos}`;
  return !cent ? inteiros : inteiro ? `${inteiros} e ${centavos}` : `${centavos}${m.um === 'real' ? '' : ` de ${m.um}`}`;
}

const MASCULINAS_EM_A = /^(?:dias?|mapas?|\w+(?:emas?|amas?|omas?)|planetas?|cometas?|sofas?)$/, FEMININAS = /^(?:\w+(?:as?|coes|cao|soes|sao|dades?|gens|gem)|vezes|vez|fotos?|partes?|noites?|tardes?|maes?|mulher(?:es)?|flores)$/;
/** "1.250 pessoas" é "mil duzentas e cinquenta". */
const ehFeminina = (palavra: string): boolean => { const p = normalizar(palavra); return FEMININAS.test(p) && !MASCULINAS_EM_A.test(p) && !/^(?:para|na|da|a|as|nas|das|toda|ja)$/.test(p); };

const UNIDADES: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/^°\s?C\b|^ºC\b|^°/, 'grau', 'graus'], [/^km\/h\b/i, 'quilômetro por hora', 'quilômetros por hora'], [/^kg\b/, 'quilo', 'quilos'], [/^km\b/, 'quilômetro', 'quilômetros'], [/^cm\b/, 'centímetro', 'centímetros'], [/^mm\b/, 'milímetro', 'milímetros'],
  [/^Mbps\b/, 'mega por segundo', 'megas por segundo'], [/^TB\b/, 'tera', 'teras'], [/^GB\b/, 'giga', 'gigas'], [/^MB\b/, 'mega', 'megas'], [/^KB\b/i, 'kilobyte', 'kilobytes'], [/^min\b/, 'minuto', 'minutos'], [/^(?:seg|s)\b(?!\/)/, 'segundo', 'segundos'],
];
const NUMERO = String.raw`[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?|[1-9]\d{0,2}(?:,\d{3})+\.\d+|\d+(?:[.,]\d+)?`, ENDERECO = /^(?:(?:1?\d?\d|2[0-4]\d|25[0-5])\.){3}(?:1?\d?\d|2[0-4]\d|25[0-5])$/;
/** Antes e depois não pode ter outro pedaço de número: endereço, versão, telefone e CPF ficam como estão. */
const SOLTO = String.raw`(?<![\p{L}\d/\\_@#=]|\d[.,:-])`, ACABA = String.raw`(?![\d]|[.,:/-]\d)`;
const DINHEIRO = new RegExp(`(-\\s?)?(R\\$|US\\$|€|£)\\s?(${NUMERO})${ACABA}(?:\\s(mil|milh(?:ão|ões)|bilh(?:ão|ões)|trilh(?:ão|ões))(?!\\p{L}))?(?:\\s?/\\s?(mês|ano|dia|hora|semana|h)(?!\\p{L}))?`, 'gu');
const QUANTIA = new RegExp(`${SOLTO}(-)?(${NUMERO})${ACABA}(\\s?%|\\s?(?:°\\s?C|ºC|°|km/h|Mbps|[kKMGT]B|kg|km|cm|mm|min|seg|s)(?![\\p{L}\\d/]))?`, 'gu');
const HORA = /(?<![\p{L}\d.,:/-])([01]?\d|2[0-4])h(?:([0-5]\d)(?:min)?)?(?![\p{L}\d])/gu, HORA_DE_RELOGIO = /(?<=(?:^|[^\p{L}])(?:às|as|até|das|pelas|desde|de|a)\s)([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/giu;
const DATA = /(?<![\d/.-])(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/((?:19|20)\d{2})(?![\d/])/g, DIA = /(?<=(?:^|[^\p{L}])(?:dias?|em|até|desde|de|no|segunda|terça|quarta|quinta|sexta|feira|sábado|domingo|hoje|amanhã|ontem),?\s)(0?[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])(?![\d/])/giu;
const hora = (h: number, m: number): string => (h % 24 === 0 ? (m ? `meia-noite e ${numeroPorExtenso(m)}` : 'meia-noite') : `${numeroPorExtenso(h, true)} ${h === 1 ? 'hora' : 'horas'}${m ? ` e ${numeroPorExtenso(m)}` : ''}`);
const dia = (d: string, m: string): string => `${Number(d) === 1 ? 'primeiro' : numeroPorExtenso(Number(d))} de ${MESES[Number(m) - 1]!}`;

export function comoSeFala(texto: string): string {
  if (!/\d/.test(texto)) return texto;
  return texto
    .replace(DINHEIRO, (tudo, menos: string | undefined, sinal: string, numero: string, vezes: string | undefined, cada: string | undefined) => {
      const dito = dinheiro(MOEDAS[sinal]!, numero, vezes ?? '');
      return dito ? `${menos ? 'menos ' : ''}${dito}${cada ? ` por ${cada === 'h' ? 'hora' : cada}` : ''}` : tudo;
    })
    .replace(DATA, (_t, d: string, m: string, a: string) => `${dia(d, m)} de ${a}`)
    .replace(DIA, (_t, d: string, m: string) => dia(d, m))
    .replace(HORA, (_t, h: string, m: string | undefined) => hora(Number(h), Number(m ?? 0)))
    .replace(HORA_DE_RELOGIO, (_t, h: string, m: string) => hora(Number(h), Number(m)))
    .replace(/(?<![\p{L}\d.,])(\d{1,2})([ºª])(?![\p{L}\d])/gu, (tudo, n: string, g: string) => { const o = ORDINAIS[Number(n)]; return o ? (g === 'ª' ? o.replace(/o$/, 'a') : o) : tudo; })
    .replace(QUANTIA, (tudo: string, menos: string | undefined, numero: string, unidade: string | undefined, onde: number, inteiro: string) => {
      const v = lerNumero(numero), u = unidade?.trim(), junto = /\D/.test(numero);
      if (!v || (!junto && !u) || ENDERECO.test(numero)) return tudo;
      // "1.5" é versão ou inglês: sem unidade do lado, fica como está.
      if (!u && /^\d+\.\d{1,2}$|^\d+\.\d{4,}$/.test(numero)) return tudo;
      const nome = u === '%' ? 'por cento' : u ? UNIDADES.find(([r]) => r.test(u)) : undefined, depois = /^\s(?:(?:novas?|outras?|boas?)\s)?(\p{L}+)/u.exec(inteiro.slice(onde + tudo.length))?.[1] ?? '';
      const dito = comVirgula(v.inteiro, v.casas, !u && ehFeminina(depois)), um = v.inteiro === 1 || (v.inteiro === 0 && !!v.casas);
      return `${menos ? 'menos ' : ''}${dito}${typeof nome === 'string' ? ` ${nome}` : nome ? ` ${um ? nome[1] : nome[2]}` : ''}`;
    });
}
