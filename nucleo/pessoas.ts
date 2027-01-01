import { extrairQuando, falarQuando, MESES } from './datas';
import { limparPontas, normalizar } from './texto';
import { novoId } from './tipos';

export interface Combinado { id: string; texto: string; /** Quem ficou de fazer. */ de: 'eu' | 'ela'; /** Dia, em AAAA-MM-DD. */ ate?: string; criadoEm: string; feitoEm?: string }
export interface NotaDePessoa { id: string; texto: string; quando: string; /** Uma conversa que tiveram, e não só um fato. */ conversa?: true }
export interface Aniversario { dia: number; mes: number; ano?: number }
export interface Pessoa { id: string; nome: string; apelidos?: string[]; /** "irmã", "cliente da padaria". */ quem?: string; /** Telefone, e-mail ou @, como a pessoa escreveu. */ contato?: string; aniversario?: Aniversario; combinados: Combinado[]; notas: NotaDePessoa[]; criadaEm: string; /** Veio de um arquivo de fora, e a pessoa ainda não conferiu. */ deFora?: true }

export const MAX_PESSOAS = 300;
export const MAX_ITENS_DA_PESSOA = 60;
export const MAX_NOME = 60;
export const MAX_ITEM = 400;
export const MAX_QUEM = 80;
export const MAX_CONTATO = 120;
export const MAX_APELIDOS = 5;

const inicioDoDia = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const emDias = (a: Date, b: Date): number => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
const doDia = (dia: string): Date => { const [a, m, d] = dia.split('-').map(Number); return new Date(a!, m! - 1, d!); };
export const diaIso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const primeiro = (nome: string): string => normalizar(nome).split(' ')[0]!;
const enumerar = (l: string[]): string => l.join(', ').replace(/, ([^,]*)$/, ' e $1');

// ---------------------------------------------------------------- aniversário

const bissexto = (a: number): boolean => new Date(a, 1, 29).getMonth() === 1;
const existe = ({ dia, mes, ano }: Aniversario): boolean => Number.isInteger(dia) && Number.isInteger(mes) && mes >= 1 && mes <= 12 && dia >= 1 && dia <= new Date(ano ?? 2024, mes, 0).getDate() && (ano === undefined || (Number.isInteger(ano) && ano >= 1900 && ano <= 2100));

/** "12 de março", "12/03", "12/03/1990", "hoje". Nulo se não for um dia. */
export function lerAniversario(dito: string, agora: Date): Aniversario | null {
  const n = limparPontas(normalizar(dito)).replace(/^(?:n?o |em )?(?:dia )?/, '').replace(/^(?:primeiro\b|1[oº°])/, '1');
  const relativo = /^(hoje|amanha|ontem)$/.exec(n);
  if (relativo) { const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + { hoje: 0, amanha: 1, ontem: -1 }[relativo[1] as 'hoje']); return { dia: d.getDate(), mes: d.getMonth() + 1 }; }
  const m = new RegExp(`^(\\d{1,2}) (?:de )?(${MESES.join('|')})(?:,? (?:de |do ano de )?(\\d{4}))?$`).exec(n) ?? /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(n);
  if (!m) return null;
  const mes = /^\d/.test(m[2]!) ? Number(m[2]) : MESES.indexOf(m[2]!) + 1;
  const a: Aniversario = { dia: Number(m[1]), mes, ...(m[3] ? { ano: Number(m[3]) } : {}) };
  return existe(a) && (a.ano === undefined || new Date(a.ano, a.mes - 1, a.dia) <= agora) ? a : null;
}

/** O próximo, contando hoje. Quem nasceu em 29 de fevereiro faz dia 28 nos outros anos. */
export function proximoAniversario({ dia, mes }: Aniversario, agora: Date): Date {
  const em = (ano: number) => new Date(ano, mes - 1, dia === 29 && mes === 2 && !bissexto(ano) ? 28 : dia);
  const este = em(agora.getFullYear());
  return este >= inicioDoDia(agora) ? este : em(agora.getFullYear() + 1);
}
export const falarAniversario = ({ dia, mes, ano }: Aniversario): string => `${dia === 1 ? '1º' : dia} de ${MESES[mes - 1] === 'marco' ? 'março' : MESES[mes - 1]}${ano ? ` de ${ano}` : ''}`;
const quantoFalta = (dias: number): string => (dias === 0 ? 'é hoje' : dias === 1 ? 'é amanhã' : `faltam ${dias} dias`);
export function contarAniversario(a: Aniversario, agora: Date): string {
  const q = proximoAniversario(a, agora);
  return `${falarAniversario(a)}, ${quantoFalta(emDias(agora, q))}${a.ano ? `, e faz ${q.getFullYear() - a.ano} anos` : ''}`;
}

