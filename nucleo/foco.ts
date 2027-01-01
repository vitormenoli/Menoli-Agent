import { anotar, doTrecho, procurarCaderno, somar, trechoDito, type Caderno } from './cadernos';
import { extrairQuando, NUM, paraNumero } from './datas';
import type { Deposito } from './deposito';
import { umaLinha } from './habilidades';
import type { Pedido } from './intencoes';
import type { DoServidor } from './protocolo';
import { diaLocal } from './rotinas';
import { limparPontas, normalizar, semGentileza } from './texto';

/** Um tempo para se concentrar. Fica no arquivo de dados para não se perder se o app reabrir no meio. */
export interface SessaoDeFoco { desde: string; ate: string; assunto: string; /** Programas e sites de que a pessoa quer ficar longe. */ evitar: string[]; /** Os avisos que esperam o fim. */ guardados: string[] }
/** O que a tela mostra. */
export interface FocoNaTela { desde: string; ate: string; assunto: string; avisos: number }

export const FOCO_DE_COSTUME = 50;
const MENOR = 1, MAIOR = 8 * 60;
const MAX_GUARDADOS = 30, MAX_EVITAR = 8;
/** Menos que isto foi engano, e não conta. */
const CONTA_MIN = 5;
/** O app ficou fechado depois da hora: ninguém sabe se a pessoa continuou. */
const ATRASADO_MS = 10 * 60_000;
export const CADERNO_DE_FOCO = 'Foco';

const data = (v: unknown): v is string => typeof v === 'string' && v.length <= 30 && !Number.isNaN(Date.parse(v));
const textos = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map((x) => umaLinha(x, max)).filter(Boolean).slice(0, n);
export function focoDoDisco(v: unknown): SessaoDeFoco | null {
  const f = (v && typeof v === 'object' ? v : {}) as Partial<SessaoDeFoco>;
  return data(f.desde) && data(f.ate) && f.desde < f.ate ? { desde: f.desde, ate: f.ate, assunto: typeof f.assunto === 'string' ? umaLinha(f.assunto, 80) : '', evitar: textos(f.evitar, MAX_EVITAR, 40), guardados: textos(f.guardados, MAX_GUARDADOS, 300) } : null;
}
export const focoParaTela = (f: SessaoDeFoco | null): { foco?: FocoNaTela } => (f ? { foco: { desde: f.desde, ate: f.ate, assunto: f.assunto, avisos: f.guardados.length } } : {});

export function falarMinutos(m: number): string {
  const [h, r] = [Math.floor(m / 60), m % 60];
  return !h ? `${r} ${r === 1 ? 'minuto' : 'minutos'}` : r ? `${h}h${String(r).padStart(2, '0')}` : `${h} ${h === 1 ? 'hora' : 'horas'}`;
}
export const falarHora = (iso: string): string => { const d = new Date(iso), m = d.getMinutes(); return `${d.getHours()}h${m ? String(m).padStart(2, '0') : ''}`; };
export const faltam = (f: Pick<SessaoDeFoco, 'ate'>, agora: Date): number => Math.max(0, Math.ceil((Date.parse(f.ate) - +agora) / 60_000));
const enumerar = (l: readonly string[], e = 'e'): string => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${e} ${l.at(-1)}`);
const sobre = (assunto: string): string => (assunto ? `: ${assunto}` : '');

/** Quantos minutos de foco nesse período, do caderno que ele mesmo preenche. */
export function minutosDeFoco(cadernos: readonly Caderno[], quando: string, agora: Date): { minutos: number; vezes: number } {
  const c = procurarCaderno(cadernos, CADERNO_DE_FOCO), t = trechoDito(quando, agora), l = c && c.unidade === 'min' && t ? doTrecho(c, t) : [];
  return { minutos: somar(l), vezes: l.length };
}

// "YouTube Studio" é trabalho, e não o YouTube.
const NAO_E: Record<string, RegExp> = { youtube: /youtube studio|studio do youtube/, claude: /^$/ };
/** O nome do programa ou o título da janela tem uma das coisas de que ela quer distância? */
export function desvio(janela: { programa: string; titulo: string }, evitar: readonly string[]): string | null {
  const n = ` ${normalizar(`${janela.programa} ${janela.titulo}`).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return evitar.find((e) => { const q = normalizar(e).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return q !== '' && n.includes(` ${q} `) && !NAO_E[q]?.test(n); }) ?? null;
}

