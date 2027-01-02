import { enderecosNoTexto, mesmoEndereco, type Fonte } from './internet';
import { falarPreco, lerValor, type Leitura, type Preco } from './paginasVigiadas';
import { normalizar } from './texto';

export const MIN_OPCOES = 2;
export const MAX_OPCOES = 8;
const MAX_PONTOS = 4;

export interface OpcaoPedida { nome: string; url: string; /** O que a pesquisa disse. Ninguém leu na loja. */ dito?: Preco; bom: string[]; ruim: string[] }
export interface OpcaoComparada extends OpcaoPedida {
  /** O que eu li na página dela agora. */
  preco?: Preco;
  disponivel: boolean | null;
  /** Por que não há preço lido. `outra`: a página não fala desse produto, ou é a mesma de outra opção. */
  sem?: 'abrir' | 'preco' | 'outra';
}
export interface Comparacao { titulo: string; quando: string; opcoes: OpcaoComparada[]; /** O nome da que ele recomenda. */ escolha?: string }

/** "Compara um teclado mecânico barato", "qual o melhor fone até 300 reais": coisa de comprar, com preço no meio. */
export function querComparar(pedido: string): boolean {
  const n = normalizar(pedido), compra = /\b(?:comprar?|compro|barat[oa]s?|car[oa]s?|precos?|custo.beneficio|lojas?|promoca?o|promocoes|ate (?:r\$ ?)?\d+|\d+ reais|amazon|mercado livre|shopee|magalu|kabum)\b/.test(n);
  return compra && /\b(?:compar[ae]\w*|melhor(?:es)?|vale (?:mais )?a pena|qual (?:compro|comprar|devo)|opcoes)\b/.test(n);
}

const linha = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').replace(/\*\*|`/g, '').trim().slice(0, max).trim() : '');
const pontos = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/;|\n/) : []).map((x) => linha(x, 90).replace(/^[-+•]\s*/, '').replace(/\.$/, '')).filter(Boolean).slice(0, MAX_PONTOS);
/** "R$ 1.299,90", "US$ 20", "199.9" */
export function lerDito(v: unknown): Preco | undefined {
  const t = linha(v, 40), m = /(R\$|US\$|€|£)?\s*(\d[\d.,]*)/i.exec(t), centavos = typeof v === 'number' ? Math.round(v * 100) : m ? lerValor(m[2]!) : null;
  return centavos && centavos > 0 ? { centavos, moeda: ({ 'US$': 'USD', '€': 'EUR', '£': 'GBP' } as Record<string, string>)[m?.[1]?.toUpperCase() ?? ''] ?? 'BRL', certo: false } : undefined;
}
/** Nome vazio: a IA mandou só o número da opção, e quem diz o nome é a página da loja. */
const SO_NUMERO = /^(?:(?:op[cç][aã]o|produto|item|n[º°o.]*)\s*)?\d{1,2}[.)º°]?$/i;
const pedida = (nome: string, url: string, dito: Preco | undefined, bom: string[], ruim: string[]): OpcaoPedida[] => (nome && mesmoEndereco(url) ? [{ nome, url, ...(dito ? { dito } : {}), bom, ruim }] : []);

