import { nuvemDe } from '../../nucleo/formas';
import type { EstadoNucleo } from '../../nucleo/tipos';
import { MODOS } from '../cena/paletas';

/** O corpo que a pessoa escolheu, em miniatura e em 2D: sem placa de vídeo, porque fica o dia todo na tela. */
export interface Pintor {
  /** `t` em segundos. */
  pintar(c: CanvasRenderingContext2D, lado: number, estado: EstadoNucleo, cor: string, t: number): void;
  /** Quanto dá para esperar até o próximo quadro, em segundos. Nulo: nada mais se mexe neste estado. */
  espera(estado: EstadoNucleo, t: number): number | null;
}

const QUADRO = 1 / 30;
const ERRO = '#ff6b5e';
const ESCURO = 'rgb(8 12 10)';
/** Tempo para terminar o gesto depois que o estado muda. */
const GESTO = 0.7;
type V3 = [number, number, number];

const girar = ([x, y, z]: V3, [gx, gy, gz]: V3): V3 => {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(gx), Math.sin(gx), Math.cos(gy), Math.sin(gy), Math.cos(gz), Math.sin(gz)];
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  [x, z] = [x * cy + z * sy, z * cy - x * sy];
  return [x, y * cx - z * sx, y * sx + z * cx];
};
const partes = (hex: string): V3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as V3;

// ---------------------------------------------------------------- o personagem do canal

/** `frente`: pintada depois das outras do grupo, por estar colada na frente delas. */
type Peca = [l: number, a: number, p: number, cor: string, x: number, y: number, z: number, frente?: number];
const [PELE, CABELO, BRANCO, BOCA] = ['#d29468', '#1d1f22', '#ffffff', '#3a1d18'];
/** As mesmas medidas do boneco da tela grande, em cena/Avatar.ts. */
const CABECA: readonly Peca[] = [
  [1.5, 1.36, 1.3, PELE, 0, 0, 0], [1.6, 0.42, 1.4, CABELO, 0, 0.62, -0.02, 1], [1.6, 0.9, 0.34, CABELO, 0, 0.3, -0.56],
  [0.16, 0.5, 0.7, CABELO, -0.76, 0.34, -0.12], [0.16, 0.5, 0.7, CABELO, 0.76, 0.34, -0.12], [0.62, 0.2, 0.2, CABELO, -0.32, 0.44, 0.64, 2], [0.44, 0.26, 0.2, CABELO, 0.2, 0.47, 0.64, 2],
  [0.14, 0.3, 0.26, PELE, -0.8, -0.06, 0], [0.14, 0.3, 0.26, PELE, 0.8, -0.06, 0],
];
const FACES: ReadonlyArray<{ n: V3; q: readonly [V3, V3, V3, V3] }> = ([0, 1, 2] as const).flatMap((e) => [1, -1].map((s) => {
  const ponto = (a: number, b: number): V3 => { const p: V3 = [0, 0, 0]; p[e] = s; p[(e + 1) % 3] = a; p[(e + 2) % 3] = b; return p; };
  const n: V3 = [0, 0, 0];
  n[e] = s;
  return { n, q: [ponto(-1, -1), ponto(1, -1), ponto(1, 1), ponto(-1, 1)] as const };
}));
const LUZ: V3 = [0.36, 0.48, 0.8];
const OLHO_DA_CAMERA = 9;

