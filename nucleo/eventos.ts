/** Barramento de eventos tipado e sem dependências. */
export class Eventos<Mapa extends object> {
  private ouvintes = new Map<keyof Mapa, Set<(v: never) => void>>();

  em<K extends keyof Mapa>(nome: K, fn: (valor: Mapa[K]) => void): () => void {
    const conjunto = this.ouvintes.get(nome) ?? new Set();
    conjunto.add(fn as (v: never) => void);
    this.ouvintes.set(nome, conjunto);
    return () => void conjunto.delete(fn as (v: never) => void);
  }

  emitir<K extends keyof Mapa>(nome: K, valor: Mapa[K]): void {
    for (const fn of [...(this.ouvintes.get(nome) ?? [])]) (fn as (v: Mapa[K]) => void)(valor);
  }
}
