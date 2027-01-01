import { limparPontas, normalizar } from './texto';
import type { Lembrete } from './tipos';

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18,
  dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60,
};
export const NUM = `(\\d{1,3}|${Object.keys(NUMEROS).sort((a, b) => b.length - a.length).join('|')})`;
const DIAS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

export const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const paraNumero = (t: string) => (/^\d+$/.test(t) ? Number(t) : NUMEROS[t] ?? NaN);

/** O próximo dia que bate com o que a pessoa disse. Nulo para 31 de fevereiro. Sem mês, vale o próximo mês que tem esse dia. */
function proximaData(agora: Date, dia: number, mes?: number, ano?: number): Date | null {
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  // Até oito anos, por causa do 29 de fevereiro.
  for (let i = 0; i < (ano !== undefined ? 1 : mes !== undefined ? 9 : 12); i++) {
    const d = mes !== undefined ? new Date(ano ?? agora.getFullYear() + i, mes, dia) : new Date(agora.getFullYear(), agora.getMonth() + i, dia);
    if (d.getDate() === dia && (mes === undefined || d.getMonth() === mes) && (ano !== undefined || d >= hoje)) return d;
  }
  return null;
}

export interface Quando {
  quando: Date;
  /** O texto original sem o trecho de data e hora. */
  resto: string;
  repetir?: 'diario' | 'semanal' | 'mensal';
  /** A pessoa disse a que horas. Sem isto, só disse o dia. */
  comHora?: true;
  /** Disse uma data do calendário, como "dia 5" ou "5 de março". */
  data?: true;
}

