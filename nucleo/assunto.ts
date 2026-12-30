import { normalizar } from './texto';

/** O que dá para tirar de "a planilha de gastos de novembro": tipo, época e o assunto em si. */
export interface Assunto { palavras: string[]; tipos: string[]; epoca: { de: number; ate: number; marcas: string[]; mes: string | null } | null }

const TEXTOS = ['.docx', '.doc', '.pdf', '.odt', '.txt', '.md', '.rtf'];
const TIPOS: Array<[RegExp, string[]]> = [
  [/^planilhas?$/, ['.xlsx', '.xls', '.xlsm', '.csv', '.ods']], [/^pdfs?$/, ['.pdf']], [/^(?:documentos?|textos?|words?)$/, TEXTOS],
  [/^(?:apresentacao|apresentacoes|slides?|powerpoints?)$/, ['.pptx', '.ppt', '.odp', '.pdf']],
  [/^(?:fotos?|imagem|imagens|prints?)$/, ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic']],
  [/^videos?$/, ['.mp4', '.mkv', '.mov', '.webm', '.avi']], [/^(?:audios?|musicas?)$/, ['.mp3', '.wav', '.m4a', '.ogg', '.flac']],
];
/** Tudo o que esta busca mostra. Programa, código e arquivo de sistema não entram. */
export const DOCUMENTOS = new Set(TIPOS.flatMap(([, t]) => t));
export const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const VAZIAS = new Set('a o as os um uma uns umas de do da dos das no na nos nas em com por para pra pro que e ou ao aos meu minha meus minhas seu sua aquele aquela aqueles aquelas esse essa este esta isso eu a gente nos ele ela foi era tem tinha fala falava falando fiz fez salvei salvo guardei guardado mandou mandaram recebi sobre arquivo arquivos chamado chamada nome acha achar ache procura procure encontra encontre busca busque cade onde mim favor'.split(' '));

export function separarPalavras(t: string): string[] {
  return normalizar(t.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).split(/[^a-z0-9]+/).filter(Boolean);
}

/** Sem o plural: "contratos" acha "contrato", e "locações" acha "locação". */
export function raiz(p: string): string {
  if (p.length < 5) return p;
  return p.replace(/oes$/, 'ao').replace(/([aeou])is$/, '$1l').replace(/([rz])es$/, '$1').replace(/s$/, '');
}

export function lerAssunto(pedido: string, agora: Date): Assunto {
  const [a, m, d] = [agora.getFullYear(), agora.getMonth(), agora.getDate()];
  let texto = ` ${pedido.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  let epoca: Assunto['epoca'] = null;
  const usar = (de: Date, ate: Date, marcas: string[] = [], mes: string | null = null) => { epoca = { de: de.getTime(), ate: ate.getTime(), marcas, mes }; };
  const tirar = (re: RegExp): RegExpExecArray | null => { const r = epoca ? null : re.exec(texto); if (r) texto = texto.replace(re, ' '); return r; };
  const semana = d - ((agora.getDay() + 6) % 7);

  if (tirar(/ (?:de )?hoje(?= )/)) usar(new Date(a, m, d), new Date(a, m, d + 1));
  if (tirar(/ (?:de )?anteontem(?= )/)) usar(new Date(a, m, d - 2), new Date(a, m, d - 1));
  if (tirar(/ (?:de )?ontem(?= )/)) usar(new Date(a, m, d - 1), new Date(a, m, d));
  if (tirar(/ (?:d?a )?semana passada(?= )/)) usar(new Date(a, m, semana - 7), new Date(a, m, semana));
  if (tirar(/ (?:d?essa|d?esta) semana(?= )/)) usar(new Date(a, m, semana), new Date(a, m, semana + 7));
  // "Marco" sem cedilha é nome de gente.
  const mes = tirar(/ (?:de |em |do m[eê]s de )?(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: (?:de |do )?(20\d\d|ano passado|passado))?(?= )/);
  const doMes = (n: number, ano: number) => {
    const n2 = String(n + 1).padStart(2, '0');
    usar(new Date(ano, n, 1), new Date(ano, n + 1, 1), [`${ano} ${n2}`, `${n2} ${ano}`, `${ano}${n2}`, `${n2}${ano}`, MESES[n]!], MESES[n]!);
  };
  if (mes) {
    const n = MESES.indexOf(normalizar(mes[1]!));
    doMes(n, /^20/.test(mes[2] ?? '') ? Number(mes[2]) : mes[2] === 'ano passado' ? a - 1 : n > m ? a - 1 : a);
  }
  if (tirar(/ (?:do )?m[eê]s passado(?= )/)) { const x = new Date(a, m - 1, 1); doMes(x.getMonth(), x.getFullYear()); }
  if (tirar(/ (?:d?esse|d?este) m[eê]s(?= )/)) doMes(m, a);
  const ano = tirar(/ (?:de |do |em )?(ano passado|(?:d?esse|d?este) ano|20\d\d)(?= )/);
  if (ano) { const x = /^20/.test(ano[1]!) ? Number(ano[1]) : ano[1] === 'ano passado' ? a - 1 : a; usar(new Date(x, 0, 1), new Date(x + 1, 0, 1), [String(x)]); }

  const tipos: string[] = [];
  const palavras = new Set<string>();
  for (const p of separarPalavras(texto)) {
    const tipo = TIPOS.find(([re]) => re.test(p));
    if (tipo) tipos.push(...tipo[1]); else if (!VAZIAS.has(p) && (p.length > 1 || /\d/.test(p))) palavras.add(p);
  }
  return { palavras: [...palavras].slice(0, 8), tipos: [...new Set(tipos)], epoca };
}

/** "abre o segundo", depois de uma lista. */
export function numeroDito(texto: string): number | null {
  const m = /^(?:o |a )?(?:numero |item |arquivo )?(?:([1-9]|10)|(primeir|segund|terceir|quart|quint|sext|setim|oitav|non|decim)[oa]|(um|dois|tres|quatro|cinco|seis|sete|oito|nove|dez))$/.exec(normalizar(texto).replace(/[.!?]+$/, '').trim());
  if (!m) return null;
  return m[1] ? Number(m[1]) : 1 + (m[2] ? ['primeir', 'segund', 'terceir', 'quart', 'quint', 'sext', 'setim', 'oitav', 'non', 'decim'].indexOf(m[2]) : ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez'].indexOf(m[3]!));
}
