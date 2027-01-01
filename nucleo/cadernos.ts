import { interpretarGasto } from './gastoComIa';
import { lerValor } from './consultas';
import { MESES } from './datas';
import type { Deposito } from './deposito';
import { ErroFerramenta } from './ferramentas/registro';
import { umaLinha } from './habilidades';
import type { Pedido } from './intencoes';
import { diaLocal } from './rotinas';
import { limparPontas, normalizar } from './texto';
import { novoId } from './tipos';

/** Um número que a pessoa anotou. `dia` é o dia dela, como "2027-01-31". */
export interface Anotacao { id: string; dia: string; valor: number; oQue: string; grupo?: string; /** O extrato de onde ela veio. */ de?: string }
/**
 * Números que a pessoa acompanha: gastos, peso, quilômetros. Em `soma`, o que importa é o total do período;
 * em `medida`, o último valor. `meta` é o limite ou o alvo do mês, ou o valor onde ela quer chegar em uma medida.
 */
export interface Caderno { id: string; nome: string; unidade: string; conta: 'soma' | 'medida'; meta?: number; anotacoes: Anotacao[]; /** A categoria que a pessoa disse que um lugar tem. Vale para o que vier depois. */ lugares?: Array<{ nome: string; grupo: string }> }

export const MAX_CADERNOS = 30;
export const MAX_ANOTACOES = 5000;
const MAX_LUGARES = 300;
const MAIOR = 1e12;
const ID = /^[\w-]{4,60}$/, DIA = /^\d{4}-\d{2}-\d{2}$/;
const linha = (v: unknown, max: number): string => (typeof v === 'string' ? umaLinha(v, max) : '');
const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAIOR;

export function cadernosDoDisco(v: unknown): Caderno[] {
  const saida: Caderno[] = [];
  for (const x of (Array.isArray(v) ? v : []) as Array<Partial<Caderno> | null>) {
    const nome = linha(x?.nome, 40);
    if (!x || !nome || saida.length >= MAX_CADERNOS || typeof x.id !== 'string' || !ID.test(x.id) || saida.some((c) => c.id === x.id)) continue;
    saida.push({
      id: x.id, nome, unidade: linha(x.unidade, 12), conta: x.conta === 'medida' ? 'medida' : 'soma', ...(numero(x.meta) && x.meta > 0 ? { meta: x.meta } : {}),
      anotacoes: emOrdem((Array.isArray(x.anotacoes) ? x.anotacoes : []).flatMap((a): Anotacao[] => {
        const grupo = linha(a?.grupo, 30), de = typeof a?.de === 'string' && ID.test(a.de) ? a.de : '';
        return a && typeof a.id === 'string' && ID.test(a.id) && typeof a.dia === 'string' && DIA.test(a.dia) && numero(a.valor) ? [{ id: a.id, dia: a.dia, valor: a.valor, oQue: linha(a.oQue, 80), ...(grupo ? { grupo } : {}), ...(de ? { de } : {}) }] : [];
      })).slice(-MAX_ANOTACOES),
      ...comLugares((Array.isArray(x.lugares) ? x.lugares : []).flatMap((l) => { const [nome, grupo] = [linha(l?.nome, 80), linha(l?.grupo, 30)]; return nome && grupo ? [{ nome, grupo }] : []; })),
    });
  }
  return saida;
}
const comLugares = (l: NonNullable<Caderno['lugares']>): Pick<Caderno, 'lugares'> => (l.length ? { lugares: l.slice(-MAX_LUGARES) } : {});
/** Da mais antiga para a mais nova. No mesmo dia, vale a ordem em que foram ditas. */
export const emOrdem = (l: readonly Anotacao[]): Anotacao[] => [...l].sort((a, b) => a.dia.localeCompare(b.dia));

/** Os nomes que as pessoas dão para a mesma coisa. */
const APELIDOS: Array<[RegExp, string]> = [
  [/^(?:gastos?|despesas?|contas?|compras?|dinheiro que (?:saiu|gastei))$/, 'Gastos'], [/^(?:ganhos?|receitas?|entradas?|recebidos?|renda)$/, 'Ganhos'], [/^(?:peso|pesagem|meu corpo)$/, 'Peso'],
];
const chave = (t: string): string => normalizar(t).replace(/^(?:(?:o|a|os|as|do|da|dos|das|de|no|na|nos|nas|meus?|minhas?|caderno) )+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** "meus gastos", "caderno de despesas" e "Gasto" são o mesmo caderno. */
export function nomeDoCaderno(dito: string): string {
  const q = chave(dito);
  const certo = APELIDOS.find(([r]) => r.test(q))?.[1];
  if (certo) return certo;
  const limpo = umaLinha(limparPontas(dito).replace(/^(?:(?:o|a|os|as|d[oa]s?|de|n[oa]s?|meus?|minhas?|caderno)\s+)+/i, ''), 40);
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}
const raiz = (t: string): string => chave(t).replace(/s$/, '');
export function procurarCaderno(lista: readonly Caderno[], dito: string): Caderno | undefined {
  const q = raiz(nomeDoCaderno(dito));
  return lista.find((c) => c.id === dito || raiz(c.nome) === q) ?? (q.length > 2 ? lista.find((c) => ` ${chave(c.nome)} `.includes(` ${q}`)) : undefined);
}
export function acharCaderno(lista: readonly Caderno[], dito: string): Caderno {
  const c = procurarCaderno(lista, dito);
  if (c) return c;
  throw new ErroFerramenta(lista.length ? `Não achei esse caderno. Os seus são: ${lista.map((x) => x.nome).join(', ')}.` : 'Você ainda não tem cadernos. Diga, por exemplo, "gastei 50 reais no mercado" ou "meu peso é 72,5".');
}

const emReais = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ');
export const falarValor = (v: number, unidade: string): string => {
  if (unidade === 'R$') return emReais(v);
  const n = v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return unidade ? `${n} ${unidade}` : n;
};

const ATE_19 = ['zero', 'um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const POR_EXTENSO = new Map<string, number>([
  ...ATE_19.map((p, i): [string, number] => [p, i]), ['uma', 1], ['duas', 2], ['catorze', 14],
  ...['vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa', 'cem'].map((p, i): [string, number] => [p, (i + 2) * 10]),
  ...['cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'].map((p, i): [string, number] => [p, (i + 1) * 100]),
]);
const PALAVRA_DE_NUMERO = `(?:${[...POR_EXTENSO.keys()].join('|')}|mil)`;
/** Um valor do jeito que se escreve ou se fala: "1.250,50", "50", "2 mil", "cento e vinte". Normalizado, sem acento. */
const VALOR = `(?:\\d[\\d.,]*(?: mil)?|${PALAVRA_DE_NUMERO}(?: (?:e )?${PALAVRA_DE_NUMERO})*)`;

