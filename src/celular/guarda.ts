import { dadosVazios } from '../../nucleo/config';
import { lerDados } from '../../nucleo/dados';
import { Deposito } from '../../nucleo/deposito';
import { escreverMemoria, Lembrancas, lerMemoria, type Lembranca } from '../../nucleo/lembrancas';
import type { Ponte } from './ponte';

const DADOS = 'dados.json';
const MEMORIA = 'memoria.md';

/** Grava um texto por vez, sempre o mais novo. Uma falha tenta de novo, sem perder o que mudou no meio. */
export class Escritor {
  private relogio: ReturnType<typeof setTimeout> | null = null;
  private gravando: Promise<void> | null = null;
  private pendente = false;

  constructor(private readonly ponte: Ponte, private readonly nome: string, private readonly texto: () => string, private readonly esperaMs = 250) {}

  mudou(): void {
    this.pendente = true;
    this.relogio ??= setTimeout(() => void this.agora(), this.esperaMs);
  }

  /** Volta quando tudo que mudou até aqui está no armazenamento. */
  async agora(): Promise<void> {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    while (this.pendente || this.gravando) {
      if (this.gravando) { await this.gravando; continue; }
      this.pendente = false;
      this.gravando = this.ponte.pedir('guardar', { nome: this.nome, texto: this.texto() }).then(() => undefined);
      try { await this.gravando; } catch (e) {
        console.error(`[guarda] Não consegui salvar ${this.nome}:`, e instanceof Error ? e.message : e);
        this.pendente = true;
        this.relogio ??= setTimeout(() => void this.agora(), 5000);
        return;
      } finally { this.gravando = null; }
    }
  }
}

class LembrancasNoAparelho extends Lembrancas {
  private readonly escritor: Escritor;
  constructor(ponte: Ponte, itens: Lembranca[]) {
    super();
    this.itens = itens;
    this.escritor = new Escritor(ponte, MEMORIA, () => escreverMemoria(this.itens));
  }
  protected override gravar(): void { this.escritor.mudou(); }
  salvar(): Promise<void> { return this.escritor.agora(); }
}

/** Um arquivo que não dá para ler é guardado com outro nome antes de começar do zero. */
async function abrir<T>(ponte: Ponte, nome: string, ler: (cru: string) => T, vazio: () => T): Promise<T> {
  const cru = await ponte.pedir<string | null>('ler', { nome });
  if (cru === null) return vazio();
  try { return ler(cru); } catch {
    await ponte.pedir('guardar', { nome: `estragado-${Date.now()}-${nome}`, texto: cru });
    console.warn(`[guarda] ${nome} estava ilegível. Guardei uma cópia e comecei do zero.`);
    return vazio();
  }
}

export class DepositoNoAparelho extends Deposito {
  private readonly escritor: Escritor;

  private constructor(ponte: Ponte, dados: ReturnType<typeof dadosVazios>, private readonly noAparelho: LembrancasNoAparelho, readonly primeiraVez: boolean) {
    super(dados, noAparelho);
    this.escritor = new Escritor(ponte, DADOS, () => JSON.stringify(this.dados));
    this.eventos.em('mudou', () => this.escritor.mudou());
  }

  static async abrir(ponte: Ponte): Promise<DepositoNoAparelho> {
    let nova = false;
    const dados = await abrir(ponte, DADOS, lerDados, () => { nova = true; return dadosVazios(); });
    const itens = await abrir(ponte, MEMORIA, lerMemoria, () => []);
    return new DepositoNoAparelho(ponte, dados, new LembrancasNoAparelho(ponte, itens), nova);
  }

  /** Antes de o sistema pausar o aplicativo. */
  async salvar(): Promise<void> { await Promise.all([this.escritor.agora(), this.noAparelho.salvar()]); }
}
