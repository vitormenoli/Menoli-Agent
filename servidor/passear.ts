import { readdir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { Acesso, Lugares } from './lugares';

export interface Achado { caminho: string; nome: string }
/** Uma coleção enorme não pode segurar a tela. */
const MAX_PASTAS = 600, MAX_ACHADOS = 4000;

/** Os arquivos de um tipo nas pastas de sempre, pelo nome, ou em outra, pelo caminho, cada uma até uma profundidade. Só entra o que ele já pode abrir. */
export async function passear(lugares: Lugares, acesso: Acesso, onde: ReadonlyArray<readonly [pasta: string, niveis: number]>, serve: (nome: string) => boolean): Promise<Achado[]> {
  const r: Achado[] = [];
  const casa = new Map((await lugares.deCostume()).map((l) => [l.nome, l.caminho]));
  // As de fora primeiro: o que está solto na pasta não pode sumir porque uma de dentro tem arquivo demais.
  const fila = onde.flatMap(([nome, niveis]) => { const p = casa.get(nome) ?? (isAbsolute(nome) ? nome : undefined); return p ? [{ pasta: p, niveis }] : []; });
  for (let n = 0; n < fila.length && n < MAX_PASTAS && r.length < MAX_ACHADOS; n++) {
    const { pasta, niveis } = fila[n]!;
    if (lugares.fechado(pasta)) continue;
    for (const i of await readdir(pasta, { withFileTypes: true }).catch(() => [])) {
      const nome = i.name.normalize('NFC');
      if (nome.startsWith('.')) continue;
      if (i.isDirectory()) { if (niveis > 1) fila.push({ pasta: join(pasta, i.name), niveis: niveis - 1 }); } else if (i.isFile() && serve(nome)) r.push({ caminho: join(pasta, i.name), nome });
    }
  }
  const podem = await Promise.all(r.map(async (m) => (acesso.acessoArquivos === 'pc' ? !lugares.fechado(m.caminho) : lugares.conferir(m.caminho, acesso).then(() => true, () => false))));
  return r.filter((_, i) => podem[i]);
}

/** Do mais novo para o mais antigo, sem os vazios. */
export async function doMaisNovo(todos: readonly Achado[], quantos: number, maximo = Infinity): Promise<Achado[]> {
  const quando = await Promise.all(todos.map((m) => stat(m.caminho).then((s) => (s.size && s.size <= maximo ? s.mtimeMs : 0), () => 0)));
  return todos.map((m, i) => ({ m, quando: quando[i]! })).filter((x) => x.quando).sort((a, b) => b.quando - a.quando).slice(0, quantos).map((x) => x.m);
}
