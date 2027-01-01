import type { GuardaDeAcoes } from './acoesFeitas';
import { Assistente, type Dependencias } from './assistente';
import { acessoTotal } from './autonomo';
import { Deposito } from './deposito';
import { ficarNaCopia, pedidoNaCopia, semCaminho, type CasaDaCopia } from './emCopia';
import { ErroFerramenta, Registro, type Contexto, type Ferramenta } from './ferramentas/registro';
import type { Args } from './esquema';
import { limparInvisiveis, umaLinha } from './habilidades';
import type { Pedido } from './intencoes';
import type { DoServidor, PedidoConfirmacao } from './protocolo';
import type { Provedor, Uso } from './provedores/tipos';
import { limparPontas, normalizar } from './texto';
import { novoId, type Config, type Dados } from './tipos';

export const GRUPOS_DO_AGENTE = { arquivos: 'Arquivos e código', terminal: 'Terminal', internet: 'Pesquisar na internet', dia: 'Tarefas, notas e agenda', memoria: 'Memória', plugins: 'Plugins', conectores: 'Conectores' } as const;
export type GrupoDoAgente = keyof typeof GRUPOS_DO_AGENTE;

/** Um ajudante que a pessoa criou. Vazio em `cerebro`, `modelo` e `pasta` quer dizer "o mesmo do Menoli". */
export interface Agente { id: string; nome: string; faz: string; instrucoes: string; cerebro: string; modelo: string; pasta: string; grupos: GrupoDoAgente[]; criadoEm: string }
export type AgenteNovo = Omit<Agente, 'id' | 'criadoEm'>;

export interface TrabalhoDeAgente {
  id: string; agente: string; nome: string; pedido: string; pasta: string;
  estado: 'rodando' | 'esperando' | 'pronto' | 'erro' | 'parado';
  andamento: string; passos: number; inicio: string; fim?: string; resultado?: string;
  /** Onde ficou o que ele fez na cópia do projeto. */
  onde?: string;
}

export const MAX_AGENTES = 20;
export const MAX_JUNTOS = 4;
export const MAX_INSTRUCOES = 6000;
const PASSOS = 60;
const PASSOS_TOTAL = 150;
const PRAZO_DO_CARTAO_MS = 10 * 60_000;
const MAX_TRABALHOS = 20;
const MAX_RESULTADO = 8000;

const ehGrupo = (g: unknown): g is GrupoDoAgente => typeof g === 'string' && Object.hasOwn(GRUPOS_DO_AGENTE, g);

/** Lê o que veio da tela, da IA ou do disco. Diz o que falta em vez de aceitar pela metade. */
export function lerAgente(v: unknown): { ok: true; agente: AgenteNovo } | { ok: false; porque: string } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const linha = (x: unknown, max: number) => (typeof x === 'string' ? umaLinha(x, max) : '');
  const nome = linha(o.nome, 40);
  const faz = linha(o.faz, 200);
  if (normalizar(nome).replace(/[^a-z0-9]/g, '').length < 2) return { ok: false, porque: 'Falta o nome do agente.' };
  if (/^(?:o |os |a |as )?(?:agentes?|todos|todas)$/.test(normalizar(nome))) return { ok: false, porque: 'Escolha outro nome: esse vale para todos os agentes.' };
  if (!faz) return { ok: false, porque: 'Diga em uma frase o que ele faz.' };
  const grupos = [...new Set((Array.isArray(o.grupos) ? o.grupos : []).filter(ehGrupo))];
  return { ok: true, agente: {
    nome, faz, grupos,
    instrucoes: typeof o.instrucoes === 'string' ? limparInvisiveis(o.instrucoes).trim().slice(0, MAX_INSTRUCOES) : '',
    cerebro: typeof o.cerebro === 'string' && /^[\w-]{0,40}$/.test(o.cerebro) ? o.cerebro : '',
    modelo: linha(o.modelo, 120),
    pasta: typeof o.pasta === 'string' ? o.pasta.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 500) : '',
  } };
}

