import { aberta, quadro, type Tarefa as DoQuadro } from './andamento';
import { umaLinha } from './habilidades';
import { comAPessoa } from './objetivos';
import type { Retrato } from './protocolo';
import { normalizar } from './texto';

/** A última vez que a pessoa mexeu aqui, e o período em que ela ficou fora antes disso. */
export interface Presenca { vista: string; desde?: string; ate?: string; /** Ela já leu o que aconteceu. */ visto?: true }

/** Menos que isto é só uma pausa. */
export const FORA_MS = 3_600_000;
/** Quem passou um mês fora não quer ler o mês inteiro. */
const MAIS_LONGE_MS = 14 * 86_400_000;
const certo = (v: unknown): v is string => typeof v === 'string' && v.length <= 30 && !Number.isNaN(Date.parse(v));

export function presencaDoDisco(v: unknown): Presenca {
  const p = (v && typeof v === 'object' ? v : {}) as Partial<Presenca>;
  return { vista: certo(p.vista) ? p.vista : '', ...(certo(p.desde) && certo(p.ate) && p.desde < p.ate ? { desde: p.desde, ate: p.ate, ...(p.visto === true ? { visto: true as const } : {}) } : {}) };
}

/** A pessoa falou ou clicou. Se voltou de novo sem ter lido o que já esperava por ela, os dois períodos viram um. */
export function chegou(p: Presenca, agora: Date): Presenca {
  const vista = agora.toISOString(), antes = Date.parse(p.vista);
  // O relógio do computador pode ter voltado.
  if (Number.isNaN(antes) || +agora - antes < FORA_MS) return { ...p, vista };
  const desde = Math.max(p.desde && !p.visto ? Date.parse(p.desde) : antes, +agora - MAIS_LONGE_MS);
  return { vista, desde: new Date(desde).toISOString(), ate: vista };
}
export const estaFora = (p: Presenca, agora: Date, ms = FORA_MS): boolean => !p.vista || +agora - Date.parse(p.vista) >= ms;

/** O que a tela precisa: o período, enquanto a pessoa não disser que já viu. */
export const foraParaTela = (p: Presenca): Pick<Retrato, 'fora'> => (p.desde && p.ate && !p.visto ? { fora: { desde: p.desde, ate: p.ate } } : {});

export type GrupoDeNovidade = 'precisa' | 'erro' | 'feito' | 'novo';
/** De onde veio, para o clique abrir o lugar certo. */
export type FonteDaNovidade = 'quadro' | 'conversa' | 'objetivos' | 'ronda' | 'pagina' | 'lembrete' | 'lista' | 'acoes';
export interface Novidade { id: string; grupo: GrupoDeNovidade; de: FonteDaNovidade; titulo: string; texto: string; quando: string; /** A conversa ou o endereço que o clique abre. */ alvo?: string; /** Tem texto de um site, conector ou arquivo. */ deFora?: true }

export const GRUPOS_DE_NOVIDADE: ReadonlyArray<{ grupo: GrupoDeNovidade; nome: string }> = [
  { grupo: 'precisa', nome: 'Precisa de você' }, { grupo: 'erro', nome: 'Não deu certo' }, { grupo: 'feito', nome: 'Feito' }, { grupo: 'novo', nome: 'Novidades' },
];

export type FontesDasNovidades = Parameters<typeof quadro>[0] & Pick<Retrato, 'tarefas' | 'lembretes' | 'objetivos' | 'atividades'> & Partial<Pick<Retrato, 'ronda' | 'vigiadas'>>;

