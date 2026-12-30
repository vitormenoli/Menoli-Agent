import { dadosVazios } from './config';
import { Eventos } from './eventos';
import { Lembrancas } from './lembrancas';
import type { Dados } from './tipos';

/** Onde os dados moram. O app grava em arquivo; a demonstração guarda só na memória da aba. */
export class Deposito {
  readonly eventos = new Eventos<{ mudou: Dados }>();

  constructor(protected dados: Dados = dadosVazios(), readonly lembrancas: Lembrancas = new Lembrancas()) {}

  ler(): Readonly<Dados> {
    return this.dados;
  }

  mudar(fn: (d: Dados) => void): void {
    fn(this.dados);
    this.eventos.emitir('mudou', this.dados);
  }
}
