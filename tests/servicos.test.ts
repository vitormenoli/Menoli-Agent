import { describe, expect, it, vi } from 'vitest';
import type { Agente } from '../nucleo/agentes';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import type { Contexto, Quando } from '../nucleo/ferramentas/registro';
import { ferramentasDeServico, type Servicos } from '../servidor/ferramentas/servicos';

const beto = { id: 'b', nome: 'Beto', faz: 'conserta código', grupos: ['arquivos'] } as unknown as Agente;
const montar = (agentes: Agente[]) => {
  const mandar = vi.fn(async () => ({ id: 's1' }));
  const deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { trabalhador: { ...d.config.trabalhador, pastas: ['/projeto'] } }); });
  const f = ferramentasDeServico({ mandar, cancelar: vi.fn() } as unknown as Servicos, () => agentes)[0]!;
  const pedir = async (pedido: string) => { await f.detalhe!({ pedido: 'x' }, deposito.ler().config, { pedido } as unknown as Quando); return f.executar({ pedido: 'x' }, { deposito, pedido } as unknown as Contexto); };
  return { mandar, pedir };
};

describe('serviço para o Claude Code ou o OpenCode', () => {
  it('a pessoa falou de um agente dela: não vai para outro', async () => {
    const m = montar([beto]);
    await expect(m.pedir('manda o Beto consertar o dobro.js')).rejects.toThrow(/Use chamar_agente com agente "Beto"/);
    expect(m.mandar).not.toHaveBeenCalled();
  });
  it.each([['manda o Claude Code arrumar o que o Beto fez', [beto]], ['pede pro open code ajudar o Beto', [beto]], ['conserta o dobro.js', [beto]], ['manda o Beto consertar', []]])('%s: vai', async (pedido, agentes) => {
    const m = montar(agentes);
    await m.pedir(pedido);
    expect(m.mandar).toHaveBeenCalledTimes(1);
  });
});
