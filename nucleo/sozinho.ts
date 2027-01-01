import { extrairQuando, falarQuando } from './datas';
import { falarGatilho } from './gatilhos';
import { nomeDaJanela, porCento, venceu, type Limite } from './limites';
import { temOQueFazer } from './objetivos';
import type { Retrato } from './protocolo';
import { quandoRonda } from './ronda';
import { agendaDe, falarAgenda } from './rotinas';
import { limparPontas, normalizar } from './texto';

/** Uma pausa em tudo que ele começa sozinho. Sem `ate`, vale até a pessoa mandar voltar. */
export interface Folga { ate?: string }
/** O trabalho que ele começa sem ninguém pedir. */
export interface Sozinho { folga?: Folga; /** De 0 a 1: daqui para cima, o resto do limite da IA fica para a pessoa. Em 1, não guarda nada. */ teto: number }

export const TETOS = [0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;
export const sozinhoPadrao = (): Sozinho => ({ teto: 0.8 });
/** Um ano: mais que isso é "até eu mandar". */
const MAIS_LONGE_MS = 366 * 86_400_000;

export function sozinhoDoDisco(v: unknown): Sozinho {
  const s = (v && typeof v === 'object' ? v : {}) as { folga?: Partial<Folga>; teto?: unknown };
  const teto = TETOS.find((t) => t === s.teto) ?? sozinhoPadrao().teto, f = s.folga;
  if (!f || typeof f !== 'object') return { teto };
  // Uma data estragada não pode soltar o que a pessoa parou.
  return { teto, folga: typeof f.ate === 'string' && !Number.isNaN(Date.parse(f.ate)) ? { ate: f.ate } : {} };
}

export const emFolga = (s: Pick<Sozinho, 'folga'>, agora: Date): boolean => s.folga !== undefined && (s.folga.ate === undefined || Date.parse(s.folga.ate) > +agora);

/** Um número sem hora de renovar envelhece: depois disto ele não segura mais ninguém. */
const VALE_MS: Partial<Record<Limite['janela'], number>> = { sessao: 5 * 3_600_000, semana: 24 * 3_600_000, dia: 12 * 3_600_000 };

export interface Espera { por: 'folga' | 'limite' | 'gasto'; texto: string; /** Quando volta, se dá para saber. */ volta?: string }
/** Por que ele não começa nada sozinho agora. Nulo quando pode. */
export function esperaDe(s: Sozinho, limites: readonly Limite[], ia: { id: string; nome: string }, agora: Date, noTeto: { texto: string; volta: string } | null = null): Espera | null {
  if (emFolga(s, agora)) return { por: 'folga', texto: s.folga!.ate ? `Parado até ${ateQuando(new Date(s.folga!.ate), agora)}.` : 'Parado até você mandar voltar.', ...(s.folga!.ate ? { volta: s.folga!.ate } : {}) };
  if (noTeto) return { por: 'gasto', texto: `${noTeto.texto} Volto dia 1º.`, volta: noTeto.volta };
  if (s.teto >= 1) return null;
  const cheio = limites.filter((l) => l.provedor === ia.id && VALE_MS[l.janela] !== undefined && l.usado >= s.teto && !venceu(l, +agora) && (l.renovaEm !== undefined || +agora - l.vistoEm < VALE_MS[l.janela]!))
    // O que demora mais para renovar é o que manda.
    .reduce<Limite | null>((a, l) => (a && (a.renovaEm ?? 0) >= (l.renovaEm ?? 0) ? a : l), null);
  if (!cheio) return null;
  return {
    por: 'limite', ...(cheio.renovaEm ? { volta: new Date(cheio.renovaEm).toISOString() } : {}),
    texto: `Esperando o limite de ${ia.nome}: ${nomeDaJanela(cheio).toLowerCase()} em ${porCento(cheio.usado)}.${cheio.renovaEm ? ` Volto ${falarQuando(new Date(cheio.renovaEm), agora)}.` : ''}`,
  };
}
/** A forma que vai para a tela. */
export const comEspera = (s: Sozinho, espera: Espera | null): Sozinho & { espera?: Espera } => ({ teto: s.teto, ...(s.folga ? { folga: s.folga } : {}), ...(espera ? { espera } : {}) });
/** "as 18h", "amanhã às 6h" */
export const ateQuando = (d: Date, agora: Date): string => falarQuando(d, agora).replace(/^hoje às /, 'as ');

/** No bom dia: quem pausou ontem pode ter esquecido. */
export const avisoDaFolga = (s: Sozinho, agora: Date): string => (emFolga(s, agora) ? `Ainda não estou fazendo nada sozinho: você pediu para eu parar ${s.folga!.ate ? `até ${ateQuando(new Date(s.folga!.ate), agora)}` : 'até mandar voltar'}.` : '');

const CEDO = 6;
/** Até quando vai a pausa: "até as 18h", "por 2 horas", "até amanhã", "hoje". Indefinido: até mandar voltar. Nulo: não entendi. */
export function lerPausa(dito: string, agora: Date): Date | undefined | null {
  const n = limparPontas(normalizar(dito));
  if (!n || /^(?:ate )?(?:eu (?:mandar|dizer|falar|pedir|voltar)|segunda ordem|nova ordem|sempre)\b/.test(n)) return undefined;
  const noDia = (mais: number, hora: number): Date => new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + mais, hora);
  if (/^(?:so )?(?:por )?hoje$|^(?:por )?hoje (?:o dia )?(?:todo|inteiro)$|^o dia (?:todo|inteiro)$|^ate o fim do dia$/.test(n)) return noDia(1, 0);
  if (/^(?:so )?(?:por )?(?:agora|um tempo|um pouco|enquanto)$/.test(n)) return new Date(+agora + 3_600_000);
  const q = extrairQuando(/^(?:por|durante|pelas proximas|nas proximas|pelos proximos|nos proximos) /.test(n) ? n.replace(/^(?:por|durante|pelas proximas|nas proximas|pelos proximos|nos proximos) (?:mais )?/, 'daqui a ') : n.replace(/^ate (?:a |o )?(?=amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|dia|semana)/, '').replace(/^ate /, ''), agora);
  if (!q || q.repetir || limparPontas(q.resto)) return null;
  // "Até amanhã" é até a pessoa acordar, e não a mesma hora de agora.
  const ate = q.comHora || /\b(?:horas?|minutos?|dias?)\b/.test(n) ? q.quando : new Date(q.quando.getFullYear(), q.quando.getMonth(), q.quando.getDate(), CEDO);
  return +ate > +agora && +ate - +agora <= MAIS_LONGE_MS ? ate : null;
}

