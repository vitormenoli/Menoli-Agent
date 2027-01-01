import { emBarra } from './conectores/prontos';
import { lerCabecalho, limparInvisiveis, umaLinha } from './habilidades';
import { pedidoDeMeta } from './meta';
import { pedidoNoProjeto } from './noProjeto';
import { pedidoDePensar } from './pensar';
import { pedidoDePlano } from './plano';

/** Um pedido escrito em um arquivo da pasta do projeto, como .claude/commands/publicar.md. Só roda quando a pessoa escolhe. */
export interface ComandoDoProjeto { /** O que vem depois da barra. */ barra: string; descricao: string; /** O que a pessoa pode escrever junto. Vazio quando não pede nada. */ pede: string }

export const MAX_COMANDOS = 60;
export const MAX_COMANDO = 24_000;
/** As barras que o Menoli já usa, na janela ou no terminal. Um arquivo da pasta não toma o lugar delas. */
const DO_MENOLI = new Set(['nova', 'chamada', 'temporaria', 'conversas', 'mudancas', 'desfazer', 'voltar', 'resumo', 'modelo', 'voz', 'memoria', 'habilidades', 'permissoes', 'agentes', 'conectores', 'pastas', 'projeto', 'projeto-sair', 'pesquisar', 'rapida', 'uso', 'compactar', 'teclado', 'ajuda', 'help', 'sair']);
const ocupada = (barra: string): boolean => DO_MENOLI.has(barra) || [pedidoDePlano, pedidoNoProjeto, pedidoDePensar, pedidoDeMeta].some((ler) => ler(`/${barra}`) !== null);

/** "site/publicar" vira "site-publicar". Um nome que já é do Menoli ganha um final. */
export function barraDoComando(nome: string, usadas: ReadonlySet<string>): string {
  const base = emBarra(nome).slice(0, 60);
  if (!base) return '';
  const livre = ocupada(base) ? `${base}-do-projeto` : base;
  let barra = livre;
  for (let n = 2; usadas.has(barra); n++) barra = `${livre}-${n}`;
  return barra;
}

const NUMERADO = /\$(?:ARGUMENTS\b|([1-9])(?!\d))/g;

/** O cabeçalho é opcional: sem descrição, vale a primeira linha do texto. */
export function lerComandoDoProjeto(cru: string): { descricao: string; pede: string; texto: string } | null {
  const inteiro = limparInvisiveis(cru.replace(/^\ufeff/, '')).trim();
  const lido = lerCabecalho(inteiro);
  const texto = (lido ? lido.texto : inteiro).trim();
  if (!texto) return null;
  const primeira = texto.split('\n').find((l) => l.trim()) ?? '';
  const pede = umaLinha(lido?.de('argument-hint') ?? '', 80);
  return { descricao: umaLinha(lido?.de('descricao', 'description') || primeira.replace(/^#+\s*/, ''), 160), pede: pede || (texto.search(NUMERADO) >= 0 ? 'o que você quer' : ''), texto: texto.slice(0, MAX_COMANDO) };
}

/** Põe o que a pessoa escreveu no lugar de $ARGUMENTS, $1, $2… Sem lugar marcado, vai no fim. */
export function preencherComando(texto: string, resto: string): string {
  const partes = [...resto.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
  let usou = false;
  const cheio = texto.replace(NUMERADO, (_tudo, n: string | undefined) => { usou = true; return n ? partes[Number(n) - 1] ?? '' : resto; });
  return usou || !resto ? cheio : `${cheio}\n\nA pessoa escreveu junto: ${resto}`;
}

/** "/publicar agora", ou nulo quando não é de nenhum comando da pasta. */
export function acharComando<T extends ComandoDoProjeto>(texto: string, lista: readonly T[]): { comando: T; resto: string } | null {
  const m = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(texto.trim());
  const comando = m && lista.find((c) => c.barra === m[1]!.toLowerCase());
  return comando ? { comando, resto: m[2]?.trim() ?? '' } : null;
}
