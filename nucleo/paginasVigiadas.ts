import { enderecosNoTexto, mesmoEndereco } from './internet';
import type { Pedido } from './intencoes';
import { normalizar } from './texto';

export const MAX_PAGINAS = 15;
/** Olhar demais incomoda o site e pode fazer ele fechar a porta. */
export const MENOR_ESPERA = 15;
const MAIOR_ESPERA = 7 * 24 * 60;
/** Um preço que muda entre duas leituras seguidas costuma ser erro de leitura, e não promoção. */
export const CONFERIR_EM = 3;
/** Com a espera dobrando a cada vez, dá uns três dias. Depois disso ele para e conta. */
export const FALHAS_ATE_PARAR = 8;
const MAX_LINHAS = 300;
const MAX_LINHA = 140;

/** `preco`: baixou de um valor, ou do que era. `voltar`: voltou ao estoque. `texto`: um texto apareceu ou sumiu. `mudar`: qualquer coisa nova. */
export const ESPERAS = ['preco', 'voltar', 'aparecer', 'sumir', 'mudar'] as const;
export type Espera = (typeof ESPERAS)[number];
export interface Preco { centavos: number; moeda: string; /** O site declara o preço para os buscadores. Sem isto, é o primeiro que aparece na página. */ certo: boolean }
export interface Leitura { titulo: string; texto: string; preco: Preco | null; disponivel: boolean | null }

export interface PaginaVigiada {
  id: string;
  nome: string;
  url: string;
  espera: Espera;
  /** Em centavos. Sem isto, qualquer queda vale. */
  limite?: number;
  /** O que precisa aparecer ou sumir. */
  texto?: string;
  /** De quantos em quantos minutos. */
  cada: number;
  criadaEm: string;
  proxima: string;
  olhadaEm?: string;
  preco?: Preco;
  linhas?: string[];
  /** Mudam a cada leitura, como um relógio ou um anúncio. */
  inquietas?: string[];
  /** A olhada anterior já viu o que a pessoa espera: falta confirmar. */
  quase?: true;
  falhas: number;
  motivo?: string;
  /** O menor preço que já virou aviso: o mesmo valor não é contado duas vezes. */
  avisado?: number;
  ultimoAviso?: { texto: string; quando: string };
  /** Não olha mais, mas fica na lista até a pessoa tirar. */
  parada?: 'cumprida' | 'erros';
}

const MOEDAS: Record<string, string> = { 'R$': 'BRL', 'US$': 'USD', $: 'USD', '€': 'EUR', '£': 'GBP' };
const SINAIS: Record<string, string> = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£' };

/** "1.299,90", "1,299.90", "1299.9" e "1.299" em centavos. */
export function lerValor(cru: string): number | null {
  const t = cru.replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  if (!/^\d/.test(t) || t.length > 15) return null;
  const corte = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const depois = corte < 0 ? 0 : t.length - corte - 1;
  const quebrado = depois === 1 || depois === 2;
  const inteiro = Number((quebrado ? t.slice(0, corte) : t).replace(/[.,]/g, '')), resto = quebrado ? Number(t.slice(corte + 1).padEnd(2, '0')) : 0;
  const centavos = inteiro * 100 + resto;
  return Number.isSafeInteger(centavos) && centavos > 0 ? centavos : null;
}

/** "R$ 1.299,90" */
export function falarPreco({ centavos, moeda }: Pick<Preco, 'centavos' | 'moeda'>): string {
  const inteiro = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+$)/g, '.'), resto = centavos % 100;
  return `${SINAIS[moeda] ?? moeda} ${inteiro}${resto ? `,${String(resto).padStart(2, '0')}` : ''}`;
}