const ROTULOS: Array<[RegExp, 'preco' | 'bom' | 'ruim']> = [
  [/^(?:preco|valor|custa)(?:\s*[:=]\s*|\s+[-–]\s+)/, 'preco'],
  [/^(?:(?:pontos? )?(?:bom|bons|boa|fortes?|positivos?|a favor)|vantage(?:m|ns)|pros?)(?:\s*[:=]\s*|\s+[-–]\s+)/, 'bom'],
  [/^(?:(?:pontos? )?(?:ruim|ruins|fracos?|negativos?|contras?)|desvantage(?:m|ns))(?:\s*[:=]\s*|\s+[-–]\s+)/, 'ruim'],
];
const rotulo = (t: string): { qual: 'preco' | 'bom' | 'ruim'; resto: string } | null => { const n = normalizar(t), r = ROTULOS.find(([re]) => re.test(n)); return r ? { qual: r[1], resto: t.slice(r[0].exec(n)![0].length).trim() } : null; };
/** "bom: leve; ruim: caro" na mesma coluna: cada ponto vai para o lado que ele mesmo diz. */
function separar(bons: unknown, ruins: unknown): { bom: string[]; ruim: string[] } {
  const r = { bom: [] as string[], ruim: [] as string[] };
  for (const [de, lista] of [['bom', bons], ['ruim', ruins]] as const) for (const p of pontos(lista)) {
    const q = rotulo(p);
    if (q?.qual !== 'preco' && (q ? q.resto : p)) r[q?.qual ?? de].push(q ? q.resto : p);
  }
  return { bom: r.bom.slice(0, MAX_PONTOS), ruim: r.ruim.slice(0, MAX_PONTOS) };
}
/** Como `pedida`, e aceita a opção sem nome. */
const lida = (nome: string, url: string, dito: Preco | undefined, bons: unknown, ruins: unknown): OpcaoPedida[] => { const { bom, ruim } = separar(bons, ruins); return pedida(nome || '-', url, dito, bom, ruim).map((o) => ({ ...o, nome: SO_NUMERO.test(nome) ? '' : nome })); };
function daLinha(l: string): OpcaoPedida[] {
  const url = enderecosNoTexto(l)[0];
  if (!url) return [];
  let nome = '', dito: Preco | undefined;
  const bom: string[] = [], ruim: string[] = [];
  for (const cru of l.replace(url, '').split('|')) {
    const t = cru.trim(), r = rotulo(t);
    if (!r) { if (!nome || SO_NUMERO.test(nome)) nome = linha(t.replace(/^(?:[-*•]|\d{1,2}[.)])\s+/, '').replace(/[\s:,(–-]+$/, ''), 90) || nome; } else if (r.qual === 'preco') dito = lerDito(r.resto); else (r.qual === 'bom' ? bom : ruim).push(...pontos(r.resto));
  }
  return lida(nome, url, dito, bom, ruim);
}
/** Uma opção por linha, "Nome | endereço | bom: a; b | ruim: c". Alguns modelos mandam uma lista em JSON, e ela também serve. */
export function lerOpcoes(cru: string): OpcaoPedida[] {
  let j: unknown;
  try { j = JSON.parse(cru.trim().replace(/^```(?:json)?|```$/g, '')); } catch { /* são linhas */ }
  const lista = Array.isArray(j) ? j.flatMap((x: unknown) => { const o = Object(x) as Record<string, unknown>; return lida(linha(o.nome ?? o.produto ?? o.titulo, 90), linha(o.url ?? o.endereco ?? o.link, 2000), lerDito(o.preco), o.bom ?? o.pros, o.ruim ?? o.contras); }) : cru.split('\n').flatMap(daLinha);
  return lista.slice(0, MAX_OPCOES);
}

