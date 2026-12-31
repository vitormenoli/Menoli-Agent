import { describe, expect, it } from 'vitest';
import { abertura, interpretarMao, LeitorDeMaos, lerMudancaDaMao, lerQuadro, MAO, Mao, naTela, nosMonitores, type Gesto, type MaoVista, type Ponto } from '../nucleo/mao';

/** Uma mão de mentira: o pulso embaixo, a base dos dedos no meio e as pontas longe ou dobradas. */
function mao(cx: number, cy: number, aberta: boolean, tamanho = 0.2): MaoVista {
  const p = (x: number, y: number): Ponto => ({ x, y, z: 0 });
  const forma: Ponto[] = [p(0, 1), p(0.3, 0.8), p(0.5, 0.6), p(0.6, 0.4), p(0.7, 0.3)];
  for (let d = 0; d < 4; d++) {
    const x = -0.3 + d * 0.2;
    forma.push(p(x, 0), ...(aberta ? [p(x, -0.4), p(x, -0.7), p(x, -0.9)] : [p(x, -0.2), p(x, 0.1), p(x, 0.2)]));
  }
  // O centro da palma na câmera, que não é espelhada.
  const [mx, my] = [0, 5, 9, 13, 17].reduce((s, n) => [s[0]! + forma[n]!.x / 5, s[1]! + forma[n]!.y / 5], [0, 0]);
  return { mundo: forma, pontos: forma.map((q) => ({ x: 1 - cx + (q.x - mx!) * tamanho * 0.75, y: cy + (q.y - my!) * tamanho, z: 0 })) };
}

function rodar(leitor: LeitorDeMaos, de: number, quadros: number, vistas: (i: number) => MaoVista[], alcance = 1): { gestos: Gesto[]; t: number; maos: Array<{ x: number; y: number; fechada: boolean } | null> } {
  const gestos: Gesto[] = [];
  let maos: Array<{ x: number; y: number; fechada: boolean } | null> = [];
  let t = de;
  for (let i = 0; i < quadros; i++) { t += 33; const q = leitor.quadro(t, vistas(i), alcance); gestos.push(...q.gestos); maos = q.maos; }
  return { gestos, t, maos };
}
const nomes = (g: Gesto[]): string => g.map((x) => x.fazer).filter((x, i, a) => x !== a[i - 1]).join(' ');

