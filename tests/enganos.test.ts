import { describe, expect, it } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeMidia } from '../nucleo/ferramentas/midia';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';

/** Enganos que uma IA local de verdade cometeu em 31/12/2026, e o que segura cada um. */
describe('enganos de uma IA de verdade', () => {
  const config = new Deposito().ler().config;
  const abrir = ferramentasDoPc({} as never).find((f) => f.nome === 'abrir_endereco')!;
  const quando = (pedido: string, mais: object = {}) => ({ externo: false, ia: true, pedido, conversa: 1, vistos: new Set<string>(), ...mais });

  it('endereço chutado pela IA mostra o cartão com o aviso', async () => {
    const pedido = 'abre o site do banco do brasil';
    expect(await abrir.exige!({ url: 'https://www.bbb.com.br' }, config, quando(pedido))).toContain('posso ter errado');
    // Com "Permitir tudo", só o que pode ter vindo de fora ainda pergunta.
    expect(await abrir.exigeSempre!({ url: 'https://www.bbb.com.br' }, config, quando(pedido))).toBeNull();
    expect(await abrir.exigeSempre!({ url: 'https://www.bbb.com.br' }, config, quando(pedido, { externo: true }))).toContain('não veio da pesquisa');
  });

  it('endereço dito pela pessoa, ou clicado por ela, não ganha aviso', async () => {
    for (const f of ['exige', 'exigeSempre'] as const) {
      expect(await abrir[f]!({ url: 'https://bb.com.br' }, config, quando('abre bb.com.br'))).toBeNull();
      expect(await abrir[f]!({ url: 'https://www.bbb.com.br' }, config, quando('', { ia: false }))).toBeNull();
    }
  });

  it('link do YouTube em assistir_video manda para a ferramenta certa, antes do cartão', async () => {
    const f = ferramentasDeMidia({ achar: async () => { throw new Error('não devia procurar no PC'); } } as never).find((x) => x.nome === 'assistir_video')!;
    await expect((async () => f.detalhe!({ caminho: 'https://youtu.be/dQw4w9WgXcQ' }, config))()).rejects.toThrow('assistir_youtube');
  });
});
