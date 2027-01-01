import type { Fonte } from './internet';
import { atributo, textoDoHtml } from './pagina';

const MAX = 600;

/** Os links de uma página, com o que está escrito neles. Serve para tirar os produtos da lista de uma loja. */
export function linksDoHtml(html: string, base: string): Fonte[] {
  const r = new Map<string, string>();
  for (const m of html.matchAll(/<a\b([^>]{1,4000})>([\s\S]{0,6000}?)<\/a>/gi)) {
    let endereco: URL;
    try { endereco = new URL(atributo(m[1]!, 'href') || '#', base); } catch { continue; }
    if (!/^https?:$/.test(endereco.protocol)) continue;
    endereco.hash = '';
    const dentro = textoDoHtml(m[2]!, true).texto.replace(/\s+/g, ' ').trim(), titulo = [dentro, atributo(m[1]!, 'title'), atributo(m[1]!, 'aria-label'), atributo(/<img\b[^>]{0,3000}>/i.exec(m[2]!)?.[0] ?? '', 'alt')].map((t) => t.replace(/\s+/g, ' ').trim()).find((t) => /\p{L}{3}/u.test(t)) ?? '';
    const antes = r.get(endereco.href);
    // O mesmo produto aparece na foto e no nome: vale o texto maior.
    if (titulo && (antes === undefined || titulo.length > antes.length)) r.set(endereco.href, titulo.slice(0, 300));
    if (r.size >= MAX) break;
  }
  return [...r].map(([endereco, titulo]) => ({ titulo, endereco }));
}