/** "cento e vinte e três", "dois mil e quinhentos". Nulo quando não é um número. */
function porExtenso(t: string): number | null {
  let total = 0, parte = 0;
  for (const p of t.split(/\s+/)) {
    if (p === 'e') continue;
    if (p === 'mil') { total += (parte || 1) * 1000; parte = 0; continue; }
    const v = POR_EXTENSO.get(p);
    if (v === undefined) return null;
    parte += v;
  }
  return total + parte || null;
}
export const valorDito = (dito: string): number | null => { const n = normalizar(dito).trim(); return lerValor(n) ?? porExtenso(n); };

const MOEDA = '(?:reais|real|contos?|pilas?|r\\$)';
/** "50 reais e 30 centavos", "R$ 1.200" e "cinquenta". O que sobra depois volta junto. */
function valorNoComeco(n: string): { valor: number; moeda: boolean; fim: number } | null {
  const m = new RegExp(`^(r\\$ ?)?(${VALOR})(?: (${MOEDA}))?(?: e (${VALOR}) centavos?)?(?= |$)`).exec(n);
  const valor = m ? valorDito(m[2]!) : null;
  if (!m || valor === null) return null;
  const centavos = m[4] ? valorDito(m[4]) ?? 0 : 0;
  return { valor: valor + (centavos < 100 ? centavos / 100 : 0), moeda: Boolean(m[1] ?? m[3]), fim: m[0].length };
}

const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const DIA_DITO = `(?:hoje|ontem|anteontem|(?:n?o )?dia \\d{1,2}(?: de (?:${MESES.join('|')})|/\\d{1,2})?|(?:n?[oa] )?(?:${SEMANA.join('|')})(?:[- ]feira)?(?: passad[oa])?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2})`;
/** Um dia que já passou: "ontem", "dia 3", "segunda". Sem nada, hoje. Nulo se não der para entender. */
export function diaQuePassou(dito: string, agora: Date): string | null {
  const n = normalizar(dito).trim().replace(/^(?:n?[oa] )/, '');
  const ha = (dias: number): string => diaLocal(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - dias));
  if (!n || n === 'hoje') return ha(0);
  if (n === 'ontem') return ha(1);
  if (n === 'anteontem') return ha(2);
  const s = SEMANA.findIndex((d) => n.startsWith(d));
  if (s >= 0) return ha((agora.getDay() - s + 7) % 7 || 7);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(n);
  if (iso) { const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])); return diaLocal(d) === iso[0] && d <= agora ? iso[0] : null; }
  const m = new RegExp(`^(?:dia )?(\\d{1,2})(?: de (${MESES.join('|')})|/(\\d{1,2}))?$`).exec(n);
  if (!m) return null;
  const mes = m[2] ? MESES.indexOf(m[2]) : m[3] ? Number(m[3]) - 1 : agora.getMonth();
  const temMes = Boolean(m[2] ?? m[3]);
  const d = new Date(agora.getFullYear(), mes, Number(m[1]));
  if (d.getMonth() !== mes || d.getDate() !== Number(m[1])) return null;
  if (d > agora) { if (temMes) d.setFullYear(d.getFullYear() - 1); else d.setMonth(d.getMonth() - 1); }
  return d.getDate() === Number(m[1]) ? diaLocal(d) : null;
}