export interface PartesDoFoco {
  deposito: Deposito;
  /** Direto para a tela e a voz, sem passar por quem segura os avisos. */
  emitir(m: DoServidor): void;
  mudou(): void;
  /** Dá para saber que janela está na frente? Só no Windows. */
  veJanelas: boolean;
  agora?(): Date;
}
export interface Fim { minutos: number; hoje: number; assunto: string; guardados: string[] }

const CHAMA_DE_NOVO_MS = 5 * 60_000, MAX_CHAMADOS = 3;

/** Segura os avisos, conta o tempo e chama de volta quem pediu para ser chamado. */
export class CuidarDoFoco {
  private seguidas = 0;
  private chamados = 0;
  private chamou = -Infinity;
  constructor(private readonly p: PartesDoFoco) {}

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  get atual(): SessaoDeFoco | null { return this.p.deposito.ler().foco; }
  get veJanelas(): boolean { return this.p.veJanelas; }
  private por(f: SessaoDeFoco | null): void { this.p.deposito.mudar((d) => { d.foco = f; }); this.p.mudou(); }

  /** Já em foco, muda o que está valendo e continua contando desde o começo. */
  comecar(q: { ate: Date; assunto: string; evitar: string[] }): SessaoDeFoco {
    const antes = this.atual, f: SessaoDeFoco = { desde: antes?.desde ?? this.agora().toISOString(), ate: q.ate.toISOString(), assunto: umaLinha(q.assunto, 80) || (antes?.assunto ?? ''), evitar: q.evitar.length ? textos(q.evitar, MAX_EVITAR, 40) : antes?.evitar ?? [], guardados: antes?.guardados ?? [] };
    this.seguidas = this.chamados = 0;
    this.chamou = -Infinity;
    this.por(f);
    return f;
  }
  mudarHora(ate: Date): SessaoDeFoco | null { const f = this.atual; if (f) this.por({ ...f, ate: ate.toISOString() }); return this.atual; }
  guardar(aviso: string): void { const f = this.atual; if (f) this.por({ ...f, guardados: [...f.guardados, umaLinha(aviso, 300)].slice(-MAX_GUARDADOS) }); }

  /** Anota o tempo e devolve o que ficou esperando. `sabe`: falso quando o app estava fechado na hora do fim. */
  acabar(sabe = true): Fim | null {
    const f = this.atual, agora = this.agora();
    if (!f) return null;
    const minutos = Math.round((Math.min(+agora, Date.parse(f.ate)) - Date.parse(f.desde)) / 60_000);
    this.por(null);
    if (sabe && minutos >= CONTA_MIN) try { anotar(this.p.deposito, CADERNO_DE_FOCO, { dia: diaLocal(new Date(f.desde)), valor: minutos, oQue: f.assunto }, { unidade: 'min', conta: 'soma' }); } catch { /* caderno cheio: o foco acaba do mesmo jeito */ }
    return { minutos: Math.max(0, minutos), hoje: minutosDeFoco(this.p.deposito.ler().cadernos, 'hoje', agora).minutos, assunto: f.assunto, guardados: f.guardados };
  }

