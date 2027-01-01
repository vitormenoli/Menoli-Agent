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
  /** A página que não abriu, e por quê. */
  erro: string;
  cor: string;
}

/** "Abre o seu navegador", "fecha o navegador do Menoli". */
export function interpretarNavegador(texto: string, nome = 'menoli'): { acao: 'mostrar_navegador'; args: { fazer: 'abrir' | 'fechar' } } | { acao: 'usar_navegador'; args: { objetivo: string } } | null {
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/,? por favor$/, '').trim();
  const quem = normalizar(nome).replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'menoli';
  const dele = `(?:seu (?:proprio )?navegador|navegador d[oa] (?:${quem}|menoli))`;
  const so = new RegExp(`^(?:por favor,? )?(abre|abra|abrir|mostra|mostre|mostrar|fecha|feche|fechar)(?: o)? ${dele}$`).exec(n);
  if (so) return { acao: 'mostrar_navegador', args: { fazer: so[1]!.startsWith('fech') ? 'fechar' : 'abrir' } };
  return new RegExp(`^(?:por favor,? )?(?:us[ae]|usar|com|abr[ae]|entr[ae]|no|pelo)(?: o| no| com o| pelo)? ${dele},? .{4,}|.{6,} (?:no|com o|usando o|pelo) ${dele}$`).test(n)
    ? { acao: 'usar_navegador', args: { objetivo: texto.trim().slice(0, 1500) } } : null;
}