const LISTA = /\/(?:busca|buscar|search|s|l|lista|categorias?|colecoes|collections?|marcas?|blog|noticias?|reviews?|ofertas|bestsellers)(?:\/|$)|^\/?$/i;
const PAGINA = /\/(?:dp|gp\/product|p|produtos?|products?|item|itm)\/[^/]+|\/p\/?$|\/MLB-?\d{5,}|-i\.\d+\.\d+/i;
const LOJAS_SEM_MARCA = /(?:^|\.)(?:pichau|terabyteshop|fastshop|kalunga|girafa|leroymerlin|decathlon|centauro|netshoes)\.com\.br$/;
/** "Teclado X | KaBuM!", "Amazon.com.br: Teclado X" */
const nomeDoProduto = (titulo: string): string => linha(titulo, 300)
  .replace(/^(?:amazon(?:\.com(?:\.br)?)?\s*[:|-]\s*|compr[ae]r?\s+)/i, '').split(/\s+[|–—]\s+/)[0]!
  .replace(/\s+-\s+(?:[\w.]+\.com(?:\.br)?|amazon|kabum!?|magalu|magazine luiza|mercado ?livre|shopee|americanas|casas bahia|pichau|terabyte\w*|aliexpress)\b.*$/i, '').slice(0, 90).replace(/[\s,:;(-]+$/, '');
const E_LISTA = /^(?:os |as )?(?:\d+ )?melhores\b|\bem oferta\b/;
/** O nome que a própria loja dá, para a opção que veio sem nome. Vazio quando a página é uma lista. */
export const nomeNaPagina = (titulo: string): string => { const n = nomeDoProduto(titulo).replace(/\|/g, ' '); return E_LISTA.test(normalizar(n)) ? '' : n; };
/** As páginas de produto que a pesquisa achou. Matéria, lista e busca da loja ficam de fora: nelas o preço seria de outra coisa. */
export function produtosDe(fontes: readonly { titulo: string; endereco: string }[]): OpcaoPedida[] {
  const r = new Map<string, OpcaoPedida>();
  for (const f of fontes) {
    let u: URL;
    try { u = new URL(f.endereco); } catch { continue; }
    const nome = nomeDoProduto(f.titulo), chave = normalizar(nome);
    if (!nome || E_LISTA.test(chave) || /^(?:lista|busca)\./.test(u.hostname)) continue;
    if (!(PAGINA.test(u.pathname) || (LOJAS_SEM_MARCA.test(u.hostname) && u.pathname.split('-').length > 4)) || (LISTA.test(u.pathname) && !PAGINA.test(u.pathname))) continue;
    if (r.has(chave) || [...r.values()].some((o) => mesmoEndereco(o.url) === mesmoEndereco(f.endereco))) continue;
    r.set(chave, { nome: nome.replace(/\|/g, ' '), url: f.endereco, bom: [], ruim: [] });
  }
  return [...r.values()].slice(0, MAX_OPCOES);
}
const LISTA_DE_LOJA = /(?:^|\.)(?:lista\.mercadolivre|amazon|kabum|magazineluiza|magazinevoce|casasbahia|americanas|pontofrio|extra|carrefour|shopee|aliexpress|buscape|zoom|pichau|terabyteshop|fastshop|kalunga|girafa|leroymerlin|decathlon|centauro|netshoes|dafiti|submarino|shoptime|mercadolivre)\.com(?:\.br)?$/;
/** As listas de loja que a pesquisa achou: dentro delas estão os produtos, um por um. */
export const listasDeLoja = (fontes: readonly Fonte[]): string[] => {
  const lojas = new Set<string>();
  return fontes.flatMap((f) => {
    let u: URL;
    try { u = new URL(f.endereco); } catch { return []; }
    const loja = u.hostname.split('.').find((p) => !['www', 'lista', 'busca', 'm'].includes(p)) ?? '';
    if (!LISTA_DE_LOJA.test(u.hostname) || PAGINA.test(u.pathname) || (u.pathname === '/' && !u.search) || lojas.has(loja)) return [];
    lojas.add(loja);
    return [u.href];
  });
};
const SEM_PESO = new Set(['ate', 'reais', 'real', 'melhor', 'melhores', 'barato', 'barata', 'baratos', 'baratas', 'comprar', 'compra', 'preco', 'precos', 'bom', 'boa', 'bons', 'boas', 'com', 'para', 'pra', 'por', 'dos', 'das', 'custo', 'beneficio', 'loja', 'lojas', 'comparar', 'comparacao', 'comparativo', 'brasil', 'site', 'onde', 'qual', 'quais', 'sem', 'uns', 'umas', 'abaixo', 'menos', 'entre', 'review', 'vale', 'pena']);
const raiz = (p: string): string => p.replace(/(?:es|s)$/, '');
const ACESSORIO = /^(?:(?:kit|par|\d+|x|de) )*(capa|capinha|pelicula|case|suporte|cabo|almofada|espuma|adesivo|adaptador|refil|peca|estojo|bolsa|protetor|carregador|pilha|bateria)s?\b/;
/** A lista da loja também traz capa, cabo e anúncio: fica o que tem as palavras do que a pessoa quer. */
export function doQueProcura(termo: string, produtos: readonly OpcaoPedida[]): OpcaoPedida[] {
  const quer = [...new Set(normalizar(termo).split(/[^a-z0-9]+/).filter((p) => p.length > 2 && !SEM_PESO.has(p) && !/^\d+$/.test(p)).map(raiz))];
  return produtos.filter((o) => { const t = normalizar(o.nome); const acessorio = ACESSORIO.exec(t)?.[1]; return (!acessorio || quer.some((p) => acessorio.startsWith(p))) && (quer.length === 0 || (t.includes(quer[0]!) && quer.filter((p) => t.includes(p)).length >= Math.ceil(quer.length / 2))); });
}
export const escreverOpcoes = (l: readonly OpcaoPedida[]): string => l.map((o) => `${o.nome} | ${o.url}`).join('\n');
/** "compara um teclado mecânico barato pra mim" vira "Teclado mecânico barato". */
export function tituloDaCompra(pedido: string): string {
  const t = linha(pedido, 400).replace(/^(?:(?:oi|ei|menoli)[,!]?\s+)?(?:(?:você )?(?:pode|consegue|quero que você)\s+)?(?:compar[ae]r?|pesquis[ae]r?|ach[ae]r?|procur[ae]r?)\s+(?:(?:pra|para) mim\s+)?(?:(?:uma?|uns|umas|os?|as?)\s+)?/i, '').replace(/[\s,]*(?:(?:pra|para) mim|por favor|pfv|pf)?[\s.!?]*$/i, '');
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 90).trim() || 'Comparação';
}