describe('da câmera para o gesto', () => {
  it('separa bem a mão aberta da fechada', () => {
    expect(abertura(mao(0.5, 0.5, true).mundo)).toBeGreaterThan(1.5);
    expect(abertura(mao(0.5, 0.5, false).mundo)).toBeLessThan(1);
  });

  it('o cursor acompanha a mão como em um espelho', () => {
    const l = new LeitorDeMaos();
    expect(rodar(l, 0, 5, () => [mao(0.5, 0.46, true)]).maos[0]).toMatchObject({ fechada: false });
    const { x, y } = rodar(new LeitorDeMaos(), 0, 5, () => [mao(0.5, 0.46, true)]).maos[0]!;
    expect(x).toBeCloseTo(0.5, 1);
    expect(y).toBeCloseTo(0.5, 1);
    expect(naTela(0.9, 0.1, 1)).toEqual({ x: 1, y: 0 });
    expect(naTela(0.6, 0.46, 2).x).toBeGreaterThan(naTela(0.6, 0.46, 1).x);
  });

  it('fechar pega, andar arrasta e abrir solta', () => {
    const l = new LeitorDeMaos();
    const a = rodar(l, 0, 15, () => [mao(0.4, 0.46, true)]);
    expect(a.gestos).toEqual([]);
    const b = rodar(l, a.t, 30, (i) => [mao(0.4 + i * 0.01, 0.46, false)]);
    expect(nomes(b.gestos)).toBe('pegar mover');
    const [pega, ultimo] = [b.gestos[0]!, b.gestos.at(-1)!];
    expect(ultimo.x - pega.x).toBeGreaterThan(0.3);
    expect(ultimo.f).toBe(1);
    const c = rodar(l, b.t, 10, () => [mao(0.69, 0.46, true)]);
    expect(nomes(c.gestos)).toBe('mover soltar');
  });

  it('o ponto da pega é onde a mão estava antes de fechar', () => {
    const l = new LeitorDeMaos();
    const a = rodar(l, 0, 20, () => [mao(0.5, 0.4, true)]);
    // Ao fechar, a palma desce de uma vez.
    const b = rodar(l, a.t, 4, () => [mao(0.5, 0.5, false)]);
    expect(b.gestos[0]!.y).toBeLessThan(naTela(0.5, 0.42, 1).y);
  });

  it('um punho que já aparece fechado não pega nada', () => {
    const l = new LeitorDeMaos();
    expect(rodar(l, 0, 60, () => [mao(0.5, 0.5, false)]).gestos).toEqual([]);
    // Aberta só por um quadro ainda não conta.
    const x = new LeitorDeMaos();
    const a = rodar(x, 0, 3, () => [mao(0.5, 0.5, true)]);
    expect(rodar(x, a.t, 30, () => [mao(0.5, 0.5, false)]).gestos).toEqual([]);
  });

  it('um quadro errado do modelo não solta, e sumir por pouco tempo também não', () => {
    const l = new LeitorDeMaos();
    const a = rodar(l, 0, 15, () => [mao(0.4, 0.46, true)]);
    const b = rodar(l, a.t, 40, (i) => (i === 10 ? [mao(0.4, 0.46, true)] : i > 20 && i < 28 ? [] : [mao(0.4, 0.46, false)]));
    expect(nomes(b.gestos)).toBe('pegar mover');
    const c = rodar(l, b.t, 20, () => []);
    expect(nomes(c.gestos)).toBe('soltar');
    expect(c.maos).toEqual([null, null]);
  });

  it('com as duas fechadas muda o tamanho, e soltar uma não dá tranco', () => {
    const l = new LeitorDeMaos();
    const a = rodar(l, 0, 15, () => [mao(0.4, 0.46, true), mao(0.6, 0.46, true)]);
    const b = rodar(l, a.t, 10, () => [mao(0.4, 0.46, false), mao(0.6, 0.46, true)]);
    const c = rodar(l, b.t, 10, () => [mao(0.4, 0.46, false), mao(0.6, 0.46, false)]);
    expect(c.gestos.at(-1)!.f).toBeCloseTo(1, 1);
    const d = rodar(l, c.t, 40, (i) => [mao(0.4 - Math.min(i, 20) * 0.005, 0.46, false), mao(0.6 + Math.min(i, 20) * 0.005, 0.46, false)]);
    const grande = d.gestos.at(-1)!;
    expect(grande.f).toBeGreaterThan(1.8);
    expect(grande.f).toBeLessThan(2.1);
    // A primeira abre: a segunda segue segurando, no mesmo lugar e com o mesmo tamanho.
    const e = rodar(l, d.t, 10, () => [mao(0.3, 0.46, true), mao(0.7, 0.46, false)]);
    expect(nomes(e.gestos)).toBe('mover');
    expect(e.gestos.at(-1)!.f).toBeCloseTo(grande.f, 1);
    expect(Math.abs(e.gestos.at(-1)!.x - grande.x)).toBeLessThan(0.03);
    expect(nomes(rodar(l, e.t, 10, () => [mao(0.3, 0.46, true), mao(0.7, 0.46, true)]).gestos)).toBe('mover soltar');
  });

  it('parada, a mão não treme na tela, e a de alguém lá atrás não conta', () => {
    const l = new LeitorDeMaos();
    const xs: number[] = [];
    let t = 0;
    for (let i = 0; i < 90; i++) { t += 33; const q = l.quadro(t, [mao(0.5 + (i % 2 ? 0.004 : -0.004), 0.46, true)]); if (i > 30) xs.push(q.maos[0]!.x); }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.005);
    expect(new LeitorDeMaos().quadro(33, [mao(0.5, 0.5, true, 0.03)]).maos).toEqual([null, null]);
  });
});

