/** O Windows deixa ouvir o que o PC toca. No navegador e nos outros sistemas, só dá para usar o microfone. */
export const temSomDoPc = (): boolean => __DEMO__ || typeof window.menoliApp?.somDoPc === 'function';

/** Precisa de um clique, que vale por poucos segundos. Falha quando o sistema não entrega o som. */
export async function abrirSomDoPc(): Promise<MediaStream> {
  if (!(await window.menoliApp?.somDoPc?.())) throw new Error('sem som do PC');
  const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  // A imagem só veio porque o pedido exige. Para de chegar já.
  for (const v of fluxo.getVideoTracks()) { v.stop(); fluxo.removeTrack(v); }
  if (!fluxo.getAudioTracks().length) throw new Error('sem som do PC');
  return fluxo;
}

export function em16Bits(bloco: Float32Array): ArrayBuffer {
  const pcm = new Int16Array(bloco.length);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, bloco[i]!)) * 0x7fff;
  return pcm.buffer;
}
