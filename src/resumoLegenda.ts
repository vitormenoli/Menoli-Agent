import type { EstadoDaFaixa } from '../nucleo/legenda';
import { perguntaNaTela } from '../nucleo/live';
import { useEstado } from './estado';

/** Conta para o aplicativo o que a faixa por cima dos programas deve mostrar, só quando muda: a legenda ou, sem ela, a pergunta da live. Nulo fecha a faixa. */
export function contarParaLegenda(contar: (e: EstadoDaFaixa | null) => void): void {
  let antes = 'null';
  useEstado.subscribe((s) => {
    const c = s.retrato?.config.legenda;
    const jeito = c && { tamanho: c.tamanho, lugar: c.lugar, monitor: c.monitor }, pergunta = s.retrato?.config.live.naTela ? perguntaNaTela(s.retrato.live?.live ?? null) : null;
    const agora = !jeito || s.ligado !== 'sim' ? null : s.retrato?.legenda.etapa === 'ligada' ? { ...s.textoDaLegenda, ...jeito } : pergunta && { ...pergunta, ...jeito, daLive: true as const };
    const texto = JSON.stringify(agora);
    if (texto === antes) return;
    antes = texto;
    contar(agora);
  });
}