type Solto = Record<string, unknown>;
const ehTipo = (o: Solto, re: RegExp): boolean => [o['@type']].flat().some((t) => typeof t === 'string' && re.test(t));
function* blocosDeclarados(html: string): Generator<string> {
  const abre = /<script\b[^>]{0,300}>/gi;
  for (let n = 0, m = abre.exec(html); m && n < 200; m = abre.exec(html), n++) {
    const fim = html.indexOf('</script', abre.lastIndex);
    if (fim < 0) return;
    if (/application\/ld\+json/i.test(m[0]) && fim - abre.lastIndex < 500_000) yield html.slice(abre.lastIndex, fim).trim();
    abre.lastIndex = fim;
  }
}
/** Procura o primeiro produto no que o site declara para os buscadores. Vem de fora: não passa de um tanto. */
function produtoDeclarado(html: string): { preco: Preco | null; disponivel: boolean | null } | null {
  let voltas = 0;
  const achar = (v: unknown, fundo: number): Solto | null => {
    if (fundo > 8 || ++voltas > 3000 || !v || typeof v !== 'object') return null;
    if (!Array.isArray(v) && ehTipo(v as Solto, /^(?:https?:\/\/schema\.org\/)?(?:Product|ProductGroup|Vehicle|Book)$/) && ((v as Solto).offers || (v as Solto).hasVariant)) return v as Solto;
    for (const x of Array.isArray(v) ? v : Object.values(v)) { const r = achar(x, fundo + 1); if (r) return r; }
    return null;
  };
  for (const cru of blocosDeclarados(html)) {
    let j: unknown;
    try { j = JSON.parse(cru); } catch { continue; }
    const produto = achar(j, 0);
    if (!produto) continue;
    const ofertas = [produto.offers ?? [produto.hasVariant].flat().map((x) => Object(x).offers as unknown)].flat(3).filter((o): o is Solto => Boolean(o) && typeof o === 'object').flatMap((o) => [o, ...[o.offers].flat().filter((x): x is Solto => Boolean(x) && typeof x === 'object')]);
    const precos = ofertas.flatMap((o) => {
      const cru = o.lowPrice ?? o.price ?? Object([o.priceSpecification].flat()[0]).price, centavos = typeof cru === 'number' ? Math.round(cru * 100) : typeof cru === 'string' ? lerValor(cru) : null;
      return centavos ? [{ centavos, moeda: typeof o.priceCurrency === 'string' ? o.priceCurrency.slice(0, 3).toUpperCase() : 'BRL', certo: true }] : [];
    });
    const estados = ofertas.flatMap((o) => (typeof o.availability === 'string' ? [/(?:InStock|LimitedAvailability|OnlineOnly|PreOrder|PreSale|InStoreOnly)$/i.test(o.availability)] : []));
    return { preco: precos.sort((a, b) => a.centavos - b.centavos)[0] ?? null, disponivel: estados.length ? estados.some(Boolean) : null };
  }
  return null;
}
function precoNasEtiquetas(html: string): Preco | null {
  // Junta antes as etiquetas que falam de preço: uma passada só na página.
  const tags = [...html.matchAll(/<[a-z]+\s[^<>]{0,600}>/gi)].map((m) => m[0]).filter((t) => /price/i.test(t)).slice(0, 100);
  const pegar = (nomes: string): string | undefined => {
    const tag = tags.find((t) => new RegExp(`(?:property|name|itemprop)\\s*=\\s*["'](?:${nomes})["']`, 'i').test(t));
    return tag && /\bcontent\s*=\s*["']([^"']{1,40})["']/i.exec(tag)?.[1];
  };
  const centavos = lerValor(pegar('(?:product|og):price:amount|price') ?? '');
  return centavos ? { centavos, moeda: (pegar('(?:product|og):price:currency|priceCurrency') ?? 'BRL').slice(0, 3).toUpperCase(), certo: true } : null;
}
/** A caixa de compra da Amazon, que não declara o preço para os buscadores. */
function precoDaCaixa(html: string): Preco | null {
  const m = /"displayPrice":"(R\$|US\$|€|£|\$)[^"]{0,20}","priceAmount":(\d{1,8}(?:\.\d{1,2})?)[,}]/.exec(html);
  const centavos = m ? Math.round(Number(m[2]) * 100) : 0;
  return m && centavos ? { centavos, moeda: MOEDAS[m[1]!]!, certo: true } : null;
}
/** O primeiro preço escrito na página, sem contar parcela, frete e o preço antigo. */
function precoNoTexto(texto: string): Preco | null {
  for (const m of texto.matchAll(/(R\$|US\$|€|£|\$)\s?(\d[\d.,]{0,14})/g)) {
    const antes = normalizar(texto.slice(Math.max(0, m.index - 24), m.index)), depois = normalizar(texto.slice(m.index + m[0].length, m.index + m[0].length + 24));
    if (/(?:\d ?x(?: de)?|parcelas? de|frete|economi\w+|desconto de|acima de|a partir de) ?$/.test(antes) || /^ ?(?:\/ ?mes|por mes|de (?:desconto|frete|cashback)|off\b)/.test(depois)) continue;
    // Garantia estendida e seguro aparecem antes do preço em algumas lojas.
    if (/\b(?:original|anterior|antes|era|cupom de):? ?$/.test(antes) || /\b(?:garantia|seguro|protecao)\b/.test(normalizar(texto.slice(Math.max(0, m.index - 90), m.index)))) continue;
    // "De R$ 500 por R$ 399": vale o segundo.
    if (/\bde:? ?$/.test(antes) && /^[^\n]{0,12}\bpor\b/.test(depois)) continue;
    // "-40% R$ 24,99 R$ 14,99": o da frente é o de antes do desconto.
    if (/- ?\d{1,2} ?%\s*$/.test(antes) && /^\s{0,4}(?:r\$|us\$|€|£|\$)\s?\d/.test(depois)) continue;
    const centavos = lerValor(m[2]!);
    if (centavos) return { centavos, moeda: MOEDAS[m[1]!]!, certo: false };
  }
  return null;
}

