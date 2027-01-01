import { diaIso } from './pessoas';
import { limparPontas, normalizar } from './texto';
import { novoId } from './tipos';

/** Cartões de estudo: pergunta na frente, resposta atrás, e cada um volta pouco antes de ser esquecido. */
export interface Cartao {
  id: string;
  frente: string;
  verso: string;
  /** O pedaço do material de onde saiu, para conferir. */
  de?: string;
  /** Em quantos dias a chance de lembrar cai para 90%. Sem isto, o cartão é novo. */
  s?: number;
  /** De 1, fácil, a 10, difícil. */
  d?: number;
  /** O dia da última resposta, em AAAA-MM-DD. */
  ultima?: string;
  /** O dia da primeira resposta: conta nos novos desse dia. */
  primeira?: string;
  /** O dia em que volta. */
  quando: string;
  /** Errou hoje: volta ainda hoje, depois dos outros. Guarda a ordem. */
  denovo?: number;
  vezes: number;
  erros: number;
}
export interface Baralho { id: string; nome: string; cartoes: Cartao[]; criadoEm: string; /** De que arquivo ou vídeo. */ fonte?: string; /** O dia da prova, em AAAA-MM-DD. */ prova?: string }
/** O que a tela e a IA precisam saber de um baralho, sem os cartões. */
export interface ResumoDoBaralho { id: string; nome: string; total: number; /** Para hoje: os que voltam e os novos do dia. */ hoje: number; novos: number; /** Quando não há nada para hoje. */ proximo?: string; fonte?: string; prova?: string }

export type Nota = 1 | 2 | 3 | 4;
export const NOTAS: ReadonlyArray<readonly [nota: Nota, nome: string]> = [[1, 'Errei'], [2, 'Difícil'], [3, 'Bom'], [4, 'Fácil']];

export const MAX_BARALHOS = 40;
export const MAX_CARTOES = 500;
export const MAX_TOTAL = 4000;
export const MAX_FRENTE = 300;
export const MAX_VERSO = 600;
export const MAX_DE = 240;
export const MAX_NOME_DO_BARALHO = 60;
/** Cartão novo cansa mais do que parece: cada um volta várias vezes nos dias seguintes. */
export const NOVOS_POR_DIA = 20;
export const MAIS_NOVOS = 10;

// ---------------------------------------------------------------- Quando volta: FSRS-6, com os pesos de costume

const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542] as const;
const QUER_LEMBRAR = 0.9, MAX_DIAS = 730;
const QUEDA = -W[20], FATOR = Number((Math.exp(Math.log(0.9) / QUEDA) - 1).toFixed(8));
const entre = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const casas = (v: number): number => Number(v.toFixed(8));
/** A chance de lembrar depois de tantos dias. */
export const chance = (dias: number, s: number): number => casas((1 + (FATOR * dias) / s) ** QUEDA);
export const diasAte = (s: number): number => entre(Math.round((s / FATOR) * (QUER_LEMBRAR ** (1 / QUEDA) - 1)), 1, MAX_DIAS);

const dificuldadeInicial = (n: Nota): number => casas(W[4] - Math.exp((n - 1) * W[5]) + 1);
/** A memória do cartão depois desta resposta. `dias`: desde a última vez. */
export function depoisDe(antes: { s: number; d: number } | null, nota: Nota, dias: number): { s: number; d: number } {
  if (!antes) return { s: Math.max(W[nota - 1]!, 0.1), d: entre(dificuldadeInicial(nota), 1, 10) };
  const { s, d } = antes, r = chance(dias, s);
  const vai = casas(-W[6] * (nota - 3) * (10 - d) / 9), nova = entre(casas(W[7] * dificuldadeInicial(4) + (1 - W[7]) * (d + vai)), 1, 10);
  // No mesmo dia a resposta diz pouco sobre a memória: mexe menos.
  if (dias <= 0) { const m = s ** -W[19] * Math.exp(W[17] * (nota - 3 + W[18])); return { s: entre(casas(s * (nota >= 2 ? Math.max(m, 1) : m)), 0.001, 36_500), d: nova }; }
  if (nota === 1) {
    const caiu = W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]);
    return { s: entre(casas(Math.min(caiu, s / Math.exp(W[17] * W[18]))), 0.001, 36_500), d: nova };
  }
  const cresceu = s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * (nota === 2 ? W[15] : 1) * (nota === 4 ? W[16] : 1));
  return { s: entre(casas(cresceu), 0.001, 36_500), d: nova };
}