const palavras = (t: string): string[] => normalizar(t).split(/[^a-z0-9]+/).filter((p) => p.length > 2 || /^\d+$/.test(p));
/** A página precisa falar do produto: senão o preço dela seria de outra coisa. */
export function falaDele(nome: string, l: Pick<Leitura, 'titulo' | 'texto'>): boolean {
  const quer = [...new Set(palavras(nome))], tem = new Set(palavras(`${l.titulo} ${l.texto.slice(0, 20_000)}`));
  return quer.length === 0 || quer.filter((p) => tem.has(p)).length >= Math.ceil(quer.length / 2);
}

const PEDE_ENTRAR = /\b(?:(?:faca|fazer) (?:o )?login|(?:acesse|entre (?:em|na)|entrar na) (?:a )?sua conta|ja tenho (?:uma )?conta|inici[ae]r? sessao|sign in to|log in to)\b/;
/** No lugar do produto, a loja mostrou a página de entrar na conta. */
const naoMostrou = (l: Pick<Leitura, 'titulo' | 'texto'>): boolean => l.texto.trim().length < 2_000 && PEDE_ENTRAR.test(normalizar(`${l.titulo} ${l.texto}`));
/** Junta o que a IA escreveu com o que eu li na loja. O preço que vale é sempre o lido. */
export function conferirOpcao(o: OpcaoPedida, l: Leitura | null, repetida: boolean): OpcaoComparada {
  if (repetida) return { ...o, disponivel: null, sem: 'outra' };
  if (!l) return { ...o, disponivel: null, sem: 'abrir' };
  if (!falaDele(o.nome, l)) return { ...o, disponivel: null, sem: naoMostrou(l) ? 'abrir' : 'outra' };
  return { ...o, disponivel: l.disponivel, ...(l.preco ? { preco: l.preco } : { sem: 'preco' as const }) };
}
/** Uma matéria com dez produtos não diz o preço de cada um. */
export const repetidas = (l: readonly OpcaoPedida[]): boolean[] => l.map((o) => l.filter((x) => mesmoEndereco(x.url) === mesmoEndereco(o.url)).length > 1);

/** A mais barata entre as que eu li, na mesma moeda e com estoque. Nulo com uma só, ou com empate. */
export function maisBarata(opcoes: readonly OpcaoComparada[]): OpcaoComparada | null {
  const lidas = opcoes.filter((o) => o.preco && o.disponivel !== false).sort((a, b) => a.preco!.centavos - b.preco!.centavos);
  if (lidas.length < 2 || new Set(lidas.map((o) => o.preco!.moeda)).size > 1 || lidas[0]!.preco!.centavos === lidas[1]!.preco!.centavos) return null;
  return lidas[0]!;
}
/** A IA às vezes escreve o porquê junto: "Fone X: a melhor bateria". Só vale se for uma das opções. */
export function lerEscolha(cru: string, opcoes: readonly { nome: string }[]): string | undefined {
  const n = normalizar(linha(cru, 300));
  return [...opcoes].sort((a, b) => b.nome.length - a.nome.length).find((o) => n.startsWith(normalizar(o.nome)))?.nome;
}

