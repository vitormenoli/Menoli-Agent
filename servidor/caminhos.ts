import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const PASTA_DADOS = resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli'));
export const PASTA_PLUGINS = join(PASTA_DADOS, 'plugins');
/** Os agentes usados só para conversar rodam aqui, longe dos arquivos da pessoa. */
export const PASTA_VAZIA = join(PASTA_DADOS, 'conversa');

export function prepararPastas(): void {
  for (const p of [PASTA_DADOS, PASTA_PLUGINS, PASTA_VAZIA]) mkdirSync(p, { recursive: true, mode: 0o700 });
}

export function estaDentro(pai: string, filho: string): boolean {
  const r = relative(pai, filho);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}
