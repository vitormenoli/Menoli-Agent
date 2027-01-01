import { normalizar } from './texto';
import type { Tema } from './tipos';

/** O navegador do próprio Menoli: uma janela separada, com os logins dela, em que ele mexe sem usar o mouse da pessoa. */

/** As portas em que o próprio Menoli atende. Nenhum site chega nelas. */
export const PORTA_DO_CELULAR = 4730;

const numeros = (h: string): number[] | null => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); return m ? m.slice(1).map(Number) : null; };
const limpo = (host: string): string => host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');

export const ehEstePc = (host: string): boolean => { const h = limpo(host), n = numeros(h); return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '::' || /^::ffff:(?:7f|127\.)/.test(h) || n?.[0] === 127 || h === '0.0.0.0'; };

/** Este PC, o roteador e os outros aparelhos da casa. */
export function daCasaDaPessoa(host: string): boolean {
  const h = limpo(host), n = numeros(h);
  if (ehEstePc(h)) return true;
  if (n) return n[0] === 10 || n[0] === 0 || (n[0] === 192 && n[1] === 168) || (n[0] === 172 && n[1]! >= 16 && n[1]! <= 31) || (n[0] === 169 && n[1] === 254) || (n[0] === 100 && n[1]! >= 64 && n[1]! <= 127);
  if (h.includes(':')) return /^(?:f[cd]|fe[89ab]|::ffff:)/.test(h);
  return /(?:^|\.)(?:local|internal|lan|home|intranet|home\.arpa)$/.test(h) || !h.includes('.');
}

/**
 * Por que este pedido não sai. `de` é a página que pediu: um site da internet não fala com o que está dentro da casa da pessoa,
 * e ninguém fala com as portas do Menoli, que aceitam ordens.
 */
export function barrado(url: string, de: string, portas: readonly number[]): 'porta' | 'casa' | 'tipo' | null {
  let u: URL;
  try { u = new URL(url); } catch { return 'tipo'; }
  if (['data:', 'blob:', 'about:'].includes(u.protocol)) return null;
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return 'tipo';
  // Com qualquer nome: um site pode apontar o dele para este PC.
  if (portas.includes(Number(u.port))) return 'porta';
  if (!daCasaDaPessoa(u.hostname)) return null;
  let quem: URL;
  try { quem = new URL(de); } catch { return null; }
  if (quem.protocol === 'blob:') return barrado(url, quem.pathname, portas);
  return /^https?:$/.test(quem.protocol) && !daCasaDaPessoa(quem.hostname) ? 'casa' : null;
}

/** "kabum.com.br", "localhost:3000" ou um endereço inteiro. Nulo quando é outra coisa. */
export function enderecoEscrito(texto: string): string | null {
  const t = texto.trim();
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?(?:[/?#]|$)/i.test(t);
  if (/^https?:\/\//i.test(t) || local || (!/\s/.test(t) && /^[^\s/?#@]+\.[a-z]{2,}(?::\d{1,5})?(?:[/?#]|$)/i.test(t))) {
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : `${local ? 'http' : 'https'}://${t}`);
      if (!u.username && !u.password && u.hostname) return u.href;
    } catch { /* não é um endereço */ }
  }
  return null;
}
/** O que a pessoa escreveu na barra: um endereço ou uma pesquisa. */
export const paraOnde = (texto: string): string | null => (texto.trim() ? enderecoEscrito(texto) ?? pesquisaNoSite(texto.trim()) : null);
export const pesquisaNoSite = (termo: string): string => `https://duckduckgo.com/?q=${encodeURIComponent(termo.slice(0, 300))}`;

/** O endereço como a pessoa lê: o site em destaque e o resto mais apagado. */
export function partesDoEndereco(url: string): { seguro: boolean | null; antes: string; site: string; depois: string } {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { seguro: null, antes: '', site: '', depois: '' };
    return { seguro: u.protocol === 'https:' || ehEstePc(u.hostname), antes: '', site: u.host.replace(/^www\./, ''), depois: `${u.pathname === '/' && !u.search && !u.hash ? '' : u.pathname}${u.search}${u.hash}` };
  } catch { return { seguro: null, antes: '', site: '', depois: '' }; }
}

/** A mesma cor do tema em `estilo.css`, para a luva e a barra. */
export const COR_DO_TEMA: Record<Tema, string> = { verde: '#77dd77', ambar: '#ffb347', oceano: '#5fb8ff', violeta: '#b39dff', claro: '#1f8f4d' };