/** Entende "daqui a 10 minutos", "amanhã às 9", "sexta às 15h30", "meio-dia"... Devolve null se não achar horário. */
export function extrairQuando(original: string, agora: Date): Quando | null {
  const texto = original.normalize('NFC');
  let norm = normalizar(texto);
  const cortes: Array<[number, number]> = [];
  const achar = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(norm);
    if (m) {
      cortes.push([m.index, m.index + m[0].length]);
      norm = norm.slice(0, m.index) + ' '.repeat(m[0].length) + norm.slice(m.index + m[0].length);
    }
    return m;
  };
  const montarResto = () => {
    let r = texto;
    for (const [i, f] of [...cortes].sort((a, b) => b[0] - a[0])) r = `${r.slice(0, i)} ${r.slice(f)}`;
    return limparPontas(r);
  };

  const meia = achar(/\b(?:daqui a|daqui|em) meia hora\b/);
  if (meia) return { quando: new Date(agora.getTime() + 30 * 60_000), resto: montarResto(), comHora: true };
  const rel = achar(new RegExp(`\\b(?:daqui a|daqui|em) ${NUM} ?(segundos?|seg|s|minutos?|min|horas?|h|dias?)( e meia)?\\b`));
  if (rel) {
    const n = paraNumero(rel[1]!);
    const u = rel[2]!;
    const ms = u.startsWith('s') ? 1000 : u.startsWith('m') ? 60_000 : u.startsWith('h') ? 3_600_000 : 86_400_000;
    const extra = rel[3] && ms === 3_600_000 ? 1_800_000 : 0;
    return { quando: new Date(agora.getTime() + n * ms + extra), resto: montarResto(), ...(ms < 86_400_000 ? { comHora: true as const } : {}) };
  }

  let somaDias: number | null = null;
  let repetir: Quando['repetir'];
  // "Todo dia 10" é uma vez por mês. "Todo dia 10h" é todo dia.
  const mensal = achar(/\btodo mes,? (?:n?o )?dia (\d{1,2}|primeiro)\b/) ?? achar(/\b(?:n?o )?dia (\d{1,2}|primeiro) de (?:todo|cada)(?: o)? mes\b/)
    ?? achar(/\btodo (?:santo )?dia (\d{1,2}|primeiro)\b(?! ?(?:h\b|horas?\b|:)| e meia\b)/);
  if (mensal) repetir = 'mensal';
  else if (achar(/\b(?:todo dia|todos os dias|diariamente)\b/)) repetir = 'diario';
  else if (/\b(?:toda|todo) (?:domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/.test(norm)) {
    repetir = 'semanal';
    achar(/\b(?:toda|todo)(?= )/);
  }
  const porExtenso = mensal ? null : achar(new RegExp(`\\b(?:n?o )?(?:dia )?(\\d{1,2}|primeiro) de (${MESES.join('|')})(?: de (\\d{4}))?\\b`));
  const comBarra = mensal || porExtenso ? null : achar(/\b(?:(?:n?o )?dia (\d{1,2})\/(\d{1,2})|(\d{2})\/(\d{2}))(?:\/(\d{4}|\d{2}))?\b/);
  const soODia = mensal ? mensal : porExtenso || comBarra ? null : achar(/\b(?:n?o )?dia (\d{1,2}|primeiro)\b(?! ?(?:h|horas?)\b)/);
  let data: Date | null = null;
  if (porExtenso ?? comBarra ?? soODia) {
    const dia = (t: string) => (t === 'primeiro' ? 1 : Number(t));
    data = porExtenso ? proximaData(agora, dia(porExtenso[1]!), MESES.indexOf(porExtenso[2]!), porExtenso[3] ? Number(porExtenso[3]) : undefined)
      : comBarra ? proximaData(agora, Number(comBarra[1] ?? comBarra[3]), Number(comBarra[2] ?? comBarra[4]) - 1, comBarra[5] ? Number(comBarra[5].padStart(4, '20')) : undefined)
        : proximaData(agora, dia(soODia![1]!));
    if (!data) return null;
    // "Sexta, dia 8": o número manda.
    achar(/\b(?:n[ao] |ess[ae] |proxim[ao] )?(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?(?: que vem| d?[ae] (?:outra |proxima )?semana(?: que vem)?)?\b/);
    somaDias = Math.round((Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()) - Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate())) / 86_400_000);
  } else if (achar(/\bdepois de amanha\b/)) somaDias = 2;
  else if (achar(/\bamanha\b/)) somaDias = 1;
  else if (achar(/\bhoje\b/)) somaDias = 0;
  else {
    const DIA = '(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?';
    // Na segunda, "terça da semana que vem" não é amanhã. A semana começa na segunda.
    const outra = achar(new RegExp(`\\b(?:n[ao] )?${DIA} (?:da |na )?(?:semana que vem|(?:outra|proxima) semana)\\b`))?.[1]
      ?? achar(new RegExp(`\\b(?:n?a )?semana que vem,? (?:n[ao] )?${DIA}\\b`))?.[1];
    const d = outra ? null : achar(new RegExp(`\\b(?:n[ao] |na proxima |no proximo |proxim[ao] )?${DIA}(?: que vem)?\\b`));
    if (outra) somaDias = ((8 - agora.getDay()) % 7 || 7) + (DIAS.indexOf(outra) + 6) % 7;
    else if (d) somaDias = (DIAS.indexOf(d[1]!) - agora.getDay() + 7) % 7 || 7;
  }

  let hora: number | null = null;
  let minuto = 0;
  if (achar(/\b(?:ao |a |as )?meio[- ]dia\b/)) hora = 12;
  else if (achar(/\b(?:a |as )?meia[- ]noite\b/)) hora = 24;
  else {
    const h =
      achar(new RegExp(`\\b(?:as|a|pelas|para as|pras) ${NUM}(?: ?(?:horas?|h|:)(?: ?(\\d{2}))?)?( e meia)?(?: da (manha|tarde|noite|madrugada))?(?!\\d|:\\d)\\b`)) ??
      achar(/\b(\d{1,2}) ?(?:horas?|h|:)(?: ?(\d{2}))?( e meia)?(?: da (manha|tarde|noite|madrugada))?\b/);
    if (h) {
      hora = paraNumero(h[1]!);
      minuto = h[3] ? 30 : h[2] ? Number(h[2]) : 0;
      if ((h[4] === 'noite' || h[4] === 'madrugada') && hora === 12) hora = 24;
      else if ((h[4] === 'tarde' || h[4] === 'noite') && hora < 12) hora += 12;
      // "Às quatro" sem mais nada é de tarde. De madrugada a pessoa diz, escreve 04:00 ou está falando de acordar.
      else if (!h[4] && hora >= 1 && hora <= 5 && !h[1]!.startsWith('0') && !/\b(?:acord\w*|despert\w*|alarme|madrugada|cedo|manhazinha)\b/.test(normalizar(texto))) hora += 12;
      if (hora > 24 || minuto > 59 || Number.isNaN(hora)) return null;
    }
  }
  // "Segunda de manhã", sem a hora. Só com um dia dito: "eu trabalho à noite" não é um horário.
  const parte = hora === null && (somaDias !== null || repetir) ? achar(/\b(?:de|pela|a) (manha|tarde|noite)(?: cedo)?\b/)?.[1] : undefined;
  if (parte) hora = parte === 'manha' ? 9 : parte === 'tarde' ? 14 : 20;
  if (hora === null && somaDias === null && !repetir) return null;

  const quando = new Date(agora);
  quando.setDate(quando.getDate() + (somaDias ?? 0));
  quando.setHours(hora ?? 9, minuto, 0, 0);
  if (somaDias === null && quando.getTime() <= agora.getTime()) quando.setDate(quando.getDate() + 1);
  if (repetir === 'mensal' && quando <= agora) quando.setTime(proximaVez({ quando: quando.toISOString(), repetir, noDia: quando.getDate() }, agora)!.getTime());
  return { quando, resto: montarResto(), ...(repetir ? { repetir } : {}), ...(hora === null ? {} : { comHora: true as const }), ...(data ? { data: true as const } : {}) };
}

