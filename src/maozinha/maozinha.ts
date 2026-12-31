import '@fontsource-variable/space-grotesk';
import './maozinha.css';
import type { EstadoNucleo } from '../../nucleo/tipos';
import type { Jeito } from '../../nucleo/usarTela';
import { pintorDe } from '../mini/personagem';

declare global { interface Window { /** No celular quem fala com esta página é o aplicativo, por esta função. */ maozinhaRecebe?: (m: ParaAMaozinha) => void } }

/** O mesmo arquivo desenha as duas janelinhas: a mãozinha que anda e a faixa com o botão de parar. */
export type ParaAMaozinha = { tipo: 'jeito'; jeito: Jeito; texto?: string } | { tipo: 'lado'; esquerda: boolean; /** Quanto o texto pode ocupar daquele lado, em pontos. */ cabe?: number } | { tipo: 'faixa'; nome: string; esc: boolean } | { tipo: 'corpo'; forma: string; pecas: string; cor: string };

const mao = document.getElementById('mao')!;
const faixa = document.getElementById('faixa')!;
const texto = document.getElementById('texto')!;
const naFaixa = location.hash === '#faixa';
(naFaixa ? faixa : mao).hidden = false;

// O personagem que a pessoa escolheu, o mesmo do modo mini, segurando a mão.
const LADO = 50;
const tela = document.getElementById('corpo') as HTMLCanvasElement;
const c = tela.getContext('2d')!;
const calmo = matchMedia('(prefers-reduced-motion: reduce)');
let pintor = pintorDe('esfera');
let estado: EstadoNucleo = 'pensando';
let volta: ReturnType<typeof setTimeout> | undefined;
let cor = '#77dd77';
function quadro(): void {
  clearTimeout(volta);
  const pontos = Math.round(LADO * (devicePixelRatio || 1));
  if (tela.width !== pontos) tela.width = tela.height = pontos;
  c.setTransform(pontos / LADO, 0, 0, pontos / LADO, 0, 0);
  const t = calmo.matches ? 1 : performance.now() / 1000;
  pintor.pintar(c, LADO, estado, cor, t);
  const falta = calmo.matches ? null : pintor.espera(estado, t);
  if (falta !== null) volta = setTimeout(quadro, falta * 1000);
}
if (!naFaixa) quadro();

document.getElementById('parar')!.addEventListener('click', () => window.menoliMaozinha?.parar());

function receber(m: ParaAMaozinha): void {
  if (m.tipo === 'faixa') {
    document.getElementById('quem')!.textContent = m.nome;
    faixa.classList.toggle('sem-esc', !m.esc);
  } else if (m.tipo === 'lado') {
    mao.classList.toggle('esquerda', m.esquerda);
    if (m.cabe) mao.style.setProperty('--cabe', `${m.cabe}px`);
  }
  else if (m.tipo === 'corpo') {
    pintor = pintorDe(m.forma, m.pecas);
    cor = m.cor;
    mao.style.setProperty('--cor', cor);
    if (!naFaixa) quadro();
  } else {
    const esquerda = mao.classList.contains('esquerda');
    mao.className = '';
    // Dois toques seguidos precisam animar de novo.
    void mao.offsetWidth;
    mao.className = `${m.jeito}${esquerda ? ' esquerda' : ''}`;
    if (m.texto !== undefined) texto.textContent = m.texto;
    estado = m.jeito === 'pensa' ? 'pensando' : m.jeito === 'espera' ? 'ouvindo' : 'trabalhando';
    if (!naFaixa) quadro();
  }
}
if (window.menoliMaozinha) window.menoliMaozinha.aoMudar(receber); else window.maozinhaRecebe = receber;
