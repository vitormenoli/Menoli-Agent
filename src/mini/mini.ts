import '@fontsource-variable/space-grotesk';
import './mini.css';
import { MINI_VAZIA, type EstadoMini } from '../../nucleo/mini';
import { desenhar, parado } from './desenho';

const LADO = 110;
/** Sem precisar de mais: 30 quadros por segundo. */
const QUADRO_MS = 1000 / 30;
const FRASE_MS = 7000;

const pegar = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const [mini, tela, mic, faixa, frase, parar] = [pegar('mini'), pegar<HTMLCanvasElement>('nucleo'), pegar('mic'), pegar('faixa'), pegar('frase'), pegar<HTMLButtonElement>('parar')];
const ponte = window.menoliMini;
const c = tela.getContext('2d')!;
const calmo = matchMedia('(prefers-reduced-motion: reduce)');

let e: EstadoMini = MINI_VAZIA;
let volta: ReturnType<typeof setTimeout> | null = null;
let some: ReturnType<typeof setTimeout> | undefined;

function quadro(): void {
  volta = null;
  const escala = devicePixelRatio || 1;
  const pontos = Math.round(LADO * escala);
  if (tela.width !== pontos) tela.width = tela.height = pontos;
  c.setTransform(escala, 0, 0, escala, 0, 0);
  desenhar(c, LADO, e.estado, e.cor, calmo.matches ? 0 : performance.now() / 1000);
  // Em espera, escondida ou com movimento reduzido, para de verdade: nenhum relógio fica rodando.
  if (!parado(e.estado) && !document.hidden && !calmo.matches) volta = setTimeout(quadro, QUADRO_MS);
}
function animar(): void { if (volta) clearTimeout(volta); quadro(); }

function mostrar(novo: EstadoMini): void {
  const antes = e;
  e = novo;
  mini.style.setProperty('--cor', e.cor);
  mic.hidden = e.microfone === 'fechado';
  mic.classList.toggle('mutado', e.microfone === 'mutado');
  mic.title = e.microfone === 'mutado' ? 'Microfone mutado' : 'Microfone aberto';
  const texto = e.ditado ? e.ditado.aviso || (e.ditado.programa ? `Ditando em ${e.ditado.programa}` : 'Ditando: clique onde quer escrever') : e.frase;
  if (frase.textContent !== texto) frase.textContent = texto;
  faixa.classList.toggle('tem', texto !== '');
  faixa.classList.toggle('ditando', e.ditado !== null);
  parar.hidden = e.ditado === null;
  if (e.frase !== antes.frase && e.frase) {
    faixa.classList.add('agora');
    clearTimeout(some);
    some = setTimeout(() => faixa.classList.remove('agora'), FRASE_MS);
  }
  if (e.estado !== antes.estado || e.cor !== antes.cor || !volta) animar();
}

ponte?.aoMudar((m) => mostrar(m as EstadoMini));
document.addEventListener('visibilitychange', animar);
calmo.addEventListener('change', animar);
animar();

parar.addEventListener('click', () => ponte?.pararDitado());
mini.addEventListener('dblclick', (ev) => { if (ev.target !== parar) ponte?.voltar(); });

// Arrastar pela área do Electron engoliria o clique duplo e o passar do mouse.
let pegou: { x: number; y: number; andou: boolean } | null = null;
mini.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || ev.target === parar) return;
  pegou = { x: ev.screenX, y: ev.screenY, andou: false };
  mini.setPointerCapture(ev.pointerId);
});
mini.addEventListener('pointermove', (ev) => {
  if (!pegou) return;
  if (!pegou.andou) {
    // Um clique que treme não é arrastar.
    if (Math.hypot(ev.screenX - pegou.x, ev.screenY - pegou.y) < 4) return;
    pegou.andou = true;
    mini.classList.add('pega');
    ponte?.arrastar('comeca');
  }
  ponte?.arrastar('move');
});
const soltar = () => { if (pegou?.andou) ponte?.arrastar('fim'); pegou = null; mini.classList.remove('pega'); };
mini.addEventListener('pointerup', soltar);
mini.addEventListener('pointercancel', soltar);