/** Quem faz aniversário de um dia até antes do outro. */
export function aniversariosEntre(pessoas: readonly Pessoa[], de: Date, ate: Date): Array<{ pessoa: Pessoa; quando: Date }> {
  return pessoas.flatMap((pessoa) => { if (!pessoa.aniversario) return []; const quando = proximoAniversario(pessoa.aniversario, de); return quando < ate ? [{ pessoa, quando }] : []; }).sort((a, b) => +a.quando - +b.quando);
}

// ---------------------------------------------------------------- achar

const nomes = (p: Pessoa): string[] => [p.nome, ...(p.apelidos ?? [])].map(normalizar);
/** Quem a pessoa quis dizer. Com o mesmo primeiro nome em duas fichas, devolve as duas. */
export function acharPessoas(pessoas: readonly Pessoa[], dito: string): Pessoa[] {
  const n = limparPontas(normalizar(dito)).replace(/^(?:o|a) /, '');
  if (!n) return [];
  const igual = pessoas.filter((p) => nomes(p).includes(n));
  return igual.length ? igual : pessoas.filter((p) => normalizar(p.nome).startsWith(`${n} `));
}

/** As pessoas que aparecem em um texto, pelo nome inteiro ou pelo primeiro. */
export function citadas(pessoas: readonly Pessoa[], texto: string): Pessoa[] {
  const n = ` ${normalizar(texto).replace(/[^a-z0-9]+/g, ' ')} `;
  const tem = (t: string) => t.length > 1 && n.includes(` ${t.replace(/[^a-z0-9]+/g, ' ')} `);
  const inteiras = pessoas.filter((p) => nomes(p).some(tem));
  // "Ana Paula" no texto é ela, e não também a "Ana Souza".
  return [...inteiras, ...pessoas.filter((p) => !inteiras.includes(p) && !inteiras.some((i) => primeiro(i.nome) === primeiro(p.nome)) && tem(primeiro(p.nome)))];
}

// ---------------------------------------------------------------- contar

export const abertos = (p: Pessoa): Combinado[] => p.combinados.filter((c) => !c.feitoEm);
export const ultimaConversa = (p: Pessoa): NotaDePessoa | undefined => p.notas.filter((n) => n.conversa).sort((a, b) => b.quando.localeCompare(a.quando))[0];
const diaFalado = (quando: string | Date, agora: Date): string => falarQuando(inicioDoDia(typeof quando === 'string' ? new Date(quando) : quando), agora).replace(/,? às 0h$/, '');
const passado = (quando: string, agora: Date): string => { const d = emDias(new Date(quando), agora); return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`; };
export function contarCombinado(c: Combinado, agora: Date): string {
  const prazo = c.ate ? (doDia(c.ate) < inicioDoDia(agora) ? `, era para ${new Date(doDia(c.ate)).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : `, até ${diaFalado(doDia(c.ate), agora)}`) : '';
  return `${c.texto}${prazo}`;
}
/** Tudo o que está na ficha, uma coisa por linha. */
export function contarPessoa(p: Pessoa, agora: Date): string[] {
  const meus = abertos(p).filter((c) => c.de === 'eu'), dela = abertos(p).filter((c) => c.de === 'ela'), fala = ultimaConversa(p);
  return [
    `${p.nome}${p.apelidos?.length ? ` (${p.apelidos.join(', ')})` : ''}${p.quem ? `: ${p.quem}` : ''}.`,
    p.contato ? `Contato: ${p.contato}.` : '',
    p.aniversario ? `Aniversário: ${contarAniversario(p.aniversario, agora)}.` : '',
    ...meus.map((c) => `Você ficou de: ${contarCombinado(c, agora)}.`),
    ...dela.map((c) => `${p.nome} ficou de: ${contarCombinado(c, agora)}.`),
    fala ? `Última conversa, ${passado(fala.quando, agora)}: ${fala.texto}.` : '',
    ...p.notas.filter((n) => !n.conversa).slice(-6).map((n) => `${n.texto}.`),
  ].filter(Boolean).map((l) => l.replace(/([.!?])\.$/, '$1'));
}