  tique(): void {
    const f = this.atual, atraso = f ? +this.agora() - Date.parse(f.ate) : -1;
    if (atraso < 0) return;
    const sabe = atraso < ATRASADO_MS, fim = this.acabar(sabe)!;
    if (sabe) this.p.emitir({ tipo: 'aviso', titulo: 'Foco', texto: contarFim(fim), falar: true, tom: 'ok' });
    // Poucos avisos ele conta em voz alta. Mais do que isso, ficam só na tela.
    if (fim.guardados.length) this.p.emitir({ tipo: 'aviso', titulo: 'Enquanto você focava', texto: fim.guardados.join('\n'), falar: sabe && fim.guardados.length < 3, tom: 'info' });
  }

  /** A janela da frente, de tempos em tempos. Nada dela é guardado. */
  naFrente(janela: { programa: string; titulo: string } | null): void {
    const f = this.atual, agora = +this.agora(), qual = f && janela ? desvio(janela, f.evitar) : null;
    this.seguidas = qual ? this.seguidas + 1 : 0;
    // Passar por uma aba não é se distrair. E depois de três chamados, quem manda é a pessoa.
    if (!f || !qual || this.seguidas < 2 || this.chamados >= MAX_CHAMADOS || agora - this.chamou < CHAMA_DE_NOVO_MS) return;
    this.chamou = agora;
    this.chamados++;
    this.p.emitir({ tipo: 'aviso', titulo: 'Foco', texto: `Você pediu para ficar longe de ${qual} até ${falarHora(f.ate)}.${f.assunto ? ` Volta para: ${f.assunto}.` : ''}`, falar: true, tom: 'info', urgente: true });
  }
}

export const contarFim = (f: Fim): string => `Foco encerrado${f.minutos ? `: ${falarMinutos(f.minutos)}${f.assunto ? `, em ${f.assunto}` : ''}` : ''}.${f.hoje > f.minutos ? ` Hoje já são ${falarMinutos(f.hoje)}.` : ''}`;
export function contarComeco(f: SessaoDeFoco, mudou: boolean, veJanelas: boolean): { texto: string; fala: string } {
  const ate = falarHora(f.ate), evitar = f.evitar.length ? (veJanelas ? ` Se você abrir ${enumerar(f.evitar, 'ou')}, eu chamo de volta.` : ` Neste sistema eu não vejo o que você abre, então ficar longe de ${enumerar(f.evitar)} é com você.`) : '';
  return { texto: `${mudou ? 'Mudei. ' : ''}Foco até ${ate}${sobre(f.assunto)}. Meus avisos esperam até lá. Lembretes, compromissos e rotinas continuam.${evitar}`, fala: mudou ? `Foco até ${ate}.` : `Foco até ${ate}. Bom trabalho!` };
}

// ---------------------------------------------------------------- O que a pessoa fala

const DURA = new RegExp(`\\b(?:(?:por|de|durante|nos? proxim[oa]s?|uns|umas|so|mais) )*(?:(meia hora)|(\\d{1,2})h(\\d{2})\\b|${NUM} ?(minutos?|min|m|horas?|h)\\b(?: e (?:(meia)|${NUM}(?: ?(?:minutos?|min))?)\\b)?)(?: de foco)?`);
function lerDuracao(n: string): { minutos: number; de: number; ate: number } | null {
  const m = DURA.exec(n);
  if (!m) return null;
  const hora = m[5]?.startsWith('h'), v = m[1] ? 30 : m[2] ? Number(m[2]) * 60 + Number(m[3]) : paraNumero(m[4]!) * (hora ? 60 : 1) + (m[6] ? (hora ? 30 : 0) : m[7] && hora ? paraNumero(m[7]) : 0);
  return Number.isFinite(v) && v > 0 ? { minutos: v, de: m.index, ate: m.index + m[0].length } : null;
}
/** Os minutos de "45 minutos", "1h30" ou "até as 15h". Nulo sem hora, ou com uma que não serve. */
export function minutosDitos(dito: string, agora: Date): number | null {
  const n = normalizar(dito), q = /^\s*ate\b/.test(n) ? extrairQuando(n.replace(/^\s*ate (?:as |a |o )?/, 'às '), agora) : null;
  const m = q?.comHora ? Math.round((+q.quando - +agora) / 60_000) : lerDuracao(n)?.minutos ?? null;
  return m !== null && m >= MENOR && m <= MAIOR ? m : null;
}

