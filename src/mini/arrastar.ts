/** Leva a janelinha com o mouse. Arrastar pela área do Electron engoliria o clique duplo e o passar do mouse. */
export function arrastavel(alvo: HTMLElement, contar: (fase: 'comeca' | 'move' | 'fim') => void): void {
  let pegou: { x: number; y: number; andou: boolean } | null = null;
  alvo.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || ev.target instanceof HTMLButtonElement) return;
    pegou = { x: ev.screenX, y: ev.screenY, andou: false };
    alvo.setPointerCapture(ev.pointerId);
  });
  alvo.addEventListener('pointermove', (ev) => {
    if (!pegou) return;
    if (!pegou.andou) {
      // Um clique que treme não é arrastar.
      if (Math.hypot(ev.screenX - pegou.x, ev.screenY - pegou.y) < 4) return;
      pegou.andou = true;
      alvo.classList.add('pega');
      contar('comeca');
    }
    contar('move');
  });
  const soltar = () => { if (pegou?.andou) contar('fim'); pegou = null; alvo.classList.remove('pega'); };
  alvo.addEventListener('pointerup', soltar);
  alvo.addEventListener('pointercancel', soltar);
}