/** De um dia até o outro, contando os dois. `nome` completa a frase: "em janeiro", "nesta semana". */
export interface Trecho { de: string; ate: string; nome: string; /** O tamanho do período, para escolher como desenhar. */ tipo: 'dia' | 'semana' | 'mes' | 'ano' | 'tudo' }
const nomeDoMes = (i: number): string => (MESES[i] === 'marco' ? 'março' : MESES[i]!);
export function trechoDito(dito: string, agora: Date): Trecho | null {
  const n = normalizar(dito).replace(/^(?:n?[oa]s?|n?ess[ea]s?|n?est[ea]s?|d[oa]s?|dess[ea]s?|dest[ea]s?|em|de|por) /, '').trim();
  const [a, m, d] = [agora.getFullYear(), agora.getMonth(), agora.getDate()];
  const de = (x: Date, y: Date, nome: string, tipo: Trecho['tipo']): Trecho => ({ de: diaLocal(x), ate: diaLocal(y), nome, tipo });
  const segunda = d - ((agora.getDay() + 6) % 7);
  if (!n || /^(?:mes(?: atual)?|mensal|mes todo|por mes)$/.test(n)) return de(new Date(a, m, 1), new Date(a, m + 1, 0), `em ${nomeDoMes(m)}`, 'mes');
  if (n === 'hoje' || n === 'dia') return de(agora, agora, 'hoje', 'dia');
  if (/^(?:semana|semanal)(?: atual)?$/.test(n)) return de(new Date(a, m, segunda), new Date(a, m, segunda + 6), 'nesta semana', 'semana');
  if (/^(?:semana passada|ultima semana)$/.test(n)) return de(new Date(a, m, segunda - 7), new Date(a, m, segunda - 1), 'na semana passada', 'semana');
  if (/^(?:mes passado|ultimo mes)$/.test(n)) return de(new Date(a, m - 1, 1), new Date(a, m, 0), `em ${nomeDoMes((m + 11) % 12)}`, 'mes');
  if (/^(?:ano|anual)(?: todo| atual)?$/.test(n)) return de(new Date(a, 0, 1), new Date(a, 11, 31), `em ${a}`, 'ano');
  if (/^(?:ano passado)$/.test(n)) return de(new Date(a - 1, 0, 1), new Date(a - 1, 11, 31), `em ${a - 1}`, 'ano');
  if (/^(?:tudo|sempre|ate hoje|total|desde o comeco)$/.test(n)) return { de: '0000-01-01', ate: '9999-12-31', nome: 'até hoje', tipo: 'tudo' };
  const ultimos = /^ultimos (\d{1,3}) dias$/.exec(n);
  if (ultimos && Number(ultimos[1]) > 0) return de(new Date(a, m, d - Number(ultimos[1]) + 1), agora, `nos últimos ${ultimos[1]} dias`, Number(ultimos[1]) > 62 ? 'ano' : 'mes');
  const mes = new RegExp(`^(?:mes de )?(${MESES.join('|')})(?: de (\\d{4}))?$`).exec(n);
  if (mes) { const i = MESES.indexOf(mes[1]!), ano = mes[2] ? Number(mes[2]) : i > m ? a - 1 : a; return de(new Date(ano, i, 1), new Date(ano, i + 1, 0), `em ${nomeDoMes(i)}${ano === a ? '' : ` de ${ano}`}`, 'mes'); }
  const um = diaQuePassou(n, agora);
  return um ? { de: um, ate: um, nome: n === 'ontem' ? 'ontem' : `em ${um.slice(8)}/${um.slice(5, 7)}`, tipo: 'dia' } : null;
}

/** "2026-12" do jeito que trechoDito entende. Vazio é o mês de agora. */
export const mesDito = (mes: string, agora: Date): string => { const d = new Date(agora.getFullYear(), agora.getMonth() - 1, 1); return mes === diaLocal(agora).slice(0, 7) ? '' : mes === diaLocal(d).slice(0, 7) ? 'mês passado' : `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`; };

export const SEM_GRUPO = 'Outros';
/** O que dá para saber do grupo só pela palavra. O resto a IA diz, ou fica em Outros. */
const GRUPOS: Array<[string, RegExp]> = [
  ['Compras', /mercado ?livre|\bmeli\b|\bamazon\b(?! prime)|shopee|\bmagalu\b|magazine luiza|\bshein\b|aliexpress|americanas|casas bahia|\bkabum|\bpichau\b|terabyte|\bolx\b|leroy merlin|\bhavan\b|\btemu\b/],
  ['Taxas e impostos', /\btarifa|\biof\b|\bjuros\b|\banuidade|\bipva\b|\bdarf\b|simples nacional|receita federal|\binss\b|licenciamento|\bmulta\b/],
  ['Saque', /\bsaque\b/],
  ['Mercado', /\b(?:super|hiper|mini)?mercado(?! ?pago)|\bfeira\b|acougue|hortifruti|\bpadaria|sacolao|atacad|carrefour|\bassai\b|pao de acucar|sams club|zaffari|muffato|mercearia|quitanda|panificadora/],
  ['Comida', /almoco|\bjantar?\b|lanch|ifood|pizza|hamburg|restaurante|\bcafe\b|acai|sorvete|marmita|delivery|\bbar\b|cerveja|\brappi\b|mc ?donald|burger|\bsubway\b|\bhabib|churrasc|\besfih|\bsushi|cafeteria|confeitaria|\bdoceria|cacau show/],
  ['Transporte', /\buber\b|\b99 ?(?:app|pop|taxi|moto)?\b|\btaxi|gasolina|combustivel|etanol|onibus|metro\b|\btrem\b|estacionamento|pedagio|\boficina|\bcarro\b|\bmoto\b|passage|\bcabify\b|\bposto\b|\bshell\b|ipiranga|petrobras|sem parar|\bveloe\b|estapar|\bbuser\b/],
  ['Casa', /\baluguel|condominio|\bluz\b|energia|\bagua\b|\bgas\b|internet|\bmovel|\bmoveis|faxina|\bcasa\b|\benel\b|\bcopel\b|\bcemig\b|\bcpfl\b|\bsabesp\b|sanepar|comgas|equatorial|energisa|\bvivo\b|\bclaro\b|\btim\b|telefonica|\biptu\b/],
  ['Saúde', /farmacia|remedio|medic[oa]|consulta|dentista|exame|plano de saude|academia|psicolog|terapia|drogaria|drogasil|droga ?raia|pague menos|\bpanvel\b|\bunimed\b|hapvida|laboratorio|hospital|\bclinica|odonto|smart ?fit|\bwellhub\b|gympass/],
  ['Lazer', /cinema|\bjogos?\b|\bsteam\b|\bshow\b|netflix|spotify|streaming|viagem|hotel|\bfesta|ingresso|presente|playstation|\bxbox\b|nintendo|epic games|\bhbo\b|disney|prime video|amazon prime|airbnb|decolar|booking/],
  ['Estudo', /\bcursos?\b|\blivros?\b|faculdade|escola|mensalidade|material escolar|\budemy\b|\balura\b|hotmart|\bkiwify\b|livraria|rocketseat|duolingo/],
  ['Roupas', /\broupas?\b|\btenis\b|sapato|camis|calca|vestido|casaco|\brenner\b|riachuelo|\bzara\b|\bnike\b|adidas|centauro|netshoes/],
  ['Assinaturas', /assinatura|\bclaude\b|chatgpt|\bgithub\b|\bicloud\b|\bhospedagem\b|\bdominio\b|\bvps\b|openai|anthropic|google one|google storage|\bapple\b|microsoft|\badobe\b|\bcanva\b|\bnotion\b|midjourney|elevenlabs|dropbox|hostinger|\bvercel\b|\bcontabo\b/],
];
/** "Loja X (2/3)" e "Loja X (estorno)" são o mesmo lugar. */
export const soOLugar = (oQue: string): string => normalizar(oQue).replace(/ \([^()]*\)$/, '').trim();
/** Os nomes de categoria que ele já conhece, para escolher com um clique. */
export const CATEGORIAS: readonly string[] = GRUPOS.map(([nome]) => nome);
/** O nome mais comprido que aparece no lugar: "ifood mercado" vale mais do que "ifood". */
const ensinado = (l: Caderno['lugares'], q: string): string | undefined => l?.filter((x) => ` ${q} `.includes(` ${x.nome} `)).sort((a, b) => b.nome.length - a.nome.length)[0]?.grupo;
/** O que a pessoa ensinou vale mais do que o palpite, e o grupo que ela já usou para a mesma coisa também. */
export function grupoDe(c: Pick<Caderno, 'anotacoes' | 'unidade' | 'lugares'> | undefined, oQue: string): string {
  const q = soOLugar(oQue);
  if (!q) return '';
  const antes = ensinado(c?.lugares, q) ?? c?.anotacoes.findLast((a) => a.grupo && soOLugar(a.oQue) === q)?.grupo;
  return antes ?? (c && c.unidade !== 'R$' ? '' : GRUPOS.find(([, r]) => r.test(q))?.[0] ?? '');
}

