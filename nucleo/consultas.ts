import { lerPeriodo, PERIODO_DITO } from './datas';
import { normalizar } from './texto';

/** As moedas que ele entende pelo nome. O código é o do serviço de cotação. */
const MOEDAS: Array<{ codigo: string; um: string; varios: string; dito: string }> = [
  { codigo: 'BRL', um: 'real', varios: 'reais', dito: 'real|reais|brl' },
  { codigo: 'USD', um: 'dólar', varios: 'dólares', dito: 'dolar(?:es)?(?: americanos?)?|usd|dol' },
  { codigo: 'EUR', um: 'euro', varios: 'euros', dito: 'euros?|eur' },
  { codigo: 'GBP', um: 'libra', varios: 'libras', dito: 'libras?(?: esterlinas?)?|gbp' },
  { codigo: 'ARS', um: 'peso argentino', varios: 'pesos argentinos', dito: 'pesos?(?: argentinos?)?|ars' },
  { codigo: 'JPY', um: 'iene', varios: 'ienes', dito: 'ienes?|jpy' },
  { codigo: 'CNY', um: 'yuan', varios: 'yuans', dito: 'yuans?|cny' },
  { codigo: 'CHF', um: 'franco suíço', varios: 'francos suíços', dito: 'francos?(?: suicos?)?|chf' },
  { codigo: 'CAD', um: 'dólar canadense', varios: 'dólares canadenses', dito: 'dolar(?:es)? canadenses?|cad' },
  { codigo: 'AUD', um: 'dólar australiano', varios: 'dólares australianos', dito: 'dolar(?:es)? australianos?|aud' },
  { codigo: 'BTC', um: 'bitcoin', varios: 'bitcoins', dito: 'bitcoins?|btc' },
  { codigo: 'ETH', um: 'ethereum', varios: 'ethereums', dito: 'ethereums?|ether|eth' },
];
export type Moeda = (typeof MOEDAS)[number];
/** O nome mais comprido primeiro: "dólar canadense" não é o dólar. */
const DITAS = MOEDAS.map((m) => m.dito).sort((a, b) => b.length - a.length).join('|');

export const acharMoeda = (dito: string): Moeda | null => {
  const n = normalizar(dito).trim().replace(/^(?:o|a|em|de|do|da) /, '');
  return MOEDAS.find((m) => new RegExp(`^(?:${m.dito})$`).test(n)) ?? null;
};

/** "1.500,50", "1500.50", "2 mil" e "1,5 milhão". Nulo se não for um número maior que zero. */
export function lerValor(dito: string): number | null {
  const m = /^\s*(?:r\$|us\$|\$|€|£)?\s*(\d[\d.,]*)\s*(mil(?:h(?:ao|oes))?)?\s*$/.exec(normalizar(dito));
  if (!m) return null;
  let cru = m[1]!.replace(/[.,]$/, '');
  if (/,\d+$/.test(cru)) cru = cru.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:\.\d{3})+$/.test(cru)) cru = cru.replace(/\./g, '');
  const valor = Number(cru) * (m[2] === 'mil' ? 1000 : m[2] ? 1_000_000 : 1);
  return Number.isFinite(valor) && valor > 0 && valor <= 1e12 ? valor : null;
}

const casas = (v: number) => (v >= 0.1 ? 2 : v >= 0.001 ? 4 : 8);
export const emMoeda = (valor: number, m: Moeda): string => {
  const numero = valor.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(valor) ? 0 : 2, maximumFractionDigits: casas(valor) });
  return m.codigo === 'BRL' ? `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: casas(valor) })}` : `${numero} ${valor === 1 ? m.um : m.varios}`;
};

const CEU: Array<[number[], string]> = [
  [[0], 'céu limpo'], [[1, 2], 'poucas nuvens'], [[3], 'nublado'], [[45, 48], 'neblina'], [[51, 53, 55, 56, 57], 'garoa'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'chuva'], [[71, 73, 75, 77, 85, 86], 'neve'], [[95, 96, 99], 'tempestade'],
];
export const ceu = (codigo: unknown): string => CEU.find(([codigos]) => codigos.includes(Number(codigo)))?.[1] ?? 'tempo indefinido';

const UFS: Record<string, string> = {
  ac: 'acre', al: 'alagoas', ap: 'amapa', am: 'amazonas', ba: 'bahia', ce: 'ceara', df: 'distrito federal', es: 'espirito santo', go: 'goias', ma: 'maranhao', mt: 'mato grosso', ms: 'mato grosso do sul', mg: 'minas gerais',
  pa: 'para', pb: 'paraiba', pr: 'parana', pe: 'pernambuco', pi: 'piaui', rj: 'rio de janeiro', rn: 'rio grande do norte', rs: 'rio grande do sul', ro: 'rondonia', rr: 'roraima', sc: 'santa catarina', sp: 'sao paulo', se: 'sergipe', to: 'tocantins',
};
export interface Lugar { nome: string; regiao: string; pais: string; codigoDoPais: string; latitude: number; longitude: number; gente: number }

/** "Toledo, PR" ou "Toledo, Espanha" em cidade e região. */
export function lerCidade(dita: string): { cidade: string; onde: string } {
  const m = /^(.+?)(?:\s*[,/(]\s*|\s+-\s+)([^,()]+)\)?/.exec(dita.trim()) ?? /^(.{3,}?)\s+([A-Z]{2})$/.exec(dita.trim());
  if (!m) return { cidade: dita.trim(), onde: '' };
  const onde = normalizar(m[2]!).trim();
  return { cidade: m[1]!.trim(), onde: UFS[onde] ?? onde };
}