const MODO = /^(?:(?:(?:liga|ligue|ativa|ative|entra|entre|coloca|coloque|bota|bote|poe|comeca|comece|comecar|inicia|inicie|iniciar|quero|vamos de|faz|faca) )?(?:(?:o|no|em|um|uma|sessao de|tempo de) )*(?:modo (?:de )?foco|foco total|pomodoro)|(?:comeca|comece|comecar|inicia|inicie|iniciar|liga|ligue|entra em|entrar em|quero|preciso de|vou entrar em) (?:(?:o|um|uma|sessao de|tempo de) )*foco)\b/;
const SO_FOCO = /^foco\b/;
/** "Quero focar em vídeos de IA" é conversa. Sem tempo, só vale o que claramente é para agora. */
const VOU = /^(?:(?:eu )?(?:vou|quero|preciso|tenho que)|(?:me )?deixa (?:eu )?|me ajuda a) ?(?:me )?(?:focar|concentrar)\b/;
const AGORA = /^(?:me )?deixa\b|\bagora\b|\bsem (?:interrupc|aviso|distrac|barulho)/;
const SAI = /^(?:pronto )?(?:(?:sai|saia|sair|desliga|desligue|desativa|desative|para|pare|parar|termina|termine|encerra|encerre|acaba|acabe|cancela|cancele|tira|tire|fecha)(?: (?:o|do|com o|de|no))* (?:modo (?:de )?)?(?:foco|focar|pomodoro)|(?:eu )?(?:acabei|terminei|parei)(?: (?:o|com o|de|meu))* (?:foco|focar|pomodoro)|(?:fim do|chega de) foco)(?: agora| por hoje)?$/;
const QUANTO_FALTA = /^(?:quanto (?:tempo )?(?:de foco )?(?:ainda )?(?:falta|resta|tem)|(?:quanto|ate quando) (?:e|vai) (?:o |meu )?foco)(?: (?:ainda|de foco|do foco|(?:para|pra|pro) (?:o )?(?:acabar|terminar|fim)(?: (?:o|do) foco)?|(?:para|pra|pro) (?:o )?foco (?:acabar|terminar)))*$/;
const MAIS = new RegExp(`^(?:(?:coloca|coloque|bota|poe|da|me da|quero|estende|aumenta|continua|adiciona)(?: o foco)?(?: (?:em|por))? )?mais (.+?)(?: (?:de|no|do) foco)?$`);
const QUANTO_FOQUEI = /^(?:me (?:diz|fala) )?quanto (?:tempo )?(?:eu )?(?:ja )?(?:foquei|fiquei (?:em foco|focad[oa]|concentrad[oa])|me concentrei)\b ?(.*)$/;
const NAO_E_PROGRAMA = /^(?:(?:nenhum|nenhuma|qualquer|mais) )?(?:interrup\w+|avisos?|distra\w+|barulho|notifica\w+|parar?|falar|conversa|ninguem|nada|pausa|internet)\b/;
/** "Foco na câmera está ruim" não é um pedido. */
const E_FRASE = /\b(?:esta|estao|ta|tao|ficou|e|sao|foi|era|nao|quando|porque|depois|me (?:avisa|lembra|diz)|que)\b|[?!;:]/;

