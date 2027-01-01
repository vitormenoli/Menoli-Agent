import { describe, expect, it } from 'vitest';
import { interpretar } from '../nucleo/intencoes';
import { escolhi, paraEscolher } from '../nucleo/perguntas';

describe('a resposta termina em opções para escolher', () => {
  it.each<[string, string[]]>([
    ['Tenho três ideias:\n1. Azul\n2. Verde\n3. Preto\n\nQual você prefere?', ['Azul', 'Verde', 'Preto']],
    ['Dá de dois jeitos.\n\n1. **Mover:** os arquivos saem da pasta.\n\n2. **Copiar**\n\nComo você quer fazer?\n', ['Mover', 'Copiar']],
    ['Achei três pastas:\n- site-novo\n- site-antigo: de 2024\n- site (cópia)\nQual delas eu abro?', ['site-novo', 'site-antigo', 'site (cópia)']],
    ['a) Pela página\nb) Pelo login\n\nPosso ir nos dois. Por onde eu começo?', ['Pela página', 'Pelo login']],
    ['1. Básico — sai em um dia\n   com uma página só\n2. Completo — sai na sexta\n\n**Qual você prefere?**', ['Básico', 'Completo']],
    ['Por exemplo:\n1. Uma página só\n2. Uma loja, com preço\n\nMe diz qual desses se encaixa, ou descreve com suas palavras, e eu monto.', ['Uma página só', 'Uma loja, com preço']],
    ['1. Uma página\n2. Uma loja\n\nMe conta o que serve pra você e eu monto.', ['Uma página', 'Uma loja']],
    ['1. Azul\n2. Verde\n3. Outra\n\nQual você prefere?', ['Azul', 'Verde']],
  ])('sim: %s', (texto, nomes) => expect(paraEscolher(texto)).toEqual({ nomes }));
  it('"quais" deixa marcar mais de uma', () => expect(paraEscolher('* Testes\n* `README.md`\n\nQuais partes você quer?')).toEqual({ nomes: ['Testes', 'README.md'], varias: true }));
  it.each([
    ['sem lista', 'Qual cor você prefere?'],
    ['uma só', '1. Azul\n\nQual cor você prefere?'],
    ['a pergunta vem antes da lista', 'Qual cor você prefere?\n1. Azul\n2. Verde'],
    ['não pergunta qual', 'Os benefícios são:\n1. Dormir melhor\n2. Menos dor\n\nEntendeu?'],
    ['são perguntas para ela responder', 'Me conta:\n1. Quantas páginas tem?\n2. Qual é o prazo?\n\nQual é o seu caso?'],
    ['sim ou não', 'Passos:\n1. Abra o site\n2. Clique em Entrar\n\nQuer que eu faça para você?'],
    ['a frase do fim só conta algo', '1. Azul\n2. Verde\n\nEssas são as cores da loja. Me diz se ficou claro.'],
    ['a pergunta é outra frase', '1. Azul\n2. Verde\n\nQual é melhor? Depende. Entendeu?'],
    ['tem texto entre a lista e a pergunta', '1. Azul\n2. Verde\n\nAs duas combinam.\n\nQual você prefere?'],
    ['itens compridos', `1. ${'muito texto '.repeat(40)}\n2. Verde\n\nQual você prefere?`],
    ['opções demais', `${Array.from({ length: 9 }, (_, i) => `${i + 1}. Cor ${i}`).join('\n')}\n\nQual você prefere?`],
    ['dentro de um código', '```\n1. a\n2. b\n```\nQual você prefere?'],
    ['o número do botão não seria o da lista', '1. Azul\n2. Outra\n3. Verde\n\nQual você prefere?'],
  ])('não: %s', (_, texto) => expect(paraEscolher(texto)).toBeNull());
});

describe('o clique', () => {
  it('manda só o número, nunca o texto que a IA escreveu', () => {
    expect(escolhi([1])).toBe('Escolhi a opção 2.');
    expect(escolhi([2, 0])).toBe('Escolhi as opções 1 e 3.');
    expect(escolhi([0, 1, 3])).toBe('Escolhi as opções 1, 2 e 4.');
  });
  it('não é confundido com um comando', () => { for (const q of [[0], [1, 2]]) expect(interpretar(escolhi(q), new Date(2027, 0, 1, 12))).toBeNull(); });
});
