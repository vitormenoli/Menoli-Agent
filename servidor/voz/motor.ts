import { Worker } from 'node:worker_threads';
import type { Trecho } from '../../nucleo/midia';
import type { DaEscuta } from '../../nucleo/protocolo';
import { ErroVoz } from './local';
import { MODELOS, vozesInstaladas } from './modelos';

export type FalaDoTrabalhador = Extract<DaEscuta, { tipo: 'fala' }> & { /** Medida da voz, só com o modelo de quem fala ligado. */ vetor?: Float32Array; segundos?: number };
export type ParaTrabalhador = { tipo: 'quem'; modelo: string } | { tipo: 'sair' } | { tipo: 'pedaco'; id: number; pcm: ArrayBuffer; fim: boolean; /** Quer também a frase que ainda está sendo dita. */ espiar?: boolean } | { tipo: 'espiar' } | { tipo: 'som'; pcm: ArrayBuffer } | { tipo: 'zerar' } | { tipo: 'falar'; id: number; texto: string; voz: number; velocidade: number };
export type DoTrabalhador = DaEscuta | FalaDoTrabalhador | { tipo: 'espiada'; texto: string } | { tipo: 'pedaco'; id: number; falas: Trecho[]; parcial?: string } | { tipo: 'som'; id: number; pcm: ArrayBuffer; taxa: number } | { tipo: 'erro'; id: number; texto: string };

/** Um arquivo sendo transcrito, em pedaços e em ordem. */
export interface Transcricao { ouvir(pcm: ArrayBuffer, fim: boolean): Promise<Trecho[]>; fechar(): void }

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

/** Ouve e fala sem depender de nenhum outro programa. Só carrega o que está em uso. */
export class MotorDeVoz {
  private boca: Worker | null = null;
  private escuta: { fim: () => void; quem: () => void } | null = null;
  private modeloDeQuem = '';
  /** Termina quando a última escuta saiu de verdade. */
  private saida: Promise<void> = Promise.resolve();
  private pedidos = new Map<number, { ok: (a: Buffer) => void; falha: (e: Error) => void }>();
  private n = 0;

  constructor(private readonly pasta: () => string, private readonly nome: () => string, private readonly arquivo: URL) {}

  private criar(papel: 'ouvir' | 'falar' | 'transcrever' | 'legendar'): Worker {
    const base = this.pasta();
    if (!vozesInstaladas(base)) throw new ErroVoz(FALTAM);
    return new Worker(this.arquivo, { workerData: { papel, base, nome: this.nome(), pastaOuvir: MODELOS[0]!.pasta, pastaFalar: MODELOS[1]!.pasta } });
  }

  falar(texto: string, voz: number, velocidade: number): Promise<Buffer> {
    this.prepararFala();
    const id = ++this.n;
    return new Promise((ok, falha) => {
      this.pedidos.set(id, { ok, falha });
      this.boca!.postMessage({ tipo: 'falar', id, texto: comNomeFalado(texto), voz, velocidade } satisfies ParaTrabalhador);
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

  private porPedacos(papel: 'transcrever' | 'legendar'): { ouvir(pcm: ArrayBuffer, fim: boolean, espiar?: boolean): Promise<{ falas: Trecho[]; parcial: string }>; fechar(): void } {
    const w = this.criar(papel);
    const pedidos = new Map<number, { ok: (x: { falas: Trecho[]; parcial: string }) => void; falha: (e: Error) => void }>();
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
      if (m.tipo === 'pedaco') p?.ok({ falas: m.falas, parcial: m.parcial ?? '' }); else p?.falha(new ErroVoz(m.texto));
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
    let w: Worker | null = null;
    let vivo = true;
    const eu = { quem: () => w?.postMessage({ tipo: 'quem', modelo: this.modeloDeQuem } satisfies ParaTrabalhador), fim: () => {
      if (!vivo) return;
      vivo = false;
      if (this.escuta === eu) this.escuta = null;
      if (w) this.saida = encerrar(w);
      aoFim();
    } };
    const antiga = this.escuta;
    this.escuta = eu;
    antiga?.fim();
    // Espera a anterior sair, para trocas seguidas de microfone não carregarem vários modelos juntos.
    void this.saida.then(() => {
      if (!vivo) return;
      const novo = this.criar('ouvir');
      w = novo;
      if (this.modeloDeQuem) eu.quem();
      novo.on('message', (m: DaEscuta | FalaDoTrabalhador | { tipo: 'espiada'; texto: string }) => {
        if (!vivo) return;
        if (m.tipo === 'espiada') return espia?.ouviu(m.texto);
        if (m.tipo === 'comecou' && espia?.quer()) novo.postMessage({ tipo: 'espiar' } satisfies ParaTrabalhador);
        aoOuvir(m);
      });
      novo.on('error', (e) => { console.error('[escuta]', e.message); eu.fim(); });
      // Já saiu: esperar a saída dele de novo travaria a próxima escuta para sempre.
      novo.on('exit', () => { w = null; eu.fim(); });
    }).catch((e: unknown) => { console.error('[escuta]', e instanceof Error ? e.message : e); eu.fim(); });
    return { som: (pcm) => { if (vivo) w?.postMessage({ tipo: 'som', pcm } satisfies ParaTrabalhador, [pcm]); }, fechar: eu.fim };
  }

  fechar(): void {
    this.escuta?.fim();
    const b = this.boca;
    this.boca = null;
    if (b) void encerrar(b);
  }
}
