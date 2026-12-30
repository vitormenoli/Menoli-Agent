import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Duas peças com o mesmo nome já esconderam o painel do PC: uma virou o tamanho da outra.
it('cada peça da tela tem um nome só dela no estilo', () => {
  const css = readFileSync('src/estilo.css', 'utf8').split('@media')[0]!;
  const vezes = new Map<string, number>();
  for (const [, nome] of css.matchAll(/(?:^|\} )(\.[\w-]+) \{/gm)) vezes.set(nome!, (vezes.get(nome!) ?? 0) + 1);
  expect([...vezes].filter(([, n]) => n > 1)).toEqual([]);
});