/** Cada número do gesto vai aos poucos do de antes para o novo. */
interface Gesto { cabeca: V3; olho: number; testa: number; franze: number; boca: number; larga: number; bracoE: number; bracoD: number; alto: number }
function gestoDe(estado: EstadoNucleo, t: number): Gesto {
  const [pensa, faz, fala, erro, ouve] = [estado === 'pensando', estado === 'trabalhando', estado === 'falando', estado === 'erro', estado === 'ouvindo'];
  const som = fala ? Math.abs(Math.sin(t * 9) * Math.sin(t * 2.3 + 1)) : 0;
  const digita = (i: number) => (faz ? -0.95 + Math.sin(t * 13 + i * 2) * 0.14 : fala ? -0.35 - som * 0.5 : 0);
  return {
    cabeca: [(pensa ? -0.18 : faz ? 0.2 : 0) + som * 0.09, pensa ? 0.42 : estado === 'dormindo' ? -0.24 : Math.sin(t * 0.8) * 0.3, ouve ? 0.13 : erro ? -0.1 : Math.sin(t * 0.7) * 0.03],
    olho: (t % 4 < 0.13 ? 0.1 : 1) * (estado === 'dormindo' ? 0.78 : ouve ? 1.15 : 1),
    testa: ouve ? 0.33 : erro ? 0.23 : 0.27, franze: erro ? 0.35 : 0,
    boca: fala ? 0.7 + som * 3.2 : erro ? 0.6 : 0.8, larga: fala ? 1 - som * 0.35 : pensa ? 0.6 : 1,
    bracoE: digita(0), bracoD: pensa ? -1.9 : digita(1), alto: estado === 'dormindo' ? 0 : Math.sin(t * 1.4) * 0.05,
  };
}
const NUMEROS = ['olho', 'testa', 'franze', 'boca', 'larga', 'bracoE', 'bracoD', 'alto'] as const;

function boneco(): Pintor {
  let g: Gesto | null = null;
  let antes = 0;
  let mudou = -9;
  let era: EstadoNucleo = 'dormindo';
  return {
    pintar(c, lado, estado, cor, t) {
      const alvo = gestoDe(estado, t);
      if (estado !== era) { era = estado; mudou = t; }
      // Piscar é na hora. O resto acompanha em uns três décimos de segundo.
      const k = !g || t - antes > 1 || t <= antes ? 1 : 1 - Math.exp(-(t - antes) * 9);
      const de = g ?? alvo;
      const novo = { ...alvo, cabeca: alvo.cabeca.map((v, i) => de.cabeca[i]! + (v - de.cabeca[i]!) * k) as V3 };
      for (const n of NUMEROS) if (n !== 'olho') novo[n] = de[n] + (alvo[n] - de[n]) * k;
      g = novo;
      antes = t;

      const camisa = estado === 'erro' ? ERRO : cor;
      const rosto: Peca[] = [
        ...[-0.33, 0.33].flatMap((x): Peca[] => [[0.24, 0.3 * novo.olho, 0.08, BRANCO, x, 0.02, 0.65, 2], [0.3, 0.07, 0.08, CABELO, x, novo.testa, 0.66, 2]]),
        [0.36 * novo.larga, 0.09 * novo.boca, 0.06, BOCA, 0, -0.36, 0.64, 2],
      ];
      const grupos: Array<{ pecas: readonly Peca[]; giro: V3; em: V3 }> = [
        { pecas: [[0.5, 0.25, 0.45, PELE, 0, -0.2, 0], [1.5, 1.35, 0.8, camisa, 0, -0.95, 0, 1]], giro: [0, 0, 0], em: [0, 0, 0] },
        { pecas: [...CABECA, ...rosto], giro: novo.cabeca, em: [0, 0.55, 0] },
        { pecas: [[0.4, 0.62, 0.46, camisa, 0, -0.2, 0], [0.32, 0.6, 0.36, PELE, 0, -0.72, 0, 1]], giro: [novo.bracoE, 0, -0.06], em: [-0.96, -0.45, 0] },
        { pecas: [[0.4, 0.62, 0.46, camisa, 0, -0.2, 0], [0.32, 0.6, 0.36, PELE, 0, -0.72, 0, 1]], giro: [novo.bracoD, 0, estado === 'pensando' ? -0.35 : 0.06], em: [0.96, -0.45, 0] },
      ];
      const faces: Array<{ cor: string; pontos: Array<[number, number]> }> = [];
      const escala = lado * 0.283 * OLHO_DA_CAMERA;
      // Cada peça é convexa e poucas se cruzam: basta pintar as peças de trás para a frente.
      const naFrente = ([, , , , x, y, z, frente = 0]: Peca, giro: V3) => frente * 10 + girar([x, y, z], giro)[2];
      for (const { pecas, giro, em } of grupos) for (const [l, a, p, tom, x, y, z] of [...pecas].sort((q, r) => naFrente(q, giro) - naFrente(r, giro))) {
        const rgb = partes(tom);
        for (const f of FACES) {
          const n = girar(f.n, giro);
          const cantos = f.q.map((q) => { const v = girar([x + q[0] * l / 2, y + q[1] * a / 2, z + q[2] * p / 2], giro); return [v[0] + em[0], v[1] + em[1] + novo.alto, v[2] + em[2]] as V3; });
          const meio = [0, 1, 2].map((e) => cantos.reduce((s, v) => s + v[e]!, 0) / 4) as V3;
          if (n[0] * -meio[0] + n[1] * -meio[1] + n[2] * (OLHO_DA_CAMERA - meio[2]) <= 0) continue;
          const luz = tom === BRANCO ? 1 : 0.62 + 0.46 * Math.max(0, n[0] * LUZ[0] + n[1] * LUZ[1] + n[2] * LUZ[2]);
          faces.push({ cor: `rgb(${rgb.map((v) => Math.min(255, Math.round(v * luz))).join(' ')})`, pontos: cantos.map((v) => { const s = escala / (OLHO_DA_CAMERA - v[2]); return [lado / 2 + v[0] * s, lado * 0.485 - v[1] * s]; }) });
        }
      }
      const caminho = (pontos: Array<[number, number]>) => { c.beginPath(); for (const [px, py] of pontos) c.lineTo(px, py); c.closePath(); };
      c.clearRect(0, 0, lado, lado);
      c.lineJoin = 'round';
      // Um contorno escuro, para ele aparecer também em cima de uma janela branca.
      c.strokeStyle = ESCURO; c.lineWidth = lado * 0.034;
      for (const f of faces) { caminho(f.pontos); c.stroke(); }
      c.lineWidth = lado * 0.009;
      for (const f of faces) { caminho(f.pontos); c.fillStyle = c.strokeStyle = f.cor; c.fill(); c.stroke(); }
    },
    // Em espera ele só pisca: dois quadros a cada quatro segundos.
    espera: (estado, t) => (estado !== 'dormindo' || t - mudou < GESTO ? QUADRO : t % 4 < 0.13 ? 0.14 - (t % 4) : 4.01 - (t % 4)),
  };
}