export const doTrecho = (c: Pick<Caderno, 'anotacoes'>, t: Pick<Trecho, 'de' | 'ate'>): Anotacao[] => c.anotacoes.filter((a) => a.dia >= t.de && a.dia <= t.ate);
/** Só dinheiro tem categoria de lugar. */
export const ehDinheiro = (c: Pick<Caderno, 'unidade' | 'conta'>): boolean => c.unidade === 'R$' && c.conta === 'soma';
export const somar = (l: readonly Anotacao[]): number => Math.round(l.reduce((s, a) => s + a.valor, 0) * 100) / 100;
/** Do maior para o menor. */
export function porGrupo(l: readonly Anotacao[]): Array<{ nome: string; valor: number }> {
  const m = new Map<string, number>();
  for (const a of l) m.set(a.grupo ?? SEM_GRUPO, (m.get(a.grupo ?? SEM_GRUPO) ?? 0) + a.valor);
  return [...m].map(([nome, v]) => ({ nome, valor: Math.round(v * 100) / 100 })).sort((a, b) => b.valor - a.valor);
}
export const ultimaDe = (c: Pick<Caderno, 'anotacoes'>): Anotacao | undefined => c.anotacoes.at(-1);

/** Como um caderno novo conta: dinheiro soma em reais, peso e saldo são medidas. */
export function jeitoDoCaderno(nome: string, dita = ''): Pick<Caderno, 'unidade' | 'conta'> {
  return {
    unidade: dita ? (/^(?:r\$|brl|reais|real)$/i.test(dita) ? 'R$' : dita) : /^(?:Gastos|Ganhos)$/.test(nome) ? 'R$' : nome === 'Peso' ? 'kg' : '',
    conta: nome === 'Peso' || /^(?:altura|pressao|glicose|nota|seguidores|inscritos|saldo)\b/.test(normalizar(nome)) ? 'medida' : 'soma',
  };
}
/** Um caderno ainda sem nenhuma anotação. */
export function criarCaderno(deposito: Deposito, dito: string): Caderno {
  const nome = nomeDoCaderno(dito), lista = deposito.ler().cadernos;
  if (lista.length >= MAX_CADERNOS) throw new ErroFerramenta(`Você já tem ${MAX_CADERNOS} cadernos. Apague um antes.`);
  const c: Caderno = { id: novoId(), nome, ...jeitoDoCaderno(nome), anotacoes: [] };
  deposito.mudar((d) => { d.cadernos = [...d.cadernos, c]; });
  return c;
}
export function anotar(deposito: Deposito, nome: string, a: Omit<Anotacao, 'id'>, novo: Pick<Caderno, 'unidade' | 'conta'>): { caderno: Caderno; id: string; criou: boolean } {
  const lista = deposito.ler().cadernos, tem = procurarCaderno(lista, nome), id = novoId();
  if (!tem && lista.length >= MAX_CADERNOS) throw new ErroFerramenta(`Você já tem ${MAX_CADERNOS} cadernos. Apague um antes.`);
  if (tem && tem.anotacoes.length >= MAX_ANOTACOES) throw new ErroFerramenta(`O caderno ${tem.nome} está cheio. Passe para uma planilha e apague as antigas.`);
  // Um caderno criado vazio pega a unidade da primeira anotação.
  const c: Caderno = tem ? (tem.anotacoes.length || tem.unidade ? tem : { ...tem, unidade: novo.unidade }) : { id: novoId(), nome: nomeDoCaderno(nome), ...novo, anotacoes: [] };
  const caderno = { ...c, anotacoes: emOrdem([...c.anotacoes, { id, ...a }]) };
  deposito.mudar((d) => { d.cadernos = tem ? d.cadernos.map((x) => (x.id === c.id ? caderno : x)) : [...d.cadernos, caderno]; });
  return { caderno, id, criou: !tem };
}
/** "iFood" é Comida: muda o que já está anotado e lembra para o que vier. Devolve quantas mudaram. */
export function ensinarLugar(c: Caderno, lugar: string, grupo: string): { caderno: Caderno; quantas: number } {
  const q = soOLugar(lugar), g = grupo[0]!.toUpperCase() + grupo.slice(1), certo = [...CATEGORIAS, ...c.anotacoes.flatMap((a) => a.grupo ?? [])].find((x) => normalizar(x) === normalizar(g)) ?? g;
  const mesmo = c.anotacoes.some((a) => soOLugar(a.oQue) === q) ? (n: string): boolean => n === q : (n: string): boolean => ` ${n} `.includes(` ${q} `);
  let quantas = 0;
  const anotacoes = c.anotacoes.map((a) => { if (!a.oQue || !mesmo(soOLugar(a.oQue))) return a; quantas++; const { grupo: _antes, ...resto } = a; return normalizar(certo) === normalizar(SEM_GRUPO) ? resto : { ...resto, grupo: certo }; });
  const { lugares = [], ...resto } = c, outros = lugares.filter((l) => l.nome !== q);
  return { caderno: { ...resto, anotacoes, ...comLugares(normalizar(certo) === normalizar(SEM_GRUPO) ? outros : [...outros, { nome: q.slice(0, 80), grupo: certo }]) }, quantas };
}
export const mudarCaderno = (deposito: Deposito, id: string, fn: (c: Caderno) => Caderno): void => deposito.mudar((d) => { d.cadernos = d.cadernos.map((c) => (c.id === id ? fn(c) : c)); });

