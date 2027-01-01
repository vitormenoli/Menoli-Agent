import { freemem } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Trecho } from '../../nucleo/midia';
import type { DaEscuta } from '../../nucleo/protocolo';
import { ErroVoz } from './local';
import { MODELOS, vozesInstaladas } from './modelos';

export type FalaDoTrabalhador = Extract<DaEscuta, { tipo: 'fala' }> & { /** Medida da voz, só com o modelo de quem fala ligado. */ vetor?: Float32Array; segundos?: number };
export type ParaTrabalhador = { tipo: 'quem'; modelo: string } | { tipo: 'sair' } | { tipo: 'pedaco'; id: number; pcm: ArrayBuffer; fim: boolean; /** Quer também a frase que ainda está sendo dita. */ espiar?: boolean } | { tipo: 'espiar' } | { tipo: 'som'; pcm: ArrayBuffer } | { tipo: 'zerar'; vez: number } | { tipo: 'falar'; id: number; texto: string; voz: number; velocidade: number; /** Sem ela, português. */ lingua?: string };
export type DoTrabalhador = DaEscuta | FalaDoTrabalhador | { tipo: 'espiada'; texto: string } | { tipo: 'zerado'; vez: number } | { tipo: 'pedaco'; id: number; falas: Trecho[]; parcial?: string; /** Alguém ainda está falando. */ falando?: true } | { tipo: 'som'; id: number; pcm: ArrayBuffer; taxa: number } | { tipo: 'erro'; id: number; texto: string };

/** Um arquivo sendo transcrito, em pedaços e em ordem. */
export interface Transcricao { ouvir(pcm: ArrayBuffer, fim: boolean): Promise<Trecho[]>; fechar(): void }

/** Carregar quem escuta demora. Ele fica à mão por um tempo, para o próximo clique no microfone não esperar de novo. Ocupa uns 800 MB, então com pouca memória sobrando ele sai logo. */
const quantoAMao = (): number => (freemem() > 4 * 1024 ** 3 ? 15 * 60_000 : 60_000);

const FALTAM = 'As vozes ainda não foram baixadas. Baixe em Configurações, na aba Voz.';

/** Sem o acento, as vozes erram a sílaba forte do nome padrão. */
export const comNomeFalado = (texto: string): string => texto.replace(/\bmenoli\b/gi, 'Menóli');

export function emWav(pcm: ArrayBuffer, taxa: number): Buffer {
  const c = Buffer.alloc(44);
  c.write('RIFF', 0); c.writeUInt32LE(36 + pcm.byteLength, 4); c.write('WAVEfmt ', 8); c.writeUInt32LE(16, 16); c.writeUInt16LE(1, 20); c.writeUInt16LE(1, 22);
  c.writeUInt32LE(taxa, 24); c.writeUInt32LE(taxa * 2, 28); c.writeUInt16LE(2, 32); c.writeUInt16LE(16, 34); c.write('data', 36); c.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([c, Buffer.from(pcm)]);
}

/**
 * O trabalhador sai sozinho entre uma tarefa e outra. Encerrar à força enquanto o modelo carrega
 * ou transcreve derruba o programa inteiro, porque o código nativo não aceita ser cortado no meio.
 */
export function encerrar(w: Pick<Worker, 'once' | 'postMessage'>): Promise<void> {
  return new Promise((ok) => {
    w.once('exit', () => ok());
    w.postMessage({ tipo: 'sair' } satisfies ParaTrabalhador);
  });
}

/** Um trabalhador que escuta. Sem dono, espera o próximo clique com o modelo já carregado. */
interface Ouvinte {
  w: Worker;
  /** Pasta e nome com que ele nasceu. Mudou um deles, ele não serve mais. */
  chave: string;
  quem: string;
  vez: number;
  vale: boolean;
  dono: { ouviu(m: DaEscuta | FalaDoTrabalhador | { tipo: 'espiada'; texto: string }): void; caiu(): void } | null;
  relogio: ReturnType<typeof setTimeout> | undefined;
}

/** Ouve e fala sem depender de nenhum outro programa. Só carrega o que está em uso. */
export class MotorDeVoz {
  private boca: Worker | null = null;
  private escuta: { fim: () => void; quem: () => void } | null = null;
  private modeloDeQuem = '';
  private aMao: Ouvinte | null = null;
  /** Termina quando a última escuta saiu de verdade. */
  private saida: Promise<void> = Promise.resolve();
  private pedidos = new Map<number, { ok: (a: Buffer) => void; falha: (e: Error) => void }>();
  private n = 0;

  constructor(private readonly pasta: () => string, private readonly nome: () => string, private readonly arquivo: URL, private readonly aMaoMs: () => number = quantoAMao) {}

