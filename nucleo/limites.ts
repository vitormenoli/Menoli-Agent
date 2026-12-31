import { limparPontas, normalizar, semGentileza } from './texto';

/** `outra`: o provedor conta um limite, mas não diz de quanto tempo. */
export type JanelaDoLimite = 'sessao' | 'semana' | 'minuto' | 'dia' | 'outra';

/** Só números: nunca a resposta, o pedido nem a conta. */
export interface Limite {
  provedor: string;
  janela: JanelaDoLimite;
  medida?: 'pedidos' | 'tokens';
  /** De 0 a 1. */
  usado: number;
  /** Quando volta ao começo, em milissegundos. */
  renovaEm?: number;
  /** Quando o provedor informou. */
  vistoEm: number;
}

export const CANTOS = ['baixo-direita', 'baixo-esquerda', 'cima-direita', 'cima-esquerda'] as const;
export type CantoDosLimites = (typeof CANTOS)[number];
export interface ConfigLimites { mostrar: boolean; canto: CantoDosLimites }
export const LIMITES: Readonly<ConfigLimites> = { mostrar: true, canto: 'baixo-direita' };

const ALTO = 0.8;
const NO_FIM = 0.95;
export type NivelDoLimite = 'normal' | 'alto' | 'fim';
export const nivelDoLimite = (usado: number): NivelDoLimite => (usado >= NO_FIM ? 'fim' : usado >= ALTO ? 'alto' : 'normal');
export const PALAVRA_DO_NIVEL: Record<NivelDoLimite, string> = { normal: '', alto: 'quase no limite', fim: 'no fim' };

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const parte = (v: number): number => Math.min(1, Math.max(0, v));
/** Os programas contam em segundos. */
const deSegundos = (v: unknown): { renovaEm?: number } => { const n = numero(v); return n && n > 0 ? { renovaEm: n * 1000 } : {}; };

// ---------------------------------------------------------------- o que cada um informa

/** O evento `rate_limit_event`, que o Claude Code manda junto de cada resposta. */
export function doEventoDoClaude(evento: unknown, agora: number): Limite[] {
  const e = objeto(evento);
  if (e.type !== 'rate_limit_event') return [];
  const janelas = objeto(objeto(e.rate_limit_info).unifiedWindows);
  return ([['five_hour', 'sessao'], ['seven_day', 'semana']] as const).flatMap(([nome, janela]) => {
    const w = objeto(janelas[nome]);
    const usado = numero(w.utilization);
    return usado === null ? [] : [{ provedor: 'claude-code', janela, usado: parte(usado), ...deSegundos(w.resetsAt), vistoEm: agora }];
  });
}

const MESES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Dec 31, 3:10am" ou só "3:10am", na hora deste PC. */
function horaDoClaude(texto: string, agora: number): number | null {
  const m = /^(?:([a-z]{3})[a-z]* (\d{1,2})(?:,| at) )?(\d{1,2})(?::(\d\d))? ?([ap])m\b/i.exec(texto.trim());
  if (!m) return null;
  const hoje = new Date(agora);
  const hora = (Number(m[3]) % 12) + (m[5]!.toLowerCase() === 'p' ? 12 : 0);
  const mes = m[1] ? MESES.indexOf(m[1].toLowerCase()) : hoje.getMonth();
  if (mes < 0) return null;
  const d = new Date(hoje.getFullYear(), mes, m[2] ? Number(m[2]) : hoje.getDate(), hora, Number(m[4] ?? 0));
  // Sem o ano nem, às vezes, o dia: a renovação está sempre para a frente.
  if (+d < agora - 60_000) { if (m[1]) d.setFullYear(d.getFullYear() + 1); else d.setDate(d.getDate() + 1); }
  return +d;
}

/** A resposta de `/usage`. O resto dela fala dos hábitos da pessoa e é jogado fora aqui. */
export function doUsoDoClaude(texto: string, agora: number): Limite[] {
  return texto.split('\n').flatMap((linha): Limite[] => {
    const m = /^\s*Current (session|week \(all models\)): (\d+(?:\.\d+)?)% used\b(.*)$/i.exec(linha);
    if (!m) return [];
    const r = /\bresets (.+)$/i.exec(m[3]!);
    const renovaEm = r && horaDoClaude(r[1]!, agora);
    return [{ provedor: 'claude-code', janela: /^s/i.test(m[1]!) ? 'sessao' : 'semana', usado: parte(Number(m[2]) / 100), ...(renovaEm ? { renovaEm } : {}), vistoEm: agora }];
  });
}