export function agentesDoDisco(v: unknown): Agente[] {
  const saida: Agente[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const lido = lerAgente(x);
    if (!lido.ok || saida.length >= MAX_AGENTES || typeof x.id !== 'string' || !/^[\w-]{4,60}$/.test(x.id)) continue;
    if (saida.some((a) => a.id === x.id || normalizar(a.nome) === normalizar(lido.agente.nome))) continue;
    saida.push({ id: x.id, ...lido.agente, criadoEm: typeof x.criadoEm === 'string' ? x.criadoEm.slice(0, 30) : '' });
  }
  return saida;
}

/** Guarda um agente novo, ou muda o que já existe. Devolve como estava antes. */
export function guardarAgente(deposito: Deposito, novo: AgenteNovo, id: string | undefined, agora: Date): { agente: Agente; antes: Agente | null } {
  const { agentes } = deposito.ler();
  const antes = agentes.find((a) => a.id === id) ?? null;
  if (agentes.some((a) => a.id !== antes?.id && normalizar(a.nome) === normalizar(novo.nome))) throw new ErroFerramenta(`Já existe um agente chamado "${novo.nome}".`);
  if (!antes && agentes.length >= MAX_AGENTES) throw new ErroFerramenta(`Dá para ter até ${MAX_AGENTES} agentes. Apague um antes.`);
  const agente: Agente = { ...novo, id: antes?.id ?? novoId(), criadoEm: antes?.criadoEm ?? agora.toISOString() };
  deposito.mudar((d) => { d.agentes = antes ? d.agentes.map((a) => (a.id === agente.id ? agente : a)) : [...d.agentes, agente]; });
  return { agente, antes };
}

export function acharAgente(agentes: readonly Agente[], nome: string): Agente | null {
  const n = limparPontas(normalizar(nome)).replace(/^(?:o|a|os|as|meu|minha) /, '').replace(/^agente /, '');
  if (!n) return null;
  const igual = agentes.find((a) => normalizar(a.nome) === n);
  if (igual) return igual;
  const perto = agentes.filter((a) => normalizar(a.nome).startsWith(`${n} `) || n.startsWith(`${normalizar(a.nome)} `));
  return perto.length === 1 ? perto[0]! : null;
}

/** A pessoa falou o nome deste agente. */
export const falouDoAgente = (a: Agente | null, pedido: string): boolean => Boolean(a) && ` ${normalizar(pedido).replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${normalizar(a!.nome).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `);

const escapar = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Manda o revisor olhar a pasta X", "para o revisor", "o que os agentes estão fazendo". Só com agentes criados: sem nenhum, a frase é de outra coisa. */
export function interpretarAgentes(texto: string, agentes: readonly Agente[]): Pedido | null {
  if (!agentes.length || texto.length > 4000) return null;
  const limpo = limparPontas(texto.normalize('NFC'));
  const n = normalizar(limpo);
  const quem = `(${[...agentes].sort((a, b) => b.nome.length - a.nome.length).map((a) => escapar(normalizar(a.nome))).join('|')})`;
  if (/^(?:o que|oq|como) (?:e que )?(?:os |meus |os meus )?agentes (?:estao|tao|andam) (?:fazendo|indo)(?: agora)?$/.test(n) || /^(?:(?:quais|quem) (?:sao )?|lista(?:r)? |mostra(?:r)? )?(?:os )?meus agentes$/.test(n) || /^quais agentes (?:eu )?(?:tenho|criei)$/.test(n)) return { acao: 'ver_agentes', args: {} };
  if (/^(?:para|pare|cancela|cancele|encerra|encerre) (?:todos )?(?:os )?(?:meus )?agentes$/.test(n)) return { acao: 'parar_agente', args: { agente: 'todos' } };
  const parar = new RegExp(`^(?:para|pare|cancela|cancele|encerra|encerre|interrompe) (?:o |a )?(?:agente )?${quem}$`).exec(n);
  if (parar) return { acao: 'parar_agente', args: { agente: parar[1]! } };
  const ver = new RegExp(`^(?:o que (?:o |a )?(?:agente )?${quem} (?:esta|ta) fazendo|como (?:esta|ta|vai) (?:o |a )?(?:agente )?${quem}|(?:o |a )?(?:agente )?${quem} (?:ja )?terminou)$`).exec(n);
  if (ver) return { acao: 'ver_agentes', args: { agente: (ver[1] ?? ver[2] ?? ver[3])! } };
  const apagar = new RegExp(`^(?:apaga|apague|exclui|exclua|remove|remova|deleta) (?:o |a )?(?:meu |minha )?agente ${quem}$`).exec(n);
  if (apagar) return { acao: 'apagar_agente', args: { agente: apagar[1]! } };
  const mandar = new RegExp(`^(?:manda|mande|pede|peca|chama|chame|bota|bote|coloca|coloque|poe|aciona|acione) (?:(?:para o|para a|pra o|pra a|pro|pra|para|ao|o|a) )?(?:agente )?${quem}[,:]? (?:(?:para|pra|que) )?(.{3,})$`, 'd').exec(n);
  // Em uma cópia do projeto, ou com mais de um: quem monta o pedido é a IA.
  if (mandar && !/\b(?:copia|copias|branch|branches|worktree)\b/.test(n)) return { acao: 'chamar_agente', args: { agente: mandar[1]!, pedido: limpo.slice(...mandar.indices![2]!) } };
  return null;
}

