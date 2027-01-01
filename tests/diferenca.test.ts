import { describe, expect, it } from 'vitest';
import { comparar, contaDaDiferenca, diferencaEmTexto, juntarMudancas, noMeio, type Diferenca } from '../nucleo/diferenca';

/** Refaz os dois lados só com o que a comparação mostra: se ela errar uma linha, um dos lados sai diferente. */
function refazer(d: Diferenca, antes: string[]): string[] {
  const saida = [...antes];
  let anda = 0;
  for (const t of d.trechos) {
    const sai = t.linhas.filter((l) => l.t !== '+').map((l) => l.texto), entra = t.linhas.filter((l) => l.t !== '-').map((l) => l.texto);
    expect(saida.slice(t.antes - 1 + anda, t.antes - 1 + anda + sai.length)).toEqual(sai);
    expect(t.depois).toBe(t.antes + anda);
    saida.splice(t.antes - 1 + anda, sai.length, ...entra);
    anda += entra.length - sai.length;
  }
  return saida;
}

describe('o que mudou em um arquivo', () => {
  const dez = Array.from({ length: 20 }, (_, i) => `linha ${i + 1}`);

  it('mostra só o que está perto da mudança, com o número certo', () => {
    const depois = dez.map((l) => (l === 'linha 10' ? 'linha dez' : l));
    const d = comparar('a.txt', dez.join('\n'), depois.join('\n'));
    expect(d).toMatchObject({ mais: 1, menos: 1, trechos: [{ antes: 7, depois: 7 }] });
    expect(diferencaEmTexto(d)).toEqual(['@@ linha 7', ' linha 7', ' linha 8', ' linha 9', '-linha 10', '+linha dez', ' linha 11', ' linha 12', ' linha 13']);
    expect(contaDaDiferenca(d)).toBe('+1 −1');
  });

  it('duas mudanças longe uma da outra são dois trechos', () => {
    const depois = ['zero', ...dez.slice(0, 17), 'linha 18!', ...dez.slice(18)];
    const d = comparar('a.txt', dez.join('\n'), depois.join('\n'));
    expect(d.trechos).toHaveLength(2);
    expect(refazer(d, dez)).toEqual(depois);
  });

  it('um arquivo novo, um vazio e a quebra do Windows', () => {
    expect(comparar('a', null, 'um\ndois\n')).toEqual({ caminho: 'a', novo: true, mais: 2, menos: 0, trechos: [{ antes: 1, depois: 1, linhas: [{ t: '+', texto: 'um' }, { t: '+', texto: 'dois' }] }] });
    expect(comparar('a', 'um\ndois', '')).toMatchObject({ mais: 0, menos: 2 });
    expect(comparar('a', 'um\r\ndois\r\n', 'um\r\ntrês\r\n')).toMatchObject({ mais: 1, menos: 1 });
    expect(comparar('a', 'x', 'x')).toMatchObject({ mais: 0, menos: 0, trechos: [] });
  });

  it('qualquer mudança refaz o arquivo certo', () => {
    // Um sorteio sempre igual, para a falha se repetir.
    let s = 7;
    const sorte = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    for (let r = 0; r < 300; r++) {
      const antes = Array.from({ length: sorte(30) }, () => `l${sorte(8)}`);
      const depois = [...antes];
      for (let k = sorte(8); k > 0; k--) { const onde = sorte(depois.length + 1); if (sorte(2)) depois.splice(onde, sorte(3)); else depois.splice(onde, 0, `l${sorte(8)}`); }
      const d = comparar('a', antes.join('\n'), depois.join('\n'));
      expect(refazer(d, antes), `rodada ${r}`).toEqual(depois);
    }
  });

  it('um arquivo enorme e todo diferente não trava', () => {
    const a = Array.from({ length: 40_000 }, (_, i) => `a${i}`).join('\n'), b = Array.from({ length: 40_000 }, (_, i) => `b${i}`).join('\n');
    const antes = performance.now();
    const d = comparar('a', a, b);
    expect(performance.now() - antes).toBeLessThan(1500);
    expect(d).toMatchObject({ mais: 40_000, menos: 40_000, faltam: 78_500 });
    expect(comparar('a', null, 'x'.repeat(5000)).trechos[0]!.linhas[0]!.texto).toHaveLength(601);
  });

  it('várias mudanças no mesmo arquivo viram uma só', () => {
    const m = (caminho: string, antes: string | null, depois: string) => ({ caminho, ler: () => ({ antes, depois }) });
    const l = juntarMudancas([m('a', 'um', 'dois'), m('b', null, 'x'), m('a', 'dois', 'três'), m('c', 'y', 'z'), m('c', 'z', 'y')]);
    expect(l.map((d) => [d.caminho, d.novo, diferencaEmTexto(d)])).toEqual([['a', undefined, ['-um', '+três']], ['b', true, ['+x']]]);
  });

  it('mostra a letra invisível que faz a linha parecer outra', () => {
    expect(diferencaEmTexto(comparar('a', 'if (dono) {', 'if (dono\u202e\u2066) {\u200b👩‍💻'))).toEqual(['-if (dono) {', '+if (dono[U+202E][U+2066]) {[U+200B]👩‍💻']);
  });

  it('acha o pedaço que mudou dentro da linha', () => {
    expect(noMeio('const a = 1;', 'const a = 25;')).toEqual({ de: 10, a: 11, b: 12 });
    expect(noMeio('aa', 'aaa')).toEqual({ de: 2, a: 2, b: 3 });
  });
});
