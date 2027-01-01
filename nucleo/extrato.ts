import { emOrdem, falarValor, grupoDe, MAX_ANOTACOES, MAX_CADERNOS, porGrupo, procurarCaderno, somar, soOLugar, type Anotacao, type Caderno } from './cadernos';
import { lerCsv } from './documentos/excel';
import { linhasDoExcel } from './documentos/ler';
import type { Inflar } from './documentos/inflar';
import { ErroFerramenta } from './ferramentas/registro';
import { umaLinha } from './habilidades';
import { diaLocal } from './rotinas';
import { normalizar } from './texto';
import { novoId } from './tipos';

/** O nome que o arquivo escolhido na janela tem no pedido. O conteúdo vem por fora: nunca passa pela IA nem pelo histórico. */
export const DA_JANELA = 'arquivo da janela';
export const MAX_EXTRATO = 8_000_000;
export const DE_EXTRATO = /\.(?:ofx|qfx|csv|txt|xlsx)$/i;
const COMO_BAIXAR = 'No aplicativo ou no site do banco, escolha exportar o extrato em OFX ou CSV.';

/** Uma linha do extrato. Positivo entrou, negativo saiu. */
export interface Lancamento { dia: string; valor: number; texto: string; /** A categoria que o banco deu. */ doBanco?: string }
export interface Extrato { banco: string; cartao: boolean; lancamentos: Lancamento[] }

const diaCerto = (a: number, m: number, d: number): string | null => { const x = new Date(a, m - 1, d); return x.getFullYear() === a && x.getMonth() === m - 1 && x.getDate() === d ? diaLocal(x) : null; };
const doDia = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8)));

const BANCOS: Array<[string, RegExp, string?]> = [
  ['Nubank', /nubank|nu pagamentos|\bnu\b/, '260'], ['Inter', /\binter\b|banco inter/, '077'], ['Itaú', /itau/, '341'], ['Bradesco', /bradesco/, '237'], ['Banco do Brasil', /banco do brasil|\bbb\b/, '001'], ['Santander', /santander/, '033'],
  ['Caixa', /\bcaixa\b|\bcef\b/, '104'], ['C6 Bank', /\bc6\b/, '336'], ['PicPay', /picpay/, '380'], ['Mercado Pago', /mercado ?pago/, '323'], ['PagBank', /pagbank|pagseguro/, '290'], ['BTG Pactual', /\bbtg\b/, '208'], ['Sicredi', /sicredi/, '748'],
  ['Sicoob', /sicoob/, '756'], ['Banrisul', /banrisul/, '041'], ['Safra', /\bsafra\b/, '422'], ['Neon', /\bneon\b/, '735'], ['Original', /banco original/, '212'], ['XP', /\bxp\b/, '102'],
];
export const bancoDito = (t: string): string => { const n = normalizar(t).replace(/[_\-.]+/g, ' '); return BANCOS.find(([, r]) => r.test(n))?.[0] ?? ''; };

