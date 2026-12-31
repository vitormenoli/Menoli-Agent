import { novoNumero, type Faixa } from './ajustes';
import { ErroFerramenta } from './ferramentas/registro';
import type { Retangulo } from './legenda';
import { limparPontas, normalizar, semGentileza } from './texto';

export interface ConfigMao {
  /** Quanto o cursor anda para cada movimento da mão. */
  alcance: number;
  /** 0 é a câmera que o Windows entrega primeiro. Passando da última, dá a volta. */
  camera: number;
}
export const MAO: ConfigMao = { alcance: 1, camera: 0 };
export const ALCANCE_DA_MAO: Faixa = { min: 0.6, max: 1.8, passo: 0.2, normal: 1 };
/** Dá a volta certinho com qualquer número de câmeras até 6. */
export const VOLTA_DAS_CAMERAS = 60;

/** `pedido` mostra o cartão. Em `abrindo`, a pessoa já clicou e a câmera está ligando. */
export interface EstadoMao { etapa: 'parado' | 'pedido' | 'abrindo' | 'ligada' }

/** Sem ver mão nenhuma por este tempo, a câmera desliga sozinha. */
export const MAO_ESQUECIDA = 10 * 60_000;

/** O que está ligado. Quem abre a câmera é o aplicativo, no clique, e quem desliga pode ser qualquer um. */
export class Mao {
  private e: EstadoMao = { etapa: 'parado' };
  constructor(private readonly mudou: () => void) {}
  estado(): EstadoMao { return this.e; }
  /** Com a câmera aberta ou abrindo. */
  get ligada(): boolean { return this.e.etapa === 'ligada' || this.e.etapa === 'abrindo'; }

  pedir(): void {
    if (this.ligada) throw new ErroFerramenta('O controle com a mão já está ligado. Para parar, diga "desliga a câmera".');
    this.por('pedido');
  }
  comecar(): void {
    if (this.e.etapa !== 'pedido') throw new ErroFerramenta('Peça o controle com a mão de novo.');
    this.por('abrindo');
  }
  abriu(): void { if (this.e.etapa === 'abrindo') this.por('ligada'); }
  /** Falso quando já estava desligada. */
  parar(): boolean {
    const estava = this.ligada;
    if (this.e.etapa !== 'parado') this.por('parado');
    return estava;
  }
  private por(etapa: EstadoMao['etapa']): void { this.e = { etapa }; this.mudou(); }
}

// ---------------------------------------------------------------- da câmera para o gesto

export interface Ponto { x: number; y: number; z: number }
/** Uma mão como o modelo entrega: 21 pontos na imagem, de 0 a 1, e os mesmos 21 em metros. */
export interface MaoVista { pontos: readonly Ponto[]; mundo: readonly Ponto[] }

const PALMA: readonly number[] = [0, 5, 9, 13, 17];
const DEDOS: readonly number[] = [5, 9, 13, 17];
const longe = (a: Ponto, b: Ponto): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Perto de 1,8 com os dedos esticados e de 0,8 com a mão fechada, em qualquer posição e distância da câmera. O dedão não conta. */
export function abertura(mundo: readonly Ponto[]): number {
  const pulso = mundo[0]!;
  return DEDOS.reduce((s, d) => s + longe(mundo[d + 3]!, pulso) / Math.max(1e-6, longe(mundo[d]!, pulso)), 0) / DEDOS.length;
}
const FECHOU = 1.15;
const ABRIU = 1.4;
/** Mão menor do que isto na imagem é de alguém lá atrás. */
const MENOR_MAO = 0.05;
/** Quem some por menos do que isto continua valendo: a mão que fecha às vezes escapa por um instante. */
const SUMICO = 400;
/** Antes de pegar, a mão precisa ter ficado aberta. Um punho apoiado no queixo não pega nada. */
const ABERTA_POR = 250;
/** Fechar a mão desloca a palma. O ponto da pega é onde ela estava antes de começar a fechar. */
const ANTES_DE_FECHAR = 180;

