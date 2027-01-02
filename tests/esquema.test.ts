import { describe, expect, it } from 'vitest';
import { esquema, validar } from '../nucleo/esquema';

const e = esquema({ caminho: { type: 'string', description: 'x' }, pagina: { type: 'number', description: 'x' }, tudo: { type: 'boolean', description: 'x' } }, ['caminho']);

describe('o que a IA manda para uma ferramenta', () => {
  it('número escrito como texto serve, e o contrário também', () => {
    expect(validar(e, { caminho: 'a.pdf', pagina: '9' })).toEqual({ ok: true, args: { caminho: 'a.pdf', pagina: 9 } });
    expect(validar(e, { caminho: 2027, pagina: ' -1.5 ' })).toEqual({ ok: true, args: { caminho: '2027', pagina: -1.5 } });
  });
  it.each(['9 a 12', '1.500', '1,5', '1e9', '0x10', 'Infinity', '12345678901', ' '])('"%s" não vira número', (pagina) => {
    expect(validar(e, { caminho: 'a.pdf', pagina })).toEqual({ ok: false, erro: 'pagina precisa ser number' });
  });
  it('sim ou não continua precisando ser sim ou não', () => {
    for (const tudo of ['true', 1, 'sim']) expect(validar(e, { caminho: 'a', tudo })).toEqual({ ok: false, erro: 'tudo precisa ser boolean' });
  });
  it('campo que não existe é recusado, dizendo quais existem', () => {
    expect(validar(e, { caminho: 'a.pdf', paginas: '9' })).toEqual({ ok: false, erro: 'campo desconhecido: paginas. Os que existem: caminho, pagina, tudo' });
    expect(validar(esquema(), { x: 1 })).toEqual({ ok: false, erro: 'campo desconhecido: x. Esta ferramenta não tem nenhum' });
    expect(validar(e, JSON.parse('{"caminho":"a","__proto__":{"x":1}}'))).toMatchObject({ ok: false });
  });
});