export interface Proximo { id: string; de: 'rotina' | 'ronda' | 'objetivo' | 'painel' | 'pagina' | 'lista'; titulo: string; /** Vazio quando depende de algo acontecer. */ quando: string; dito: string; /** Gasta uso da IA. */ gasta?: true; /** O painel, ou o endereço, que o clique abre. */ alvo?: string }

/** A próxima vez de um horário. O de hoje que já rodou, ou já passou, fica para o próximo dia. */
export function proximaHora(a: { horas: readonly string[]; dias: readonly number[] }, agora: Date): string {
  for (let i = 0; i <= 7; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i);
    if (!a.dias.includes(d.getDay())) continue;
    for (const h of [...a.horas].sort()) { const q = new Date(d); q.setHours(Number(h.slice(0, 2)), Number(h.slice(3)), 0, 0); if (+q > +agora) return q.toISOString(); }
  }
  return '';
}

export type FontesDoSozinho = Pick<Retrato, 'rotinas' | 'objetivos' | 'tarefas'> & Partial<Pick<Retrato, 'ronda' | 'vigiadas' | 'adiantar' | 'paineis' | 'sozinho'>>;
/** Tudo que ele vai fazer sem ninguém pedir, do que vem antes para o que vem depois. Na pausa, conta de quando ela acaba. */
export function oQueVem(r: FontesDoSozinho, hoje: Date): Proximo[] {
  const l: Proximo[] = [], parado = r.sozinho && emFolga(r.sozinho, hoje) ? r.sozinho.folga! : null;
  const agora = parado?.ate ? new Date(parado.ate) : hoje;
  for (const x of r.rotinas) {
    const a = agendaDe(x);
    if (!x.ligada || (!a && !x.gatilho)) continue;
    l.push({ id: x.id, de: 'rotina', titulo: x.nome, quando: a ? proximaHora({ horas: [a.hora], dias: a.dias }, agora) : '', dito: a ? falarAgenda(a) : falarGatilho(x.gatilho!) });
  }
  if (r.ronda?.ligada) l.push({ id: 'ronda', de: 'ronda', titulo: 'Ronda', quando: proximaHora(r.ronda, agora), dito: quandoRonda(r.ronda), gasta: true });
  for (const o of r.objetivos.lista) if (o.estado === 'andando' && o.quando && temOQueFazer(o)) l.push({ id: o.id, de: 'objetivo', titulo: o.titulo, quando: proximaHora({ horas: [o.quando.hora], dias: o.quando.dias }, agora), dito: falarAgenda(o.quando), gasta: true });
  for (const b of r.paineis?.buscas ?? []) l.push({ id: b.id, alvo: b.painel, de: 'painel', titulo: b.titulo, quando: proximaHora(b, agora), dito: quandoRonda(b), gasta: true });
  for (const p of r.vigiadas ?? []) if (p.proxima) l.push({ id: p.id, de: 'pagina', titulo: p.nome, quando: p.proxima, dito: p.cada ?? '', alvo: p.url });
  if (r.adiantar?.ligado && r.tarefas.some((t) => !t.feita && !t.adianto && !t.deFora)) l.push({ id: 'lista', de: 'lista', titulo: 'Adiantar a sua lista', quando: '', dito: 'quando você ficar meia hora sem mexer aqui', gasta: true });
  for (const x of l) if (parado && !parado.ate) x.quando = ''; else if (x.de === 'pagina' && Date.parse(x.quando) < +agora) x.quando = agora.toISOString();
  return l.sort((a, b) => (a.quando || '9').localeCompare(b.quando || '9'));
}

