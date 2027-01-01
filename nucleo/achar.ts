/** Um texto sem acento e sem maiúscula, com o lugar de cada letra no texto de antes. */
export function semEnfeite(texto: string): { texto: string; onde: number[] } {
  let saida = '';
  const onde: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    // Quase tudo é letra comum, e uma conversa longa tem centenas de milhares delas.
    const base = c < '\u0080' ? c.toLowerCase() : c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const b of /\s/.test(base) ? ' ' : base) { saida += b; onde.push(i); }
  }
  return { texto: saida, onde };
}

/** Onde o termo aparece, sem um achado por cima do outro. Os dois já sem enfeite. */
export function achar(texto: string, termo: string, max = 1000): number[] {
  const r: number[] = [];
  if (!termo.trim()) return r;
  for (let i = texto.indexOf(termo); i >= 0 && r.length < max; i = texto.indexOf(termo, i + termo.length)) r.push(i);
  return r;
}