/** O que dá para saber da página, sem IA. */
export function lerParaVigiar(html: string, titulo: string, texto: string): Leitura {
  const declarado = produtoDeclarado(html);
  return { titulo, texto, preco: declarado?.preco ?? precoNasEtiquetas(html) ?? precoDaCaixa(html) ?? precoNoTexto(texto), disponivel: declarado?.disponivel ?? null };
}

const linhasDe = (texto: string): string[] => [...new Set(texto.split('\n').map((l) => l.replace(/\s+/g, ' ').replace(/^- /, '').trim().slice(0, MAX_LINHA)).filter((l) => l.length > 3))].slice(0, MAX_LINHAS);
/** Só os números mudaram: contador de visitas, hora, "há 5 minutos". */
const semNumeros = (l: string): string => normalizar(l).replace(/\d+/g, '#');
const tem = (texto: string, procura: string): boolean => normalizar(texto).replace(/\s+/g, ' ').includes(normalizar(procura).replace(/\s+/g, ' '));

/** Guarda o ponto de partida. `outra`: uma segunda leitura, para saber o que muda sozinho. */
export function comecar(p: PaginaVigiada, l: Leitura, outra?: Leitura): PaginaVigiada {
  const linhas = p.espera === 'mudar' ? linhasDe(l.texto) : undefined;
  const inquietas = linhas && outra ? [...new Set([...linhas.filter((x) => !linhasDe(outra.texto).includes(x)), ...linhasDe(outra.texto).filter((x) => !linhas.includes(x))].map(semNumeros))].slice(0, 60) : undefined;
  return { ...p, ...(l.preco ? { preco: l.preco } : {}), ...(linhas ? { linhas } : {}), ...(inquietas?.length ? { inquietas } : {}) };
}

export interface Olhada { pagina: PaginaVigiada; /** O que dizer. Nulo quando não há nada. */ aviso: { texto: string; certo: boolean } | null }
/** Com até 15% a mais, para não bater no site sempre na mesma hora nem em todos juntos. */
export const daquiA = (minutos: number, agora: Date, sorte = Math.random()): string => new Date(agora.getTime() + Math.round(minutos * (1 + sorte * 0.15) * 60_000)).toISOString();