/** O resumo do dia e a ronda vão para a IA. A ficha de um arquivo de fora espera a pessoa conferir. */
const conferidas = (pessoas: readonly Pessoa[]): Pessoa[] => pessoas.filter((p) => !p.deFora);
/** Para o resumo do dia: aniversário de hoje e de amanhã, e o que vence ou venceu. */
export function pessoasDeHoje(todas: readonly Pessoa[], agora: Date): string[] {
  const pessoas = conferidas(todas);
  const hoje = inicioDoDia(agora), dia = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + n);
  const de = (n: number) => aniversariosEntre(pessoas, dia(n), dia(n + 1)).map((x) => x.pessoa.nome);
  const vencem = pessoas.flatMap((p) => abertos(p).filter((c) => c.ate && doDia(c.ate) <= hoje).map((c) => `${c.texto}${c.de === 'eu' ? ` (com ${p.nome})` : ` (${p.nome} ficou de fazer)`}${doDia(c.ate!) < hoje ? ', atrasado' : ''}`));
  return [
    de(0).length ? `Hoje é aniversário de ${enumerar(de(0))}.` : '', de(1).length ? `Amanhã é aniversário de ${enumerar(de(1))}.` : '',
    vencem.length ? `Combinado para hoje: ${vencem.slice(0, 3).join('; ')}${vencem.length > 3 ? `; e mais ${vencem.length - 3}` : ''}.` : '',
  ].filter(Boolean);
}
/** O mesmo, para uma semana ou outro dia. */
export function pessoasNoPeriodo(todas: readonly Pessoa[], de: Date, ate: Date, agora: Date): string[] {
  const pessoas = conferidas(todas);
  const inicio = inicioDoDia(de), anos = aniversariosEntre(pessoas, inicio, ate);
  const combinados = pessoas.flatMap((p) => abertos(p).filter((c) => c.ate && doDia(c.ate) >= inicio && doDia(c.ate) < ate).map((c) => `${c.texto}, ${c.de === 'eu' ? 'com' : 'por'} ${p.nome}, ${diaFalado(doDia(c.ate!), agora)}`));
  return [anos.length ? `Aniversários: ${enumerar(anos.slice(0, 6).map((a) => `${a.pessoa.nome}, ${diaFalado(a.quando, agora)}`))}.` : '', combinados.length ? `Combinados: ${combinados.slice(0, 6).join('; ')}.` : ''].filter(Boolean);
}

/** Só a ficha de quem foi citado no pedido, e uma por vez: as outras não saem do aparelho. A que veio de fora espera a pessoa conferir. */
export const pessoasParaIa = (pessoas: readonly Pessoa[], texto: string, agora: Date): string[] => citadas(pessoas, texto).filter((p) => !p.deFora).slice(0, 1).map((p) => contarPessoa(p, agora).join(' ').slice(0, 900));

// ---------------------------------------------------------------- mudar

export type MudancaDePessoa = { nome: string; apelido?: string; quem?: string; contato?: string; aniversario?: Aniversario; nota?: string; conversa?: { texto: string; quando: Date }; combinado?: { texto: string; de: 'eu' | 'ela'; ate?: string } };
/** Nome bonito para quem falou tudo em minúsculas. */
export const arrumarNome = (nome: string): string => { const l = limparPontas(nome).replace(/^(?:o|a) (?=\S)/i, '').replace(/\s+/g, ' ').slice(0, MAX_NOME); return l === l.toLowerCase() ? l.replace(/(^| )(?!(?:de|da|do|dos|das|e) )(\p{L})/gu, (_x, a: string, b: string) => a + b.toUpperCase()) : l; };

