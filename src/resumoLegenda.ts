import type { EstadoDaFaixa } from '../nucleo/legenda';
import { useEstado } from './estado';

/** Conta para o aplicativo o que a faixa da legenda deve mostrar, só quando muda. Nulo fecha a faixa. */
export function contarParaLegenda(contar: (e: EstadoDaFaixa | null) => void): void {
  let antes = 'null';
  useEstado.subscribe((s) => {
    const c = s.retrato?.config.legenda;
    const agora = c && s.ligado === 'sim' && s.retrato?.legenda.etapa === 'ligada' ? { ...s.textoDaLegenda, tamanho: c.tamanho, lugar: c.lugar, monitor: c.monitor } : null;
    const texto = JSON.stringify(agora);
    if (texto === antes) return;
    antes = texto;
    contar(agora);
  });
}
