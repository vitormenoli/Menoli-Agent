import { provedorPorId } from '../../nucleo/provedores/catalogo';
import { ProvedorCompativel } from '../../nucleo/provedores/compativel';
import { ErroProvedor, type Provedor } from '../../nucleo/provedores/tipos';
import type { CerebroAgente, Config } from '../../nucleo/tipos';
import type { Cofre } from '../cofre';
import { ProvedorAgente } from './agentes';
import { ProvedorAnthropic } from './anthropic';

export function criarProvedor(id: string, config: Readonly<Config>, cofre: Cofre): Provedor {
  const item = provedorPorId(id);
  if (!item) throw new ErroProvedor('config', 'Provedor desconhecido.');
  const escolha = config.provedores[id];
  const modelo = escolha?.modelo ?? '';
  if (item.grupo === 'agente') return new ProvedorAgente(id as CerebroAgente, modelo);
  const url = escolha?.url || item.url;
  const chave = cofre.obter(id, url);
  if (item.chave === 'obrigatoria' && !chave) throw new ErroProvedor('chave', `Falta a chave de ${item.nome}. Coloque nas configurações.`);
  if (item.tipo === 'anthropic') return new ProvedorAnthropic(chave!, modelo);
  if (!url) throw new ErroProvedor('config', `Falta o endereço de ${item.nome} nas configurações.`);
  return new ProvedorCompativel({ id, url, modelo, ...(chave ? { chave } : {}) });
}