// ---------------------------------------------------------------- as outras formas

const PONTOS = 1500;

function nuvem(forma: string, pecas: string): Pintor {
  const v = nuvemDe(forma, pecas ? [{ id: forma, nome: forma, pecas }] : [], PONTOS);
  const ordem = Array.from({ length: PONTOS }, (_, i) => i);
  /** A cor própria de cada ponto, ou vazia para a do tema. */
  const cores = ordem.map((i) => (v.cor[i * 4 + 3] ? `rgb(${[0, 1, 2].map((e) => Math.round(255 * Math.min(1, v.cor[i * 4 + e]! ** (1 / 2.2)))).join(' ')})` : ''));
  // Trocar de cor a cada ponto custa caro: os iguais vão juntos.
  ordem.sort((a, b) => cores[a]!.localeCompare(cores[b]!));
  const na = new Float32Array(PONTOS * 3);
  let giro = v.frente ? -0.25 : 0;
  let antes = 0;
  return {
    pintar(c, lado, estado, cor, t) {
      const m = MODOS[estado];
      const dt = Math.min(0.1, Math.max(0, t - antes));
      antes = t;
      if (v.frente) giro += ((estado === 'dormindo' ? -0.25 : Math.sin(t * (0.45 + m.giro)) * 0.42) - giro) * (1 - Math.exp(-dt * 5));
      else if (estado !== 'dormindo') giro += dt * (0.25 + m.giro) * 1.8;
      const fala = estado === 'falando' ? 0.05 * Math.abs(Math.sin(t * 9) * Math.sin(t * 2.3)) : 0;
      const escala = lado * ((v.esfera ? 0.2 : 0.24) + fala * 0.2) * (1 + (m.aperto - 1) / 2);
      const [cy, sy, cx, sx] = [Math.cos(giro), Math.sin(giro), Math.cos(v.tomba), Math.sin(v.tomba)];
      for (let i = 0; i < PONTOS; i++) {
        const [x, y, z] = [v.pos[i * 3]!, v.pos[i * 3 + 1]!, v.pos[i * 3 + 2]!];
        const treme = m.caos ? 1 + Math.sin(i * 12.9 + t * 7) * 0.05 * m.caos : 1;
        const [x1, z1] = [x * cy + z * sy, z * cy - x * sy];
        na[i * 3] = lado / 2 + x1 * escala * treme;
        na[i * 3 + 1] = lado / 2 - (y * cx - z1 * sx) * escala * treme;
        const [nx, ny, nz] = [v.dir[i * 4]!, v.dir[i * 4 + 1]!, v.dir[i * 4 + 2]!];
        const [n1, nz1] = [nx * cy + nz * sy, nz * cy - nx * sy];
        const [ny2, nz2] = [ny * cx - nz1 * sx, ny * sx + nz1 * cx];
        // Sem direção própria, como na galáxia, o ponto aparece de qualquer lado.
        const luz = nx || ny || nz ? Math.max(0, n1 * LUZ[0] + ny2 * LUZ[1] + nz2 * LUZ[2]) : 0.6;
        na[i * 3 + 2] = (nz2 < -0.15 ? 0.1 : 0.3 + luz * 0.6) + v.dir[i * 4 + 3]! * 0.5;
      }
      c.clearRect(0, 0, lado, lado);
      // A sombra dos pontos, junta, é a silhueta: aparece em cima de qualquer janela.
      const [sombra, ponto] = [lado * 0.042, Math.max(1, lado * 0.0145)];
      c.globalAlpha = 0.82; c.fillStyle = ESCURO;
      c.beginPath();
      if (v.esfera) c.arc(lado / 2, lado / 2, lado * 0.47, 0, 7);
      else for (let i = 0; i < PONTOS; i += 2) { c.moveTo(na[i * 3]! + sombra, na[i * 3 + 1]!); c.arc(na[i * 3]!, na[i * 3 + 1]!, sombra, 0, 7); }
      c.fill();
      if (v.esfera) miolo(c, lado, estado === 'erro' ? ERRO : cor, escala, m, t);
      const brilho = 0.55 + m.brilho * 0.65;
      let agora = '-';
      for (const i of ordem) {
        const tom = estado === 'erro' ? ERRO : cores[i] || cor;
        if (tom !== agora) c.fillStyle = agora = tom;
        c.globalAlpha = Math.min(1, na[i * 3 + 2]! * brilho);
        c.fillRect(na[i * 3]! - ponto / 2, na[i * 3 + 1]! - ponto / 2, ponto, ponto);
      }
      c.globalAlpha = 1;
    },
    espera: (estado) => (estado === 'dormindo' ? null : QUADRO),
  };
}

