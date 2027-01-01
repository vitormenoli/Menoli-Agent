import { AJUDANTE_DA_LISTA, ajudanteDaLista, contarMaisUma, lerAdianto, pedidoDaLista, proximaDaLista, type Adianto } from './adiantar';
import { Agentes, type PartesDosAgentes, type TrabalhoDeAgente } from './agentes';
import { DepositoDoAjudante, soOlhar } from './ajudante';
import { ErroFerramenta } from './ferramentas/registro';
import { umaLinha } from './habilidades';
import type { Tarefa } from './tipos';

export interface PartesDaLista extends Omit<PartesDosAgentes, 'terminou' | 'extras' | 'troca'> {
  comIa(): boolean;
  livre(): boolean;
  /** A pessoa não mexe aqui há um tempo. */
  longe(): boolean;
}
const MAX_FILA = 10;

/** Trabalha nas tarefas da pessoa, uma por vez, e deixa o resultado na própria tarefa. Só consulta: quem manda, compra e conclui é ela. */
export class CuidarDaLista {
  private readonly equipe: Agentes;
  private fila: string[] = [];
  private atual: { id: string; pedida: boolean } | null = null;

  constructor(private readonly p: PartesDaLista) {
    this.equipe = new Agentes({
      ...p, deposito: new DepositoDoAjudante(p.deposito, ajudanteDaLista()), troca: soOlhar,
      // Ninguém está ali para responder: o que pediria um sim fica de fora.
      emitir: (m) => { if (m.tipo === 'confirmacao') queueMicrotask(() => this.equipe.confirmar(m.pedido.id, false)); },
      terminou: (t, extra) => this.terminou(t, extra.externo),
    });
  }

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  get fazendo(): string { return this.atual?.id ?? ''; }
  get naFila(): readonly string[] { return this.fila; }
  get andando(): boolean { return this.equipe.algumRodando; }
  get trabalhos(): TrabalhoDeAgente[] {
    const t = this.p.deposito.ler().tarefas.find((x) => x.id === this.atual?.id);
    // A que acabou de ser parada pode levar um instante para sair: a de agora é a primeira.
    return this.equipe.trabalhos.filter((x) => x.estado === 'rodando' || x.estado === 'esperando').slice(0, 1).map((x) => ({ ...x, pedido: t?.texto ?? '' }));
  }

  /** Com uma tarefa, só ela, e as outras da fila seguem. Falso quando não tinha nada andando. */
  parar(id?: string): boolean {
    const tinha = id ? this.fila.includes(id) : this.fila.length > 0;
    this.fila = id ? this.fila.filter((x) => x !== id) : [];
    const agora = this.atual !== null && (!id || this.atual.id === id);
    if (agora) { this.equipe.parar(); this.atual = null; }
    this.seguir();
    this.p.mudou();
    return agora || tinha;
  }

  /** Lança com o motivo quando não dá. Com outra no meio, esta espera a vez. */
  fazer(t: Readonly<Tarefa>): 'começou' | 'na fila' {
    if (!this.p.comIa()) throw new ErroFerramenta('Para eu adiantar uma tarefa, ligue uma IA em Configurações, na aba Cérebro.');
    const impede = this.p.impede?.();
    if (impede) throw new ErroFerramenta(impede);
    if (this.atual?.id === t.id || this.fila.includes(t.id)) throw new ErroFerramenta('Essa eu já estou adiantando.');
    if (this.atual) {
      if (this.fila.length >= MAX_FILA) throw new ErroFerramenta(`Já tem ${MAX_FILA} tarefas na fila. Espere uma terminar.`);
      this.fila = [...this.fila, t.id];
      this.p.mudou();
      return 'na fila';
    }
    this.comecar(t, true);
    return 'começou';
  }

  private comecar(t: Readonly<Tarefa>, pedida: boolean): void {
    this.equipe.esquecer(AJUDANTE_DA_LISTA);
    this.atual = { id: t.id, pedida };
    // A frase de uma tarefa que nasceu de um e-mail não é da pessoa.
    try { this.equipe.mandar(AJUDANTE_DA_LISTA, pedidoDaLista(t, this.p.deposito.ler(), this.agora()), { pessoa: t.deFora ? '' : t.texto, externo: t.deFora === true, semTotal: true }); } catch (e) { this.atual = null; throw e; }
    this.p.mudou();
  }

  private terminou(w: Readonly<TrabalhoDeAgente>, externo: boolean): void {
    const { atual } = this;
    this.atual = null;
    const erro = w.estado === 'erro', em = this.agora().toISOString();
    const adianto: Adianto = { ...(erro ? { estado: 'erro' as const, texto: umaLinha(w.resultado ?? '', 300) } : lerAdianto(w.resultado ?? '')), em, ...(externo ? { deFora: true as const } : {}) };
    let t: Tarefa | undefined;
    // Ela pode ter concluído ou apagado a tarefa enquanto ele trabalhava.
    this.p.deposito.mudar((d) => { t = d.tarefas.find((x) => x.id === atual?.id && !x.feita); if (t) t.adianto = adianto; });
    if (t && atual?.pedida) {
      const texto = { pronto: `Adiantei "${t.texto}". Está na sua lista.`, nao: `Em "${t.texto}" eu não consigo ajudar daqui.${adianto.texto ? ` ${adianto.texto}` : ''}`, erro: `Não consegui adiantar "${t.texto}". ${adianto.texto}`.trim() }[adianto.estado];
      this.p.emitir({ tipo: 'aviso', titulo: 'Sua lista', texto, falar: true, tom: erro ? 'erro' : adianto.estado === 'pronto' ? 'ok' : 'info' });
    }
    this.p.mudou();
    this.seguir();
  }

  private seguir(): void {
    while (this.fila.length && !this.atual) {
      const [id, ...resto] = this.fila;
      this.fila = resto;
      const t = this.p.deposito.ler().tarefas.find((x) => x.id === id && !x.feita);
      if (t) try { this.comecar(t, true); } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; this.fila = []; }
    }
  }

  /** Chamado a cada minuto. Um erro de uma tarefa não é tentado de novo sozinho: a próxima é outra. */
  tique(): void {
    if (this.atual || !this.p.longe() || !this.p.livre() || !this.p.comIa() || this.p.impede?.()) return;
    const t = proximaDaLista(this.p.deposito.ler(), this.agora());
    if (!t) return;
    this.p.deposito.mudar((d) => { d.adiantar = contarMaisUma(d.adiantar, this.agora()); });
    try { this.comecar(t, false); } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; }
  }
}
