import { describe, expect, it } from 'vitest';
import { Folego, intervaloMinimo, semPlaca } from '../src/cena/folego';

const correr = (f: Folego, ms: number, segundos: number): number => { let mudou = 0; for (let t = 0; t < segundos * 1000; t += ms) if (f.passou(ms)) mudou++; return mudou; };
/** Quadros lentos até descer um degrau. */
const engasgar = (f: Folego): void => { for (let i = 0; i < 60; i++) if (f.passou(60)) return; };

describe('fôlego da cena', () => {
  it('na velocidade normal fica onde a pessoa escolheu', () => {
    const f = new Folego('alta');
    expect(correr(f, 16.7, 300)).toBe(0);
    expect(f.nivel).toBe('alta');
    // Uma tela de 30 Hz não está engasgando.
    expect(correr(f, 33, 60)).toBe(0);
  });
  it('desce um degrau por vez quando engasga, até o mínimo', () => {
    const f = new Folego('normal');
    expect(correr(f, 80, 2)).toBe(1);
    expect(f.nivel).toBe('leve');
    correr(f, 80, 10);
    expect(f.nivel).toBe('minima');
  });
  it('sobe de novo quando sobra, e nunca passa da escolha', () => {
    const f = new Folego('normal');
    correr(f, 60, 1.5);
    expect(f.nivel).toBe('leve');
    correr(f, 16.7, 62);
    expect(f.nivel).toBe('normal');
    correr(f, 16.7, 600);
    expect(f.nivel).toBe('normal');
  });
  it('quem sobe e engasga logo espera o dobro para tentar outra vez', () => {
    const f = new Folego('normal');
    engasgar(f);
    correr(f, 16.7, 62);
    expect(f.nivel).toBe('normal');
    engasgar(f);
    expect(f.nivel).toBe('leve');
    correr(f, 16.7, 100);
    expect(f.nivel).toBe('leve');
    correr(f, 16.7, 25);
    expect(f.nivel).toBe('normal');
  });
  it('janela coberta não conta como lentidão', () => {
    const f = new Folego('alta');
    expect(correr(f, 1000, 300)).toBe(0);
    expect(f.nivel).toBe('alta');
  });
  it('sem placa de vídeo começa no mínimo e fica nele; recomeçar volta ao começo', () => {
    expect(semPlaca('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)))')).toBe(true);
    expect(semPlaca('Microsoft Basic Render Driver')).toBe(true);
    expect(semPlaca('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)')).toBe(false);
    const f = new Folego('alta', true);
    correr(f, 16.7, 200);
    expect(f.nivel).toBe('minima');
    const g = new Folego('alta');
    correr(g, 80, 2);
    g.recomecar('normal');
    expect(g.nivel).toBe('normal');
  });
});

describe('o que desenhar em cada volta', () => {
  it('quem cochilou desenha sempre: 30 ms depois do último ainda vale', () => {
    expect(30).toBeGreaterThanOrEqual(intervaloMinimo('alta', true, true));
    expect(30).toBeGreaterThanOrEqual(intervaloMinimo('normal', true, true));
  });
  it('sem cochilo, cada nível tem o seu limite', () => {
    expect(intervaloMinimo('minima', true, false)).toBe(95);
    expect(intervaloMinimo('leve', false, false)).toBe(31);
    expect(intervaloMinimo('leve', true, false)).toBe(31);
    expect(intervaloMinimo('alta', false, false)).toBe(12);
  });
});
