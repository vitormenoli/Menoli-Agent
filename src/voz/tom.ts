const QUADRO_S = 0.03;
const BUSCA_S = 0.008;
const LADO = 12;

/**
 * Muda o tom e a velocidade da fala enquanto o som ainda está chegando.
 * Primeiro estica ou encolhe no tempo (WSOLA), depois reamostra para o tom subir ou descer.
 */
export class AjusteDeSom {
  private readonly tom: number;
  private readonly estica: number;
  private readonly salto: number;
  private readonly busca: number;
  private entrada: Float32Array = new Float32Array(0);
  /** Quanto da entrada já foi descartado, para as posições continuarem valendo. */
  private jogado = 0;
  private quadros = 0;
  private anterior = 0;
  private recebido = 0;
  private entregue = 0;
  private meio: Float32Array = new Float32Array(0);
  private meioJogado = 0;
  readonly parado: boolean;

  constructor(taxa: number, semitons: number, private readonly velocidade = 1) {
    this.tom = 2 ** (semitons / 12);
    this.estica = this.tom / velocidade;
    this.salto = Math.round((taxa * QUADRO_S) / 2);
    this.busca = Math.round(taxa * BUSCA_S);
    this.parado = Math.abs(semitons) < 0.01 && Math.abs(velocidade - 1) < 0.005;
  }

  processar(p: Float32Array): Float32Array {
    if (this.parado) return p;
    this.recebido += p.length;
    this.entrada = juntar(this.entrada, p);
    return this.reamostrar(this.esticar(), false);
  }

  /** O que ficou guardado, com a duração final certa. */
  terminar(): Float32Array {
    if (this.parado) return new Float32Array(0);
    const total = Math.round(this.recebido / this.velocidade);
    this.entrada = juntar(this.entrada, new Float32Array(this.salto * 4 + this.busca * 2));
    const r = this.reamostrar(this.esticar(), true);
    const falta = Math.max(0, total - (this.entregue - r.length));
    return r.subarray(0, falta);
  }

  /** Cada quadro novo é encaixado onde a onda mais parece com a continuação do anterior, para não dar estalo. */
  private esticar(): Float32Array {
    const { salto: h, busca } = this;
    const saida: number[] = [];
    for (;;) {
      const alvo = Math.round((this.quadros * h) / this.estica);
      const segue = this.anterior + h;
      if (Math.max(alvo + busca, segue) + 2 * h > this.jogado + this.entrada.length) break;
      const x = this.entrada;
      const onde = this.quadros === 0 ? 0 : this.encaixe(alvo, segue);
      for (let i = 0; i < h; i++) {
        const sobe = this.quadros === 0 ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / h);
        const novo = x[onde - this.jogado + i]!;
        saida.push(this.quadros === 0 ? novo : novo * sobe + x[segue - this.jogado + i]! * (1 - sobe));
      }
      this.anterior = onde;
      this.quadros++;
      const usar = Math.min(this.anterior, Math.round((this.quadros * h) / this.estica) - busca);
      if (usar - this.jogado > h * 8) { this.entrada = this.entrada.slice(usar - this.jogado); this.jogado = usar; }
    }
    return Float32Array.from(saida);
  }

  private encaixe(alvo: number, segue: number): number {
    const x = this.entrada;
    const j = this.jogado;
    const nota = (p: number, passo: number): number => {
      let s = 0; let e = 1e-6;
      for (let i = 0; i < this.salto; i += passo) { const a = x[p - j + i]!; s += a * x[segue - j + i]!; e += a * a; }
      return s / Math.sqrt(e);
    };
    const ini = Math.max(j, 0, alvo - this.busca);
    let melhor = ini; let maior = -Infinity;
    for (let p = ini; p <= alvo + this.busca; p += 4) { const n = nota(p, 4); if (n > maior) { maior = n; melhor = p; } }
    const perto = melhor; maior = -Infinity;
    for (let p = Math.max(ini, perto - 4); p <= Math.min(alvo + this.busca, perto + 4); p++) { const n = nota(p, 2); if (n > maior) { maior = n; melhor = p; } }
    return melhor;
  }

  private reamostrar(p: Float32Array, fim: boolean): Float32Array {
    this.meio = juntar(this.meio, p);
    if (fim) this.meio = juntar(this.meio, new Float32Array(LADO + 1));
    const corte = Math.min(1, 1 / this.tom) * 0.95;
    const saida: number[] = [];
    for (;;) {
      const pos = this.entregue * this.tom;
      const c = Math.floor(pos);
      if (c + LADO >= this.meioJogado + this.meio.length) break;
      let s = 0;
      for (let k = c - LADO + 1; k <= c + LADO; k++) {
        const v = this.meio[k - this.meioJogado];
        if (!v) continue;
        const d = pos - k;
        const janela = 0.5 + 0.5 * Math.cos((Math.PI * d) / (LADO + 1));
        s += v * janela * corte * (Math.abs(d) < 1e-6 ? 1 : Math.sin(Math.PI * d * corte) / (Math.PI * d * corte));
      }
      saida.push(s);
      this.entregue++;
    }
    const usar = Math.floor(this.entregue * this.tom) - LADO;
    if (usar - this.meioJogado > 4096) { this.meio = this.meio.slice(usar - this.meioJogado); this.meioJogado = usar; }
    return Float32Array.from(saida);
  }
}

function juntar(a: Float32Array, b: Float32Array): Float32Array {
  const r = new Float32Array(a.length + b.length);
  r.set(a); r.set(b, a.length);
  return r;
}