type Repeticao = Pick<Lembrete, 'quando' | 'repetir' | 'noDia' | 'cada' | 'entre'>;

/** Quando um lembrete que repete toca de novo. Nulo se ele é de uma vez só. */
export function proximaVez(l: Repeticao, agora: Date): Date | null {
  const d = new Date(l.quando);
  if (l.cada) {
    const passo = l.cada * 60_000;
    d.setTime(d.getTime() + (Math.max(0, Math.floor((agora.getTime() - d.getTime()) / passo)) + 1) * passo);
    if (!l.entre) return d;
    const [de, ate] = l.entre;
    const h = d.getHours() + d.getMinutes() / 60;
    if (de < ate ? h >= de && h <= ate : h >= de || h <= ate) return d;
    if (h > de) d.setDate(d.getDate() + 1);
    d.setHours(de, 0, 0, 0);
    return d;
  }
  if (l.repetir === 'mensal') {
    const dia = l.noDia ?? d.getDate();
    for (let i = 0; ; i++) {
      // O dia 31 vira o último dia nos meses mais curtos.
      const x = new Date(d.getFullYear(), d.getMonth() + i, Math.min(dia, new Date(d.getFullYear(), d.getMonth() + i + 1, 0).getDate()), d.getHours(), d.getMinutes());
      if (x > agora && x > d) return x;
    }
  }
  if (!l.repetir) return null;
  do d.setDate(d.getDate() + (l.repetir === 'diario' ? 1 : 7)); while (d <= agora);
  return d;
}

export function falarRepeticao(l: Pick<Lembrete, 'repetir' | 'noDia' | 'cada' | 'entre'>): string {
  if (l.cada) {
    const vez = l.cada === 60 ? 'de hora em hora' : l.cada === 30 ? 'de meia em meia hora' : l.cada % 60 === 0 ? `a cada ${l.cada / 60} horas` : l.cada === 1 ? 'a cada minuto' : `a cada ${l.cada} minutos`;
    return `${vez}${l.entre ? `, das ${l.entre[0]}h às ${l.entre[1]}h` : ''}`;
  }
  return l.repetir === 'diario' ? 'todo dia' : l.repetir === 'semanal' ? 'toda semana' : l.repetir === 'mensal' ? `todo dia ${l.noDia ?? ''}`.trim() : '';
}

