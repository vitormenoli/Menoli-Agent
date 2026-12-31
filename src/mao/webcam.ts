/** Câmeras que são outro programa. Entram na volta por último, para quem usa a câmera virtual do OBS. */
const VIRTUAL = /virtual|obs|droidcam|snap ?camera|manycam|ndi/i;

export const motivo = (e: unknown): string => {
  const nome = e instanceof DOMException ? e.name : '';
  if (nome === 'NotAllowedError') return 'O Windows não deixou usar a câmera. Libere em Configurações do Windows, Privacidade e segurança, Câmera.';
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') return 'Não achei nenhuma câmera neste PC.';
  if (nome === 'NotReadableError' || nome === 'AbortError') return 'A câmera está em uso por outro programa. Se for o OBS, ligue a câmera virtual dele e diga "usa a outra câmera".';
  return 'Não consegui abrir a câmera.';
};

/** A primeira que abrir. Quem pediu "a outra câmera" recebe aquela, ou o motivo de ela não abrir. */
export async function abrirCamera(qual: number, tamanho: { width: number; height: number }, quadros = 30): Promise<MediaStream> {
  const abrir = (deviceId?: string): Promise<MediaStream> => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: tamanho.width }, height: { ideal: tamanho.height }, frameRate: { ideal: quadros }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
  const listar = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
  let todas = await listar();
  if (!todas.length) {
    // Sem nenhuma aberta, a lista pode vir sem nome. Com a de sempre aberta, ela aparece inteira.
    const deSempre = await abrir();
    todas = await listar();
    if (!todas.length || (qual === 0 && !VIRTUAL.test(deSempre.getVideoTracks()[0]!.label))) return deSempre;
    deSempre.getTracks().forEach((t) => t.stop());
  }
  const reais = todas.filter((d) => !VIRTUAL.test(d.label));
  const volta = [...reais, ...todas.filter((d) => VIRTUAL.test(d.label))];
  const tentar = qual % Math.max(1, volta.length) !== 0 ? [volta[qual % volta.length]!] : reais.length ? reais : volta;
  let erro: unknown;
  for (const d of tentar) try { return await abrir(d.deviceId); } catch (e) { erro ??= e; }
  throw erro;
}