/** A resposta de `account/rateLimits/read` do Codex. O tamanho da janela vem em minutos. */
export function doCodex(resposta: unknown, agora: number): Limite[] {
  const r = objeto(objeto(resposta).rateLimits);
  return [r.primary, r.secondary].flatMap((cru): Limite[] => {
    const w = objeto(cru);
    const usado = numero(w.usedPercent);
    if (usado === null) return [];
    const minutos = numero(w.windowDurationMins);
    return [{ provedor: 'codex', janela: minutos === 300 ? 'sessao' : minutos === 10_080 ? 'semana' : minutos === 1440 ? 'dia' : 'outra', usado: parte(usado / 100), ...deSegundos(w.resetsAt), vistoEm: agora }];
  });
}

/** "6m0s", "7.66s", "120ms", uma data, ou milissegundos desde 1970. */
function quandoRenova(v: string | null, agora: number): number | null {
  const t = v?.trim();
  if (!t) return null;
  if (/^\d{13}$/.test(t)) return Number(t);
  if (/^\d{4}-\d\d-\d\dT/.test(t)) { const d = Date.parse(t); return Number.isNaN(d) ? null : d; }
  if (!/^(?:\d+(?:\.\d+)?(?:ms|[dhms]))+$/.test(t)) return null;
  const vale: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
  return agora + [...t.matchAll(/(\d+(?:\.\d+)?)(ms|[dhms])/g)].reduce((soma, [, n, u]) => soma + Number(n) * vale[u!]!, 0);
}

/** Quem documenta de quanto tempo é cada limite. Dos outros, a tela não afirma. */
const JANELAS: Record<string, Partial<Record<'pedidos' | 'tokens', JanelaDoLimite>>> = {
  anthropic: { pedidos: 'minuto', tokens: 'minuto' },
  groq: { pedidos: 'dia', tokens: 'minuto' },
};

/** Os cabeçalhos de limite que muitas APIs mandam em cada resposta. */
export function dosCabecalhos(provedor: string, ler: (nome: string) => string | null, agora: number): Limite[] {
  const montar = (limite: string, resta: string, volta: string, medida?: 'pedidos' | 'tokens'): Limite[] => {
    const [total, sobra] = [ler(limite), ler(resta)].map((v) => (v && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : null));
    if (!total || sobra === null || sobra === undefined) return [];
    const renovaEm = quandoRenova(ler(volta), agora);
    return [{ provedor, janela: (medida && JANELAS[provedor]?.[medida]) ?? 'outra', ...(medida ? { medida } : {}), usado: parte(1 - sobra / total), ...(renovaEm ? { renovaEm } : {}), vistoEm: agora }];
  };
  const achados = ([['requests', 'pedidos'], ['tokens', 'tokens']] as const).flatMap(([nome, medida]) => (provedor === 'anthropic'
    ? montar(`anthropic-ratelimit-${nome}-limit`, `anthropic-ratelimit-${nome}-remaining`, `anthropic-ratelimit-${nome}-reset`, medida)
    : montar(`x-ratelimit-limit-${nome}`, `x-ratelimit-remaining-${nome}`, `x-ratelimit-reset-${nome}`, medida)));
  return achados.length ? achados : montar('x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset');
}

// ---------------------------------------------------------------- guardar e avisar

const ORDEM: readonly JanelaDoLimite[] = ['sessao', 'semana', 'dia', 'minuto', 'outra'];
const chave = (l: Limite): string => `${l.provedor} ${l.janela} ${l.medida ?? ''}`;
/** O de um minuto enche e esvazia o tempo todo: avisar seria só barulho. */
const avisa = (l: Limite): boolean => l.janela === 'sessao' || l.janela === 'semana' || l.janela === 'dia';
const DEGRAU: Record<NivelDoLimite, number> = { normal: 0, alto: 1, fim: 2 };
/** Já renovou depois da última leitura: o número antigo não vale mais. */
export const venceu = (l: Limite, agora: number): boolean => l.renovaEm !== undefined && l.renovaEm <= agora;

