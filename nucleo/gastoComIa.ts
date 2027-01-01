import { CATALOGO, provedorPorId } from './provedores/catalogo';
import { ErroProvedor, type Provedor, type Uso } from './provedores/tipos';
import { diaLocal } from './rotinas';
import { limparPontas, normalizar, semGentileza } from './texto';
import { arredondar } from './usoDaConversa';

/** Em dólar, por milhão de tokens. `lido` e `guardado` são o pedaço do pedido que a IA já tinha na memória dela. */
export interface Preco { entrada: number; saida: number; lido?: number; guardado?: number }
export interface ConfigGasto {
  /** Dólares por mês. Zero: sem teto. */
  teto: number;
  /** No teto, também não respondo à pessoa com IA cobrada por uso. Desligado, só param os trabalhos que ele começa sozinho. */
  travar: boolean;
  /** Provedores em que a chave da pessoa não cobra. */
  gratis: string[];
  /** Preços que a pessoa escreveu, por `provedor/modelo`. */
  precos: Record<string, Pick<Preco, 'entrada' | 'saida'>>;
}
export const GASTO: Readonly<ConfigGasto> = { teto: 0, travar: false, gratis: [], precos: {} };
export const TETO_MAXIMO = 10_000;
const MAX_PRECOS = 40;
const PRECO_MAXIMO = 10_000;

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const contagem = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const podeCobrar = (id: string): boolean => { const c = provedorPorId(id)?.cobranca; return c === 'pago' || c === 'depende'; };
const centavos = (v: number): number => Math.round(v * 100) / 100;

export function gastoDoDisco(v: unknown, atual: ConfigGasto): ConfigGasto {
  const g = objeto(v);
  return {
    teto: typeof g.teto === 'number' && g.teto >= 0 && g.teto <= TETO_MAXIMO ? centavos(g.teto) : atual.teto,
    travar: typeof g.travar === 'boolean' ? g.travar : atual.travar,
    gratis: Array.isArray(g.gratis) ? [...new Set(g.gratis.filter((x): x is string => typeof x === 'string' && podeCobrar(x)))] : atual.gratis,
    precos: g.precos === undefined ? atual.precos : Object.fromEntries(Object.entries(objeto(g.precos)).flatMap(([k, x]) => {
      const p = objeto(x), vale = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= PRECO_MAXIMO;
      return k.length <= 160 && podeCobrar(k.split('/')[0]!) && vale(p.entrada) && vale(p.saida) ? [[k, { entrada: p.entrada, saida: p.saida }] as const] : [];
    }).slice(-MAX_PRECOS)),
  };
}

// ---------------------------------------------------------------- preços

