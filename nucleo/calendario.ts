import { extrairQuando, MESES } from './datas';
import { limparPontas, normalizar } from './texto';

const domingo = (ano: number, mes: number, qual: number): Date => { const d = new Date(ano, mes, 1); return new Date(ano, mes, 1 + ((7 - d.getDay()) % 7) + 7 * (qual - 1)); };
/** Conta de Meeus para o calendário de hoje. */
const pascoa = (ano: number): Date => {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const t = h + l - 7 * m + 114;
  return new Date(ano, Math.floor(t / 31) - 1, (t % 31) + 1);
};
const daPascoa = (soma: number) => (ano: number): Date => { const p = pascoa(ano); return new Date(ano, p.getMonth(), p.getDate() + soma); };
const fixo = (dia: number, mes: number) => (ano: number): Date => new Date(ano, mes - 1, dia);

const DATAS: Array<[RegExp, string, (ano: number) => Date]> = [
  [/^vespera de natal$/, 'Véspera de Natal', fixo(24, 12)],
  [/^(?:dia de )?natal$/, 'Natal', fixo(25, 12)],
  [/^(?:reveillon|vespera de ano novo|virada do ano)$/, 'Réveillon', fixo(31, 12)],
  [/^(?:dia de )?ano novo$/, 'Ano Novo', fixo(1, 1)],
  [/^(?:terca de )?carnaval$/, 'Terça de Carnaval', daPascoa(-47)],
  [/^quarta(?:[- ]feira)? de cinzas$/, 'Quarta-feira de Cinzas', daPascoa(-46)],
  [/^sexta(?:[- ]feira)? santa$/, 'Sexta-feira Santa', daPascoa(-2)],
  [/^(?:domingo de )?pascoa$/, 'Páscoa', pascoa],
  [/^corpus christi$/, 'Corpus Christi', daPascoa(60)],
  [/^(?:dia de )?tiradentes$/, 'Tiradentes', fixo(21, 4)],
  [/^dia d[oe]s? trabalh(?:o|ador|adores)$/, 'Dia do Trabalho', fixo(1, 5)],
  [/^dia das maes$/, 'Dia das Mães', (a) => domingo(a, 4, 2)],
  [/^dia dos namorados$/, 'Dia dos Namorados', fixo(12, 6)],
  [/^(?:dia de |festa de )?sao joao$/, 'São João', fixo(24, 6)],
  [/^dia dos pais$/, 'Dia dos Pais', (a) => domingo(a, 7, 2)],
  [/^(?:dia da )?independencia(?: do brasil)?$/, 'Independência', fixo(7, 9)],
  [/^dia das criancas$/, 'Dia das Crianças', fixo(12, 10)],
  [/^(?:halloween|dia das bruxas)$/, 'Halloween', fixo(31, 10)],
  [/^(?:dia de )?finados$/, 'Finados', fixo(2, 11)],
  [/^proclamacao da republica$/, 'Proclamação da República', fixo(15, 11)],
  [/^(?:dia da )?consciencia negra$/, 'Consciência Negra', fixo(20, 11)],
  [/^black friday$/, 'Black Friday', (a) => { const d = new Date(a, 10, 1); return new Date(a, 10, 1 + ((4 - d.getDay() + 7) % 7) + 22); }],
];

/** "7 de setembro de 2027", "25/12", "amanhã", "sexta", "Páscoa", "natal de 2030". Nulo se não for um dia. */
export function lerDia(dito: string, agora: Date): { dia: Date; nome: string } | null {
  const n = limparPontas(normalizar(dito)).replace(/^(?:o|a) /, '');
  const m = /^(.+?)(?: d(?:e|o ano de) (\d{4})| (dest[ea] ano|do ano que vem))?$/.exec(n);
  const data = m && DATAS.find(([r]) => r.test(m[1]!));
  if (data) {
    const este = agora.getFullYear();
    const hoje = new Date(este, agora.getMonth(), agora.getDate());
    const ano = m[2] ? Number(m[2]) : m[3] ? este + (m[3].startsWith('do') ? 1 : 0) : data[2](este) >= hoje ? este : este + 1;
    return { dia: data[2](ano), nome: data[1] };
  }
  const q = extrairQuando(n, agora);
  if (!q || q.comHora || q.repetir || q.resto) return null;
  return { dia: new Date(q.quando.getFullYear(), q.quando.getMonth(), q.quando.getDate()), nome: '' };
}

const DIAS = ['num domingo', 'numa segunda-feira', 'numa terça-feira', 'numa quarta-feira', 'numa quinta-feira', 'numa sexta-feira', 'num sábado'];
const NOMES_DOS_MESES = MESES.map((x) => (x === 'marco' ? 'março' : x));

export function falarDia({ dia, nome }: { dia: Date; nome: string }, agora: Date): string {
  const faltam = Math.round((Date.UTC(dia.getFullYear(), dia.getMonth(), dia.getDate()) - Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate())) / 86_400_000);
  const data = `${dia.getDate() === 1 ? '1º' : dia.getDate()} de ${NOMES_DOS_MESES[dia.getMonth()]} de ${dia.getFullYear()}`;
  const conta = faltam === 0 ? 'É hoje.' : faltam === 1 ? 'É amanhã.' : faltam > 0 ? `Faltam ${faltam.toLocaleString('pt-BR')} dias.` : faltam === -1 ? 'Foi ontem.' : `Faz ${(-faltam).toLocaleString('pt-BR')} dias.`;
  return `${nome ? `${nome}: ` : ''}${data} ${faltam < 0 ? 'caiu' : 'cai'} ${DIAS[dia.getDay()]}. ${conta}`;
}

const PERGUNTAS = [
  /^(?:em )?(?:que|qual) dia da semana (?:(?:vai )?(?:cai|cair|e|ser|sera|foi|caiu) )?(?:em |n[oa] )?(.+)$/,
  /^(?:(?:em )?que dia|quando) (?:cai|vai cair|e|vai ser|sera|foi) (.+)$/,
  /^(?:quant[oa]s (?:dias|semanas) (?:faltam?|tem|sao)|faltam? quant[oa]s (?:dias|semanas)|quanto(?: tempo)? falta|falta quanto(?: tempo)?) (?:para|pra|pro|ate) (.+)$/,
  /^quantos dias (?:para|pra|pro|ate) (.+)$/,
  /^(.+?) (?:cai|vai cair|caiu|vai ser|e|foi) (?:em )?que dia(?: da semana)?$/,
];

/** Pergunta de calendário. Uma IA pequena erra essa conta com muita certeza. */
export function interpretarCalendario(texto: string, agora: Date): { acao: 'calendario'; args: { data: string } } | null {
  const n = limparPontas(normalizar(texto));
  for (const r of PERGUNTAS) {
    const dito = r.exec(n)?.[1];
    if (dito && lerDia(dito, agora)) return { acao: 'calendario', args: { data: dito } };
  }
  return null;
}