export interface AvisoDeLimite { limite: Limite; nivel: 'alto' | 'fim' }

/** O último número de cada janela, e até onde a pessoa já foi avisada. */
export class Limites {
  private readonly vistos = new Map<string, { l: Limite; avisado: number }>();

  lista(): Limite[] {
    return [...this.vistos.values()].map((v) => v.l).sort((a, b) => a.provedor.localeCompare(b.provedor) || ORDEM.indexOf(a.janela) - ORDEM.indexOf(b.janela));
  }

  /** Devolve só o que acabou de passar de 80% ou de 95%: uma vez em cada janela. */
  anotar(novos: readonly Limite[]): AvisoDeLimite[] {
    const avisos: AvisoDeLimite[] = [];
    for (const l of novos) {
      const antes = this.vistos.get(chave(l));
      // Os programas arredondam a hora de renovar: diferença pequena ainda é a mesma janela.
      const outra = antes && (venceu(antes.l, l.vistoEm) || l.usado < antes.l.usado - 0.1 || (l.renovaEm !== undefined && antes.l.renovaEm !== undefined && l.renovaEm - antes.l.renovaEm > 30 * 60_000));
      const ate = antes && !outra ? antes.avisado : 0;
      const nivel = nivelDoLimite(l.usado);
      if (nivel !== 'normal' && DEGRAU[nivel] > ate && avisa(l)) avisos.push({ limite: l, nivel });
      this.vistos.set(chave(l), { l, avisado: Math.max(ate, DEGRAU[nivel]) });
    }
    return avisos;
  }

  paraGuardar(): string { return JSON.stringify([...this.vistos.values()]); }

  /** O arquivo é conferido de novo: só entra o que tem a forma certa. */
  abrir(texto: string, conhecidos: (id: string) => boolean): void {
    let cru: unknown;
    try { cru = JSON.parse(texto); } catch { return; }
    if (!Array.isArray(cru)) return;
    for (const item of cru.slice(0, 200)) {
      const o = objeto(objeto(item).l);
      const [usado, vistoEm, renovaEm, avisado] = [numero(o.usado), numero(o.vistoEm), numero(o.renovaEm), numero(objeto(item).avisado)];
      if (typeof o.provedor !== 'string' || !conhecidos(o.provedor) || !ORDEM.includes(o.janela as JanelaDoLimite) || usado === null || vistoEm === null) continue;
      const l: Limite = { provedor: o.provedor, janela: o.janela as JanelaDoLimite, ...(o.medida === 'pedidos' || o.medida === 'tokens' ? { medida: o.medida } : {}), usado: parte(usado), ...(renovaEm ? { renovaEm } : {}), vistoEm };
      this.vistos.set(chave(l), { l, avisado: avisado === 1 || avisado === 2 ? avisado : 0 });
    }
  }
}

// ---------------------------------------------------------------- na tela e na voz

/** De quem é a bolinha: a IA em uso ou, se ela não informa, o programa com limite visto por último. Nulo sem nenhum número. */
export function daBolinha(lista: readonly Limite[], cerebro: string): { provedor: string; sessao: Limite | null; semana: Limite | null } | null {
  const de = (id: string) => lista.filter((l) => l.provedor === id);
  const dePlano = lista.filter((l) => l.janela === 'sessao' || l.janela === 'semana').reduce<Limite | null>((a, l) => (a && a.vistoEm >= l.vistoEm ? a : l), null);
  const provedor = de(cerebro).length ? cerebro : dePlano?.provedor;
  if (!provedor) return null;
  const meus = de(provedor);
  const sessao = meus.find((l) => l.janela === 'sessao') ?? null;
  const semana = meus.find((l) => l.janela === 'semana') ?? null;
  // Sem sessão nem semana, o que estiver mais cheio vai no anel de fora.
  return { provedor, sessao: sessao ?? (semana ? null : meus.reduce((a, l) => (l.usado > a.usado ? l : a))), semana };
}

export const porCento = (usado: number): string => `${Math.round(usado * 100)}%`;