/** Compara com a última olhada. Nada é avisado na primeira vez que aparece: uma segunda leitura confirma. */
export function comparar(p: PaginaVigiada, l: Leitura, agora: Date): Olhada {
  const { quase, motivo: _motivo, ...resto } = p;
  const base: PaginaVigiada = { ...resto, falhas: 0, olhadaEm: agora.toISOString(), proxima: daquiA(p.cada, agora) };
  const nada = (pagina = base): Olhada => ({ pagina, aviso: null });
  const avisar = (texto: string, mais: Partial<PaginaVigiada> = {}): Olhada => ({ pagina: { ...base, ...mais, ultimoAviso: { texto, quando: agora.toISOString() } }, aviso: { texto, certo: true } });
  const conferir = (): Olhada => nada({ ...base, quase: true, proxima: daquiA(CONFERIR_EM, agora) });
  if (p.espera === 'preco') {
    // Outra moeda é outra loja ou outro país: comparar os números não diria nada.
    if (!l.preco || (p.preco && p.preco.moeda !== l.preco.moeda)) return nada();
    const baixouMais = p.avisado === undefined || l.preco.centavos < p.avisado;
    const chegou = p.limite !== undefined ? l.preco.centavos <= p.limite : baixouMais && p.preco !== undefined && l.preco.centavos < p.preco.centavos;
    if (!chegou) return nada({ ...base, preco: l.preco });
    if (!quase) return conferir();
    const era = p.preco && p.preco.centavos > l.preco.centavos ? ` Antes era ${falarPreco(p.preco)}.` : '';
    return avisar(`${p.nome} está por ${falarPreco(l.preco)}.${era}${l.preco.certo ? '' : ' É o primeiro preço da página: confira antes de comprar.'}`, { preco: l.preco, avisado: l.preco.centavos, ...(p.limite !== undefined ? { parada: 'cumprida' as const } : {}) });
  }
  if (p.espera === 'mudar') {
    const agoraTem = linhasDe(l.texto), antes = new Set((p.linhas ?? []).map(semNumeros)), soltas = new Set(p.inquietas ?? []);
    const novas = agoraTem.filter((x) => !antes.has(semNumeros(x)) && !soltas.has(semNumeros(x)));
    const depois = new Set(agoraTem.map(semNumeros)), sumiram = (p.linhas ?? []).filter((x) => !depois.has(semNumeros(x)) && !soltas.has(semNumeros(x)));
    if (!novas.length && !sumiram.length) return nada({ ...base, linhas: agoraTem });
    if (!quase) return conferir();
    const mostra = (ls: string[]): string => ls.slice(0, 3).map((x) => `"${x}"`).join(', ') + (ls.length > 3 ? ` e mais ${ls.length - 3}` : '');
    return avisar(`${p.nome} mudou.${novas.length ? ` Entrou: ${mostra(novas)}.` : ''}${sumiram.length ? ` Saiu: ${mostra(sumiram)}.` : ''}`, { linhas: agoraTem });
  }
  const chegou = p.espera === 'voltar' ? l.disponivel === true : p.espera === 'aparecer' ? tem(l.texto, p.texto ?? '') : !tem(l.texto, p.texto ?? '');
  // Uma página quase vazia é um erro do site, e não o texto que sumiu.
  if (!chegou || (p.espera === 'sumir' && l.texto.length < 200)) return nada();
  if (!quase) return conferir();
  return avisar(p.espera === 'voltar' ? `${p.nome} voltou ao estoque${l.preco ? `, por ${falarPreco(l.preco)}` : ''}.` : p.espera === 'aparecer' ? `"${p.texto}" apareceu em ${p.nome}.` : `"${p.texto}" não está mais em ${p.nome}.`, { parada: 'cumprida' });
}

/** Não deu para ler. Espera cada vez mais, e depois de muitas para e avisa. */
export function falhou(p: PaginaVigiada, motivo: string, agora: Date): Olhada {
  const falhas = p.falhas + 1, cansou = falhas >= FALHAS_ATE_PARAR, pagina: PaginaVigiada = { ...p, falhas, motivo, proxima: daquiA(Math.min(24 * 60, p.cada * 2 ** Math.min(falhas - 1, 5)), agora), ...(cansou ? { parada: 'erros' as const } : {}) };
  return { pagina, aviso: cansou ? { certo: false, texto: `Tentei ler ${p.nome} ${falhas} vezes e não consegui, então parei de olhar. ${motivo}` } : null };
}

export const esperaDita = (p: Pick<PaginaVigiada, 'espera' | 'limite' | 'texto' | 'preco'>): string => p.espera === 'preco' ? (p.limite !== undefined ? `quando chegar a ${falarPreco({ centavos: p.limite, moeda: p.preco?.moeda ?? 'BRL' })} ou menos` : 'quando o preço baixar') : p.espera === 'voltar' ? 'quando voltar ao estoque' : p.espera === 'aparecer' ? `quando aparecer "${p.texto}"` : p.espera === 'sumir' ? `quando sair "${p.texto}"` : 'quando mudar';
export const cadaDito = (m: number): string => (m === 60 ? 'de hora em hora' : m === 1440 ? 'uma vez por dia' : m % 1440 === 0 ? `a cada ${m / 1440} dias` : m % 60 === 0 ? `a cada ${m / 60} horas` : `a cada ${m} minutos`);
export const esperaValida = (m: number): number => Math.min(MAIOR_ESPERA, Math.max(MENOR_ESPERA, Math.round(m) || 60));