const DO_GRUPO: Record<'internet' | 'dia' | 'memoria', ReadonlySet<string>> = {
  internet: new Set(['previsao_do_tempo', 'cotacao', 'pesquisar_na_web', 'pesquisar_a_fundo', 'ler_pagina', 'comparar_compra', 'assistir_youtube']),
  dia: new Set(['que_horas', 'calendario', 'criar_tarefa', 'listar_tarefas', 'concluir_tarefa', 'criar_lembrete', 'listar_lembretes', 'criar_compromisso', 'remarcar', 'meu_dia', 'anotar', 'ler_notas']),
  memoria: new Set(['buscar_memoria', 'ver_criados', 'lembrar_fato']),
};
/** Mexem na tela ou na voz da pessoa, e o agente trabalha sem ninguém ver. */
const NA_FRENTE = /^(?:abrir_|ler_em_voz_alta$|mandar_para_o_celular$|parar_corte$)/;

/** O que um agente pode usar. Criar ou chamar agentes, ajustes, tela, câmera, mouse e rotinas nunca entram. */
export function serveAoAgente(f: Pick<Ferramenta, 'nome' | 'grupo'>, grupos: readonly GrupoDoAgente[]): boolean {
  if (f.grupo === 'arquivos') return grupos.includes('arquivos') && !NA_FRENTE.test(f.nome);
  if (f.grupo === 'terminal' || f.grupo === 'plugins' || f.grupo === 'conectores') return grupos.includes(f.grupo);
  return (['internet', 'dia', 'memoria'] as const).some((g) => grupos.includes(g) && DO_GRUPO[g].has(f.nome));
}

class RegistroDoAgente extends Registro {
  constructor(private readonly base: Registro, private readonly grupos: () => readonly GrupoDoAgente[], private readonly so: { extras?: readonly Ferramenta[]; troca?: ((f: Ferramenta) => Ferramenta | null) | undefined } = {}) { super(); }
  private serve(f: Ferramenta): Ferramenta | null { return serveAoAgente(f, this.grupos()) ? (this.so.troca ? this.so.troca(f) : f) : null; }
  override obter(nome: string): Ferramenta | undefined { const f = this.so.extras?.find((x) => x.nome === nome); if (f) return f; const b = this.base.obter(nome); return (b && this.serve(b)) ?? undefined; }
  override todas(): Ferramenta[] { return [...(this.so.extras ?? []), ...this.base.todas().flatMap((f) => this.serve(f) ?? [])]; }
  override porFrase(): { acao: string; args: Args } | null { return null; }
}

/** A configuração do app, com a IA e o modelo do agente. As permissões são sempre as de agora: desligar o "Acesso total" vale na hora para todos. */
export function configDoAgente(c: Readonly<Config>, a: Pick<Agente, 'cerebro' | 'modelo'> | undefined): Config {
  const cerebro = a?.cerebro || c.cerebro;
  const provedor = c.provedores[cerebro] ?? { modelo: '', url: '' };
  return { ...c, cerebro, reserva: a?.cerebro ? [] : c.reserva, ...(a?.modelo ? { provedores: { ...c.provedores, [cerebro]: { ...provedor, modelo: a.modelo } } } : {}) };
}