describe('na área de trabalho', () => {
  const dois = [{ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 200, width: 1280, height: 720 }];
  it('a tela inteira são todos os monitores juntos', () => {
    expect(nosMonitores({ x: 0, y: 0 }, dois)).toEqual({ x: 0, y: 0 });
    expect(nosMonitores({ x: 1, y: 0.5 }, dois)).toEqual({ x: 3199, y: 540 });
  });
  it('nunca cai em um canto onde não há monitor', () => { expect(nosMonitores({ x: 1, y: 0 }, dois)).toEqual({ x: 3199, y: 200 }); });
  it('confere o que a página da câmera manda', () => {
    expect(lerQuadro({ maos: [{ x: 0.1, y: 0.2, fechada: true, extra: 1 }], gestos: [{ fazer: 'mover', x: 0, y: 1, f: 1 }] })).toEqual({ maos: [{ x: 0.1, y: 0.2, fechada: true }], gestos: [{ fazer: 'mover', x: 0, y: 1, f: 1 }] });
    expect(lerQuadro({ maos: [null, { x: 0, y: 0 }], gestos: [] })).toEqual({ maos: [null, { x: 0, y: 0, fechada: false }], gestos: [] });
    for (const ruim of [null, {}, { maos: [{ x: 2, y: 0 }], gestos: [] }, { maos: [], gestos: [{ fazer: 'clicar', x: 0, y: 0, f: 1 }] }, { maos: [], gestos: [{ fazer: 'mover', x: 0, y: NaN, f: 1 }] }, { maos: [], gestos: [{ fazer: 'mover', x: 0, y: 0, f: 99 }] }]) expect(lerQuadro(ruim)).toBeNull();
  });
});

describe('por voz', () => {
  const ligar = ['controla com a mão', 'Quero controlar as janelas com a mão', 'liga o controle com a mão', 'liga a câmera', 'liga a câmera pra eu usar a mão', 'deixa eu usar as mãos', 'modo mão', 'mover as janelas com as mãos', 'ativa o controle por gestos', 'controlar o pc com a mão pela webcam', 'pode ligar a webcam por favor'];
  const desligar = ['desliga a câmera', 'desliga o controle com a mão', 'para de controlar com a mão', 'fecha a webcam', 'sai do modo mão', 'para de ver a minha mão', 'desliga a minha câmera'];
  it('liga e desliga', () => {
    for (const f of ligar) expect(interpretarMao(f), f).toEqual({ acao: 'mao', args: { fazer: 'ligar' } });
    for (const f of desligar) expect(interpretarMao(f), f).toEqual({ acao: 'mao', args: { fazer: 'desligar' } });
  });
  it('não confunde com outros assuntos', () => {
    for (const f of ['me dá uma mão com esse código', 'qual a melhor câmera para gravar vídeo?', 'abre a pasta câmera', 'escreve à mão', 'liga a câmera do carro', 'não desliga a câmera', 'fecha o Chrome', 'quanto custa uma webcam']) expect(interpretarMao(f), f).toBeNull();
  });
  it('ajusta a velocidade e troca de câmera', () => {
    expect(interpretarMao('deixa a mão mais rápida')).toEqual({ acao: 'ajustar', args: { opcao: 'mao', valor: 'mais rapida' } });
    expect(interpretarMao('usa a outra câmera')).toEqual({ acao: 'ajustar', args: { opcao: 'mao', valor: 'outra camera' } });
    expect(lerMudancaDaMao('mais rapida', MAO)!.m).toEqual({ alcance: 1.2 });
    expect(lerMudancaDaMao('mais devagar', MAO)!.m).toEqual({ alcance: 0.8 });
    expect(lerMudancaDaMao('outra camera', MAO)!.m).toEqual({ camera: 1 });
    expect(lerMudancaDaMao('primeira camera', { ...MAO, camera: 3 })!.m).toEqual({ camera: 0 });
    expect(lerMudancaDaMao('azul', MAO)).toBeNull();
  });
  it('só começa depois do cartão', () => {
    let vezes = 0;
    const m = new Mao(() => { vezes++; });
    expect(() => m.comecar()).toThrow();
    m.pedir(); m.comecar();
    expect(m.ligada).toBe(true);
    expect(() => m.pedir()).toThrow(/já está ligado/);
    expect(m.parar()).toBe(true);
    expect(m.parar()).toBe(false);
    expect(vezes).toBe(3);
  });
});
