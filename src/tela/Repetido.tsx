import { enviar, useEstado } from '../estado';
import { falarRepetido } from '../../nucleo/repete';
import { Icone } from './Icones';

/** O mesmo pedido em dias diferentes. Diz o que vai ser criado antes do clique, e fechar vale como "não quero". */
export function FaixaDoRepetido() {
  const r = useEstado((s) => s.retrato?.repetido);
  const noMeio = useEstado((s) => s.chamada !== null || s.resumoDaChamada !== null);
  if (!r || noMeio) return null;
  const responder = (criar: boolean) => () => enviar({ tipo: 'repetido', codigo: r.codigo, criar });
  return (
    <div className="sem-censura versao-nova repetido" role="status">
      <span><b>Percebi que você repete um pedido</b>{falarRepetido(r)}</span>
      <div><button className="principal" onClick={responder(true)}>Criar rotina</button><button onClick={responder(false)}>Não quero</button><button className="so-icone" aria-label="Fechar e não sugerir de novo" title="Fechar e não sugerir de novo" onClick={responder(false)}><Icone n="fechar" /></button></div>
    </div>
  );
}