/** Quantos dias até voltar em cada resposta. Um botão melhor nunca traz o cartão antes de um pior. */
export function intervalos(antes: { s: number; d: number } | null, dias: number): [number, number, number, number] {
  const [dificil, bom, facil] = ([2, 3, 4] as const).map((n) => diasAte(depoisDe(antes, n, dias).s)) as [number, number, number];
  const h = Math.min(dificil, bom), b = Math.max(bom, h + 1);
  return [0, h, b, Math.max(facil, b + 1)];
}

// ---------------------------------------------------------------- Os dias

const EH_DIA = /^\d{4}-\d{2}-\d{2}$/;
const utc = (dia: string): number => { const [a, m, d] = dia.split('-').map(Number); return Date.UTC(a!, m! - 1, d!); };
export const diasEntre = (de: string, ate: string): number => Math.round((utc(ate) - utc(de)) / 86_400_000);
const maisDias = (dia: string, n: number): string => new Date(utc(dia) + n * 86_400_000).toISOString().slice(0, 10);
const ehDia = (v: unknown): v is string => typeof v === 'string' && EH_DIA.test(v) && !Number.isNaN(utc(v)) && maisDias(v, 0) === v;
/** Com prova marcada, nada fica para depois dela: volta até a véspera. */
function voltaEm(b: Readonly<Pick<Baralho, 'prova'>>, hoje: string, dias: number): string {
  const vespera = b.prova && b.prova > hoje ? maisDias(b.prova, -1) : null, dia = maisDias(hoje, dias);
  return vespera && dia > vespera ? (vespera > hoje ? vespera : maisDias(hoje, 1)) : dia;
}
/** Quantos novos entram por dia. Perto da prova são mais, para dar tempo de ver todos. */
export function novosPorDia(b: Readonly<Baralho>, hoje: string): number {
  if (!b.prova || b.prova <= hoje) return NOVOS_POR_DIA;
  const novos = b.cartoes.filter((c) => c.s === undefined || c.primeira === hoje).length;
  return Math.max(NOVOS_POR_DIA, Math.ceil(novos / Math.max(1, diasEntre(hoje, b.prova) - 1)));
}

/** A fila de hoje, na ordem: os que voltam, os novos e, no fim, os que errou hoje. */
export function filaDe(b: Readonly<Baralho>, hoje: string, aMais = 0): Cartao[] {
  const vistos = b.cartoes.filter((c) => c.s !== undefined), vencidos = vistos.filter((c) => c.quando <= hoje);
  const entraram = vistos.filter((c) => c.primeira === hoje).length, cabem = Math.max(0, novosPorDia(b, hoje) + aMais - entraram);
  return [
    ...vencidos.filter((c) => c.denovo === undefined || c.ultima !== hoje).sort((x, y) => x.quando.localeCompare(y.quando)),
    ...b.cartoes.filter((c) => c.s === undefined).slice(0, cabem),
    ...vencidos.filter((c) => c.denovo !== undefined && c.ultima === hoje).sort((x, y) => x.denovo! - y.denovo!),
  ];
}

