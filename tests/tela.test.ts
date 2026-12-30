import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const pasta = join(import.meta.dirname, '..', 'src');
const arquivos = readdirSync(pasta, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));

describe('tela', () => {
  // Um efeito que devolve algo que não é função apaga a janela inteira na hora de limpar.
  it('nenhum efeito devolve o resultado de uma chamada', () => {
    const ruins = arquivos.flatMap((f) => readFileSync(join(pasta, f), 'utf8').split('\n').filter((l) => /use(?:Layout)?Effect\(\(\) => (?!\{|\(\) =>)/.test(l)).map((l) => `${f}: ${l.trim()}`));
    expect(ruins).toEqual([]);
  });

  it('a tela tem proteção contra erro ao desenhar', () => {
    expect(readFileSync(join(pasta, 'main.tsx'), 'utf8')).toContain('<Socorro>');
  });
});
