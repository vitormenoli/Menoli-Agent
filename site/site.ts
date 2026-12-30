import type { EstadoNucleo } from '../nucleo/tipos';
import type { Cena } from '../src/cena/Cena';
import { nivel } from '../src/voz/audio';

/** O botão principal já aponta para o sistema de quem está lendo. No celular, só leva até a lista. */
const agente = navigator.userAgent;
const sistema = /Android|iPhone|iPad|Mobile/i.test(agente) || (/Mac/.test(agente) && navigator.maxTouchPoints > 1) ? null : /Windows/.test(agente) ? 'windows' : /Mac/.test(agente) ? 'mac' : /Linux|X11/.test(agente) ? 'linux' : null;
const cartao = document.querySelector<HTMLElement>(`[data-sistema='${sistema}']`);
if (cartao) {
  document.documentElement.dataset.so = sistema!;
  cartao.classList.add('seu');
  // Leva até a lista, porque lá está como passar pelo aviso do sistema.
  document.getElementById('baixar-agora')!.textContent = cartao.querySelector('.botao')!.textContent;
}

let cena: Cena | null = null;
let daSecao: EstadoNucleo = 'dormindo';
let tocando: { botao: HTMLButtonElement; som: HTMLAudioElement } | null = null;
const mostrar = () => cena?.mostrar(tocando ? 'falando' : daSecao);

const palco = document.querySelector<HTMLElement>('.palco')!;
const ligarNucleo = async () => {
  try {
    const { Cena } = await import('../src/cena/Cena');
    cena = new Cena(palco);
    cena.configurar({ tema: 'verde', corpo: 'nucleo', forma: 'esfera', qualidade: innerWidth < 900 ? 'leve' : 'normal', tamanho: 1, brilho: 1 }, []);
    palco.classList.add('pronto');
    mostrar();
    // Fora da tela, o núcleo não gasta a placa de vídeo.
    new IntersectionObserver(([e]) => cena?.pausar(!e!.isIntersecting)).observe(palco);
  } catch { /* sem 3D, fica o brilho parado */ }
};
void ligarNucleo();

const olhar = new IntersectionObserver((itens) => {
  for (const i of itens) if (i.isIntersecting) { daSecao = (i.target as HTMLElement).dataset.estado as EstadoNucleo; mostrar(); }
}, { rootMargin: '-45% 0px -45% 0px' });
document.querySelectorAll('[data-estado]').forEach((s) => olhar.observe(s));

/** A voz toca e o núcleo pulsa com o volume dela, como no aplicativo. */
let ctx: AudioContext | null = null;
let medidor: AnalyserNode;
const parar = () => {
  if (!tocando) return;
  tocando.som.pause();
  tocando.botao.setAttribute('aria-pressed', 'false');
  tocando = null;
  nivel.fala = 0;
  mostrar();
};
const medir = () => {
  if (!tocando) return;
  const b = new Uint8Array(medidor.fftSize);
  medidor.getByteTimeDomainData(b);
  nivel.fala = Math.min(1, Math.sqrt(b.reduce((s, v) => s + ((v - 128) / 128) ** 2, 0) / b.length) * 4.5);
  requestAnimationFrame(medir);
};
for (const botao of document.querySelectorAll<HTMLButtonElement>('.tocar')) {
  botao.setAttribute('aria-pressed', 'false');
  botao.addEventListener('click', () => {
    const era = tocando?.botao === botao;
    parar();
    if (era) return;
    if (!ctx) { ctx = new AudioContext(); medidor = ctx.createAnalyser(); medidor.fftSize = 1024; medidor.connect(ctx.destination); }
    void ctx.resume();
    const som = new Audio(`./previas/${botao.dataset.voz}.mp3`);
    ctx.createMediaElementSource(som).connect(medidor);
    som.onended = parar;
    tocando = { botao, som };
    botao.setAttribute('aria-pressed', 'true');
    mostrar();
    som.play().then(medir, parar);
  });
}
