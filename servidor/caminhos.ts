import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PASTA_DADOS = resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli'));
export const PASTA_PLUGINS = join(PASTA_DADOS, 'plugins');
/** Os agentes usados só para conversar rodam aqui, longe dos arquivos da pessoa. */
export const PASTA_VAZIA = join(PASTA_DADOS, 'conversa');

/** Onde o próprio programa está. Mudar um arquivo aqui mudaria o que o assistente faz. */
export const PASTAS_DO_APP = [join(dirname(fileURLToPath(import.meta.url)), '..'), /^(.+?\.app)\//.exec(process.execPath)?.[1] ?? dirname(process.execPath)];

export function prepararPastas(): void {
  for (const p of [PASTA_DADOS, PASTA_PLUGINS, PASTA_VAZIA]) mkdirSync(p, { recursive: true, mode: 0o700 });
  // Imagem que ficou de uma conversa interrompida quando o app fechou.
  for (const n of readdirSync(PASTA_VAZIA)) if (/^imagem-[\w-]+\.jpg$/.test(n)) rmSync(join(PASTA_VAZIA, n), { force: true });
}

export function estaDentro(pai: string, filho: string): boolean {
  const r = relative(pai, filho);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}
