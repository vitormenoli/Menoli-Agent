import { beforeEach, describe, expect, it } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeForma } from '../nucleo/ferramentas/formas';
import { FORMAS, interpretarForma, lerPecas, MAX_DESENHOS, MAX_PECAS, nuvemDe } from '../nucleo/formas';
import { interpretar } from '../nucleo/intencoes';
import type { Contexto, Resultado } from '../nucleo/ferramentas/registro';

let deposito: Deposito;
beforeEach(() => { deposito = new Deposito(); });
const usar = (nome: string, args = {}): Promise<Resultado> => (async () => ferramentasDeForma().find((f) => f.nome === nome)!.executar(args, { deposito } as Contexto))();
const cfg = () => deposito.ler().config;
const DRAGAO = 'esfera 0 0 0 1 1 2 #22aa55\nlinha 0 0 1 0 1 2 0.3; cone -0.6 0.5 0 0.2 1 0.8 0 0 30 espelho\n1. esfera -0.2 1 2 0.1 0.1 0.1 brilho espelho';

describe('desenho em texto', () => {
  it('lê peças por linha ou ponto e vírgula, com cor, brilho e espelho', () => {
    const r = lerPecas(DRAGAO);
    if ('erro' in r) throw new Error(r.erro);
    expect(r.pecas).toHaveLength(4);
    expect(r.pecas[0]).toMatchObject({ tipo: 'esfera', medida: [1, 1, 2], cor: '#22aa55' });
    expect(r.pecas[1]).toMatchObject({ tipo: 'linha', medida: [0, 1, 2], grossura: 0.3 });
    expect(r.pecas[2]).toMatchObject({ giro: [0, 0, 30], espelho: true });
    expect(r.pecas[3]!.brilho).toBe(true);
  });
  it.each([['', 'vazio'], ['dragao 1 2 3', 'não existe'], ['esfera 0 0 0 1', '6 números'], ['esfera 0 0 0 1 1 1 <script>', 'não entendi'], [Array(MAX_PECAS + 1).fill('esfera 0 0 0 1 1 1').join('\n'), 'no máximo']])('recusa %#', (t, motivo) => {
    const r = lerPecas(t);
    expect('erro' in r && r.erro).toContain(motivo);
  });
});

describe('pontos', () => {
  const casos = [...FORMAS.map((f) => f.id), 'd-1'];
  it.each(casos)('%s cabe dentro dos anéis e não tem ponto quebrado', (id) => {
    const v = nuvemDe(id, [{ id: 'd-1', nome: 'Dragão', pecas: DRAGAO.replace(/1 1 2/, '9 1 20') }], 3000);
    expect(v.pos).toHaveLength(9000);
    expect([...v.pos, ...v.dir, ...v.cor].every(Number.isFinite)).toBe(true);
    let longe = 0;
    for (let i = 0; i < 9000; i += 3) longe = Math.max(longe, Math.hypot(v.pos[i]!, v.pos[i + 1]!, v.pos[i + 2]!));
    expect(longe).toBeLessThan(1.9);
    expect(longe).toBeGreaterThan(1.5);
    expect(v.esfera).toBe(id === 'esfera');
  });
  it('desenho apagado ou estragado vira a esfera', () => {
    expect(nuvemDe('d-sumiu', [], 100).esfera).toBe(true);
    expect(nuvemDe('d-2', [{ id: 'd-2', nome: 'X', pecas: 'lixo' }], 100).esfera).toBe(true);
  });
});

describe('falando', () => {
  it.each([['vira um gato', 'Gato'], ['Vira uma galáxia!', 'Galáxia'], ['muda sua forma para DNA', 'DNA'], ['se transforma em um robô', 'Robô'], ['volta a ser a esfera', 'Esfera'], ['volta pra forma normal', 'Esfera'], ['vira o personagem', 'Personagem'], ['fica com forma de coração', 'Coração'], ['muda de forma', 'outra']])('%s', (t, forma) => {
    expect(interpretar(t, new Date())).toEqual({ acao: 'mudar_forma', args: { forma } });
  });
  it.each(['vira um dragão', 'volta para o normal', 'vira a página', 'transforma isso em uma lista', 'fica azul'])('%s não é forma pronta', (t) => expect(interpretarForma(t)).toBeNull());
  it('conhece os desenhos dele pelo nome', () => expect(interpretarForma('vira o dragão', [{ id: 'd-1', nome: 'Dragão', pecas: '' }])).toEqual({ acao: 'mudar_forma', args: { forma: 'Dragão' } }));
});

describe('ferramentas', () => {
  it('muda e desfaz, inclusive o personagem', async () => {
    expect(cfg()).toMatchObject({ corpo: 'nucleo', forma: 'esfera' });
    await usar('mudar_forma', { forma: 'gato' });
    const r = await usar('mudar_forma', { forma: 'personagem' });
    expect(cfg().corpo).toBe('avatar');
    await r.desfazer!();
    expect(cfg()).toMatchObject({ corpo: 'nucleo', forma: 'gato' });
    await expect(usar('mudar_forma', { forma: 'dragão' })).rejects.toThrow('se_desenhar');
  });
  it('se desenha, refaz com o mesmo nome e apaga', async () => {
    const r = await usar('se_desenhar', { nome: 'dragão', pecas: DRAGAO });
    const [d] = deposito.ler().desenhos;
    expect(d!.nome).toBe('Dragão');
    expect(cfg().forma).toBe(d!.id);
    await usar('se_desenhar', { nome: 'Dragao', pecas: 'esfera 0 0 0 1 1 1' });
    expect(deposito.ler().desenhos).toHaveLength(1);
    const apagou = await usar('apagar_desenho', { nome: 'dragao' });
    expect(cfg().forma).toBe('esfera');
    await apagou.desfazer!();
    expect(deposito.ler().desenhos).toHaveLength(1);
    expect(r.texto).toContain('Dragão');
  });
  it('desenho errado volta com o motivo e não muda nada', async () => {
    await expect(usar('se_desenhar', { nome: 'x', pecas: 'esfera 1' })).rejects.toThrow('Corrija');
    expect(cfg().forma).toBe('esfera');
  });
  it('tem limite de desenhos', async () => {
    for (let i = 0; i < MAX_DESENHOS; i++) await usar('se_desenhar', { nome: `Bicho ${i}`, pecas: 'esfera 0 0 0 1 1 1' });
    await expect(usar('se_desenhar', { nome: 'Mais um', pecas: 'esfera 0 0 0 1 1 1' })).rejects.toThrow('apagar');
  });
});
