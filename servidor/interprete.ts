import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { Interprete, ordemAoInterprete, pedidoAoInterprete, sistemaDoInterprete, type CodigoDeLingua, type ConversaInterpretada, type FalaTraduzida, type Ouvido } from '../nucleo/interprete';
import { ErroVoz } from './voz/local';

/** Meio segundo de som por vez, em 16 bits. */
const PEDACO = 16_000;
/** Dez segundos na fila. Aqui perder um trecho é pior do que atrasar um pouco. */
const MAX_FILA = 20;
/** Espiar a frase no meio custa processador. Se este PC demora mais do que isto, o texto só aparece no fim da frase. */
const DEVAGAR = 450;
/** A página tem este tempo para começar a mandar o som. */
const SEM_SOM = 15_000;

export interface EscutaDoInterprete { ouvir(pcm: ArrayBuffer, espiar: boolean): Promise<Ouvido>; fechar(): void }
/** As falas só vão quando mudam: a frase que está sendo dita muda o tempo todo. */
export type NovidadeDoInterprete = Omit<ConversaInterpretada, 'falas'> & { falas?: FalaTraduzida[] };

interface Fontes {
  escutar(): EscutaDoInterprete;
  mutado(): boolean;
  quemSou(): { nome: string; grafias: readonly string[] };
  mudou(): void;
  escreveu(c: NovidadeDoInterprete): void;
  aviso(texto: string, tom: 'info' | 'erro'): void;
  /** Uma tradução na IA que a pessoa viu antes do clique. Se ela mudou, falha com ErroFerramenta. */
  traduzir(sistema: string, pedido: string, para: string, sinal: AbortSignal): Promise<string>;
  /** Uma IA deste PC, que demora alguns segundos para carregar na primeira vez. */
  local?(para: string): boolean;
}

/** Duas pessoas, duas línguas. O som vira texto aqui, a IA traduz e a tela fala. Nada vai para o disco nem para a conversa com ele. */
export class InterpreteDoPc {
  readonly interprete: Interprete;
  private escuta: EscutaDoInterprete | null = null;
  private corte = new AbortController();
  private para = '';
  private juntos: Buffer[] = [];
  private tamanho = 0;
  private fila = 0;
  private n = 0;
  private demora = 0;
  private ligouEm = 0;
  private teveSom = false;
  private falas: FalaTraduzida[] | null = null;

  constructor(private readonly f: Fontes) {
    this.interprete = new Interprete({
      mudou: () => f.mudou(),
      escreveu: (c) => { const { falas, ...resto } = c, novas = falas !== this.falas; this.falas = falas; f.escreveu(novas ? { ...resto, falas } : resto); },
      traduzir: (pedido, lingua) => f.traduzir(sistemaDoInterprete(lingua), pedido, this.para, this.corte.signal),
    });
  }

  get ligada(): boolean { return this.interprete.ligado; }

  /** Só chega aqui pelo clique em Começar. */
  comecar(lingua: CodigoDeLingua, comVoz: boolean, para: string): void {
    if (this.interprete.estado().etapa !== 'pedido') throw new ErroFerramenta('Peça o intérprete de novo.');
    if (this.f.mutado()) throw new ErroFerramenta('O microfone está no mudo. Ligue ele no alto da tela.');
    this.soltar();
    try { this.escuta = this.f.escutar(); } catch (e) { throw e instanceof ErroVoz ? new ErroFerramenta(e.message) : e; }
    this.para = para;
    this.corte = new AbortController();
    this.ligouEm = Date.now();
    this.teveSom = false;
    this.interprete.comecar(lingua, comVoz);
    // Carrega já no clique. Sem isto, a primeira tradução chega uns segundos depois da fala.
    if (this.f.local?.(para)) void this.f.traduzir(sistemaDoInterprete(lingua), pedidoAoInterprete('Oi.', [], 'voce', lingua), para, this.corte.signal).catch(() => undefined);
  }

  parar(motivo = ''): boolean {
    const estava = this.ligada;
    this.soltar();
    const parou = this.interprete.parar();
    if (estava && motivo) this.f.aviso(motivo, 'info');
    return parou;
  }

  som(b: Buffer): void {
    this.teveSom = true;
    if (!this.ligada || !this.escuta || this.f.mutado() || this.interprete.estado().pausado) { this.juntos = []; this.tamanho = 0; return; }
    this.juntos.push(b);
    this.tamanho += b.length;
    if (this.tamanho < PEDACO) return;
    const junto = new Uint8Array(Buffer.concat(this.juntos)).buffer;
    this.juntos = [];
    this.tamanho = 0;
    if (this.fila >= MAX_FILA) return this.interprete.avisar('Este PC está ocupado demais para acompanhar, então perdi um trecho. Fechem os programas pesados.');
    const escuta = this.escuta;
    const espiar = ++this.n % 2 === 0 && this.fila === 0 && this.demora < DEVAGAR;
    const comeco = Date.now();
    this.fila++;
    escuta.ouvir(junto, espiar).then((x) => {
      if (escuta !== this.escuta) return;
      // A folga volta aos poucos, para tentar espiar de novo quando o PC desafogar.
      this.demora = espiar ? Date.now() - comeco : this.demora * 0.97;
      const { nome, grafias } = this.f.quemSou();
      for (const [i, fala] of x.falas.entries()) {
        const ordem = ordemAoInterprete(fala, nome, grafias);
        if (!ordem) continue;
        if (i) this.interprete.chegou({ falas: x.falas.slice(0, i), parcial: '', falando: false });
        return void (ordem === 'parar' ? this.parar() : this.interprete.pausar(true));
      }
      this.interprete.chegou(x);
    }, () => { if (escuta === this.escuta) this.parar('A escuta parou no meio, então encerrei o intérprete. Peça de novo para eu tentar outra vez.'); })
      .finally(() => { if (escuta === this.escuta) this.fila--; });
  }

  tique(): void {
    if (this.interprete.tique() === 'esquecido') return void this.parar('Faz meia hora que ninguém fala, então encerrei o intérprete.');
    if (this.ligada && !this.teveSom && Date.now() - this.ligouEm > SEM_SOM) this.parar('O som do microfone não chegou, então encerrei o intérprete. Peça de novo para eu tentar outra vez.');
  }

  private soltar(): void {
    this.corte.abort();
    this.escuta?.fechar();
    this.escuta = null;
    this.juntos = [];
    this.tamanho = this.fila = this.n = this.demora = 0;
  }
}
