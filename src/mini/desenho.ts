import type { EstadoNucleo } from '../../nucleo/tipos';

/** Quanto o contorno mexe, a velocidade, o brilho e os anéis de cada estado. */
const JEITOS: Readonly<Record<EstadoNucleo, { onda: number; ritmo: number; brilho: number; aneis: number }>> = {
  dormindo: { onda: 0.015, ritmo: 0, brilho: 0.55, aneis: 1 },
  ouvindo: { onda: 0.05, ritmo: 1.6, brilho: 0.95, aneis: 2 },
  pensando: { onda: 0.03, ritmo: 2.4, brilho: 0.8, aneis: 3 },
  trabalhando: { onda: 0.03, ritmo: 3, brilho: 0.9, aneis: 3 },
  falando: { onda: 0.09, ritmo: 3.4, brilho: 1, aneis: 2 },
  erro: { onda: 0.02, ritmo: 1, brilho: 0.8, aneis: 1 },
};
const TAU = Math.PI * 2;

/** Em espera nada se mexe, então um desenho basta. */
export const parado = (e: EstadoNucleo): boolean => JEITOS[e].ritmo === 0;

/** Um quadro do núcleo em 2D: disco, contorno que ondula e anéis abertos. `t` em segundos. */
export function desenhar(c: CanvasRenderingContext2D, lado: number, estado: EstadoNucleo, cor: string, t: number): void {
  const j = JEITOS[estado];
  const tom = estado === 'erro' ? '#ff6b5e' : cor;
  const meio = lado / 2;
  const raio = lado * 0.27 * (1 + (estado === 'falando' ? 0.05 * Math.sin(t * 9) * Math.sin(t * 2.3) : 0));
  c.clearRect(0, 0, lado, lado);
  c.globalAlpha = 1;
  // Um fundo escuro faz ele aparecer também em cima de uma janela branca.
  c.fillStyle = 'rgb(8 12 10 / .82)';
  c.beginPath(); c.arc(meio, meio, lado * 0.47, 0, TAU); c.fill();

  c.beginPath();
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * TAU;
    const r = raio * (1 + j.onda * (Math.sin(a * 3 + t * j.ritmo) + 0.6 * Math.sin(a * 5 - t * j.ritmo * 1.4)));
    c.lineTo(meio + Math.cos(a) * r, meio + Math.sin(a) * r);
  }
  c.closePath();
  const g = c.createRadialGradient(meio - raio * 0.3, meio - raio * 0.35, raio * 0.1, meio, meio, raio * 1.15);
  g.addColorStop(0, tom); g.addColorStop(1, 'rgb(8 12 10 / .9)');
  c.globalAlpha = j.brilho * 0.75; c.fillStyle = g; c.fill();
  c.globalAlpha = j.brilho; c.strokeStyle = tom; c.lineWidth = lado * 0.014; c.stroke();

  for (let k = 0; k < j.aneis; k++) {
    const de = k * 2.1 + t * j.ritmo * (k % 2 ? -0.5 : 0.4);
    c.globalAlpha = j.brilho * (0.7 - k * 0.15);
    c.lineWidth = lado * 0.01;
    c.beginPath(); c.arc(meio, meio, lado * (0.35 + k * 0.045), de, de + (estado === 'pensando' || estado === 'trabalhando' ? 1.7 : 4.4)); c.stroke();
  }
  c.globalAlpha = 1;
}
