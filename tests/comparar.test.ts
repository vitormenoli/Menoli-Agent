import { describe, expect, it } from 'vitest';
import { conferirComparacao, conferirOpcao, contarComparacao, falaDele, lerDito, lerEscolha, lerOpcoes, maisBarata, precoDito, querComparar, repetidas, type Comparacao } from '../nucleo/comparar';
import type { Args } from '../nucleo/esquema';
import { ferramentaDeComparar } from '../nucleo/ferramentas/comparar';
import type { Contexto } from '../nucleo/ferramentas/registro';
import type { Leitura } from '../nucleo/paginasVigiadas';
import { sitesDe } from '../nucleo/regras';

const leitura = (titulo: string, reais: number | null, mais: Partial<Leitura> = {}): Leitura => ({ titulo, texto: `${titulo} com entrega rápida`, preco: reais === null ? null : { centavos: reais * 100, moeda: 'BRL', certo: true }, disponivel: null, ...mais });
const LINHAS = `1. Fone Alfa 20 | https://loja-a.com.br/fone-alfa-20 | preço: R$ 249,90 | bom: bateria de 40 h; leve | ruim: sem cancelamento de ruído.
- **Fone Beta Pro** | https://loja-b.com.br/p/9 | pontos bons: cancela o ruído
Fone Gama | https://loja-c.com.br/gama | contras: caro; grande`;

describe('quem quer comparar', () => {
  it.each(['compara um teclado mecânico barato pra mim', 'qual o melhor fone até 300 reais?', 'vale mais a pena comprar o Kindle ou o Kobo?', 'melhor custo benefício em monitor'])('%s', (t) => expect(querComparar(t)).toBe(true));
  it.each(['compara esses dois arquivos', 'qual o melhor jeito de aprender Rust?', 'quanto tá o dólar?', 'onde eu comprei o teclado?'])('%s: não', (t) => expect(querComparar(t)).toBe(false));
});

describe('o que a IA mandou', () => {
  it('uma opção por linha, com ou sem marcador, na ordem que vier', () => {
    expect(lerOpcoes(LINHAS)).toEqual([
      { nome: 'Fone Alfa 20', url: 'https://loja-a.com.br/fone-alfa-20', dito: { centavos: 24990, moeda: 'BRL', certo: false }, bom: ['bateria de 40 h', 'leve'], ruim: ['sem cancelamento de ruído'] },
      { nome: 'Fone Beta Pro', url: 'https://loja-b.com.br/p/9', bom: ['cancela o ruído'], ruim: [] },
      { nome: 'Fone Gama', url: 'https://loja-c.com.br/gama', bom: [], ruim: ['caro', 'grande'] },
    ]);
  });
  it('uma lista em JSON também serve, e o que não tem nome ou endereço fica de fora', () => {
    expect(lerOpcoes(JSON.stringify([{ nome: 'A', url: 'https://a.com/1', preco: 19.9, bom: ['x'] }, { nome: 'sem endereço' }, { url: 'https://b.com/2' }, 7]))).toEqual([{ nome: 'A', url: 'https://a.com/1', dito: { centavos: 1990, moeda: 'BRL', certo: false }, bom: ['x'], ruim: [] }]);
    expect(lerOpcoes('nada aqui')).toEqual([]);
  });
  it('o preço dito', () => {
    expect(lerDito('US$ 20')).toMatchObject({ centavos: 2000, moeda: 'USD' });
    expect(lerDito('1.299,90')).toMatchObject({ centavos: 129990, moeda: 'BRL' });
    expect(lerDito('a combinar')).toBeUndefined();
  });
  it('a escolha só ganha nome quando é uma das opções', () => {
    const o = lerOpcoes(LINHAS);
    expect(lerEscolha('Fone Beta Pro: porque cancela o ruído', o)).toBe('Fone Beta Pro');
    expect(lerEscolha('Fone Zeta: o melhor', o)).toBeUndefined();
    expect(lerEscolha('  ', o)).toBeUndefined();
  });
});

