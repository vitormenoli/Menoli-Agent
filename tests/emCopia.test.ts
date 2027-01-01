import { describe, expect, it } from 'vitest';
import { ficarNaCopia, pedidoNaCopia, semCaminho } from '../nucleo/emCopia';

const win = { original: 'D:\\Meus Sites\\site', raiz: 'D:\\Meus Sites\\site\\.menoli\\copias\\ana-1', pasta: 'D:\\Meus Sites\\site\\.menoli\\copias\\ana-1' };
const nix = { original: '/home/eu/site', raiz: '/home/eu/site/.menoli/copias/ana-1', pasta: '/home/eu/site/.menoli/copias/ana-1/loja' };
const trocar = (c: typeof win, campo: string, valor: string) => { const a = { [campo]: valor }; const r = ficarNaCopia({}, a, c); return r ? 'recusou' : a[campo]; };

describe('os caminhos de quem trabalha em uma cópia', () => {
  it.each([
    ['D:\\Meus Sites\\site', win.raiz],
    ['D:\\Meus Sites\\site\\src\\a.ts', `${win.raiz}\\src\\a.ts`],
    ['d:/meus sites/SITE/src/a.ts', `${win.raiz}/src/a.ts`],
    ['"D:\\\\Meus Sites\\\\site\\\\a.ts"', `"${win.raiz}\\\\a.ts"`],
    ['\\\\?\\D:\\Meus Sites\\site\\a.ts', `${win.raiz}\\a.ts`],
    ['/d/Meus Sites/site/a.ts', `${win.raiz}/a.ts`],
    [`${win.raiz}\\..\\..\\..\\a.ts`, `${win.raiz}\\a.ts`],
    ['D:\\Meus Sites\\site\\a.ts\nD:\\Meus Sites\\site\\b.ts', `${win.raiz}\\a.ts\n${win.raiz}\\b.ts`],
  ])('troca %s', (de, para) => expect(trocar(win, 'caminho', de)).toBe(para));
  it.each([`${win.raiz}\\a.ts`, 'd:/meus sites/site/.menoli/copias/ana-1/a.ts', 'D:\\Meus Sites\\site2\\a.ts', 'D:\\Meus Sites\\site.bak\\a.ts', 'D:\\Meus Sites\\site-novo', 'E:\\Meus Sites\\site\\a.ts', 'src\\a.ts'])('deixa %s', (x) => expect(trocar(win, 'caminho', x)).toBe(x));
  it('fora do Windows, maiúscula conta', () => {
    expect(trocar(nix, 'pasta', '/home/eu/site/a.ts')).toBe(`${nix.raiz}/a.ts`);
    expect(trocar(nix, 'pasta', '/home/eu/Site/a.ts')).toBe('/home/eu/Site/a.ts');
  });
  it('o texto de um arquivo nunca muda', () => expect(trocar(win, 'conteudo', 'D:\\Meus Sites\\site\\a.ts')).toBe('D:\\Meus Sites\\site\\a.ts'));
  it.each(['cd "D:\\Meus Sites\\site"; npm test', 'cat "/d/Meus Sites/site/a.ts"', 'type ..\\..\\..\\a.ts', 'cd ../../.. && ls', 'git -C "d:/meus sites/site" status'])('recusa no comando: %s', (x) => expect(trocar(win, 'comando', x)).toBe('recusou'));
  it.each(['npm test', `cd "${win.raiz}"; npm test`, 'cat ../ana-1/a.ts', 'git log HEAD~3..HEAD', 'dir "D:\\Meus Sites\\site2"'])('roda o comando: %s', (x) => expect(trocar(win, 'comando', x)).toBe(x));
  it('a subpasta do projeto conta na subida', () => { expect(trocar(nix, 'comando', 'ls ../../..')).toBe('ls ../../..'); expect(trocar(nix, 'comando', 'ls ../../../..')).toBe('recusou'); });
  it('um caminho relativo não sobe até a original', () => {
    expect(['..\\..\\..\\a.ts', './../../../a.ts', 'src/../../../../a.ts'].map((x) => trocar(win, 'caminho', x))).toEqual(['recusou', 'recusou', 'recusou']);
    expect(trocar(win, 'caminho', 'src\\..\\a.ts')).toBe('a.ts');
    expect([trocar(nix, 'caminho', '../a.ts'), trocar(nix, 'caminho', '../../../../a.ts')]).toEqual(['../a.ts', 'recusou']);
  });
  it('a ação de um conector recusa em vez de trocar', () => {
    const f = { deFora: { type: 'object' as const, properties: {} } };
    expect(ficarNaCopia(f, { dados: JSON.stringify({ path: 'D:\\Meus Sites\\site\\a.ts' }) }, win)).toContain('só mexe na cópia');
    expect(ficarNaCopia(f, { dados: JSON.stringify({ path: `${win.raiz}\\a.ts` }) }, win)).toBeNull();
  });
  it('o pedido leva a pasta da cópia, e a mensagem do commit só o nome', () => {
    expect(pedidoNaCopia('Arrume D:\\Meus Sites\\site\\a.ts, na pasta D:\\Meus Sites\\site.', win)).toBe(`Arrume ${win.raiz}\\a.ts, na pasta ${win.raiz}.`);
    expect(semCaminho('Arrume a.ts da pasta D:\\Meus Sites\\site', win)).toBe('Arrume a.ts da pasta site');
  });
});
