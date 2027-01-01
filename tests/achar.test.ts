import { expect, it } from 'vitest';
import { achar, semEnfeite } from '../nucleo/achar';

const onde = (texto: string, termo: string): string[] => { const s = semEnfeite(texto), t = semEnfeite(termo).texto; return achar(s.texto, t).map((i) => texto.slice(s.onde[i]!, s.onde[i + t.length - 1]! + 1)); };

it('acha sem ligar para acento nem maiúscula, e devolve o pedaço como está escrito', () => {
  expect(onde('O AÇÚCAR e o açucar mascavo', 'acucar')).toEqual(['AÇÚCAR', 'açucar']);
  expect(onde('São Paulo', 'sao\tpaulo')).toEqual(['São Paulo']);
  // O acento escrito em separado, como o Mac faz em nomes de arquivo.
  expect(onde('pa\u0301gina nova', 'página')).toEqual(['pa\u0301gina']);
  // Uma letra que vira duas.
  expect(onde('ŉome 😀 fim', 'fim')).toEqual(['fim']);
});

it('sem termo não acha nada, não conta um achado por cima do outro e para no limite', () => {
  expect([achar('a b', ''), achar('a b', ' '), achar('aaaa', 'aa'), achar('a'.repeat(50), 'a', 7).length]).toEqual([[], [], [0, 2], 7]);
});