/** "me avisa quando kabum.com.br/produto/1 baixar de 300 reais", com o endereço na frase. Sem ele, é a IA que procura. */
export function interpretarPaginaVigiada(texto: string): Pedido | null {
  const [url, outro] = enderecosNoTexto(texto);
  if (!url || outro || !mesmoEndereco(url)) return null;
  const n = normalizar(texto.replace(url, ' PAGINA ')).replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
  if (!/^(?:por favor,? )?(?:(?:me )?avis[ae](?: me)? |fi(?:ca|que) de olho |vigi[ae] |monitor[ae] )/.test(n)) return null;
  const vigiar = (args: Record<string, unknown>): Pedido => ({ acao: 'vigiar_pagina', args: { url, ...args } });
  const valor = /\b(?:baix\w+|cair?|caindo|cheg\w+|fic\w+|custar|estiver|menos)\b.{0,24}?(?:de|a|por|para|pra|abaixo de|menos de|menos que)? ?(?:r\$ ?)?(\d[\d.,]*)(?: ?(mil))?(?: reais| conto)?$/.exec(n);
  if (valor) { const v = lerValor(valor[1]!); return v ? vigiar({ espera: 'preco', limite: (v / 100) * (valor[2] ? 1000 : 1) }) : null; }
  if (/\b(?:voltar|volta|chegar)\b.{0,12}\bestoque\b|\b(?:estiver|ficar|tiver) (?:disponivel|em estoque)\b|\brepor\w*\b/.test(n)) return vigiar({ espera: 'voltar' });
  if (/\b(?:preco|valor)\b.{0,20}\b(?:baix\w+|cair?)\b|\bbaixar (?:de|o) preco\b|\bpagina (?:baixar|cair)$|\bentrar em promocao\b/.test(n)) return vigiar({ espera: 'preco' });
  const aspas = /["“']([^"”']{2,120})["”']/.exec(texto.replace(url, ''));
  if (aspas) return vigiar({ espera: /\b(?:sumir|sair|desaparecer)\b/.test(n) ? 'sumir' : 'aparecer', texto: aspas[1]! });
  return /\b(?:mud\w+|atualiz\w+|novidade|algo novo|coisa nova)\b/.test(n) || /^(?:fi(?:ca|que) de olho (?:n[ao] |em )?|vigi[ae] |monitor[ae] )(?:(?:essa|esta|esse|este|a|o) )?(?:pagina |site |link )*pagina$/.test(n) ? vigiar({ espera: 'mudar' }) : null;
}

/** Aceita só o que tem a forma certa, porque o arquivo pode ter sido mexido à mão. */
export function paginasDoDisco(v: unknown): PaginaVigiada[] {
  if (!Array.isArray(v)) return [];
  const frase = (x: unknown, max: number): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
  const frases = (x: unknown, max: number): string[] => (Array.isArray(x) ? x.map((l) => frase(l, MAX_LINHA)).filter(Boolean).slice(0, max) : []);
  const data = (x: unknown): string | undefined => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : undefined);
  const dinheiro = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0;
  return v.flatMap((cru: unknown): PaginaVigiada[] => {
    const p = Object(cru) as Partial<PaginaVigiada>, id = frase(p.id, 40), nome = frase(p.nome, 80), url = frase(p.url, 2000), texto = frase(p.texto, 120);
    if (!id || !nome || !/^https?:\/\//.test(url) || !ESPERAS.includes(p.espera!) || ((p.espera === 'aparecer' || p.espera === 'sumir') && !texto)) return [];
    const preco = Object(p.preco) as Partial<Preco>, linhas = frases(p.linhas, MAX_LINHAS), inquietas = frases(p.inquietas, 60), olhadaEm = data(p.olhadaEm), aviso = Object(p.ultimoAviso) as Partial<{ texto: string; quando: string }>, motivo = frase(p.motivo, 200);
    return [{
      id, nome, url, espera: p.espera!, cada: esperaValida(Number(p.cada)), criadaEm: data(p.criadaEm) ?? new Date(0).toISOString(), proxima: data(p.proxima) ?? new Date(0).toISOString(), falhas: Number.isInteger(p.falhas) ? Math.max(0, p.falhas!) : 0,
      ...(dinheiro(p.limite) ? { limite: p.limite } : {}), ...(texto ? { texto } : {}), ...(olhadaEm ? { olhadaEm } : {}), ...(motivo ? { motivo } : {}), ...(p.quase ? { quase: true as const } : {}),
      ...(dinheiro(p.avisado) ? { avisado: p.avisado } : {}), ...(p.parada === 'cumprida' || p.parada === 'erros' ? { parada: p.parada } : {}), ...(frase(aviso.texto, 600) && data(aviso.quando) ? { ultimoAviso: { texto: frase(aviso.texto, 600), quando: aviso.quando! } } : {}),
      ...(dinheiro(preco.centavos) ? { preco: { centavos: preco.centavos, moeda: frase(preco.moeda, 3) || 'BRL', certo: preco.certo === true } } : {}), ...(linhas.length ? { linhas } : {}), ...(inquietas.length ? { inquietas } : {}),
    }];
  }).slice(0, MAX_PAGINAS);
}
