import { limparPontas, normalizar } from './texto';

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18,
  dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60,
};
const NUM = `(\\d{1,3}|${Object.keys(NUMEROS).sort((a, b) => b.length - a.length).join('|')})`;
const DIAS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

const paraNumero = (t: string) => (/^\d+$/.test(t) ? Number(t) : NUMEROS[t] ?? NaN);

export interface Quando {
  quando: Date;
  /** O texto original sem o trecho de data e hora. */
  resto: string;
  repetir?: 'diario' | 'semanal';
  /** A pessoa disse a que horas. Sem isto, só disse o dia. */
  comHora?: true;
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
  if (achar(/\b(?:todo dia|todos os dias|diariamente)\b/)) repetir = 'diario';
  else if (/\b(?:toda|todo) (?:domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/.test(norm)) {
    repetir = 'semanal';
    achar(/\b(?:toda|todo)(?= )/);
  }
  if (achar(/\bdepois de amanha\b/)) somaDias = 2;
  else if (achar(/\bamanha\b/)) somaDias = 1;
  else if (achar(/\bhoje\b/)) somaDias = 0;
  else {
    const d = achar(/\b(?:n[ao] |na proxima |no proximo |proxim[ao] )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?\b/);
    if (d) somaDias = (DIAS.indexOf(d[1]!) - agora.getDay() + 7) % 7 || 7;
  }

  let hora: number | null = null;
  let minuto = 0;
  if (achar(/\b(?:ao |a |as )?meio[- ]dia\b/)) hora = 12;
  else if (achar(/\b(?:a |as )?meia[- ]noite\b/)) hora = 24;
  else {
    const h =
      achar(new RegExp(`\\b(?:as|a|pelas|para as|pras) ${NUM}(?: ?(?:h|horas?|:) ?(\\d{2})?)?( e meia)?(?: da (manha|tarde|noite|madrugada))?(?![\\d:])\\b`)) ??
      achar(/\b(\d{1,2}) ?(?:h|horas?|:) ?(\d{2})?( e meia)?(?: da (manha|tarde|noite|madrugada))?\b/);
    if (h) {
      hora = paraNumero(h[1]!);
      minuto = h[3] ? 30 : h[2] ? Number(h[2]) : 0;
      if ((h[4] === 'tarde' || h[4] === 'noite') && hora < 12) hora += 12;
      // "Às quatro" sem mais nada é de tarde. De madrugada a pessoa diz, escreve 04:00 ou está falando de acordar.
      else if (!h[4] && hora >= 1 && hora <= 5 && !h[1]!.startsWith('0') && !/\b(?:acord\w*|despert\w*|alarme|madrugada|cedo|manhazinha)\b/.test(normalizar(texto))) hora += 12;
      if (hora > 24 || minuto > 59 || Number.isNaN(hora)) return null;
    }
  }
  if (hora === null && somaDias === null && !repetir) return null;

  const quando = new Date(agora);
  quando.setDate(quando.getDate() + (somaDias ?? 0));
  quando.setHours(hora ?? 9, minuto, 0, 0);
  if (somaDias === null && quando.getTime() <= agora.getTime()) quando.setDate(quando.getDate() + 1);
  return { quando, resto: montarResto(), ...(repetir ? { repetir } : {}), ...(hora === null ? {} : { comHora: true as const }) };
}

/** A hora que a própria pessoa disse, quando só há uma e ela é o horário do pedido. Em "uma hora antes do jogo das 21h" quem faz a conta é a IA. */
export function horaDita(pedido: string, agora: Date): Date | null {
  const n = normalizar(pedido).replace(/\bdepois de amanha\b/g, '');
  if (!/\b(?:as|pelas|pras|para as|daqui a?|meio[- ]dia|meia[- ]noite|em meia hora)\b/.test(n) || /\b(?:antes|depois|apos|ate|entre)\b/.test(n)) return null;
  const q = extrairQuando(pedido, agora);
  return q?.comHora && !extrairQuando(q.resto, agora) ? q.quando : null;
}

/** "hoje às 15h", "amanhã às 9h30", "sexta, 02/01, às 8h" */
export function falarQuando(quando: Date, agora: Date): string {
  const dia0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dif = Math.round((dia0(quando) - dia0(agora)) / 86_400_000);
  const m = quando.getMinutes();
  const h = `${quando.getHours()}h${m ? String(m).padStart(2, '0') : ''}`;
  if (dif === 0) return `hoje às ${h}`;
  if (dif === 1) return `amanhã às ${h}`;
  const nome = quando.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  return `${nome}, ${String(quando.getDate()).padStart(2, '0')}/${String(quando.getMonth() + 1).padStart(2, '0')}, às ${h}`;
}
