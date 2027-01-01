import { PassThrough, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { clearScreenDown, createInterface, cursorTo, moveCursor, type Interface } from 'node:readline';

const COLA = '\u001b[200~';
const FIM_DA_COLA = '\u001b[201~';
/** Uma cola de uma linha só até este tamanho entra como se tivesse sido digitada. */
const CABE_NA_LINHA = 300;
/** Quem estava digitando quando a pergunta apareceu só passa a responder depois de uma pausa deste tamanho. */
const PAUSA_MS = 400;
/** O mesmo tamanho em que o campo da janela vira anexo. */
const VIRA_ANEXO = 2000;
const MARCA = /\[Colado (\d+): [^\]\n]*\]/g;
const MARCA_DE_IMAGEM = /\[Imagem (\d+)\]/g;

/** O que o readline tem e os tipos dele não contam. */
type PorDentro = Interface & { line: string; cursor: number; prevRows: number; history: string[] };
export interface ColaDoTerminal { entrada: NodeJS.ReadableStream & { setRawMode?(m: boolean): unknown }; saida: NodeJS.WritableStream & { columns?: number } }
interface Espera { pedido: boolean; marca: string; ok(l: string | null): void }

export interface OpcoesDoTeclado extends ColaDoTerminal {
  /** O que o Tab completa: as opções e o pedaço que elas trocam. */
  completar(linha: string): [string[], string] | Promise<[string[], string]>;
  /** Ctrl+C, ou Esc quando não é a vez de escrever um pedido. `escrevia`: havia um texto no campo, que foi apagado. */
  interromper(onde: 'pedido' | 'pergunta' | 'trabalho', escrevia: boolean): void;
  fechar(): void;
  /** Uma linha escrita enquanto eu trabalho ou pergunto algo. Verdadeiro: já foi atendida, e não entra na fila. */
  naHora?(linha: string): boolean;
  /** Ctrl+V ou Alt+V: a linha já mostra a marca da imagem `n`, e falta buscar. */
  imagem(n: number): void;
  /** O que aparece antes do que é digitado enquanto eu trabalho. */
  marcaDaFila(fila: readonly string[]): string;
}

/**
 * O teclado do comando `menoli`: editar a linha, as setas para os pedidos antigos, Tab, colar várias linhas e escrever o
 * próximo pedido enquanto o atual ainda roda. O que eu escrevo sai sempre acima do que a pessoa está digitando.
 */
export class Teclado {
  private readonly r: PorDentro;
  private readonly entrada = new PassThrough();
  private readonly letras = new StringDecoder('utf8');
  private espera: Espera | null = null;
  /** O pedido que a pessoa ia escrever quando apareceu uma pergunta de um trabalho que começou sozinho. */
  private adiada: Espera | null = null;
  private fila: string[] = [];
  private readonly colados: string[] = [];
  private imagens = 0;
  /** A linha de digitar está na tela. */
  private visivel = false;
  /** O pedaço de linha que eu ainda não mostrei, porque a pessoa está digitando embaixo. */
  private guardado = '';
  private noComeco = true;
  /** A linha em que eu parei no meio. */
  private parcial = '';
  /** O mesmo, quando a linha de digitar entrou embaixo dela: eu volto lá para terminar. */
  private interrompida = '';
  private ultimaTecla = 0;
  private desvia = false;
  private rascunho = '';
  private resto = '';
  /** O Node 24 entrega um pedido de várias linhas de trás para a frente, então eu guardo o que estava no campo. */
  private mandada = '';
  private largura: number;
  fechou = false;

  constructor(private readonly o: OpcoesDoTeclado) {
    this.largura = o.saida.columns ?? 120;
    const tela = Object.assign(new Writable(), { write: (t: string | Uint8Array): boolean => { if (this.visivel) o.saida.write(t); return true; } });
    Object.defineProperty(tela, 'columns', { get: () => this.largura });
    o.saida.on('resize', () => { this.medir(o.saida.columns); tela.emit('resize'); });
    if (o.entrada.setRawMode) Object.assign(this.entrada, { setRawMode: (m: boolean) => o.entrada.setRawMode!(m) });
    this.r = createInterface({ input: this.entrada, output: tela, terminal: true, historySize: 200, removeHistoryDuplicates: true, escapeCodeTimeout: 100, completer: (l: string, pronto: (erro: null, achou: [string[], string]) => void) => { void Promise.resolve(o.completar(l)).catch((): [string[], string] => [[], '']).then((achou) => { pronto(null, achou); }); } }) as PorDentro;
    this.r.on('line', () => this.linha(this.mandada));
    this.r.on('SIGINT', () => this.parar());
    this.r.on('close', () => { this.fechou = true; this.visivel = false; if (this.espera) this.responder(null); else o.fechar(); const e = this.adiada; this.adiada = null; e?.ok(null); });
    // O readline não guarda em que altura da linha o cursor está quando ela passa da largura da janela.
    this.entrada.prependListener('keypress', () => { this.r.prevRows = this.altura(); });
    this.entrada.on('keypress', (_t: string, tecla?: { name?: string }) => this.depoisDaTecla(tecla?.name));
    o.entrada.on('data', (d: Buffer | string) => this.chegou(typeof d === 'string' ? d : this.letras.write(d)));
    o.entrada.on('end', () => { if (!this.fechou) this.r.close(); });
    // Com isso, o terminal avisa onde começa e onde acaba o que foi colado. No Windows quem avisa é o script.
    if (o.entrada.setRawMode) { o.saida.write('\u001b[?2004h'); process.once('exit', () => o.saida.write('\u001b[?2004l')); }
  }