/** O mesmo depósito, com outra IA só para quem usa este. */
export class DepositoComOutraIa extends Deposito {
  constructor(private readonly base: Deposito, private readonly agente: () => Pick<Agente, 'cerebro' | 'modelo'> | undefined) { super(undefined, base.lembrancas); }
  override ler(): Readonly<Dados> { const d = this.base.ler(); return { ...d, config: configDoAgente(d.config, this.agente()) }; }
  override mudar(fn: (d: Dados) => void): void { this.base.mudar(fn); }
  override acoes(): GuardaDeAcoes | undefined { return this.base.acoes(); }
}

const instrucaoDoAgente = (a: Agente, pasta: string, copia?: CopiaDoProjeto): string => [
  `Neste trabalho você é o agente "${a.nome}", que trabalha em segundo plano. O que você faz: ${a.faz}`,
  a.instrucoes ? `Instruções da pessoa para você:\n${a.instrucoes}` : '',
  pasta ? `Sua pasta de trabalho é ${pasta}. Use caminhos completos a partir dela, e não mexa fora dela sem o pedido dizer.` : '',
  copia ? `Essa pasta é uma cópia do projeto só para você, na branch ${copia.branch}. O projeto de verdade fica em ${copia.original}: nunca mexa nele. Não troque de branch e não precisa fazer commit, porque eu gravo tudo nessa branch no fim.` : '',
  'Trabalhe até terminar. Ninguém responde no meio, então não faça perguntas: escolha o mais provável e conte no fim. Você só tem as ferramentas que recebeu, e não cria nem chama outros agentes.',
  'No fim, escreva um relatório para ler na tela, de até 15 linhas: o que fez, o que achou, com os nomes dos arquivos, e o que ficou faltando. Só diga que fez o que as ferramentas confirmaram.',
].filter(Boolean).join('\n');

export interface PartesDosAgentes {
  deposito: Deposito;
  registro: Registro;
  provedor(id: string, config: Config): Promise<Provedor>;
  nomeProvedor(id: string): string;
  nomesPrivados?: readonly string[];
  naPasta?: Dependencias['naPasta'];
  cercas?: Dependencias['cercas'];
  agora?: () => Date;
  /** Leva o cartão de permissão até a tela. */
  emitir(m: DoServidor): void;
  /** Ações que só este ajudante tem. */
  extras?(agente: string): readonly Ferramenta[];
  /** Deixa uma ação mais rígida para ele, ou a tira quando é nulo. */
  troca?(f: Ferramenta): Ferramenta | null;
  /** Motivo para não começar agora, como o modo sem censura ligado. */
  impede?(): string | null;
  mudou(): void;
  /** `entregue`: a conversa que pediu já tem o relatório. Quem esperou por ele no meio do pedido não passa por aqui. */
  terminou(t: Readonly<TrabalhoDeAgente>, extra: { externo: boolean; uso?: Uso; entregue: 'aqui' | 'longe' | false }): void;
}

/** Uma cópia do projeto só para um trabalho, em outra branch. */
export interface CopiaDoProjeto extends CasaDaCopia {
  branch: string;
  /** Quantos arquivos da pessoa ainda não têm commit, e por isso não vieram. */
  semCommit: number;
  /** Grava o que mudou na branch e tira a cópia. Devolve o que contar para a pessoa. */
  guardar(titulo: string): Promise<string>;
}

export interface EnvioParaAgente {
  /** O que a pessoa disse, com as palavras dela. O pedido pode ter sido escrito pela IA, então as travas olham para isto. */
  pessoa: string;
  pasta?: string;
  /** Quem mandou já tinha lido algo de fora. */
  externo?: boolean;
  /** O "Acesso total" está ligado, mas não valia para quem mandou. */
  semTotal?: boolean;
  /** Leva o relatório para a conversa que pediu. */
  relatar?: Contexto['relatar'];
  copia?: CopiaDoProjeto;
}

interface Conversa { cartao?: PedidoConfirmacao; assistente: Assistente; atual: TrabalhoDeAgente | null; pasta: string; copia?: CopiaDoProjeto | undefined; uso?: Uso }

/** Os agentes que a pessoa criou. Cada um tem a própria conversa, que dura até o app fechar. */
export class Agentes {
  readonly trabalhos: TrabalhoDeAgente[] = [];
  private readonly conversas = new Map<string, Conversa>();
  private readonly esperas = new Set<{ faltam: Set<string>; acabou(): void }>();

  constructor(private readonly p: PartesDosAgentes) {}

