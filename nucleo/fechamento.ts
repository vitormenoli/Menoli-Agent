import { falarQuando } from './datas';
import { procurarCaderno, somar } from './cadernos';
import { tempoCurto, type DoPrograma } from './diario';
import type { Novidade } from './fora';
import { CADERNO_DE_FOCO, falarMinutos } from './foco';
import { umaLinha } from './habilidades';
import { comAPessoa } from './objetivos';
import { pessoasNoPeriodo } from './pessoas';
import { limparPontas, normalizar, semGentileza } from './texto';
import { diaLocal } from './rotinas';
import type { Dados } from './tipos';

export type QueFecha = 'dia' | 'semana';
export interface Feito { texto: string; quem: 'voce' | 'menoli'; quando: string }
/** `id`: a tarefa, para os botões do cartão. */
export interface Falta { texto: string; id?: string; nota?: string }
export interface Vem { texto: string; /** Vazio quando o texto já diz. */ quando: string }
/** O que foi feito, o que ficou e o que vem, no fim do dia ou da semana. */
export interface Fechamento {
  que: QueFecha; nome: string; inicio: string;
  feito: Feito[]; falta: Falta[]; vem: Vem[];
  /** Quantos ficaram de fora de cada lista, nesta ordem. */
  mais: [number, number, number];
  /** Quanto foi feito em cada dia, de segunda a domingo. Só na semana. */
  porDia?: number[];
  /** Os programas do PC, com a memória do dia ligada. */
  pc?: { ms: number; programas: Array<{ programa: string; ms: number }> };
  /** Minutos em modo foco. */
  foco?: number;
}

const MAX_FEITO = 30, MAX_FALTA = 20, MAX_VEM = 12, DIA_MS = 86_400_000;
const dois = (n: number): string => String(n).padStart(2, '0');
const doMes = (d: Date): string => `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`;
const enumerar = (l: readonly string[]): string => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);

/** De madrugada, o dia que se fecha é o que passou. Na segunda, a semana também. */
export function periodoDoFechamento(que: QueFecha, agora: Date): { de: Date; ate: Date; vemAte: Date; nome: string } {
  const base = new Date(+agora - 5 * 3_600_000), dia = (n: number): Date => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
  if (que === 'dia') return { de: dia(0), ate: agora, vemAte: dia(2), nome: dia(0).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) };
  const passados = (base.getDay() + 6) % 7, segunda = passados === 0, de = dia(segunda ? -7 : -passados), domingo = dia(segunda ? -1 : 6 - passados);
  return { de, ate: segunda ? dia(0) : agora, vemAte: dia(segunda ? 7 : 14 - passados), nome: `Semana de ${doMes(de)} a ${doMes(domingo)}` };
}
/** Para quando o botão "Me lembra" deixa: a manhã do próximo dia, ou a da próxima segunda. */
export function lembrarQuando(que: QueFecha, agora: Date): Date {
  const base = new Date(+agora - 5 * 3_600_000);
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + (que === 'dia' ? 1 : 7 - ((base.getDay() + 6) % 7)), 9);
}

/** "Que horas são" e "abre o Spotify" passam pelo quadro, mas não são o que a pessoa quer lembrar do dia: dos pedidos, só os que deram trabalho. */
const UM_TRABALHO_MS = 60_000;
export function soTrabalho(l: readonly Novidade[], pedidos: ReadonlyArray<{ id: string; inicio: string; fim?: string; etapas?: readonly unknown[] }>): Novidade[] {
  const leves = new Set(pedidos.filter((p) => !p.etapas?.length && !(p.fim && Date.parse(p.fim) - Date.parse(p.inicio) >= UM_TRABALHO_MS)).map((p) => p.id));
  return l.filter((n) => n.grupo !== 'feito' || !leves.has(n.id));
}

export interface FontesDoFechamento {
  /** O que o Menoli fez sozinho ou com agentes, e o que dele espera a pessoa. */
  novidades?: readonly Novidade[];
  arquivos?: ReadonlyArray<{ titulo: string; quando: string }>;
  programas?: readonly DoPrograma[];
}

