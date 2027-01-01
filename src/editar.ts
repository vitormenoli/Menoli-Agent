import { MAX_LADO, type Edicao, type Mudanca } from '../nucleo/edicao';
import { ErroMidia } from './imagem';

type Ponto = [x: number, y: number];
type Lousa = { t: OffscreenCanvas; c: OffscreenCanvasRenderingContext2D };

function lousa(largura: number, altura: number): Lousa {
  const t = new OffscreenCanvas(Math.max(1, Math.round(largura)), Math.max(1, Math.round(altura)));
  const c = t.getContext('2d');
  if (!c) throw new ErroMidia('Essa imagem é grande demais para eu editar.');
  c.imageSmoothingQuality = 'high';
  return { t, c };
}

const FILTROS = { brilho: 'brightness', contraste: 'contrast', saturacao: 'saturate', preto_e_branco: 'grayscale', sepia: 'sepia', inverter: 'invert' } as const;

/**
 * Troca o pedaço por meia dúzia de manchas. São poucas de propósito: com quadradinhos do tamanho das letras, daria para adivinhar o texto de volta.
 */
function borrar(l: Lousa, [x1, y1, x2, y2]: [number, number, number, number]): void {
  const [x, y, w, h] = [Math.floor(x1), Math.floor(y1), Math.max(1, Math.ceil(x2 - x1)), Math.max(1, Math.ceil(y2 - y1))];
  const passo = Math.max(w, h) / 6;
  const pouco = lousa(Math.max(1, Math.round(w / passo)), Math.max(1, Math.round(h / passo)));
  // Encolher aos poucos faz a média de tudo. De uma vez só, sobraria a cor de alguns pontos.
  let de: OffscreenCanvas = l.t;
  let corte: [number, number, number, number] = [x, y, w, h];
  while (corte[2] > pouco.t.width * 2 || corte[3] > pouco.t.height * 2) {
    const meio = lousa(Math.max(pouco.t.width, corte[2] / 2), Math.max(pouco.t.height, corte[3] / 2));
    meio.c.drawImage(de, ...corte, 0, 0, meio.t.width, meio.t.height);
    de = meio.t;
    corte = [0, 0, meio.t.width, meio.t.height];
  }
  pouco.c.drawImage(de, ...corte, 0, 0, pouco.t.width, pouco.t.height);
  l.c.clearRect(x, y, w, h);
  l.c.drawImage(pouco.t, x, y, w, h);
}

/** De 0, preto, a 255, branco: a média do pedaço. */
function clareza(l: Lousa, [x1, y1, x2, y2]: [number, number, number, number]): number {
  const p = lousa(8, 8);
  p.c.fillStyle = '#fff';
  p.c.fillRect(0, 0, 8, 8);
  p.c.drawImage(l.t, x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1), 0, 0, 8, 8);
  const { data } = p.c.getImageData(0, 0, 8, 8);
  let soma = 0;
  for (let i = 0; i < data.length; i += 4) soma += (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
  return soma / 64;
}