/** Quanto da meta do mês já foi. Nulo sem meta ou em uma medida. */
export function daMeta(c: Caderno, agora: Date): { total: number; parte: number; texto: string } | null {
  if (!c.meta || c.conta !== 'soma') return null;
  const t = trechoDito('', agora)!, total = somar(doTrecho(c, t));
  return { total, parte: total / c.meta, texto: `${c.nome} ${t.nome}: ${falarValor(total, c.unidade)} de ${falarValor(c.meta, c.unidade)}` };
}
/** Só vale avisar perto do limite, e só quando a meta é um teto. */
export const ehTeto = (c: Pick<Caderno, 'nome'>): boolean => c.nome === 'Gastos' || /\b(?:gasto|despesa|conta|divida|cigarro|refrigerante)/.test(normalizar(c.nome));

/** O que mudou em uma medida: do primeiro valor do trecho até o último. */
export function mudou(l: readonly Anotacao[], unidade: string): string {
  const [a, z] = [l[0], l.at(-1)];
  if (!a || !z || a === z) return '';
  const d = Math.round((z.valor - a.valor) * 100) / 100, desde = `desde ${a.dia.slice(8)}/${a.dia.slice(5, 7)}`;
  return d === 0 ? `igual ${desde}` : `${d > 0 ? 'subiu' : 'caiu'} ${falarValor(Math.abs(d), unidade)} ${desde}`;
}

/** Resposta curta de um caderno em um período, e de um grupo ou assunto quando a pessoa falou de um. */
export function falarCaderno(c: Caderno, t: Trecho, so = ''): { texto: string; detalhe: string } {
  const q = normalizar(so).trim();
  const todas = doTrecho(c, t), l = q ? todas.filter((a) => normalizar(a.grupo ?? SEM_GRUPO) === q || normalizar(a.oQue).includes(q)) : todas;
  const sobre = so ? ` com ${so}` : '';
  if (!l.length) return { texto: `Não há nada anotado em ${c.nome}${sobre} ${t.nome}.`, detalhe: '' };
  if (c.conta === 'medida') {
    const z = l.at(-1)!, m = mudou(l, c.unidade);
    return { texto: `${c.nome}: ${falarValor(z.valor, c.unidade)} em ${z.dia.slice(8)}/${z.dia.slice(5, 7)}${m ? `, ${m}` : ''}.${c.meta ? ` A meta é ${falarValor(c.meta, c.unidade)}.` : ''}`, detalhe: linhas(l, c.unidade) };
  }
  const grupos = q ? [] : porGrupo(l), teto = c.meta && t.tipo === 'mes' && !q ? ` de ${falarValor(c.meta, c.unidade)}` : '';
  const mais = grupos.length > 1 ? ` Mais em ${grupos.slice(0, 3).map((g) => `${g.nome} (${falarValor(g.valor, c.unidade)})`).join(', ')}.` : '';
  return { texto: `${c.nome}${sobre} ${t.nome}: ${falarValor(somar(l), c.unidade)}${teto}, em ${l.length === 1 ? 'uma anotação' : `${l.length} anotações`}.${mais}`, detalhe: linhas(l, c.unidade) };
}
/** O que veio do extrato do banco tem nome de gente e de lugar: para a IA vão só o dia, o valor e a categoria. */
const linhas = (l: readonly Anotacao[], unidade: string): string => l.slice(-60).reverse().map((a) => `- ${a.dia}: ${falarValor(a.valor, unidade)}${a.de ? ', do extrato' : a.oQue ? `, ${a.oQue}` : ''}${a.grupo ? ` (${a.grupo})` : ''}`).join('\n');