export function fechar(que: QueFecha, d: Readonly<Pick<Dados, 'tarefas' | 'compromissos' | 'lembretes' | 'objetivos' | 'pessoas'>> & Partial<Readonly<Pick<Dados, 'cadernos'>>>, agora: Date, f: FontesDoFechamento = {}): Fechamento {
  const { de, ate, vemAte, nome } = periodoDoFechamento(que, agora);
  const dentro = (iso: string | undefined): iso is string => { const t = iso ? Date.parse(iso) : NaN; return t >= +de && t < +ate; };
  // As ações soltas já aparecem como tarefas e arquivos.
  const dele = (f.novidades ?? []).filter((n) => n.de !== 'acoes' && n.de !== 'ronda' && n.de !== 'pagina' && dentro(n.quando));
  const feito: Feito[] = [
    ...d.tarefas.flatMap((t) => (t.feita && dentro(t.feitaEm) ? [{ texto: t.texto, quem: 'voce' as const, quando: t.feitaEm }] : [])),
    ...d.compromissos.flatMap((c) => (dentro(c.inicio) ? [{ texto: c.titulo, quem: 'voce' as const, quando: new Date(c.inicio).toISOString() }] : [])),
    ...dele.filter((n) => n.grupo === 'feito').map((n) => ({ texto: n.titulo, quem: 'menoli' as const, quando: n.quando })),
    ...(f.arquivos ?? []).filter((a) => dentro(a.quando)).map((a) => ({ texto: `Criei ${a.titulo}`, quem: 'menoli' as const, quando: a.quando })),
  ].map((x) => ({ ...x, texto: umaLinha(x.texto, 160) })).sort((a, b) => a.quando.localeCompare(b.quando));
  const falta: Falta[] = [
    ...dele.filter((n) => (n.grupo === 'precisa' && n.de === 'quadro') || n.grupo === 'erro').map((n) => ({ texto: umaLinha(n.titulo, 160), nota: n.grupo === 'erro' ? 'Não deu certo' : 'Espera você' })),
    ...d.objetivos.filter((o) => o.estado === 'andando').flatMap((o) => { const p = comAPessoa(o)[0]; return p ? [{ texto: umaLinha(p.nota || p.texto, 160), nota: umaLinha(o.titulo, 80) }] : []; }),
    ...d.tarefas.filter((t) => !t.feita).map((t) => { const dias = Math.floor((+agora - Date.parse(t.criadaEm)) / DIA_MS); return { id: t.id, texto: umaLinha(t.texto, 160), ...(dias >= 7 ? { nota: `Na lista há ${dias} dias` } : {}) }; }),
  ];
  const vira = (iso: string): boolean => { const t = Date.parse(iso); return t >= +agora && t < +vemAte; };
  const vem: Vem[] = [
    ...d.compromissos.filter((c) => vira(c.inicio)).map((c) => ({ texto: umaLinha(c.titulo, 160), quando: new Date(c.inicio).toISOString() })),
    // O que toca de hora em hora não é novidade de amanhã.
    ...d.lembretes.filter((l) => !l.avisado && !l.cada && vira(l.quando)).map((l) => ({ texto: `Lembrete: ${umaLinha(l.texto, 150)}`, quando: new Date(l.quando).toISOString() })),
  ].sort((a, b) => a.quando.localeCompare(b.quando));
  vem.push(...pessoasNoPeriodo(d.pessoas, agora, vemAte, agora).map((texto) => ({ texto: umaLinha(texto, 300), quando: '' })));
  // O foco da madrugada é do dia em que ela começou, como está no caderno.
  const foco = somar((procurarCaderno(d.cadernos ?? [], CADERNO_DE_FOCO)?.anotacoes ?? []).filter((a) => a.dia >= diaLocal(de) && (que === 'dia' ? a.dia <= diaLocal(agora) : a.dia < diaLocal(new Date(de.getFullYear(), de.getMonth(), de.getDate() + 7)))));
  const ms = (f.programas ?? []).reduce((s, p) => s + p.ms, 0);
  // No fim do dia interessa o que acabou de acontecer: se não couber, sai o mais antigo.
  const cabe = feito.slice(-MAX_FEITO);
  return {
    que, nome: nome.charAt(0).toUpperCase() + nome.slice(1), inicio: de.toISOString(), feito: cabe, falta: falta.slice(0, MAX_FALTA), vem: vem.slice(0, MAX_VEM),
    mais: [feito.length - cabe.length, Math.max(0, falta.length - MAX_FALTA), Math.max(0, vem.length - MAX_VEM)],
    ...(que === 'semana' ? { porDia: Array.from({ length: 7 }, (_, i) => { const a = new Date(de.getFullYear(), de.getMonth(), de.getDate() + i), b = new Date(de.getFullYear(), de.getMonth(), de.getDate() + i + 1); return feito.filter((x) => { const t = Date.parse(x.quando); return t >= +a && t < +b; }).length; }) } : {}),
    ...(ms > 0 ? { pc: { ms, programas: (f.programas ?? []).slice(0, 4).map(({ programa, ms: quanto }) => ({ programa: umaLinha(programa, 60), ms: quanto })) } } : {}),
    ...(foco > 0 ? { foco } : {}),
  };
}

