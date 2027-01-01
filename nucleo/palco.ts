import type { Andamento } from './andamento';
import type { RespostaDada } from './perguntas';
import type { Assistente, Dependencias } from './assistente';
import { paraATela, tituloDe, type Conversas } from './conversas';
import type { Ferramenta } from './ferramentas/registro';
import type { DoServidor, PedidoConfirmacao } from './protocolo';
import { normalizar } from './texto';
import { novoId } from './tipos';

/** Uma conversa que continua trabalhando enquanto a pessoa está em outra. */
export interface ConversaDeFundo { id: string; /** Qual é no histórico, depois da primeira resposta. */ conversa?: string; titulo: string; estado: 'rodando' | 'esperando' | 'pronta' | 'erro' | 'parada'; andamento: string; inicio: string; fim?: string; /** A pessoa disse não a algo que ela pediu para fazer. */ negou?: true }

/** Cada uma gasta a IA ao mesmo tempo que as outras. */
export const MAX_NO_FUNDO = 3;
/** As que já terminaram e continuam no quadro, esperando a pessoa ver. */
const MAX_PRONTAS = 5;
/** As que saíram da tela e ainda sabem desfazer o que fizeram. */
const MAX_SAIDAS = 6;

const PEDE = /^(?:menoli )?(?:pode )?(?:(?:deixa|deixe|bota|bote|poe|ponha|coloca|coloque|manda|mande|passa|passe|continua|continue|segue|siga|roda|rode|faz|faca|vai (?:fazendo|continuando|rodando|trabalhando)|termina|termine|fica (?:fazendo|trabalhando)) ?)(?:(?:com )?(?:isso|isto|ele|ela|este|esse|essa|esta|essa conversa|esta conversa|esse pedido|este pedido|o resto) ?(?:ai|aqui)? ?)?(?:rodando |trabalhando |fazendo |continuando )?(?:em|no|pro|para o|por) (?:segundo plano|plano de fundo|fundo|background)(?: (?:pra mim|por favor|ai|enquanto isso))?$/;
/** "Deixa isso em segundo plano", com ele no meio de um pedido. */
export const pedeSegundoPlano = (texto: string): boolean => texto.length < 120 && PEDE.test(normalizar(texto).replace(/[.,!]+/g, ' ').replace(/\s+/g, ' ').trim());

const TROCAM_DE_CONVERSA = new Set(['abrir_conversa', 'nova_conversa', 'conversa_temporaria', 'renomear_conversa', 'abrir_projeto', 'sair_do_projeto']);
/** A tela e o mouse são um só, e quem está na frente é quem troca de conversa. */
export const soNaFrente = (f: Pick<Ferramenta, 'nome' | 'grupo' | 'soLeitura'>): boolean => TROCAM_DE_CONVERSA.has(f.nome) || (f.grupo === 'tela' && !f.soLeitura) || f.nome === 'ajustar';
export const ESTA_NO_FUNDO = 'Esta conversa está em segundo plano, e isso só dá para fazer com ela aberta na tela. Faça o resto e, no fim, diga à pessoa para abrir esta conversa e pedir de novo.';

/** O pedido que está andando, do jeito que a tela precisa para mostrar no meio. */
interface Andando { id: string; voce: string; texto: string; passo: string; extras: DoServidor[] }
const EXTRAS: ReadonlySet<DoServidor['tipo']> = new Set(['fontes', 'fotos', 'opinioes', 'etapas', 'entregas']);

interface Cena {
  id: string; assistente: Assistente; d: Dependencias;
  lugar: 'frente' | 'fundo' | 'fora';
  andando: Andando | null; cartao: PedidoConfirmacao | null;
  /** A última resposta que não entrou na conversa, como um erro. */
  sobrou: { a: Andando; r: Extract<DoServidor, { tipo: 'resposta' }> } | null;
  titulo: string; estado: ConversaDeFundo['estado']; inicio: string; fim?: string; negou?: boolean;
}

export interface PartesDoPalco {
  /** As conversas de quem está na frente. */
  conversas: Conversas;
  criar(d: Required<Pick<Dependencias, 'emitir' | 'conversas' | 'noFundo'>>): { assistente: Assistente; d: Dependencias };
  emitir(m: DoServidor): void;
  mudou(): void;
  terminou(c: ConversaDeFundo): void;
  /** O quadro que a pessoa acompanha. */
  andamento?: Andamento;
  agora?: () => Date;
}

/** As conversas da janela: uma na frente, com quem a pessoa fala, e as que continuam atrás. */
export class Palco {
  private frente: Cena;
  private fundo: Cena[] = [];
  private saidas: Cena[] = [];
  /** A que a pessoa pediu para abrir: vem quando a da frente terminar de responder. */
  private pedida = '';

  constructor(private readonly p: PartesDoPalco) { this.frente = this.nova(); }

