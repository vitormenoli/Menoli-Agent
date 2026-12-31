import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { guardaSegredo } from '../nucleo/privado';

export { guardaSegredo };

/** O nome do primeiro arquivo com cara de segredo dentro da pasta. `null` se não tem, `undefined` se é grande demais para conferir. */
export async function segredoDentro(pasta: string, limite = 5000, prazoMs = 2000): Promise<string | null | undefined> {
  const fila = [pasta];
  const fim = Date.now() + prazoMs;
  let vistos = 0;
  for (let p = fila.pop(); p !== undefined; p = fila.pop()) {
    try {
      for await (const e of await opendir(p)) {
        if (++vistos > limite || Date.now() > fim) return undefined;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') fila.push(join(p, e.name)); } else if (guardaSegredo(e.name)) return e.name;
      }
    } catch { return undefined; }
  }
  return null;
}