const soma = (l: readonly unknown[], mais: number): number => l.length + mais;
const coisas = (n: number): string => (n === 1 ? '1 coisa feita' : `${n} coisas feitas`);
export const dizerVem = (v: Vem, agora: Date): string => (v.quando ? `${v.texto}, ${falarQuando(new Date(v.quando), agora)}` : v.texto);
export const falarPc = (pc: NonNullable<Fechamento['pc']>): string => `${tempoCurto(pc.ms)} no PC. Mais tempo em ${enumerar(pc.programas.map((p) => `${p.programa} (${tempoCurto(p.ms)})`))}.`;

/** `curto` acompanha o cartão. `cheio` é para quem não vê a tela, e `fala` é para ouvir. */
export function contarFechamento(f: Fechamento, agora: Date): { curto: string; cheio: string; fala: string } {
  const [feitas, faltam, vem] = [soma(f.feito, f.mais[0]), soma(f.falta, f.mais[1]), soma(f.vem, f.mais[2])];
  const quando = f.que === 'dia' ? 'Hoje' : 'Na semana';
  const curto = feitas || faltam ? `${quando}: ${feitas ? coisas(feitas) : 'nada anotado como feito'}${faltam ? `${feitas ? ' e' : ', e'} ${faltam} para depois` : ''}.` : `${quando} não tenho nada anotado: nenhuma tarefa feita e nada para depois.`;
  const bloco = (titulo: string, linhas: string[], mais: number): string[] => (linhas.length ? [`**${titulo}**`, ...linhas.map((l) => `- ${l}`), ...(mais ? [`- E mais ${mais}.`] : [])] : []);
  const seu = f.feito.filter((x) => x.quem === 'voce').map((x) => x.texto), dele = f.feito.filter((x) => x.quem === 'menoli').map((x) => x.texto);
  const cheio = [
    `${f.nome}. ${curto}`,
    ...bloco('Você fez', seu, dele.length ? 0 : f.mais[0]), ...bloco('Eu fiz', dele, f.mais[0]),
    ...bloco('Ficou para depois', f.falta.map((x) => `${x.texto}${x.nota ? ` (${x.nota.charAt(0).toLowerCase()}${x.nota.slice(1)})` : ''}`), f.mais[1]),
    ...bloco('O que vem', f.vem.map((v) => dizerVem(v, agora)), f.mais[2]),
    ...(f.foco ? [`${falarMinutos(f.foco)} em foco.`] : []), ...(f.pc ? [falarPc(f.pc)] : []),
  ].join('\n');
  const exemplos = (l: readonly string[], n: number): string => (n <= 2 ? `: ${enumerar(l)}` : `, como ${enumerar(l.slice(0, 2))}`);
  const fala = [
    feitas ? `${f.que === 'dia' ? 'Hoje' : 'Nesta semana'} ${feitas === 1 ? 'foi 1 coisa feita' : `foram ${feitas} coisas feitas`}${exemplos(f.feito.map((x) => x.texto), feitas)}.` : '',
    f.foco ? `Você ficou ${falarMinutos(f.foco)} em foco.` : '',
    faltam ? `${faltam === 1 ? 'Ficou 1' : `Ficaram ${faltam}`} para depois${exemplos(f.falta.map((x) => x.texto), faltam)}.` : '',
    vem ? `O próximo é ${dizerVem(f.vem[0]!, agora)}.` : '',
  ].filter(Boolean).join(' ');
  return { curto, cheio, fala: fala || curto };
}

