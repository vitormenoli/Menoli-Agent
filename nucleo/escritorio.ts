import { semDadoPessoal } from './erroDaTela';
import { limparPontas, normalizar } from './texto';

/**
 * Conversa com o Escritório 3D (agent-office-3d), que mostra os agentes de programação deste PC.
 * Aqui só tem regra e texto. Quem fala com ele é servidor/escritorio.ts.
 */
export const ENDERECO_DO_ESCRITORIO = 'http://127.0.0.1:4317';
export const MAX_PERGUNTA = 2000;
const MAX_AGENTES = 60;
const MAX_RESPOSTA = 1500;
const MAX_FALA = 280;

/** Só este PC. "localhost" vira 127.0.0.1, para nenhum nome ser procurado na rede. */
export function enderecoDoEscritorio(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  let u: URL;
  try { u = new URL(valor.trim()); } catch { return null; }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname) || u.username || u.password || u.search || u.hash || u.pathname !== '/') return null;
  return `http://127.0.0.1${u.port ? `:${u.port}` : ''}`;
}

export type EstadoDoAgente = 'livre' | 'trabalhando' | 'esperando' | 'terminou' | 'erro' | 'saiu' | 'sem-sinal';

export interface AgenteDoEscritorio {
  /** Identifica o agente no escritório. Tem o número da sessão dentro: nunca aparece para a pessoa nem para a IA. */
  chave: string;
  nome: string;
  estado: EstadoDoAgente;
  desde: number;
  /** Falso quando ele parou por outro motivo, como a pessoa interromper. */
  concluiu: boolean;
  ajudante: boolean;
  simulado: boolean;
  provedor: string;
  projeto: string;
  tarefa: string;
  fazendo: string;
}

const ESTADOS: Record<string, EstadoDoAgente> = { available: 'livre', working: 'trabalhando', waiting: 'esperando', done: 'terminou', error: 'erro', disconnected: 'saiu', unknown: 'sem-sinal' };

/** O nome da ferramenta em português. O que não está aqui não é dito. */
function acaoDaFerramenta(nome: string): string {
  if (/^(?:Bash|PowerShell)$/i.test(nome)) return 'rodando comandos';
  if (/^(?:Read|Grep|Glob|LS|NotebookRead)$/i.test(nome)) return 'lendo arquivos';
  if (/^(?:Edit|MultiEdit|Write|NotebookEdit|Patch)$/i.test(nome)) return 'mexendo em arquivos';
  if (/^(?:WebSearch|WebFetch)$/i.test(nome)) return 'pesquisando na internet';
  if (/^(?:Agent|Task)$/i.test(nome)) return 'com um ajudante trabalhando';
  return '';
}

/** Lê o que o escritório mandou. Só passa o que é usado, já sem caminho, chave, e-mail nem nome da pessoa. */
export function lerEscritorio(cru: unknown, nomes: readonly string[] = []): AgenteDoEscritorio[] {
  const lista = (cru as { agents?: unknown } | null)?.agents;
  if (!Array.isArray(lista)) return [];
  const curto = (v: unknown, max: number) => (typeof v === 'string' ? semDadoPessoal(v.slice(0, 300), nomes).slice(0, max).trim() : '');
  return lista.slice(0, MAX_AGENTES).flatMap((x: Record<string, unknown> | null): AgenteDoEscritorio[] => {
    if (!x || typeof x.key !== 'string' || !x.key || x.key.length > 300) return [];
    const nome = curto(x.name, 40);
    const estado = Object.hasOwn(ESTADOS, String(x.state)) ? ESTADOS[String(x.state)]! : 'sem-sinal';
    if (!nome || estado === 'saiu') return [];
    return [{
      chave: x.key, nome, estado, desde: Number(x.stateSince) || 0, concluiu: x.stateReason === 'turn.stop' || x.stateReason === 'idle',
      ajudante: x.kind === 'subagent', simulado: x.simulated === true, provedor: typeof x.provider === 'string' ? x.provider : '',
      projeto: curto(x.projectName, 60), tarefa: curto(x.currentTask, 120), fazendo: typeof x.currentTool === 'string' ? acaoDaFerramenta(x.currentTool) : '',
    }];
  });
}

