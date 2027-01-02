import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { avisarPrecos, conferirComparacao, conferirOpcao, contarComparacao, escreverOpcoes, falaDele, lerDito, lerEscolha, lerOpcoes, maisBarata, precoDito, precosSemFonte, produtosDe, querComparar, repetidas, tituloDaCompra, type Comparacao } from '../nucleo/comparar';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import type { Args } from '../nucleo/esquema';
import { ferramentaDeComparar } from '../nucleo/ferramentas/comparar';
import { ferramentasDaInternet, type Rede } from '../nucleo/ferramentas/internet';
import { Registro, type Contexto } from '../nucleo/ferramentas/registro';
import type { Leitura } from '../nucleo/paginasVigiadas';
import type { DoServidor } from '../nucleo/protocolo';
import { erroPorStatus, type Passo, type PedidoPasso } from '../nucleo/provedores/tipos';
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
  it('uma lista em JSON também serve, e o que não tem endereço fica de fora', () => {
    expect(lerOpcoes(JSON.stringify([{ nome: 'A', url: 'https://a.com/1', preco: 19.9, bom: ['x'] }, { nome: 'sem endereço' }, 7]))).toEqual([{ nome: 'A', url: 'https://a.com/1', dito: { centavos: 1990, moeda: 'BRL', certo: false }, bom: ['x'], ruim: [] }]);
    expect(lerOpcoes('nada aqui')).toEqual([]);
  });
  it('o número da opção não é o nome, e um ponto vai para o lado que ele diz', () => {
    expect(lerOpcoes('1 | JLab Go | https://a.com/p/1 | bom: leve\n2 | https://b.com/p/2 | preço - 99 | bom: ruim - som abafado; pros: barato\nOpção 3. | https://c.com/p/3')).toEqual([
      { nome: 'JLab Go', url: 'https://a.com/p/1', bom: ['leve'], ruim: [] },
      { nome: '', url: 'https://b.com/p/2', dito: { centavos: 9900, moeda: 'BRL', certo: false }, bom: ['barato'], ruim: ['som abafado'] },
      { nome: '', url: 'https://c.com/p/3', bom: [], ruim: [] },
    ]);
    expect(lerOpcoes(JSON.stringify([{ nome: 2, url: 'https://b.com/2' }, { url: 'https://c.com/3' }])).map((o) => o.nome)).toEqual(['', '']);
    expect(lerOpcoes('iPhone 15 | https://a.com/p/1\n206 | https://b.com/p/2').map((o) => o.nome)).toEqual(['iPhone 15', '206']);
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
    expect(precoDito(o)).toEqual({ valor: 'R$ 199', nota: 'Lido na página agora' });
  });
  it('sem conseguir ler, o preço da pesquisa aparece dizendo que não foi conferido', () => {
    expect(precoDito(conferirOpcao(alfa, null, false))).toEqual({ valor: 'R$ 249,90', nota: 'Da pesquisa, sem conferir: não consegui abrir a loja' });
    expect(precoDito(conferirOpcao(beta, leitura('Fone Beta Pro', null), false))).toEqual({ valor: 'Sem preço', nota: 'A loja não mostra o preço para mim' });
  });
  it('a página de outra coisa, ou a mesma para duas opções, não dá preço a ninguém', () => {
    expect(conferirOpcao(alfa, leitura('Página não encontrada', 10), false)).toMatchObject({ sem: 'outra' });
    expect(conferirOpcao(alfa, leitura('Loja', null, { texto: 'Olá! Para continuar, acesse a sua conta. Sou novo. Já tenho conta.' }), false)).toMatchObject({ sem: 'abrir' });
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
  it('a opção sem nome ganha o que a loja diz, e sem abrir a página ela sai', async () => {
    const r = await f.executar({ titulo: 'x', opcoes: '1 | https://loja-a.com.br/fone-alfa-20\n2 | https://loja-b.com.br/p/9\n3 | https://loja-c.com.br/gama' }, ctx());
    expect(r.comparacao?.opcoes).toMatchObject([{ nome: 'Fone Alfa 20', preco: { centavos: 21000 } }, { nome: 'Fone Beta Pro' }]);
    await expect(f.executar({ titulo: 'x', opcoes: '1 | https://loja-a.com.br/fone-alfa-20\n3 | https://loja-c.com.br/gama' }, ctx())).rejects.toThrow('nome de cada produto');
  });
  it('preço que ninguém leu não entra como pesquisa, e opção inventada sai', async () => {
    const opcoes = 'Fone Gama | https://loja-c.com.br/gama | preço: 129\nFone Delta | https://loja-d.com.br/Delta/dp/B09ZLS3VQ5 | preço: 249\nFone Zeta | https://loja-e.com.br/zeta | preço: 199\nFone Beta Pro | https://loja-b.com.br/p/9';
    const leu = () => ['qual o melhor fone até R$ 300', 'Fone Gama por R$ 129,00 (https://www.loja-c.com.br/gama)\nDelta: https://loja-d.com.br/fone-delta/dp/B09ZLS3VQ5?tag=x'], r = await f.executar({ titulo: 'x', opcoes }, ctx({ leu }));
    expect(r.comparacao?.opcoes.map((o) => [o.nome, precoDito(o).valor])).toEqual([['Fone Gama', 'R$ 129'], ['Fone Delta', 'Sem preço'], ['Fone Beta Pro', 'R$ 180']]);
    expect(r.texto).toContain('Deixei uma de fora, porque a página dela não apareceu em nada do que eu li.');
    await expect(f.executar({ titulo: 'x', opcoes: opcoes.split('\n').slice(1, 3).join('\n') }, ctx({ leu: () => [] }))).rejects.toThrow('sem inventar produto nem preço');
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

describe('os produtos que a pesquisa achou', () => {
  const f = (titulo: string, endereco: string) => ({ titulo, endereco });
  it('ficam só as páginas de produto, com o nome limpo e sem repetir', () => {
    const r = produtosDe([
      f('Teclado Redragon Kumara K552 | KaBuM!', 'https://www.kabum.com.br/produto/93000/teclado-redragon-kumara'),
      f('Amazon.com.br: Teclado Logitech G413 SE', 'https://www.amazon.com.br/Teclado-Logitech/dp/B09ZLS3VQ5?tag=x'),
      f('Teclado Logitech G413 SE - Amazon.com.br', 'https://www.amazon.com.br/outro/dp/B09ZLS3VQ6'),
      f('Teclado HyperX Alloy Origins', 'https://produto.mercadolivre.com.br/MLB-3456789012-teclado-hyperx-_JM'),
      f('Teclado Machenike K500', 'https://pt.aliexpress.com/item/1005006.html'),
      f('Teclado Husky Blizzard - Pichau', 'https://www.pichau.com.br/teclado-mecanico-husky-blizzard-rgb-abnt2'),
      f('Os 10 melhores teclados mecânicos de 2027', 'https://site.com/produtos/os-10-melhores'),
      f('Teclado Mecânico em Oferta', 'https://www.magazineluiza.com.br/teclado-mecanico/l/te'),
      f('Teclado mecânico', 'https://lista.mercadolivre.com.br/teclado-mecanico'),
      f('Teclado mecânico barato', 'https://www.amazon.com.br/s?k=teclado+mecanico'),
      f('Review do teclado', 'https://blog.com/reviews/teclado'), f('x', 'nada'),
    ]);
    expect(r.map((o) => o.nome)).toEqual(['Teclado Redragon Kumara K552', 'Teclado Logitech G413 SE', 'Teclado HyperX Alloy Origins', 'Teclado Machenike K500', 'Teclado Husky Blizzard']);
    expect(lerOpcoes(escreverOpcoes(r)).map((o) => [o.nome, o.url])).toEqual(r.map((o) => [o.nome, o.url]));
  });
  it.each([['compara um teclado mecânico barato pra mim', 'Teclado mecânico barato'], ['Menoli, pesquisa pra mim os melhores fones até R$ 300?', 'Melhores fones até R$ 300'], ['qual o melhor monitor custo benefício', 'Qual o melhor monitor custo benefício'], ['compara', 'Compara']])('%s', (p, t) => expect(tituloDaCompra(p)).toBe(t));
});

describe('o preço que ninguém leu', () => {
  const lido = ['melhor fone até 300 reais', 'Kaidi KD-771\nR$ 40,90 na loja\nA partir de R$ 289\n{"price":"1299.90"}', '- P30i (blog.com): R$ 269. Da pesquisa, sem conferir: não consegui abrir a loja.'];
  it.each([
    ['O Kaidi custa R$ 41 e o outro, a partir de R$ 289,00.', []], ['Cabe nos 300 reais, e o Pro sai por R$ 1.299,90.', []], ['O P30i está por R$ 269 e o P20i por 149 reais.', ['R$ 269', '149 reais']],
    ['O Kaidi sai R$ 248 mais barato, uma diferença de R$ 248.', []], ['Os dois juntos dão R$ 329.', []], ['Custa R$ 1,3 mil ou R$ 5 mil.', ['R$ 5 mil']], ['Tem 50 mm e 35 horas de bateria.', []],
  ])('%s', (r, soltos) => expect(precosSemFonte(r, lido)).toEqual(soltos));
  it('o aviso', () => {
    expect(avisarPrecos([])).toBe('');
    expect(avisarPrecos(['R$ 269'])).toBe('O preço de R$ 269 eu não achei em nenhuma página que li. Confira na loja antes de comprar.');
    expect(avisarPrecos(['R$ 269', 'R$ 149'])).toBe('Estes preços eu não achei: R$ 269, R$ 149. Eles não estão em nenhuma página que li. Confira na loja antes de comprar.');
  });
});

describe('a IA que pesquisa e não monta a tabela', () => {
  const lojas = ['alfa', 'beta', 'gama'].map((n, i) => ({ titulo: `Teclado ${n} ${i + 1}0 | Loja`, endereco: `https://loja-${n}.com.br/produto/${i}1/teclado-${n}`, resumo: '' }));
  const montar = (cerebro: string, roteiro: Array<Partial<Passo> | Error>, achados = lojas, links?: Rede['links'], depois = achados) => {
    const deposito = new Deposito(), saiu: DoServidor[] = [], vistos: string[] = [];
    let buscas = 0;
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro, autonomo: 'sempre' }); });
    const registro = new Registro([
      ...ferramentasDaInternet({ ligada: () => true, comIa: () => true, abrirPesquisa: () => undefined, buscar: async () => { buscas++; return { quem: 'tavily', achados: buscas > 1 ? depois : achados }; }, ...(links ? { links } : {}), ler: async () => { throw new Error('fora'); } }),
      ferramentaDeComparar({ ligada: () => true, ler: async (url) => leitura(`Teclado ${/loja-(\w+)/.exec(url)![1]} ${/produto\/(\d)/.exec(url)![1]!.replace(/\d/, (x) => `${Number(x) + 1}0`)}`, 100 + url.length) }),
    ]);
    const a = new Assistente({ deposito, registro, emitir: (m) => { saiu.push(m); }, nomeProvedor: (i) => i, provedor: async () => ({ id: cerebro, listarModelos: async () => [], passo: async (p: PedidoPasso) => { vistos.push(JSON.stringify(p.mensagens.at(-1))); const proximo = roteiro.shift(); if (proximo instanceof Error) throw proximo; return { texto: '', chamadas: [], ...(proximo ?? { chamadas: [{ id: 'z', nome: 'pesquisar_na_web', args: { termo: `t${buscas}` } }] }) }; } }) as never });
    return { a, vistos, buscas: () => buscas, tabelas: () => saiu.filter((m) => m.tipo === 'comparacao'), resposta: () => saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])).at(-1) };
  };
  const pesquisa = { chamadas: [{ id: '1', nome: 'pesquisar_na_web', args: { termo: 'teclado mecânico' } }] };
  it('o app monta, e a conclusão vem depois', async () => {
    const t = montar('ollama', [pesquisa, { texto: 'Qual é o seu orçamento?' }, { texto: 'O alfa sai mais barato.' }]);
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(t.tabelas()).toMatchObject([{ comparacao: { titulo: 'Teclado mecânico barato', opcoes: [{ nome: 'Teclado alfa 10' }, { nome: 'Teclado beta 20' }, { nome: 'Teclado gama 30' }] } }]);
    expect(t.vistos.at(-1)).toMatch(/eu chamei com os produtos[\s\S]*Conteúdo externo/);
    expect(t.resposta()).toBe('Qual é o seu orçamento?\n\nO alfa sai mais barato.');
  });
  it('um preço que a IA inventou sai com o aviso, e o que a loja mostrou não', async () => {
    const t = montar('ollama', [pesquisa, { texto: '' }, { texto: 'O alfa sai por R$ 148 e o delta por R$ 99.' }]);
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(t.resposta()).toBe('O alfa sai por R$ 148 e o delta por R$ 99.\n\nO preço de R$ 99 eu não achei em nenhuma página que li. Confira na loja antes de comprar.');
  });
  it('um preço lido continua lido depois que a conversa encolheu para caber', async () => {
    const longo = lojas.map((l, i) => ({ ...l, resumo: `${'Um teclado com teclas macias e fio trancado, bom para quem escreve o dia todo. '.repeat(5)}Sai por R$ ${289 + i * 100},99.` }));
    const busca = (n: number) => ({ chamadas: [{ id: String(n), nome: 'pesquisar_na_web', args: { termo: `teclado ${n}` } }] });
    const t = montar('ollama', [busca(1), busca(2), { texto: '' }, erroPorStatus(413, 'Request too large for model'), { texto: 'O alfa está R$ 289, o gama R$ 489,99 e o delta R$ 77.' }], longo, undefined, lojas);
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(t.resposta()).toContain('O preço de R$ 77 eu não achei');
  });
  it('quem só pesquisa de novo para na terceira, e mesmo assim sai a tabela', async () => {
    const t = montar('ollama', []);
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(t.buscas()).toBe(2);
    expect(t.vistos.some((v) => v.includes('Você já pesquisou o bastante') && v.includes('Teclado beta 20 | https://loja-beta.com.br/produto/11/teclado-beta'))).toBe(true);
    expect(t.tabelas()).toHaveLength(1);
    expect(t.resposta()).toMatch(/^Comparei 3 opções/);
  });
  it('a pesquisa só trouxe listas: os produtos saem de dentro delas', async () => {
    const abertas: string[] = [];
    const t = montar('ollama', [pesquisa, { texto: 'Pronto.' }], [{ titulo: 'Teclados na Amazon', endereco: 'https://www.amazon.com.br/s?k=teclado', resumo: '' }, { titulo: 'Os melhores', endereco: 'https://blog.com/melhores', resumo: '' }, { titulo: 'KaBuM', endereco: 'https://www.kabum.com.br/busca/teclado', resumo: '' }], async (url) => {
      abertas.push(url);
      if (url.includes('kabum')) throw new Error('não deixou');
      return [{ titulo: 'Suporte para teclado', endereco: 'https://loja-suporte.com.br/produto/91/x' }, ...lojas];
    });
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(abertas).toEqual(['https://www.amazon.com.br/s?k=teclado', 'https://www.kabum.com.br/busca/teclado']);
    expect(t.tabelas()).toMatchObject([{ comparacao: { opcoes: [{ nome: 'Teclado alfa 10' }, { nome: 'Teclado beta 20' }, { nome: 'Teclado gama 30' }] } }]);
  });
  it('ela mandou matérias no lugar das lojas: o app troca pelas páginas de produto, e só quando ganha com isso', async () => {
    const materias = { chamadas: [{ id: '2', nome: 'comparar_compra', args: { titulo: 'Teclado', opcoes: 'Teclado top | https://blog.com/melhores\nTeclado bom | https://site.com/dicas' } }] };
    const t = montar('ollama', [pesquisa, materias, { texto: 'O alfa sai mais barato.' }], [{ titulo: 'Os melhores', endereco: 'https://blog.com/melhores', resumo: '' }, { titulo: 'Dicas', endereco: 'https://site.com/dicas', resumo: '' }, ...lojas]);
    await t.a.falar('1', 'compara um teclado mecânico barato pra mim');
    expect(t.tabelas().at(-1)).toMatchObject({ comparacao: { opcoes: [{ nome: 'Teclado alfa 10', preco: {} }, { nome: 'Teclado beta 20' }, { nome: 'Teclado gama 30' }] } });
    expect(t.vistos.at(-1)).toMatch(/páginas que você mandou não mostravam o preço[\s\S]*Conteúdo externo/);
    expect(t.resposta()).toBe('O alfa sai mais barato.');
  });
  it('sem dois produtos, ou sem querer comprar, a resposta dela fica', async () => {
    for (const [pedido, achados] of [['compara um teclado mecânico barato pra mim', lojas.slice(0, 1)], ['o que é um teclado mecânico?', lojas]] as const) {
      const t = montar('ollama', [pesquisa, { texto: 'É isso.' }], [...achados]);
      await t.a.falar('1', pedido);
      expect([t.tabelas(), t.resposta()]).toEqual([[], 'É isso.']);
    }
  });
});

it('o que voltou do disco é conferido', () => {
  const boa: Comparacao = { titulo: 't', quando: '2027-01-01T12:00:00.000Z', opcoes: [{ nome: 'A', url: 'https://a.com/', bom: [], ruim: [], disponivel: null, sem: 'preco' }, { nome: 'B', url: 'https://b.com/', bom: [], ruim: [], disponivel: true, preco: { centavos: 100, moeda: 'BRL', certo: true } }] };
  expect(conferirComparacao(boa)).toEqual(boa);
  expect(conferirComparacao({ ...boa, opcoes: [{ ...boa.opcoes[0], url: 'javascript:alert(1)' }, boa.opcoes[1]] })).toBeNull();
  expect(conferirComparacao(null)).toBeNull();
  expect(contarComparacao(boa).texto).toBe('Comparei 2 opções, e li o preço de 1 na loja.');
});
