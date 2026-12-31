import type { Limite } from '../../nucleo/limites';
import { provedorPorId } from '../../nucleo/provedores/catalogo';
import { criarDaApi } from '../../nucleo/provedores/criar';
import type { Provedor } from '../../nucleo/provedores/tipos';
import type { CerebroAgente, Config } from '../../nucleo/tipos';
import type { Cofre } from '../cofre';
import { ProvedorAgente } from './agentes';

export function criarProvedor(id: string, config: Readonly<Config>, cofre: Cofre, aoLimite?: (l: Limite[]) => void): Provedor {
  if (provedorPorId(id)?.grupo === 'agente') return new ProvedorAgente(id as CerebroAgente, config.provedores[id]?.modelo ?? '', aoLimite);
  return criarDaApi(id, config, { chave: (i, url) => cofre.obter(i, url), ...(aoLimite ? { aoLimite } : {}) });
}
