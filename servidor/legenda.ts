import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { FilaDeTraducao, pedidoDeTraducao, Legenda, type FonteDaLegenda, type TextoDaLegenda } from '../nucleo/legenda';
import { ErroVoz } from './voz/local';

/** Meio segundo de som por vez, em 16 bits. */
const PEDACO = 16_000;
/** Quatro segundos na fila: ao vivo, é melhor pular um trecho do que mostrar legenda atrasada. */
const MAX_FILA = 8;
/** Espiar a frase no meio custa processador. Se este PC demora mais do que isto, ele só escreve no fim da frase. */
const DEVAGAR = 450;
/** A página tem este tempo para começar a mandar o som. */
const SEM_SOM = 15_000;

export interface EscutaDaLegenda { ouvir(pcm: ArrayBuffer, espiar: boolean): Promise<{ falas: string[]; parcial: string }>; fechar(): void }

interface Fontes {
  escutar(): EscutaDaLegenda;
  mutado(): boolean;
  mudou(): void;
  escreveu(t: TextoDaLegenda): void;
  aviso(texto: string, tom: 'info' | 'erro'): void;
  /** Uma tradução na IA que a pessoa viu antes do clique. Se ela mudou, falha com ErroFerramenta. */
  traduzir(pedido: string, para: string, sinal: AbortSignal): Promise<string>;
  /** Uma IA deste PC, que demora alguns segundos para carregar na primeira vez. */
  local?(para: string): boolean;
}

/** O som entra, vira frase na tela e some. Nada vai para o disco nem para a conversa. */
export class LegendaDoPc {
  readonly legenda: Legenda;
  private escuta: EscutaDaLegenda | null = null;
  private juntos: Buffer[] = [];
  private tamanho = 0;
  private fila = 0;
  private n = 0;
  private demora = 0;
  private ligouEm = 0;
  private chegou = false;
  private traducao: { fila: FilaDeTraducao; corte: AbortController } | null = null;

  constructor(private readonly f: Fontes) { this.legenda = new Legenda({ mudou: () => f.mudou(), escreveu: (t) => f.escreveu(t) }); }

  get ligada(): boolean { return this.legenda.ligada; }

  /** Só chega aqui pelo clique em Começar. */
  comecar(fonte: FonteDaLegenda, traduzir: boolean, para: string): void {
    if (this.legenda.estado().etapa !== 'pedido') throw new ErroFerramenta('Peça a legenda de novo.');
    if (fonte === 'mic' && this.f.mutado()) throw new ErroFerramenta('O microfone está no mudo. Ligue ele no alto da tela ou escolha o som do PC.');
    this.soltar();
    let escuta: EscutaDaLegenda;
    try { escuta = this.f.escutar(); } catch (e) { throw e instanceof ErroVoz ? new ErroFerramenta(e.message) : e; }
    this.escuta = escuta;
    this.ligouEm = Date.now();
    this.chegou = false;
    this.legenda.comecar(fonte, traduzir);
    if (traduzir) this.abrirTraducao(para);
  }

  parar(motivo = ''): boolean {
    this.soltar();
    const estava = this.legenda.ligada;
    const parou = this.legenda.parar();
    if (estava && motivo) this.f.aviso(motivo, 'info');
    return parou;
  }

  traduzir(sim: boolean, para: string): void {
    if (!this.legenda.ligada) return;
    this.fecharTraducao();
    this.legenda.traduzir(sim);
    if (sim) this.abrirTraducao(para);
  }

  som(b: Buffer): void {
    if (!this.legenda.ligada || !this.escuta || (this.legenda.estado().fonte === 'mic' && this.f.mutado())) return;
    this.chegou = true;
    this.juntos.push(b);
    this.tamanho += b.length;
    if (this.tamanho < PEDACO) return;
    const junto = new Uint8Array(Buffer.concat(this.juntos)).buffer;
    this.juntos = [];
    this.tamanho = 0;
    if (this.fila >= MAX_FILA) return this.legenda.avisar('Este PC está ocupado demais para acompanhar, então pulo alguns trechos.');
    const escuta = this.escuta;
    // Uma espiada por segundo já parece ao vivo.
    const espiar = ++this.n % 2 === 0 && this.fila === 0 && this.demora < DEVAGAR;
    const comeco = Date.now();
    this.fila++;
    escuta.ouvir(junto, espiar).then((x) => {
      if (escuta !== this.escuta) return;
      // A folga volta aos poucos, para tentar espiar de novo quando o PC desafogar.
      this.demora = espiar ? Date.now() - comeco : this.demora * 0.97;
      for (const fala of x.falas) { this.legenda.ouviu(fala); this.traducao?.fila.entrar(fala); }
      if (x.parcial) this.legenda.espiou(x.parcial);
    }, () => { if (escuta === this.escuta) this.parar('A escuta parou no meio, então desliguei a legenda. Peça de novo para eu tentar outra vez.'); })
      .finally(() => { if (escuta === this.escuta) this.fila--; });
  }

  tique(): void {
    if (this.legenda.tique() === 'esquecida') return void this.parar('Faz uma hora que ninguém fala, então desliguei a legenda.');
    if (this.legenda.ligada && !this.chegou && Date.now() - this.ligouEm > SEM_SOM) this.parar('O som não chegou, então desliguei a legenda. Peça de novo para eu tentar outra vez.');
  }

  private abrirTraducao(para: string): void {
    const corte = new AbortController();
    const fila = new FilaDeTraducao({
      traduzir: (pedido) => this.f.traduzir(pedido, para, corte.signal),
      pronta: (t) => this.legenda.traduziu(t),
      desistiu: (motivo) => { if (this.traducao?.fila !== fila) return; this.fecharTraducao(); this.legenda.traduzir(false); this.legenda.avisar(`Parei de traduzir. ${motivo}`); },
    });
    this.traducao = { fila, corte };
    // Carrega já no clique. Sem isto, as primeiras frases chegam uns 5 segundos depois da fala.
    if (this.f.local?.(para)) void this.f.traduzir(pedidoDeTraducao('Hello.', []), para, corte.signal).catch(() => undefined);
  }

  private fecharTraducao(): void { this.traducao?.fila.parar(); this.traducao?.corte.abort(); this.traducao = null; }

  private soltar(): void {
    this.fecharTraducao();
    this.escuta?.fechar();
    this.escuta = null;
    this.juntos = [];
    this.tamanho = this.fila = this.n = this.demora = 0;
  }
}
