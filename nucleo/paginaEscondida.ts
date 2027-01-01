import { enderecoSeguro } from './ferramentas/pc';

/** Mais que isto, a página é feita para travar quem lê. */
export const MAX_HTML = 3_000_000;
export interface PaginaAberta { endereco: string; /** O código com que o site respondeu. */ status: number; html: string }

type Pedido = { n: number; url: string; ms: number; proibidos: string[] } | { n: number; parar: true };
/** O que o servidor pede ao aplicativo. */
export function lerPedidoDePagina(m: unknown): Pedido | null {
  const p = Object(m) as { n?: unknown; url?: unknown; ms?: unknown; parar?: unknown; proibidos?: unknown };
  if (!Number.isSafeInteger(p.n)) return null;
  if (p.parar === true) return { n: p.n as number, parar: true };
  const u = typeof p.url === 'string' ? enderecoSeguro(p.url) : null;
  return u && u.port === '' ? { n: p.n as number, url: u.href, ms: Math.min(20_000, Math.max(1000, Number(p.ms) || 12_000)), proibidos: Array.isArray(p.proibidos) ? p.proibidos.map(String).slice(0, 200) : [] } : null;
}
