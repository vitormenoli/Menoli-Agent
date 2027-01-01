import { AJUDANTE_DA_LISTA } from './adiantar';
import type { TrabalhoDeAgente } from './agentes';
import type { EstadoDoTrabalho } from './atelie';
import { semMarcas } from './conectores/recursos';
import type { Etapa } from './etapas';
import { ehDeObjetivo } from './objetivos';
import { AJUDANTE_DOS_PAINEIS } from './paineis';
import { AJUDANTE_DA_RONDA } from './ronda';
import type { DoCliente, DoServidor, Retrato } from './protocolo';
import { normalizar } from './texto';
import type { AgenteId, Servico } from './tipos';

export type EstadoDaTarefa = 'esperando' | 'andamento' | 'analise' | 'concluida' | 'erro' | 'cancelada';

/** Um pedido da pessoa, do começo ao fim, para quem está acompanhando. Só na memória: some quando o app fecha. */
export interface PedidoNoQuadro {
  id: string; titulo: string;
  estado: EstadoDaTarefa;
  /** O que ele está fazendo neste instante. */
  agora: string;
  inicio: string; fim?: string;
  etapas?: Etapa[];
  /** De onde veio, quando não foi da janela. */
  por?: 'terminal' | 'celular' | 'pc';
  /** A conversa em segundo plano em que ele está. */
  fundo?: string;
  /** A conversa do histórico, para abrir depois. */
  conversa?: string;
  /** Está usando o navegador dele agora. */
  navegador?: true;
}

/** Uma linha do quadro, venha de onde vier. */
export interface Tarefa extends PedidoNoQuadro {
  tipo: 'pedido' | 'agente' | 'codigo' | 'comando' | 'corte' | 'imagem';
  /** O nome do agente ou do programa que está fazendo. */
  quem?: string;
  /** O que ele entregou, para abrir e ler. */
  resultado?: string;
  /** O nome de quem para esta tarefa, no lugar do id dela. */
  alvo?: string;
}

/** O que a pessoa fez com uma tarefa que não é um pedido dela: já olhou, ou tirou do quadro. */
export type MarcaDaTarefa = 'olhada' | 'fora';
export interface EstadoDoAndamento { pedidos: PedidoNoQuadro[]; marcas: Record<string, MarcaDaTarefa> }

/** Na ordem em que aparecem. Quem espera a pessoa vem antes de tudo. */
export const ESTADOS_DO_QUADRO: ReadonlyArray<{ estado: EstadoDaTarefa; nome: string }> = [
  { estado: 'esperando', nome: 'Esperando você' }, { estado: 'andamento', nome: 'Em andamento' }, { estado: 'analise', nome: 'Em análise' },
  { estado: 'concluida', nome: 'Concluídas' }, { estado: 'erro', nome: 'Com erro' }, { estado: 'cancelada', nome: 'Canceladas' },
];
export const aberta = (e: EstadoDaTarefa): boolean => e === 'esperando' || e === 'andamento' || e === 'analise';

const MAX_FECHADAS = 40;
const MAX_TITULO = 140;
/** Uma conversa rápida não é uma tarefa. Passou disto, é. */
const DEMOROU_MS = 20_000;
const CONFERINDO = /^conferindo\b/i;

const titulo = (t: string): string => { const l = semMarcas(t).replace(/\s+/g, ' ').trim(); return l.length > MAX_TITULO ? `${l.slice(0, MAX_TITULO - 1)}…` : l || 'Pedido sem texto'; };

/** Quem está falando com o quadro agora: uma conversa da janela, do terminal ou do celular. */
export interface DeOnde {
  /** Qual conversa. Cada uma faz um pedido por vez. */
  cena: string;
  pedido: { id: string; voce: string } | null;
  /** O último pedido foi parado, e não respondido. */
  parou: boolean;
  /** Temporária ou sem censura: aparece enquanto trabalha e não deixa nada depois. */
  passageira: boolean;
  por?: PedidoNoQuadro['por'];
  fundo?: string | undefined;
  conversa?: string | undefined;
  parar(): void;
}
interface Andando { p: PedidoNoQuadro; trabalhou: boolean; passageira: boolean; respondeu: 'nao' | 'certo' | 'erro'; parar(): void }

