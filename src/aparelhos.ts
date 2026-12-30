import { enviar, useEstado } from './estado';

/** Conta para o servidor quais microfones existem, para "usa o microfone tal" funcionar por voz. */
export function contarAparelhos(): void {
  let antes = '';
  let pequeno = false;
  const contar = async () => {
    const todos = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
    const microfones = todos.filter((x) => x.kind === 'audioinput' && x.label && !/^(?:default|communications)$/.test(x.deviceId)).map((x) => ({ id: x.deviceId, nome: x.label.replace(/\s*\([\da-f]{4}:[\da-f]{4}\)$/i, '') }));
    enviar({ tipo: 'aparelhos', microfones, iniciaSozinho: await window.menoliApp?.comoInicia() ?? null, noAplicativo: Boolean(window.menoliApp), pequeno });
  };
  navigator.mediaDevices?.addEventListener('devicechange', () => void contar());
  window.menoliApp?.aoMudarMini?.((sim) => { pequeno = sim; void contar(); });
  window.menoliApp?.aoMudarInicio(() => void contar());
  useEstado.subscribe((s) => {
    // Os nomes só aparecem depois que o microfone é liberado, e uma conexão nova começa do zero.
    const agora = `${s.ligado}|${s.atento}`;
    if (agora === antes) return;
    antes = agora;
    if (s.ligado === 'sim') void contar();
  });
}