/** Põe na ficha, e cria a ficha se ainda não existe. Nulo se a lista está cheia. */
export function mudarPessoa(pessoas: Pessoa[], id: string | undefined, m: MudancaDePessoa, agora: Date): { pessoa: Pessoa; nova: boolean } | null {
  let p = id ? pessoas.find((x) => x.id === id) : undefined;
  const nova = !p;
  if (!p) {
    if (pessoas.length >= MAX_PESSOAS) return null;
    p = { id: novoId(), nome: arrumarNome(m.nome), combinados: [], notas: [], criadaEm: agora.toISOString() };
    pessoas.push(p);
  }
  if (m.quem) p.quem = limparPontas(m.quem).slice(0, MAX_QUEM);
  if (m.contato) p.contato = limparPontas(m.contato).slice(0, MAX_CONTATO);
  if (m.apelido && !nomes(p).includes(normalizar(m.apelido))) p.apelidos = [...(p.apelidos ?? []), arrumarNome(m.apelido)].slice(-MAX_APELIDOS);
  if (m.aniversario) p.aniversario = m.aniversario;
  if (m.nota) p.notas.push({ id: novoId(), texto: m.nota.slice(0, MAX_ITEM), quando: agora.toISOString() });
  if (m.conversa) p.notas.push({ id: novoId(), texto: m.conversa.texto.slice(0, MAX_ITEM), quando: m.conversa.quando.toISOString(), conversa: true });
  if (m.combinado) p.combinados.push({ id: novoId(), texto: m.combinado.texto.slice(0, MAX_ITEM), de: m.combinado.de, ...(m.combinado.ate ? { ate: m.combinado.ate } : {}), criadoEm: agora.toISOString() });
  // Sai primeiro o que já foi cumprido. Um combinado em aberto nunca some sozinho.
  while (p.combinados.length > MAX_ITENS_DA_PESSOA) { const i = p.combinados.findIndex((c) => c.feitoEm); if (i < 0) break; p.combinados.splice(i, 1); }
  if (p.notas.length > MAX_ITENS_DA_PESSOA) p.notas.splice(0, p.notas.length - MAX_ITENS_DA_PESSOA);
  return { pessoa: p, nova };
}

/** "Mandar o orçamento até sexta" no que é e no dia. */
export function separarPrazo(dito: string, agora: Date): { texto: string; ate?: string } {
  const m = /^(.+?),? (?:ate|para|pra|pro) ((?:o |a )?(?:(?:dia |proxim[ao] )?\S+(?: (?:de \S+|que vem|feira))?|fim do mes))$/d.exec(normalizar(dito));
  const cru = m && normalizar(dito).length === dito.length ? m : null;
  if (!cru) return { texto: limparPontas(dito) };
  const q = extrairQuando(cru[2]!, agora);
  if (!q || q.repetir || q.resto) return { texto: limparPontas(dito) };
  return { texto: limparPontas(dito.slice(0, cru.indices![1]![1])), ate: diaIso(q.quando) };
}

// ---------------------------------------------------------------- entender a frase

export type ArgsDePessoas = { fazer: 'ver' | 'guardar' | 'combinado' | 'conversa' | 'feito' | 'apagar'; nome?: string; texto?: string; quem?: string; apelido?: string; contato?: string; aniversario?: string; de?: 'eu' | 'ela'; ate?: string };
const RELACOES = 'irma|irmao|mae|pai|filh[oa]|espos[oa]|marido|mulher|namorad[oa]|noiv[oa]|prim[oa]|ti[oa]|av[oó]|sogr[oa]|cunhad[oa]|sobrinh[oa]|net[oa]|amig[oa]|vizinh[oa]|chefe|soci[oa]|colega|client[ea]|editor[a]?|fornecedor[a]?|contador[a]?|advogad[oa]|medic[oa]|dentista|professor[a]?|alun[oa]|gerente|assistente|parceir[oa]';
const SAO_TODAS = /^(?:(?:me )?(?:mostra|mostre|abre|abra|ver|ve|lista|liste) )?(?:as |as minhas |minhas )?(?:pessoas(?: que (?:voce|eu) (?:conhece|conheco|guardou|guardei))?|fichas(?: das pessoas)?)$/;