/** A lista pública do OpenRouter, com o preço de tabela de quem faz cada modelo. A consulta não leva nada da pessoa. */
export const LISTA_DE_PRECOS = 'https://openrouter.ai/api/v1/models';
/** De quem é o modelo na lista. Groq, NVIDIA e roteadores cobram o preço deles, que não está lá. */
const DE_QUEM: Readonly<Record<string, string>> = { anthropic: 'anthropic', openai: 'openai', gemini: 'google', deepseek: 'deepseek', mistral: 'mistralai', xai: 'x-ai', openrouter: '', codex: 'openai' };
const FEITORES = new Set(Object.values(DE_QUEM).filter(Boolean));
const igualar = (modelo: string): string => modelo.toLowerCase().replace(/(^|\/)models\//, '$1').replace(/[._]/g, '-').replace(/-latest$/, '');
const semData = (modelo: string): string => modelo.replace(/-(?:\d{4}-\d{2}-\d{2}|\d{4,8})$/, '');

export type Tabela = Record<string, Preco>;
/** Nulo quando a resposta não é a lista. */
export function lerPrecos(json: unknown): Tabela | null {
  const dados = objeto(json).data;
  if (!Array.isArray(dados)) return null;
  const t: Tabela = {};
  for (const m of dados.slice(0, 5000)) {
    const { id, pricing } = objeto(m), [quem, nome] = typeof id === 'string' ? id.split('/') : [];
    // Depois dos dois pontos vem outro jeito de pedir, como em lote, com outro preço.
    if (!quem || !nome || !FEITORES.has(quem) || nome.includes(':')) continue;
    const p = objeto(pricing), por = (k: string): number | undefined => { const n = typeof p[k] === 'string' || typeof p[k] === 'number' ? Number(p[k]) * 1e6 : NaN; return n >= 0 && n <= PRECO_MAXIMO ? Math.round(n * 1e6) / 1e6 : undefined; };
    const entrada = por('prompt'), saida = por('completion'), lido = por('input_cache_read'), guardado = por('input_cache_write');
    if (entrada === undefined || saida === undefined) continue;
    t[`${quem}/${igualar(nome)}`] ??= { entrada, saida, ...(lido === undefined ? {} : { lido }), ...(guardado === undefined ? {} : { guardado }) };
  }
  return Object.keys(t).length ? t : null;
}

export function precoDe(provedor: string, modelo: string, cfg: ConfigGasto, t: Tabela): { preco: Preco; dito?: true } | null {
  const meu = cfg.precos[`${provedor}/${modelo}`];
  if (meu) return { preco: meu, dito: true };
  const quem = DE_QUEM[provedor];
  if (quem === undefined || !modelo) return null;
  const certo = igualar(quem ? `${quem}/${modelo}` : modelo);
  if (t[certo]) return { preco: t[certo] };
  const parecido = Object.keys(t).find((k) => semData(k) === semData(certo));
  return parecido ? { preco: t[parecido]! } : null;
}

export function quantoCusta(u: Pick<Uso, 'entrada' | 'saida' | 'lido' | 'guardado'>, p: Preco): number {
  const lido = Math.min(u.lido ?? 0, u.entrada), guardado = Math.min(u.guardado ?? 0, u.entrada - lido);
  return ((u.entrada - lido - guardado) * p.entrada + lido * (p.lido ?? p.entrada) + guardado * (p.guardado ?? p.entrada) + u.saida * p.saida) / 1e6;
}

// ---------------------------------------------------------------- a conta

interface Linha { dia: string; provedor: string; modelo: string; pedidos: number; entrada: number; saida: number; lido: number; guardado: number; /** O que o próprio provedor disse que cobrou. */ cobrado?: number }

/** `cobrado`: o provedor disse o valor. `estimado`: conta minha, pelo preço de tabela. `assinatura`: não cobra por uso, e o valor é quanto sairia na API. */
export type JeitoDoGasto = 'cobrado' | 'estimado' | 'assinatura' | 'gratis' | 'local' | 'sem-preco';
export interface GastoDaIa { provedor: string; modelo: string; jeito: JeitoDoGasto; usd: number; pedidos: number; entrada: number; saida: number }
export interface ResumoDoGasto {
  /** "2027-01" */
  mes: string;
  total: number;
  passado: number;
  /** Um valor por dia, do dia 1 até hoje. */
  dias: number[];
  ias: GastoDaIa[];
  /** O primeiro dia contado, quando a conta começou no meio deste mês. */
  desde?: string;
}

const GUARDA_DIAS = 62;
const GUARDA_MESES = 13;
const mesDe = (d: Date): string => diaLocal(d).slice(0, 7);
const mesAntes = (d: Date, n: number): string => mesDe(new Date(d.getFullYear(), d.getMonth() - n, 1));
const ALTO = 0.8;
const VALE_MS = 24 * 3_600_000;
const TENTA_DE_NOVO_MS = 3_600_000;

export interface PartesDaConta {
  config(): ConfigGasto;
  nome(id: string): string;
  mudou(): void;
  /** `fim`: chegou no teto. */
  avisar(texto: string, fim: boolean): void;
  buscar(url: string, sinal: AbortSignal): Promise<Response>;
  agora?(): Date;
}

/** Quanto cada IA usou e custou. Só números: nunca o pedido nem a resposta. */
export class ContaDasIas {
  private linhas: Linha[] = [];
  private tabela: Tabela = {};
  private tabelaEm = 0;
  private tentou = 0;
  private buscando: Promise<void> | null = null;
  private avisado = { mes: '', nivel: 0 };

  constructor(private readonly o: PartesDaConta) {}
  private agora(): Date { return this.o.agora?.() ?? new Date(); }

  abrir(texto: string): void {
    try {
      const d = objeto(JSON.parse(texto)), a = objeto(d.avisado);
      this.linhas = (Array.isArray(d.linhas) ? d.linhas : []).map(objeto).flatMap((l): Linha[] => (typeof l.dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.dia) && typeof l.provedor === 'string' && provedorPorId(l.provedor) && typeof l.modelo === 'string'
        ? [{ dia: l.dia, provedor: l.provedor, modelo: l.modelo.slice(0, 160), pedidos: contagem(l.pedidos), entrada: contagem(l.entrada), saida: contagem(l.saida), lido: contagem(l.lido), guardado: contagem(l.guardado), ...(typeof l.cobrado === 'number' ? { cobrado: contagem(l.cobrado) } : {}) }] : []));
      this.tabela = Object.fromEntries(Object.entries(objeto(d.tabela)).flatMap(([k, v]) => { const p = objeto(v); return typeof p.entrada === 'number' && typeof p.saida === 'number' ? [[k, p as unknown as Preco] as const] : []; }));
      this.tabelaEm = Object.keys(this.tabela).length ? contagem(d.tabelaEm) : 0;
      if (typeof a.mes === 'string' && typeof a.nivel === 'number') this.avisado = { mes: a.mes, nivel: a.nivel };
    } catch { /* ainda não existe, ou estragou: começa de novo */ }
  }
  paraGuardar(): string { return JSON.stringify({ linhas: this.linhas, tabela: this.tabela, tabelaEm: this.tabelaEm, avisado: this.avisado }); }

  /** O mesmo provedor, contando cada ida à IA. */
  envolver(p: Provedor, modelo: string): Provedor {
    const passo = p.passo.bind(p);
    p.passo = async (x) => {
      const nao = this.trava(p.id);
      if (nao) throw new ErroProvedor('credito', nao);
      const r = await passo(x);
      if (r.uso) this.anotar(p.id, modelo, r.uso);
      return r;
    };
    return p;
  }

  anotar(provedor: string, modelo: string, u: Uso): void {
    if (!provedorPorId(provedor) || u.entrada + u.saida <= 0) return;
    const agora = this.agora(), dia = diaLocal(agora);
    let l = this.linhas.find((x) => x.dia === dia && x.provedor === provedor && x.modelo === modelo);
    if (!l) { this.juntarAntigas(agora); this.linhas.push(l = { dia, provedor, modelo, pedidos: 0, entrada: 0, saida: 0, lido: 0, guardado: 0 }); }
    l.pedidos++; l.entrada += u.entrada; l.saida += u.saida; l.lido += u.lido ?? 0; l.guardado += u.guardado ?? 0;
    if (u.custoUsd !== undefined) l.cobrado = (l.cobrado ?? 0) + u.custoUsd;
    void this.verPrecos();
    this.conferirTeto();
    this.o.mudou();
  }

  /** O dia a dia só interessa nos últimos dois meses. Antes disso fica um total por mês. */
  private juntarAntigas(agora: Date): void {
    const corte = diaLocal(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - GUARDA_DIAS)), fim = mesAntes(agora, GUARDA_MESES);
    const novas = new Map<string, Linha>();
    for (const l of this.linhas) {
      if (l.dia.slice(0, 7) < fim) continue;
      const dia = l.dia < corte ? `${l.dia.slice(0, 7)}-01` : l.dia, k = `${dia} ${l.provedor} ${l.modelo}`, ja = novas.get(k);
      if (!ja) { novas.set(k, { ...l, dia }); continue; }
      for (const c of ['pedidos', 'entrada', 'saida', 'lido', 'guardado'] as const) ja[c] += l[c];
      if (l.cobrado !== undefined) ja.cobrado = (ja.cobrado ?? 0) + l.cobrado;
    }
    this.linhas = [...novas.values()];
  }

  /** Busca os preços de tabela uma vez por dia, só quando há o que calcular com eles. */
  async verPrecos(): Promise<void> {
    const agora = +this.agora();
    if (this.buscando) return this.buscando;
    if (agora - this.tabelaEm < VALE_MS || agora - this.tentou < TENTA_DE_NOVO_MS || !this.linhas.some((l) => l.cobrado === undefined && l.provedor in DE_QUEM && l.modelo)) return;
    this.tentou = agora;
    this.buscando = (async () => {
      try {
        const r = await this.o.buscar(LISTA_DE_PRECOS, AbortSignal.timeout(20_000));
        const t = r.ok ? lerPrecos(await r.json()) : null;
        if (!t) return;
        this.tabela = t; this.tabelaEm = agora;
        this.conferirTeto();
        this.o.mudou();
      } catch { /* sem internet: fica a tabela de antes */ } finally { this.buscando = null; }
    })();
    return this.buscando;
  }

  private daLinha(l: Linha, cfg: ConfigGasto): { jeito: JeitoDoGasto; usd: number } {
    const cobranca = provedorPorId(l.provedor)?.cobranca, preco = precoDe(l.provedor, l.modelo, cfg, this.tabela);
    if (cobranca === 'local') return { jeito: 'local', usd: 0 };
    if (cobranca === 'assinatura') return { jeito: 'assinatura', usd: l.cobrado ?? (preco ? quantoCusta(l, preco.preco) : 0) };
    if (cfg.gratis.includes(l.provedor)) return { jeito: 'gratis', usd: 0 };
    if (l.cobrado !== undefined) return { jeito: 'cobrado', usd: l.cobrado };
    return preco ? { jeito: 'estimado', usd: quantoCusta(l, preco.preco) } : { jeito: 'sem-preco', usd: 0 };
  }

  resumo(): ResumoDoGasto {
    const agora = this.agora(), cfg = this.o.config(), mes = mesDe(agora), passado = mesAntes(agora, 1);
    const ias = new Map<string, GastoDaIa>(), dias = Array.from({ length: agora.getDate() }, () => 0);
    let total = 0, antes = 0, primeiro = '';
    for (const l of this.linhas) {
      const m = l.dia.slice(0, 7), { jeito, usd } = this.daLinha(l, cfg), vale = jeito === 'cobrado' || jeito === 'estimado' ? usd : 0;
      if (!primeiro || l.dia < primeiro) primeiro = l.dia;
      if (m === passado) antes += vale;
      if (m !== mes) continue;
      total += vale;
      const i = Number(l.dia.slice(8)) - 1;
      if (i < dias.length) dias[i]! += vale;
      const k = `${l.provedor} ${l.modelo}`, ja = ias.get(k);
      if (!ja) ias.set(k, { provedor: l.provedor, modelo: l.modelo, jeito, usd, pedidos: l.pedidos, entrada: l.entrada, saida: l.saida });
      else { ja.usd += usd; ja.pedidos += l.pedidos; ja.entrada += l.entrada; ja.saida += l.saida; }
    }
    const pesa = (x: GastoDaIa): number => (x.jeito === 'cobrado' || x.jeito === 'estimado' ? 1e9 + x.usd : 0);
    return { mes, total, passado: antes, dias, ias: [...ias.values()].sort((a, b) => pesa(b) - pesa(a) || b.entrada + b.saida - a.entrada - a.saida), ...(primeiro.slice(0, 7) === mes && !primeiro.endsWith('-01') ? { desde: primeiro } : {}) };
  }

  /** Esta IA cobra por uso? Onde depende da conta, só conta como paga a que já custou algo neste mês. */
  private cobra(id: string, r: ResumoDoGasto): boolean {
    return podeCobrar(id) && !this.o.config().gratis.includes(id) && (provedorPorId(id)!.cobranca === 'pago' || r.ias.some((x) => x.provedor === id && x.usd > 0));
  }

  /** O mês já chegou no teto, e esta IA é das que cobram. */
  noTeto(id: string): { texto: string; volta: string } | null {
    const { teto } = this.o.config();
    if (!teto) return null;
    const r = this.resumo(), agora = this.agora();
    if (r.total < teto || !this.cobra(id, r)) return null;
    return { texto: `Cheguei no teto de ${emDolar(teto)} com IA neste mês.`, volta: new Date(agora.getFullYear(), agora.getMonth() + 1, 1).toISOString() };
  }
  private trava(id: string): string | null { return this.o.config().travar && this.noTeto(id) ? `O teto de ${emDolar(this.o.config().teto)} por mês com IA já foi usado, e você pediu para parar nele. Escolha uma IA que não cobra por uso, ou mude o teto em Configurações, Cérebro` : null; }

  /** Uma vez perto do teto e uma vez nele. Mudar o teto começa de novo. */
  conferirTeto(): void {
    const { teto, travar } = this.o.config(), agora = this.agora(), mes = mesDe(agora);
    const parte = teto ? this.resumo().total / teto : 0, nivel = parte >= 1 ? 2 : parte >= ALTO ? 1 : 0;
    if (this.avisado.mes !== mes || nivel < this.avisado.nivel) this.avisado = { mes, nivel: Math.min(nivel, this.avisado.mes === mes ? this.avisado.nivel : 0) };
    if (nivel <= this.avisado.nivel) return;
    this.avisado = { mes, nivel };
    this.o.avisar(nivel === 2
      ? `O gasto com IA chegou no teto de ${emDolar(teto)} deste mês. ${travar ? 'A IA paga parou.' : 'Não começo mais nada sozinho com ela, e continuo respondendo quando você pedir.'}`
      : `O gasto com IA já passou de ${Math.floor(parte * 100)}% do teto de ${emDolar(teto)} deste mês.`, nivel === 2);
  }
}

