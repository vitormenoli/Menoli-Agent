import { describe, expect, it } from 'vitest';
import { estaEmVolta, perguntarIa } from '../nucleo/perguntarIa';
import type { PedidoPasso, Provedor } from '../nucleo/provedores/tipos';

/** Uma IA que escreve aos poucos, até acabar ou alguém mandar parar. */
const escreve = (pedacos: Iterable<string>): Provedor & { escritos: number } => {
  const x = { id: 'x', escritos: 0, passo: async (p: PedidoPasso) => {
    let texto = '';
    for (const t of pedacos) { await Promise.resolve(); p.sinal.throwIfAborted(); texto += t; x.escritos++; p.aoTexto(t); }
    return { texto, chamadas: [] };
  } };
  return x as unknown as Provedor & { escritos: number };
};
const sinal = new AbortController().signal;

describe('uma pergunta para a IA', () => {
  it('devolve a resposta sem o raciocínio', async () => expect(await perguntarIa(escreve(['<think>hum', '</think>', 'azul']), 's', 't', sinal)).toBe('azul'));
  it('a que se perde em voltas é parada, e fica o que já tinha vindo', async () => {
    const x = escreve(function* () { yield '{"titulo":"x"} '; for (let i = 820; i < 90_000; i++) yield `#${i} `; }()), r = await perguntarIa(x, 's', 't', sinal);
    expect(r.startsWith('{"titulo":"x"} #820')).toBe(true);
    expect(x.escritos).toBeLessThan(300);
  });
  it('a que não para de escrever também', async () => {
    let n = 7;
    const x = escreve(function* () { for (;;) { n = (n * 16807) % 2147483647; yield `${n.toString(36).replace(/\d/g, 'z')} `; } }());
    expect((await perguntarIa(x, 's', 't', sinal)).length).toBeLessThan(15_000);
  });
  it('quem manda parar é a pessoa: o erro sobe', async () => {
    const c = new AbortController();
    await expect(perguntarIa(escreve(function* () { for (let i = 0; ; i++) { if (i === 5) c.abort(); yield `palavra${i} `; } }()), 's', 't', c.signal)).rejects.toThrow();
  });
  it('lista, tabela e código com linhas parecidas não são voltas', () => {
    expect(estaEmVolta(Array.from({ length: 40 }, (_, i) => `{"linha":${i * 7},"titulo":"${['Abertura', 'Instalar o Docker', 'Rodar', 'Erros comuns', 'Fim'][i % 5]} ${i}"}`).join(','))).toBe(false);
    expect(estaEmVolta('curto '.repeat(10))).toBe(false);
    expect(estaEmVolta('a mesma frase de novo. '.repeat(30))).toBe(true);
  });
});