export function interpretarFoco(texto: string, agora: Date, atual: boolean, cadernos: readonly Caderno[] = []): Pedido | null {
  const cru = semGentileza(limparPontas(texto.normalize('NFC')), true).replace(/\s+/g, ' ').trim(), n = normalizar(cru);
  if (cru.length !== n.length || n.length > 200) return null;
  if (SAI.test(n)) return { acao: 'foco', args: { fazer: 'parar' } };
  const foquei = QUANTO_FOQUEI.exec(n);
  if (foquei) return procurarCaderno(cadernos, CADERNO_DE_FOCO) && trechoDito(foquei[1] || 'hoje', agora) ? { acao: 'caderno', args: { caderno: CADERNO_DE_FOCO, fazer: 'ver', quando: foquei[1] || 'hoje' } } : null;
  if (atual) {
    if (QUANTO_FALTA.test(n)) return { acao: 'foco', args: { fazer: 'ver' } };
    const mais = MAIS.exec(n)?.[1], minutos = mais && lerDuracao(mais);
    if (minutos && minutos.de === 0 && minutos.ate === mais.length) return { acao: 'foco', args: { fazer: 'mais', minutos: minutos.minutos } };
  }
  const abre = MODO.exec(n) ?? SO_FOCO.exec(n), vou = abre ? null : VOU.exec(n), comeco = abre ?? vou;
  if (!comeco) return null;
  let resto = cru.slice(comeco[0].length);
  const tira = (de: number, ate: number): void => { resto = `${resto.slice(0, de)} ${resto.slice(ate)}`; };
  // A hora primeiro: em "até as 15h", o "15h" não são quinze horas de foco.
  const ate = /\bate (?:as |a |o )?(?:meio[- ]dia(?: e meia)?|meia[- ]noite|\d{1,2}(?: ?(?:h|horas?|:)(?: ?\d{2})?)?(?: e meia)?(?: d[ao] (?:manha|tarde|noite))?)/.exec(normalizar(resto)), m = ate ? null : lerDuracao(normalizar(resto));
  let minutos = m?.minutos ?? 0;
  if (m) tira(m.de, m.ate);
  if (ate) {
    const dito = minutosDitos(ate[0], agora);
    if (dito === null) return null;
    minutos = dito;
    tira(ate.index, ate.index + ate[0].length);
  }
  const sem = /\b(?:sem|longe d[eoa])(?: (?:abrir|usar|ver|mexer n[oa]|entrar n[oa]|olhar))?(?: [oa]s?)? (.+?)(?= (?:por|ate|durante|n[oa]s?|em|para|pra) |\s*$)/.exec(normalizar(resto));
  let evitar: string[] = [];
  if (sem) {
    const onde = sem.index + sem[0].length;
    evitar = resto.slice(onde - sem[1]!.length, onde).split(/\s*,\s*(?:nem |e |ou )?|\s+(?:nem|e|ou)\s+/i).map((x) => limparPontas(x.replace(/^(?:[oa]s?|n[oa]s?|usar|abrir|ver)\s+/i, ''))).filter((x) => x && x.length <= 40 && !NAO_E_PROGRAMA.test(normalizar(x)));
    tira(sem.index, onde);
  }
  const assunto = limparPontas(resto.replace(/\s+/g, ' ').trim().replace(/^(?:(?:agora|um pouco|aqui|total|ai)\b[, ]*)+/i, '').replace(/^(?:n[oa]s?|em|com|para|pra|pro|d[eoa])\s+/i, '').replace(/[, ]+(?:agora|aqui|ai|a partir de agora)$/i, '')).replace(/^(?:agora|aqui|em|por|de|com)$/i, '');
  if (E_FRASE.test(normalizar(assunto)) || assunto.length > 80) return null;
  if (!minutos && ((vou && !AGORA.test(n)) || (SO_FOCO.test(n) && !evitar.length && !/^foco(?: agora)?$/.test(n) && assunto.split(' ').length > 4))) return null;
  // "Foco de incêndio", "foco da lente": é um assunto, e não um tempo.
  if (SO_FOCO.test(n) && !minutos && /^foco d[eoa]\b/.test(n)) return null;
  if (minutos > MAIOR) return null;
  return { acao: 'foco', args: { fazer: 'comecar', ...(minutos ? { minutos } : {}), ...(assunto ? { assunto } : {}), ...(evitar.length ? { longe_de: evitar.join(', ') } : {}) } };
}