/** Segura o tremor quando a mão está parada e acompanha sem atraso quando ela corre (filtro "um euro"). */
export class Firme {
  private v = 0;
  private dv = 0;
  private t = -1;
  constructor(private readonly corte = 1.1, private readonly pressa = 9) {}
  private static k(corte: number, dt: number): number { const r = 2 * Math.PI * corte * dt; return r / (r + 1); }
  passar(v: number, t: number): number {
    if (this.t < 0) { this.t = t; return this.v = v; }
    const dt = Math.max(0.001, Math.min(0.2, (t - this.t) / 1000));
    this.t = t;
    this.dv += ((v - this.v) / dt - this.dv) * Firme.k(1, dt);
    return this.v += (v - this.v) * Firme.k(this.corte + this.pressa * Math.abs(this.dv), dt);
  }
}

/** Onde a mão aponta e o que ela está fazendo. `f` é o tamanho em relação à hora em que pegou. */
export interface Gesto { fazer: 'pegar' | 'mover' | 'soltar'; x: number; y: number; f: number }
/** Cada mão fica sempre no mesmo lugar da lista. Nulo é a que não está na imagem. */
export interface Quadro { maos: Array<{ x: number; y: number; fechada: boolean } | null>; gestos: Gesto[] }

interface Rastro {
  lugar: number;
  fx: Firme; fy: Firme;
  /** Na câmera, já espelhado, e na tela, os dois de 0 a 1. */
  cx: number; cy: number; x: number; y: number;
  fechada: boolean; quadros: number; abertaDesde: number; podePegar: boolean; visto: number;
  antes: Array<{ t: number; x: number; y: number }>;
}

/** O pedaço da câmera que vale a tela inteira. A palma nunca chega nas bordas da imagem, e embaixo fica o braço. */
export function naTela(cx: number, cy: number, alcance: number): { x: number; y: number } {
  const um = (v: number) => Math.max(0, Math.min(1, v));
  return { x: um(0.5 + ((cx - 0.5) / 0.64) * alcance), y: um(0.5 + ((cy - 0.46) / 0.52) * alcance) };
}

/** Lê os quadros da câmera e devolve cursores e gestos. Só isto sai da página da câmera: nenhuma imagem. */
export class LeitorDeMaos {
  private rastros: Rastro[] = [];
  /** A mão que pegou primeiro manda na posição. A segunda, fechada, muda o tamanho. */
  private dona: Rastro | null = null;
  private outra: Rastro | null = null;
  private pega = { x: 0, y: 0, f: 1, dx: 0, dy: 0, dist: 0 };

  constructor(private readonly proporcao = 4 / 3) {}

  quadro(t: number, vistas: readonly MaoVista[], alcance = 1): Quadro {
    const livres = new Set(this.rastros);
    const boas = vistas.map((v) => ({ v, tamanho: Math.hypot((v.pontos[0]!.x - v.pontos[9]!.x) * this.proporcao, v.pontos[0]!.y - v.pontos[9]!.y) }))
      .filter((m) => m.tamanho >= MENOR_MAO).sort((a, b) => b.tamanho - a.tamanho).slice(0, 2);
    // Primeiro quem está mais perto de onde já havia uma mão: a esquerda e a direita que o modelo diz às vezes trocam.
    const pares = boas.flatMap(({ v }, i) => {
      const cx = 1 - PALMA.reduce((s, n) => s + v.pontos[n]!.x, 0) / PALMA.length;
      const cy = PALMA.reduce((s, n) => s + v.pontos[n]!.y, 0) / PALMA.length;
      return [{ i, v, cx, cy }];
    });
    const ligacoes = pares.flatMap((p) => this.rastros.map((r) => ({ p, r, d: Math.hypot(p.cx - r.cx, p.cy - r.cy) }))).filter((l) => l.d < 0.3).sort((a, b) => a.d - b.d);
    const achado = new Map<number, Rastro>();
    for (const { p, r } of ligacoes) if (!achado.has(p.i) && livres.has(r)) { achado.set(p.i, r); livres.delete(r); }
    for (const p of pares) if (achado.has(p.i) || this.rastros.length < 2) this.seguir(achado.get(p.i) ?? this.nova(t), p.cx, p.cy, abertura(p.v.mundo), t, alcance);
    this.rastros = this.rastros.filter((r) => t - r.visto <= SUMICO);
    const gestos = this.gestos(t);
    const um = (v: number) => Math.max(0, Math.min(1, v));
    return {
      gestos,
      // Enquanto uma mão só segura, o cursor fica colado no ponto que ela pegou.
      maos: [0, 1].map((n) => { const r = this.rastros.find((x) => x.lugar === n); return r ? { ...(r === this.dona && !this.outra ? { x: um(this.pega.x), y: um(this.pega.y) } : { x: r.x, y: r.y }), fechada: r.fechada } : null; }),
    };
  }

