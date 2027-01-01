/** Lê o AVI que o Estúdio recebe do programa de vídeo: cada quadro é um JPEG, e o som, quando existe, vem sem compressão. */
export interface Avi { largura: number; altura: number; fps: number; /** Um JPEG por quadro. */ quadros: Uint8Array[]; som: { canais: number; taxa: number; /** 16 bits, com os canais intercalados. */ pcm: Int16Array<ArrayBuffer> } | null }

const MAX_QUADROS = 5000;
/** Nulo quando não é um AVI assim, ou quando falta um pedaço. */
export function lerAvi(b: Uint8Array): Avi | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const nome = (o: number): string => String.fromCharCode(...b.subarray(o, o + 4));
  if (b.length < 12 || nome(0) !== 'RIFF' || nome(8) !== 'AVI ') return null;
  const quadros: Uint8Array[] = [], sons: Uint8Array[] = [];
  let largura = 0, altura = 0, fps = 0, canais = 0, taxa = 0, bits = 0, tipo = '', inteiro = true;
  const andar = (de: number, ate: number): void => {
    for (let o = de; o + 8 <= ate;) {
      const id = nome(o), n = v.getUint32(o + 4, true), dado = o + 8, fim = dado + n;
      if (fim > ate) { inteiro = false; return; }
      if (id === 'LIST') { if (n >= 4 && /^(?:hdrl|strl|movi|rec )$/.test(nome(dado))) andar(dado + 4, fim); }
      else if (id === 'strh' && n >= 28) { tipo = nome(dado); if (tipo === 'vids') { const escala = v.getUint32(dado + 20, true); fps = escala ? v.getUint32(dado + 24, true) / escala : 0; } }
      else if (id === 'strf' && tipo === 'vids' && n >= 12) { largura = v.getInt32(dado + 4, true); altura = Math.abs(v.getInt32(dado + 8, true)); }
      else if (id === 'strf' && tipo === 'auds' && n >= 16) { if (v.getUint16(dado, true) === 1) { canais = v.getUint16(dado + 2, true); taxa = v.getUint32(dado + 4, true); bits = v.getUint16(dado + 14, true); } }
      else if (/^\d\dd[cb]$/.test(id)) { if (n && quadros.length < MAX_QUADROS) quadros.push(b.subarray(dado, fim)); }
      else if (/^\d\dwb$/.test(id)) sons.push(b.subarray(dado, fim));
      o = fim + (n % 2);
    }
  };
  andar(12, Math.min(b.length, 8 + v.getUint32(4, true)));
  if (!inteiro || !quadros.length || !(largura > 0 && altura > 0 && largura <= 8192 && altura <= 8192) || !(fps >= 1 && fps <= 120) || quadros.some((q) => q[0] !== 0xff || q[1] !== 0xd8)) return null;
  const total = sons.reduce((s, x) => s + x.length, 0);
  if (bits !== 16 || !(canais === 1 || canais === 2) || taxa < 8000 || taxa > 192_000 || total < canais * 2) return { largura, altura, fps, quadros, som: null };
  const pcm = new Uint8Array(total - (total % (canais * 2)));
  let onde = 0;
  for (const s of sons) { const parte = s.subarray(0, pcm.length - onde); pcm.set(parte, onde); onde += parte.length; }
  return { largura, altura, fps, quadros, som: { canais, taxa, pcm: new Int16Array(pcm.buffer) } };
}
