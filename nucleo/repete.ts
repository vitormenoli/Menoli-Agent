import type { ConversaGuardada } from './conversas';
import type { Pedido } from './intencoes';
import type { Ferramenta } from './ferramentas/registro';
import { diaLocal, extrairAgenda, falarAgenda, type Agenda } from './rotinas';
import { limparPontas, normalizar, semGentileza, separarAtivacao } from './texto';
import type { Rotina } from './tipos';

/**
 * O mesmo pedido, em três dias, perto do mesmo horário: dá para virar rotina. Sem IA. A conta é feita na hora em cima das
 * conversas que já estão guardadas, e daqui só fica um código do que a pessoa já viu, sem o texto.
 */
export interface PedidoFeito { texto: string; quando: string; /** Já calculada, conversa por conversa, para a conta do fim não travar a janela. */ chave?: string }
export interface Repetido extends Agenda { codigo: string; /** Como ela pediu da última vez. */ texto: string; nome: string; /** Em quantos dias. */ vezes: number }
/** `vezes`: quantas apareceu. `fim`: ela respondeu, ou fechou. */
export interface JaVisto { codigo: string; vezes: number; fim?: true }
export interface JaSugeridos { /** O mais novo no fim. */ vistos: JaVisto[]; /** Sorteado neste computador, para o mesmo pedido ter outro código em outro lugar. */ sal?: string; /** O último dia em que uma sugestão apareceu. */ dia?: string }

export const DIAS_OLHADOS = 28;
const DIAS_IGUAIS = 3;
const PERTO_MIN = 45;
/** O que ela largou há mais de uma semana não é mais costume. */
const RECENTE_MS = 8 * 86_400_000;
const MAX_VISTOS = 200;
/** Se ela não estava olhando, aparece mais uma vez em outro dia. Depois, nunca mais. */
const MAX_VEZES = 2;
const MAX_TEXTO = 200;

// Só jeito de pedir ou ligação: tirar não muda o que foi pedido. "Não", "sem" e os números ficam.
const TANTO_FAZ = new Set('a o as os um uma de do da dos das no na nos nas em e que eu me mim pra para por com ai la oi ola hoje agora favor pfv quero queria preciso pode poderia consegue da diz fala conta mostra manda faz faca qual quais como esta ta sao eh meu minha meus minhas'.split(' '));
/** O pedido sem o jeito de pedir, na ordem em que foi dito: trocar a ordem pode trocar o sentido. */
export function chaveDoPedido(texto: string): string {
  const p = normalizar(semGentileza(texto.normalize('NFC'), true)).match(/[\p{L}\p{N}]+/gu) ?? [];
  return p.filter((x) => !TANTO_FAZ.has(x)).join(' ');
}

/** Um número curto no lugar do pedido, para saber que ele já apareceu sem guardar o que foi dito. */
export function codigoDoPedido(texto: string, sal: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of `${sal} ${chaveDoPedido(texto)}`) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// Mexe, manda, gasta ou não tem volta. Isso ninguém quer acontecendo sozinho por causa de um palpite.
const MEXE = /\b(?:apag|delet|exclu|remov|limp|esvazi|format|desinstal|instal|envi|mand[ae]r?\b.{0,40}\b(?:e-?mail|mensagem|zap|whats\w*|telegram)|respond|encaminh|public|post[ae]|agend|compr|pag[aou]|transf|pix\b|deslig|reinici|suspend|rod[ae]|execut|termin|commit|push|deploy|assin|cancel|mov[ae]|renome|substitu|troc|cri[ae]|salv|edit|grav|anot|marc|lembr|me avis|adicion|coloc|bot[ae]\b|escrev|corrij|corrig|conser|continu)/;
// Sem o resto da conversa, o pedido não diz do que se trata.
const DEPENDE = /\b(?:isso|isto|aquilo|esse|essa|esses|essas|aquele|aquela|ele|ela|eles|elas|dele|dela|disso|nisso|outr[oa]s?|de novo|novamente)\b|\b(?:tambem|mais)$|^(?:e|entao|mas|tambem)\b/;

