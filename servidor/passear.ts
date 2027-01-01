import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Acesso, Lugares } from './lugares';

export interface Achado { caminho: string; nome: string }
/** Uma coleção enorme não pode segurar a tela. */
const MAX_OLHADOS = 4000;

/** Os arquivos de um tipo nas pastas de sempre, cada uma até uma profundidade. Só entra o que ele já pode abrir. */
export async function passear(lugares: Lugares, acesso: Acesso, onde: ReadonlyArray<readonly [pasta: string, niveis: number]>, serve: (nome: string) => boolean): Promise<Achado[]> {
  const r: Achado[] = [];
  let olhados = 0;
  const descer = async (pasta: string, niveis: number): Promise<void> => {
    if (lugares.fechado(pasta)) return;
    const itens = await readdir(pasta, { withFileTypes: true }).catch(() => []);
    for (const i of itens) {
      if (++olhados > MAX_OLHADOS) return;
      const nome = i.name.normalize('NFC');
      if (nome.startsWith('.')) continue;
      if (i.isDirectory()) { if (niveis > 1) await descer(join(pasta, i.name), niveis - 1); } else if (i.isFile() && serve(nome)) r.push({ caminho: join(pasta, i.name), nome });
    }
  };
  const casa = new Map((await lugares.deCostume()).map((l) => [l.nome, l.caminho]));
  for (const [nome, niveis] of onde) { const p = casa.get(nome); if (p) await descer(p, niveis); }
  const podem = await Promise.all(r.map(async (m) => (acesso.acessoArquivos === 'pc' ? !lugares.fechado(m.caminho) : lugares.conferir(m.caminho, acesso).then(() => true, () => false))));
  return r.filter((_, i) => podem[i]);
}

/** Do mais novo para o mais antigo, sem os vazios. */
export async function doMaisNovo(todos: readonly Achado[], quantos: number, maximo = Infinity): Promise<Achado[]> {
  const quando = await Promise.all(todos.map((m) => stat(m.caminho).then((s) => (s.size && s.size <= maximo ? s.mtimeMs : 0), () => 0)));
  return todos.map((m, i) => ({ m, quando: quando[i]! })).filter((x) => x.quando).sort((a, b) => b.quando - a.quando).slice(0, quantos).map((x) => x.m);
}
