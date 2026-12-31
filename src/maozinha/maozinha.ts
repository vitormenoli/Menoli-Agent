import '@fontsource-variable/space-grotesk';
import './maozinha.css';
import type { Jeito } from '../../nucleo/usarTela';

/** O mesmo arquivo desenha as duas janelinhas: a mãozinha que anda e a faixa com o botão de parar. */
export type ParaAMaozinha = { tipo: 'jeito'; jeito: Jeito; texto?: string } | { tipo: 'lado'; esquerda: boolean } | { tipo: 'faixa'; nome: string; esc: boolean };

const mao = document.getElementById('mao')!;
const faixa = document.getElementById('faixa')!;
const texto = document.getElementById('texto')!;
const naFaixa = location.hash === '#faixa';
(naFaixa ? faixa : mao).hidden = false;

// O núcleo do Menoli em miniatura: pontos de luz em espiral, como na tela grande.
const pontos = document.getElementById('pontos')!;
for (let i = 0; i < 34; i++) {
  const [r, a] = [Math.sqrt((i + 0.5) / 34) * 13.5, i * 2.39996];
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [k, v] of Object.entries({ cx: 42 + r * Math.cos(a), cy: 54 + r * Math.sin(a), r: 1.55 - r / 26 })) c.setAttribute(k, v.toFixed(2));
  pontos.append(c);
}

document.getElementById('parar')!.addEventListener('click', () => window.menoliMaozinha?.parar());

window.menoliMaozinha?.aoMudar((m: ParaAMaozinha) => {
  if (m.tipo === 'faixa') {
    document.getElementById('quem')!.textContent = m.nome;
    faixa.classList.toggle('sem-esc', !m.esc);
  } else if (m.tipo === 'lado') mao.classList.toggle('esquerda', m.esquerda);
  else {
    const esquerda = mao.classList.contains('esquerda');
    mao.className = '';
    // Dois toques seguidos precisam animar de novo.
    void mao.offsetWidth;
    mao.className = `${m.jeito}${esquerda ? ' esquerda' : ''}`;
    if (m.texto !== undefined) texto.textContent = m.texto;
  }
});