/** O que a frase pede sobre uma pessoa. Uma dúvida sobre quem ele não conhece fica para a conversa: pode ser alguém famoso. */
export function interpretarPessoas(texto: string, pessoas: readonly Pessoa[]): { acao: 'pessoa'; args: ArgsDePessoas } | null {
  const limpo = limparPontas(texto.normalize('NFC')).replace(/^(?:lembra|lembre|anota|anote|guarda|guarde|grava)(?: a[ií])?,? (?:que )/i, ''), n = normalizar(limpo);
  if (n.length !== limpo.length) return null;
  const e = (args: ArgsDePessoas) => ({ acao: 'pessoa' as const, args });
  const ler = (r: string): { [k: string]: string } | null => { const m = new RegExp(r, 'd').exec(n); return m?.groups ? Object.fromEntries(Object.entries(m.indices!.groups!).filter(([, v]) => v).map(([k, v]) => [k, limpo.slice(v![0], v![1])])) : null; };
  const conhece = (nome = '') => acharPessoas(pessoas, nome).length > 0;
  // "Combinei com o cliente" não é o nome de ninguém. Um nome novo precisa vir com letra maiúscula.
  const serve = (nome = '') => conhece(nome) || (/^\p{Lu}\p{Ll}/u.test(nome) && nome.split(' ').every((p) => /^(?:d[aeo]s?|e)$/.test(p) || /^\p{Lu}/u.test(p)));
  const N = (k = 'nome') => `(?:o |a )?(?<${k}>\\S+(?: \\S+){0,3}?)`;
  if (SAO_TODAS.test(n)) return e({ fazer: 'ver' });
  if (/^(?:quais (?:sao )?)?(?:os )?meus combinados$|^(?:o que|oq) (?:eu )?(?:combinei|prometi)(?: com (?:as pessoas|alguem|todo mundo)| (?:pra|para) alguem)?$/.test(n)) return e({ fazer: 'ver', texto: 'combinados' });
  if (/^(?:quem (?:faz|vai fazer) (?:aniversario|anos)|(?:quais (?:sao )?(?:os )?)?proximos aniversarios|(?:tem )?algum aniversario)(?: .{2,30})?$/.test(n)) return e({ fazer: 'ver', texto: limpo });

  let m = ler(`^(?:quem (?:e|eh) ${N()}|(?:me )?(?:fala|fale|conta|conte|mostra|mostre|diz) (?:tudo )?(?:(?:o que (?:voce )?sabe )?(?:sobre|d[oa]) )(?<b>\\S+(?: \\S+){0,3})|(?:abre|abra|mostra|mostre|ver?) a ficha d[eoa] (?<c>\\S+(?: \\S+){0,3}))$`);
  if (m) { const nome = m.nome ?? m.b ?? m.c; return conhece(nome) ? e({ fazer: 'ver', nome: nome! }) : null; }
  m = ler(`^(?:(?:o que|oq) (?:(?:eu )?(?:combinei|prometi|acertei|fiquei de fazer) (?:com|para|pra|pro) (?:o |a )?(?<nome>\\S+(?: \\S+){0,3})|(?:o |a )?(?<b>\\S+(?: \\S+){0,3}?) (?:ficou de (?:fazer|me mandar|mandar)|me deve|prometeu))|(?:quando|que dia) (?:e|eh|cai) o aniversario d[eoa] (?<c>\\S+(?: \\S+){0,3})|(?:quando|que dia) (?:e que )?(?:o |a )?(?<d>\\S+(?: \\S+){0,3}?) (?:faz|vai fazer) (?:aniversario|anos)|quando (?:foi )?(?:(?:a )?(?:ultima vez )?que )?(?:eu )?falei com (?:o |a )?(?<f>\\S+(?: \\S+){0,3}?)(?: pela ultima vez)?)$`);
  if (m) { const nome = m.nome ?? m.b ?? m.c ?? m.d ?? m.f; return conhece(nome) ? e({ fazer: 'ver', nome: nome! }) : null; }

  m = ler(`^(?:o )?aniversario d[eoa] ${N().replace('(?:o |a )?', '')} (?:e|eh|cai|fica)(?: n?o| em)? (?<data>(?:dia )?\\S+(?: \\S+){0,4})$`) ?? ler(`^${N()} (?:faz (?:aniversario|anos)|nasceu)(?: no| em)? (?<data>(?:dia )?\\S+(?: \\S+){0,4})$`);
  if (m && serve(m.nome) && lerAniversario(m.data!, new Date())) return e({ fazer: 'guardar', nome: m.nome!, aniversario: m.data! });
  m = ler(`^${N()} (?:e|eh) (?:o |a )?(?<quem>(?:meu|minha|noss[oa]) (?:${RELACOES})(?: .{2,40})?)$`);
  if (m && serve(m.nome)) return e({ fazer: 'guardar', nome: m.nome!, quem: m.quem!.replace(/^(?:meu|minha|nosso|nossa) /i, '') });

  m = ler(`^(?:o |a )?(?:apelido d[eoa] )(?<nome>\\S+(?: \\S+){0,3}?) (?:e|eh) (?<apelido>\\S+(?: \\S+){0,2})$`);
  if (m && serve(m.nome)) return e({ fazer: 'guardar', nome: m.nome!, apelido: m.apelido! });
  m = ler(`^(?:o )?(?:telefone|numero|celular|whatsapp|zap|e-?mail|insta(?:gram)?|contato) d[eoa] (?<nome>\\S+(?: \\S+){0,3}?) (?:e|eh) (?<contato>(?=.*[\\d@]).{4,100})$`);
  if (m && serve(m.nome)) return e({ fazer: 'guardar', nome: m.nome!, contato: m.contato! });
  m = ler(`^(?:esquece|esqueca|apaga|apague) (?:(?:a ficha|tudo) (?:d[eoa]|sobre (?:o |a )?) ?|(?:o |a ))?(?<nome>\\S+(?: \\S+){0,3})$`);
  if (m && conhece(m.nome)) return e({ fazer: 'apagar', nome: m.nome! });

  m = ler(`^(?:eu )?(?:combinei|acertei) com ${N()}(?: (?:de|que(?: eu)?(?: vou| ia)?)|:|,) (?<texto>.{3,300})$`) ?? ler(`^(?:eu )?prometi (?:para|pra|pro|ao) ${N()}(?: (?:de|que(?: eu)?(?: vou| ia)?)|:|,) (?<texto>.{3,300})$`);
  if (m && serve(m.nome)) return e({ fazer: 'combinado', nome: m.nome!, texto: m.texto!, de: 'eu' });
  m = ler(`^${N()} (?:ficou de|prometeu(?: que vai)?|combinou de) (?<texto>.{3,300})$`);
  if (m && serve(m.nome)) return e({ fazer: 'combinado', nome: m.nome!, texto: m.texto!, de: 'ela' });
  m = ler(`^(?:ja )?(?:cumpri|fiz|resolvi) o (?:que (?:eu )?)?(?:combinado|combinei|prometi) (?:com|para|pra|pro) (?:o |a )?(?<nome>\\S+(?: \\S+){0,3})$`);
  if (m && conhece(m.nome)) return e({ fazer: 'feito', nome: m.nome! });
  m = ler(`^(?:eu )?(?:falei|conversei) (?:(?<antes>hoje|ontem) )?com ${N()} (?:(?<quando>hoje|ontem|agora) )?(?:sobre|a respeito d[eoa]|que) (?<texto>.{3,300})$`);
  if (m && serve(m.nome)) return e({ fazer: 'conversa', nome: m.nome!, texto: m.texto!, ...(/ontem/i.test(m.antes ?? m.quando ?? '') ? { ate: 'ontem' } : {}) });
  return null;
}

