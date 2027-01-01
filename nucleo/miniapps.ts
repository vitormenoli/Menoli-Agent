import { umaLinha } from './habilidades';
import { limparPontas, normalizar } from './texto';

/**
 * Uma página de um arquivo só que a pessoa usa sempre: um pomodoro, um placar, a conta do frete. Abre pelo nome, ao lado da conversa,
 * e o que ela guarda em `localStorage` continua lá depois de fechar.
 */
export interface Miniapp {
  id: string; nome: string;
  /** Um emoji. Vazio mostra a primeira letra. */
  icone: string;
  arquivo: string; criadoEm: string; usadoEm?: string;
  /** Só com um clique da pessoa: buscar coisas na internet, e perguntar para a IA dela. */
  internet?: true; ia?: true;
}

export const MAX_MINIAPPS = 60;
/** O que cada um pode guardar, somando nomes e valores. */
export const MAX_GUARDADO = 1_000_000;
export const MAX_PERGUNTA = 8000;
export const MAX_AVISO = 300;
/** Uma página com defeito não pode gastar a IA da pessoa sozinha. */
export const PERGUNTAS_POR_HORA = 30;
export const PRAZO_DA_PERGUNTA = 120_000;

const ID = /^[\w-]{4,60}$/;
const data = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
export const nomeDoMiniapp = (v: unknown): string => (typeof v === 'string' ? umaLinha(v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' '), 40).replace(/^[.\s]+|[.\s]+$/g, '') : '');

/** Só o primeiro desenho. Uma palavra no lugar dele não vira ícone. */
export function iconeDe(v: unknown): string {
  if (typeof v !== 'string') return '';
  const [primeiro] = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(v.trim());
  return primeiro && primeiro.segment.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(primeiro.segment) ? primeiro.segment : '';
}

/** Como ele vai no backup: a página e o que ela guardou. As permissões ficam de fora, e a pessoa deixa de novo. */
export interface MiniappNaCopia { nome: string; icone: string; criadoEm: string; html: string; guardado: string }
/** Uma página maior que isso não vai no backup. */
export const MAX_HTML_NA_COPIA = 1_000_000;
export const miniappsDaCopia = (v: unknown): MiniappNaCopia[] => (Array.isArray(v) ? v as unknown[] : []).slice(0, MAX_MINIAPPS).flatMap((x): MiniappNaCopia[] => {
  const m = (x ?? {}) as Record<string, unknown>, nome = nomeDoMiniapp(m.nome);
  if (!nome || typeof m.html !== 'string' || !m.html.trim() || m.html.length > MAX_HTML_NA_COPIA) return [];
  return [{ nome, icone: iconeDe(m.icone), criadoEm: typeof m.criadoEm === 'string' && m.criadoEm.length <= 40 && !Number.isNaN(Date.parse(m.criadoEm)) ? m.criadoEm : new Date(0).toISOString(), html: m.html, guardado: JSON.stringify(lerGuardado(m.guardado) ?? {}) }];
});

export function miniappsDoDisco(v: unknown): Miniapp[] {
  const saida: Miniapp[] = [];
  for (const x of (Array.isArray(v) ? v : []) as Array<Partial<Miniapp> | null>) {
    const nome = nomeDoMiniapp(x?.nome);
    if (!x || !nome || saida.length >= MAX_MINIAPPS || typeof x.id !== 'string' || !ID.test(x.id) || typeof x.arquivo !== 'string' || !x.arquivo || x.arquivo.length > 1000 || saida.some((m) => m.id === x.id)) continue;
    saida.push({ id: x.id, nome, icone: iconeDe(x.icone), arquivo: x.arquivo, criadoEm: data(x.criadoEm) ? x.criadoEm : new Date(0).toISOString(), ...(data(x.usadoEm) ? { usadoEm: x.usadoEm } : {}), ...(x.internet === true ? { internet: true as const } : {}), ...(x.ia === true ? { ia: true as const } : {}) });
  }
  return saida;
}