  private criar(papel: 'ouvir' | 'falar' | 'transcrever' | 'legendar' | 'interpretar'): Worker {
    const base = this.pasta();
    if (!vozesInstaladas(base)) throw new ErroVoz(FALTAM);
    return new Worker(this.arquivo, { workerData: { papel, base, nome: this.nome(), pastaOuvir: MODELOS[0]!.pasta, pastaFalar: MODELOS[1]!.pasta } });
  }

  falar(texto: string, voz: number, velocidade: number, lingua?: string): Promise<Buffer> {
    this.prepararFala();
    const id = ++this.n;
    return new Promise((ok, falha) => {
      this.pedidos.set(id, { ok, falha });
      this.boca!.postMessage({ tipo: 'falar', id, texto: comNomeFalado(texto), voz, velocidade, ...(lingua ? { lingua } : {}) } satisfies ParaTrabalhador);
    });
  }

  /** Deixa a voz carregada, para a primeira frase não atrasar. */
  prepararFala(): void {
    if (this.boca) return;
    const w = this.criar('falar');
    this.boca = w;
    w.on('message', (m: DoTrabalhador) => {
      if (m.tipo !== 'som' && m.tipo !== 'erro') return;
      const p = this.pedidos.get(m.id);
      this.pedidos.delete(m.id);
      if (m.tipo === 'som') p?.ok(emWav(m.pcm, m.taxa)); else p?.falha(new ErroVoz(m.texto));
    });
    const caiu = () => {
      if (this.boca !== w) return;
      this.boca = null;
      for (const p of this.pedidos.values()) p.falha(new ErroVoz('A voz embutida parou. Tente de novo.'));
      this.pedidos.clear();
    };
    w.on('error', (e) => { console.error('[voz]', e.message); caiu(); });
    w.on('exit', caiu);
  }

  /** Transcreve um arquivo, separado do microfone, que continua ouvindo. */
  transcrever(): Transcricao {
    const t = this.porPedacos('transcrever');
    return { ouvir: async (pcm, fim) => (await t.ouvir(pcm, fim)).falas, fechar: t.fechar };
  }

  /** Para a legenda ao vivo: frases curtas, e a que ainda está sendo dita quando `espiar`. */
  legendar(): { ouvir(pcm: ArrayBuffer, espiar: boolean): Promise<{ falas: string[]; parcial: string }>; fechar(): void } {
    const t = this.porPedacos('legendar');
    return { ouvir: async (pcm, espiar) => { const x = await t.ouvir(pcm, false, espiar); return { falas: x.falas.map((f) => f.texto), parcial: x.parcial }; }, fechar: t.fechar };
  }

  /** Para o intérprete: a frase inteira de cada pessoa, e se alguém ainda está falando. */
  interpretar(): { ouvir(pcm: ArrayBuffer, espiar: boolean): Promise<{ falas: string[]; parcial: string; falando: boolean }>; fechar(): void } {
    const t = this.porPedacos('interpretar');
    return { ouvir: async (pcm, espiar) => { const x = await t.ouvir(pcm, false, espiar); return { ...x, falas: x.falas.map((f) => f.texto) }; }, fechar: t.fechar };
  }

  private porPedacos(papel: 'transcrever' | 'legendar' | 'interpretar'): { ouvir(pcm: ArrayBuffer, fim: boolean, espiar?: boolean): Promise<{ falas: Trecho[]; parcial: string; falando: boolean }>; fechar(): void } {
    const w = this.criar(papel);
    const pedidos = new Map<number, { ok: (x: { falas: Trecho[]; parcial: string; falando: boolean }) => void; falha: (e: Error) => void }>();
    let n = 0;
    let vivo = true;
    const caiu = () => {
      vivo = false;
      for (const p of pedidos.values()) p.falha(new ErroVoz('A escuta parou no meio do arquivo.'));
      pedidos.clear();
    };
    w.on('message', (m: DoTrabalhador) => {
      if (m.tipo !== 'pedaco' && m.tipo !== 'erro') return;
      const p = pedidos.get(m.id);
      pedidos.delete(m.id);
      if (m.tipo === 'pedaco') p?.ok({ falas: m.falas, parcial: m.parcial ?? '', falando: m.falando === true }); else p?.falha(new ErroVoz(m.texto));
    });
    w.on('error', (e) => { console.error(`[${papel}]`, e.message); caiu(); });
    w.on('exit', caiu);
    return {
      ouvir: (pcm, fim, espiar) => new Promise((ok, falha) => {
        if (!vivo) return falha(new ErroVoz('A escuta parou no meio do arquivo.'));
        pedidos.set(++n, { ok, falha });
        w.postMessage({ tipo: 'pedaco', id: n, pcm, fim, ...(espiar ? { espiar } : {}) } satisfies ParaTrabalhador, [pcm]);
      }),
      fechar: () => { if (vivo) void encerrar(w); },
    };
  }