const DE_TANTO_EM_TANTO = new RegExp(`\\b(?:de (?:(hora) em hora|(meia) em meia hora|${NUM} em (?:\\d+ ?|\\p{L}+ )(minutos?|min|horas?|h))|a cada (?:(meia) hora|(?:${NUM} ?)?(minutos?|min|horas?|h)))\\b`, 'u');
/** "De hora em hora", "a cada 30 minutos", "a cada 2 horas das 8h às 18h". Nulo se não for isso. */
export function lerCada(original: string): { cada: number; entre?: [number, number]; resto: string } | null {
  const texto = original.normalize('NFC');
  const n = normalizar(texto);
  const m = DE_TANTO_EM_TANTO.exec(n);
  if (!m) return null;
  const cada = m[1] ? 60 : m[2] || m[5] ? 30 : paraNumero(m[3] ?? m[6] ?? '1') * ((m[4] ?? m[7])!.startsWith('h') ? 60 : 1);
  if (!(cada >= 1 && cada <= 24 * 60)) return null;
  const cortes: Array<[number, number]> = [[m.index, m.index + m[0].length]];
  const e = /\b(?:das|entre(?: as)?) (\d{1,2}) ?(?:h|horas?)?(?: da manha)? (?:as|ate as|e(?: as)?) (\d{1,2}) ?(?:h|horas?)?(?: da (tarde|noite))?\b/.exec(n);
  let entre: [number, number] | undefined;
  if (e) {
    const ate = Number(e[2]) + (e[3] && Number(e[2]) < 12 ? 12 : 0);
    if (Number(e[1]) <= 23 && ate <= 23 && Number(e[1]) !== ate) { entre = [Number(e[1]), ate]; cortes.push([e.index, e.index + e[0].length]); }
  }
  let resto = texto;
  for (const [i, f] of cortes.sort((a, b) => b[0] - a[0])) resto = `${resto.slice(0, i)} ${resto.slice(f)}`;
  return { cada, ...(entre ? { entre } : {}), resto: limparPontas(resto.replace(/\s+/g, ' ')) };
}

export interface Periodo { de: Date; /** Já fora do período. */ ate: Date; nome: string }

const TRECHO = `(?:hoje|(?:depois de )?amanha|(?:proxim[ao] )?(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?(?: que vem)?|dia (?:\\d{1,2}|primeiro)(?: de (?:${MESES.join('|')})|/\\d{1,2})?|\\d{1,2} de (?:${MESES.join('|')})|\\d{2}/\\d{2}|(?:proxima )?semana(?: que vem)?|(?:fim|final) de semana|mes)`;
/** Para montar frases como "o que eu tenho na sexta". */
export const PERIODO_DITO = `(?:(?:para|pra|pro|de|da|do|em|n?a|n?o|n?es[st][ae])(?: (?:a|o|es[st][ae]))? )?${TRECHO}`;

/** "amanhã", "sexta", "dia 5", "semana que vem", "2027-01-05". Nulo se não for um dia nem um período. */
export function lerPeriodo(texto: string, agora: Date): Periodo | null {
  const n = normalizar(texto);
  const dia = (soma: number, base = agora) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + soma);
  const hoje = dia(0);
  if (/\b(?:fim|final) de semana\b/.test(n)) {
    const sabado = dia(agora.getDay() === 0 ? -1 : 6 - agora.getDay());
    return { de: sabado < hoje ? hoje : sabado, ate: dia(2, sabado), nome: 'No fim de semana' };
  }
  if (/\bsemana\b/.test(n)) {
    const segunda = dia(agora.getDay() === 0 ? 1 : 8 - agora.getDay());
    return /\bproxima\b|\bque vem\b/.test(n) ? { de: segunda, ate: dia(7, segunda), nome: 'Na semana que vem' } : { de: hoje, ate: segunda, nome: 'Até domingo' };
  }
  if (/\bmes\b/.test(n)) return { de: hoje, ate: new Date(agora.getFullYear(), agora.getMonth() + 1, 1), nome: 'Até o fim do mês' };
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(n);
  const de = iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : extrairQuando(texto, agora)?.quando;
  if (!de || Number.isNaN(de.getTime())) return null;
  const nome = falarQuando(dia(0, de), agora).replace(/,? às 0h$/, '');
  return { de: dia(0, de), ate: dia(1, de), nome: nome[0]!.toUpperCase() + nome.slice(1) };
}

/** A hora que a própria pessoa disse, quando só há uma e ela é o horário do pedido. Em "uma hora antes do jogo das 21h" quem faz a conta é a IA. */
export function horaDita(pedido: string, agora: Date): Date | null {
  const n = normalizar(pedido).replace(/\bdepois de amanha\b/g, '');
  if (!/\b(?:as|pelas|pras|para as|daqui a?|meio[- ]dia|meia[- ]noite|em meia hora)\b/.test(n) || /\b(?:antes|depois|apos|ate|entre)\b/.test(n)) return null;
  const q = extrairQuando(pedido, agora);
  return q?.comHora && !extrairQuando(q.resto, agora) ? q.quando : null;
}