export const lojaDe = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const SEM_CONFERIR = 'Da pesquisa, sem conferir';
/** O que aparece no lugar do preço. */
export function precoDito(o: OpcaoComparada): { valor: string; nota: string } {
  if (o.preco) return { valor: falarPreco(o.preco), nota: o.disponivel === false ? 'A loja diz que está sem estoque' : o.preco.certo ? 'Lido na página agora' : 'Primeiro preço da página: confira' };
  const porque = o.sem === 'abrir' ? 'não consegui abrir a loja' : o.sem === 'outra' ? 'a página não é só deste produto' : 'a loja não mostra o preço para mim';
  return o.dito ? { valor: falarPreco(o.dito), nota: `${SEM_CONFERIR}: ${porque}` } : { valor: 'Sem preço', nota: porque.charAt(0).toUpperCase() + porque.slice(1) };
}
const PRECO = /(?:(R\$|US\$|€|£)\s?(\d(?:[\d.,]*\d)?)(\s?mil(?!h)\b)?|(?<![\d.,])(\d(?:[\d.,]*\d)?)(\s?mil)?\s(?:reais|d[oó]lares|euros)\b)/gi;
const precosDe = (t: string): Array<{ dito: string; centavos: number; em: number }> => [...t.matchAll(PRECO)].flatMap((m) => { const c = lerValor(m[2] ?? m[4]!); return c ? [{ dito: m[0].trim(), centavos: c * (m[3] ?? m[5] ? 1000 : 1), em: m.index }] : []; });
/** "R$ 30 mais barato" e "os dois saem por R$ 538" são conta, e não um preço que alguém leu. */
const CONTA_ANTES = /(?:diferenca|economi\w*|total|junt[oa]s?|soma\w*|desconto|\dx)[^.!?\n]{0,25}$/, CONTA_DEPOIS = /^\s*(?:(?:reais )?(?:mais (?:barat|car)|a menos|a mais|(?:de )?(?:diferenca|desconto|economia)))/;
/** Os preços da resposta que não estão em nada do que foi lido. `fontes`: o pedido da pessoa e o que as ferramentas trouxeram. */
export function precosSemFonte(resposta: string, fontes: readonly string[]): string[] {
  // O preço que a própria IA mandou para a tabela volta escrito nela, e não prova nada.
  const lido = fontes.join('\n').split('\n').filter((l) => !l.includes(SEM_CONFERIR)).join('\n');
  const vistos = [...precosDe(lido).map((x) => x.centavos), ...[...lido.matchAll(/(?<![\d.,])\d[\d.,]*[.,]\d{2}(?![\d.,]*\d)/g)].flatMap(([x]) => lerValor(x) ?? [])];
  const soltos = precosDe(resposta).filter((x) => !vistos.some((v) => Math.abs(v - x.centavos) < 100) && !CONTA_ANTES.test(normalizar(resposta.slice(Math.max(0, x.em - 40), x.em))) && !CONTA_DEPOIS.test(normalizar(resposta.slice(x.em + x.dito.length, x.em + x.dito.length + 30))));
  return [...new Map(soltos.map((x) => [x.centavos, x.dito])).values()];
}
/** O que a IA disse e não está em nada do que foi lido não aparece como pesquisa: o preço some, e a opção cuja página ninguém viu nem abriu sai da lista. */
export function soOQueLeu(opcoes: readonly OpcaoComparada[], lido: readonly string[]): { opcoes: OpcaoComparada[]; fora: number } {
  const tudo = lido.join('\n'), vistos = new Set(enderecosNoTexto(tudo).map(mesmoEndereco));
  // A IA costuma encurtar o endereço da loja, e o código do produto continua nele.
  const viu = (url: string): boolean => vistos.has(mesmoEndereco(url)) || new URL(url).pathname.split('/').some((p) => p.length > 5 && /\d/.test(p) && tudo.includes(p));
  const ficam = opcoes.filter((o) => o.preco || o.sem === 'preco' || viu(o.url)).map((o): OpcaoComparada => {
    if (!o.dito || precosSemFonte(falarPreco(o.dito), lido).length === 0) return o;
    const { dito: _, ...resto } = o;
    return resto;
  });
  return { opcoes: ficam, fora: opcoes.length - ficam.length };
}
export function avisarPrecos(l: readonly string[]): string {
  if (!l.length) return '';
  return `${l.length === 1 ? `O preço de ${l[0]!} eu não achei` : `Estes preços eu não achei: ${l.slice(0, 6).join(', ')}. Eles não estão`} em nenhuma página que li. Confira na loja antes de comprar.`;
}
export function contarComparacao(c: Comparacao, deLonge = false, fora = 0): { texto: string; paraIa: string } {
  const barata = maisBarata(c.opcoes), lidos = c.opcoes.filter((o) => o.preco).length;
  const texto = `Comparei ${c.opcoes.length} opções${lidos === c.opcoes.length ? '' : lidos ? `, e li o preço de ${lidos} na loja` : ', mas não consegui ler o preço em nenhuma loja'}.${barata ? ` A mais barata agora é ${barata.nome}, por ${falarPreco(barata.preco!)}.` : ''}${fora ? ` Deixei ${fora === 1 ? 'uma' : fora} de fora, porque a página dela${fora === 1 ? '' : 's'} não apareceu em nada do que eu li.` : ''}`;
  const linhas = c.opcoes.map((o) => { const p = precoDito(o); return `- ${o.nome} (${lojaDe(o.url)}): ${p.valor}. ${p.nota}.`; });
  if (deLonge) {
    const comTudo = c.opcoes.map((o, i) => `${linhas[i]}${o.bom.length ? ` A favor: ${o.bom.join('; ')}.` : ''}${o.ruim.length ? ` Contra: ${o.ruim.join('; ')}.` : ''} ${o.url}`);
    return { texto: `${texto}\n${comTudo.join('\n')}`, paraIa: `${texto} Preços conferidos agora pelo aplicativo:\n${comTudo.join('\n')}\nA pessoa está longe do computador e só vê o que você escrever: mostre as opções com o preço e o endereço, e diga qual você recomenda e por quê. Use só estes preços e diga o que não deu para conferir. Você não compra nada.` };
  }
  return { texto, paraIa: `A comparação já está na tela da pessoa, com os pontos de cada opção, o endereço e o botão para avisar quando o preço baixar. Preços conferidos agora pelo aplicativo:\n${linhas.join('\n')}\nResponda em uma a três frases com a sua recomendação e o porquê, usando só estes preços. Não repita a lista. Diga o que não deu para conferir, se mudar a escolha. Você não compra nada.` };
}