  private nova(t: number): Rastro {
    const r: Rastro = { lugar: this.rastros.some((x) => x.lugar === 0) ? 1 : 0, fx: new Firme(), fy: new Firme(), cx: 0, cy: 0, x: 0, y: 0, fechada: false, quadros: 0, abertaDesde: -1, podePegar: false, visto: t, antes: [] };
    this.rastros.push(r);
    return r;
  }

  private seguir(r: Rastro, cx: number, cy: number, abre: number, t: number, alcance: number): void {
    r.visto = t;
    r.cx = r.fx.passar(cx, t);
    r.cy = r.fy.passar(cy, t);
    Object.assign(r, naTela(r.cx, r.cy, alcance));
    r.antes.push({ t, x: r.x, y: r.y });
    while (r.antes.length > 1 && t - r.antes[1]!.t >= ANTES_DE_FECHAR) r.antes.shift();
    // Dois quadros seguidos, para um engano do modelo não pegar nem soltar.
    const quer = r.fechada ? abre < ABRIU : abre < FECHOU;
    r.quadros = quer === r.fechada ? 0 : r.quadros + 1;
    if (r.quadros >= 2) { r.fechada = quer; r.quadros = 0; r.abertaDesde = -1; }
    if (r.fechada) return;
    if (abre > ABRIU) { if (r.abertaDesde < 0) r.abertaDesde = t; }
    if (r.abertaDesde >= 0 && t - r.abertaDesde >= ABERTA_POR) r.podePegar = true;
  }

  private gestos(t: number): Gesto[] {
    const g: Gesto[] = [];
    const vale = (r: Rastro | null): boolean => r !== null && r.fechada && this.rastros.includes(r);
    if (this.dona && !vale(this.dona)) {
      // Abriu a mão que mandava, mas a outra continua fechada: ela assume sem dar tranco.
      this.dona = vale(this.outra) ? this.outra : null;
      this.outra = null;
      if (this.dona) this.marcar(); else { g.push({ fazer: 'soltar', x: this.pega.x, y: this.pega.y, f: this.pega.f }); for (const r of this.rastros) if (r.fechada) r.podePegar = false; }
    }
    if (this.outra && !vale(this.outra)) { this.outra = null; this.marcar(); }
    for (const r of this.rastros) {
      if (!r.fechada || !r.podePegar || r === this.dona || r === this.outra) continue;
      r.podePegar = false;
      if (!this.dona) {
        this.dona = r;
        const p = r.antes[0]!;
        this.pega = { x: p.x, y: p.y, f: 1, dx: 0, dy: 0, dist: 0 };
        this.marcar();
        g.push({ fazer: 'pegar', x: p.x, y: p.y, f: 1 });
      } else if (!this.outra) { this.outra = r; this.marcar(); }
    }
    if (this.dona && t === this.dona.visto) {
      const p = this.pega;
      const { x, y, dist } = this.meio();
      if (this.outra && p.dist > 0 && dist > 0) p.f = Math.max(0.2, Math.min(5, p.f * (dist / p.dist)));
      p.x += x - p.dx;
      p.y += y - p.dy;
      Object.assign(p, { dx: x, dy: y, dist });
      if (!g.some((x) => x.fazer === 'pegar')) g.push({ fazer: 'mover', x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)), f: p.f });
    }
    return g;
  }

  /** A referência muda sempre que uma mão entra ou sai, e o que já andou fica guardado. */
  private marcar(): void { const { x, y, dist } = this.meio(); Object.assign(this.pega, { dx: x, dy: y, dist }); }
  private meio(): { x: number; y: number; dist: number } {
    const a = this.dona!;
    const b = this.outra;
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot((a.cx - b.cx) * this.proporcao, a.cy - b.cy) } : { x: a.x, y: a.y, dist: 0 };
  }
}

