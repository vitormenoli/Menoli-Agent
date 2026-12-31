import '@fontsource-variable/space-grotesk';
import './mini.css';
import { MINI_VAZIA, type EstadoMini } from '../../nucleo/mini';
import { nivelDoLimite, porCento } from '../../nucleo/limites';
import { tempoDaMarca } from '../../nucleo/gravacao';
import { pintorDe } from './personagem';

const LADO = 110;
const FRASE_MS = 7000;

const pegar = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const [mini, tela, mic, faixa, frase, parar] = [pegar('mini'), pegar<HTMLCanvasElement>('nucleo'), pegar('mic'), pegar('faixa'), pegar('frase'), pegar<HTMLButtonElement>('parar')];
const [pausar, terminar] = [pegar<HTMLButtonElement>('pausar'), pegar<HTMLButtonElement>('terminar')];
const ponte = window.menoliMini;
const c = tela.getContext('2d')!;
const calmo = matchMedia('(prefers-reduced-motion: reduce)');

let e: EstadoMini = MINI_VAZIA;
let pintor = pintorDe(e.forma, e.pecas);
let volta: ReturnType<typeof setTimeout> | null = null;
let some: ReturnType<typeof setTimeout> | undefined;
let relogio: ReturnType<typeof setInterval> | undefined;

function quadro(): void {
  volta = null;
  const escala = devicePixelRatio || 1;
  const pontos = Math.round(LADO * escala);
  if (tela.width !== pontos) tela.width = tela.height = pontos;
  c.setTransform(escala, 0, 0, escala, 0, 0);
  const t = calmo.matches ? 1 : performance.now() / 1000;
  pintor.pintar(c, LADO, e.estado, e.cor, t);
  // Escondida ou com movimento reduzido, para de verdade: nenhum relógio fica rodando. Em espera, no máximo pisca.
  const falta = document.hidden || calmo.matches ? null : pintor.espera(e.estado, t);
  if (falta !== null) volta = setTimeout(quadro, falta * 1000);
}
function animar(): void { if (volta) clearTimeout(volta); quadro(); }

/** O tempo anda sozinho aqui: a página só conta quando algo muda. */
function textoDaFaixa(): string {
  if (e.reuniao) return `${e.reuniao.desde ? 'Anotando' : 'Pausada'} ${tempoDaMarca(e.reuniao.tempo + (e.reuniao.desde ? Math.max(0, Date.now() - e.reuniao.desde) : 0))}`;
  return e.ditado ? e.ditado.aviso || (e.ditado.programa ? `Ditando em ${e.ditado.programa}` : 'Ditando: clique onde quer escrever') : e.frase;
}
const escrever = (texto: string) => { if (frase.textContent !== texto) frase.textContent = texto; };

/** Sessão no anel de fora e semana no de dentro. O número é o da sessão. */
function mostrarLimites(): void {
  const l = e.limites;
  const caixa = pegar('limites');
  caixa.hidden = !l || (l.sessao ?? l.semana) === null;
  if (!l || caixa.hidden) return;
  for (const [id, raio, v] of [['sessao', 16, l.sessao], ['semana', 12, l.semana]] as const) {
    const anel = pegar(id);
    const volta = 2 * Math.PI * raio;
    anel.setAttribute('stroke-dasharray', `${(v ?? 0) * volta} ${volta}`);
    anel.setAttribute('class', `cheio ${nivelDoLimite(v ?? 0)}`);
  }
  pegar('porcento').textContent = porCento(l.sessao ?? l.semana!);
  const texto = `Limites do ${l.nome}: ${[l.sessao === null ? '' : `sessão ${porCento(l.sessao)} usado`, l.semana === null ? '' : `semana ${porCento(l.semana)} usado`].filter(Boolean).join(', ')}`;
  caixa.title = texto;
  caixa.setAttribute('aria-label', texto);
}

function mostrar(novo: EstadoMini): void {
  const antes = e;
  e = novo;
  mini.style.setProperty('--cor', e.cor);
  mic.hidden = e.microfone === 'fechado';
  mic.classList.toggle('mutado', e.microfone === 'mutado');
  mic.title = e.microfone === 'mutado' ? 'Microfone mutado' : 'Microfone aberto';
  mostrarLimites();
  const texto = textoDaFaixa();
  escrever(texto);
  clearInterval(relogio);
  if (e.reuniao?.desde) relogio = setInterval(() => escrever(textoDaFaixa()), 1000);
  faixa.classList.toggle('tem', texto !== '');
  faixa.classList.toggle('ditando', e.ditado !== null || e.reuniao !== null);
  faixa.classList.toggle('reuniao', e.reuniao !== null);
  parar.hidden = e.ditado === null || e.reuniao !== null;
  pausar.hidden = terminar.hidden = e.reuniao === null;
  pausar.textContent = e.reuniao?.desde ? 'Pausar' : 'Continuar';
  if (e.frase !== antes.frase && e.frase) {
    faixa.classList.add('agora');
    clearTimeout(some);
    some = setTimeout(() => faixa.classList.remove('agora'), FRASE_MS);
  }
  const outroCorpo = e.forma !== antes.forma || e.pecas !== antes.pecas;
  if (outroCorpo) pintor = pintorDe(e.forma, e.pecas);
  if (outroCorpo || e.estado !== antes.estado || e.cor !== antes.cor || !volta) animar();
}

ponte?.aoMudar((m) => mostrar(m as EstadoMini));
document.addEventListener('visibilitychange', animar);
calmo.addEventListener('change', animar);
animar();

const botao = (alvo: EventTarget | null) => alvo instanceof HTMLButtonElement;
parar.addEventListener('click', () => ponte?.pararDitado());
pausar.addEventListener('click', () => ponte?.reuniao(e.reuniao?.desde ? 'pausar' : 'continuar'));
terminar.addEventListener('click', () => ponte?.reuniao('terminar'));
mini.addEventListener('dblclick', (ev) => { if (!botao(ev.target)) ponte?.voltar(); });

// Arrastar pela área do Electron engoliria o clique duplo e o passar do mouse.
let pegou: { x: number; y: number; andou: boolean } | null = null;
mini.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || botao(ev.target)) return;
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