const ORDEM: EstadoDoAgente[] = ['esperando', 'trabalhando', 'erro', 'terminou', 'sem-sinal', 'livre', 'saiu'];
const DITO: Record<EstadoDoAgente, string> = {
  livre: 'está livre', trabalhando: 'está trabalhando', esperando: 'está esperando a sua resposta', terminou: 'acabou de terminar',
  erro: 'parou com um erro', saiu: 'saiu', 'sem-sinal': 'está sem dar sinal faz um tempo',
};

export function descreverAgente(a: AgenteDoEscritorio): string {
  const onde = a.projeto ? ` no projeto ${a.projeto}` : '';
  const oQue = a.estado === 'trabalhando' ? [a.fazendo, a.tarefa ? `na tarefa "${a.tarefa}"` : ''].filter(Boolean).join(', ') : '';
  return `${a.nome}${a.ajudante ? ' (ajudante)' : ''} ${DITO[a.estado]}${onde}${oQue ? `, ${oQue}` : ''}.`;
}

const enumerar = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);
const nomesCurtos = (l: AgenteDoEscritorio[]) => enumerar(l.length > 4 ? [...l.slice(0, 3).map((a) => a.nome), `mais ${l.length - 3}`] : l.map((a) => a.nome));

export function resumirEscritorio(lista: AgenteDoEscritorio[], soEsperando = false): { texto: string; fala: string } {
  const em = (e: EstadoDoAgente) => lista.filter((a) => a.estado === e);
  const esperando = em('esperando');
  if (soEsperando) {
    if (!esperando.length) return { texto: 'Ninguém no escritório está esperando por você.', fala: 'Ninguém está esperando por você.' };
    return { texto: esperando.map(descreverAgente).join('\n'), fala: esperando.length === 1 ? descreverAgente(esperando[0]!) : `${nomesCurtos(esperando)} estão esperando a sua resposta.` };
  }
  if (!lista.length) return { texto: 'O Escritório 3D está aberto, mas sem nenhum agente agora.', fala: 'O escritório está vazio agora.' };
  const ordenada = [...lista].sort((a, b) => ORDEM.indexOf(a.estado) - ORDEM.indexOf(b.estado));
  const trabalhando = em('trabalhando');
  const grupo = (l: AgenteDoEscritorio[], um: string, varios: string) => (l.length === 0 ? '' : l.length === 1 ? descreverAgente({ ...l[0]!, tarefa: '' }) : `${nomesCurtos(l)} ${varios || um}.`);
  const fala = [grupo(esperando, '', 'estão esperando a sua resposta'), trabalhando.length ? grupo(trabalhando, '', 'estão trabalhando') : 'Ninguém está trabalhando agora.'].filter(Boolean).join(' ');
  return { texto: ordenada.map(descreverAgente).join('\n'), fala };
}

/** Procura pelo nome e, se não achar, pelo projeto. Devolve todos os que servem. */
export function acharAgentes(lista: AgenteDoEscritorio[], pedido: string): AgenteDoEscritorio[] {
  const p = normalizar(pedido).replace(/^(?:(?:o|a|os|as) )?(?:agente )?/, '').trim();
  if (!p) return [];
  const doNome = lista.filter((a) => normalizar(a.nome) === p);
  if (doNome.length) return doNome;
  const projeto = p.replace(/^d[oa] (?:projeto )?|^projeto /, '');
  return lista.filter((a) => !a.ajudante && a.projeto !== '' && normalizar(a.projeto) === projeto);
}