  /** Liga ou desliga a medida de quem fala. Vazio desliga e solta o modelo. */
  medirQuemFala(modelo: string): void {
    if (modelo === this.modeloDeQuem) return;
    this.modeloDeQuem = modelo;
    this.escuta?.quem();
  }

  /** Uma escuta por vez: a janela mais nova fica com o microfone. */
  ouvir(aoOuvir: (m: DaEscuta | FalaDoTrabalhador) => void, aoFim: () => void, espia?: { quer(): boolean; ouviu(texto: string): void }): { som(pcm: ArrayBuffer): void; fechar(): void } {
    if (!vozesInstaladas(this.pasta())) throw new ErroVoz(FALTAM);
    let q: Ouvinte | null = null;
    let vivo = true;
    /** O que a pessoa disse antes de haver quem escute. */
    let antes: ArrayBuffer[] = [];
    const eu = { quem: () => { if (q) this.contarQuem(q); }, fim: () => {
      if (!vivo) return;
      vivo = false;
      antes = [];
      if (this.escuta === eu) this.escuta = null;
      if (q) this.deixarAMao(q);
      aoFim();
    } };
    const antiga = this.escuta;
    this.escuta = eu;
    antiga?.fim();
    // Espera a anterior sair, para trocas seguidas de microfone não carregarem vários modelos juntos.
    void this.saida.then(() => {
      if (!vivo) return;
      const novo = q = this.pegar();
      this.contarQuem(novo);
      novo.dono = {
        ouviu: (m) => {
          if (m.tipo === 'espiada') return espia?.ouviu(m.texto);
          if (m.tipo === 'comecou' && espia?.quer()) novo.w.postMessage({ tipo: 'espiar' } satisfies ParaTrabalhador);
          aoOuvir(m);
        },
        caiu: () => { q = null; eu.fim(); },
      };
      for (const pcm of antes) novo.w.postMessage({ tipo: 'som', pcm } satisfies ParaTrabalhador, [pcm]);
      antes = [];
    }).catch((e: unknown) => { console.error('[escuta]', e instanceof Error ? e.message : e); eu.fim(); });
    return { som: (pcm) => { if (!vivo) return; if (q) q.w.postMessage({ tipo: 'som', pcm } satisfies ParaTrabalhador, [pcm]); else antes.push(pcm); }, fechar: eu.fim };
  }

  private contarQuem(q: Ouvinte): void {
    if (q.quem === this.modeloDeQuem) return;
    q.quem = this.modeloDeQuem;
    q.w.postMessage({ tipo: 'quem', modelo: q.quem } satisfies ParaTrabalhador);
  }

  /** Quem escutava por último, se ainda serve. Senão, um novo. */
  private pegar(): Ouvinte {
    const chave = `${this.pasta()}\n${this.nome()}`;
    const q = this.aMao;
    if (q && q.chave === chave) {
      this.aMao = null;
      clearTimeout(q.relogio);
      this.zerar(q);
      return q;
    }
    this.soltarAMao();
    const w = this.criar('ouvir');
    const novo: Ouvinte = { w, chave, quem: '', vez: 0, vale: true, dono: null, relogio: undefined };
    w.on('message', (m: DaEscuta | FalaDoTrabalhador | { tipo: 'espiada'; texto: string } | { tipo: 'zerado'; vez: number }) => {
      if (m.tipo === 'zerado') { if (m.vez !== novo.vez) return; novo.vale = true; return novo.dono?.ouviu({ tipo: 'pronto' }); }
      if (novo.vale) novo.dono?.ouviu(m);
    });
    const caiu = () => { if (this.aMao === novo) this.aMao = null; clearTimeout(novo.relogio); const d = novo.dono; novo.dono = null; d?.caiu(); };
    w.on('error', (e) => { console.error('[escuta]', e.message); caiu(); });
    w.on('exit', caiu);
    return novo;
  }

  /** Apaga o som guardado. O que sobrou da conversa anterior ainda pode chegar, e só vale o que vier depois da resposta. */
  private zerar(q: Ouvinte): void {
    q.vale = false;
    q.w.postMessage({ tipo: 'zerar', vez: ++q.vez } satisfies ParaTrabalhador);
  }

  private deixarAMao(q: Ouvinte): void {
    q.dono = null;
    this.zerar(q);
    this.soltarAMao();
    this.aMao = q;
    q.relogio = setTimeout(() => this.soltarAMao(), this.aMaoMs());
    q.relogio.unref();
  }

  /** Solta a memória de quem escuta, se ninguém estiver usando. */
  soltarAMao(): void {
    const q = this.aMao;
    if (!q) return;
    this.aMao = null;
    clearTimeout(q.relogio);
    this.saida = Promise.all([this.saida, encerrar(q.w)]).then(() => undefined);
  }

  fechar(): void {
    this.escuta?.fim();
    this.soltarAMao();
    const b = this.boca;
    this.boca = null;
    if (b) void encerrar(b);
  }
}