describe('o que vale é o que eu li', () => {
  const [alfa, beta] = lerOpcoes(LINHAS) as [ReturnType<typeof lerOpcoes>[number], ReturnType<typeof lerOpcoes>[number]];
  it('o preço da loja passa na frente do que a pesquisa disse', () => {
    const o = conferirOpcao(alfa, leitura('Fone Alfa 20 preto', 199), false);
    expect(precoDito(o)).toEqual({ valor: 'R$ 199', nota: 'Lido na loja agora' });
  });
  it('sem conseguir ler, o preço da pesquisa aparece dizendo que não foi conferido', () => {
    expect(precoDito(conferirOpcao(alfa, null, false))).toEqual({ valor: 'R$ 249,90', nota: 'Da pesquisa, sem conferir: não consegui abrir a loja' });
    expect(precoDito(conferirOpcao(beta, leitura('Fone Beta Pro', null), false))).toEqual({ valor: 'Sem preço', nota: 'A loja não mostra o preço para mim' });
  });
  it('a página de outra coisa, ou a mesma para duas opções, não dá preço a ninguém', () => {
    expect(conferirOpcao(alfa, leitura('Página não encontrada', 10), false)).toMatchObject({ sem: 'outra' });
    expect(conferirOpcao(alfa, leitura('Fone Alfa 20', 10), true)).not.toHaveProperty('preco');
    expect(repetidas([alfa, beta, { ...beta, url: `${alfa.url}#b` }])).toEqual([true, false, true]);
    expect(falaDele('Fone Alfa 20', { titulo: 'Os melhores fones', texto: 'Fone Alfa 20 é leve' })).toBe(true);
  });
  it('a mais barata: só entre as lidas, com estoque e na mesma moeda', () => {
    const a = conferirOpcao(alfa, leitura('Fone Alfa 20', 199), false), b = conferirOpcao(beta, leitura('Fone Beta Pro', 300), false);
    expect(maisBarata([a, b])).toBe(a);
    expect(maisBarata([{ ...a, disponivel: false }, b])).toBeNull();
    expect(maisBarata([a])).toBeNull();
    expect(maisBarata([a, { ...b, preco: a.preco! }])).toBeNull();
    expect(maisBarata([a, { ...b, preco: { centavos: 100, moeda: 'USD', certo: true } }])).toBeNull();
  });
});

const ctx = (mais: Partial<Contexto> = {}): Contexto => ({ sinal: new AbortController().signal, origem: 'ia', pedido: '', conversa: 1, externo: true, ...mais }) as unknown as Contexto;
describe('a ferramenta', () => {
  const lojas: Record<string, Leitura | null> = { 'https://loja-a.com.br/fone-alfa-20': leitura('Fone Alfa 20', 210), 'https://loja-b.com.br/p/9': leitura('Fone Beta Pro', 180), 'https://loja-c.com.br/gama': null };
  const lidas: string[] = [];
  const f = ferramentaDeComparar({ ligada: () => true, agora: () => new Date('2027-01-01T12:00:00Z'), ler: async (url) => { lidas.push(url); const l = lojas[url]; if (!l) throw new Error('fora do ar'); return l; } });
  const args: Args = { titulo: 'Fone sem fio', opcoes: LINHAS, escolha: 'Fone Beta Pro: cancela o ruído' };
  it('lê cada loja uma vez e conta o que conferiu', async () => {
    const r = await f.executar(args, ctx());
    expect(lidas.sort()).toEqual(Object.keys(lojas).sort());
    expect(r).toMatchObject({ externo: true, texto: 'Comparei 3 opções, e li o preço de 2 na loja. A mais barata agora é Fone Beta Pro, por R$ 180.', comparacao: { titulo: 'Fone sem fio', escolha: 'Fone Beta Pro' } });
    expect(r.paraIa).toContain('Fone Gama (loja-c.com.br): Sem preço. Não consegui abrir a loja.');
    expect(conferirComparacao(JSON.parse(JSON.stringify(r.comparacao)))).toEqual(r.comparacao);
  });
  it('precisa de duas opções, e para quando a pessoa manda', async () => {
    await expect(f.executar({ titulo: 'x', opcoes: LINHAS.split('\n')[0]! }, ctx())).rejects.toThrow('pelo menos 2');
    await expect(f.executar(args, ctx({ sinal: AbortSignal.abort() }))).rejects.toThrow('Cancelado');
  });
  it('com conteúdo de fora na conversa, um endereço que ninguém viu pede a confirmação', () => {
    const quando = (vistos: string[], pedido = '') => ({ externo: true, ia: true, pedido, conversa: 1, vistos: new Set(vistos) }) as never;
    const exige = (q: never) => f.exigeSempre!(args, {} as never, q);
    expect(exige(quando([]))).toContain('não veio da pesquisa');
    const norma = (u: string) => u.replace('https://', '');
    expect([exige(quando(Object.keys(lojas))), exige(quando(Object.keys(lojas).map(norma)))]).toContain(null);
    expect(exige(quando([], Object.keys(lojas).join(' e ')))).toBeNull();
  });
  it('a regra de um site vale para cada opção', () => expect(sitesDe('comparar_compra', args)).toHaveLength(3));
});

it('o que voltou do disco é conferido', () => {
  const boa: Comparacao = { titulo: 't', quando: '2027-01-01T12:00:00.000Z', opcoes: [{ nome: 'A', url: 'https://a.com/', bom: [], ruim: [], disponivel: null, sem: 'preco' }, { nome: 'B', url: 'https://b.com/', bom: [], ruim: [], disponivel: true, preco: { centavos: 100, moeda: 'BRL', certo: true } }] };
  expect(conferirComparacao(boa)).toEqual(boa);
  expect(conferirComparacao({ ...boa, opcoes: [{ ...boa.opcoes[0], url: 'javascript:alert(1)' }, boa.opcoes[1]] })).toBeNull();
  expect(conferirComparacao(null)).toBeNull();
  expect(contarComparacao(boa).texto).toBe('Comparei 2 opções, e li o preço de 1 na loja.');
});
