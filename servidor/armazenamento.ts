import { readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dadosVazios } from '../nucleo/config';
import { lerDados } from '../nucleo/dados';
import { Deposito } from '../nucleo/deposito';
import type { Dados } from '../nucleo/tipos';
import { gravarSeguro } from './arquivoSeguro';
import { LembrancasEmArquivo } from './memoria';

export { gravarSeguro };

function carregar(arquivo: string): Dados {
  let cru: string;
  try { cru = readFileSync(arquivo, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return dadosVazios();
    throw e;
  }
  try {
    return lerDados(cru);
  } catch {
    const copia = `${arquivo}.estragado-${Date.now()}`;
    renameSync(arquivo, copia);
    console.warn(`[dados] Os dados estavam ilegíveis. Guardei uma cópia em ${copia} e comecei do zero.`);
    return dadosVazios();
  }
}

export class DepositoEmArquivo extends Deposito {
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly arquivo: string) {
    const memoria = new LembrancasEmArquivo(join(dirname(arquivo), 'memoria', 'completa.md'));
    super(carregar(arquivo), memoria);
    this.eventos.em('mudou', () => { this.relogio ??= setTimeout(() => this.salvar(), 250); });
    // Primeira vez com a memória infinita: traz a antiga. Ela só sai do lugar velho depois de estar no novo.
    if ((memoria.nova || this.dados.fatos.length) && memoria.trazerDaAntiga(this.dados.fatos, memoria.nova ? this.dados.atividades : []) && this.dados.fatos.length) this.mudar((d) => { d.fatos = []; });
  }

  salvar(): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    try {
      gravarSeguro(this.arquivo, JSON.stringify(this.dados, null, 2));
    } catch (e) {
      console.error('[dados] Não consegui salvar os dados:', e instanceof Error ? e.message : e);
      this.relogio = setTimeout(() => this.salvar(), 5000);
      this.relogio.unref();
    }
  }
}
