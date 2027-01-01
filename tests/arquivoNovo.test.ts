import { afterEach, expect, it, vi } from 'vitest';
import { mandar } from '../src/arquivoNovo';
import { ErroMidia } from '../src/imagem';

afterEach(() => vi.unstubAllGlobals());
const pedido = { onde: '/midia/x', para: '/api/pedaco/x', token: 't', bytes: 1, conversao: { para: 'mp4' } } as const;

it('lê a resposta de cada pedaço: sem isso o navegador guarda todos na memória até o fim', async () => {
  const respostas: Response[] = [];
  vi.stubGlobal('fetch', async () => { const r = new Response('{}', { headers: { 'cache-control': 'no-store' } }); respostas.push(r); return r; });
  await mandar(pedido, 0, new Uint8Array(4));
  await mandar(pedido, 4, new Uint8Array(4));
  expect(respostas.map((r) => r.bodyUsed)).toEqual([true, true]);
});
it('o motivo do servidor chega inteiro', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"erro":"Acabou o espaço."}', { status: 507 }));
  await expect(mandar(pedido, 0, new Uint8Array(4))).rejects.toThrow(new ErroMidia('Acabou o espaço.'));
});