/** O que veio do disco pode ter sido mexido. */
export function conferirComparacao(v: unknown): Comparacao | null {
  const c = Object(v) as Partial<Comparacao>, preco = (x: unknown): Preco | undefined => { const p = Object(x) as Partial<Preco>; return Number.isSafeInteger(p.centavos) && p.centavos! > 0 ? { centavos: p.centavos!, moeda: linha(p.moeda, 3) || 'BRL', certo: p.certo === true } : undefined; };
  const opcoes = (Array.isArray(c.opcoes) ? c.opcoes : []).slice(0, MAX_OPCOES).flatMap((x): OpcaoComparada[] => {
    const o = Object(x) as Partial<OpcaoComparada>, [base] = pedida(linha(o.nome, 90), linha(o.url, 2000), preco(o.dito), pontos(o.bom), pontos(o.ruim)), lido = preco(o.preco);
    return base && /^https?:\/\//.test(base.url) ? [{ ...base, disponivel: typeof o.disponivel === 'boolean' ? o.disponivel : null, ...(lido ? { preco: lido } : { sem: o.sem === 'abrir' || o.sem === 'outra' ? o.sem : 'preco' as const }) }] : [];
  });
  if (opcoes.length < MIN_OPCOES) return null;
  const escolha = linha(c.escolha, 90);
  return { titulo: linha(c.titulo, 90), quando: typeof c.quando === 'string' && !Number.isNaN(Date.parse(c.quando)) ? c.quando : '', opcoes, ...(opcoes.some((o) => o.nome === escolha) ? { escolha } : {}) };
}