const hora = (iso: string): string => { const d = new Date(iso), m = d.getMinutes(); return `${d.getHours()}h${m ? String(m).padStart(2, '0') : ''}`; };
const DO_APP = new Set(['Objetivo', 'Ronda', 'Painel', 'Sua lista']);
const MAX_TEXTO = 220;
/** O começo de um texto com marcas de formatação, em uma linha. Tabela não cabe aqui. */
const comeco = (t: string): string => umaLinha(t.replace(/^\s*\|.*$/gm, '').replace(/^\s*(?:#+|>|[-*]) /gm, '').replace(/[*`]+/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'), MAX_TEXTO);

/** O que mudou entre uma hora e outra, do que mais importa para o que menos. O que ainda espera a pessoa entra sempre. */
export function novidades(r: FontesDasNovidades, desde: Date, ate: Date): Novidade[] {
  const l: Novidade[] = [];
  const dentro = (iso: string | undefined): iso is string => { const t = iso ? Date.parse(iso) : NaN; return t > +desde && t <= +ate; };
  for (const t of quadro(r) as DoQuadro[]) {
    if (t.quem && DO_APP.has(t.quem)) continue;
    const abre = t.conversa ? { de: 'conversa' as const, alvo: t.conversa } : { de: 'quadro' as const };
    const titulo = t.tipo === 'agente' && t.quem ? `${t.quem}: ${t.titulo}` : t.titulo;
    if (t.estado === 'esperando') l.push({ id: t.id, grupo: 'precisa', de: 'quadro', titulo, texto: 'Espera o seu sim ou não.', quando: t.inicio });
    else if (!aberta(t.estado) || t.estado === 'analise') {
      if (t.estado === 'cancelada' || !dentro(t.fim)) continue;
      const erro = t.estado === 'erro';
      l.push({ id: t.id, grupo: erro ? 'erro' : t.estado === 'analise' ? 'precisa' : 'feito', ...abre, titulo, texto: t.resultado ? comeco(t.resultado) : t.estado === 'analise' ? 'Terminou, e espera você olhar.' : '', quando: t.fim, ...(t.resultado ? { deFora: true as const } : {}) });
    }
  }
  for (const o of r.objetivos.lista) {
    const nota = o.diario.findLast((n) => n.por === 'menoli' && dentro(n.quando)), falta = o.estado === 'andando' ? comAPessoa(o)[0] : undefined;
    if (!nota) continue;
    l.push({ id: o.id, grupo: falta ? 'precisa' : 'feito', de: 'objetivos', titulo: o.estado === 'concluido' ? `Objetivo concluído: ${o.titulo}` : `Objetivo: ${o.titulo}`, texto: falta ? comeco(falta.nota || falta.texto) : comeco(nota.texto), quando: nota.quando, ...(o.deFora ? { deFora: true as const } : {}) });
  }
  for (const t of r.tarefas) if (!t.feita && t.adianto?.estado === 'pronto' && dentro(t.adianto.em)) l.push({ id: `lista-${t.id}`, grupo: 'feito', de: 'lista', titulo: `Adiantei: ${t.texto}`, texto: comeco(t.adianto.texto), quando: t.adianto.em, ...(t.adianto.deFora ? { deFora: true as const } : {}) });
  for (const v of r.ronda?.voltas ?? []) if (dentro(v.quando)) for (const a of v.achados) l.push({ id: a.id, grupo: a.importa === 'agora' ? 'precisa' : 'novo', de: 'ronda', titulo: a.assunto, texto: comeco(a.texto), quando: v.quando, ...(v.deFora ? { deFora: true as const } : {}) });
  for (const p of r.vigiadas ?? []) if (dentro(p.avisou?.quando)) l.push({ id: p.id, grupo: 'novo', de: 'pagina', titulo: p.nome, texto: comeco(p.avisou!.texto), quando: p.avisou!.quando, alvo: p.url, deFora: true });
  for (const x of r.lembretes) if (x.avisado && dentro(x.quando)) l.push({ id: x.id, grupo: 'precisa', de: 'lembrete', titulo: x.texto, texto: `O lembrete tocou às ${hora(x.quando)}.`, quando: x.quando });
  // Só o que ele fez sem a pessoa por perto. As consultas não entram na lista de ações.
  const acoes = r.atividades.filter((a) => dentro(a.quando)), feitas = acoes.filter((a) => a.resultado === 'ok'), ruins = acoes.filter((a) => a.resultado === 'erro');
  const juntas = (quais: typeof acoes): string => umaLinha([...new Set(quais.map((a) => a.titulo))].slice(0, 4).join(', '), MAX_TEXTO);
  if (feitas.length) l.push({ id: 'acoes', grupo: 'feito', de: 'acoes', titulo: feitas.length === 1 ? 'Uma ação sua ou de um agente' : `${feitas.length} ações`, texto: juntas(feitas), quando: feitas[0]!.quando });
  if (ruins.length) l.push({ id: 'acoes-erro', grupo: 'erro', de: 'acoes', titulo: ruins.length === 1 ? 'Uma ação deu erro' : `${ruins.length} ações deram erro`, texto: juntas(ruins), quando: ruins[0]!.quando });
  const ordem = new Map(GRUPOS_DE_NOVIDADE.map((g, i) => [g.grupo, i]));
  return l.sort((a, b) => ordem.get(a.grupo)! - ordem.get(b.grupo)! || b.quando.localeCompare(a.quando));
}

/** "1 coisa precisa de você, 3 feitas e 2 novidades" */
export function contarNovidades(l: readonly Novidade[]): string {
  const n = (g: GrupoDeNovidade): number => l.filter((x) => x.grupo === g).length;
  const partes = [
    n('precisa') && `${n('precisa') === 1 ? '1 coisa precisa' : `${n('precisa')} coisas precisam`} de você`, n('erro') && `${n('erro')} não ${n('erro') === 1 ? 'deu' : 'deram'} certo`,
    n('feito') && `${n('feito')} ${n('feito') === 1 ? 'feita' : 'feitas'}`, n('novo') && `${n('novo')} ${n('novo') === 1 ? 'novidade' : 'novidades'}`,
  ].filter((x): x is string => Boolean(x));
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : partes[0] ?? '';
}

/** "ontem às 23h10", "às 9h", "29/12 às 18h". */
export function desdeQuando(desde: Date, agora: Date): string {
  const dia = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), atras = Math.round((dia(agora) - dia(desde)) / 86_400_000), as = `às ${hora(desde.toISOString())}`;
  return atras === 0 ? as : atras === 1 ? `ontem ${as}` : `${desde.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${as}`;
}

/** O período que interessa agora: o que ainda espera ser lido, o que já foi lido há pouco, ou quem pergunta de longe. */
export function periodoDe(p: Presenca, agora: Date): { desde: Date; ate: Date } {
  const comecou = p.desde && !p.visto ? Date.parse(p.desde) : NaN;
  if (p.vista && estaFora(p, agora)) return { desde: new Date(Number.isNaN(comecou) ? Date.parse(p.vista) : comecou), ate: agora };
  if (p.desde && p.ate && +agora - Date.parse(p.ate) < 12 * 3_600_000) return { desde: new Date(p.desde), ate: new Date(p.ate) };
  return { desde: new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), ate: agora };
}

/** "O que aconteceu enquanto eu estava fora?", "o que eu perdi?", "tem alguma novidade?" */
export function interpretarFora(texto: string): { acao: 'o_que_aconteceu'; args: Record<string, never> } | null {
  if (texto.length > 120) return null;
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/^(?:voltei|cheguei|oi|ola|e ai|entao|bom dia|boa tarde|boa noite|me (?:conta|diz|fala|diga|conte|fale)|(?:conta|diz|fala) (?:pra|para) mim)[,.!]? /, '').replace(/,? (?:pra|para) mim$/, '').trim();
  const SAI = '(?:enquanto|quando|no tempo que|desde que) eu (?:estava|estive|tava|fiquei|sai|dormia|dormi|estava dormindo|tava dormindo|viajava|viajei|trabalhava|almocava|almocei)(?: (?:fora|longe|ausente|dormindo|viajando|trabalhando|sem mexer no pc))?|na minha ausencia|desde (?:ontem|a ultima vez(?: que (?:eu|a gente).{0,20})?)';
  return new RegExp(`^(?:o )?que (?:e que )?(?:aconteceu|rolou|teve|houve|mudou|voce fez|tem)(?: de (?:novo|bom|importante))? (?:${SAI})$`).test(n)
    || /^(?:(?:o )?que (?:e que )?(?:eu )?perdi|perdi (?:algo|alguma coisa)|(?:tem|teve|alguma|quais as) (?:alguma )?novidades?|(?:tem|teve) (?:algo|alguma coisa) (?:de )?nov[oa])(?: hoje| (?:ai|aqui))?$/.test(n) ? { acao: 'o_que_aconteceu', args: {} } : null;
}
