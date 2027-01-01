import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEstado } from '../estado';

const ONDE = '.legenda .resposta:not(.vazia), .conversa article.assistente';
interface Marcado { texto: string; x: number; y: number; dentro: Element }

/** O que está marcado, se for de uma resposta só. */
function marcado(): Marcado | null {
  const s = getSelection();
  if (!s?.rangeCount || s.isCollapsed) return null;
  const de = (n: Node | null): Element | null => (n instanceof Element ? n : n?.parentElement)?.closest(ONDE) ?? null;
  const resposta = de(s.anchorNode), texto = s.toString().trim();
  if (!resposta || !texto || resposta !== de(s.focusNode)) return null;
  const r = s.getRangeAt(0).getBoundingClientRect(), v = resposta.getBoundingClientRect();
  // Rolou para fora da vista: o botão ficaria solto na tela.
  if (r.bottom < v.top || r.top > v.bottom || r.bottom < 0 || r.top > innerHeight) return null;
  return { texto, x: r.left + r.width / 2, y: r.top, dentro: resposta.closest('dialog') ?? document.body };
}

/** O botão que aparece quando a pessoa marca um trecho de uma resposta. */
export function Citar() {
  const [m, setM] = useState<Marcado | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let espera = 0, apertado = false;
    const ver = () => { clearTimeout(espera); espera = window.setTimeout(() => setM(apertado ? null : marcado()), 120); };
    const apertou = (e: PointerEvent) => { if (e.target !== botao.current) apertado = true; };
    const soltou = () => { apertado = false; ver(); };
    document.addEventListener('selectionchange', ver);
    addEventListener('pointerdown', apertou, true); addEventListener('pointerup', soltou, true); addEventListener('pointercancel', soltou, true);
    addEventListener('scroll', ver, true); addEventListener('resize', ver);
    return () => {
      clearTimeout(espera);
      document.removeEventListener('selectionchange', ver);
      removeEventListener('pointerdown', apertou, true); removeEventListener('pointerup', soltou, true); removeEventListener('pointercancel', soltou, true);
      removeEventListener('scroll', ver, true); removeEventListener('resize', ver);
    };
  }, []);
  useLayoutEffect(() => {
    const b = botao.current;
    if (!m || !b) return;
    // Em cima de tudo, até de uma janela aberta, sem ser cortado por ela.
    if (!b.matches(':popover-open')) b.showPopover();
    const { width, height } = b.getBoundingClientRect();
    b.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, m.x - width / 2))}px`;
    b.style.top = `${m.y - height - 8 < 8 ? Math.min(innerHeight - height - 8, m.y + 28) : m.y - height - 8}px`;
  }, [m]);
  if (!m) return null;
  return createPortal(
    <button ref={botao} type="button" popover="manual" className="citar" title="Leva este trecho para o campo, e o seu próximo pedido é sobre ele"
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
      onClick={() => { useEstado.setState({ citado: m.texto, janela: 'nenhuma' }); getSelection()?.removeAllRanges(); setM(null); }}>Responder a isto</button>, m.dentro);
}