// ---------------------------------------------------------------- disco

const frase = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const data = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
const ID = /^[\w-]{1,64}$/;
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const lista = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Confere campo por campo. O que não tem a forma certa fica de fora. */
export function pessoasDoDisco(v: unknown): Pessoa[] {
  const vistos = new Set<string>();
  return lista(v).flatMap((p): Pessoa[] => {
    if (!id(p.id) || vistos.has(p.id) || !frase(p.nome, MAX_NOME)) return [];
    vistos.add(p.id);
    const a = p.aniversario as Aniversario | undefined;
    return [{
      id: p.id, nome: p.nome.trim(), criadaEm: data(p.criadaEm) ? p.criadaEm : new Date(0).toISOString(),
      ...(Array.isArray(p.apelidos) && p.apelidos.some((x) => frase(x, MAX_NOME)) ? { apelidos: p.apelidos.filter((x): x is string => frase(x, MAX_NOME)).slice(0, MAX_APELIDOS) } : {}),
      ...(frase(p.quem, MAX_QUEM) ? { quem: p.quem } : {}), ...(frase(p.contato, MAX_CONTATO) ? { contato: p.contato } : {}), ...(p.deFora === true ? { deFora: true as const } : {}),
      ...(a && typeof a === 'object' && existe(a) ? { aniversario: { dia: a.dia, mes: a.mes, ...(a.ano !== undefined ? { ano: a.ano } : {}) } } : {}),
      combinados: lista(p.combinados).slice(-4 * MAX_ITENS_DA_PESSOA).flatMap((c): Combinado[] => (id(c.id) && frase(c.texto, MAX_ITEM) ? [{
        id: c.id, texto: c.texto, de: c.de === 'ela' ? 'ela' : 'eu', criadoEm: data(c.criadoEm) ? c.criadoEm : new Date(0).toISOString(),
        ...(typeof c.ate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.ate) && data(c.ate) ? { ate: c.ate } : {}), ...(data(c.feitoEm) ? { feitoEm: c.feitoEm } : {}),
      }] : [])),
      notas: lista(p.notas).slice(-MAX_ITENS_DA_PESSOA).flatMap((x): NotaDePessoa[] => (id(x.id) && frase(x.texto, MAX_ITEM) && data(x.quando) ? [{ id: x.id, texto: x.texto, quando: x.quando, ...(x.conversa === true ? { conversa: true as const } : {}) }] : [])),
    }];
  }).slice(0, MAX_PESSOAS);
}