  get assistente(): Assistente { return this.frente.assistente; }
  /** Alguma atrás está trabalhando agora, sem contar quem espera um clique. */
  get algumaRodando(): boolean { return this.fundo.some((c) => c.estado === 'rodando'); }
  get algumaAberta(): boolean { return this.fundo.some((c) => c.estado === 'rodando' || c.estado === 'esperando'); }
  lista(): ConversaDeFundo[] { return this.fundo.map(resumo); }
  cartoes(): PedidoConfirmacao[] { return this.fundo.flatMap((c) => c.cartao ?? []); }
  /** O cartão da conversa da frente, para uma tela que abriu com ele já esperando. */
  get cartaoDaFrente(): PedidoConfirmacao | null { return this.frente.cartao; }
  private agora(): string { return (this.p.agora?.() ?? new Date()).toISOString(); }

  private nova(): Cena {
    const c = { id: novoId(), lugar: 'frente', andando: null, cartao: null, sobrou: null, titulo: '', estado: 'rodando', inicio: '' } as unknown as Cena;
    Object.assign(c, this.p.criar({ conversas: this.p.conversas, emitir: (m) => this.ouvir(c, m), noFundo: () => c.lugar !== 'frente' }));
    return c;
  }

  private ouvir(c: Cena, m: DoServidor): void {
    const { assistente: a } = c;
    this.p.andamento?.ouvir(m, { cena: c.id, pedido: a.pedidoDeAgora, parou: a.parou, passageira: a.semCensura || a.temporaria, fundo: c.lugar === 'frente' ? undefined : c.id, conversa: c.d.conversas?.aberta?.id, parar: () => a.cancelar() });
    if (m.tipo === 'estado') {
      const q = m.estado === 'dormindo' ? null : c.assistente.pedidoDeAgora;
      if (!q) { if (m.estado === 'dormindo') c.andando = null; } else if (c.andando?.id !== q.id) { c.andando = { ...q, texto: '', passo: '', extras: [] }; c.sobrou = null; c.negou = false; }
    }
    if (c.andando) {
      if (m.tipo === 'passo') c.andando.passo = m.titulo;
      else if (m.tipo === 'trecho') c.andando.texto += m.texto;
      else if (EXTRAS.has(m.tipo)) c.andando.extras.push(m);
      else if (m.tipo === 'resposta') { const ficou = c.d.conversas?.aberta?.falas.some((f) => f.id === m.id); c.sobrou = ficou ? null : { a: c.andando, r: m }; }
    }
    if (m.tipo === 'confirmacao') c.cartao = m.pedido;
    if (m.tipo === 'confirmacao_fim') c.cartao = null;
    if (c.lugar === 'frente') {
      this.p.emitir(m);
      if (this.pedida && m.tipo === 'estado' && m.estado === 'dormindo') { const id = this.pedida; this.pedida = ''; queueMicrotask(() => this.trazer(id)); }
      return;
    }
    if (m.tipo === 'confirmacao_fim') { if (c.estado === 'esperando') c.estado = 'rodando'; this.p.emitir(m); this.p.mudou(); }
    if (c.lugar === 'fora') return;
    if (m.tipo === 'confirmacao') { c.estado = 'esperando'; this.p.emitir({ tipo: 'confirmacao', pedido: doFundo(c) }); this.p.mudou(); }
    if (m.tipo === 'aviso') this.p.emitir({ ...m, falar: false });
    if (m.tipo === 'passo') this.p.mudou();
    if (m.tipo === 'resposta') c.estado = m.erro ? 'erro' : 'pronta';
    if (m.tipo === 'estado' && m.estado === 'dormindo') {
      if (c.estado === 'rodando' || c.estado === 'esperando') c.estado = 'parada';
      c.fim = this.agora();
      c.titulo = c.d.conversas?.aberta?.titulo || c.titulo;
      this.p.mudou();
      if (c.estado !== 'parada') this.p.terminou(resumo(c));
    }
  }

  /** A conversa da frente continua atrás, e a tela fica livre para outra. */
  levar(): 'foi' | 'cheio' | 'nao' {
    const c = this.frente;
    const pedido = c.assistente.pedidoDeAgora;
    if (!pedido || !c.assistente.podeIrAoFundo) return 'nao';
    if (this.fundo.filter((x) => x.estado === 'rodando' || x.estado === 'esperando').length >= MAX_NO_FUNDO) return 'cheio';
    const irma = this.p.conversas.irma();
    const { aberta } = this.p.conversas;
    if (aberta) irma.seguir(aberta);
    this.p.conversas.nova();
    Object.assign(c, { lugar: 'fundo', estado: c.cartao ? 'esperando' : 'rodando', inicio: this.agora(), titulo: aberta?.titulo || tituloDe([{ de: 'voce', texto: pedido.voce, quando: '' }]) });
    c.d.conversas = irma;
    this.p.andamento?.mudouDeLugar(c.id, c.id);
    this.fundo.unshift(c);
    for (const velha of this.fundo.filter((x) => x.fim).slice(MAX_PRONTAS)) this.tirar(velha.id);
    this.frente = this.nova();
    this.p.emitir({ tipo: 'estado', estado: 'dormindo' });
    this.p.emitir({ tipo: 'conversa_limpa', fundo: true });
    // O cartão aberto agora é de outra conversa, e precisa dizer de qual.
    if (c.cartao) { this.p.emitir({ tipo: 'confirmacao_fim', id: c.cartao.id }); this.p.emitir({ tipo: 'confirmacao', pedido: doFundo(c) }); }
    this.p.mudou();
    return 'foi';
  }

