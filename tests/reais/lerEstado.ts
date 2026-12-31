import { readFileSync } from 'node:fs';

/** A janela de teste reescreve o arquivo a cada 40 ms, e no meio da escrita ele fica vazio por um instante. Uma leitura só, bem nessa hora, não vale. */
export function lerEstado(caminho: string): string {
  for (let vez = 0; vez < 2000; vez++) try { const t = readFileSync(caminho, 'utf8'); if (t) return t; } catch { /* sendo escrito, ou ainda não existe */ }
  throw new Error('A janela de teste não escreveu o estado dela.');
}
