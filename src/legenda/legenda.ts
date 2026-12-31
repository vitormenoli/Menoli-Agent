import '@fontsource-variable/space-grotesk';
import './legenda.css';
import './janela.css';
import type { EstadoDaFaixa } from '../../nucleo/legenda';

const raiz = document.getElementById('legenda')!;
const original = raiz.querySelector<HTMLElement>('.original')!;
const falas = raiz.querySelector<HTMLElement>('.falas')!;

/** Só troca o que mudou, para a linha que já foi lida não pular. */
function escrever(linhas: string[]): void {
  while (falas.children.length > linhas.length) falas.firstElementChild!.remove();
  while (falas.children.length < linhas.length) falas.append(document.createElement('p'));
  linhas.forEach((t, i) => { const p = falas.children[i]!; if (p.textContent !== t) p.textContent = t; });
}

window.menoliLegenda?.aoMudar((e: EstadoDaFaixa & { escala: number }) => {
  escrever([...e.falas, ...(e.parcial ? [e.parcial] : [])]);
  original.textContent = e.original;
  raiz.hidden = !falas.children.length && !e.original;
  raiz.style.setProperty('--escala', String(e.escala));
  document.body.classList.toggle('cima', e.lugar === 'cima');
});
