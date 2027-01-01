import { describe, expect, it } from 'vitest';
import { atalhosDaBarra } from '../nucleo/atalhos';
import { acharPronto, escreverPronto, lerValores, oQueFalta, prontosDe, type ComandoPronto } from '../nucleo/conectores/prontos';
import { SEM_HABILIDADES } from '../nucleo/habilidades';

const campo = (nome: string, precisa = false) => ({ nome, titulo: nome, descricao: '', precisa });
const revisar: ComandoPronto = { nome: 'code_review', titulo: 'Revisar código', descricao: 'Procura problemas', campos: [campo('code', true), campo('tom')] };
const conectores = [{ id: 'gh', nome: 'Meu GitHub', ligado: true }, { id: 'gh2', nome: 'meu github', ligado: true }, { id: 'off', nome: 'Off', ligado: false }];
const prontos = prontosDe(conectores, () => [revisar]);

describe('os comandos que os conectores trazem', () => {
  it('cada um ganha uma barra só dele, e um conector desligado não oferece nada', () => {
    expect(prontos.map((p) => p.barra)).toEqual(['meu-github-code-review', 'meu-github-code-review-2']);
  });

  it.each([
    ['um texto solto', { code: 'um texto solto' }],
    ['code=abc tom=calmo', { code: 'abc', tom: 'calmo' }],
    ['tom="bem calmo" olha isto aqui', { tom: 'bem calmo', code: 'olha isto aqui' }],
    ['CODE=a', { code: 'a' }],
    // Uma conta ou um endereço dentro do texto não é um campo.
    ['veja https://a.com/?x=1 e y = 2', { code: 'veja https://a.com/?x=1 e y = 2' }],
    ['code=a sobra=1', { code: 'a', tom: 'sobra=1' }],
    ['', {}],
  ])('lê os valores de: %s', (resto, valores) => { expect(lerValores(resto, revisar.campos)).toEqual(valores); });

  it('o que a tela preenche volta igual', () => {
    const valores = { code: 'linha "um"\nlinha = dois \\ três', tom: 'sério' };
    expect(acharPronto(escreverPronto('meu-github-code-review', valores), prontos)).toMatchObject({ valores, faltam: [] });
  });

  it('diz o que falta e como escrever', () => {
    const x = acharPronto('/Meu-GitHub-code-review tom=calmo', prontos)!;
    expect(x.faltam.map((c) => c.nome)).toEqual(['code']);
    expect(oQueFalta(x.p, x.faltam)).toBe('Falta dizer code. Escreva assim: /meu-github-code-review code="…"');
    for (const t of ['/outra-coisa', 'meu-github-code-review', '/planejar x', '/home/eu']) expect(acharPronto(t, prontos), t).toBeNull();
  });

  it('aparecem quando a pessoa digita a barra, só no computador', () => {
    const r = { aparelho: undefined, projetos: [], projeto: '', rotinas: [], habilidades: SEM_HABILIDADES(), config: { conectores }, conectores: { gh: { prontos: [revisar] } } } as never;
    expect(atalhosDaBarra(r).find((a) => a.id === 'meu-github-code-review')).toMatchObject({ dica: 'Meu GitHub: Procura problemas', faz: { tipo: 'pronto' } });
    expect(atalhosDaBarra({ ...(r as object), aparelho: {} } as never).some((a) => a.faz.tipo === 'pronto')).toBe(false);
  });
});