  /** O próximo pedido: o que já estava na fila, ou o que a pessoa escrever. */
  pedido(marca: string): Promise<string | null> {
    const l = this.fila.shift();
    if (l === undefined) return this.ler(marca, true);
    this.esconder();
    this.novaLinha();
    this.cru(`${marca}${l}\n`);
    this.conferir();
    return Promise.resolve(l);
  }

  /** Uma pergunta no meio do caminho. O que a pessoa estava digitando fica guardado, e volta depois. `surpresa`: ela pode estar no meio de uma palavra. */
  pergunta(marca: string, surpresa = false): Promise<string | null> {
    this.desvia = surpresa && (this.r.line !== '' || Date.now() - this.ultimaTecla < PAUSA_MS * 2);
    if (this.desvia) this.ultimaTecla = Date.now();
    return this.ler(marca, false);
  }

  private ler(marca: string, pedido: boolean): Promise<string | null> {
    if (this.fechou) return Promise.resolve(null);
    return new Promise((ok) => {
      this.esconder();
      if (!pedido) { this.rascunho = this.r.line || this.rascunho; this.por(''); }
      this.novaLinha();
      if (!pedido && this.espera?.pedido) this.adiada = this.espera;
      this.espera = { pedido, marca, ok };
      this.r.setPrompt(marca);
      this.mostrar();
    });
  }

  /** A pergunta não vale mais. */
  largar(): void {
    if (!this.espera) return;
    this.esconder();
    this.espera = null;
    this.desvia = false;
    this.voltarAoRascunho();
  }


  esvaziarFila(): number { return this.fila.splice(0).length; }

  get temFila(): boolean { return this.fila.length > 0; }

  /** Volta para a fila o que não deu para fazer na hora. Se ela já está esperando um pedido, é a vez dele. */
  enfileirar(l: string): void {
    const e = this.espera;
    if (!e?.pedido) { this.fila.push(l); return this.conferir(); }
    const escrevia = this.r.line;
    this.esconder();
    this.novaLinha();
    this.cru(`${e.marca}${l}\n`);
    this.responder(l);
    if (escrevia) this.conferir();
  }

  escrever(t: string): void {
    if (!this.visivel) return this.cru(t);
    this.guardado += t;
    const corte = this.guardado.lastIndexOf('\n') + 1;
    if (!corte) return;
    this.apagar();
    this.cru(this.guardado.slice(0, corte));
    this.guardado = this.guardado.slice(corte);
    this.mostrar();
  }

  /** O terminal volta ao normal enquanto um comando da pessoa roda, e o Ctrl+C chega nele. */
  async emprestar<T>(f: () => Promise<T>): Promise<T> {
    const { entrada } = this.o;
    if (!entrada.setRawMode) return f();
    entrada.pause();
    entrada.setRawMode(false);
    try { return await f(); } finally { if (!this.fechou) { entrada.setRawMode(true); entrada.resume(); } }
  }

  /** Põe a marca de uma imagem nova onde o cursor está, e devolve o número dela. */
  porImagem(): number {
    this.imagens += 1;
    const { line, cursor } = this.r;
    this.digitar(`${cursor && !/\s/.test(line[cursor - 1]!) ? ' ' : ''}[Imagem ${this.imagens}] `);
    return this.imagens;
  }

  /** A imagem não veio, então a marca dela sai da linha. */
  tirarImagem(n: number): void {
    const marca = `[Imagem ${n}] `, sem = (l: string) => l.replace(marca, '');
    this.rascunho = sem(this.rascunho);
    const { line, cursor } = this.r, onde = line.indexOf(marca);
    if (onde < 0) return;
    const visivel = this.visivel;
    if (visivel) this.esconder();
    Object.assign(this.r, { line: sem(line), cursor: cursor > onde ? Math.max(onde, cursor - marca.length) : cursor });
    if (visivel && (this.espera || this.r.line || this.fila.length)) this.mostrar();
  }