/** O cartão depois da resposta. Não mexe no que recebe. */
export function responder(b: Readonly<Baralho>, c: Readonly<Cartao>, nota: Nota, agora: Date): Cartao {
  const hoje = diaIso(agora), dias = c.ultima ? Math.max(0, diasEntre(c.ultima, hoje)) : 0;
  const antes = c.s === undefined || c.d === undefined ? null : { s: c.s, d: c.d }, { s, d } = depoisDe(antes, nota, dias);
  const { denovo: _, ...resto } = c;
  return { ...resto, s, d, ultima: hoje, primeira: c.primeira ?? hoje, vezes: c.vezes + 1, erros: c.erros + (nota === 1 && c.s !== undefined && dias > 0 ? 1 : 0), ...(nota === 1 ? { quando: hoje, denovo: agora.getTime() } : { quando: voltaEm(b, hoje, intervalos(antes, dias)[nota - 1]!) }) };
}
export const falarDias = (n: number): string => (n <= 0 ? 'ainda hoje' : n === 1 ? 'amanhã' : n < 31 ? `em ${n} dias` : n < 365 ? `em ${Math.round(n / 30.4)} ${Math.round(n / 30.4) === 1 ? 'mês' : 'meses'}` : `em ${(n / 365).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${n < 548 ? 'ano' : 'anos'}`);
/** Quando o cartão volta em cada uma das quatro respostas, para os botões. */
export const prazosDe = (b: Readonly<Baralho>, c: Readonly<Cartao>, agora: Date): string[] => NOTAS.map(([n]) => falarDias(diasEntre(diaIso(agora), responder(b, c, n, agora).quando)));

export function resumir(b: Readonly<Baralho>, hoje: string): ResumoDoBaralho {
  const fila = filaDe(b, hoje), vistos = b.cartoes.filter((c) => c.s !== undefined), proximo = fila.length ? undefined : [...vistos.map((c) => c.quando), ...(vistos.length < b.cartoes.length ? [maisDias(hoje, 1)] : [])].sort()[0];
  return { id: b.id, nome: b.nome, total: b.cartoes.length, hoje: fila.length, novos: fila.filter((c) => c.s === undefined).length, ...(proximo ? { proximo } : {}), ...(b.fonte ? { fonte: b.fonte } : {}), ...(b.prova && b.prova >= hoje ? { prova: b.prova } : {}) };
}
export const resumos = (l: readonly Baralho[], agora: Date): ResumoDoBaralho[] => { const hoje = diaIso(agora); return l.map((b) => resumir(b, hoje)); };
export const paraHoje = (l: readonly Baralho[], agora: Date): number => resumos(l, agora).reduce((n, b) => n + b.hoje, 0);

// ---------------------------------------------------------------- Guardar