/** De 0 a 1 para um ponto que existe em algum monitor. Monitores de alturas diferentes deixam cantos sem tela. */
export function nosMonitores(p: { x: number; y: number }, monitores: readonly Retangulo[]): { x: number; y: number } {
  if (!monitores.length) return { x: 0, y: 0 };
  const x0 = Math.min(...monitores.map((m) => m.x));
  const y0 = Math.min(...monitores.map((m) => m.y));
  const x = x0 + p.x * (Math.max(...monitores.map((m) => m.x + m.width)) - x0);
  const y = y0 + p.y * (Math.max(...monitores.map((m) => m.y + m.height)) - y0);
  const dentro = monitores.map((m) => ({ x: Math.max(m.x, Math.min(x, m.x + m.width - 1)), y: Math.max(m.y, Math.min(y, m.y + m.height - 1)) }));
  const melhor = dentro.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
  return { x: Math.round(melhor.x), y: Math.round(melhor.y) };
}

/** O que a página da câmera manda, conferido no aplicativo: só números de 0 a 1. Nulo quando não serve. */
export function lerQuadro(m: unknown): Quadro | null {
  const o = Object(m) as { maos?: unknown; gestos?: unknown };
  if (!Array.isArray(o.maos) || !Array.isArray(o.gestos) || o.maos.length > 2 || o.gestos.length > 3) return null;
  const de01 = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
  const maos: Quadro['maos'] = [];
  for (const x of o.maos as unknown[]) { if (x === null) { maos.push(null); continue; } const c = Object(x) as { x: unknown; y: unknown; fechada?: unknown }; if (!de01(c.x) || !de01(c.y)) return null; maos.push({ x: c.x, y: c.y, fechada: c.fechada === true }); }
  const gestos: Gesto[] = [];
  for (const x of o.gestos as unknown[]) {
    const g = Object(x) as Gesto;
    if (!['pegar', 'mover', 'soltar'].includes(g.fazer) || !de01(g.x) || !de01(g.y) || typeof g.f !== 'number' || !(g.f >= 0.2 && g.f <= 5)) return null;
    gestos.push({ fazer: g.fazer, x: g.x, y: g.y, f: g.f });
  }
  return { maos, gestos };
}

// ---------------------------------------------------------------- frases

/** A IA só mostra o cartão ou mexe nisto se a pessoa falou de mão ou de câmera. */
export const falouDaMao = (texto: string): boolean => /\bmaos?\b|\bcameras?\b|\bwebcam\b|\bgestos?\b/.test(normalizar(texto));

type PedidoDaMao = { acao: 'mao'; args: { fazer: 'ligar' | 'desligar' } } | { acao: 'ajustar'; args: { opcao: 'mao'; valor: string } };