  readonly lista = (): readonly Agente[] => this.p.deposito.ler().agentes;
  /** Algum trabalhando agora, sem contar quem espera um clique. */
  get algumRodando(): boolean { return this.trabalhos.some((t) => t.estado === 'rodando'); }
  private ativos(): TrabalhoDeAgente[] { return this.trabalhos.filter((t) => t.estado === 'rodando' || t.estado === 'esperando'); }
  private agora(): Date { return this.p.agora?.() ?? new Date(); }

  /** Ele pode começar um trabalho agora? */
  conferir(id: string): Agente {
    const a = this.p.deposito.ler().agentes.find((x) => x.id === id);
    if (!a) throw new ErroFerramenta('Esse agente não existe mais.');
    const impede = this.p.impede?.();
    if (impede) throw new ErroFerramenta(impede);
    if (configDoAgente(this.p.deposito.ler().config, a).cerebro === 'comandos') throw new ErroFerramenta('Um agente precisa de uma IA. Escolha uma para ele em Configurações, na aba Seus agentes.');
    const ativos = this.ativos();
    if (this.conversas.get(id)?.atual) throw new ErroFerramenta(`${a.nome} ainda está trabalhando. Espere ele terminar, ou diga "para o ${a.nome}".`);
    if (ativos.length >= MAX_JUNTOS) throw new ErroFerramenta(`Já tem ${MAX_JUNTOS} agentes trabalhando. Espere um terminar.`);
    return a;
  }

  mandar(id: string, pedido: string, envio: EnvioParaAgente): TrabalhoDeAgente {
    let a: Agente;
    const texto = pedido.trim().slice(0, 8000);
    try {
      if (!texto) throw new ErroFerramenta('Diga o que ele deve fazer.');
      a = this.conferir(id);
    } catch (e) { void envio.copia?.guardar(''); throw e; }
    const t: TrabalhoDeAgente = { id: novoId(), agente: id, nome: a.nome, pedido: texto, pasta: envio.copia?.pasta || envio.pasta || a.pasta, estado: 'rodando', andamento: 'Pensando', passos: 0, inicio: this.agora().toISOString() };
    const c = this.conversaDe(id);
    c.atual = t;
    c.pasta = t.pasta;
    c.copia = envio.copia;
    delete c.uso;
    this.trabalhos.unshift(t);
    this.trabalhos.length = Math.min(this.trabalhos.length, MAX_TRABALHOS);
    this.p.mudou();
    void c.assistente.trabalhar(t.id, envio.copia ? pedidoNaCopia(texto, envio.copia) : texto, { pessoa: envio.pessoa, pasta: t.pasta, externo: envio.externo === true, semTotal: envio.semTotal === true }).finally(async () => {
      const extra = { externo: c.assistente.leuDeFora, ...(c.uso ? { uso: c.uso } : {}) };
      if (envio.copia) {
        t.andamento = 'Guardando na branch dele';
        this.p.mudou();
        t.onde = await envio.copia.guardar(`${a.nome}: ${umaLinha(semCaminho(texto, envio.copia), 60)}`);
        if (t.resultado !== undefined) t.resultado += `\n\n${t.onde}`;
        c.assistente.esquecerVolta(t.id);
        // A conversa dele fala de arquivos da cópia, que já saiu do disco.
        c.assistente.esquecerConversa();
      }
      if (t.estado === 'rodando' || t.estado === 'esperando') t.estado = t.resultado === undefined ? 'parado' : 'pronto';
      t.andamento = '';
      t.fim = this.agora().toISOString();
      if (c.atual === t) c.atual = null;
      this.p.mudou();
      let lido = false;
      for (const e of this.esperas) if (e.faltam.delete(t.id)) { lido = true; if (!e.faltam.size) e.acabou(); }
      if (t.estado === 'parado' || lido) return;
      this.p.terminou(t, { ...extra, entregue: envio.relatar?.(t, extra) ?? false });
    });
    return t;
  }