/** O centro claro e os anéis de tracinhos da esfera, como na tela grande. */
function miolo(c: CanvasRenderingContext2D, lado: number, tom: string, escala: number, m: (typeof MODOS)[EstadoNucleo], t: number): void {
  const meio = lado / 2;
  const g = c.createRadialGradient(meio, meio, 0, meio, meio, escala * 1.05);
  g.addColorStop(0, 'rgb(255 255 255 / .75)'); g.addColorStop(0.35, tom); g.addColorStop(1, 'transparent');
  c.globalAlpha = m.brilho * 0.75; c.fillStyle = g;
  c.beginPath(); c.arc(meio, meio, escala * 1.05, 0, 7); c.fill();
  c.strokeStyle = tom;
  for (const [raio, chato, giro, anda] of [[2.05, 0.42, -0.5, 0.5], [2.2, 0.6, 0.55, -0.35]] as const) {
    c.save();
    c.translate(meio, meio); c.rotate(giro); c.scale(1, chato);
    c.globalAlpha = 0.35 + m.brilho * 0.4; c.lineWidth = lado * 0.022; c.setLineDash([lado * 0.009, lado * 0.02]); c.lineDashOffset = -t * anda * (1 + m.giro * 4) * lado * 0.2;
    c.beginPath(); c.arc(0, 0, escala * raio, 0, 5.2); c.stroke();
    c.restore();
  }
}

/** `pecas` só vem preenchido em um desenho que o próprio assistente fez. */
export const pintorDe = (forma: string, pecas = ''): Pintor => (forma === 'personagem' && !pecas ? boneco() : nuvem(forma, pecas));