const limpo = (v: unknown, max: number): string => {
  if (typeof v !== 'string') return '';
  // A quebra de linha fica: resposta em lista é comum.
  const t = v.replace(/\r\n?/g, '\n').replace(/[^\P{C}\n]/gu, ' ').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
};
export const limparFrente = (v: unknown): string => limpo(v, MAX_FRENTE);
export const limparVerso = (v: unknown): string => limpo(v, MAX_VERSO);
export const nomeDoBaralho = (v: unknown): string => limparPontas(limpo(v, MAX_NOME_DO_BARALHO).replace(/\n/g, ' '));
export interface Par { frente: string; verso: string; de?: string }
export const novoCartao = (p: Par, hoje: string): Cartao => ({ id: novoId(), frente: p.frente, verso: p.verso, ...(p.de ? { de: limpo(p.de, MAX_DE) } : {}), quando: hoje, vezes: 0, erros: 0 });
const chave = (t: string): string => normalizar(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Põe os cartões no baralho com esse nome, ou em um novo. O que já estava lá não entra de novo. */
export function porCartoes(l: Baralho[], nome: string, pares: readonly Par[], agora: Date, fonte?: string): { baralho: Baralho; entraram: number; repetidos: number; naoCoube: number } | null {
  const hoje = diaIso(agora), achado = l.find((b) => normalizar(b.nome) === normalizar(nome));
  if (!achado && l.length >= MAX_BARALHOS) return null;
  const b: Baralho = achado ?? { id: novoId(), nome: nomeDoBaralho(nome) || 'Cartões', cartoes: [], criadoEm: agora.toISOString(), ...(fonte ? { fonte: limpo(fonte, 120) } : {}) };
  const tem = new Set(b.cartoes.map((c) => chave(c.frente))), cabe = Math.min(MAX_CARTOES - b.cartoes.length, MAX_TOTAL - l.reduce((n, x) => n + x.cartoes.length, 0));
  let entraram = 0, repetidos = 0, naoCoube = 0;
  for (const p of pares) {
    const frente = limparFrente(p.frente), verso = limparVerso(p.verso), k = chave(frente) || frente;
    if (!frente || !verso) continue;
    if (tem.has(k)) { repetidos++; continue; }
    if (entraram >= cabe) { naoCoube++; continue; }
    tem.add(k);
    b.cartoes.push(novoCartao({ ...p, frente, verso }, hoje));
    entraram++;
  }
  if (!achado && entraram) l.push(b);
  return { baralho: b, entraram, repetidos, naoCoube };
}

/** Pelo nome, inteiro ou um pedaço. Mais de um: devolve todos, para perguntar. */
export function acharBaralhos(l: readonly Baralho[], dito: string): Baralho[] {
  const n = chave(dito).replace(/^(?:o |os |meu |meus )?(?:baralho |cartoes )?(?:de |do |da |dos |das )?/, '');
  if (!n) return [];
  const igual = l.filter((b) => chave(b.nome) === n || b.id === dito);
  return igual.length ? igual : l.filter((b) => ` ${chave(b.nome)} `.includes(` ${n} `) || chave(b.nome).startsWith(n));
}

const numero = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? entre(v, min, max) : undefined);
function cartaoDoDisco(v: unknown): Cartao | null {
  const c = Object(v) as Record<string, unknown>, frente = limparFrente(c.frente), verso = limparVerso(c.verso), de = limpo(c.de, MAX_DE);
  if (!frente || !verso) return null;
  const s = numero(c.s, 0.001, 36_500), d = numero(c.d, 1, 10), denovo = numero(c.denovo, 0, 1e15), visto = s !== undefined && d !== undefined && ehDia(c.ultima);
  return { id: typeof c.id === 'string' && /^[\w-]{1,64}$/.test(c.id) ? c.id : novoId(), frente, verso, ...(de ? { de } : {}), ...(visto ? { s, d, ultima: c.ultima as string, primeira: ehDia(c.primeira) ? c.primeira : c.ultima as string, ...(denovo !== undefined ? { denovo } : {}) } : {}), quando: ehDia(c.quando) ? c.quando : diaIso(new Date()), vezes: Math.trunc(numero(c.vezes, 0, 1e6) ?? 0), erros: Math.trunc(numero(c.erros, 0, 1e6) ?? 0) };
}
export function baralhosDoDisco(v: unknown): Baralho[] {
  const r: Baralho[] = [], ids = new Set<string>();
  let total = 0;
  for (const x of Array.isArray(v) ? v : []) {
    const b = Object(x) as Record<string, unknown>, nome = nomeDoBaralho(b.nome);
    if (!nome || r.length >= MAX_BARALHOS) continue;
    const cartoes: Cartao[] = [];
    for (const y of Array.isArray(b.cartoes) ? b.cartoes : []) {
      const c = cartaoDoDisco(y);
      if (!c || cartoes.length >= MAX_CARTOES || total >= MAX_TOTAL) continue;
      if (ids.has(c.id)) c.id = novoId();
      ids.add(c.id);
      cartoes.push(c);
      total++;
    }
    const fonte = limpo(b.fonte, 120);
    r.push({ id: typeof b.id === 'string' && /^[\w-]{1,64}$/.test(b.id) && !r.some((o) => o.id === b.id) ? b.id : novoId(), nome, cartoes, criadoEm: typeof b.criadoEm === 'string' && !Number.isNaN(Date.parse(b.criadoEm)) ? b.criadoEm : new Date().toISOString(), ...(fonte ? { fonte } : {}), ...(ehDia(b.prova) ? { prova: b.prova } : {}) });
  }
  return r;
}
