import { ErroFerramenta } from './ferramentas/registro';
import type { Achado } from './internet';
import { textoDoHtml } from './pagina';

export const QUEM_PEDE = 'Menoli-Agent/0.4 (assistente pessoal de codigo aberto)';
const PRAZO_SERVICO_MS = 10_000;

const daqui: typeof fetch = (...a) => fetch(...a);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const semTags = (t: string): string => textoDoHtml(t, true).texto;

export async function pedirJson(buscar: typeof fetch, url: string, sinal: AbortSignal, init: RequestInit = {}): Promise<Record<string, any>> {
  const r = await buscar(url, { ...init, redirect: 'error', signal: AbortSignal.any([sinal, AbortSignal.timeout(PRAZO_SERVICO_MS)]) });
  if (!r.ok) {
    await r.body?.cancel().catch(() => undefined);
    throw new ErroFerramenta(r.status === 401 || r.status === 403 ? 'recusou a chave' : r.status === 429 || r.status === 432 || r.status === 402 ? 'chegou no limite de uso' : `respondeu com o erro ${r.status}`);
  }
  return (await r.json()) as Record<string, any>;
}

export async function buscarNoTavily(termo: string, chave: string, sinal: AbortSignal, buscar = daqui): Promise<Achado[]> {
  const j = await pedirJson(buscar, 'https://api.tavily.com/search', sinal, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` }, body: JSON.stringify({ query: termo, search_depth: 'basic', max_results: 7 }) });
  return (Array.isArray(j.results) ? j.results : []).map((x: Record<string, unknown>) => ({ titulo: texto(x.title), endereco: texto(x.url), resumo: texto(x.content) }));
}

export async function buscarNoBrave(termo: string, chave: string, sinal: AbortSignal, buscar = daqui): Promise<Achado[]> {
  const j = await pedirJson(buscar, `https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: termo, count: '8' }).toString()}`, sinal, { headers: { accept: 'application/json', 'x-subscription-token': chave } });
  return (Array.isArray(j.web?.results) ? j.web.results : []).map((x: Record<string, unknown>) => ({ titulo: semTags(texto(x.title)), endereco: texto(x.url), resumo: semTags(texto(x.description)) }));
}

export async function buscarNaWikipedia(termo: string, sinal: AbortSignal, buscar = daqui): Promise<Achado[]> {
  const j = await pedirJson(buscar, `https://pt.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', list: 'search', srsearch: termo, srlimit: '6', srprop: 'snippet', generator: 'search', gsrsearch: termo, gsrlimit: '6', prop: 'langlinks', lllang: 'en', lllimit: '10', format: 'json' }).toString()}`, sinal, { headers: { 'user-agent': QUEM_PEDE } });
  const pagina = (lingua: string, titulo: string): string => `https://${lingua}.wikipedia.org/wiki/${encodeURIComponent(titulo.replace(/ /g, '_'))}`;
  const emIngles = new Map(Object.values((j.query?.pages ?? {}) as Record<string, Record<string, any>>).map((x) => [texto(x.title), texto(x.langlinks?.[0]?.['*'])]));
  return (Array.isArray(j.query?.search) ? j.query.search : []).map((x: Record<string, unknown>) => {
    const titulo = texto(x.title);
    const outra = emIngles.get(titulo);
    return { titulo: `${titulo} (Wikipédia)`, endereco: pagina('pt', titulo), resumo: semTags(texto(x.snippet)), ...(outra ? { emIngles: pagina('en', outra) } : {}) };
  });
}
