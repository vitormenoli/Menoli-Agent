import { ErroFerramenta } from './ferramentas/registro';
import type { Achado } from './internet';
import { atributo, textoDoHtml } from './pagina';

/** A versão simples do buscador, feita para navegador sem JavaScript. A página inteira pesa menos que uma foto. */
export const enderecoDoDuck = (termo: string): string => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(termo.slice(0, 300))}&kl=br-pt`;

const limpo = (h: string): string => textoDoHtml(h, true).texto.replace(/\s+/g, ' ').trim();
/** Os links passam pelo buscador, com o endereço de verdade dentro. */
function destino(href: string): string {
  try {
    const u = new URL(href, 'https://duckduckgo.com');
    if (!/(?:^|\.)duckduckgo\.com$/.test(u.hostname)) return u.href;
    const dentro = u.pathname === '/l/' ? new URL(u.searchParams.get('uddg') ?? '') : null;
    return dentro && /^https?:$/.test(dentro.protocol) ? dentro.href : '';
  } catch { return ''; }
}

/** Ele às vezes pede para a pessoa mostrar que é gente. Isso é com ela: aqui eu só paro. */
export const PEDIU_PROVA = 'pediu para confirmar que é uma pessoa pesquisando';
const PROVA = /anomaly-modal|challenge-form|bots use duckduckgo too/i;

/** Os resultados da página, sem os anúncios. */
export function lerDuck(html: string): Achado[] {
  if (PROVA.test(html)) throw new ErroFerramenta(PEDIU_PROVA);
  const titulos = [...html.matchAll(/<a\b([^>]{0,3000}\bclass="[^"]*\bresult__a\b[^"]*"[^>]{0,3000})>([\s\S]{0,2000}?)<\/a>/gi)];
  if (!titulos.length && !/no-results|no results/i.test(html)) throw new ErroFerramenta('mudou a página dele, e eu não entendi a resposta');
  const vistos = new Set<string>();
  return titulos.flatMap((m, i) => {
    const endereco = destino(atributo(m[1]!, 'href')), titulo = limpo(m[2]!);
    // Anúncio não passa por aqui: o link dele vai para outra página do buscador, que não traz o endereço.
    if (!endereco || !titulo || vistos.has(endereco)) return [];
    vistos.add(endereco);
    const ate = html.slice(m.index + m[0].length, titulos[i + 1]?.index ?? m.index + 8000), r = /\bclass="[^"]*\bresult__snippet\b[^"]*"[^>]{0,3000}>([\s\S]{0,3000}?)<\/(?:a|div|td)>/i.exec(ate);
    return [{ titulo, endereco, resumo: r ? limpo(r[1]!) : '' }];
  }).slice(0, 10);
}