/** Os bancos ainda gravam em Windows-1252. Lido como UTF-8, "Débito" viraria lixo. */
export function emTexto(b: Uint8Array): string {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** "1.234,56", "-1234.56", "R$ 12,00", "(12,00)", "12,00 D", "12,00-". Nulo se não for um número. */
export function numeroDoExtrato(cru: string): number | null {
  let t = cru.normalize('NFKC').replace(/[\u2212\u2013\u2014]/g, '-').replace(/[\s\u00a0]/g, '').replace(/R\$|BRL/gi, '');
  const menos = /^\(.*\)$/.test(t) || /^-/.test(t) || /(?:-|D)$/i.test(t);
  t = t.replace(/^[(+-]+|[)+-]+$|[CD]$/gi, '').replace(/^[+-]|-$/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const ponto = t.lastIndexOf('.'), virgula = t.lastIndexOf(','), ultimo = Math.max(ponto, virgula), depois = t.length - ultimo - 1;
  // Um separador só, com três casas depois, é de milhar: ninguém cobra milésimo de real.
  const decimal = ultimo >= 0 && (depois !== 3 || (ponto >= 0 && virgula >= 0)) && t.indexOf(t[ultimo]!) === ultimo;
  const v = Number(decimal ? `${t.slice(0, ultimo).replace(/[.,]/g, '')}.${t.slice(ultimo + 1)}` : t.replace(/[.,]/g, ''));
  return Number.isFinite(v) ? Math.round(v * 100) / (menos ? -100 : 100) : null;
}

/** "31/12/2026", "2026-12-31", "31/12/26", "20261231120000[-3:BRT]" e "31/12", que é o último que passou. */
export function diaDoExtrato(cru: string, hoje: string): string | null {
  const t = cru.trim().replace(/^'/, '');
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(t) ?? /^(\d{4})(\d{2})(\d{2})(?:\d{2,6})?(?:\D|$)/.exec(t);
  if (m) return diaCerto(Number(m[1]), Number(m[2]), Number(m[3]));
  const d = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?(?!\d)/.exec(t);
  if (!d) return null;
  if (d[3]) return diaCerto(d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]), Number(d[2]), Number(d[1]));
  const ano = Number(hoje.slice(0, 4)), este = diaCerto(ano, Number(d[2]), Number(d[1]));
  return este && este > hoje ? diaCerto(ano - 1, Number(d[2]), Number(d[1])) : este;
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const semEntidades = (t: string): string => t.replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (tudo, n: string | undefined, nome: string | undefined) => (n ? (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : '') : ENTIDADES[nome!.toLowerCase()] ?? tudo));

function lerOfx(t: string, hoje: string): Extrato {
  const campo = (b: string, nome: string): string => semEntidades(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i').exec(b)?.[1] ?? '').trim();
  const cartao = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(t), lancamentos: Lancamento[] = [], codigo = campo(t, 'BANKID').replace(/^0+(?=\d{3}$)/, '').padStart(3, '0');
  for (const b of t.split(/<STMTTRN>/i).slice(1)) {
    const bloco = b.split(/<\/STMTTRN>/i)[0]!, dia = diaDoExtrato(campo(bloco, 'DTPOSTED'), hoje), valor = numeroDoExtrato(campo(bloco, 'TRNAMT'));
    if (!dia || valor === null) continue;
    const [nome, memo] = [campo(bloco, 'NAME'), campo(bloco, 'MEMO')], junto = normalizar(memo).includes(normalizar(nome)) ? memo : normalizar(nome).includes(normalizar(memo)) ? nome : `${memo} - ${nome}`;
    // Tem banco que não põe o sinal e diz só no tipo que saiu.
    const saiu = /^(?:DEBIT|PAYMENT|CHECK|FEE|SRVCHG|ATM|POS|DIRECTDEBIT)$/i.test(campo(bloco, 'TRNTYPE'));
    lancamentos.push({ dia, valor: saiu && valor > 0 ? -valor : valor, texto: junto });
  }
  return { banco: bancoDito(campo(t, 'ORG')) || (BANCOS.find((x) => x[2] === codigo)?.[0] ?? ''), cartao, lancamentos };
}

const COLUNA = {
  dia: /^(?:data|date|dt|dia)\b(?!.*(?:contabil|vencimento|balancete))/, entrou: /^(?:credito|entradas?)\b/, saiu: /^(?:debito|saidas?)\b/,
  valor: /^(?:valor|amount|quantia|montante|transaction net amount|valor da transacao)\b(?!.*(?:us\$|dolar|iof))/, texto: /^(?:descricao|historico|lancamentos?|titulo|title|estabelecimento|detalhes?|memo|identificacao|payee|name|favorecido|transaction type|movimentacao|complemento|razao social)\b/,
  tipo: /^(?:tipo|natureza|d\/c|debito\/credito|sinal)\b/, categoria: /^(?:categoria|category)\b/, parcela: /^parcelas?\b/, soDeCartao: /^(?:final do cartao|nome no cartao|cotacao|portador|parcelas?)\b/,
};
const NAO_E_LANCAMENTO = /^(?:s ?a ?l ?d ?o\b|total\b|subtotal\b|limite\b)|\bsaldo (?:do dia|anterior|final|inicial|em conta|disponivel)\b/;

function lerTabela(linhas: readonly string[][], nome: string, hoje: string): Extrato {
  const nada: Extrato = { banco: '', cartao: false, lancamentos: [] };
  let cabeca = -1, nomes: string[] = [];
  for (let i = 0; i < Math.min(40, linhas.length) && cabeca < 0; i++) {
    const n = linhas[i]!.map((c) => normalizar(c).replace(/["_]+/g, ' ').trim());
    if (n.some((c) => COLUNA.dia.test(c)) && n.some((c) => COLUNA.valor.test(c) || COLUNA.entrou.test(c) || COLUNA.saiu.test(c))) { cabeca = i; nomes = n; }
  }
  const acha = (r: RegExp): number => nomes.findIndex((c) => r.test(c));
  let onde = { dia: acha(COLUNA.dia), valor: acha(COLUNA.valor), entrou: acha(COLUNA.entrou), saiu: acha(COLUNA.saiu), tipo: acha(COLUNA.tipo), categoria: acha(COLUNA.categoria), parcela: acha(COLUNA.parcela), textos: nomes.flatMap((c, i) => (COLUNA.texto.test(c) ? [i] : [])) };
  // "Valor (US$)", "Cotação (R$)" e "Valor (R$)" na mesma linha: vale a que diz reais.
  const emReais = nomes.findIndex((c) => COLUNA.valor.test(c) && /r\$/.test(c));
  if (emReais >= 0) onde.valor = emReais;
  if (cabeca < 0) {
    // Sem cabeçalho, como o texto do Itaú: dia, descrição e valor.
    const uma = linhas.find((l) => l.length >= 3 && l.length <= 6 && diaDoExtrato(l[0]!, hoje) && numeroDoExtrato(l.at(-1)!) !== null && !numeroDoExtrato(l[1]!));
    if (!uma) return nada;
    onde = { dia: 0, valor: uma.length - 1, entrou: -1, saiu: -1, tipo: -1, categoria: -1, parcela: -1, textos: [1] };
  }
  const celula = (l: readonly string[], i: number): string => (i < 0 ? '' : (l[i] ?? '').trim()), lancamentos: Lancamento[] = [];
  for (const l of linhas.slice(cabeca + 1)) {
    const dia = diaDoExtrato(celula(l, onde.dia), hoje), [um, e, s] = [onde.valor, onde.entrou, onde.saiu].map((i) => numeroDoExtrato(celula(l, i)));
    const tipo = normalizar(celula(l, onde.tipo)), dito = um ?? (e || s ? Math.abs(e ?? 0) - Math.abs(s ?? 0) : null);
    if (!dia || !dito) continue;
    const valor = /^(?:d|debito|saida|despesa)$/.test(tipo) ? -Math.abs(dito) : /^(?:c|credito|entrada|receita)$/.test(tipo) ? Math.abs(dito) : dito;
    const parcela = celula(l, onde.parcela), textos = [...new Set(onde.textos.map((i) => celula(l, i)).filter(Boolean))], categoria = celula(l, onde.categoria);
    lancamentos.push({ dia, valor, texto: `${textos.join(' - ')}${/^\d{1,2}\s*(?:\/|de)\s*\d{1,2}$/.test(parcela) ? ` Parcela ${parcela.replace(/\s*(?:\/|de)\s*/, '/')}` : ''}`, ...(categoria ? { doBanco: categoria } : {}) });
  }
  const deCartao = nomes.some((c) => COLUNA.soDeCartao.test(c)) || (nomes.includes('title') && nomes.includes('amount')) || /fatura|cartao|credit card/.test(normalizar(nome).replace(/[_-]+/g, ' '));
  // Na fatura, a compra vem positiva e o pagamento, negativo. Aqui é sempre o contrário: o que saiu é negativo.
  const virar = deCartao && lancamentos.filter((x) => x.valor > 0).length * 2 >= lancamentos.length;
  const topo = linhas.slice(0, Math.max(0, cabeca)).flat().join(' ');
  return { banco: bancoDito(nome) || bancoDito(topo) || (nomes.join() === 'date,title,amount' ? 'Nubank' : ''), cartao: deCartao, lancamentos: virar ? lancamentos.map((x) => ({ ...x, valor: -x.valor })) : lancamentos };
}

/** Lê o arquivo que o banco entrega: OFX, CSV, texto ou Excel. Nada daqui sai do aparelho. */
export function lerExtrato(nome: string, b: Uint8Array, agora: Date, abrir?: Inflar): Extrato {
  if (/\.pdf$/i.test(nome)) throw new ErroFerramenta(`Extrato em PDF eu não consigo conferir linha por linha. ${COMO_BAIXAR}`);
  if (/\.xls$/i.test(nome)) throw new ErroFerramenta('Esse é o Excel antigo. Abra o arquivo e salve como .xlsx, ou baixe em OFX ou CSV.');
  if (b.length > MAX_EXTRATO) throw new ErroFerramenta('Esse arquivo é grande demais para um extrato. Baixe um período menor.');
  const hoje = diaLocal(agora);
  let e: Extrato;
  if (b[0] === 0x50 && b[1] === 0x4b) e = lerTabela(linhasDoExcel(b, abrir), nome, hoje);
  else {
    const t = emTexto(b);
    e = /<STMTTRN>|<OFX>/i.test(t) ? lerOfx(t, hoje) : [';', '\t', ','].map((s) => lerTabela(lerCsv(`sep=${s}\n${t.replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, '')}`), nome, hoje)).reduce((a, x) => (x.lancamentos.length > a.lancamentos.length ? x : a));
    if (!e.banco) e.banco = bancoDito(nome);
  }
  // O que ainda vai acontecer não é gasto, e linha de saldo não é lançamento.
  const lancamentos = e.lancamentos.filter((l) => l.valor && Math.abs(l.valor) < 1e9 && l.dia <= hoje && l.dia > '1990' && !NAO_E_LANCAMENTO.test(normalizar(l.texto).trim()));
  if (!lancamentos.length) throw new ErroFerramenta(`Não achei lançamentos em ${umaLinha(nome, 60)}. ${COMO_BAIXAR}`);
  return { ...e, lancamentos };
}

/** O arquivo que a pessoa escolheu na janela. Vale para um pedido só. */
export class ExtratoNaMao {
  private arquivo: { nome: string; bytes: Uint8Array } | null = null;
  receber(nome: string, conteudo: string): void {
    let bytes = new Uint8Array();
    try { bytes = Uint8Array.from(atob(conteudo), (c) => c.charCodeAt(0)); } catch { /* vazio cai em "não achei lançamentos" */ }
    this.arquivo = { nome: umaLinha(nome.replace(/^.*[\\/]/, ''), 120) || 'extrato', bytes };
  }
  ler(agora: Date, abrir?: Inflar): { nome: string; extrato: Extrato } {
    const a = this.arquivo;
    this.arquivo = null;
    if (!a) throw new ErroFerramenta('Escolha o arquivo do extrato em Acompanhar, na aba Painéis.');
    return { nome: a.nome, extrato: lerExtrato(a.nome, a.bytes, agora, abrir) };
  }
}

const MASCARA = /(?:[•*xX]{2,3}\.?\d{3}\.\d{3}-?[•*xX]{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/;
const MIUDAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'para', 'com', 'a', 'o']);
const ENTRE_TRACOS = /\s+[-–]\s+/;
/** "Transferência enviada pelo Pix - ANA LIMA - •••.123.456-•• - NU PAGAMENTOS - Agência: 1" vira "Pix para Ana Lima". Documento, agência e conta ficam de fora. */
export function limparDescricao(cru: string, cartao = false): string {
  let t = umaLinha(cru.normalize('NFKC'), 400).replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
  const voltou = /^(?:estorno|devolu[cç][aã]o|cancelamento)\b(?: d[aeo]\b)?\s*[-–:]?\s*(?=\S{2})/i.exec(t);
  if (voltou) return umaLinha(`${limparDescricao(t.slice(voltou[0].length), cartao).slice(0, 68)} (estorno)`, 80);
  const n = normalizar(t), pix = /^(?:pix|ted|doc|tef|transf\w*)\b/.test(n) && !/^(?:pix qrs|pix qr)/.test(n), recebeu = /\brecebid[oa]\b|\bcreditad|\brecebimento\b/.test(n.slice(0, 60));
  if (pix) {
    const resto = t.replace(/^(?:pix|ted|doc|tef|transf\S*)\b(?:\s*[-–:]?\s*(?:pix|ted|doc|transf\w*|enviad[oa]|recebid[oa]|realizad[oa]|emitid[oa]|creditad[oa]|pelo|por|via|de|para|entre contas|bancária|eletrônica|qr ?code|din[aâ]mico|est[aá]tico)\b)*\s*[-–:]?\s*/i, '');
    const quem = resto.split(MASCARA)[0]!.split(ENTRE_TRACOS)[0]!.replace(/^cp\s*:?\s*\d+\s*-?\s*/i, '');
    t = quem.replace(/[\d/.:-]+$/, '').trim().length > 2 ? `Pix ${recebeu ? 'de' : 'para'} ${quem}` : recebeu ? 'Pix recebido' : 'Pix enviado';
  } else {
    t = t.split(MASCARA)[0]!.replace(/^(?:compra|pagamento|debito|débito|pgto)\b(?: (?:no|de|com|em|por))?(?: (?:cart[aã]o|d[eé]bito|cr[eé]dito|elo|visa|master(?:card)?|electron|maestro|nacional|internacional|aprovad[oa]|à vista|a vista|boleto|qr ?code))+\s*[-–:]?\s*(?=\S)/i, '');
    t = t.replace(/^(?:pag|mp|pg|ec|ame|pp|dl|dm|htm|ifd|ebn|sumup|mercado ?pago|pagseguro|picpay|stone|iz|zp|cielo)\s*\*\s*(?=\S)/i, (x) => (/^ifd/i.test(x) ? 'iFood ' : ''));
  }
  // Na conta, "12/12" no fim é o dia. Na fatura, "2/10" é a parcela.
  const p = /(?:^|\s)(parc(?:ela)?\.?\s*)?(\d{1,2})\/(\d{1,2})$/i.exec(t), vezes = p && (p[1] || cartao) && Number(p[2]) <= Number(p[3]) ? `${p[2]}/${p[3]}` : '';
  t = t.replace(/\s*[-–]?\s*(?:parc(?:ela)?\.?\s*)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/i, '').replace(/\b(?:ag[eê]ncia|conta|doc|nsu|aut|id)\b\s*:?\s*[\d-]{3,}/gi, '').replace(/\b[\dA-F]{9,}\b/gi, (x) => (/\d{5}/.test(x) ? '' : x)).replace(/\*+/g, ' ').replace(/\s+/g, ' ').replace(/[\s\-–:;,.]+$/, '').replace(/^[\s\-–:;,.]+/, '').trim();
  // O banco grita. Aqui fica como gente escreve.
  const gritado = t.replace(/^Pix (?:de|para) |iFood /, '');
  if (gritado === gritado.toUpperCase() && /[A-Z]{3}/.test(gritado)) t = t.replace(gritado, gritado.toLowerCase().split(' ').map((p, i) => (i && MIUDAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' '));
  // "IFOOD *IFOOD", "UBER * UBER".
  t = t.replace(/^(\S{3,}) \1$/i, '$1') || 'Sem descrição';
  return umaLinha(`${t.charAt(0) === 'i' && t.startsWith('iFood') ? t : t.charAt(0).toUpperCase() + t.slice(1)}${vezes ? ` (${vezes})` : ''}`, 80);
}

const GUARDOU = /\baplicac|\bresgat|\brdb\b|\bcdb\b|caixinha|cofrinho|porquinho|\bpoupanca\b|\binvestimento|\btesouro direto|dinheiro (?:guardado|reservado|retirado)|rende facil|\baplic aut|\bapl aut|\bres aplic|\binvest facil/;
const ESTORNO = /\bestorn|\bdevoluc|\bdevolvid|cancelamento de compra|compra cancelada|chargeback/;
const PAGOU_FATURA = /(?:pagamento|pagto|pgto|pag|debito|deb)\b.{0,30}\b(?:fatura|cartao)\b|^fatura\b|\bfatura (?:do )?cartao|int\w* (?:visa|master|itau mult)/;
export const DA_FATURA = 'Fatura do cartão';
const SALARIO = /salario|\bfolha\b|\bproventos\b|\bpro labore\b|\bferias\b|decimo terceiro|13o sal/, RENDEU = /\brendiment|\bjuros sobre|\bdividendo|\brend pago/;

/** O que aconteceu ao juntar. Só contas e nomes de categoria: é o que a IA pode ver. */
export interface Juntou {
  banco: string; cartao: boolean; de: string; ate: string; gastos: { quantos: number; total: number }; ganhos: { quantos: number; total: number }; grupos: Array<{ nome: string; valor: number }>;
  /** Já tinham vindo em outro extrato. */ repetidos: number; /** A pessoa já tinha anotado na mão. */ naMao: number; /** Aplicação, resgate e poupança: só mudam de lugar. */ guardados: number;
  /** O pagamento de uma fatura que também está aqui, compra por compra. */ fatura: number; /** Pagou fatura, e as compras dela não estão aqui. */ semAsCompras: boolean; /** Lugares sem categoria. */ semGrupo: number;
  /** Um pagamento de fatura que pode ser desta, com outro valor. */ outraFatura?: { valor: number; dia: string };
}
const igual = (a: Pick<Anotacao, 'dia' | 'valor' | 'oQue'>): string => `${a.dia}|${a.valor}|${normalizar(a.oQue)}`;
const dias = (a: string, b: string): number => Math.round((doDia(b) - doDia(a)) / 86_400_000);
/** A fatura é paga depois das compras, até uns 45 dias. */
const daquelaFatura = (ultima: string, pago: string): boolean => { const d = dias(ultima, pago); return d >= -5 && d <= 45; };

/** Põe os lançamentos em Gastos e Ganhos, sem contar nada duas vezes. Devolve os cadernos como ficam; quem guarda é quem chamou. */
export function juntarExtrato(lista: readonly Caderno[], e: Extrato, agora: Date): { cadernos: Caderno[]; juntou: Juntou; de: string; tirou: Anotacao[] } {
  const de = `${e.cartao ? 'cartao' : 'conta'}-${agora.getTime().toString(36)}-${novoId()}`.slice(0, 60), achar = (nome: string): Caderno => lista.find((c) => c.nome === nome) ?? procurarCaderno(lista, nome) ?? { id: novoId(), nome, unidade: 'R$', conta: 'soma', anotacoes: [] };
  const [gastos, ganhos] = [achar('Gastos'), achar('Ganhos')], novos: Record<'gastos' | 'ganhos', Anotacao[]> = { gastos: [], ganhos: [] };
  const juntou: Juntou = { banco: e.banco, cartao: e.cartao, de: e.lancamentos.reduce((a, l) => (l.dia < a ? l.dia : a), '9'), ate: e.lancamentos.reduce((a, l) => (l.dia > a ? l.dia : a), ''), gastos: { quantos: 0, total: 0 }, ganhos: { quantos: 0, total: 0 }, grupos: [], repetidos: 0, naMao: 0, guardados: 0, fatura: 0, semAsCompras: false, semGrupo: 0 };
  const jaVeio = new Map<string, number>();
  for (const a of [...gastos.anotacoes, ...ganhos.anotacoes]) if (a.de) jaVeio.set(igual(a), (jaVeio.get(igual(a)) ?? 0) + 1);
  const naMao = { gastos: gastos.anotacoes.filter((a) => !a.de), ganhos: ganhos.anotacoes.filter((a) => !a.de) };
  // As compras de cada fatura que já veio, para reconhecer o pagamento dela.
  const faturas = new Map<string, { total: number; ultima: string }>();
  for (const a of gastos.anotacoes) if (a.de?.startsWith('cartao-')) { const f = faturas.get(a.de) ?? { total: 0, ultima: '' }; faturas.set(a.de, { total: Math.round((f.total + a.valor) * 100) / 100, ultima: a.dia > f.ultima ? a.dia : f.ultima }); }
  for (const l of e.lancamentos) {
    const n = normalizar(l.texto), saiu = l.valor < 0;
    if (GUARDOU.test(n) && !RENDEU.test(n)) { juntou.guardados++; continue; }
    const volta = !saiu && (e.cartao || ESTORNO.test(n));
    if (e.cartao && !saiu && /\bpagamento|\bpagto|\bpgto|\bpag\b|credito de pagamento/.test(n) && !ESTORNO.test(n)) { juntou.fatura++; continue; }
    const paga = !e.cartao && saiu && PAGOU_FATURA.test(n);
    if (paga) {
      if ([...faturas.values()].some((f) => Math.abs(f.total + l.valor) < 0.005 && daquelaFatura(f.ultima, l.dia))) { juntou.fatura++; continue; }
      juntou.semAsCompras = true;
    }
    const qual = saiu || volta ? 'gastos' : 'ganhos', oQue = limparDescricao(l.texto, e.cartao), caderno = qual === 'gastos' ? gastos : ganhos;
    const grupo = paga ? DA_FATURA : qual === 'ganhos' ? grupoDe({ ...caderno, unidade: '' }, oQue) || (SALARIO.test(n) ? 'Salário' : RENDEU.test(n) ? 'Rendimentos' : '') : grupoDe(caderno, oQue) || (l.doBanco ? grupoDe({ anotacoes: [], unidade: 'R$' }, l.doBanco) : '') || (oQue.startsWith('Pix ') ? 'Transferências' : '');
    const a: Anotacao = { id: novoId(), dia: l.dia, valor: qual === 'gastos' ? -l.valor : l.valor, oQue, ...(grupo ? { grupo } : {}), de };
    const vezes = jaVeio.get(igual(a)) ?? 0;
    if (vezes) { jaVeio.set(igual(a), vezes - 1); juntou.repetidos++; continue; }
    const i = naMao[qual].findIndex((x) => x.valor === a.valor && Math.abs(dias(x.dia, a.dia)) <= 3 && (!x.grupo || !grupo || x.grupo === grupo || grupo === 'Transferências'));
    if (i >= 0) { naMao[qual].splice(i, 1); juntou.naMao++; continue; }
    novos[qual].push(a);
  }
  // Veio a fatura aberta em compras: o pagamento dela, que já estava nos gastos, sai.
  const total = Math.round(novos.gastos.reduce((s, a) => s + a.valor, 0) * 100) / 100;
  const tirou = e.cartao && novos.gastos.length ? gastos.anotacoes.filter((a) => a.grupo === DA_FATURA && Math.abs(a.valor - total) < 0.005 && daquelaFatura(juntou.ate, a.dia)).slice(0, 1) : [];
  juntou.fatura += tirou.length;
  const outra = e.cartao && novos.gastos.length && !tirou.length ? gastos.anotacoes.findLast((a) => a.grupo === DA_FATURA && daquelaFatura(juntou.ate, a.dia)) : undefined;
  if (outra) juntou.outraFatura = { valor: outra.valor, dia: outra.dia };
  for (const [nome, c, l] of [['Gastos', gastos, novos.gastos], ['Ganhos', ganhos, novos.ganhos]] as const) if (c.anotacoes.length + l.length > MAX_ANOTACOES) throw new ErroFerramenta(`O caderno ${nome} ficaria com mais de ${MAX_ANOTACOES.toLocaleString('pt-BR')} anotações. Passe para uma planilha e apague as antigas.`);
  const ficam = [[gastos, novos.gastos, tirou], [ganhos, novos.ganhos, []]] as const, criar = ficam.filter(([c, l]) => l.length && !lista.some((x) => x.id === c.id));
  if (lista.length + criar.length > MAX_CADERNOS) throw new ErroFerramenta(`Você já tem ${MAX_CADERNOS} cadernos. Apague um antes.`);
  const pronto = ([c, l, fora]: (typeof ficam)[number]): Caderno => ({ ...c, anotacoes: emOrdem([...c.anotacoes.filter((a) => !fora.some((f) => f.id === a.id)), ...l]) });
  Object.assign(juntou, {
    gastos: { quantos: novos.gastos.length, total: somar(novos.gastos) }, ganhos: { quantos: novos.ganhos.length, total: somar(novos.ganhos) }, grupos: porGrupo(novos.gastos.filter((a) => a.grupo)).slice(0, 3),
    semGrupo: new Set(novos.gastos.filter((a) => !a.grupo).map((a) => soOLugar(a.oQue))).size,
  });
  return { cadernos: [...lista.map((c) => { const f = ficam.find(([x]) => x.id === c.id); return f ? pronto(f) : c; }), ...criar.map(pronto)], juntou, de, tirou };
}

/** O extrato que veio por último, para tirar inteiro. */
export const ultimoExtrato = (lista: readonly Caderno[]): string => lista.flatMap((c) => c.anotacoes.flatMap((a) => a.de ?? [])).reduce((m, d) => (quandoVeio(d) > quandoVeio(m) ? d : m), '');
const quandoVeio = (d: string): number => parseInt(d.split('-')[1] ?? '0', 36) || 0;
/** Tira tudo o que um extrato trouxe e devolve o que ele tinha tirado. Caderno que nasceu dele e ficou vazio some junto. */
export function tirarExtrato(lista: readonly Caderno[], de: string, devolver: readonly Anotacao[] = [], nasceram: readonly string[] = []): Caderno[] {
  return lista.flatMap((c) => {
    const volta = c.nome === 'Gastos' ? devolver.filter((a) => !c.anotacoes.some((x) => x.id === a.id)) : [];
    if (!volta.length && !c.anotacoes.some((a) => a.de === de)) return [c];
    const anotacoes = emOrdem([...c.anotacoes.filter((a) => a.de !== de), ...volta]);
    return anotacoes.length || !nasceram.includes(c.id) ? [{ ...c, anotacoes }] : [];
  });
}

const dataCurta = (d: string, comAno: boolean): string => `${d.slice(8)}/${d.slice(5, 7)}${comAno ? `/${d.slice(0, 4)}` : ''}`;
const conta = (n: number, um: string, varios: string): string => (n === 1 ? um : `${n.toLocaleString('pt-BR')} ${varios}`);
/** O que dizer para a pessoa e para a IA. Nenhuma descrição do extrato aparece aqui. */
export function contarExtrato(j: Juntou, arquivo = ''): { texto: string; fala: string } {
  const qual = `${j.cartao ? 'a fatura' : 'o extrato'}${j.banco ? ` do ${j.banco}`.replace('do Caixa', 'da Caixa') : ''}`, anos = j.de.slice(0, 4) !== j.ate.slice(0, 4);
  const inicio = `Li ${qual}${arquivo ? ` (${arquivo})` : ''}, de ${dataCurta(j.de, anos)} a ${dataCurta(j.ate, anos)}.`;
  if (!j.gastos.quantos && !j.ganhos.quantos) return { texto: `${inicio} ${j.repetidos || j.naMao ? 'Já estava tudo nos seus cadernos, então não mudei nada.' : 'Não tinha gasto nem ganho para anotar.'}`, fala: j.repetidos || j.naMao ? `Já tinha anotado tudo ${j.cartao ? 'dessa fatura' : 'desse extrato'}.` : 'Não tinha gasto nem ganho para anotar.' };
  const r = (v: number): string => falarValor(v, 'R$');
  const anotei = [j.gastos.quantos ? `${conta(j.gastos.quantos, 'um gasto', 'gastos')}, ${r(j.gastos.total)}` : '', j.ganhos.quantos ? `${conta(j.ganhos.quantos, 'um ganho', 'ganhos')}, ${r(j.ganhos.total)}` : ''].filter(Boolean).join(', e ');
  const fora = [
    j.repetidos ? `${conta(j.repetidos, 'um que já tinha vindo', 'que já tinham vindo')}` : '', j.naMao ? conta(j.naMao, 'um que você já tinha anotado', 'que você já tinha anotado') : '',
    j.guardados ? conta(j.guardados, 'uma aplicação ou resgate, que só muda o dinheiro de lugar', 'aplicações e resgates, que só mudam o dinheiro de lugar') : '', j.fatura ? 'o pagamento da fatura, porque as compras dela já contam' : '',
  ].filter(Boolean);
  return {
    texto: [
      inicio, `Anotei ${anotei}.`, j.grupos.length ? `${j.grupos.length > 1 ? 'Mais em' : 'Em'} ${j.grupos.map((g) => `${g.nome} (${r(g.valor)})`).join(', ').replace(/, ([^,]+\([^)]*\))$/, ' e $1')}.` : '', fora.length ? `Deixei de fora ${fora.join(', e ')}.` : '',
      j.semAsCompras ? 'O pagamento da fatura do cartão entrou como um gasto só. Se você trouxer a fatura também, e o valor bater, eu troco por cada compra.' : '',
      j.outraFatura ? `Nos gastos também está um pagamento de fatura de ${r(j.outraFatura.valor)}, de ${dataCurta(j.outraFatura.dia, false)}. Se for desta, tire ele para não contar duas vezes.` : '', j.semGrupo ? `${conta(j.semGrupo, 'Um lugar ficou', 'lugares ficaram')} sem categoria: escolha uma vez e eu lembro nas próximas.` : '',
    ].filter(Boolean).join(' '),
    fala: `Pronto. ${[j.gastos.quantos ? `Foram ${r(j.gastos.total)} em gastos` : '', j.ganhos.quantos ? `${j.gastos.quantos ? '' : 'Foram '}${r(j.ganhos.total)} em ganhos` : ''].filter(Boolean).join(' e ')}.`,
  };
}
