import fonte from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url';
import type { Bloco, Cena } from '../nucleo/filmagem';

/** Uma cor para cada pessoa da conversa. */
const CORES = ['#77dd77', '#6cb8ff', '#ffc65c', '#ff9ab0'];
export const corDe = (quem: number): string => CORES[quem % CORES.length]!;
export const LETRA: Readonly<Record<Cena['forma'], { tamanho: number; altura: number }>> = { em_pe: { tamanho: 108, altura: 0.64 }, deitada: { tamanho: 66, altura: 0.84 }, quadrada: { tamanho: 78, altura: 0.76 } };
export const fonteDe = (px: number): string => `700 ${px}px Menoli, 'Segoe UI', 'Helvetica Neue', sans-serif`;
/** Sem ela, entra a letra do sistema. */
export const carregarLetra = (): Promise<void> => new FontFace('Menoli', `url(${fonte})`, { weight: '300 700' }).load().then((f) => { (self as unknown as { fonts: FontFaceSet }).fonts.add(f); }).catch(() => undefined);

/** O que está escrito na tela agora, se houver alguma coisa. Os tempos vêm sempre para a frente. */
export function blocoDaVez(blocos: readonly Bloco[]): (t: number) => { atual: Bloco | undefined; visivel: Bloco | undefined } {
  let i = 0;
  return (t) => {
    while (i < blocos.length - 1 && blocos[i + 1]!.de <= t) i++;
    const atual = blocos[i];
    return { atual, visivel: atual && t >= atual.de - 0.001 && t < atual.ate ? atual : undefined };
  };
}

/** As palavras na tela, com a que está sendo dita em outra cor. `altura`: onde fica o meio delas, de 0 a 1. */
export function letreiro(c: OffscreenCanvasRenderingContext2D, { tamanho, altura }: { tamanho: number; altura: number }, pessoas: readonly string[] = []): (t: number, visivel: Bloco | undefined) => void {
  const { width: L, height: A } = c.canvas;
  /** Uma palavra comprida demais diminui o bloco inteiro dela. */
  const tamanhos = new Map<Bloco, number>();
  const tamanhoDe = (b: Bloco): number => {
    const tem = tamanhos.get(b);
    if (tem) return tem;
    c.font = fonteDe(tamanho);
    const maior = Math.max(...b.linhas.map((l) => c.measureText(l.map((p) => p.texto).join(' ')).width)), px = Math.floor(tamanho * Math.min(1, (L * 0.88) / maior));
    tamanhos.set(b, px);
    return px;
  };
  return (t, visivel) => {
    if (!visivel) return;
    const px = tamanhoDe(visivel), vao = px * 1.2, topo = A * altura - ((visivel.linhas.length - 1) * vao) / 2, entra = Math.min(1, (t - visivel.de) / 0.12);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = '#050706';
    const nome = pessoas[visivel.quem];
    if (nome) {
      const p = Math.round(px * 0.46);
      c.font = fonteDe(p);
      const largo = c.measureText(nome).width, y = topo - vao * 1.02;
      c.fillStyle = corDe(visivel.quem);
      c.beginPath();
      c.roundRect((L - largo) / 2 - p * 0.7, y - p * 0.82, largo + p * 1.4, p * 1.64, p * 0.82);
      c.fill();
      c.fillStyle = '#080b09';
      c.fillText(nome, (L - largo) / 2, y + p * 0.06);
    }
    c.font = fonteDe(px);
    c.lineWidth = px * 0.2;
    c.save();
    c.translate(L / 2, A * altura);
    c.scale(0.94 + 0.06 * entra, 0.94 + 0.06 * entra);
    c.translate(-L / 2, -A * altura);
    const espaco = c.measureText(' ').width, dita = visivel.linhas.flat().findLast((p) => t >= p.de - 0.03 && t < p.ate + 0.06);
    visivel.linhas.forEach((l, i) => {
      const larguras = l.map((p) => c.measureText(p.texto).width), y = topo + i * vao;
      let x = (L - larguras.reduce((n, w) => n + w, 0) - espaco * (l.length - 1)) / 2;
      const postas = l.map((p, j) => { const r = { p, x }; x += larguras[j]! + espaco; return r; });
      for (const { p, x: onde } of postas) c.strokeText(p.texto, onde, y);
      for (const { p, x: onde } of postas) { c.fillStyle = p === dita ? corDe(visivel.quem) : '#fff'; c.fillText(p.texto, onde, y); }
    });
    c.restore();
  };
}