export function nomeDaJanela(l: Pick<Limite, 'janela' | 'medida'>): string {
  if (l.janela === 'sessao') return 'Sessão de 5 horas';
  if (l.janela === 'semana') return 'Semana';
  const oque = l.medida === 'pedidos' ? 'Pedidos' : l.medida === 'tokens' ? 'Tokens' : 'Limite';
  return `${oque}${l.janela === 'minuto' ? ' por minuto' : l.janela === 'dia' ? ' por dia' : ''}`;
}

export function haQuanto(vistoEm: number, agora: number): string {
  const min = Math.floor((agora - vistoEm) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `há ${h} h` : h < 48 ? 'há 1 dia' : `há ${Math.floor(h / 24)} dias`;
}

/** "às 3:10", "amanhã às 6:00", "sábado às 6:00" ou "em 40 s". */
export function quandoFalado(quando: number, agora: number): string {
  if (quando - agora < 90_000) return `em ${Math.max(1, Math.ceil((quando - agora) / 1000))} s`;
  const [d, hoje] = [new Date(quando), new Date(agora)];
  const hora = `às ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const dias = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86_400_000);
  if (dias === 0) return hora;
  if (dias === 1) return `amanhã ${hora}`;
  return dias < 7 ? `${d.toLocaleDateString('pt-BR', { weekday: 'long' })} ${hora}` : `dia ${d.getDate()}/${d.getMonth() + 1} ${hora}`;
}

/** A resposta de "quanto falta do meu limite?". Nulo quando não há número desse provedor. */
export function falarLimites(lista: readonly Limite[], provedor: string, nome: string, agora: number): string | null {
  const meus = lista.filter((l) => l.provedor === provedor);
  if (!meus.length) return null;
  const partes = meus.map((l) => {
    const qual = l.janela === 'sessao' ? 'da sessão de 5 horas' : l.janela === 'semana' ? 'da semana' : `do limite de ${nomeDaJanela(l).toLowerCase().replace(/^limite$/, 'uso')}`;
    if (venceu(l, agora)) return `o limite ${qual.replace(/^do limite /, '')} já renovou, e eu ainda não tenho o número novo`;
    return `restam ${porCento(1 - l.usado)} ${qual}${l.renovaEm ? `, que renova ${quandoFalado(l.renovaEm, agora)}` : ''}`;
  });
  const velho = Math.min(...meus.map((l) => l.vistoEm));
  return `${nome}: ${partes.join('; ')}.${agora - velho > 10 * 60_000 ? ` Vi isso ${haQuanto(velho, agora)}.` : ''}`;
}

export function textoDoAviso(a: AvisoDeLimite, nome: string, agora: number): string {
  const { limite: l } = a;
  const qual = l.janela === 'sessao' ? 'da sessão de 5 horas' : l.janela === 'semana' ? 'do limite da semana' : 'do limite do dia';
  return `Você já usou ${porCento(l.usado)} ${qual} do ${nome}.${l.renovaEm && l.renovaEm > agora ? ` Renova ${quandoFalado(l.renovaEm, agora)}.` : ''}`;
}

// ---------------------------------------------------------------- frases

export type PedidoDeLimites = { acao: 'ver_limites'; args: { todos?: true } } | { acao: 'ajustar'; args: { opcao: 'limites'; valor: string } };

const LIM = '(?:(?:a |o |os |as )?(?:bolinha|circulo|anel|aneis) (?:do|dos|de) (?:meu |meus )?limites?|(?:o |os )?(?:meu |meus )?limites?(?: de uso)?(?: (?:na|da) tela)?)';
const MOSTRA = new RegExp(`^(?:(?:mostra|mostre|mostrar|exibe|exiba|liga|ligue|ativa|coloca|poe|bota|deixa)(?: (?:pra|para) mim)?|quero ver) ${LIM}(?: na tela)?$`);
const ESCONDE = new RegExp(`^(?:esconde|esconda|esconder|tira|tire|tirar|desliga|desligue|oculta|oculte|some com|remove) ${LIM}(?: da tela)?$`);
const MUDA = new RegExp(`^(?:(?:coloca|coloque|bota|poe|ponha|deixa|deixe|passa|leva|move|muda|mude|quero) )?${LIM} (?:(?:n|pr|par)?[oa]s? |em |la )*((?:canto|lado|cima|alto|topo|baixo|embaixo|esquerda|direita)(?: [a-z]+)*)$`);
const DE_QUEM = '(?: (?:do|da|de|no|na) (?:claude(?: code)?|codex|chatgpt|gpt|ia|sessao|semana|plano|semanal))*';
const PERGUNTA = new RegExp(`^(?:e )?(?:quanto(?: (?:e que|que))?(?: (?:ainda|eu|ja|me))* (?:falta|resta|sobra|sobrou|tenho|usei|gastei|tem)(?: (?:ainda|pra acabar|para acabar))? (?:do|de|no|pro|para o|pra o) (?:meu )?limite(?: de uso)?|(?:como|quanto) (?:esta|ta|anda) (?:o )?(?:meu )?limite(?: de uso)?|(?:qual|quais) (?:e|sao|esta|estao)? ?(?:o |os )?(?:meu |meus )?limites?(?: de uso)?)${DE_QUEM}(?: agora| hoje)?$`);
const TODOS = /^(?:(?:mostra|quais sao|como estao|quanto falta (?:dos|de) )?(?: ?(?:todos )?(?:os )?(?:meus )?limites) (?:de )?(?:todas as ias|todos os provedores|todas|todos))$/;

export function interpretarLimites(texto: string): PedidoDeLimites | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/[,?!.]/g, '').replace(/ +/g, ' ').trim();
  if (!/\blimites?\b/.test(n)) return null;
  const ajuste = (valor: string): PedidoDeLimites => ({ acao: 'ajustar', args: { opcao: 'limites', valor } });
  if (TODOS.test(n)) return { acao: 'ver_limites', args: { todos: true } };
  if (PERGUNTA.test(n)) return { acao: 'ver_limites', args: {} };
  if (ESCONDE.test(n)) return ajuste('esconder');
  const muda = MUDA.exec(n);
  if (muda) return ajuste(muda[1]!);
  return MOSTRA.test(n) ? ajuste('mostrar') : null;
}

const ditoDoCanto: Record<CantoDosLimites, string> = { 'baixo-direita': 'embaixo, à direita', 'baixo-esquerda': 'embaixo, à esquerda', 'cima-direita': 'em cima, à direita', 'cima-esquerda': 'em cima, à esquerda' };

/** O que mudar na bolinha. Nulo quando não dá para saber. */
export function lerMudancaDosLimites(valor: string, c: ConfigLimites): { m: Partial<ConfigLimites>; texto: string } | null {
  const n = normalizar(valor);
  if (/^(?:nao|off|false|escond|tira|deslig|ocult|some)/.test(n)) return { m: { mostrar: false }, texto: 'Pronto, escondi os limites. Para voltar, diga "mostra meus limites".' };
  const lado = /\besquerd/.test(n) ? 'esquerda' : /\bdireit/.test(n) ? 'direita' : null;
  const altura = /\b(?:cima|alto|topo|superior)\b/.test(n) ? 'cima' : /\b(?:baixo|embaixo|inferior|rodape)\b/.test(n) ? 'baixo' : null;
  if (lado || altura) {
    const [antesAltura, antesLado] = c.canto.split('-') as ['cima' | 'baixo', 'esquerda' | 'direita'];
    const canto: CantoDosLimites = `${altura ?? antesAltura}-${lado ?? antesLado}`;
    return { m: { mostrar: true, canto }, texto: `Pronto, limites ${ditoDoCanto[canto]}.` };
  }
  if (/\boutro (?:canto|lado)\b/.test(n)) { const canto = CANTOS[(CANTOS.indexOf(c.canto) + 1) % CANTOS.length]!; return { m: { mostrar: true, canto }, texto: `Pronto, limites ${ditoDoCanto[canto]}.` }; }
  return /^(?:sim|on|true|mostr|lig|ativ|exib|coloc|bot|poe|ver)/.test(n) ? { m: { mostrar: true }, texto: 'Pronto, os limites ficam em uma bolinha no canto da janela. Passe o mouse para ver todos.' } : null;
}