/** A resposta de um agente é texto de fora: sai limpa e curta na tela, e mais curta ainda na voz. */
export function respostaDoAgente(nome: string, cru: string, nomes: readonly string[] = []): { texto: string; fala: string } {
  const limpo = semDadoPessoal(cru.slice(0, 8000), nomes).replace(/[*_`#]+/g, '').replace(/\s+/g, ' ').trim();
  if (!limpo) return { texto: `${nome} não respondeu nada que eu possa mostrar.`, fala: `${nome} não respondeu nada que eu possa mostrar.` };
  const cortar = (max: number) => {
    if (limpo.length <= max) return limpo;
    const pedaco = limpo.slice(0, max);
    const fim = Math.max(pedaco.lastIndexOf('. '), pedaco.lastIndexOf('? '), pedaco.lastIndexOf('! '));
    return fim > max / 3 ? pedaco.slice(0, fim + 1) : `${pedaco.replace(/\s+\S*$/, '')}…`;
  };
  const texto = cortar(MAX_RESPOSTA);
  const fala = cortar(MAX_FALA);
  return {
    texto: `A cópia de ${nome} respondeu: ${texto}${texto.length < limpo.length ? '\n(Resposta cortada: a conversa inteira só aparece no Escritório 3D.)' : ''}`,
    fala: `${nome} respondeu: ${fala}${fala.length < texto.length ? ' O resto está na tela.' : ''}`,
  };
}

/** Compara uma olhada com a anterior e diz só o que mudou. A primeira olhada nunca avisa. */
export class VigiaDoEscritorio {
  private antes: Map<string, AgenteDoEscritorio> | null = null;
  private readonly avisados = new Set<string>();

  zerar(): void { this.antes = null; this.avisados.clear(); }

  olhar(lista: AgenteDoEscritorio[]): string {
    const antes = this.antes;
    this.antes = new Map(lista.map((a) => [a.chave, a]));
    const vez = (a: AgenteDoEscritorio) => `${a.chave} ${a.desde}`;
    if (!antes) { for (const a of lista) if (a.estado === 'esperando') this.avisados.add(vez(a)); return ''; }
    const ditos: string[] = [];
    for (const a of lista) {
      const era = antes.get(a.chave);
      if (a.estado === 'esperando') {
        // Uma permissão que o próprio agente libera some na hora. Só avisa se ele ainda espera na olhada seguinte.
        if (era?.estado !== 'esperando' || era.desde !== a.desde || this.avisados.has(vez(a))) continue;
        this.avisados.add(vez(a));
        ditos.push(descreverAgente(a));
      } else if (!a.ajudante && era && ['trabalhando', 'esperando', 'sem-sinal'].includes(era.estado) && (a.estado === 'erro' || ((a.estado === 'terminou' || a.estado === 'livre') && a.concluiu))) {
        ditos.push(a.estado === 'erro' ? descreverAgente(a) : `${a.nome} terminou${a.projeto ? ` no projeto ${a.projeto}` : ''}.`);
      }
    }
    for (const v of this.avisados) if (!lista.some((a) => vez(a) === v)) this.avisados.delete(v);
    return ditos.length > 3 ? `${ditos.slice(0, 3).join(' ')} E mais ${ditos.length - 3}.` : ditos.join(' ');
  }
}

/** Os nomes que o escritório dá aos agentes. Sem isto, "o que a Maria está fazendo" viraria uma pergunta sobre agentes. */
const NOMES = 'ada|grace|alan|linus|margaret|dennis|barbara|ken|radia|guido|katherine|tim|hedy|donald|frances|bjarne|anders|yukihiro|edsger|sophie|brendan|joan|niklaus|evelyn|larry|mary|james|annie|rich|lynn';
const QUEM = `(?:(?:o |a )?((?:${NOMES})(?: \\d{2})?)|(?:o |a )?agente (?!claude|open ?code|codex|esta\\b|ta\\b)([\\p{L}\\d-]+(?: \\d{2})?))`;
const ESCRITORIO = 'escritorio(?: (?:3 ?d|tres d[e]?|dos agentes))?';
const NO_ESCRITORIO = `(?: (?:la )?no ${ESCRITORIO})`;
const AGORA = '(?: agora| neste momento)?';

const TODOS = new RegExp(`^(?:(?:quem|quantos|quais agentes|quantos agentes|que agentes)(?: (?:que )?(?:esta|ta|estao|tao|e que esta))?(?: trabalhando| ativos?| ai)?${NO_ESCRITORIO}${AGORA}|(?:quem|quais|que|quantos) agentes (?:esta|ta|estao|tao) (?:trabalhando|ativos|abertos)${AGORA}|(?:o que|que) (?:e que )?(?:o agente|os (?:meus )?agentes) (?:esta|ta|estao|tao) fazendo${NO_ESCRITORIO}?${AGORA}|como (?:esta|ta|estao|tao|anda|andam) (?:o ${ESCRITORIO}|os (?:meus )?agentes)${AGORA}|o que (?:esta|ta) (?:acontecendo|rolando)${NO_ESCRITORIO}${AGORA})$`);
const ESPERANDO = new RegExp(`^(?:(?:tem )?(?:alguem|algum agente)|quem|qual agente|(?:tem )?algum dos agentes) (?:que )?(?:(?:esta|ta) )?(?:me esperando|esperando (?:por mim|(?:a )?minha resposta|resposta|eu responder)|precisa(?:ndo)? de mim|parado me esperando)${NO_ESCRITORIO}?${AGORA}$`);
const UM = new RegExp(`^(?:(?:o que|que) (?:e que )?${QUEM} (?:esta|ta) (?:fazendo|aprontando)|(?:como|no que) (?:esta|ta) (?:trabalhando )?${QUEM}|${QUEM} (?:ja )?(?:terminou|acabou|esta trabalhando|ta trabalhando))${NO_ESCRITORIO}?${AGORA}$`, 'u');
const PERGUNTA = new RegExp(`^(?:pergunt[ae]|perguntar) (?:pr[ao]|para(?: [oa])?|ao?|na) ${QUEM}\\b[,:]? +`, 'u');
const ORDEM_AO_AGENTE = new RegExp(`^(?:mand[ae]|ped[ae]|peca|fal[ae]|diz|diga) (?:(?:pr[ao]|para(?: [oa])?|ao?|o) )?${QUEM}\\b[,:]? +(?:(?:para|pra|que) )?`, 'u');
const ABRE = new RegExp(`^(?:abr[ae]|abrir|mostra|mostre) (?:o |meu |o meu )?${ESCRITORIO}$`);
const AVISO = new RegExp(`^(?:(liga|ligue|ativa|ative)|desliga|desligue|desativa|desative|tira|tire|para com) (?:os |o )?avisos? (?:do ${ESCRITORIO}|dos? agentes?)$`);
const ME_AVISA = new RegExp(`^(nao )?(?:me )?avis[ae](?: mais)? (?:quando|se) (?:um|algum|o|os|qualquer) agentes? (?:terminar(?:em)?|acabar(?:em)?|ficar(?:em)? esperando|precisar(?:em)?|parar(?:em)?)(?: de mim| (?:a )?minha resposta| por mim)?(?: ou .{1,60})?$`);

type PedidoDoEscritorio =
  | { acao: 'ver_escritorio'; args: { agente?: string; quem?: 'esperando' } }
  | { acao: 'abrir_escritorio'; args: Record<string, never> }
  | { acao: 'perguntar_agente'; args: { agente: string; pergunta: string } }
  | { acao: 'mandar_agente'; args: { agente: string; pedido: string } }
  | { acao: 'ajustar'; args: { opcao: 'avisos_do_escritorio'; valor: 'sim' | 'não' } };

/** A IA só mexe no aviso se a pessoa falou do assunto. */
export const falouDoEscritorio = (pedido: string): boolean => /\bescritorio\b|\bagentes?\b/.test(normalizar(pedido));

export function interpretarEscritorio(texto: string): PedidoDoEscritorio | null {
  const n = normalizar(texto);
  const nome = (m: RegExpExecArray): string => { const [ini, fim] = m.indices!.slice(1).find((x) => x)!; return texto.slice(ini, fim); };
  const achar = (re: RegExp) => new RegExp(re.source, `${re.flags}d`).exec(n);

  if (ABRE.test(n)) return { acao: 'abrir_escritorio', args: {} };
  const aviso = AVISO.exec(n);
  if (aviso) return { acao: 'ajustar', args: { opcao: 'avisos_do_escritorio', valor: aviso[1] ? 'sim' : 'não' } };
  const avisa = ME_AVISA.exec(n);
  if (avisa) return { acao: 'ajustar', args: { opcao: 'avisos_do_escritorio', valor: avisa[1] ? 'não' : 'sim' } };
  if (ESPERANDO.test(n)) return { acao: 'ver_escritorio', args: { quem: 'esperando' } };
  if (TODOS.test(n)) return { acao: 'ver_escritorio', args: {} };
  const um = achar(UM);
  if (um) return { acao: 'ver_escritorio', args: { agente: nome(um) } };
  const pergunta = achar(PERGUNTA);
  if (pergunta) {
    const resto = limparPontas(texto.slice(pergunta[0].length));
    // O escritório já mostra isso: não precisa gastar a cota.
    if (/^(?:(?:o )?que|se) (?:(?:el[ea]|voce|vc) )?(?:(?:esta|ta) fazendo|ja (?:terminou|acabou))$/.test(normalizar(resto))) return { acao: 'ver_escritorio', args: { agente: nome(pergunta) } };
    if (resto) return { acao: 'perguntar_agente', args: { agente: nome(pergunta), pergunta: resto } };
  }
  const ordem = achar(ORDEM_AO_AGENTE);
  const pedido = ordem && limparPontas(texto.slice(ordem[0].length));
  return ordem && pedido ? { acao: 'mandar_agente', args: { agente: nome(ordem), pedido } } : null;
}
