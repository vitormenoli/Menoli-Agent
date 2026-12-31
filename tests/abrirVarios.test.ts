import { describe, expect, it } from 'vitest';
import { interpretarVarios } from '../nucleo/intencoes';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';
import { escolherPrograma } from '../servidor/ferramentas/computador';

const lista = ['OBS Studio', 'Discord', 'Google Chrome', 'A Bela e a Fera'].map((nome) => ({ nome, id: nome }));
const abrir = async (nome: string) => {
  const abertos: string[] = [];
  const [f] = ferramentasDoPc({ abrirPrograma: async (n: string) => { const p = escolherPrograma(lista, n).nome; abertos.push(p); return p; } } as never);
  return { ...(await f!.executar({ nome }, {} as never)), abertos };
};
const pedidos = (t: string) => interpretarVarios(t, new Date())?.map((p) => `${p.acao} ${Object.values(p.args).join()}`);

describe('abrir vários programas no mesmo pedido', () => {
  it('separa os nomes quando não existe um programa com o nome inteiro', async () => {
    expect(await abrir('OBS e o Discord')).toEqual({ texto: 'Abrindo OBS Studio e Discord.', abertos: ['OBS Studio', 'Discord'] });
    expect((await abrir('chrome, o obs e depois o discord')).abertos).toEqual(['Google Chrome', 'OBS Studio', 'Discord']);
    expect((await abrir('A Bela e a Fera')).abertos).toEqual(['A Bela e a Fera']);
  });
  it('conta o que não achou, e com nenhum achado o erro é um só', async () => {
    const r = await abrir('OBS e o Photoshop');
    expect(r.abertos).toEqual(['OBS Studio']);
    expect(r.texto).toContain('Abrindo OBS Studio. Não achei o programa "Photoshop"');
    await expect(abrir('Word e o Photoshop')).rejects.toThrow('Word e o Photoshop');
    await expect(abrir('Photoshop')).rejects.toThrow('Photoshop');
  });
  it('site conhecido no meio vira pedido separado', () => {
    expect(pedidos('abre o YouTube e o Discord')).toEqual(['abrir_site youtube', 'abrir_programa Discord']);
    expect(pedidos('abre o OBS, o Discord e o YouTube')).toEqual(['abrir_programa OBS', 'abrir_programa Discord', 'abrir_site youtube']);
    expect(pedidos('abre o OBS e o Discord')).toEqual(['abrir_programa OBS e o Discord']);
    expect(pedidos('abre o YouTube e música')).toEqual(['abrir_programa YouTube e música']);
    expect(pedidos('abre o youtube')).toEqual(['abrir_site youtube']);
  });
});