const EMPURRA = new RegExp(`^(?:em |por |mais )?(?:(meia hora)|${NUM} ?(minutos?|min|horas?|h|dias?|semanas?)( e meia)?)(?: (?:mais |para |pra )?(cedo|tarde|frente|depois|antes))?$`);
/** O novo horário de algo que já está marcado. "16h" fica no mesmo dia, "sexta" fica na mesma hora, e "uma hora" empurra. Nulo se não entender. */
export function novoHorario(marcado: Date, dito: string, agora: Date, antecipar = false): Date | null {
  const n = normalizar(dito).trim().replace(/[.!?]+$/, '');
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(n)) { const d = new Date(n.toUpperCase()); return Number.isNaN(d.getTime()) ? null : d; }
  const e = EMPURRA.exec(n);
  // "16h" é a hora do dia. Empurrar pede "uma hora", "2 horas" ou "2h mais tarde".
  if (e && (e[3] !== 'h' || e[5])) {
    const quanto = e[1] ? 0.5 : paraNumero(e[2]!) + (e[4] ? 0.5 : 0);
    const sinal = antecipar || e[5] === 'cedo' || e[5] === 'antes' ? -1 : 1;
    const u = e[1] ? 'h' : e[3]!;
    const d = new Date(marcado);
    if (/^[ds]/.test(u)) d.setDate(d.getDate() + sinal * quanto * (u[0] === 's' ? 7 : 1));
    else d.setTime(d.getTime() + sinal * quanto * (u[0] === 'h' ? 3_600_000 : 60_000));
    return d;
  }
  const q = extrairQuando(dito, agora);
  if (!q || q.repetir) return null;
  const disseODia = new RegExp(`\\b${TRECHO}\\b`).test(n) || /\b(?:daqui|em) /.test(n);
  const d = new Date(disseODia ? q.quando : marcado);
  const horas = q.comHora ? q.quando : marcado;
  d.setHours(horas.getHours(), horas.getMinutes(), 0, 0);
  return d;
}

export const diaDaSemana = (d: Date): string => d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');

/** "hoje às 15h", "amanhã às 9h30", "sexta, 02/01, às 8h" */
export function falarQuando(quando: Date, agora: Date): string {
  const dia0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dif = Math.round((dia0(quando) - dia0(agora)) / 86_400_000);
  const m = quando.getMinutes();
  const h = `${quando.getHours()}h${m ? String(m).padStart(2, '0') : ''}`;
  if (dif === 0) return `hoje às ${h}`;
  if (dif === 1) return `amanhã às ${h}`;
  return `${diaDaSemana(quando)}, ${String(quando.getDate()).padStart(2, '0')}/${String(quando.getMonth() + 1).padStart(2, '0')}, às ${h}`;
}

/** Quantos minutos antes de um compromisso ele avisa, se a pessoa não disser. */
export const AVISA_ANTES = 10;
export const MAIOR_ANTES = 7 * 1440;
/** Em cima da hora, o aviso fica para o começo: "daqui a 10 minutos" logo depois de marcar não ajuda. */
export const avisarQue = (inicio: Date, minutos: number, agora: Date): number => (inicio.getTime() - minutos * 60_000 > agora.getTime() ? minutos : 0);

const TEMPO_ANTES = new RegExp(`^(?:(?:com )?(?:uns |umas )?)?(?:(meia hora)|(?:n?a )?(vespera)|${NUM} ?(minutos?|min|horas?|h|dias?)) antes\\b|^(?:n?a )?(vespera)\\b`);
/** "uma hora antes" no começo do texto. */
export function lerAntes(texto: string): { minutos: number; resto: string } | null {
  const m = TEMPO_ANTES.exec(normalizar(texto));
  if (!m) return null;
  const minutos = m[1] ? 30 : m[2] || m[5] ? 1440 : paraNumero(m[3]!) * (m[4]!.startsWith('d') ? 1440 : m[4]!.startsWith('h') ? 60 : 1);
  return minutos > 0 && minutos <= MAIOR_ANTES ? { minutos, resto: texto.slice(m[0].length).trim() } : null;
}

export function falarAntes(minutos: number): string {
  const [n, um] = minutos % 1440 === 0 ? [minutos / 1440, 'dia'] : minutos % 60 === 0 ? [minutos / 60, 'hora'] : [minutos, 'minuto'];
  return minutos === 0 ? 'na hora' : `${n === 1 ? (um === 'hora' ? 'uma' : 'um') : n} ${um}${n === 1 ? '' : 's'} antes`;
}
