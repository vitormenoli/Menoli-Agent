import { enviar } from './estado';
import { aoReceber } from './ligacao';

/** Testa uma página que a IA acabou de escrever, em um quadro preso e invisível, antes de ela ir para a tela. O que o quadro diz é só lido. */
export function provarPaginas(): void {
  const abertas = new Map<string, () => void>();
  aoReceber((m) => {
    if (m.tipo !== 'provar_pagina') return;
    abertas.get(m.id)?.();
    if (m.acabou) return;
    const quadro = document.createElement('iframe');
    const ouvir = (e: MessageEvent): void => {
      const x = e.data as { de?: unknown; tipo?: unknown; texto?: unknown } | null;
      if (e.source !== quadro.contentWindow || x?.de !== 'previa' || x.tipo !== 'prova' || typeof x.texto !== 'string') return;
      let defeitos: unknown;
      try { defeitos = JSON.parse(x.texto.slice(0, 4000)); } catch { return; }
      fechar();
      enviar({ tipo: 'prova_da_pagina', id: m.id, defeitos: Array.isArray(defeitos) ? defeitos.filter((d): d is string => typeof d === 'string') : [] });
    };
    const fechar = (): void => { window.removeEventListener('message', ouvir); quadro.remove(); abertas.delete(m.id); };
    abertas.set(m.id, fechar);
    window.addEventListener('message', ouvir);
    quadro.setAttribute('sandbox', 'allow-scripts allow-forms');
    quadro.setAttribute('aria-hidden', 'true');
    quadro.referrerPolicy = 'no-referrer';
    // Uma página que pede o foco ao abrir levaria junto o que a pessoa está digitando.
    quadro.inert = true;
    // Fora da tela, ou sem tamanho, o navegador para a animação da página, e um cronômetro certo pareceria parado.
    quadro.style.cssText = 'position:fixed;left:0;top:0;width:420px;height:640px;max-width:100vw;max-height:100vh;opacity:0;pointer-events:none;border:0;z-index:-1';
    quadro.src = `/previa/${m.id}/prova.html`;
    document.body.append(quadro);
  });
}