/** Há muitas cidades com o mesmo nome. Sem a pessoa dizer onde, uma cidade média do Brasil vem antes de uma de fora. */
export function escolherLugar(lugares: Lugar[], cidade: string, onde: string): Lugar | null {
  if (onde) return lugares.find((l) => [l.regiao, l.pais, l.codigoDoPais].some((x) => normalizar(x) === onde)) ?? null;
  const n = normalizar(cidade);
  return lugares.find((l) => l.codigoDoPais === 'BR' && l.gente >= 50_000 && normalizar(l.nome) === n) ?? lugares[0] ?? null;
}

/** A cidade que a pessoa contou para ele: "moro em Curitiba". */
export function cidadeDosFatos(fatos: ReadonlyArray<{ texto: string }>): string | null {
  for (const { texto } of [...fatos].reverse()) {
    const m = /\b(?:moro|mora|vivo|vive|minha cidade (?:é|e)|cidade (?:dele|dela|do usuário|da pessoa) é)(?: (?:em|na|no))? ((?:\p{Lu}[\p{L}'-]*)(?: (?:(?:d[aeo]s?|e) )?\p{Lu}[\p{L}'-]*)*(?:\s*[,/-]\s*[A-Z]{2}\b)?)/u.exec(texto);
    if (m) return m[1]!;
  }
  return null;
}

type Consulta = { acao: 'previsao_do_tempo'; args: { cidade?: string; quando?: string } } | { acao: 'cotacao'; args: { de: string; para?: string; valor?: string } };

const DO_TEMPO = /^(?:(?:e|ei|me (?:diz|fala)|sera que|sabe se|ve se) )*(?:(?:(?:vai|deve|pode) (?:chover|nevar|fazer (?:muito )?(?:frio|calor|sol)|esfriar|esquentar)|tem (?:previsao|chance) de chuva)|(?:como|qual)(?: (?:ta|esta|e|vai (?:estar|ficar|ser)|fica))? (?:o |a )?(?:clima|tempo|previsao(?: do tempo)?|temperatura)|(?:previsao do tempo|clima|(?:quantos graus|que temperatura)(?: (?:ta|esta|faz|vai (?:fazer|estar)))?))(?= |$)/;
const QUANDO = new RegExp(`^ ?(${PERIODO_DITO}|agora|neste momento|aqui|la fora|ai fora)(?= |$)`);
const FIM_DA_CIDADE = new RegExp(` (?:${PERIODO_DITO}|agora)$`);

/** Previsão e cotação saem sem IA. O que sobrar da frase precisa ser só cidade e dia: "qual a temperatura da placa de vídeo" é outra coisa. */
export function interpretarConsulta(texto: string): Consulta | null {
  const original = texto.normalize('NFC').replace(/[?!.\s]+$/, '');
  const n = normalizar(original);
  const tempo = DO_TEMPO.exec(n);
  if (tempo) {
    let i = tempo[0].length;
    let cidade: string | undefined;
    let quando: string | undefined;
    while (i < n.length) {
      const resto = n.slice(i);
      const q = QUANDO.exec(resto);
      if (q) {
        if (lerPeriodo(q[1]!, new Date())) quando = original.slice(i, i + q[0].length).trim();
        i += q[0].length;
        continue;
      }
      const c = !cidade && /^ (?:em|no|na|para|pra|de|do|da) (?=\S)/.exec(resto);
      // "Da placa de vídeo" não é cidade. Com "em", quase sempre é.
      if (!c || (/^ d/.test(c[0]) && !/\b(?:clima|previsao)\b/.test(tempo[0]))) return null;
      const fim = FIM_DA_CIDADE.exec(resto);
      const ate = fim ? fim.index : resto.length;
      const nome = original.slice(i + c[0].length, i + ate).trim();
      if (!nome || nome.length > 60 || /\d|\b(?:e|que|quando|se|jogo|filme|pc|computador|serie|minecraft)\b/.test(normalizar(nome))) return null;
      if (!/^(?:casa|minha cidade|aqui)$/.test(normalizar(nome))) cidade = nome;
      i += ate;
    }
    return { acao: 'previsao_do_tempo', args: { ...(cidade ? { cidade } : {}), ...(quando ? { quando } : {}) } };
  }
  const HOJE = '(?: (?:hoje|agora|neste momento))?';
  const preco = new RegExp(`^(?:e )?(?:(?:(?:quanto|por quanto|como) (?:que )?(?:ta|esta|custa|vale|e)|quanto|qual (?:e )?(?:a |o )?(?:cotacao|valor|preco)|(?:a )?cotacao|(?:o )?(?:valor|preco)) (?:(?:o|a|do|da|de) )?)(${DITAS})${HOJE}$`).exec(n);
  if (preco) return acharMoeda(preco[1]!)?.codigo === 'BRL' ? null : { acao: 'cotacao', args: { de: preco[1]! } };
  const conta = new RegExp(`^(?:e )?(?:quanto (?:e|da|sao|dao|vale|valem|fica|ficam)|convert[ae]|transform[ae]) (?:(?:r\\$|us\\$|\\$) ?)?(\\d[\\d.,]*(?: mil(?:h(?:ao|oes))?)?) (?:de )?(${DITAS})(?: (?:em|para|pra) (${DITAS}))?${HOJE}$`).exec(n);
  if (conta) {
    if (acharMoeda(conta[2]!)?.codigo === (conta[3] ? acharMoeda(conta[3])?.codigo : 'BRL')) return null;
    return { acao: 'cotacao', args: { valor: conta[1]!, de: conta[2]!, ...(conta[3] ? { para: conta[3] } : {}) } };
  }
  return null;
}