/** Para abrir em uma planilha. Ponto e vírgula e vírgula decimal, como o Excel em português espera. */
export function emPlanilha(c: Caderno): string {
  // Um texto que começa assim viraria uma fórmula na planilha.
  const celula = (t: string): string => { const s = /^[=+\-@\t]/.test(t) ? `'${t}` : t; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\uFEFF${[['Dia', `Valor${c.unidade ? ` (${c.unidade})` : ''}`, 'O quê', 'Grupo'], ...c.anotacoes.map((a) => [`${a.dia.slice(8)}/${a.dia.slice(5, 7)}/${a.dia.slice(0, 4)}`, String(a.valor).replace('.', ','), celula(a.oQue), celula(a.grupo ?? '')])].map((l) => l.join(';')).join('\r\n')}\r\n`;
}

const FIM_COM_DIA = new RegExp(`(?:^|,? )(${DIA_DITO})$`), COMECO_COM_DIA = new RegExp(`^(${DIA_DITO}),? `);
const NAO_E_DINHEIRO = /\b(?:tokens?|bateria|uso|tempo|horas?|minutos?|energia do pc|memoria|espaco|ia|cota|limite)\b/;
const DE_GANHO = /^(?:de |d[oa] |meu )?(?:salario|pagamento|pix|freela\w*|cliente|comissao|venda|aluguel|adiantamento|bonus|ferias|decimo terceiro|reembolso)\b/;
const MANDA_ANOTAR = /^(?:anot[ae]|registr[ae]|marc[ae]|bot[ae]|poe|coloc[ae])(?: ai| isso)?(?: que)? (?=(?:hoje |ontem )?(?:eu )?(?:gastei|paguei|recebi|ganhei|pesei|meu peso)\b)/;

const ANOTA = '(?:anot[ae]|registr[ae]|lanc[ae]|marc[ae]|bot[ae]|poe|coloc[ae]|soma|some)';
/** "Cria um caderno de gastos e anota 35 reais de almoço": o caderno nasce com a primeira anotação. */
const CRIA_E_ANOTA = new RegExp(`^(?:cri[ae]|faz|faca|abr[ae]|comec[ae]|quero) (?:um |outro )?(?:novo )?caderno(?: novo)? (?:(?:d[eoa]s?|pr[oa]s?|para(?: [oa]s?)?|chamado) )?([^,]{2,40}?)(?:,? e|,) (?:ja |tambem )?${ANOTA} (?:nele |la |ai )?(?:que )?(?:(?:eu )?(?:gastei|paguei|recebi) )?(.+)$`);
const SO_O_CADERNO = /^(?:cri[ae]|faz|faca|abr[ae]|comec[ae]|quero) (?:um |outro )?(?:novo )?caderno(?: novo)? (?:(?:d[eoa]s?|pr[oa]s?|para(?: [oa]s?)?|chamado) )(?!(?:mim|eu|ela?|eles)\b)((?:(?! e |[,.;:]).){2,30})$/;
const NO_CADERNO = new RegExp(`^${ANOTA} (?:mais )?(.+) (?:n[oa]s?|em) (?:(?:meus?|minhas?) )?(caderno (?:d[eoa]s? )?)?(.+)$`);
const SO_O_VALOR = /^(?:anot[ae]|registr[ae]|lanc[ae])(?: ai)? (.+)$/;
/** Dinheiro que ainda não saiu nem entrou. */
const AINDA_NAO = /\b(?:divida|dev[eo]|devem|devendo|devia|emprest\w+|pagar|receber|cobrar|orcamento|preco|vale|custa|desconto|meta|limite|teto)\b/;
/** "35 reais de almoço", "5 km". Com outro número no meio são duas anotações, e quem separa é a IA. */
function lerNota(t: string, n: string): { valor: number; unidade?: string; oQue: string; liga: string } | null {
  const v = valorNoComeco(n), m = v && /^(?: (?!(?:de|com|n[oa]s?|em|d[oa]s?|pr[oa]|para) )([a-z$%]{1,12}))?(?: (de|com|n[oa]s?|em|d[oa]s?|pr[oa]|para) (.+))?$/.exec(n.slice(v.fim));
  if (!v || !m || (v.moeda && m[1])) return null;
  const oQue = m[3] ? limparPontas(t.slice(t.length - m[3].length)) : '';
  if (/[\d,;:?]/.test(oQue) || oQue.length > 60 || new RegExp(` e ${PALAVRA_DE_NUMERO}\\b`).test(normalizar(oQue))) return null;
  return { valor: v.valor, ...(v.moeda ? { unidade: 'R$' } : m[1] ? { unidade: m[1] } : {}), oQue, liga: m[2] ?? '' };
}
function notaEm(lista: readonly Caderno[], dito: string, nota: NonNullable<ReturnType<typeof lerNota>>, quando: string): Pedido {
  const tem = procurarCaderno(lista, dito), nome = tem?.nome ?? nomeDoCaderno(dito);
  return { acao: 'anotar_valor', args: { caderno: nome, valor: nota.valor, ...(nota.oQue ? { o_que: nota.oQue } : {}), ...(nota.unidade && !tem?.unidade && !/^(?:Gastos|Ganhos)$/.test(nome) ? { unidade: nota.unidade } : {}), ...(quando ? { quando } : {}) } };
}

/**
 * "Gastei 50 reais no mercado", "meu peso é 72,5", "quanto gastei esse mês?". Sem IA, na hora.
 * Com mais de um valor, uma pergunta ou um comentário junto, devolve nulo: aí quem entende é a IA.
 */
export function interpretarCaderno(texto: string, lista: readonly Caderno[]): Pedido | null {
  // "Quanto gastei com IA?" é a conta dos provedores, que ele já faz.
  if (interpretarGasto(texto)) return null;
  let t = limparPontas(texto.normalize('NFC'));
  if (!t || t.length > 140) return null;
  const pergunta = /\?\s*$/.test(texto);
  let n = normalizar(t);
  const cortar = (i: number): void => { t = t.slice(i).trim(); n = normalizar(t); };
  const manda = MANDA_ANOTAR.exec(n);
  if (manda) cortar(manda[0].length);
  let quando = '';
  const antes = COMECO_COM_DIA.exec(n);
  if (antes) { quando = antes[1]!; cortar(antes[0].length); }
  const comDia = (): void => { const m = FIM_COM_DIA.exec(n); if (m && !quando) { quando = m[1]!; t = limparPontas(t.slice(0, m.index)); n = normalizar(t); } };

  if (!quando) { const e = falaDeExtrato(n, lista); if (e) return e; }
  const mexeu = /^(?:eu )?(gastei|paguei|recebi|ganhei) /.exec(n);
  if (mexeu && !pergunta) {
    cortar(mexeu[0].length);
    comDia();
    const v = valorNoComeco(n);
    if (!v) return null;
    const resto = /^ ?(?:(?:n[oa]s?|em|com|de|d[oa]s?|pra|para|pr[oa]s?) )?(.*)$/.exec(n.slice(v.fim))!;
    const cru = n.slice(v.fim).trim(), oQue = limparPontas(t.slice(t.length - resto[1]!.length));
    // "Gastei 3 horas", "ganhei 2 jogos": sem moeda, tem que vir "no", "com", "de".
    if (!v.moeda && cru && cru === normalizar(oQue)) return null;
    if (/[\d,;:?]/.test(oQue) || oQue.length > 60 || NAO_E_DINHEIRO.test(normalizar(oQue)) || (!v.moeda && !cru && mexeu[1] !== 'gastei')) return null;
    const ganho = mexeu[1] === 'recebi' || mexeu[1] === 'ganhei';
    if (ganho && !v.moeda && !DE_GANHO.test(normalizar(oQue))) return null;
    return { acao: 'anotar_valor', args: { caderno: ganho ? 'Ganhos' : 'Gastos', valor: v.valor, ...(oQue ? { o_que: oQue } : {}), ...(quando ? { quando } : {}) } };
  }
  const peso = new RegExp(`^(?:(?:o )?meu peso(?: (?:hoje|agora))?(?: (?:e|ta em|esta em|deu|foi))?|(?:eu )?(?:pesei|(?:es)?tou pesando|to pesando))(?: (?:de|com))? (${VALOR})(?: (?:kgs?|quilos?|kilos?))?$`).exec((comDia(), n));
  if (peso && !pergunta) { const v = valorDito(peso[1]!); return v && v > 1 && v < 500 ? { acao: 'anotar_valor', args: { caderno: 'Peso', valor: v, unidade: 'kg', ...(quando ? { quando } : {}) } } : null; }

  const noCaderno = new RegExp(`^(?:anot[ae]|registr[ae]|marc[ae]|bot[ae]|poe|coloc[ae]|soma|some) (?:mais )?(${VALOR})(?: ([a-z$%]{1,12}))? n[oa] (?:(?:meu|minha) )?(caderno (?:d[eoa]s? )?)?(.+)$`).exec(n);
  if (noCaderno && !pergunta) {
    const nome = t.slice(t.length - noCaderno[4]!.length), tem = procurarCaderno(lista, nome), v = valorDito(noCaderno[1]!);
    if (v && (tem || noCaderno[3])) return { acao: 'anotar_valor', args: { caderno: tem?.nome ?? nomeDoCaderno(nome), valor: v, ...(noCaderno[2] && !tem?.unidade ? { unidade: /^(?:reais|real)$/.test(noCaderno[2]) ? 'R$' : noCaderno[2] } : {}), ...(quando ? { quando } : {}) } };
    return null;
  }
  if (!pergunta) {
    const novo = CRIA_E_ANOTA.exec(n), nele = novo ?? NO_CADERNO.exec(n), fim = (m: string): string => t.slice(t.length - m.length);
    if (novo) { const nota = lerNota(fim(novo[2]!), novo[2]!); return nota && notaEm(lista, t.slice(n.indexOf(novo[1]!), n.indexOf(novo[1]!) + novo[1]!.length), nota, quando); }
    if (nele) {
      const nome = fim(nele[3]!), ate = n.length - nele[0].slice(nele[0].indexOf(nele[1]!)).length, nota = lerNota(t.slice(ate, ate + nele[1]!.length), nele[1]!);
      if (nota && (nele[2] || procurarCaderno(lista, nome) || /^(?:Gastos|Ganhos)$/.test(nomeDoCaderno(nome)))) return notaEm(lista, nome, nota, quando);
    }
    const vazio = SO_O_CADERNO.exec(n);
    if (vazio) return { acao: 'caderno', args: { caderno: fim(vazio[1]!), fazer: 'criar' } };
    const so = SO_O_VALOR.exec(n), nota = so && lerNota(fim(so[1]!), so[1]!);
    if (nota?.unidade === 'R$' && nota.oQue && /^(?:de|com|n[oa]s?|em)$/.test(nota.liga) && !AINDA_NAO.test(n)) return notaEm(lista, DE_GANHO.test(normalizar(nota.oQue)) ? 'Ganhos' : 'Gastos', nota, quando);
  }
  return perguntaDeCaderno(quando ? `${n} ${quando}` : n, lista);
}

/** "Importa o extrato do Nubank", "para onde foi meu dinheiro?", "coloca iFood na categoria Comida". */
function falaDeExtrato(n: string, lista: readonly Caderno[]): Pedido | null {
  const traz = /^(?:import[ae]r?|traz|trazer|traga|pux[ae]r?|carreg[ae]r?)(?: ai)? (?:(?:o|a|os|as|meus?|minhas?) )*(?:(?:ultim[oa]|nov[oa]) )?(?:extrato|fatura)(?: bancari[oa])?(?: d[oae] (banco|cartao(?: de credito)?|[a-z0-9 ]{2,20}?))?(?: (?:n[oa]s?|para (?:os? )?) ?(?:meus? )?(?:gastos|cadernos?|paine(?:l|is)))?$/.exec(n);
  if (traz) return { acao: 'caderno', args: { caderno: 'Gastos', fazer: 'importar', ...(traz[1] && !/^(?:banco|cartao)/.test(traz[1]) ? { texto: traz[1] } : {}) } };
  if (/^(?:tir[ae]|apag[ae]|remov[ae]) (?:o |a )?(?:ultim[oa] )?(?:extrato|fatura)(?: que (?:eu )?(?:trouxe|importei))?$/.test(n)) return lista.some((c) => c.anotacoes.some((a) => a.de)) ? { acao: 'caderno', args: { caderno: 'Gastos', fazer: 'tirar', texto: 'extrato' } } : null;
  const gastos = procurarCaderno(lista, 'Gastos');
  const onde = /^(?:me (?:mostr[ae]|diz|fala) )?(?:para |pra )?onde (?:(?:foi|vai|esta indo|ta indo) (?:parar )?(?:o )?(?:meu )?dinheiro|(?:eu )?(?:gastei|gasto) (?:mais|(?:o )?meu dinheiro))(?: (?:n?[eo]ss[ea]|n?est[ea]|n?[oa]|em|nos))? ?(.*)$/.exec(n)
    ?? /^(?:(?:me )?(?:mostr[ae]|ver|ve) )?(?:os )?(?:meus )?gastos por categoria(?: (?:em|[dn][oae]|[dn]?es[st][ea])\b)? ?(.*)$/.exec(n);
  if (onde && gastos) return { acao: 'caderno', args: { caderno: gastos.nome, fazer: 'ver', ...(onde[1] ? { quando: onde[1] } : {}) } };
  const grupo = /^(?:(?:coloc[ae]|poe|bot[ae]|mud[ae]|pass[ae]) )?(.{2,60}?) (?:n[oa]|para|pra|e|entra em|conta como) (?:[ao] )?(?:da )?(?:categoria|grupo) (?:d[eoa] )?(.{2,30})$/.exec(n);
  return grupo && gastos?.anotacoes.some((a) => normalizar(a.oQue).includes(grupo[1]!)) ? { acao: 'caderno', args: { caderno: gastos.nome, fazer: 'categoria', texto: `${grupo[1]!} = ${CATEGORIAS.find((c) => normalizar(c) === grupo[2]) ?? grupo[2]!}` } } : null;
}

function perguntaDeCaderno(n: string, lista: readonly Caderno[]): Pedido | null {
  const quanto = /^(?:me (?:diz|fala) )?quanto (?:(?:e )?que )?(?:eu )?(?:ja )?(gastei|paguei|recebi|ganhei|gastamos)\b ?(.*)$/.exec(n);
  const meus = /^(?:(?:me )?(?:mostr[ae]|ver|ve|abr[ae]|lista|qual(?: e| sao)?|quais(?: sao)?|como (?:estao?|ta|tao|vao?|anda[m]?)) )?(?:o |os )?(?:meus?|minhas?) ([a-z ]+?)(?: (?:d[eo]|n[eo]|em)?(?:ss[ea]|st[ea]|o|a)? ?((?:mes|semana|ano|hoje|ontem|dia \d+|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: passad[oa])?))?$/.exec(n);
  if (quanto) {
    let caderno = /^(?:recebi|ganhei)$/.test(quanto[1]!) ? 'Ganhos' : 'Gastos', r = quanto[2]!;
    if (NAO_E_DINHEIRO.test(r)) return null;
    // "esse mês no mercado" e "com comida em dezembro".
    const PER = `(?:hoje|ontem|anteontem|(?:n?ess[ea]|n?est[ea]|n?[oa]) (?:semana|mes|ano)(?: passad[oa])?|semana passada|mes passado|ano passado|(?:n?os )?ultimos \\d{1,3} dias|em (?:${MESES.join('|')})(?: de \\d{4})?|(?:n?o )?dia \\d{1,2}|ate hoje|ao todo|no total)`;
    // "Quanto eu já gastei no caderno?" não é uma categoria chamada caderno.
    const cad = new RegExp(`(?:^| )n[oa]s? (?:meus? )?cadernos?(?: (?:d[eoa]s? )?((?!${PER}).+?))?(?= (?:${PER})$|$)`).exec(r);
    if (cad) {
      if (cad[1]) { const nome = procurarCaderno(lista, cad[1])?.nome ?? nomeDoCaderno(cad[1]); if (!/^(?:Gastos|Ganhos)$/.test(nome) && !procurarCaderno(lista, cad[1])) return null; caderno = nome; }
      r = `${r.slice(0, cad.index)}${r.slice(cad.index + cad[0].length)}`.trim();
    }
    const m = new RegExp(`^(?:(${PER}) ?)?(?:(?:com|em|n[oa]s?|de) (.+?))??(?: (${PER}))?$`).exec(r);
    if (!m) return null;
    const periodo = (m[1] ?? m[3] ?? '').replace(/^(?:ao todo|no total)$/, 'tudo');
    return { acao: 'caderno', args: { caderno, fazer: 'ver', ...(periodo ? { quando: periodo } : {}), ...(m[2] ? { texto: m[2] } : {}) } };
  }
  if (meus) {
    const nome = meus[1]!.trim(), c = procurarCaderno(lista, nome);
    return c && (raiz(c.nome) === raiz(nomeDoCaderno(nome))) ? { acao: 'caderno', args: { caderno: c.nome, fazer: 'ver', ...(meus[2] ? { quando: meus[2] } : {}) } } : null;
  }
  const ultimo = /^(?:apag[ae]|tir[ae]|remov[ae]|cancel[ae]) (?:o |a )?(?:ultim[oa] )(gasto|ganho|peso|anotacao d[eoa]s? (.+))$/.exec(n);
  if (ultimo) { const c = procurarCaderno(lista, ultimo[2] ?? ultimo[1]!); return c ? { acao: 'caderno', args: { caderno: c.nome, fazer: 'tirar', texto: 'última' } } : null; }
  const meta = new RegExp(`^(?:(?:coloc[ae]|poe|bot[ae]|defin[ae]|quero) )?(?:(?:o |um |uma |a )?(?:meu |minha )?)(?:limite|meta|teto) (?:de )?(?:(?:d[eoa]s? )?([a-z ]+?) (?:e |de |em )?)??(?:de |e )?(${VALOR})(?: ${MOEDA}| kgs?| quilos?| km)?(?: por mes| no mes| mensais)?(?: (?:n|d)[oa]s? (?:meus? |minhas? )?([a-z ]+))?$`).exec(n);
  if (meta) {
    const c = procurarCaderno(lista, meta[1] ?? meta[3] ?? '');
    if (c && (meta[1] ?? meta[3])) return { acao: 'caderno', args: { caderno: c.nome, fazer: 'meta', texto: meta[2]! } };
  }
  return null;
}