/** "O que você faz sozinho?", "não faz nada sozinho até as 18h", "pode voltar a trabalhar sozinho". */
export function interpretarSozinho(texto: string): { acao: 'trabalho_sozinho'; args: { fazer: string; ate?: string; limite?: number } } | null {
  if (texto.length > 160) return null;
  const limpo = limparPontas(texto.normalize('NFC')), n = normalizar(limpo).replace(/[?!.]+$/, '').trim();
  const e = (fazer: string, mais: { ate?: string; limite?: number } = {}) => ({ acao: 'trabalho_sozinho' as const, args: { fazer, ...mais } });
  const SO = '(?:sozinh[oa]|por conta propria|sem eu pedir)', TUDO = `(?:tudo |todas as coisas |as coisas |o )?(?:que )?(?:voce )?(?:faz|fazendo|roda|trabalha|trabalho) ${SO}`;
  const pausa = new RegExp(`^(?:nao (?:faz|faca|comeca|comece|roda|rode) (?:mais )?nada ${SO}|nao trabalh[ae] (?:mais )?${SO}|(?:para|pare) de (?:trabalhar|fazer (?:as )?coisas) ${SO}|(?:pausa|pause|para|pare|suspende|suspenda) ${TUDO})(?:,? (.{2,60}))?$`).exec(n);
  if (pausa) return e('pausar', pausa[1] ? { ate: pausa[1] } : {});
  if (new RegExp(`^(?:(?:ja )?pode (?:voltar a )?|volt[ae] a )(?:trabalhar|fazer (?:as |suas )?coisas) ${SO}(?: de novo| agora)?$|^(?:continua|continue|retoma|retome|volta|volte) (?:com )?${TUDO}$`).test(n)) return e('voltar');
  const teto = /^(?:so )?(?:nao )?trabalh[ae] (?:sozinh[oa]|por conta propria) (?:so )?(?:ate|quando (?:o )?(?:limite|uso)(?: da ia)? (?:passar|chegar|estiver)(?: (?:de|em|a|acima de))?) (\d{2,3}) ?(?:%|por cento)(?: do (?:limite|uso))?$/.exec(n);
  if (teto) return e('limite', { limite: Number(teto[1]) });
  return new RegExp(`^(?:me )?(?:(?:mostra|diz|fala|conta|lista) )?(?:o )?que (?:e que )?(?:voce |vc )?(?:vai fazer|faz|ta fazendo|esta fazendo|tem (?:programado|marcado)(?: pra fazer| para fazer)?|(?:ta|esta) (?:programado|marcado)(?: (?:pra|para) (?:rodar|fazer))?) ${SO}(?: hoje| amanha| agora)?$`).test(n) ? e('ver') : null;
}