/** O que a página mandou guardar, como no `localStorage`: só texto. Nulo quando não presta ou passou do tamanho. */
export function lerGuardado(cru: unknown): Record<string, string> | null {
  if (typeof cru !== 'string' || cru.length > MAX_GUARDADO * 7) return null;
  let j: unknown;
  try { j = JSON.parse(cru); } catch { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  let peso = 0;
  const pares = Object.entries(j);
  for (const [k, v] of pares) {
    if (typeof v !== 'string') return null;
    peso += k.length + v.length;
  }
  return peso > MAX_GUARDADO ? null : Object.fromEntries(pares) as Record<string, string>;
}

const chave = (t: string): string => normalizar(t).replace(/[^a-z0-9]+/g, ' ').trim();
const semArtigo = (t: string): string => t.replace(/^(?:(?:o|a|os|as|um|uma|meu|minha|meus|minhas|d[aeo]) )+/, '');
export function procurarMiniapp(lista: readonly Miniapp[], dito: string): Miniapp | undefined {
  const q = semArtigo(chave(dito));
  if (!q) return undefined;
  const certo = lista.find((m) => m.id === dito) ?? lista.find((m) => semArtigo(chave(m.nome)) === q);
  if (certo || q.length < 3) return certo;
  const perto = lista.filter((m) => ` ${chave(m.nome)} `.includes(` ${q} `));
  return perto.length === 1 ? perto[0] : undefined;
}

type Pedido = { acao: 'miniapp'; args: Record<string, string> } | { acao: 'criar_miniapp'; args: Record<string, string> } | { acao: 'fechar_previa'; args: Record<string, never> };
const MINI = 'mini ?-?(?:app|aplicativo)s?';
/** "meus miniapps", "abre o pomodoro", "guarda essa página como miniapp". Criar um do zero é com a IA. */
export function interpretarMiniapp(texto: string, lista: readonly Miniapp[]): Pedido | null {
  const limpo = limparPontas(texto.normalize('NFC')), n = normalizar(limpo);
  if (n.length > 160) return null;
  if (new RegExp(`^(?:(?:abre|abra|mostra|mostre|ver|ve|lista|quais(?: sao)?|cade) )?(?:os )?(?:meus )?${MINI}(?: (?:que )?(?:eu )?tenho)?$`).test(n) && /s$|tenho$/.test(n)) return { acao: 'miniapp', args: { fazer: 'ver' } };
  const abre = new RegExp(`^(?:abre|abra|abrir|mostra|mostre|quero (?:abrir|usar|ver)|usa|usar) (?:(?:o|a|os|as) )?(?:(?:meu|minha|meus|minhas) )?(?:(${MINI}) )?(.+)$`).exec(n);
  if (abre) {
    const m = procurarMiniapp(lista, abre[2]!);
    // Sem dizer "miniapp", só vale o nome inteiro: "abre o pomodoro" pode, "abre o site do placar" não.
    if (m && (abre[1] || semArtigo(chave(m.nome)) === semArtigo(chave(abre[2]!)))) return { acao: 'miniapp', args: { fazer: 'abrir', nome: m.nome } };
  }
  const fecha = new RegExp(`^(?:fecha|feche|fechar|esconde|sai d[oa]) (?:(?:o|a) )?(?:(?:meu|minha) )?(?:(${MINI})(?: |$))?(.*)$`).exec(n);
  if (fecha && (fecha[2] ? procurarMiniapp(lista, fecha[2]) && (fecha[1] || lista.some((m) => semArtigo(chave(m.nome)) === semArtigo(chave(fecha[2]!)))) : fecha[1])) return { acao: 'fechar_previa', args: {} };
  const tira = new RegExp(`^(?:apaga|apague|tira|tire|exclui|exclua|remove|remova) (?:(?:o|a) )?(?:(?:meu|minha) )?${MINI} (.+)$`).exec(n);
  if (tira) { const m = procurarMiniapp(lista, tira[1]!); return m ? { acao: 'miniapp', args: { fazer: 'tirar', nome: m.nome } } : null; }
  const guarda = new RegExp(`^(?:guarda|guarde|salva|salve|transforma|transforme|deixa) (?:ess[ae]|est[ae]|a|isso|isto)(?: (?:pagina|previa|site|arquivo|html))?(?: aqui)? (?:como|em|num|de) (?:um )?(?:meu )?${MINI}(?: (?:chamad[oa]|com o nome(?: de)?|de nome) (.+))?$`, 'd').exec(n);
  if (guarda) return { acao: 'criar_miniapp', args: { pagina: 'aberta', ...(guarda.indices![1] ? { nome: limpo.slice(...guarda.indices![1]) } : {}) } };
  return null;
}

/** O começo e o fim de uma página, quando a IA mandou só o miolo. Sem o `viewport` e o `charset`, ela sai miúda e com os acentos trocados. */
export function paginaInteira(html: string, nome: string): string {
  const t = html.trim().replace(/^```(?:html)?\s*\n([\s\S]*?)\n?```$/i, '$1').trim();
  if (/<html[\s>]/i.test(t)) return t;
  const titulo = nome.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;'));
  return `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${titulo}</title>\n</head>\n<body>\n${t.replace(/^<!doctype[^>]*>\s*/i, '')}\n</body>\n</html>\n`;
}
export const tituloDaPagina = (html: string): string => nomeDoMiniapp(/<title[^>]*>([^<]{1,200})/i.exec(html)?.[1]?.replace(/&amp;/g, '&').replace(/&[a-z]+;|&#\d+;/gi, ' ') ?? '');

/** O que a IA sabe ao responder uma página: nada da pessoa, e nenhuma ação. */
export const sistemaDoMiniapp = (nome: string, hoje: string): string => [
  `Quem pergunta é uma página chamada "${nome}", que a pessoa usa no computador dela. A sua resposta vai direto para a página, então mande só o que ela pediu, no formato que ela pediu, sem cumprimentar nem explicar.`,
  'Responda em português do Brasil, a não ser que a página peça outro idioma. Você não tem ferramentas aqui e não sabe nada da pessoa: se faltar algo, diga em uma frase o que falta.',
  `Hoje é ${hoje}.`,
].join(' ');
