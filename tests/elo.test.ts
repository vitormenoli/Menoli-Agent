import { describe, expect, it } from 'vitest';
import { compromisso, iguais, numeroDosDois, Par, paraOPc, segredoDosDois, sorteio, Tubo } from '../nucleo/elo';

const conectar = async () => {
  const [c, p, nc, np] = [await Par.novo(), await Par.novo(), sorteio(), sorteio()];
  const lado = async (comum: Uint8Array<ArrayBuffer>) => ({ comum, segredo: await segredoDosDois(comum, c.publica, p.publica, nc, np) });
  return { c, p, nc, np, celular: await lado(await c.com(p.publica)), pc: await lado(await p.com(c.publica)) };
};
const tubos = async () => {
  const x = await conectar();
  return { celular: await Tubo.abrir('celular', x.celular.segredo, x.celular.comum, x.nc, x.np), pc: await Tubo.abrir('pc', x.pc.segredo, x.pc.comum, x.nc, x.np) };
};

describe('elo entre o celular e o PC', () => {
  it('os dois chegam ao mesmo segredo e ao mesmo número', async () => {
    const x = await conectar();
    expect(iguais(x.celular.segredo, x.pc.segredo)).toBe(true);
    const n = await numeroDosDois(x.c.publica, x.p.publica, x.nc, x.np);
    expect(n).toMatch(/^\d{6}$/);
  });

  it('com alguém no meio, o número muda e o compromisso não bate', async () => {
    const x = await conectar();
    const meio = await Par.novo();
    const bom = await compromisso(x.np, x.p.publica, x.c.publica);
    expect(iguais(bom, await compromisso(x.np, meio.publica, x.c.publica))).toBe(false);
    expect(iguais(bom, await compromisso(sorteio(), x.p.publica, x.c.publica))).toBe(false);
    const vistos = new Set<string>();
    for (let i = 0; i < 20; i++) vistos.add(await numeroDosDois(x.c.publica, meio.publica, x.nc, sorteio()));
    expect(vistos.size).toBeGreaterThan(18);
  });

  it('cifra nos dois sentidos, e recusa repetida, trocada e de volta', async () => {
    const { celular, pc } = await tubos();
    const [a, b] = [await celular.fechar({ texto: 'abre o OBS' }), await celular.fechar({ texto: 'segunda' })];
    expect(a).not.toContain('OBS');
    expect(await pc.abrir(a)).toEqual({ texto: 'abre o OBS' });
    await expect(pc.abrir(a)).rejects.toMatchObject({ motivo: 'repetida' });
    await expect(pc.abrir(b.replace(/^2\./, '3.'))).rejects.toMatchObject({ motivo: 'recusado' });
    // A falsa não atrapalha a verdadeira.
    expect(await pc.abrir(b)).toEqual({ texto: 'segunda' });
    const volta = await celular.fechar('x');
    await expect(celular.abrir(volta)).rejects.toMatchObject({ motivo: 'recusado' });
    expect(await celular.abrir(await pc.fechar([1, 'ação']))).toEqual([1, 'ação']);
    const mesma = await celular.fechar('uma vez');
    const duas = await Promise.allSettled([pc.abrir(mesma), pc.abrir(mesma)]);
    expect(duas.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('chave pública estragada não passa', async () => {
    await expect((await Par.novo()).com(sorteio(65))).rejects.toMatchObject({ motivo: 'forma' });
  });
});

describe('frases que são para o PC', () => {
  it.each([
    ['abre o OBS no PC', 'abre o OBS'], ['no computador, tira um print', 'tira um print'], ['No meu pc abre o Discord e o OBS', 'abre o Discord e o OBS'], ['o que está aberto no meu computador?', 'o que está aberto?'], ['pausa a música no notebook', 'pausa a música'],
  ])('%s', (frase, pedido) => { expect(paraOPc(frase)).toBe(pedido); });
  it.each(['abre o youtube', 'no pc', 'quanto custa um pc gamer', 'me lembra de formatar o pc', 'o pc está ligado?'])('%s fica no celular', (frase) => { expect(paraOPc(frase)).toBeNull(); });
});
