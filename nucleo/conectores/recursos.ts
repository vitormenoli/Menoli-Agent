import { normalizar } from '../texto';

/** Uma página, um arquivo ou uma tabela que o conector oferece para ler. */
export interface RecursoDoConector { uri: string; nome: string; descricao: string }
export interface RecursoAchado extends RecursoDoConector { conector: { id: string; nome: string } }

/** Quantos cabem em um pedido. */
export const MAX_CITADOS = 5;
const MAX_NO_MENU = 12;

/** O nome entra entre colchetes no pedido, então não pode ter nenhum. */
export const nomeParaCitar = (nome: string): string => nome.replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim();
export const escreverCitado = (conector: string, nome: string): string => `@[${nomeParaCitar(conector)}: ${nome}]`;
const CITADO = /@\[([^\]\n]{3,700})\]/g;

/** Dois com o mesmo nome: o endereço é que diz qual é qual. */
export function semNomeRepetido(lista: readonly RecursoDoConector[]): RecursoDoConector[] {
  const vezes = new Map<string, number>();
  for (const r of lista) vezes.set(normalizar(r.nome), (vezes.get(normalizar(r.nome)) ?? 0) + 1);
  return lista.map((r) => (vezes.get(normalizar(r.nome))! > 1 ? { ...r, nome: nomeParaCitar(r.uri), descricao: [r.nome, r.descricao].filter(Boolean).join('. ') } : r));
}

/** O que a pessoa citou no pedido. Só conta o que tem o nome de um conector dela: um `@[qualquer coisa]` é só texto. */
export function lerCitados<T extends { nome: string }>(texto: string, conectores: readonly T[]): Array<{ conector: T; nome: string }> {
  const lista: Array<{ conector: T; nome: string }> = [];
  for (const [, dentro] of texto.matchAll(CITADO)) {
    const dito = normalizar(dentro!);
    // Um conector pode ter dois pontos no nome, então vale o nome mais comprido que serve.
    const conector = conectores.filter((c) => dito.startsWith(`${normalizar(nomeParaCitar(c.nome))}: `)).sort((a, b) => b.nome.length - a.nome.length)[0];
    const nome = conector ? dentro!.slice(nomeParaCitar(conector.nome).length + 1).trim() : '';
    if (conector && nome && !lista.some((x) => x.conector === conector && normalizar(x.nome) === normalizar(nome))) lista.push({ conector, nome });
  }
  return lista;
}

export const acharCitado = (lista: readonly RecursoDoConector[], nome: string): RecursoDoConector | undefined =>
  lista.find((r) => r.nome === nome) ?? lista.find((r) => normalizar(r.nome) === normalizar(nome)) ?? lista.find((r) => r.uri === nome);

/** Para o menu do @: pelo nome, pelo nome do conector ou pelo que ele diz do recurso. */
export function procurarCitaveis(lista: readonly RecursoAchado[], termo: string): RecursoAchado[] {
  const t = normalizar(termo.replace(/^\[/, '')).trim();
  if (!t) return lista.slice(0, MAX_NO_MENU);
  const inteiro = (r: RecursoAchado): string => normalizar(`${nomeParaCitar(r.conector.nome)}: ${r.nome}`);
  const nota = (r: RecursoAchado): number => {
    const nome = normalizar(r.nome);
    return nome.startsWith(t) ? 4 : t.includes(':') && inteiro(r).startsWith(t) ? 4 : nome.includes(t) ? 3 : normalizar(r.conector.nome).startsWith(t) ? 2 : t.length > 2 && normalizar(r.descricao).includes(t) ? 1 : 0;
  };
  return lista.map((r) => ({ r, n: nota(r) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, MAX_NO_MENU).map((x) => x.r);
}

/** O pedido em pedaços, para a tela mostrar só o nome do que foi citado. */
export function pedacosDoPedido(texto: string): Array<string | { conector: string; nome: string }> {
  const partes: Array<string | { conector: string; nome: string }> = [];
  let de = 0;
  for (const m of texto.matchAll(/@\[([^\]:\n]{1,80}): ([^\]\n]{1,600})\]/g)) {
    if (m.index > de) partes.push(texto.slice(de, m.index));
    partes.push({ conector: m[1]!, nome: m[2]! });
    de = m.index + m[0].length;
  }
  if (de < texto.length) partes.push(texto.slice(de));
  return partes;
}
/** Só o que a pessoa escreveu. O nome do que ela citou veio de fora e não pode liberar nada. */
export const soPalavras = (texto: string): string => (texto.includes('@[') ? pedacosDoPedido(texto).filter((p) => typeof p === 'string').join('') : texto);
/** O pedido sem as marcas, para um título. */
export const semMarcas = (texto: string): string => pedacosDoPedido(texto).map((p) => (typeof p === 'string' ? p : p.nome)).join('');
export const soCitou = (texto: string): boolean => { const p = pedacosDoPedido(texto); return p.some((x) => typeof x !== 'string') && p.every((x) => typeof x !== 'string' || !/[\p{L}\p{N}]/u.test(x)); };
