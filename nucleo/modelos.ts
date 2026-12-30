import { normalizar } from './texto';

/** O Claude Code aceita estes nomes curtos e usa sempre a versão mais nova de cada um. */
export const APELIDOS_DO_CLAUDE: Readonly<Record<string, string>> = {
  fable: 'Fable, o mais inteligente', opus: 'Opus, muito inteligente', sonnet: 'Sonnet, equilibrado', haiku: 'Haiku, o mais rápido e mais simples',
};

export interface GrupoDeModelos { nome: string; modelos: string[] }

/** Todas as palavras do filtro precisam aparecer. "empresa/modelo" vira um grupo por empresa, quando há mais de uma. */
export function separarModelos(lista: readonly string[], filtro = ''): GrupoDeModelos[] {
  const palavras = normalizar(filtro).split(/\s+/).filter(Boolean);
  const achados = [...new Set(lista)].filter((m) => { const n = normalizar(m); return m && palavras.every((p) => n.includes(p)); });
  const donos = new Map<string, string[]>();
  for (const m of achados) { const dono = m.includes('/') ? m.slice(0, m.indexOf('/')) : ''; donos.set(dono, [...donos.get(dono) ?? [], m]); }
  if (donos.size < 2) return achados.length ? [{ nome: '', modelos: achados }] : [];
  return [...donos].sort(([a], [b]) => a.localeCompare(b)).map(([nome, modelos]) => ({ nome, modelos }));
}
