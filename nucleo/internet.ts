import { videoDoYoutube } from './midia';
import { limparPontas, normalizar } from './texto';

/** Quem faz a pesquisa. As chaves são da pessoa; o Claude Code usa o login que ela já tem. */
export type Buscador = 'tavily' | 'brave' | 'claude-code' | 'duckduckgo' | 'wikipedia';
export const BUSCADORES_COM_CHAVE = ['tavily', 'brave'] as const;
export const NOMES_BUSCADORES: Record<Buscador, string> = { tavily: 'Tavily', brave: 'Brave Search', 'claude-code': 'Claude Code', duckduckgo: 'DuckDuckGo', wikipedia: 'Wikipédia' };
export const ONDE_PEGAR_CHAVE: Record<(typeof BUSCADORES_COM_CHAVE)[number], string> = { tavily: 'https://app.tavily.com/home', brave: 'https://api-dashboard.search.brave.com/app/keys' };

export interface Fonte { titulo: string; endereco: string }
export interface Achado extends Fonte { resumo: string; /** A mesma página em inglês, quando existe: costuma ter mais. */ emIngles?: string }
export interface Pagina { titulo: string; endereco: string; texto: string; cortado: boolean }
export interface EstadoBusca { quem: Buscador; chaves: Buscador[] }

/** O mesmo endereço escrito de dois jeitos. Qualquer diferença depois do domínio conta como outro. */
export function mesmoEndereco(valor: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(valor) ? valor : `https://${valor}`);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch { return null; }
}

const ENDERECO = /(?:https?:\/\/|\bwww\.)[^\s<>"'`]+|(?<![\w@.])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"'`]*)?/gi;
/** Os endereços que a pessoa escreveu ou falou. */
export function enderecosNoTexto(texto: string): string[] {
  return [...texto.matchAll(ENDERECO)].map((m) => m[0].replace(/[.,;:!?)\]}]+$/, ''));
}

/** "resume esse site: x.com" e "o que saiu de novo sobre X". As pesquisas comuns ficam com as outras. */
export function interpretarInternet(texto: string): { acao: 'pesquisar_na_web' | 'ler_pagina'; args: { termo: string } | { url: string } } | null {
  const n = normalizar(texto);
  if (/^(?:(?:me )?(?:resum(?:e|a|ir)|le|leia|explica|explique)|o que (?:diz|tem|fala)|do que fala)\b.*\b(?:site|pagina|link|artigo|materia|noticia|endereco)\b/.test(n)) {
    const [url] = enderecosNoTexto(texto);
    // Vídeo não é página: quem escolhe como assistir é a IA.
    if (url) return videoDoYoutube(url) ? null : { acao: 'ler_pagina', args: { url } };
  }
  const novo = /^(?:me (?:conta|diz|fala) )?(?:o que (?:saiu|tem|aconteceu)(?: de)? (?:novo|nova|novidade)|quais (?:sao )?(?:as )?(?:novidades|ultimas noticias)|(?:as )?ultimas noticias|(?:as )?novidades) (?:sobre|d[aeo]s?|n[ao]s?) /.exec(n);
  const assunto = novo && limparPontas(texto.normalize('NFC').slice(novo[0].length));
  return assunto ? { acao: 'pesquisar_na_web', args: { termo: `novidades sobre ${assunto}` } } : null;
}
