import type { Agente } from './agentes';
import { Deposito } from './deposito';
import type { Ferramenta } from './ferramentas/registro';
import type { Dados } from './tipos';

/** Um ajudante do próprio app, como o da ronda, entra no lugar dos que a pessoa criou. */
export class DepositoDoAjudante extends Deposito {
  constructor(private readonly base: Deposito, private readonly agente: Agente) { super(undefined, base.lembrancas); }
  override ler(): Readonly<Dados> { return { ...this.base.ler(), agentes: [this.agente] }; }
  override mudar(fn: (d: Dados) => void): void { this.base.mudar(fn); }
}

const DE_ARQUIVO = new Set(['ver_pr']);
/** Só o que consulta. O que pediria um sim vira cartão, e cartão aqui é sempre não, mesmo com "Permitir tudo". */
export function soOlhar(f: Ferramenta): Ferramenta | null {
  if (!f.soLeitura || (f.grupo === 'arquivos' && !DE_ARQUIVO.has(f.nome)) || f.nome === 'pesquisar_a_fundo') return null;
  return f.exige ? { ...f, exigeSempre: async (a, c, q) => (await f.exigeSempre?.(a, c, q)) ?? (await f.exige!(a, c, q)) } : f;
}