const DE_BANCO = /(?:^|[.-])(?:[a-z]*(?:banco|banking|netbank|bank)[a-z]*|bb|itau|bradesco|santander|caixa|nubank|nu|c6|sicredi|sicoob|picpay|mercadopago|paypal|pagbank|pagseguro|neon|stone|btgpactual|xpi|rico|nuinvest|avenue|binance|coinbase|metamask|wise|1password|bitwarden|lastpass|dashlane|nordpass|keepersecurity|roboform|enpass)\.(?:com|net|org|gov|eu|co|app|io|br|me|international)(?:\.br)?$/;
const DE_SENHAS = /^(?:passwords|myaccount|pass)\.(?:google|proton)\./;
/** Banco, pagamento, corretora e cofre de senhas. Pelo endereço, e não pelo título: uma notícia pode falar de banco. */
export const ehDeBancoOuSenhas = (casa: string): boolean => { const c = casa.toLowerCase().replace(/:\d+$/, ''); return DE_BANCO.test(c) || DE_SENHAS.test(c); };

/** O que a barra do navegador mostra. */
export interface EstadoDoNavegador {
  abas: Array<{ id: number; titulo: string; carregando: boolean }>;
  ativa: number;
  endereco: string;
  voltar: boolean;
  avancar: boolean;
  /** O nome do assistente, enquanto ele usa a página. */
  usando: string | null;
  /** O que a pessoa precisa fazer aqui para ele continuar. */
  vez: string;
  /** A pessoa pegou o controle no meio do trabalho dele, e ele espera ela devolver. */
  assumido: boolean;
  /** A página que não abriu, e por quê. */
  erro: string;
  cor: string;
}

/** O mesmo navegador, visto de dentro do app: a pessoa acompanha, e mexe quando é a vez dela. */
export interface NavegadorAoVivo extends EstadoDoNavegador { aberto: boolean; /** A página parou em uma pergunta, ou a pessoa abriu uma lista. */ caixa: { tipo: 'aviso' | 'pergunta' | 'texto' | 'lista'; texto: string; opcoes?: string[] } | null }
/** O resumo que toda tela recebe. */
export interface ResumoDoNavegador { /** Sem isto, aqui não existe navegador. */ existe: boolean; aberto: boolean; usando: boolean; assumido: boolean; vez: string }
export const NAVEGADOR_FECHADO: NavegadorAoVivo = { aberto: false, caixa: null, abas: [], ativa: 0, endereco: '', voltar: false, avancar: false, usando: null, vez: '', assumido: false, erro: '', cor: '' };
export const COM_A_PESSOA = 'Você está no controle. Eu parei e não estou olhando.';

/** O que a pessoa faz na imagem da página. `x` e `y` vão de 0 a 1, porque a imagem pode ter qualquer tamanho. */
export type Mexida =
  | { q: 'rato'; t: 'desce' | 'sobe' | 'anda'; x: number; y: number; b: 'left' | 'right' | 'middle' | 'none'; n: number }
  | { q: 'roda'; x: number; y: number; dx: number; dy: number }
  | { q: 'tecla'; t: 'desce' | 'sobe'; tecla: string; codigo: string; n: number; mod: number; texto: string }
  | { q: 'texto'; texto: string }
  | { q: 'ir'; para: string }
  | { q: 'voltar' | 'avancar' | 'recarregar' | 'nova' }
  | { q: 'aba' | 'fechar_aba'; id: number }
  | { q: 'caixa'; sim: boolean; texto: string };