const AS_MAOS = '(?:(?:a|as|minha|minhas|a minha|as minhas) )?maos?';
const CAMERA = '(?:camera|webcam)';
const CONTROLE = `(?:(?:o )?(?:controle|modo) (?:com|por|pela|da|de) ${AS_MAOS}|(?:o )?modo maos?|(?:o )?(?:controle|modo) (?:por|de) gestos?)`;
const OQUE = '(?: (?:o|a|os|as|meu|minha|meus|minhas))?(?: (?:pc|computador|janelas?|telas?|programas?|aplicativos?|voce|tudo|nucleo))?';
const LIGAR = '(?:liga|ligue|ligar|ativa|ative|ativar|abre|abra|abrir|comeca|comece|comecar|inicia|inicie|coloca|coloque|bota|quero)';
const LIGA = new RegExp(`^(?:pode )?(?:${LIGAR} ${CONTROLE}|${LIGAR} a (?:minha )?${CAMERA}(?: (?:pra|para) (?:eu )?(?:usar|controlar|mexer|mover|pegar)${OQUE}(?: com)?(?: ${AS_MAOS})?)?`
  + `|(?:(?:eu )?quero |deixa eu |me deixa |vou |posso )?(?:controlar|controla|mexer|mover|arrastar|pegar)${OQUE} (?:com|usando) ${AS_MAOS}(?: (?:pela|na|com a) ${CAMERA})?|(?:(?:eu )?quero |deixa eu |me deixa |vou )usar ${AS_MAOS}(?: (?:pela|na) ${CAMERA})?|${CONTROLE})$`);
const PARAR = '(?:desliga|desligue|desligar|desativa|desative|desativar|fecha|feche|fechar|para|pare|parar|encerra|encerre|sai|saia|chega|tira|tire)';
const DESLIGA = new RegExp(`^(?:pode )?${PARAR}(?: (?:d|com )?(?:o|a|as|de|do|da)?)? ?(?:(?:minha )?${CAMERA}|${CONTROLE}|(?:controlar|mexer|mover|arrastar)${OQUE} com ${AS_MAOS}|(?:ver|olhar|seguir|usar) ${AS_MAOS})$`);
const RAPIDEZ = new RegExp(`^(?:(?:deixa|deixe|coloca|quero) )?(?:o cursor d)?${AS_MAOS} ((?:um pouco |bem |muito )?mais (?:rapida|devagar|lenta|sensivel)|(?:um pouco )?menos sensivel|na velocidade normal|normal)$`);
const TROCA = new RegExp(`^(?:(?:usa|use|usar|troca|troque|trocar|muda|mude|mudar|passa|passe)(?: (?:pra|para))?(?: de)?) (?:a )?(outra ${CAMERA}|${CAMERA}|${CAMERA} \\d|(?:primeira|segunda|terceira) ${CAMERA})$`);

export function interpretarMao(texto: string): PedidoDaMao | null {
  if (!falouDaMao(texto)) return null;
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/,/g, '').replace(/ +/g, ' ');
  if (DESLIGA.test(n)) return { acao: 'mao', args: { fazer: 'desligar' } };
  if (LIGA.test(n)) return { acao: 'mao', args: { fazer: 'ligar' } };
  const rapidez = RAPIDEZ.exec(n);
  if (rapidez) return { acao: 'ajustar', args: { opcao: 'mao', valor: rapidez[1]! } };
  const troca = TROCA.exec(n);
  return troca ? { acao: 'ajustar', args: { opcao: 'mao', valor: troca[1]! } } : null;
}

/** O que mudar, nas palavras da pessoa. Nulo quando não dá para saber. */
export function lerMudancaDaMao(valor: string, c: ConfigMao): { m: Partial<ConfigMao>; texto: string } | null {
  const n = normalizar(valor);
  if (/\bcamera|\bwebcam/.test(n)) {
    const numero = /\b(\d)\b/.exec(n)?.[1];
    const qual = /\bprimeira\b|\bprincipal\b/.test(n) ? 0 : /\bsegunda\b/.test(n) ? 1 : /\bterceira\b/.test(n) ? 2 : numero ? Math.max(0, Number(numero) - 1) : (c.camera + 1) % VOLTA_DAS_CAMERAS;
    return { m: { camera: qual }, texto: qual === 0 ? 'Pronto, vou usar a primeira câmera.' : 'Pronto, vou usar a outra câmera.' };
  }
  const novo = novoNumero(n, c.alcance, ALCANCE_DA_MAO);
  if (novo === null) return null;
  return { m: { alcance: novo }, texto: novo === c.alcance ? 'O cursor da mão não passa disso.' : novo > c.alcance ? 'Pronto, o cursor vai andar mais com a mão.' : 'Pronto, o cursor vai andar menos com a mão.' };
}
