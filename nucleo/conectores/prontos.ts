import { normalizar } from '../texto';

/** Um pedido que o conector já traz escrito. Só roda quando a pessoa escolhe, como uma barra: "/github-code-review". */
export interface CampoDoPronto { nome: string; titulo: string; descricao: string; precisa: boolean }
export interface ComandoPronto { nome: string; titulo: string; descricao: string; campos: CampoDoPronto[] }
export interface ProntoDoConector extends ComandoPronto { /** O que vem depois da barra. */ barra: string; conector: { id: string; nome: string } }

export const emBarra = (nome: string): string => normalizar(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Os comandos de todos os conectores ligados. Dois nomes que ficam iguais ganham um número. */
export function prontosDe(conectores: ReadonlyArray<{ id: string; nome: string; ligado: boolean }>, dele: (id: string) => readonly ComandoPronto[] | undefined): ProntoDoConector[] {
  const usadas = new Set<string>();
  return conectores.filter((c) => c.ligado).flatMap((c) => (dele(c.id) ?? []).map((p) => {
    const base = [emBarra(c.nome), emBarra(p.nome)].filter(Boolean).join('-').slice(0, 70) || 'comando';
    let barra = base;
    for (let n = 2; usadas.has(barra); n++) barra = `${base}-${n}`;
    usadas.add(barra);
    return { ...p, barra, conector: { id: c.id, nome: c.nome } };
  }));
}

/** O que a pessoa escreveu depois do comando: `nome=valor`, `nome="com espaço"` ou só o texto, que vai para o primeiro campo vazio. */
export function lerValores(resto: string, campos: readonly CampoDoPronto[]): Record<string, string> {
  const v: Record<string, string> = {};
  const chave = (n: string): string | undefined => campos.find((c) => normalizar(c.nome) === normalizar(n))?.nome;
  const solto = resto.replace(/([\p{L}\p{N}_.-]+)=("(?:[^"\\]|\\.)*"|\S+)/gu, (tudo, n: string, x: string) => {
    const c = chave(n);
    if (c === undefined || Object.hasOwn(v, c)) return tudo;
    let valor = x;
    if (x.startsWith('"') && x.length > 1) { try { valor = JSON.parse(x) as string; } catch { valor = x.slice(1, -1); } }
    v[c] = valor;
    return ' ';
  }).trim();
  const vazio = campos.find((c) => c.precisa && !Object.hasOwn(v, c.nome)) ?? campos.find((c) => !Object.hasOwn(v, c.nome));
  if (solto && vazio) v[vazio.nome] = solto;
  return v;
}

/** O contrário de `lerValores`: o que a tela preencheu, do jeito que daria para escrever. */
export const escreverPronto = (barra: string, valores: Readonly<Record<string, string>>): string => [`/${barra}`, ...Object.entries(valores).filter(([, x]) => x.trim()).map(([n, x]) => `${n}=${JSON.stringify(x)}`)].join(' ');

/** "/github-code-review 12", ou nulo quando não é de nenhum conector. */
export function acharPronto(texto: string, prontos: readonly ProntoDoConector[]): { p: ProntoDoConector; valores: Record<string, string>; faltam: CampoDoPronto[] } | null {
  const m = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(texto.trim());
  const p = m && prontos.find((x) => x.barra === m[1]!.toLowerCase());
  if (!p) return null;
  const valores = lerValores(m[2] ?? '', p.campos);
  return { p, valores, faltam: p.campos.filter((c) => c.precisa && !valores[c.nome]?.trim()) };
}
export const oQueFalta = (p: ProntoDoConector, faltam: readonly CampoDoPronto[]): string => `Falta dizer ${faltam.map((c) => c.titulo + (c.descricao ? ` (${c.descricao})` : '')).join(' e ')}. Escreva assim: ${escreverPronto(p.barra, Object.fromEntries(faltam.map((c) => [c.nome, '…'])))}`;