/** Ouve o que cada conversa conta para a tela e guarda em que pé está cada pedido. */
export class Andamento {
  private readonly andando = new Map<string, Andando>();
  private fechados: PedidoNoQuadro[] = [];
  private marcas: Record<string, MarcaDaTarefa> = {};

  constructor(private readonly o: { mudou(): void; agora?(): Date }) {}

  private agora(): Date { return this.o.agora?.() ?? new Date(); }

  ouvir(m: DoServidor, de: DeOnde): void {
    const a = this.andando.get(de.cena);
    if (m.tipo === 'estado') {
      const { pedido } = de;
      if (a && a.p.id !== pedido?.id) this.fechar(de.cena, a, de);
      if (pedido && a?.p.id !== pedido.id) {
        this.andando.set(de.cena, {
          p: { id: pedido.id, titulo: titulo(pedido.voce), estado: 'andamento', agora: 'Pensando', inicio: this.agora().toISOString(), ...(de.por ? { por: de.por } : {}), ...(de.fundo ? { fundo: de.fundo } : {}) },
          trabalhou: false, passageira: de.passageira, respondeu: 'nao', parar: de.parar,
        });
        this.o.mudou();
      }
      return;
    }
    if (!a) return;
    const { p } = a;
    switch (m.tipo) {
      case 'passo':
        a.trabalhou ||= m.ferramenta !== '';
        p.agora = m.titulo;
        if (p.estado !== 'esperando') p.estado = CONFERINDO.test(m.titulo) ? 'analise' : 'andamento';
        if (m.ferramenta === 'usar_navegador') p.navegador = true; else delete p.navegador;
        break;
      case 'etapas': a.trabalhou = true; p.etapas = m.etapas; break;
      case 'confirmacao': a.trabalhou = true; p.estado = 'esperando'; break;
      case 'confirmacao_fim': if (p.estado === 'esperando') p.estado = 'andamento'; break;
      case 'resposta': if (m.id === p.id) a.respondeu = m.erro ? 'erro' : 'certo'; return;
      default: return;
    }
    this.o.mudou();
  }

  private fechar(cena: string, a: Andando, de: DeOnde): void {
    this.andando.delete(cena);
    const fim = this.agora();
    // Um pedido novo na mesma conversa também para o que estava andando.
    const estado: EstadoDaTarefa = a.respondeu === 'nao' || de.parou ? 'cancelada' : a.respondeu === 'erro' ? 'erro' : 'concluida';
    const conta = a.trabalhou || estado === 'erro' || fim.getTime() - new Date(a.p.inicio).getTime() >= DEMOROU_MS;
    if (conta && !a.passageira) {
      const { navegador: _n, fundo: _f, ...p } = a.p;
      this.fechados = [{ ...p, estado, agora: '', fim: fim.toISOString(), ...(de.conversa ? { conversa: de.conversa } : {}) }, ...this.fechados].slice(0, MAX_FECHADAS);
    }
    this.o.mudou();
  }

  /** A conversa foi para trás, ou voltou para a frente. */
  mudouDeLugar(cena: string, fundo: string | undefined): void {
    const a = this.andando.get(cena);
    if (!a) return;
    if (fundo) a.p.fundo = fundo; else delete a.p.fundo;
  }

  estado(): EstadoDoAndamento { return { pedidos: [...[...this.andando.values()].map((a) => a.p), ...this.fechados], marcas: this.marcas }; }
  parar(id: string): boolean { const a = [...this.andando.values()].find((x) => x.p.id === id); a?.parar(); return a !== undefined; }
  olhou(id: string): void { this.marcas = { ...this.marcas, [id]: 'olhada' }; this.o.mudou(); }
  /** Tira do quadro o que já terminou. `outras`: o que não é pedido e também já acabou. */
  limpar(outras: readonly string[]): void {
    this.fechados = [];
    this.marcas = Object.fromEntries([...Object.entries(this.marcas), ...outras.map((id) => [id, 'fora'] as const)].slice(-200));
    this.o.mudou();
  }
  /** A pessoa apagou a conversa: o que ela pediu lá não pode continuar aqui. */
  esquecer(conversa: string): void { this.fechados = this.fechados.filter((p) => p.conversa !== conversa); }
}

