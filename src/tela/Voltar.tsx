import { enviar, useEstado } from '../estado';

/** Desfaz tudo que um pedido mudou. Some quando não há mais nada para voltar. */
export function Voltar({ id }: { id: string }) {
  const quantas = useEstado((s) => s.retrato?.atividades.filter((a) => a.pedido === id && a.podeDesfazer).length ?? 0);
  if (!quantas) return null;
  return <button className="voltar" title={quantas > 1 ? `Volta as ${quantas} coisas que este pedido mudou` : 'Volta o que este pedido mudou'} onClick={() => enviar({ tipo: 'desfazer', id })}>{quantas > 1 ? 'Desfazer tudo' : 'Desfazer'}</button>;
}