/** Dá para entender sem ler o que veio antes. */
export const completo = (texto: string): boolean => { const n = normalizar(limparPontas(texto)); return n.split(' ').length >= 3 && !DEPENDE.test(n); };
/** Serve para um pedido que só a IA entende: nada nele muda, manda ou gasta. */
export function serveSemComando(texto: string): boolean {
  const n = normalizar(limparPontas(texto));
  return chaveDoPedido(texto).split(' ').length >= 2 && !MEXE.test(n);
}
const LEVES = new Set(['abrir_programa', 'abrir_site', 'abrir_pasta', 'volume']);
const SEM_GRACA = new Set(['que_horas', 'hora', 'calcular']);
/** Serve para um comando pronto: só consulta, ou só abre algo, e nada dele pergunta antes. */
export const serveComando = (pedidos: readonly Pedido[], obter: (nome: string) => Ferramenta | undefined): boolean => pedidos.length > 0 && pedidos.every((p) => {
  const f = obter(p.acao);
  return Boolean(f) && !SEM_GRACA.has(f!.nome) && f!.nivel === 'livre' && !f!.nivelMinimo && f!.grupo !== 'ajustes' && (f!.soLeitura === true || LEVES.has(f!.nome)) && !f!.perguntar?.(p.args);
});

/** O que a própria pessoa pediu aqui. Em um terminal, o pedido depende da pasta, e com anexo depende do que veio junto. */
export function pedidosDaConversa(c: Readonly<ConversaGuardada>, desde: string, nome: string): PedidoFeito[] {
  if (c.temporaria || c.pasta !== undefined || c.projeto) return [];
  return c.falas.flatMap((f) => {
    if (f.de !== 'voce' || f.agente || f.colados || f.imagens || f.quando < desde || f.texto.length > MAX_TEXTO || f.texto.includes('\n') || f.texto.startsWith('/')) return [];
    const { chamou, resto } = separarAtivacao(f.texto, nome);
    const texto = limparPontas(chamou ? resto : f.texto);
    return texto ? [{ texto, quando: f.quando, chave: chaveDoPedido(texto) }] : [];
  });
}

const minutos = (d: Date): number => d.getHours() * 60 + d.getMinutes();
function agendaDos(dias: readonly { dia: number; min: number }[]): Agenda {
  const ordem = dias.map((d) => d.min).sort((a, b) => a - b), meio = ordem[Math.floor(ordem.length / 2)]!;
  const m = Math.min(23 * 60 + 55, Math.round(meio / 5) * 5), dois = (x: number): string => String(x).padStart(2, '0');
  const quais = [...new Set(dias.map((d) => d.dia))].sort();
  const fim = (d: number): boolean => d === 0 || d === 6;
  return { hora: `${dois(Math.floor(m / 60))}:${dois(m % 60)}`, dias: quais.length === 1 ? quais : quais.every(fim) ? [0, 6] : quais.some(fim) ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5] };
}

