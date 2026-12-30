import { destoa, ehDono, falouAFrase, FRASES_DO_DONO, juntarVozes, semelhanca, type EstadoDono, type Rigor } from '../../nucleo/dono';
import type { DaEscuta } from '../../nucleo/protocolo';
import { limparPontas, normalizar, pedeSilencio, separarAtivacao } from '../../nucleo/texto';
import type { Cofre } from '../cofre';
import type { FalaDoTrabalhador } from './motor';

const CONVIDADO_MS = 10 * 60_000;
const MINIMO_S = 1.5;
const ID = 'dono';

interface Fontes { cofre: Cofre; aoMudar(): void; cfg(): { ligado: boolean; rigor: Rigor; nome: string; grafias: string[] }; instalado(): boolean }

/** Aprende a voz da pessoa e separa a fala dela das outras. O perfil fica cifrado neste PC e não vai para IA, tela nem registro. */
export class VozDoDono {
  private perfil: Float32Array | null = null;
  private licoes: { vozes: Float32Array[]; faltam: number[]; recado?: string } | null = null;
  private convidadoAte = 0;
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly f: Fontes) {}

  async abrir(): Promise<void> {
    await this.f.cofre.abrir();
    const cru = this.f.cofre.obter(ID, '');
    if (!cru) return;
    const b = Buffer.from(cru, 'base64');
    if (b.length && b.length % 4 === 0) this.perfil = new Float32Array(new Uint8Array(b).buffer);
  }

  estado(): Omit<EstadoDono, 'modelo'> {
    const l = this.licoes;
    return { temPerfil: this.perfil !== null, aprendendo: l ? { feitas: l.vozes.length, frase: this.frase, ...(l.recado ? { recado: l.recado } : {}) } : null, convidadoAte: this.convidadoAte > Date.now() ? this.convidadoAte : 0 };
  }

  /** A frase que falta falar agora. */
  private get frase(): string { return FRASES_DO_DONO[this.licoes?.faltam[0] ?? 0]!; }
  /** O modelo só fica na memória quando tem uso. */
  get precisaDoModelo(): boolean { return this.f.instalado() && (this.licoes !== null || (this.f.cfg().ligado && this.perfil !== null)); }

  comecar(): void { if (this.f.instalado()) { this.licoes = { vozes: [], faltam: FRASES_DO_DONO.map((_, i) => i) }; this.f.aoMudar(); } }
  parar(): void { if (this.licoes) { this.licoes = null; this.f.aoMudar(); } }

  async esquecer(): Promise<void> {
    this.licoes = null;
    this.perfil = null;
    this.convidar(false);
    await this.f.cofre.definir(ID, '');
    this.f.aoMudar();
  }

  /** Devolve se o filtro está em uso, para ninguém achar que está filtrando quando não está. */
  convidar(sim: boolean): boolean {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    this.convidadoAte = 0;
    const vale = this.precisaDoModelo;
    if (sim && vale) {
      this.convidadoAte = Date.now() + CONVIDADO_MS;
      this.relogio = setTimeout(() => this.convidar(false), CONVIDADO_MS);
      this.relogio.unref();
    }
    this.f.aoMudar();
    return vale;
  }

  /** O que a tela pode receber. A voz medida nunca passa daqui, nem o que outra pessoa disse. */
  filtrar(m: DaEscuta | FalaDoTrabalhador, aoAprender: () => void): DaEscuta {
    if (m.tipo !== 'fala') return m;
    const { vetor, segundos = 0, ...limpa } = m as FalaDoTrabalhador;
    if (this.licoes) { if (vetor) this.aprender(vetor, segundos, limpa.texto, aoAprender); return limpa; }
    const { ligado, rigor, nome, grafias } = this.f.cfg();
    if (!ligado || !this.perfil || !vetor || this.convidadoAte > Date.now()) return limpa;
    if (ehDono(semelhanca(this.perfil, vetor), segundos, rigor)) return limpa;
    // Qualquer um pode mandar parar: errar para esse lado não faz mal.
    // O nome sai errado em vozes que ele não conhece, então vale também a frase curta que termina em "para".
    const mandouParar = pedeSilencio(separarAtivacao(limpa.texto, nome, grafias).resto) || /^(?:\S+ ){0,2}(?:para|pare|chega|silencio)$/.test(limparPontas(normalizar(limpa.texto)));
    if (mandouParar) return { ...limpa, texto: 'para' };
    return { ...limpa, texto: '', outra: true };
  }

  private aprender(vetor: Float32Array, segundos: number, texto: string, aoAprender: () => void): void {
    const l = this.licoes!;
    delete l.recado;
    if (!texto) return;
    if (segundos < MINIMO_S || !falouAFrase(texto, this.frase)) l.recado = 'Não ouvi a frase inteira. Fale de novo, sem pressa.';
    else {
      l.vozes.push(vetor);
      l.faltam.push(l.faltam.shift()!);
      if (l.vozes.length === FRASES_DO_DONO.length) {
        const ruim = destoa(l.vozes);
        if (ruim < 0) { void this.guardar(juntarVozes(l.vozes), aoAprender); return; }
        l.vozes.splice(ruim, 1);
        l.recado = 'Uma das frases saiu bem diferente das outras. Fale mais esta.';
      }
    }
    this.f.aoMudar();
  }

  private async guardar(perfil: Float32Array, aoAprender: () => void): Promise<void> {
    this.licoes = null;
    try {
      await this.f.cofre.definir(ID, Buffer.from(perfil.buffer, perfil.byteOffset, perfil.byteLength).toString('base64'));
      this.perfil = perfil;
      aoAprender();
    } catch { console.error('[dono] não consegui guardar o perfil'); }
    this.f.aoMudar();
  }
}