// ---------------------------------------------------------------- para mostrar e falar

/** "US$ 3,20". Abaixo de um centavo, não finge que foi zero. */
export const emDolar = (v: number): string => (v > 0 && v < 0.01 ? 'menos de US$ 0,01' : `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeDoMes = (mes: string): string => MESES[Number(mes.slice(5)) - 1]!;
export const tokensDe = (x: Pick<GastoDaIa, 'entrada' | 'saida'>): string => { const n = arredondar(x.entrada + x.saida); return `${n}${/ilh/.test(n) ? ' de' : ''} tokens`; };
export const pedidosDitos = (n: number): string => (n === 1 ? '1 vez' : `${n.toLocaleString('pt-BR')} vezes`);

/** A conta da IA, somando os modelos dela. */
export function porProvedor(ias: readonly GastoDaIa[]): GastoDaIa[] {
  const m = new Map<string, GastoDaIa>();
  for (const x of ias) { const ja = m.get(x.provedor); if (!ja) m.set(x.provedor, { ...x, modelo: '' }); else { ja.usd += x.usd; ja.pedidos += x.pedidos; ja.entrada += x.entrada; ja.saida += x.saida; if (ja.jeito === 'sem-preco' && x.jeito !== 'sem-preco') ja.jeito = x.jeito; } }
  return [...m.values()];
}

export function falarGasto(r: ResumoDoGasto, cfg: ConfigGasto, nome: (id: string) => string): { texto: string; fala: string } {
  if (!r.ias.length) return { texto: 'Ainda não usei nenhuma IA neste mês.', fala: 'Ainda não usei nenhuma IA neste mês.' };
  const todas = porProvedor(r.ias), pagas = todas.filter((x) => (x.jeito === 'cobrado' || x.jeito === 'estimado') && x.usd > 0), semPreco = r.ias.filter((x) => x.jeito === 'sem-preco');
  const estimado = r.ias.some((x) => x.jeito === 'estimado' && x.usd > 0);
  const cabeca = pagas.length
    ? `Em ${nomeDoMes(r.mes)}, as IAs cobradas por uso somam ${emDolar(r.total)}${estimado ? ', pela tabela de preços' : ''}.`
    : semPreco.length ? `Em ${nomeDoMes(r.mes)}, não sei quanto custou.` : `Em ${nomeDoMes(r.mes)}, nenhuma IA cobrou por uso.`;
  const teto = cfg.teto && r.total > 0 ? ` É ${Math.floor((r.total / cfg.teto) * 100)}% do teto de ${emDolar(cfg.teto)}.` : '';
  const linha = (x: GastoDaIa): string => `- ${nome(x.provedor)}: ${{ cobrado: emDolar(x.usd), estimado: emDolar(x.usd), assinatura: `sem cobrança por uso${x.usd > 0 ? `. Na API, sairia por ${emDolar(x.usd)}` : ''}`, gratis: 'de graça', local: 'roda aqui, sem custo', 'sem-preco': 'não sei o preço' }[x.jeito]}. ${pedidosDitos(x.pedidos)}, ${tokensDe(x)}.`;
  const resto = [
    r.passado > 0 ? `No mês passado foram ${emDolar(r.passado)}.` : '',
    r.desde ? `Conto desde o dia ${Number(r.desde.slice(8))}.` : '',
    semPreco.length ? 'Dá para escrever o preço que falta em Configurações, Cérebro.' : '',
  ].filter(Boolean).join(' ');
  const maior = pagas.length > 1 ? ` A que mais pesou foi ${nome(pagas[0]!.provedor)}, com ${emDolar(pagas[0]!.usd)}.` : '';
  return { texto: [cabeca + teto, todas.map(linha).join('\n'), resto].filter(Boolean).join('\n'), fala: `${cabeca}${teto}${maior}` };
}

// ---------------------------------------------------------------- frases

export type PedidoDoGasto = { acao: 'ver_limites'; args: { gasto: true } } | { acao: 'ajustar'; args: { opcao: 'gasto_ia'; valor: string } };

const IA = '(?:(?:com|d[ae]s?|em|n[ao]s?|por|pra|para) )?(?:(?:a|o|as|os|minhas?|suas?|essas?) )*(?:ias?|inteligencias? artificia(?:l|is)|apis?(?: d[aeo]s? [a-z]+(?: [a-z]+)?)?|tokens?)';
const NO_MES = '(?: (?:por mes|(?:n?[eo]ss[ea]|n?est[ea]|no|do) mes(?: ate agora)?|ate agora|hoje|mensal))?';
const QUANTO = new RegExp(`^(?:(?:me )?(?:mostra|mostre|diz|fala|quero ver|ve|ver) )?(?:(?:e )?(?:quanto|qual) (?:que )?(?:(?:eu|a gente|voce|foi|e|ja|esta|estou|ta|to) )*(?:(?:o )?(?:gasto|custo)|gastei|gastou|gastamos|gastando|custou|custando|paguei|pagando)|(?:o )?(?:meu )?(?:gasto|custo)s?)(?: total)? ${IA}${NO_MES}$|^(?:e )?quanto (?:que )?${IA} (?:ja |me )*(?:custou|gastou|esta custando|ta custando|esta gastando|ta gastando)${NO_MES}$`);
const SOBRE_IA = /\b(?:ias?|inteligencias? artificia(?:l|is)|apis?|tokens?)\b/;
const TEM_TETO = /\b(?:teto|limit[ae]r?|no maximo|nao (?:gast[ae]r?|pass[ae]r?|deix[ae]r? passar)|maximo)\b/;
const DE_GASTO = /\b(?:gast\w+|teto|custo|dolar(?:es)?|us\$|reais|r\$|por mes|mensal)\b|[$]/;

/** "Quanto gastei com IA esse mês?", "teto de 10 dólares por mês com IA", "a chave do Gemini é grátis". */
export function interpretarGasto(texto: string): PedidoDoGasto | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/[,?!;:]/g, ' ').replace(/\.(?!\d)/g, '').replace(/ +/g, ' ').trim();
  if (n === '/gasto' || n === '/gastos') return { acao: 'ver_limites', args: { gasto: true } };
  if (n.length > 90) return null;
  const mudar = (): PedidoDoGasto => ({ acao: 'ajustar', args: { opcao: 'gasto_ia', valor: texto.trim().slice(0, 120) } });
  if (/^(?:(?:a )?(?:minha )?(?:chave|api|conta) d[aoe] |(?:o|a) )?[a-z0-9 ()]{2,24} (?:e|ta|esta) (?:gratis|gratuit[ao]|de graca|pag[ao])(?: (?:pra|para) mim)?$/.test(n) && acharCobrada(n) && /\b(?:chave|api|conta)\b/.test(n)) return mudar();
  if (!SOBRE_IA.test(n) || /\b(?:sessao|semana|semanal)\b/.test(n)) return null;
  if (QUANTO.test(n)) return { acao: 'ver_limites', args: { gasto: true } };
  if (/^(?:nao )?(?:par[ae]|trav[ae]|bloquei[ae]) (?:d[ae] usar )?(?:a |as )?(?:ias?|apis?)(?: pagas?)? (?:quando (?:cheg(?:ar|ue)|bater|passar) )?n?[oa] teto$/.test(n)) return mudar();
  return TEM_TETO.test(n) && DE_GASTO.test(n) && (/\d/.test(n) || /^(?:tir[ae]|remov[ae]|desligu?[ae]|apagu?[ae]|sem) /.test(n)) ? mudar() : null;
}

const APELIDOS: ReadonlyArray<readonly [RegExp, string]> = [[/\bclaude\b|\banthropic\b/, 'anthropic'], [/\b(?:openai|open ai|gpt|chatgpt)\b/, 'openai'], [/\b(?:gemini|google)\b/, 'gemini'], [/\bgroq\b/, 'groq'], [/\b(?:grok|xai)\b/, 'xai'], [/\bopen ?router\b/, 'openrouter'], [/\bopen ?code\b/, 'opencode']];
function acharCobrada(n: string): string | null {
  return APELIDOS.find(([r]) => r.test(n))?.[1] ?? CATALOGO.find((p) => podeCobrar(p.id) && p.id !== 'personalizado' && new RegExp(`\\b${normalizar(p.id)}\\b`).test(n))?.id ?? null;
}

/** Este valor deixa gastar mais do que hoje, e a pessoa não disse isso com as palavras dela. */
export function afrouxaOGasto(valor: string, c: ConfigGasto, pedido: string): boolean {
  const lido = lerMudancaDoGasto(valor, c, (id) => id);
  if (!lido || 'erro' in lido || !c.teto) return false;
  const { teto, travar, gratis } = lido.m, n = normalizar(pedido);
  if (teto) return teto > c.teto && !(n.match(/\d+(?:[.,]\d+)?/g) ?? []).some((x) => centavos(Number(x.replace(',', '.'))) === teto);
  if (teto === 0) return !/\b(?:sem|tir[ae]\w*|remov\w+|deslig\w+|nenhum|apag\w+)\b/.test(n);
  if (travar === false) return c.travar && !/\bnao\b|\bso avis/.test(n);
  return !!gratis && gratis.length > c.gratis.length && !/\b(?:gratis|gratuit[ao]|de graca)\b/.test(n);
}

/** O que mudar no teto. `erro` quando entendi o pedido e ele não dá. Nulo quando não entendi. */
export function lerMudancaDoGasto(valor: string, c: ConfigGasto, nome: (id: string) => string): { m: Partial<ConfigGasto>; texto: string } | { erro: string } | null {
  const n = normalizar(valor).replace(/[,](?!\d)|[?!;:]/g, ' ');
  const cobra = /\b(?:gratis|gratuit[ao]|de graca|free)\b/.test(n) ? false : /\bpag[ao]\b/.test(n) && !/\b(?:par|trav|bloque)/.test(n) ? true : null;
  if (cobra !== null) {
    const id = acharCobrada(n);
    if (!id) return { erro: 'Diga de qual IA: "a chave do Gemini é grátis".' };
    return { m: { gratis: cobra ? c.gratis.filter((x) => x !== id) : [...new Set([...c.gratis, id])] }, texto: cobra ? `Certo, ${nome(id)} volta a contar como paga.` : `Certo, ${nome(id)} não entra mais na conta do que você gasta.` };
  }
  const numero = /\d+(?:[.,]\d+)?/.exec(n.replace(/(\d)\.(?=\d{3}\b)/g, '$1'));
  if (numero) {
    if (/\b(?:reais|real|r\$)|r\$/.test(n)) return { erro: 'As IAs cobram em dólar, então o teto também é em dólar. Diga, por exemplo, "teto de 10 dólares por mês com IA".' };
    const teto = centavos(Number(numero[0].replace(',', '.')));
    if (!(teto > 0 && teto <= TETO_MAXIMO)) return { erro: 'Diga um teto em dólar maior que zero.' };
    return { m: { teto }, texto: `Certo. Teto de ${emDolar(teto)} por mês com IA cobrada por uso. Aviso em 80% e, no teto, ${c.travar ? 'paro de usar a IA paga' : 'paro de começar coisas sozinho com ela'}.` };
  }
  const travar = /\b(?:par[ae]r?|trav[ae]r?|bloque\w+)\b/.test(n) ? !/\bnao\b/.test(n) : /\bso avis/.test(n) ? false : null;
  if (travar !== null) return { m: { travar }, texto: `${travar ? 'Certo. No teto, paro de usar a IA que cobra por uso, até para responder você.' : 'Certo. No teto, só paro o que eu começo sozinho. Para você, continuo respondendo.'}${c.teto ? '' : ' Falta dizer o teto, como "teto de 10 dólares por mês com IA".'}` };
  if (/\b(?:sem|tir[ae]r?|remov\w+|desligu?\w*|nenhum|apagu?\w*)\b/.test(n)) return { m: { teto: 0 }, texto: 'Certo, sem teto. Continuo contando o gasto.' };
  return null;
}