const NOMES: Record<AgenteId, string> = { 'claude-code': 'Claude Code', opencode: 'OpenCode' };
const DO_AGENTE: Record<TrabalhoDeAgente['estado'], EstadoDaTarefa> = { rodando: 'andamento', esperando: 'esperando', pronto: 'concluida', erro: 'erro', parado: 'cancelada' };
const DO_ESTUDIO: Record<EstadoDoTrabalho, EstadoDaTarefa> = { fila: 'andamento', esperando: 'andamento', rodando: 'andamento', pronto: 'concluida', erro: 'erro', parado: 'cancelada' };
const DO_SERVICO: Record<Servico['estado'], EstadoDaTarefa> = { rodando: 'andamento', pronto: 'concluida', erro: 'erro', cancelado: 'cancelada' };

/** Quem está trabalhando, e no quê. O pedido dos ajudantes dele é escrito para a IA, e não para a pessoa. */
export const quemEOQue = (t: Pick<TrabalhoDeAgente, 'agente' | 'nome' | 'pedido'>): { quem: string; titulo: string } => (ehDeObjetivo(t.agente) ? { quem: 'Objetivo', titulo: t.nome }
  : t.agente === AJUDANTE_DA_RONDA ? { quem: 'Ronda', titulo: 'Olhando o que mudou' }
    : t.agente === AJUDANTE_DA_LISTA ? { quem: 'Sua lista', titulo: `Adiantando: ${titulo(t.pedido)}` }
      : t.agente === AJUDANTE_DOS_PAINEIS ? { quem: 'Painel', titulo: t.pedido ? `Buscando ${titulo(t.pedido)}` : 'Buscando uma informação' } : { quem: t.nome, titulo: titulo(t.pedido) });

/** Tudo que ele está fazendo e acabou de fazer, em uma lista só. */
export function quadro(r: Pick<Retrato, 'equipe' | 'servicos' | 'comandos' | 'corte' | 'andamento' | 'navegador' | 'atelie'>): Tarefa[] {
  const marcas = r.andamento?.marcas ?? {};
  const comEla = r.navegador?.usando === true && (r.navegador.assumido || r.navegador.vez !== '');
  const tarefas: Tarefa[] = (r.andamento?.pedidos ?? []).map((p) => ({ ...p, titulo: `${p.titulo.charAt(0).toUpperCase()}${p.titulo.slice(1)}`, tipo: 'pedido', ...(comEla && p.navegador ? { estado: 'esperando', agora: r.navegador!.assumido ? 'O navegador está com você' : r.navegador!.vez } : {}) }));
  for (const t of r.equipe.trabalhos) {
    // O que ficou em uma cópia do projeto ainda precisa dos olhos da pessoa.
    const estado = t.estado === 'pronto' && t.onde && !marcas[t.id] ? 'analise' : DO_AGENTE[t.estado];
    tarefas.push({
      id: t.id, tipo: 'agente', ...quemEOQue(t), estado, inicio: t.inicio, ...(t.fim ? { fim: t.fim } : {}), alvo: t.agente,
      agora: t.estado === 'rodando' ? `${t.andamento || 'Pensando'}${t.passos ? `, passo ${t.passos}` : ''}` : estado === 'analise' ? t.onde! : '', ...(t.resultado ?? t.onde ? { resultado: (t.resultado ?? t.onde)! } : {}),
    });
  }
  for (const s of r.servicos) tarefas.push({ id: s.id, tipo: 'codigo', quem: NOMES[s.agente], titulo: titulo(s.pedido), estado: DO_SERVICO[s.estado], inicio: s.inicio, ...(s.fim ? { fim: s.fim } : {}), agora: s.estado === 'rodando' ? s.andamento : '', ...(s.resultado ? { resultado: s.resultado } : {}) });
  for (const c of r.comandos) tarefas.push({ id: `comando-${c.numero}`, tipo: 'comando', quem: c.administrador ? 'Terminal, como administrador' : 'Terminal', titulo: titulo(c.comando), estado: 'andamento', agora: c.pasta, inicio: new Date(c.inicio).toISOString(), alvo: String(c.numero) });
  if (r.corte) tarefas.push({ id: 'corte', tipo: 'corte', titulo: `Cortar os silêncios de ${r.corte.nome}`, estado: 'andamento', agora: `${Math.round(r.corte.feito * 100)}%`, inicio: '' });
  for (const t of r.atelie?.trabalhos ?? []) {
    if (t.naConversa) continue;
    const vivo = DO_ESTUDIO[t.estado] === 'andamento';
    tarefas.push({ id: t.id, tipo: 'imagem', quem: 'Estúdio', titulo: titulo(t.titulo), estado: DO_ESTUDIO[t.estado], inicio: t.inicio, ...(t.fim ? { fim: t.fim } : {}), agora: vivo ? `${t.agora}${t.feito > 0 ? `, ${Math.round(t.feito * 100)}%` : ''}` : '', ...(t.estado === 'erro' ? { resultado: t.agora } : {}) });
  }
  const ordem = new Map(ESTADOS_DO_QUADRO.map((e, i) => [e.estado, i]));
  return tarefas.filter((t) => aberta(t.estado) || marcas[t.id] !== 'fora')
    .sort((a, b) => ordem.get(a.estado)! - ordem.get(b.estado)! || (b.fim ?? b.inicio).localeCompare(a.fim ?? a.inicio));
}

