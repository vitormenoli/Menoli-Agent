import { ferramentaDeSorteio } from '../acaso';
import { falarDia, lerDia } from '../calendario';
import { falarHoraEm } from '../fusos';
import { AVISA_ANTES, avisarQue, extrairQuando, falarAntes, MAIOR_ANTES, falarQuando, falarRepeticao, horaDita, lerPeriodo, type Periodo, novoHorario, proximaVez } from '../datas';
import type { DoPrograma } from '../diario';
import { esquema } from '../esquema';
import { contarFechamento, fechar, periodoDoFechamento } from '../fechamento';
import { estudoDeHoje } from '../estudo';
import type { Novidade } from '../fora';
import { comAPessoa } from '../objetivos';
import { pessoasDeHoje, pessoasNoPeriodo } from '../pessoas';
import { limparPontas, normalizar } from '../texto';
import { novoId, type Compromisso, type Dados, type Lembrete, type Tarefa } from '../tipos';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const enumerar = (itens: string[]) => (itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`);

const LIGACAO = new Set('o a os as um uma d de do da dos das com para pra pro no na em meu minha aquele aquela esse essa tarefa lembrete compromisso'.split(' '));
const mesmaRaiz = (a: string, b: string): boolean => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a === b || (i >= 4 && i >= a.length - 1 && Math.abs(a.length - b.length) <= 2);
};
export function parecido<T>(lista: T[], texto: (t: T) => string, procurado: string, oque: string): T {
  const alvo = limparPontas(normalizar(procurado));
  const exato = lista.filter((t) => limparPontas(normalizar(texto(t))) === alvo);
  let achados = exato.length ? exato : lista.filter((t) => normalizar(texto(t)).includes(alvo));
  if (!achados.length) {
    // "A da luz" e "reunião da Bia" são "pagar a luz" e "Reunião com a Bia".
    const palavras = alvo.split(/[^a-z0-9]+/).filter((p) => p && !LIGACAO.has(p));
    if (palavras.length) achados = lista.filter((t) => { const tem = new Set(normalizar(texto(t)).split(/[^a-z0-9]+/)); return palavras.every((p) => tem.has(p)); });
    // "O lembrete do almoço" é o "almoçar".
    if (palavras.length && !achados.length) achados = lista.filter((t) => { const tem = normalizar(texto(t)).split(/[^a-z0-9]+/); return palavras.every((p) => tem.some((x) => mesmaRaiz(p, x))); });
  }
  if (!achados.length) throw new ErroFerramenta(`Não achei ${oque} com "${procurado}".`);
  if (achados.length > 1 && !exato.length) throw new ErroFerramenta(`Achei mais de um: ${enumerar(achados.slice(0, 4).map((a) => `"${texto(a)}"`))}. Qual deles?`);
  return achados[0]!;
}

/** Aceita data em ISO (o que a IA manda) ou em português ("amanhã às 9"). Se a pessoa disse a hora, vale a dela: modelo pequeno erra a conta. */
function lerQuando(valor: string, ctx: Contexto): Date {
  const dita = ctx.origem === 'ia' ? horaDita(ctx.pedido, ctx.agora()) : null;
  if (dita) return dita;
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor) ? new Date(valor) : null;
  const d = iso && !Number.isNaN(iso.getTime()) ? iso : extrairQuando(valor, ctx.agora())?.quando;
  if (!d) throw new ErroFerramenta('Não entendi o horário. Diga, por exemplo, "amanhã às 9".');
  return d;
}

const mesmoDia = (iso: string, d: Date) => new Date(iso).toDateString() === d.toDateString();
const hora = (iso: string) => falarQuando(new Date(iso), new Date(iso)).replace('hoje às ', '');
const ordenar = (a: Compromisso, b: Compromisso) => a.inicio.localeCompare(b.inicio);

export const saudacao = (h: Date): string => (h.getHours() < 5 ? 'Boa madrugada' : h.getHours() < 12 ? 'Bom dia' : h.getHours() < 18 ? 'Boa tarde' : 'Boa noite');

/** Vazio quando não tem nada pendente. */
const pendentes = (d: Readonly<Dados>): string => {
  const tar = d.tarefas.filter((t) => !t.feita);
  return tar.length ? `${plural(tar.length, 'tarefa pendente', 'tarefas pendentes')}: ${enumerar(tar.slice(0, 5).map((t) => t.texto))}${tar.length > 5 ? ', entre outras' : ''}.` : '';
};

/** Vazio quando não tem nada marcado. */
export function resumoDeHoje(d: Readonly<Dados>, h: Date): string {
  const comp = d.compromissos.filter((c) => mesmoDia(c.inicio, h) && new Date(c.inicio) >= h);
  const lem = d.lembretes.filter((l) => !l.avisado && mesmoDia(l.quando, h));
  const partes: string[] = [];
  const tarefas = pendentes(d);
  if (comp.length) partes.push(`Na agenda: ${enumerar(comp.map((c) => `${c.titulo} às ${hora(c.inicio)}`))}.`);
  if (lem.length) partes.push(`Vou te lembrar de: ${enumerar(lem.map((l) => `${l.texto} às ${hora(l.quando)}`))}.`);
  if (tarefas) partes.push(tarefas);
  partes.push(...pessoasDeHoje(d.pessoas, h));
  const estudo = estudoDeHoje(d.baralhos, h);
  if (estudo) partes.push(`Você tem ${estudo}.`);
  if (!comp.length) {
    const prox = d.compromissos.find((c) => new Date(c.inicio) > h);
    if (prox) partes.push(`Seu próximo compromisso é ${prox.titulo}, ${falarQuando(new Date(prox.inicio), h)}.`);
  }
  const esperam = d.objetivos.filter((o) => o.estado === 'andando').flatMap((o) => { const p = comAPessoa(o)[0]; return p ? [`${p.nota || p.texto} (${o.titulo})`] : []; });
  if (esperam.length) partes.push(`Nos seus objetivos, falta você: ${enumerar(esperam.slice(0, 3))}${esperam.length > 3 ? `, e mais ${esperam.length - 3}` : ''}.`);
  return partes.join(' ');
}

/** O que está marcado em outro dia ou em vários. Lembrete que repete entra em cada dia dele. */
export function agendaDe(d: Readonly<Dados>, { de, ate, nome }: Periodo, agora: Date): string {
  const marcados = d.compromissos.map((c) => ({ quando: new Date(c.inicio), texto: c.titulo }));
  for (const l of d.lembretes.filter((x) => !x.avisado)) {
    const quando = new Date(l.quando);
    // Vinte avisos do mesmo dia esconderiam o resto da agenda.
    if (l.cada) { if (quando < ate) marcados.push({ quando: quando < de ? de : quando, texto: `lembrete de ${l.texto} ${falarRepeticao(l)}` }); continue; }
    for (let q: Date | null = quando; q && q < ate; q = proximaVez({ ...l, quando: q.toISOString() }, q)) marcados.push({ quando: q, texto: `lembrete de ${l.texto}` });
  }
  const lista = marcados.filter((m) => m.quando >= de && m.quando < ate).sort((a, b) => a.quando.getTime() - b.quando.getTime());
  const umDia = ate.getTime() - de.getTime() < 36 * 3_600_000;
  // Tarefa não tem dia. Em um período que começa hoje, como "essa semana", ela também é o que falta fazer.
  const tarefas = !umDia && de <= agora ? pendentes(d) : '';
  const comTarefas = (t: string) => [t, ...pessoasNoPeriodo(d.pessoas, de, ate, agora), tarefas].filter(Boolean).join(' ');
  if (!lista.length) return comTarefas(`${nome}: nada marcado.`);
  const [mostra, resto] = [lista.slice(0, 12), lista.length - 12];
  return comTarefas(`${nome}: ${enumerar(mostra.map((m) => `${m.texto}${umDia ? ` às ${hora(m.quando.toISOString())}` : `, ${falarQuando(m.quando, agora)}`}`))}${resto > 0 ? `, e mais ${resto}` : ''}.`);
}

const SE_REPETE = /\b(?:todo (?:santo )?dia|todos os (?:dias|domingos|sabados)|toda semana|todo mes|todas as (?:segundas|tercas|quartas|quintas|sextas)|tod[oa] (?:domingo|segunda|terca|quarta|quinta|sexta|sabado)|diariamente|semanalmente|mensalmente)\b/;
/** "Marca dentista sexta e me lembra todo dia de beber água": o que se repete é a água, e não o dentista. */
function repete(pedido: string, titulo: string): boolean {
  const parte = normalizar(pedido).split(/[,;.]| e /).find((t) => SE_REPETE.test(t));
  const deste = () => normalizar(titulo).split(/\s+/).some((p) => p.length > 3 && parte!.includes(p));
  return parte !== undefined && (deste() || !/\b(?:lembr|avis|marc|agend|coloc|cri[ae])/.test(parte));
}
const PEDE_NOVO = /\b(?:marc\w+|agend\w+|cri[ae]\w*|anot\w+|coloc\w+|poe|ponha|bota\w*|adicion\w+|outr[oa]s?|tambem|mais um\w*|todo|toda)\b/;

const lerMinutos = (v: unknown): number => {
  if (!Number.isInteger(v) || Number(v) < 0 || Number(v) > MAIOR_ANTES) throw new ErroFerramenta('O aviso pode ser de 0 minutos até 7 dias antes.');
  return Number(v);
};

/** O que só o aplicativo do PC sabe contar no fim do dia. */
export interface PartesDoDia { novidades?(de: Date, ate: Date): Novidade[]; programas?(de: Date, ate: Date): DoPrograma[] }

export function ferramentasDoDia(p: PartesDoDia = {}): Ferramenta[] {
  return [
    {
      nome: 'que_horas', titulo: 'Dizer as horas', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Diz a data e a hora de agora, aqui ou em outra cidade.', parametros: esquema({ lugar: { type: 'string', description: 'Outra cidade ou país. Vazio: aqui', maxLength: 80 } }),
      executar: (a, ctx) => {
        const d = ctx.agora();
        if (a.lugar) {
          const la = falarHoraEm(String(a.lugar), d);
          if (!la) throw new ErroFerramenta('Não sei o fuso desse lugar. Diga uma cidade grande ou o país.');
          return { texto: la };
        }
        const m = d.getMinutes();
        return { texto: `${d.getHours() === 1 ? 'É' : 'São'} ${d.getHours()}h${m ? String(m).padStart(2, '0') : ''}, ${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}.` };
      },
    },
    {
      nome: 'criar_tarefa', titulo: 'Criar tarefa', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Adiciona uma tarefa à lista de coisas a fazer.',
      parametros: esquema({ texto: { type: 'string', description: 'A tarefa, curta', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito, agora, origem, externo }) => {
        // O texto pode ter saído de um site que a IA leu: ele não trabalha nela sem um clique.
        const t: Tarefa = { id: novoId(), texto: String(a.texto), feita: false, criadaEm: agora().toISOString(), ...(origem === 'ia' && externo ? { deFora: true as const } : {}) };
        deposito.mudar((d) => d.tarefas.push(t));
        return { texto: `Anotei a tarefa: ${t.texto}.`, desfazer: () => { deposito.mudar((d) => { d.tarefas = d.tarefas.filter((x) => x.id !== t.id); }); return `Tirei a tarefa "${t.texto}".`; } };
      },
    },
    {
      nome: 'listar_tarefas', titulo: 'Ler as tarefas', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Lista as tarefas que ainda faltam.', parametros: esquema(),
      executar: (_a, { deposito }) => {
        const f = deposito.ler().tarefas.filter((t) => !t.feita);
        return { texto: f.length ? `Você tem ${plural(f.length, 'tarefa', 'tarefas')}: ${enumerar(f.slice(0, 12).map((t) => `${t.texto}${t.adianto?.estado === 'pronto' ? ' (já adiantei)' : ''}`))}.` : 'Nenhuma tarefa pendente.' };
      },
    },
    {
      nome: 'concluir_tarefa', titulo: 'Concluir tarefa', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Marca uma tarefa como feita, procurando pelo texto.',
      parametros: esquema({ texto: { type: 'string', description: 'Texto ou parte do texto da tarefa', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito, agora }) => {
        const t = parecido(deposito.ler().tarefas.filter((x) => !x.feita), (x) => x.texto, String(a.texto), 'tarefa pendente');
        deposito.mudar(() => { t.feita = true; t.feitaEm = agora().toISOString(); });
        return { texto: `Feito: ${t.texto}.`, desfazer: () => { deposito.mudar(() => { t.feita = false; delete t.feitaEm; }); return `"${t.texto}" voltou para a lista.`; } };
      },
    },
    {
      nome: 'apagar_tarefa', titulo: 'Apagar tarefa', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Apaga uma tarefa da lista, sem marcar como feita.',
      parametros: esquema({ texto: { type: 'string', description: 'Texto ou parte do texto da tarefa', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito }) => {
        const t = parecido(deposito.ler().tarefas, (x) => x.texto, String(a.texto), 'tarefa');
        deposito.mudar((d) => { d.tarefas = d.tarefas.filter((x) => x !== t); });
        return { texto: `Apaguei a tarefa "${t.texto}".`, desfazer: () => { deposito.mudar((d) => d.tarefas.push(t)); return `"${t.texto}" voltou para a lista.`; } };
      },
    },
    {
      nome: 'criar_lembrete', titulo: 'Criar lembrete', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Avisa a pessoa em um horário. Use para "me lembra de...".',
      parametros: esquema({
        texto: { type: 'string', description: 'O que lembrar', maxLength: 300 },
        quando: { type: 'string', description: 'Data e hora locais em ISO (2026-01-31T15:00:00) ou em português ("daqui a 10 minutos")', maxLength: 80 },
        repetir: { type: 'string', description: 'Só se for repetido', enum: ['diario', 'semanal', 'mensal'] },
        cada: { type: 'number', description: 'Minutos entre os avisos: 60 é "de hora em hora"' },
        entre: { type: 'string', description: 'Com cada, as horas do dia, como 8-18', maxLength: 10 },
      }, ['texto', 'quando']),
      executar: (a, ctx) => {
        const quando = lerQuando(String(a.quando), ctx);
        if (quando.getTime() < ctx.agora().getTime() - 60_000) throw new ErroFerramenta('Esse horário já passou.');
        const l: Lembrete = { id: novoId(), texto: String(a.texto), quando: quando.toISOString(), avisado: false };
        if (a.cada !== undefined) {
          const cada = Math.round(Number(a.cada));
          if (!(cada >= 1 && cada <= 1440)) throw new ErroFerramenta('O intervalo vai de 1 minuto a 24 horas.');
          l.cada = cada;
          const [de, ate] = /^(\d{1,2})\D+(\d{1,2})/.exec(String(a.entre ?? ''))?.slice(1).map(Number) ?? [];
          if (de !== undefined && ate !== undefined && de < 24 && ate < 24 && de !== ate) l.entre = [de, ate];
        } else if (a.repetir) { l.repetir = a.repetir as NonNullable<Lembrete['repetir']>; if (l.repetir === 'mensal') l.noDia = quando.getDate(); }
        ctx.deposito.mudar((d) => d.lembretes.push(l));
        const vezes = l.repetir === 'diario' ? ', e todo dia nesse horário' : l.repetir || l.cada ? `, e depois ${falarRepeticao(l)}` : '';
        return { texto: `Combinado, te lembro ${falarQuando(quando, ctx.agora())}${vezes}: ${l.texto}.`, desfazer: () => { ctx.deposito.mudar((d) => { d.lembretes = d.lembretes.filter((x) => x.id !== l.id); }); return 'Cancelei o lembrete.'; } };
      },
    },
    ferramentaDeSorteio(),
    {
      nome: 'calendario', titulo: 'Olhar o calendário', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Diz o dia da semana de uma data ou feriado e quantos dias faltam. Não calcule de cabeça.',
      parametros: esquema({ data: { type: 'string', description: 'Como "7 de setembro de 2027" ou "Páscoa"', maxLength: 80 } }, ['data']),
      executar: (a, { agora }) => {
        const d = lerDia(String(a.data), agora());
        if (!d) throw new ErroFerramenta('Não entendi a data. Diga, por exemplo, "7 de setembro de 2027" ou "Natal".');
        return { texto: falarDia(d, agora()) };
      },
    },
    {
      nome: 'listar_lembretes', titulo: 'Ler os lembretes', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Lista os lembretes que ainda vão tocar.', parametros: esquema(),
      executar: (_a, ctx) => {
        const l = ctx.deposito.ler().lembretes.filter((x) => !x.avisado).sort((x, y) => x.quando.localeCompare(y.quando));
        return { texto: l.length ? `Lembretes: ${enumerar(l.slice(0, 10).map((x) => `${x.texto}, ${falarQuando(new Date(x.quando), ctx.agora())}${x.cada || x.repetir ? `, ${falarRepeticao(x)}` : ''}`))}.` : 'Nenhum lembrete marcado.' };
      },
    },
    {
      nome: 'cancelar_lembrete', titulo: 'Cancelar lembrete', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Cancela um lembrete, procurando pelo texto.',
      parametros: esquema({ texto: { type: 'string', description: 'Texto ou parte do texto do lembrete', maxLength: 300 } }, ['texto']),
      executar: (a, { deposito }) => {
        const l = parecido(deposito.ler().lembretes.filter((x) => !x.avisado), (x) => x.texto, String(a.texto), 'lembrete');
        deposito.mudar((d) => { d.lembretes = d.lembretes.filter((x) => x !== l); });
        return { texto: `Cancelei o lembrete "${l.texto}".`, desfazer: () => { deposito.mudar((d) => d.lembretes.push(l)); return `O lembrete "${l.texto}" voltou.`; } };
      },
    },
    {
      nome: 'criar_compromisso', titulo: 'Marcar na agenda', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Marca um compromisso de um dia só na agenda local (não mexe no Google Agenda). O que se repete é criar_lembrete.',
      parametros: esquema({
        titulo: { type: 'string', description: 'Nome do compromisso', maxLength: 200 },
        inicio: { type: 'string', description: 'Data e hora locais em ISO ou em português', maxLength: 80 },
        avisar: { type: 'number', description: `Minutos antes para avisar. Padrão: ${AVISA_ANTES}` },
      }, ['titulo', 'inicio']),
      executar: (a, ctx) => {
        if (ctx.origem === 'ia' && repete(ctx.pedido, String(a.titulo))) throw new ErroFerramenta('A agenda guarda um dia só. Como isto se repete, use criar_lembrete com repetir.');
        const inicio = lerQuando(String(a.inicio), ctx);
        // Uma IA pequena marca de novo quando a pessoa só quis mudar a hora, e a agenda fica com vários iguais.
        const igual = ctx.origem === 'ia' && !PEDE_NOVO.test(normalizar(ctx.pedido)) ? ctx.deposito.ler().compromissos.find((x) => normalizar(x.titulo) === normalizar(String(a.titulo)).trim() && new Date(x.inicio) > ctx.agora()) : undefined;
        if (igual) throw new ErroFerramenta(`${igual.titulo} já está na agenda, ${falarQuando(new Date(igual.inicio), ctx.agora())}. Para mudar o horário, use remarcar.`);
        const c: Compromisso = { id: novoId(), titulo: String(a.titulo), inicio: inicio.toISOString() };
        const antes = a.avisar === undefined ? AVISA_ANTES : lerMinutos(a.avisar);
        const avisar = avisarQue(inicio, antes, ctx.agora());
        if (avisar !== AVISA_ANTES) c.avisar = avisar;
        if (a.avisar === undefined && avisar !== AVISA_ANTES) c.curto = true;
        ctx.deposito.mudar((d) => { d.compromissos.push(c); d.compromissos.sort(ordenar); });
        return { texto: `Marquei ${c.titulo}, ${falarQuando(inicio, ctx.agora())}.${a.avisar === undefined ? '' : ` Aviso ${falarAntes(avisar)}.`}`, desfazer: () => { ctx.deposito.mudar((d) => { d.compromissos = d.compromissos.filter((x) => x.id !== c.id); }); return `Desmarquei ${c.titulo}.`; } };
      },
    },
    {
      nome: 'cancelar_compromisso', titulo: 'Desmarcar da agenda', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Remove um compromisso da agenda local, procurando pelo nome.',
      parametros: esquema({ titulo: { type: 'string', description: 'Nome ou parte do nome', maxLength: 200 } }, ['titulo']),
      executar: (a, { deposito }) => {
        const c = parecido(deposito.ler().compromissos, (x) => x.titulo, String(a.titulo), 'compromisso');
        deposito.mudar((d) => { d.compromissos = d.compromissos.filter((x) => x !== c); });
        return { texto: `Desmarquei ${c.titulo}.`, desfazer: () => { deposito.mudar((d) => { d.compromissos.push(c); d.compromissos.sort(ordenar); }); return `${c.titulo} voltou para a agenda.`; } };
      },
    },
    {
      nome: 'remarcar', titulo: 'Mudar o horário', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Muda o dia ou a hora de um compromisso ou lembrete que já existe, ou quanto tempo antes avisar.',
      parametros: esquema({
        texto: { type: 'string', description: 'Nome ou parte do nome', maxLength: 300 },
        quando: { type: 'string', description: 'Como "16h", "sexta às 10h" ou "uma hora mais tarde"', maxLength: 80 },
        avisar: { type: 'number', description: 'Só para compromisso: minutos antes para avisar' },
      }, ['texto']),
      executar: (a, ctx) => {
        const h = ctx.agora();
        const { compromissos, lembretes } = ctx.deposito.ler();
        if (a.avisar !== undefined && !a.quando) {
          const c = parecido(compromissos.filter((x) => new Date(x.inicio) > h), (x) => x.titulo, String(a.texto), 'compromisso');
          const minutos = lerMinutos(a.avisar);
          if (avisarQue(new Date(c.inicio), minutos, h) !== minutos) throw new ErroFerramenta(`${c.titulo} é ${falarQuando(new Date(c.inicio), h)}: ${falarAntes(minutos)} já passou.`);
          const trocar = (novo: Compromisso) => ctx.deposito.mudar((d) => { d.compromissos = d.compromissos.map((x) => (x.id === c.id ? novo : x)); });
          trocar({ id: c.id, titulo: c.titulo, inicio: c.inicio, avisar: minutos });
          return { texto: `Combinado: te aviso ${falarAntes(minutos)} de ${c.titulo}, ${falarQuando(new Date(c.inicio), h)}.`, desfazer: () => { trocar(c); return `O aviso de ${c.titulo} voltou a ser ${falarAntes(c.avisar ?? AVISA_ANTES)}.`; } };
        }
        if (!a.quando) throw new ErroFerramenta('Para quando? Diga, por exemplo, "para 16h" ou "para sexta às 10h".');
        type Item = { nome: string; antes: string; por(iso: string): void };
        const itens: Item[] = [
          ...compromissos.filter((c) => new Date(c.inicio).getTime() > h.getTime() - 12 * 3_600_000).map((c): Item => ({ nome: c.titulo, antes: c.inicio, por: (iso) => ctx.deposito.mudar((d) => {
            const antes = a.avisar !== undefined ? lerMinutos(a.avisar) : c.curto ? AVISA_ANTES : c.avisar ?? AVISA_ANTES;
            const avisar = avisarQue(new Date(iso), antes, h);
            d.compromissos = d.compromissos.map((x) => (x.id !== c.id ? x : iso === c.inicio ? c : { id: c.id, titulo: c.titulo, inicio: iso, ...(avisar === AVISA_ANTES ? {} : { avisar }), ...(a.avisar === undefined && antes === AVISA_ANTES && avisar !== antes ? { curto: true as const } : {}) })).sort(ordenar);
          }) })),
          ...lembretes.filter((l) => !l.avisado).map((l): Item => ({ nome: l.texto, antes: l.quando, por: (iso) => ctx.deposito.mudar((d) => { d.lembretes = d.lembretes.map((x) => (x.id === l.id ? { ...x, quando: iso, ...(x.repetir === 'mensal' ? { noDia: new Date(iso).getDate() } : {}) } : x)); }) })),
        ];
        const item = parecido(itens, (i) => i.nome, String(a.texto), 'compromisso nem lembrete');
        const novo = novoHorario(new Date(item.antes), String(a.quando), h, /\b(?:antecip\w+|adiant\w+)\b/.test(normalizar(ctx.pedido)));
        if (!novo) throw new ErroFerramenta('Não entendi o novo horário. Diga, por exemplo, "para 16h" ou "para sexta às 10h".');
        if (novo.getTime() < h.getTime() - 60_000) throw new ErroFerramenta(`Assim ficaria ${falarQuando(novo, h)}, e esse horário já passou.`);
        item.por(novo.toISOString());
        return { texto: `Mudei ${item.nome}: era ${falarQuando(new Date(item.antes), h)}, agora é ${falarQuando(novo, h)}.`, desfazer: () => { item.por(item.antes); return `${item.nome} voltou para ${falarQuando(new Date(item.antes), ctx.agora())}.`; } };
      },
    },
    {
      nome: 'meu_dia', titulo: 'Resumo do dia', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Diz os compromissos, lembretes e tarefas de hoje, ou o que está marcado em outro dia ou na semana. Também fecha o dia ou a semana.',
      parametros: esquema({
        quando: { type: 'string', description: 'Outro dia ou período, como "amanhã", "sexta", "05/01" ou "semana que vem". Vazio: hoje', maxLength: 60 },
        fechar: { type: 'string', description: 'Só para encerrar: mostra o que foi feito, o que ficou para depois e o que vem', enum: ['dia', 'semana'] },
      }),
      executar: (a, { deposito, agora, deLonge, origem }) => {
        const h = agora();
        if (a.fechar === 'dia' || a.fechar === 'semana') {
          const { de, ate } = periodoDoFechamento(a.fechar, h);
          const arquivos = deposito.lembrancas.todas().flatMap((l) => { const d = new Date(l.quando.replace(' ', 'T')); return l.tipo === 'arquivo' && l.trocada === null && !Number.isNaN(+d) ? [{ titulo: l.titulo, quando: d.toISOString() }] : []; });
          const fechamento = fechar(a.fechar, deposito.ler(), h, { novidades: p.novidades?.(de, ate) ?? [], arquivos, programas: p.programas?.(de, ate) ?? [] });
          const { curto, cheio, fala } = contarFechamento(fechamento, h);
          return {
            resumo: fechamento.nome, texto: deLonge ? cheio : curto, fala, fechamento,
            // Sem a IA no meio, isto fica na conversa como o que ele disse, e não pode levar ordem para ela.
            paraIa: origem !== 'ia' ? cheio : `${cheio}\n${deLonge ? 'A pessoa só vê o que você escrever.' : 'A lista já está na tela da pessoa, com botões para concluir e para lembrar depois. Não repita a lista: responda em uma ou duas frases.'}`,
          };
        }
        const quando = String(a.quando ?? '').trim();
        const periodo = quando ? lerPeriodo(quando, h) : null;
        if (quando && !periodo) throw new ErroFerramenta('Não entendi o dia. Diga, por exemplo, "amanhã", "sexta" ou "semana que vem".');
        if (periodo && (periodo.ate.getTime() - periodo.de.getTime() > 36 * 3_600_000 || !mesmoDia(periodo.de.toISOString(), h))) return { texto: agendaDe(deposito.ler(), periodo, h) };
        return { texto: `${saudacao(h)}! ${resumoDeHoje(deposito.ler(), h) || 'Seu dia está livre: nada na agenda, nenhum lembrete e nenhuma tarefa.'}` };
      },
    },
  ];
}