  /** Troca cada marca de cola pelo texto. O que é grande vai à parte. `imagens`: as que estão na linha, na ordem em que a IA vai ver. */
  abrirColados(l: string): { texto: string; anexos: string[]; imagens: number[] } {
    const anexos: string[] = [], imagens: number[] = [];
    const texto = l.replace(MARCA, (marca, n: string) => {
      const t = this.colados[Number(n) - 1];
      if (t === undefined) return marca;
      if (t.length <= VIRA_ANEXO) return t;
      anexos.push(t);
      return marca;
    }).replace(MARCA_DE_IMAGEM, (marca, dito: string) => {
      const n = Number(dito);
      if (!n || n > this.imagens) return marca;
      if (!imagens.includes(n)) imagens.push(n);
      return `[Imagem ${imagens.indexOf(n) + 1}]`;
    });
    return { texto, anexos, imagens };
  }

  private cru(t: string): void {
    if (!t) return;
    this.o.saida.write(t);
    this.noComeco = t.endsWith('\n');
    this.parcial = this.noComeco ? '' : (this.parcial + t).slice((this.parcial + t).lastIndexOf('\n') + 1);
  }
  private novaLinha(): void { if (!this.noComeco) this.cru('\n'); }
  private por(l: string): void { Object.assign(this.r, { line: l, cursor: l.length }); }
  get colunas(): number { return this.largura; }
  private medir(n: number | undefined): void { this.largura = n || this.largura; this.r.prevRows = this.altura(); }
  private altura(): number { return this.visivel ? this.r.getCursorPos().rows : 0; }
  /** Onde o cursor para depois de um texto que começou na margem. */
  private ondeTermina(t: string): { rows: number; cols: number } {
    const { line, cursor } = this.r, marca = this.r.getPrompt();
    this.r.setPrompt('');
    this.por(t);
    const onde = this.r.getCursorPos();
    Object.assign(this.r, { line, cursor });
    this.r.setPrompt(marca);
    return onde;
  }
  private mostrar(): void {
    if (!this.espera) this.r.setPrompt(this.o.marcaDaFila(this.fila));
    if (!this.noComeco) { const t = this.parcial; this.cru('\n'); this.interrompida = t; }
    this.visivel = true;
    this.r.prevRows = 0;
    this.r.prompt(true);
  }
  /** Tira a linha de digitar da tela e volta para onde eu estava escrevendo. `descida`: quantas linhas ela ocupa acima do cursor. */
  private apagar(descida = this.r.getCursorPos().rows): void {
    const { saida } = this.o;
    if (descida) moveCursor(saida, 0, -descida);
    cursorTo(saida, 0);
    clearScreenDown(saida);
    const t = this.interrompida, coluna = t ? this.ondeTermina(t).cols : 0;
    this.interrompida = '';
    if (!coluna) return;
    moveCursor(saida, 0, -1);
    cursorTo(saida, coluna);
    this.noComeco = false;
    this.parcial = t;
  }
  private esconder(): void {
    if (!this.visivel) return;
    this.apagar();
    this.visivel = false;
    this.soltarGuardado();
  }
  private soltarGuardado(): void { const t = this.guardado; this.guardado = ''; this.cru(t); }

  private voltarAoRascunho(): void {
    this.por(this.rascunho);
    this.rascunho = '';
    const e = this.adiada;
    this.adiada = null;
    if (!e) return this.conferir();
    const l = this.fila.shift();
    if (l !== undefined) { this.cru(`${e.marca}${l}\n`); this.conferir(); return e.ok(l); }
    this.espera = e;
    this.r.setPrompt(e.marca);
    this.mostrar();
  }

  /** Enquanto eu trabalho, a linha só aparece quando tem algo escrito nela ou na fila. */
  private conferir(): void {
    if (this.espera || this.fechou) return;
    const precisa = this.r.line !== '' || this.fila.length > 0;
    if (precisa && !this.visivel) this.mostrar(); else if (!precisa) this.esconder();
  }

  private responder(l: string | null): void {
    const e = this.espera;
    this.espera = null;
    if (!this.fechou && e && !e.pedido) this.voltarAoRascunho();
    e?.ok(l);
  }

  private linha(l: string): void {
    if (!this.espera) {
      // O que foi para a fila sai dali e aparece de novo na vez dele.
      if (this.visivel) { this.apagar(this.ondeTermina(this.r.getPrompt() + l).rows + 1); this.visivel = false; this.soltarGuardado(); }
      if (l.trim() && !this.o.naHora?.(l)) this.fila.push(l);
      return this.conferir();
    }
    this.visivel = false;
    this.noComeco = true;
    this.interrompida = '';
    this.soltarGuardado();
    // Um "s" ou um número não é pedido, e não volta com a seta.
    if (!this.espera.pedido && this.r.history[0] === l) this.r.history.shift();
    // Uma dúvida antes de responder não é a resposta: a pergunta continua valendo.
    if (!this.espera.pedido && this.o.naHora?.(l)) return this.mostrar();
    this.responder(l);
  }