/** "O que você está fazendo?", "mostra as suas tarefas", "quero ver o seu navegador ao vivo". As tarefas da pessoa são outra coisa. */
export function interpretarAcompanhar(texto: string, nome = 'menoli'): { acao: 'acompanhar'; args: { ver: 'tarefas' | 'navegador' } } | null {
  if (texto.length > 120) return null;
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/^(?:por favor|ei|entao|e ai),? /, '').replace(/,? (?:por favor|pra mim|para mim)$/, '').trim();
  const quem = normalizar(nome).replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'menoli';
  const ver = '(?:mostr(?:a|e|ar)|abr(?:e|a|ir)|(?:quero|deixa eu|posso|da pra|da para) (?:ver|acompanhar)|acompanhar?)(?: (?:pra|para) mim)?';
  if (new RegExp(`^${ver} (?:o )?(?:seu navegador|navegador d[oa] (?:${quem}|menoli)) (?:ao vivo|aqui|na tela|trabalhando)$|^(?:quero|deixa eu|posso|da pra|da para) (?:ver|acompanhar) (?:o )?(?:seu navegador|navegador d[oa] (?:${quem}|menoli)|(?:o )?que voce (?:esta|ta) fazendo no (?:seu )?navegador)$`).test(n)) return { acao: 'acompanhar', args: { ver: 'navegador' } };
  const tarefas = new RegExp(`^${ver} (?:as )?(?:suas tarefas|tarefas d[oa] (?:${quem}|menoli)|(?:suas )?tarefas em andamento|(?:o )?quadro de tarefas|(?:a )?tela (?:de )?acompanhar|(?:o )?que (?:voce )?(?:esta|ta) (?:fazendo|em andamento))(?: agora| ao vivo)?$`);
  return tarefas.test(n) || /^(?:o )?que (?:e que )?(?:voce (?:esta|ta) fazendo|(?:esta|ta) em andamento)(?: agora| neste momento| no momento| ai)?$|^(?:em que pe|como) (?:estao|tao|andam) as suas tarefas$/.test(n) ? { acao: 'acompanhar', args: { ver: 'tarefas' } } : null;
}

/** O que a pessoa clicou no quadro. */
export function mexerNoQuadro(a: Andamento, m: Extract<DoCliente, { tipo: 'quadro' }>, tarefas: () => Tarefa[]): void {
  if (m.fazer === 'limpar') return a.limpar(tarefas().filter((t) => t.tipo !== 'pedido' && !aberta(t.estado)).map((t) => t.id));
  if (typeof m.id !== 'string' || !m.id || m.id.length > 100) return;
  if (m.fazer === 'olhei') a.olhou(m.id); else if (m.fazer === 'parar') a.parar(m.id);
}

/** "2 em andamento e 1 esperando você", para a voz e para o botão. */
export function resumoDoQuadro(ts: readonly Tarefa[]): string {
  const n = (e: EstadoDaTarefa): number => ts.filter((t) => t.estado === e).length;
  const partes = [n('andamento') && `${n('andamento')} em andamento`, n('esperando') && `${n('esperando')} esperando você`, n('analise') && `${n('analise')} em análise`].filter(Boolean);
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : String(partes[0] ?? '');
}
