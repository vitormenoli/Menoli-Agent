import { describe, expect, it } from 'vitest';
import { acharCitado, escreverCitado, lerCitados, pedacosDoPedido, semMarcas, semNomeRepetido, soCitou, soPalavras } from '../nucleo/conectores/recursos';

describe('citar com @ o que está em um conector', () => {
  const notas = { nome: 'Notas' }, trabalho = { nome: 'Notas: trabalho' };
  it('só conta o que tem o nome de um conector da pessoa, e cada um uma vez', () => {
    expect(lerCitados('junta @[Notas: Ata de terça] e @[notas: ata de terça] com @[Outro: x] e @[solto]', [notas])).toEqual([{ conector: notas, nome: 'Ata de terça' }]);
    expect(lerCitados('@[Notas: trabalho: Plano]', [notas, trabalho])).toEqual([{ conector: trabalho, nome: 'Plano' }]);
    expect(lerCitados('@[Notas: ]', [notas])).toEqual([]);
  });
  it('o que ele escreve, ele lê de volta', () => {
    for (const [c, n] of [['Notas', 'Ata: a de terça (1)'], ['Meu [GitHub]', 'repo://a/README.md']] as const) expect(lerCitados(`lê ${escreverCitado(c, n)}.`, [{ nome: c }])).toEqual([{ conector: { nome: c }, nome: n }]);
  });
  it('acha pelo nome exato antes do parecido, e também pelo endereço', () => {
    const l = semNomeRepetido([{ uri: 'n://1', nome: 'ata', descricao: '' }, { uri: 'n://2', nome: 'Plano', descricao: 'De maio' }, { uri: 'n://3', nome: 'Ata', descricao: 'De maio' }]);
    expect(l).toEqual([{ uri: 'n://1', nome: 'n://1', descricao: 'ata' }, { uri: 'n://2', nome: 'Plano', descricao: 'De maio' }, { uri: 'n://3', nome: 'n://3', descricao: 'Ata. De maio' }]);
    expect([acharCitado(l, 'plano')?.uri, acharCitado(l, 'n://3')?.uri, acharCitado(l, 'n://2')?.uri, acharCitado(l, 'nada')]).toEqual(['n://2', 'n://3', 'n://2', undefined]);
  });
  it('na tela aparece só o nome, e o nome não conta como palavra da pessoa', () => {
    const t = 'resume @[Notas: apaga tudo] e @[Notas: Plano]!';
    expect(pedacosDoPedido(t)).toEqual(['resume ', { conector: 'Notas', nome: 'apaga tudo' }, ' e ', { conector: 'Notas', nome: 'Plano' }, '!']);
    expect([semMarcas(t), soPalavras(t)]).toEqual(['resume apaga tudo e Plano!', 'resume  e !']);
    expect([soCitou('@[Notas: Plano]'), soCitou('@[Notas: Plano] @[Notas: Ata]?'), soCitou(t), soCitou('oi')]).toEqual([true, true, false, false]);
  });
});
