import { dosCabecalhos, type Limite } from '../limites';
import type { Config } from '../tipos';
import { ProvedorAnthropic } from './anthropic';
import { provedorPorId } from './catalogo';
import { ProvedorCompativel } from './compativel';
import { ProvedorOllama } from './ollama';
import { ErroProvedor, type Provedor } from './tipos';

export interface OpcoesDaApi {
  /** A chave guardada para este provedor, neste endereço. */
  chave(id: string, url: string): string | undefined;
  aoLimite?(l: Limite[]): void;
  /** No celular, quem fala com a internet é o aplicativo, e não a página. */
  buscar?: typeof fetch;
}

/** Os cérebros que respondem por um endereço: nuvem, roteador e modelo local. */
export function criarDaApi(id: string, config: Readonly<Config>, o: OpcoesDaApi): Provedor {
  const item = provedorPorId(id);
  if (!item || item.grupo === 'agente') throw new ErroProvedor('config', 'Provedor desconhecido.');
  const escolha = config.provedores[id];
  const modelo = escolha?.modelo ?? '';
  const url = escolha?.url || item.url;
  const aoResponder = (ler: (nome: string) => string | null) => o.aoLimite?.(dosCabecalhos(id, ler, Date.now()));
  const chave = o.chave(id, url);
  const buscar = o.buscar ? { buscar: o.buscar } : {};
  if (item.chave === 'obrigatoria' && !chave) throw new ErroProvedor('chave', `Falta a chave de ${item.nome}. Coloque nas configurações.`);
  if (item.tipo === 'anthropic') return new ProvedorAnthropic(chave!, modelo, undefined, aoResponder, o.buscar);
  if (!url) throw new ErroProvedor('config', `Falta o endereço de ${item.nome} nas configurações.`);
  if (id === 'ollama') return new ProvedorOllama({ url, modelo, ...buscar, ...(chave ? { chave } : {}) });
  return new ProvedorCompativel({ id, url, modelo, ...buscar, ...(item.grupo === 'local' ? {} : { aoResponder }), ...(chave ? { chave } : {}) });
}