  /** Espera estes terminarem. Quem esperou lê o resultado no próprio pedido, então o relatório deles não aparece de novo. */
  async esperar(quais: readonly TrabalhoDeAgente[], sinal: AbortSignal, prazoMs: number): Promise<void> {
    const faltam = new Set(quais.filter((t) => t.estado === 'rodando' || t.estado === 'esperando').map((t) => t.id));
    if (!faltam.size || sinal.aborted) return;
    let acabou = (): void => undefined;
    const fim = new Promise<void>((ok) => { acabou = ok; });
    const espera = { faltam, acabou };
    const relogio = setTimeout(acabou, prazoMs);
    sinal.addEventListener('abort', acabou, { once: true });
    this.esperas.add(espera);
    try { await fim; } finally { clearTimeout(relogio); sinal.removeEventListener('abort', acabou); this.esperas.delete(espera); }
  }

  private conversaDe(id: string): Conversa {
    const velha = this.conversas.get(id);
    if (velha) return velha;
    const agente = () => this.p.deposito.ler().agentes.find((x) => x.id === id);
    const deposito = new DepositoComOutraIa(this.p.deposito, agente);
    const c: Conversa = { atual: null, pasta: '', assistente: new Assistente({
      deposito, registro: new RegistroDoAgente(this.p.registro, () => agente()?.grupos ?? [], { extras: this.p.extras?.(id) ?? [], troca: this.p.troca && ((f) => this.p.troca!(f)) }),
      agente: { nome: () => agente()?.nome ?? '', instrucao: () => { const a = agente(); return a ? instrucaoDoAgente(a, c.pasta, c.copia) : ''; }, passos: () => (acessoTotal(deposito.ler().config) ? PASSOS_TOTAL : PASSOS), memoria: () => agente()?.grupos.includes('memoria') === true, naCopia: (f, args) => (c.copia ? ficarNaCopia(f, args, c.copia) : null) },
      provedor: (p) => this.p.provedor(p, deposito.ler().config), nomeProvedor: (p) => this.p.nomeProvedor(p),
      ...(this.p.nomesPrivados ? { nomesPrivados: this.p.nomesPrivados } : {}), ...(this.p.naPasta ? { naPasta: this.p.naPasta } : {}), ...(this.p.cercas ? { cercas: this.p.cercas } : {}), ...(this.p.agora ? { agora: this.p.agora } : {}),
      prazoConfirmacaoMs: PRAZO_DO_CARTAO_MS, emitir: (m) => this.ouvir(c, m),
    }) };
    this.conversas.set(id, c);
    return c;
  }

  private ouvir(c: Conversa, m: DoServidor): void {
    const t = c.atual;
    if (!t) return;
    if (m.tipo === 'passo') { t.andamento = m.titulo; t.passos++; this.p.mudou(); }
    if (m.tipo === 'confirmacao') {
      t.estado = 'esperando';
      c.cartao = { ...m.pedido, titulo: `${t.nome}: ${m.pedido.titulo}`, agente: t.nome };
      this.p.mudou();
      this.p.emitir({ tipo: 'confirmacao', pedido: c.cartao });
    }
    if (m.tipo === 'confirmacao_fim') { delete c.cartao; if (t.estado === 'esperando') t.estado = 'rodando'; this.p.mudou(); this.p.emitir(m); }
    if (m.tipo === 'resposta') { t.resultado = m.texto.slice(0, MAX_RESULTADO); if (m.erro) t.estado = 'erro'; if (m.uso) c.uso = m.uso; }
  }

  /** Os cartões que ainda esperam resposta, para uma tela que acabou de abrir. */
  cartoes(): PedidoConfirmacao[] { return [...this.conversas.values()].flatMap((c) => c.cartao ?? []); }

  confirmar(id: string, aceita: boolean, sempre = false): void { for (const c of this.conversas.values()) c.assistente.confirmar(id, aceita, sempre); }

  /** Sem nome, para todos. Devolve quais pararam. */
  parar(agente?: string): string[] {
    const alvos = this.ativos().filter((t) => !agente || t.agente === agente);
    for (const t of alvos) this.conversas.get(t.agente)?.assistente.cancelar();
    return alvos.map((t) => t.nome);
  }

  quemDesfaz(id: string): Assistente | null { return [...this.conversas.values()].find((c) => c.assistente.temVolta(id))?.assistente ?? null; }

  /** Conversa nova: quem não está trabalhando também recomeça do zero. */
  recomecar(): void { for (const c of this.conversas.values()) if (!c.atual) c.assistente.esquecerConversa(); }

  esquecer(agente: string): void { this.parar(agente); this.conversas.delete(agente); }
}