  private parar(): void {
    const escrevia = this.r.line !== '';
    const onde = !this.espera ? 'trabalho' : this.espera.pedido ? 'pedido' : 'pergunta';
    this.esconder();
    this.por('');
    this.o.interromper(onde, escrevia);
    if (this.fechou) return;
    if (onde === 'pedido') { this.novaLinha(); this.mostrar(); } else if (onde === 'pergunta') this.responder(''); else this.conferir();
  }

  /** O readline já tratou a tecla. */
  private depoisDaTecla(nome?: string): void {
    if (this.fechou) return;
    if (nome === 'escape' && !this.r.line && !this.espera?.pedido) return this.parar();
    this.conferir();
    // Uma linha do tamanho exato da janela: o terminal só desce quando vier a próxima letra, e o readline conta como se já tivesse descido.
    const { rows, cols } = this.r.getCursorPos();
    if (this.visivel && rows && !cols && this.r.cursor === this.r.line.length) { this.o.saida.write(' '); cursorTo(this.o.saida, 0); }
  }

  private digitar(t: string): void {
    if (t === '\r') this.mandada = this.r.line;
    if (t) this.entrada.emit('data', t);
  }

  private pularLinha(): void {
    const { line, cursor } = this.r, antes = this.altura();
    Object.assign(this.r, { line: `${line.slice(0, cursor)}\n${line.slice(cursor)}`, cursor: cursor + 1 });
    if (!this.visivel) return this.conferir();
    this.r.prevRows = antes;
    this.r.prompt(true);
  }

  private chegou(t: string): void {
    // A largura da janela, que só o script do Windows sabe.
    let tudo = this.resto + t.replace(/\0(\d+)\0/g, (_, n: string) => { this.medir(Number(n)); return ''; });
    this.resto = '';
    while (tudo && !this.fechou) {
      const abre = tudo.indexOf(COLA);
      if (abre >= 0) {
        this.teclas(tudo.slice(0, abre));
        const fim = tudo.indexOf(FIM_DA_COLA, abre);
        if (fim < 0) { this.resto = tudo.slice(abre); return; }
        this.colar(tudo.slice(abre + COLA.length, fim));
        tudo = tudo.slice(fim + FIM_DA_COLA.length);
        continue;
      }
      // O aviso de cola pode vir partido ao meio.
      const meio = /\u001b\[20?0?$/.exec(tudo);
      if (meio) { this.resto = meio[0]; tudo = tudo.slice(0, meio.index); }
      return this.teclas(tudo);
    }
  }

  /** Ctrl+J, Alt+Enter ou uma barra invertida sozinha antes do Enter pulam linha. O Enter manda. Ctrl+V e Alt+V colam uma imagem. */
  private teclas(t: string): void {
    const agora = Date.now(), pausa = agora - this.ultimaTecla;
    if (t) this.ultimaTecla = agora;
    if (this.desvia && pausa < PAUSA_MS && !/[\u0003\u0004\u001b]/.test(t)) {
      // Ainda é o pedido que a pessoa estava escrevendo, e não a resposta.
      for (const [i, p] of t.split('\r').entries()) {
        if (i && this.rascunho.trim()) { this.fila.push(this.rascunho); this.rascunho = ''; }
        for (const c of p) this.rascunho = c === '\u007f' ? this.rascunho.slice(0, -1) : this.rascunho + (c >= ' ' ? c : '');
      }
      return;
    }
    this.desvia = false;
    for (const p of t.split(/(\u001b\r|\n|\r|\u0016|\u001bv)/)) {
      if (p === '\n' || p === '\u001b\r') this.pularLinha();
      else if (p === '\u0016' || p === '\u001bv') { if (!this.espera || this.espera.pedido) this.o.imagem(this.porImagem()); }
      else if (p === '\r' && /(?:^|\s)\\$/.test(this.r.line) && this.r.cursor === this.r.line.length) { this.por(this.r.line.slice(0, -1)); this.pularLinha(); }
      else this.digitar(p);
    }
  }

  private colar(cru: string): void {
    const t = cru.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\n+$/, '');
    if (!t) return;
    if (t.length <= CABE_NA_LINHA && !/[\n\t]/.test(t)) return this.teclas(t);
    this.colados.push(t);
    const linhas = t.split('\n').length;
    this.teclas(`[Colado ${this.colados.length}: ${linhas > 1 ? `${linhas} linhas` : `${t.length} letras`}]`);
  }
}