const escura = (cor: string): boolean => { const n = Number.parseInt(cor.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 140; };

/** Todo risco leva uma sombra da cor contrária por baixo, para aparecer em qualquer fundo. */
function riscar(c: OffscreenCanvasRenderingContext2D, cor: string, grossura: number, caminho: () => void): void {
  c.lineCap = c.lineJoin = 'round';
  for (const [estilo, largura] of [[escura(cor) ? '#ffffff99' : '#00000066', grossura * 1.6], [cor, grossura]] as const) {
    c.strokeStyle = estilo;
    c.lineWidth = largura;
    c.beginPath();
    caminho();
    c.stroke();
  }
}

function escrever({ t, c }: Lousa, m: Extract<Mudanca, { o: 'texto' }>, [x, y]: Ponto): void {
  const maior = Math.max(t.width, t.height);
  const cabe = t.width * 0.94;
  let letra = Math.max(12, Math.round(maior / { pequeno: 48, medio: 28, grande: 16 }[m.tamanho]));
  let linhas: string[] = [];
  for (;; letra = Math.floor(letra * 0.85)) {
    c.font = `700 ${letra}px "Segoe UI", system-ui, sans-serif`;
    linhas = [];
    for (const palavra of m.texto.split(/\s+/)) {
      const junto = linhas.length ? `${linhas.at(-1)!} ${palavra}` : palavra;
      if (linhas.length && c.measureText(junto).width <= cabe) linhas[linhas.length - 1] = junto; else linhas.push(palavra);
    }
    if (letra <= 12 || (linhas.every((l) => c.measureText(l).width <= cabe) && linhas.length * letra * 1.25 <= t.height)) break;
  }
  const largura = Math.max(...linhas.map((l) => c.measureText(l).width));
  const px = Math.max(letra * 0.2, Math.min(x, t.width - largura - letra * 0.2));
  const py = Math.max(0, Math.min(y, t.height - linhas.length * letra * 1.25));
  c.textBaseline = 'top';
  c.lineJoin = 'round';
  c.lineWidth = letra * 0.22;
  c.strokeStyle = escura(m.cor) ? '#fff' : '#000';
  c.fillStyle = m.cor;
  linhas.forEach((l, i) => { const onde = py + letra * (0.12 + i * 1.25); c.strokeText(l, px, onde); c.fillText(l, px, onde); });
}

/** Faz tudo em uma imagem nova. As posições vêm de 0 a 1, sempre na original, então cada corte ou giro também leva os pontos junto. */
export async function editarImagem(arquivo: Blob, { mudancas, formato, qualidade = 0.92 }: Edicao): Promise<Blob> {
  let foto: ImageBitmap;
  try { foto = await createImageBitmap(arquivo); } catch { throw new ErroMidia('Não consegui abrir essa imagem. Tente em PNG ou JPG.'); }
  const [L, A] = [foto.width, foto.height];
  let l = lousa(L, A);
  l.c.filter = mudancas.flatMap((m) => (m.o === 'filtro' ? [`${FILTROS[m.qual]}(${m.quanto})`] : [])).join(' ') || 'none';
  l.c.drawImage(foto, 0, 0);
  l.c.filter = 'none';
  foto.close();

  let levar = (p: Ponto): Ponto => p;
  /** Os dois cantos de uma área, já no lugar em que ela está agora. */
  const area = (c: readonly [number, number, number, number]): [number, number, number, number] => {
    const [a, b] = [levar([c[0] * L, c[1] * A]), levar([c[2] * L, c[3] * A])];
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  };
  // Antes de qualquer corte, para o que foi escondido nunca sobrar na beirada.
  for (const m of mudancas) {
    if (m.o === 'borrar') borrar(l, area(m.caixa));
    if (m.o === 'tapar') { const [x1, y1, x2, y2] = area(m.caixa); l.c.fillStyle = m.cor; l.c.fillRect(Math.floor(x1), Math.floor(y1), Math.ceil(x2) - Math.floor(x1), Math.ceil(y2) - Math.floor(y1)); }
  }
  const trocar = (largura: number, altura: number, desenhar: (c: OffscreenCanvasRenderingContext2D, antes: OffscreenCanvas) => void, mapa: (p: Ponto) => Ponto): void => {
    const nova = lousa(largura, altura);
    desenhar(nova.c, l.t);
    // O navegador só devolve a memória de uma tela grande quando ela encolhe.
    l.t.width = l.t.height = 0;
    l = nova;
    const antes = levar;
    levar = (p) => mapa(antes(p));
  };
  const cortar = (x1: number, y1: number, x2: number, y2: number): void => {
    const [x, y] = [Math.max(0, Math.round(x1)), Math.max(0, Math.round(y1))];
    const [w, h] = [Math.min(l.t.width, Math.round(x2)) - x, Math.min(l.t.height, Math.round(y2)) - y];
    if (w < 1 || h < 1) throw new ErroMidia('Esse corte não deixaria nada da imagem.');
    trocar(w, h, (c, t) => c.drawImage(t, -x, -y), ([a, b]) => [a - x, b - y]);
  };
  const tamanho = (w: number, h: number): void => {
    const e = Math.min(1, MAX_LADO / Math.max(w, h));
    const [nw, nh, W, H] = [Math.max(1, Math.round(w * e)), Math.max(1, Math.round(h * e)), l.t.width, l.t.height];
    // Encolher muito de uma vez deixa serrilhado.
    while (l.t.width > nw * 2 && l.t.height > nh * 2) { const [mw, mh, ow, oh] = [Math.ceil(l.t.width / 2), Math.ceil(l.t.height / 2), l.t.width, l.t.height]; trocar(mw, mh, (c, t) => c.drawImage(t, 0, 0, mw, mh), ([a, b]) => [a * mw / ow, b * mh / oh]); }
    const [ow, oh] = [l.t.width, l.t.height];
    if (ow !== nw || oh !== nh || W !== nw || H !== nh) trocar(nw, nh, (c, t) => c.drawImage(t, 0, 0, nw, nh), ([a, b]) => [a * nw / ow, b * nh / oh]);
  };
  for (const m of mudancas) {
    const [w, h] = [l.t.width, l.t.height];
    if (m.o === 'cortar') cortar(...area(m.caixa));
    else if (m.o === 'proporcao') {
      const [cw, ch] = w / h > m.l / m.a ? [h * m.l / m.a, h] : [w, w * m.a / m.l];
      cortar((w - cw) / 2, (h - ch) / 2, (w + cw) / 2, (h + ch) / 2);
    } else if (m.o === 'girar') {
      const deitou = m.graus !== 180;
      trocar(deitou ? h : w, deitou ? w : h, (c, t) => { c.translate(c.canvas.width / 2, c.canvas.height / 2); c.rotate(m.graus * Math.PI / 180); c.drawImage(t, -w / 2, -h / 2); c.setTransform(1, 0, 0, 1, 0, 0); },
        ([a, b]) => (m.graus === 90 ? [h - b, a] : m.graus === 180 ? [w - a, h - b] : [b, w - a]));
    } else if (m.o === 'espelhar') trocar(w, h, (c, t) => { c.scale(-1, 1); c.drawImage(t, -w, 0); c.setTransform(1, 0, 0, 1, 0, 0); }, ([a, b]) => [w - a, b]);
    else if (m.o === 'virar') trocar(w, h, (c, t) => { c.scale(1, -1); c.drawImage(t, 0, -h); c.setTransform(1, 0, 0, 1, 0, 0); }, ([a, b]) => [a, h - b]);
    else if (m.o === 'largura') tamanho(m.px, h * m.px / w);
    else if (m.o === 'altura') tamanho(w * m.px / h, m.px);
    else if (m.o === 'escala') tamanho(w * m.vezes, h * m.vezes);
    else if (m.o === 'caber') { const e = Math.min(1, m.px / Math.max(w, h)); tamanho(w * e, h * e); }
  }
  // Setas e letras entram por último, para não girar nem ficar de trás para frente.
  const grossura = Math.max(2, Math.max(l.t.width, l.t.height) / 260);
  for (const m of mudancas) {
    if (m.o === 'texto') escrever(l, m, levar([m.x * L, m.y * A]));
    else if (m.o === 'marcar') {
      const [x1, y1, x2, y2] = area(m.caixa);
      // Tinta de marca-texto some no fundo escuro. Ali vai uma camada fina de cor por cima.
      const claro = clareza(l, [x1, y1, x2, y2]) > 110;
      l.c.save(); l.c.globalCompositeOperation = claro ? 'multiply' : 'source-over'; l.c.fillStyle = m.cor; l.c.globalAlpha = claro ? 0.75 : 0.35; l.c.fillRect(x1, y1, x2 - x1, y2 - y1); l.c.restore();
    } else if (m.o === 'retangulo') { const [x1, y1, x2, y2] = area(m.caixa); riscar(l.c, m.cor, grossura, () => l.c.roundRect(x1, y1, x2 - x1, y2 - y1, grossura)); }
    else if (m.o === 'circulo') { const [x1, y1, x2, y2] = area(m.caixa); riscar(l.c, m.cor, grossura, () => l.c.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(1, (x2 - x1) / 2), Math.max(1, (y2 - y1) / 2), 0, 0, Math.PI * 2)); }
    else if (m.o === 'linha' || m.o === 'seta') {
      const [a, b] = [levar([m.caixa[0] * L, m.caixa[1] * A]), levar([m.caixa[2] * L, m.caixa[3] * A])];
      const rumo = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const ponta = Math.min(grossura * 5, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.6);
      riscar(l.c, m.cor, grossura * 1.25, () => {
        l.c.moveTo(...a); l.c.lineTo(...b);
        if (m.o === 'seta') for (const lado of [-1, 1]) { l.c.moveTo(...b); l.c.lineTo(b[0] - ponta * Math.cos(rumo + lado * 0.5), b[1] - ponta * Math.sin(rumo + lado * 0.5)); }
      });
    }
  }
  const tipo = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[formato];
  if (formato === 'jpg') { l.c.globalCompositeOperation = 'destination-over'; l.c.fillStyle = '#fff'; l.c.fillRect(0, 0, l.t.width, l.t.height); }
  const pronta = await l.t.convertToBlob({ type: tipo, quality: qualidade }).catch(() => null);
  if (pronta?.type !== tipo) throw new ErroMidia(`Não consegui salvar em ${formato.toUpperCase()}.`);
  l.t.width = l.t.height = 0;
  return pronta;
}