function nomeDaRotina(texto: string, comando: boolean, hora: string, rotinas: readonly Rotina[]): string {
  const limpo = semGentileza(texto, true).replace(/["“”;]/g, ''), curto = limpo.length > 40 ? limpo.slice(0, 40).replace(/\s+\S*$/, '').replace(/(?:\s+(?:[aeo]|[dn]?[aeo]s?|os|as|um|uma|com|para|pra|por|em|que))+$/i, '') : limpo;
  // O nome de uma rotina não pode ser igual a um comando, porque aí dizer o nome rodaria o comando.
  const base = comando ? `Pedido das ${Number(hora.slice(0, 2))}h${hora.endsWith('00') ? '' : hora.slice(3)}` : curto.charAt(0).toUpperCase() + curto.slice(1);
  const tem = new Set(rotinas.map((r) => normalizar(r.nome)));
  for (let i = 1; ; i++) { const nome = i === 1 ? base : `${base} ${i}`; if (!tem.has(normalizar(nome))) return nome; }
}

export interface OQueOlhar { agora: Date; rotinas: readonly Rotina[]; vistos: readonly JaVisto[]; sal: string; /** 'ia': só ela entende. */ serve(texto: string): 'comando' | 'ia' | null }

/** O pedido que mais se repete e ainda não virou rotina. Nulo na maior parte das vezes. */
export function acharRepetido(pedidos: readonly PedidoFeito[], o: OQueOlhar): Repetido | null {
  const desde = +o.agora - DIAS_OLHADOS * 86_400_000, vistos = new Set(o.vistos.filter((v) => v.fim || v.vezes >= MAX_VEZES).map((v) => v.codigo));
  const jaRotina = new Set(o.rotinas.flatMap((r) => [r.nome, ...r.passos]).map(chaveDoPedido));
  const grupos = new Map<string, Array<{ texto: string; quando: Date }>>();
  for (const p of pedidos) {
    const quando = new Date(p.quando), chave = p.chave ?? chaveDoPedido(p.texto);
    if (!chave || !(+quando >= desde && +quando <= +o.agora)) continue;
    grupos.set(chave, [...(grupos.get(chave) ?? []), { texto: p.texto, quando }]);
  }
  let melhor: Repetido | null = null, ultimo = 0;
  for (const [chave, vezes] of grupos) {
    if (vezes.length < DIAS_IGUAIS || jaRotina.has(chave)) continue;
    vezes.sort((a, b) => +a.quando - +b.quando);
    // A faixa de horário, a partir de cada vez, que pega mais dias diferentes.
    let faixa: Array<{ dia: number; min: number; quando: Date; texto: string }> = [];
    for (const inicio of new Set(vezes.map((v) => minutos(v.quando)))) {
      const porDia = new Map<string, (typeof faixa)[number]>();
      for (const v of vezes) { const min = minutos(v.quando), dia = diaLocal(v.quando); if (min >= inicio && min <= inicio + PERTO_MIN && !porDia.has(dia)) porDia.set(dia, { dia: v.quando.getDay(), min, ...v }); }
      if (porDia.size > faixa.length) faixa = [...porDia.values()];
    }
    const fim = faixa.at(-1);
    if (!fim || faixa.length < DIAS_IGUAIS || +o.agora - +fim.quando > RECENTE_MS) continue;
    if (melhor && (faixa.length < melhor.vezes || (faixa.length === melhor.vezes && +fim.quando <= ultimo))) continue;
    const codigo = codigoDoPedido(fim.texto, o.sal);
    // Com horário no texto, ela já está marcando algo, e não repetindo.
    if (vistos.has(codigo) || !completo(fim.texto) || extrairAgenda(fim.texto, o.agora)) continue;
    const jeito = o.serve(fim.texto);
    if (!jeito) continue;
    const agenda = agendaDos(faixa);
    melhor = { codigo, texto: fim.texto, vezes: faixa.length, ...agenda, nome: nomeDaRotina(fim.texto, jeito === 'comando', agenda.hora, o.rotinas) };
    ultimo = +fim.quando;
  }
  return melhor;
}

/** O que o clique vai criar, dito antes dele. */
export const falarRepetido = (r: Repetido): string => `Você pediu isto em ${r.vezes} dias, perto do mesmo horário. A rotina faria “${r.texto}” ${falarAgenda(r)}.`;
export const argsDaRotina = (r: Repetido): { nome: string; passos: string; quando: string } => ({ nome: r.nome, passos: r.texto.replace(/;/g, ','), quando: r.dias.join('') === '06' ? falarAgenda(r).replace('sábado e domingo', 'todo fim de semana') : falarAgenda(r) });

const guardar = (j: JaSugeridos, v: JaVisto): JaVisto[] => [...j.vistos.filter((x) => x.codigo !== v.codigo), v].slice(-MAX_VISTOS);
export const marcarMostrado = (j: JaSugeridos, codigo: string, sal: string, agora: Date): JaSugeridos => ({ sal, dia: diaLocal(agora), vistos: guardar(j, { codigo, vezes: (j.vistos.find((x) => x.codigo === codigo)?.vezes ?? 0) + 1 }) });
export const marcarRespondido = (j: JaSugeridos, codigo: string): JaSugeridos => ({ ...j, vistos: guardar(j, { codigo, vezes: j.vistos.find((x) => x.codigo === codigo)?.vezes ?? 1, fim: true }) });
export function jaSugeridosDoDisco(v: unknown): JaSugeridos {
  const j = (v && typeof v === 'object' ? v : {}) as Partial<JaSugeridos>;
  const vistos = (Array.isArray(j.vistos) ? j.vistos : []).flatMap((x: Partial<JaVisto> | null): JaVisto[] => (x && typeof x.codigo === 'string' && /^[a-z0-9]{1,14}$/.test(x.codigo) ? [{ codigo: x.codigo, vezes: Number.isInteger(x.vezes) ? Math.max(1, x.vezes!) : 1, ...(x.fim === true ? { fim: true as const } : {}) }] : []));
  // Sem o sal, os códigos não dizem mais nada.
  return typeof j.sal === 'string' && /^[\w-]{8,64}$/.test(j.sal) ? { vistos: vistos.slice(-MAX_VISTOS), sal: j.sal, ...(typeof j.dia === 'string' && /^\d{4}-\d\d-\d\d$/.test(j.dia) ? { dia: j.dia } : {}) } : { vistos: [] };
}
