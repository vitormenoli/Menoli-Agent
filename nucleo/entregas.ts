import type { Rastro } from './lembrancas';
import { guardaSegredo } from './privado';

/** Um arquivo que a pessoa pode baixar. Só existe na nuvem: no PC dela, ele já está lá. */
export interface Entrega { caminho: string; nome: string; /** A pasta inteira, em um zip. */ pasta?: true }

export const MAX_ENTREGAS = 12;
const nomeDe = (c: string): string => c.split(/[\\/]/).filter(Boolean).at(-1) ?? c;

/** O que mudou por último fica no fim. O que ele apagou ou mudou de lugar não pode continuar com botão. */
export function somarEntregas(antes: readonly Entrega[], rastro: readonly Rastro[], novas: readonly Entrega[] = []): Entrega[] {
  let lista = [...antes];
  const por = (e: Entrega): void => { lista = [...lista.filter((x) => x.caminho !== e.caminho), e]; };
  for (const r of rastro) {
    const velho = r.fez === 'apagou' ? r.caminho : r.fez === 'moveu' ? r.de : undefined;
    if (velho) lista = lista.filter((x) => x.caminho !== velho && !x.caminho.startsWith(`${velho}/`));
    if (r.fez !== 'apagou' && !r.pasta && !guardaSegredo(r.caminho)) por({ caminho: r.caminho, nome: nomeDe(r.caminho) });
  }
  novas.forEach(por);
  return lista.slice(-MAX_ENTREGAS);
}

/** O que veio do disco pode ter sido mexido. */
export const conferirEntregas = (v: unknown): Entrega[] => (Array.isArray(v) ? v : []).slice(-MAX_ENTREGAS).flatMap((x: Partial<Entrega> | null) => (
  typeof x?.caminho === 'string' && x.caminho.length <= 4000 ? [{ caminho: x.caminho, nome: nomeDe(x.caminho), ...(x.pasta === true ? { pasta: true as const } : {}) }] : []));