const linha = (v: unknown, max: number): string => (typeof v === 'string' ? umaLinha(v, max) : '');
const data = (v: unknown): string => (typeof v === 'string' && v.length <= 30 && !Number.isNaN(Date.parse(v)) ? v : '');
const conta = (v: unknown): number => (Number.isSafeInteger(v) && Number(v) > 0 ? Math.min(Number(v), 9999) : 0);
/** O que veio do disco pode ter sido mexido. */
export function conferirFechamento(v: unknown): Fechamento | null {
  const f = Object(v) as Partial<Fechamento>, lista = <T,>(l: unknown, max: number, um: (x: Record<string, unknown>) => T | null): T[] => (Array.isArray(l) ? l : []).slice(0, max).flatMap((x) => { const y = um(Object(x) as Record<string, unknown>); return y ? [y] : []; });
  const nome = linha(f.nome, 60), inicio = data(f.inicio);
  if ((f.que !== 'dia' && f.que !== 'semana') || !nome || !inicio) return null;
  const pc = Object(f.pc) as Partial<NonNullable<Fechamento['pc']>>, programas = lista(pc.programas, 4, (p) => (linha(p.programa, 60) && Number(p.ms) > 0 ? { programa: linha(p.programa, 60), ms: Number(p.ms) } : null));
  const mais = Array.isArray(f.mais) ? f.mais : [];
  return {
    que: f.que, nome, inicio, mais: [conta(mais[0]), conta(mais[1]), conta(mais[2])],
    feito: lista(f.feito, MAX_FEITO, (x) => (linha(x.texto, 160) && data(x.quando) ? { texto: linha(x.texto, 160), quem: x.quem === 'menoli' ? 'menoli' as const : 'voce' as const, quando: data(x.quando) } : null)),
    falta: lista(f.falta, MAX_FALTA, (x) => (linha(x.texto, 160) ? { texto: linha(x.texto, 160), ...(linha(x.id, 64) ? { id: linha(x.id, 64) } : {}), ...(linha(x.nota, 80) ? { nota: linha(x.nota, 80) } : {}) } : null)),
    vem: lista(f.vem, MAX_VEM + 2, (x) => (linha(x.texto, 300) ? { texto: linha(x.texto, 300), quando: data(x.quando) } : null)),
    ...(f.que === 'semana' && Array.isArray(f.porDia) && f.porDia.length === 7 ? { porDia: f.porDia.map(conta) } : {}),
    ...(Number(pc.ms) > 0 && programas.length ? { pc: { ms: Number(pc.ms), programas } } : {}),
    ...(conta(f.foco) ? { foco: conta(f.foco) } : {}),
  };
}

const FECHA = /^(?:(?:vamos|bora|quero|pode|vou|me ajuda a) )?(?:fech(?:a|ar|e|ando)|encerr(?:a|ar|e|ando)|termin(?:a|ar|e|ando)|finaliz(?:a|ar|e|ando)) (?:o |a |meu |minha |o meu |a minha )?(dia|semana|expediente)(?: (?:de hoje|de trabalho|comigo|agora|ai|por hoje))?$/;
const ACABOU = /^(?:acabei|terminei|encerrei|fechei|por hoje (?:e|chega)) (?:por hoje|so|(?:o |meu |o meu )?(?:dia|expediente)|(?:a |minha |a minha )?(semana))(?: (?:de hoje|de trabalho))?$/;
const BALANCO = /^(?:(?:me )?(?:faz|faca|fazer|da|mostra|quero|conta) )?(?:um |o )?(?:(?:fechamento|balanco) d[eoa] (?:meu |minha )?(dia|semana)|(?:resumo|resumao) d[ea] (?:minha |ess[ae] )?(semana))$/;
const SEMANA_DITA = /^(?:como foi (?:a )?minha semana|(?:me (?:fala|diz|conta|mostra) )?o que (?:e que |que |foi que )?eu (?:fiz|terminei|conclui) (?:n?ess[ae]|n?est[ae]|na|durante a) semana)$/;
/** "Fecha o dia", "vamos encerrar o expediente", "balanço da semana", "como foi minha semana". */
export function interpretarFechamento(texto: string): { acao: 'meu_dia'; args: { fechar: QueFecha } } | null {
  if (texto.length > 90) return null;
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/[,?!.]/g, '').replace(/\s+/g, ' ').trim();
  const m = FECHA.exec(n) ?? BALANCO.exec(n) ?? ACABOU.exec(n);
  if (m) return { acao: 'meu_dia', args: { fechar: m[1] === 'semana' || m[2] === 'semana' ? 'semana' : 'dia' } };
  return SEMANA_DITA.test(n) ? { acao: 'meu_dia', args: { fechar: 'semana' } } : null;
}