const fracao = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= 1 ? v : null);
const numero = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-max, Math.min(max, v)) : 0);
const palavra = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
/** Vem de uma tela: só passa o que tem a forma certa. */
export function lerMexida(v: unknown): Mexida | null {
  const m = Object(v) as Record<string, unknown>;
  const x = fracao(m.x), y = fracao(m.y);
  switch (m.q) {
    case 'rato': return x === null || y === null || !['desce', 'sobe', 'anda'].includes(m.t as string) ? null : { q: 'rato', t: m.t as 'desce', x, y, b: ['left', 'right', 'middle'].includes(m.b as string) ? m.b as 'left' : 'none', n: Math.max(0, Math.min(3, Math.trunc(numero(m.n, 3)))) };
    case 'roda': return x === null || y === null ? null : { q: 'roda', x, y, dx: numero(m.dx, 3000), dy: numero(m.dy, 3000) };
    case 'tecla': return (m.t === 'desce' || m.t === 'sobe') && palavra(m.tecla, 40) ? { q: 'tecla', t: m.t, tecla: palavra(m.tecla, 40), codigo: palavra(m.codigo, 40), n: Math.trunc(Math.abs(numero(m.n, 255))), mod: Math.trunc(Math.abs(numero(m.mod, 15))), texto: palavra(m.texto, 4) } : null;
    case 'texto': return palavra(m.texto, 20_000) ? { q: 'texto', texto: palavra(m.texto, 20_000) } : null;
    case 'ir': return palavra(m.para, 2000).trim() ? { q: 'ir', para: palavra(m.para, 2000).trim() } : null;
    case 'voltar': case 'avancar': case 'recarregar': case 'nova': return { q: m.q };
    case 'aba': case 'fechar_aba': return Number.isInteger(m.id) ? { q: m.q, id: m.id as number } : null;
    case 'caixa': return { q: 'caixa', sim: m.sim === true, texto: palavra(m.texto, 2000) };
    default: return null;
  }
}

const ASSUMIR = /^(?:(?:pode )?deixa? (?:isso )?comigo|deixa? (?:que )?eu (?:faco|mexo|continuo|assumo)(?: (?:isso|ai|aqui|agora))?|(?:eu )?(?:quero |vou )?assum(?:o|ir)(?: (?:o controle|o navegador|o controle do navegador|daqui))?|(?:me )?(?:da|passa) o (?:controle|navegador)(?: (?:pra|para) mim)?)$/;
const DEVOLVER = /^(?:(?:pronto,? )?(?:pode )?(?:continuar?|seguir|segue)(?: (?:voce|daqui|dai|ai|agora))?|(?:eu )?devolv(?:o|er|i)(?: (?:o controle|o navegador|pra voce|para voce))*|(?:pronto,? )?(?:ja )?(?:fiz|terminei|acabei)(?: (?:aqui|ai|isso))?|pronto|(?:agora )?(?:e )?(?:com voce|sua vez|voce continua))$/;
/** "Deixa comigo" e "pode continuar", enquanto ele usa o navegador. */
export function pedidoDeControle(texto: string): 'assumir' | 'devolver' | null {
  if (texto.length > 80) return null;
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/^(?:menoli|ei|ta|ok|beleza|por favor),? /, '').replace(/,? por favor$/, '').trim();
  return ASSUMIR.test(n) ? 'assumir' : DEVOLVER.test(n) ? 'devolver' : null;
}

/** "Abre o localhost:3000 no seu navegador e testa o cadastro". Com outro pedido antes, como "abre o Spotify e…", quem separa é a divisão de pedidos. */
const NO_MEIO = '^(?:por favor,? )?(?:abr[ae]|entr[ae]|acess[ae]|vai|va|procur[ae]|pesquis[ae]|compar[ae]|olh[ae]|ve|veja|test[ae])(?:(?! e |, | depois ).){2,}';
/** "Abre o seu navegador", "fecha o navegador do Menoli". */
export function interpretarNavegador(texto: string, nome = 'menoli'): { acao: 'mostrar_navegador'; args: { fazer: 'abrir' | 'fechar' } } | { acao: 'usar_navegador'; args: { objetivo: string } } | null {
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/,? por favor$/, '').trim();
  const quem = normalizar(nome).replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'menoli';
  const dele = `(?:seu (?:proprio )?navegador|navegador d[oa] (?:${quem}|menoli))`;
  const so = new RegExp(`^(?:por favor,? )?(abre|abra|abrir|mostra|mostre|mostrar|fecha|feche|fechar)(?: o)? ${dele}$`).exec(n);
  if (so) return { acao: 'mostrar_navegador', args: { fazer: so[1]!.startsWith('fech') ? 'fechar' : 'abrir' } };
  return new RegExp(`^(?:por favor,? )?(?:us[ae]|usar|com|abr[ae]|entr[ae]|no|pelo)(?: o| no| com o| pelo)? ${dele},? .{4,}|.{6,} (?:no|com o|usando o|pelo) ${dele}$|${NO_MEIO} (?:no|com o|usando o|pelo) ${dele},? .{4,}`).test(n)
    ? { acao: 'usar_navegador', args: { objetivo: texto.trim().slice(0, 1500) } } : null;
}
