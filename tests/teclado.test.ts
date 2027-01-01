import { describe, expect, it } from 'vitest';
import { TECLAS } from '../nucleo/teclas';
import { fazDaTecla, listaDoTeclado, pedidoDeAntes, type Tecla } from '../nucleo/teclado';

const tecla = (key: string, x: Partial<Tecla> = {}): Tecla => ({ key, code: key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...x });
const C = { ctrlKey: true };
const pc = { mac: false, digitando: true };

describe('teclas na janela', () => {
  it.each([
    [tecla('n', C), 'nova'], [tecla('K', C), 'conversas'], [tecla(',', C), 'ajustes'], [tecla('b', C), 'atras'], [tecla('f', C), 'achar'], [tecla('/', C), 'teclado'], [tecla('/', { ...C, shiftKey: true, code: 'Digit7' }), 'teclado'],
    [tecla('C', { ...C, shiftKey: true }), 'copiar'], [tecla(' ', { ...C, code: 'Space' }), 'falar'], [tecla('M', { ...C, shiftKey: true }), 'mutar'], [tecla('Escape'), 'parar'],
  ] as const)('%o', (e, faz) => expect(fazDaTecla(e, pc)).toBe(faz));
  it('a letra muda em qualquer teclado', () => {
    for (const e of [tecla('+', { ...C, shiftKey: true, code: 'Equal' }), tecla('=', C), tecla('+', { ...C, code: 'NumpadAdd' })]) expect(fazDaTecla(e, pc)).toBe('maior');
    expect([fazDaTecla(tecla('-', C), pc), fazDaTecla(tecla('0', C), pc), fazDaTecla(tecla('-'), pc), fazDaTecla(tecla('0'), pc)]).toEqual(['menor', 'normal', null, null]);
  });
  it('copiar, colar, desfazer e as letras continuam do campo', () => {
    for (const e of [tecla('c', C), tecla('v', C), tecla('z', C), tecla('a', C), tecla('x', C), tecla('n'), tecla('/'), tecla('N', { ...C, shiftKey: true }), tecla('/', { ...C, altKey: true }), tecla('°', { ...C, altKey: true })]) expect(fazDaTecla(e, pc)).toBeNull();
  });
  it('a barra sozinha só fora do campo', () => expect(fazDaTecla(tecla('/'), { mac: false, digitando: false })).toBe('escrever'));
  it('no Mac é com Command, e Ctrl+K e Ctrl+B continuam do texto', () => {
    const mac = { mac: true, digitando: true };
    expect(fazDaTecla(tecla('k', { metaKey: true }), mac)).toBe('conversas');
    expect(fazDaTecla(tecla('k', C), mac)).toBeNull();
    expect(fazDaTecla(tecla('b', C), mac)).toBeNull();
    expect(fazDaTecla(tecla(' ', { ...C, code: 'Space' }), mac)).toBe('falar');
  });
});

it('a lista mostra só o que vale, com as teclas que a pessoa escolheu', () => {
  const todas = (o: Parameters<typeof listaDoTeclado>[0]) => listaDoTeclado(o).flatMap((g) => g.linhas.map((l) => l.teclas));
  expect(todas({ mac: false, nome: 'Zé', config: { ...TECLAS, barra: 'Control+Alt+K' }, valem: { barra: true, falar: false } })).toEqual(expect.arrayContaining(['Ctrl+Alt+K', 'Ctrl+N']));
  expect(todas({ mac: false, nome: 'Zé', config: TECLAS, valem: { barra: true, falar: false } })).not.toContain('Ctrl+Alt+M');
  expect(todas({ mac: true, nome: 'Zé', valem: null })).toContain('Command+N');
  expect([todas({ mac: false, nome: 'Zé' }).includes('Ctrl+0'), todas({ mac: false, nome: 'Zé', letra: true }).includes('Ctrl+0')]).toEqual([false, true]);
});

it('a seta para cima traz os pedidos de antes, e não atrapalha quem está escrevendo', () => {
  const p = ['um', 'dois', 'três'];
  expect(pedidoDeAntes(p, '', null, 'cima')).toEqual({ texto: 'três', onde: 2 });
  expect(pedidoDeAntes(p, 'três', 2, 'cima')).toEqual({ texto: 'dois', onde: 1 });
  expect(pedidoDeAntes(p, 'um', 0, 'cima')).toEqual({ texto: 'um', onde: 0 });
  expect(pedidoDeAntes(p, 'dois', 1, 'baixo')).toEqual({ texto: 'três', onde: 2 });
  expect(pedidoDeAntes(p, 'três', 2, 'baixo')).toEqual({ texto: '', onde: null });
  expect(pedidoDeAntes(p, 'dois, mas mudado', 1, 'cima')).toBeNull();
  expect(pedidoDeAntes(p, 'escrevendo', null, 'cima')).toBeNull();
  expect(pedidoDeAntes(p, '', null, 'baixo')).toBeNull();
  expect(pedidoDeAntes([], '', null, 'cima')).toBeNull();
});
