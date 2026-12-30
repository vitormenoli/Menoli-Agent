import { Worker } from 'node:worker_threads';
import type { DaEscuta } from '../../nucleo/protocolo';
import { ErroVoz } from './local';
import { MODELOS, vozesInstaladas } from './modelos';

export type ParaTrabalhador = { tipo: 'som'; pcm: ArrayBuffer } | { tipo: 'zerar' } | { tipo: 'falar'; id: number; texto: string; voz: number; velocidade: number };
export type DoTrabalhador = DaEscuta | { tipo: 'som'; id: number; pcm: ArrayBuffer; taxa: number } | { tipo: 'erro'; id: number; texto: string };

const FALTAM = 'As vozes ainda não foram baixadas. Baixe em Configurações, na aba Voz.';

/** Sem o acento, as vozes erram a sílaba forte do nome padrão. */
export const comNomeFalado = (texto: string): string => texto.replace(/\bmenoli\b/gi, 'Menóli');

export function emWav(pcm: ArrayBuffer, taxa: number): Buffer {
  const c = Buffer.alloc(44);
  c.write('RIFF', 0); c.writeUInt32LE(36 + pcm.byteLength, 4); c.write('WAVEfmt ', 8); c.writeUInt32LE(16, 16); c.writeUInt16LE(1, 20); c.writeUInt16LE(1, 22);
  c.writeUInt32LE(taxa, 24); c.writeUInt32LE(taxa * 2, 28); c.writeUInt16LE(2, 32); c.writeUInt16LE(16, 34); c.write('data', 36); c.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([c, Buffer.from(pcm)]);
}

/** Ouve e fala sem depender de nenhum outro programa. Só carrega o que está em uso. */
export class MotorDeVoz {
  private boca: Worker | null = null;
  private escuta: { w: Worker; fim: () => void } | null = null;
  private pedidos = new Map<number, { ok: (a: Buffer) => void; falha: (e: Error) => void }>();
  private n = 0;

  constructor(private readonly pasta: () => string, private readonly nome: () => string, private readonly arquivo: URL) {}

  private criar(papel: 'ouvir' | 'falar'): Worker {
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

  /** Uma escuta por vez: a janela mais nova fica com o microfone. */
  ouvir(aoOuvir: (m: DaEscuta) => void, aoFim: () => void): { som(pcm: ArrayBuffer): void; fechar(): void } {
    const w = this.criar('ouvir');
    const antiga = this.escuta;
    let vivo = true;
    const fim = () => {
      if (!vivo) return;
      vivo = false;
      if (this.escuta?.w === w) this.escuta = null;
      void w.terminate();
      aoFim();
    };
    this.escuta = { w, fim };
    antiga?.fim();
    w.on('message', (m: DaEscuta) => { if (vivo) aoOuvir(m); });
    w.on('error', (e) => { console.error('[escuta]', e.message); fim(); });
    w.on('exit', fim);
    return { som: (pcm) => { if (vivo) w.postMessage({ tipo: 'som', pcm } satisfies ParaTrabalhador, [pcm]); }, fechar: fim };
  }

  fechar(): void {
    this.escuta?.fim();
    const b = this.boca;
    this.boca = null;
    void b?.terminate();
  }
}
