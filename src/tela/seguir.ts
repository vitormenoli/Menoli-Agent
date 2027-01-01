import { useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';

/** Perto assim do fim, ela está acompanhando. */
const PERTO = 48;

/**
 * Acompanha um texto que cresce. Quem rola para cima para ler não é puxado de volta, e quem volta ao fim acompanha de novo.
 * `novo` muda quando começa outro assunto: aí a tela vai para o fim de qualquer jeito, a não ser que `segura` diga que a pessoa está lendo outra parte.
 */
export function useSeguir(caixa: RefObject<HTMLElement | null>, cresceu: unknown, novo: unknown, segura = false): { solta: RefObject<boolean>; aoRolar: (e: UIEvent<HTMLElement>) => void } {
  const solta = useRef(false), onde = useRef(0);
  useLayoutEffect(() => { if (!segura) solta.current = false; }, [novo]);
  useLayoutEffect(() => { const c = caixa.current; if (c && !solta.current) c.scrollTop = c.scrollHeight; }, [caixa, cresceu, novo]);
  // Uma janela só tem tamanho depois de aberta, e o tamanho também muda com a dela.
  useEffect(() => {
    const c = caixa.current;
    if (!c) return;
    const o = new ResizeObserver(() => { if (!solta.current) c.scrollTop = c.scrollHeight; });
    o.observe(c);
    return () => o.disconnect();
  }, [caixa, novo]);
  return { solta, aoRolar: ({ currentTarget: c }) => {
    // Só subir solta: o texto também se afasta do fim sozinho, quando cresce antes deste aviso chegar.
    if (c.scrollHeight - c.scrollTop - c.clientHeight <= PERTO) solta.current = false;
    else if (c.scrollTop < onde.current) solta.current = true;
    onde.current = c.scrollTop;
  } };
}
