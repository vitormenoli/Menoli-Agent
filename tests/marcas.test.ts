import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { partes, temForma, trechos } from '../nucleo/marcas';
import { paraFalar } from '../nucleo/texto';
import { Texto } from '../src/tela/Texto';

const html = (texto: string) => renderToStaticMarkup(createElement(Texto, { texto }));
const dito = (t: string) => html(t).replace(/<[^>]+>/g, '');

describe('o jeito que as IAs escrevem', () => {
  it('o cifrão vem sem a barra, menos dentro de código', () => {
    expect(dito('Mercado: **R\\$ 570,75** e US\\$ 10')).toBe('Mercado: R$ 570,75 e US$ 10');
    expect(paraFalar('Deu R\\$ 90,00.')).toBe(paraFalar('Deu R$ 90,00.'));
    expect(dito('use `"R\\$ 10"`')).toContain('R\\$');
  });
  it('negrito, código, link e o que só parece marca', () => {
    expect(html('Use o **arquivo `a.txt`** e *leia*')).toBe('<p>Use o <strong>arquivo <code>a.txt</code></strong> e <em>leia</em></p>');
    for (const t of ['2 * 3 * 4 = 24', 'meu_arquivo_final.txt', 'a ** b', 'preço: R$ 5* (*com desconto)', '__init__.py é o arquivo', 'C:\\Users\\_eu_\\x', '5 > 3 e 2 < 4', 'nota [1] e (2)', 'apaga *.tmp,*.log e *.bak', 'use **kwargs e *args'])
      expect(html(t), t).toBe(`<p>${t.replaceAll('>', '&gt;').replaceAll('<', '&lt;')}</p>`);
  });
  it('títulos, listas dentro de listas, números e lista de conferir', () => {
    const p = partes('## O que muda\n1. Primeiro\n   continua aqui\n2) Segundo\n   - dentro\n     - mais dentro\n\n3. Terceiro\n\n- [x] feito\n- [ ] falta\n---\nFim');
    expect(p.map((x) => x.tipo)).toEqual(['titulo', 'lista', 'linha', 'paragrafo']);
    const lista = p[1] as Extract<typeof p[number], { tipo: 'lista' }>;
    expect(lista.itens.map((i) => [i.nivel, i.numero, i.feito])).toEqual([[0, 1, undefined], [0, 2, undefined], [1, undefined, undefined], [2, undefined, undefined], [0, 3, undefined], [0, undefined, true], [0, undefined, false]]);
    expect(lista.itens[0]!.trechos).toEqual([{ tipo: 'texto', texto: 'Primeiro\ncontinua aqui' }]);
  });
  it('tabela, com célula faltando e barra escapada', () => {
    expect(html('| Nome | Preço |\n|:--|--:|\n| Café | **R$ 5** |\n| a \\| b |\nDepois')).toBe('<div class="tabela" tabindex="0"><table><thead><tr><th>Nome</th><th>Preço</th></tr></thead><tbody><tr><td>Café</td><td><strong>R$ 5</strong></td></tr><tr><td>a | b</td><td></td></tr></tbody></table></div><p>Depois</p>');
    expect(partes('isto | aquilo\noutra linha')).toHaveLength(1);
  });
  it('endereço solto vira link sem o ponto da frase', () => {
    expect(trechos('Veja https://a.com/x_(y)_z. E (https://b.com/c).').filter((t) => t.tipo === 'link').map((t) => (t as { endereco: string }).endereco)).toEqual(['https://a.com/x_(y)_z', 'https://b.com/c']);
    expect(dito('Veja https://a.com/x. E (https://b.com/c).')).toBe('Veja https://a.com/x. E (https://b.com/c).');
  });
  it('só link da internet, nada de HTML, e imagem não é baixada', () => {
    for (const t of ['[clique](javascript:alert(1))', '[abre](file:///C:/x)', '[x](data:text/html,oi)', '<img src=x onerror=alert(1)>', '<script>alert(1)</script>']) {
      expect(html(t), t).not.toMatch(/<a|<img|<script/);
      expect(dito(t).replaceAll('&lt;', '<').replaceAll('&gt;', '>'), t).toBe(t);
    }
    const foto = html('![gráfico](https://mal.com/a.png?segredo=1)');
    expect(foto).not.toContain('<img');
    expect(foto).toContain('title="https://mal.com/a.png?segredo=1"');
  });
  it('não perde nada enquanto o texto ainda chega, e não trava com texto grande', () => {
    const t = '# Oi\n\nUm **teste** com `código`:\n\n```js\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- x\n- y';
    for (let i = 0; i <= t.length; i++) expect(() => html(t.slice(0, i))).not.toThrow();
    const inicio = performance.now();
    for (const x of ['**'.repeat(20_000), '['.repeat(40_000), '`'.repeat(40_000), '- '.repeat(20_000), '|'.repeat(40_000), '_a'.repeat(20_000), '*a '.repeat(20_000), '(https://a.com/'.repeat(4000), '~~a'.repeat(13_000)]) partes(x);
    expect(performance.now() - inicio).toBeLessThan(1500);
  });
  it('frase comum continua grande no centro', () => {
    expect(temForma(partes('Pronto. O arquivo **a.txt** está na mesa.'))).toBe(false);
    expect(temForma(partes('- a\n- b'))).toBe(true);
  });
  it('na voz, a tabela vira frases e os sinais somem', () => {
    expect(paraFalar('## Preços\n\n| Nome | Preço |\n|:--|--:|\n| Café | **R$ 5** |\n\n- [x] feito\n\n---\nVeja [o site](https://a.com).')).toBe('Preços. Nome, Preço. Café, R$ 5. feito. Veja o site.');
  });
});
