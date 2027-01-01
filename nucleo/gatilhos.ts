import { limparPontas, normalizar } from './texto';

/** O que faz uma rotina rodar sozinha, sem hora marcada. */
export type TipoDeGatilho = 'abriu' | 'fechou' | 'chegou' | 'ligou' | 'voltou';
export interface Gatilho {
  tipo: TipoDeGatilho;
  /** O programa, ou a pasta em que o arquivo chega. Vazio quando não precisa. */
  alvo: string;
  /** "Quando o Premiere fechar" é sobre agora. A rotina some depois de rodar. */
  umaVez?: true;
}
/** Um programa aberto: o nome do executável e o nome que aparece para a pessoa. */
export interface ProgramaAberto { processo: string; nome: string }

const LIGACAO = /^(?:(sempre que|toda vez que|todas as vezes que)|(?:(?:so |apenas )?(?:uma vez|desta vez|dessa vez),? )?quando|assim que|ao)\s+/;
const SO_UMA = /\b(?:so |apenas )?(?:uma vez so|uma unica vez|uma vez|so desta vez|so dessa vez|desta vez|dessa vez)\b/;
const PC = '(?:(?:(?:o|ao|pro|para o)(?: meu)?|meu) )?(?:pc|computador|notebook|windows)';
const ABRIR = '(?:abrir|iniciar|comecar a (?:usar|jogar)|entrar(?= n[oa] ))';
const FECHAR = '(?:fechar|encerrar|terminar de usar|sair(?= d[oa] ))';
/** Isto não é nome de programa: um pedido assim precisa da IA, ou de uma pergunta. */
const NAO_E_PROGRAMA = /^(?:ele|ela|isso|isto|eu|voce|vc|tudo|algo|algum|alguma|um|uma|alguem|qualquer|esse|essa|este|esta)\b|\b(?:arquivo|pasta|porta|janela|aba|conversa|loja|video|documento|site|pagina|live|gravacao|render|download)s?\b|\b(?:hoje|amanha|as \d)/;
const semArtigo = (t: string): string => limparPontas(t).replace(/^(?:o|a|no|na|do|da|meu|minha)\s+/i, '');

/** Entende só o acontecimento: "quando eu abrir o OBS", "ao ligar o PC", "sempre que chegar arquivo em Downloads". */
export function lerGatilho(texto: string): Gatilho | null {
  const cru = limparPontas(texto.normalize('NFC'));
  const inicio = LIGACAO.exec(normalizar(cru));
  if (!inicio) return null;
  const pedeUma = SO_UMA.test(normalizar(cru));
  const t = limparPontas(cru.slice(inicio[0].length).replace(/[,\s]+(?:s[óo] |apenas )?(?:uma (?:única )?vez(?: s[óo])?|d?essa vez|d?esta vez)$/i, ''));
  const n = normalizar(t).replace(/^(?:eu|voce|vc) /, (x) => ' '.repeat(x.length));
  const s = n.trim();
  const g = (tipo: TipoDeGatilho, alvo = '', agora = false): Gatilho => ({ tipo, alvo, ...(pedeUma || (agora && !inicio[1]) ? { umaVez: true as const } : {}) });
  if (new RegExp(`^(?:(?:ligar|iniciar|abrir) ${PC}|(?:${PC}|(?:o )?menoli) (?:ligar|iniciar|abrir|comecar)|(?:abrir|iniciar)(?: (?:o )?menoli)?)$`).test(s)) return g('ligou');
  if (new RegExp(`^(?:voltar|desbloquear)(?: ${PC}| a tela)?$`).test(s)) return g('voltou');
  const pasta = /^(?:(?:chegar|aparecer|cair|entrar|tiver)(?: (?:um|algum|qualquer))? (?:arquivo|download|coisa|algo)s?(?: nov[oa]s?)?|(?:(?:um|algum|qualquer) )?(?:arquivo|download)s?(?: nov[oa]s?)? (?:chegar|aparecer|cair|entrar)|chegar algo)(?: (?:na|no|em|nas|nos) (?:minha )?(?:pasta (?:de |do |da )?)?(.+))?$/.exec(s);
  if (pasta) return g('chegou', pasta[1] ? limparPontas(t.slice(n.length - pasta[1].length)) : 'Downloads');
  if (/^(?:terminar (?:o |um |algum )?downloads?|(?:terminar de )?baixar (?:algo|alguma coisa|qualquer coisa|(?:um |algum |qualquer )?arquivos?)|(?:um |o |algum |qualquer )?downloads? (?:terminar|acabar|terminarem|acabarem))$/.test(s)) return g('chegou', 'Downloads');
  for (const [re, tipo, agora] of [
    [new RegExp(`^\\s*${ABRIR} (.+)$`, 'd'), 'abriu', false], [new RegExp(`^\\s*${FECHAR} (.+)$`, 'd'), 'fechou', false],
    [/^\s*(.+) (?:abrir|iniciar)$/d, 'abriu', false], [/^\s*(.+) (?:fechar|encerrar)$/d, 'fechou', true],
  ] as const) {
    const m = re.exec(n);
    if (!m) continue;
    const alvo = semArtigo(t.slice(...m.indices![1]!));
    if (alvo.length < 2 || alvo.split(/\s+/).length > 5 || /[,;:\n]/.test(alvo) || NAO_E_PROGRAMA.test(normalizar(alvo))) return null;
    return g(tipo, alvo, agora);
  }
  return null;
}

/** Um site não é um programa: ele abre dentro do navegador, e isso ninguém avisa. */
export const ehSoSite = (g: Gatilho): boolean => (g.tipo === 'abriu' || g.tipo === 'fechou') && /^(?:youtube(?: studio)?|google|gmail|github|instagram|tiktok|reddit|twitch|facebook|twitter|x)$/.test(normalizar(g.alvo));

/** Para um passo que só diz "me avisa". */
export const oQueAconteceu = ({ tipo, alvo }: Gatilho): string => (tipo === 'abriu' ? `${alvo} abriu` : tipo === 'fechou' ? `${alvo} fechou` : tipo === 'chegou' ? `Chegou arquivo em ${alvo}` : tipo === 'ligou' ? 'Estou pronto' : 'Que bom que você voltou');

export function falarGatilho(g: Gatilho): string {
  const frase = g.tipo === 'abriu' ? `${g.alvo} abrir` : g.tipo === 'fechou' ? `${g.alvo} fechar` : g.tipo === 'chegou' ? `chegar arquivo em ${g.alvo}` : g.tipo === 'ligou' ? 'o Menoli abrir' : 'você voltar ao PC';
  return `${g.umaVez ? 'só uma vez, quando' : 'sempre que'} ${frase}`;
}

/** Confere o que veio do disco. */
export function gatilhoDoDisco(v: unknown): Gatilho | null {
  if (!v || typeof v !== 'object') return null;
  const { tipo, alvo, umaVez } = v as Partial<Gatilho>;
  if (tipo !== 'abriu' && tipo !== 'fechou' && tipo !== 'chegou' && tipo !== 'ligou' && tipo !== 'voltou') return null;
  const nome = typeof alvo === 'string' ? alvo.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 260) : '';
  if (!nome && tipo !== 'ligou' && tipo !== 'voltou') return null;
  return { tipo, alvo: tipo === 'ligou' || tipo === 'voltou' ? '' : nome, ...(umaVez === true ? { umaVez } : {}) };
}