  /** Traz uma de trás para a frente, no meio do pedido ou já pronta. A que estava na frente vai para trás, se estiver trabalhando. */
  trazer(id: string): 'foi' | 'cheio' | 'nao' {
    const c = this.fundo.find((x) => x.id === id);
    if (!c || this.frente.assistente.semCensura) return 'nao';
    const antes = this.fundo;
    this.fundo = antes.filter((x) => x !== c);
    if (this.levar() === 'cheio') { this.fundo = antes; return 'cheio'; }
    this.sair(this.frente);
    this.p.conversas.nova();
    const irma = c.d.conversas!;
    if (irma.aberta) this.p.conversas.seguir(irma.aberta);
    irma.soltar();
    c.d.conversas = this.p.conversas;
    c.lugar = 'frente';
    this.p.andamento?.mudouDeLugar(c.id, undefined);
    this.frente = c;
    if (c.cartao) { this.p.emitir({ tipo: 'confirmacao_fim', id: c.cartao.id }); this.p.emitir({ tipo: 'confirmacao', pedido: c.cartao }); }
    this.mostrar();
    this.p.mudou();
    return 'foi';
  }

  /** Desenha de novo na tela a conversa da frente, com o pedido que ainda está andando. */
  mostrar(): void { for (const m of this.desenho()) this.p.emitir(m); }

  /** O que uma tela que acabou de abrir precisa receber para ficar igual às outras. */
  desenho(): DoServidor[] {
    const { andando, sobrou, titulo } = this.frente;
    const { aberta } = this.p.conversas;
    const a = andando ?? sobrou?.a;
    const conversa: DoServidor = { tipo: 'conversa_aberta', titulo: aberta?.titulo ?? titulo, falas: paraATela(aberta?.falas ?? []), ...(a ? { andando: { id: a.id, voce: a.voce, texto: andando ? a.texto : sobrou!.r.texto, ...(andando ? {} : { pronta: true as const, ...(sobrou!.r.erro ? { erro: true as const } : {}) }) } } : {}) };
    return [conversa, ...(a?.extras ?? []), ...(andando ? [{ tipo: 'estado', estado: 'pensando' } as const] : []), ...(andando?.passo ? [{ tipo: 'passo', id: andando.id, ferramenta: '', titulo: andando.passo } as const] : [])];
  }

  /** Qual, das de trás, é esta conversa do histórico. */
  onde(conversa: string): string | null { return this.fundo.find((c) => c.d.conversas?.aberta?.id === conversa)?.id ?? null; }

  /** No meio de um pedido que mandou abrir outra conversa. */
  trazerDepois(id: string): void { this.pedida = id; }

  parar(id: string): void { this.fundo.find((c) => c.id === id)?.assistente.cancelar(); }

  /** Some do quadro. Trabalhando, para antes. O que ela fez continua no histórico e dá para desfazer. */
  tirar(id: string): void {
    const c = this.fundo.find((x) => x.id === id);
    if (!c) return;
    this.fundo = this.fundo.filter((x) => x !== c);
    this.sair(c);
    c.d.conversas?.soltar();
    this.p.mudou();
  }

  /** As de trás param, e continuam no quadro. */
  pararTodas(): void { for (const c of this.fundo) c.assistente.cancelar(); }
  tirarTodas(): void { for (const c of [...this.fundo]) this.tirar(c.id); }

  confirmar(id: string, aceita: boolean, sempre = false, resposta?: RespostaDada): void {
    for (const c of [this.frente, ...this.fundo]) {
      if (!aceita && c.cartao?.id === id && !c.cartao.escolha) c.negou = true;
      c.assistente.confirmar(id, aceita, sempre, resposta);
    }
  }

  quemDesfaz(id: string): Assistente | null { return [...this.fundo, ...this.saidas].find((c) => c.assistente.temVolta(id))?.assistente ?? null; }

  private sair(c: Cena): void {
    c.lugar = 'fora';
    c.assistente.despedir();
    // Ela não escreve mais na conversa da frente, que agora é de outra.
    if (c.d.conversas === this.p.conversas) { c.d.conversas = this.p.conversas.irma(); c.d.conversas.soltar(); }
    this.saidas = [c, ...this.saidas].slice(0, MAX_SAIDAS);
  }
}

const resumo = (c: Cena): ConversaDeFundo => {
  const conversa = c.d.conversas?.aberta?.id;
  return { id: c.id, ...(conversa ? { conversa } : {}), titulo: c.titulo, estado: c.estado, andamento: c.estado === 'rodando' ? c.andando?.passo || 'Pensando' : '', inicio: c.inicio, ...(c.fim ? { fim: c.fim } : {}), ...(c.negou ? { negou: true as const } : {}) };
};
const doFundo = (c: Cena): PedidoConfirmacao => ({ ...c.cartao!, conversa: c.titulo });
