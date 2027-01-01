import { interpretarAcompanhar } from '../nucleo/andamento';
import { pedidoDeControle } from '../nucleo/navegador';
import { enviar, useEstado } from './estado';

/** "Deixa comigo", "pode continuar" e "mostra o que você está fazendo", com ele no meio de um trabalho. Nenhum deles para o pedido. */
export function semParar(texto: string): boolean {
  const { retrato } = useEstado.getState(), n = retrato?.navegador;
  const mostrar = (acompanhar: 'tarefas' | 'navegador') => useEstado.setState({ acompanhar, previa: null, janela: 'nenhuma' });
  if (n?.usando) {
    const quer = pedidoDeControle(texto);
    if (quer === 'assumir' && !n.assumido && !n.vez) { enviar({ tipo: 'navegador', fazer: 'assumir' }); mostrar('navegador'); return true; }
    if (quer === 'devolver' && n.assumido) { enviar({ tipo: 'navegador', fazer: 'devolver' }); return true; }
  }
  const ver = interpretarAcompanhar(texto, retrato?.config.nome);
  if (ver) mostrar(ver.args.ver);
  return ver !== null;
}
