import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import { ferramentaDeVigiarPagina, paginasNaTela, PaginasVigiadas } from '../nucleo/ferramentas/paginasVigiadas';
import type { Args } from '../nucleo/esquema';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentasDeVigia, Vigia, type AvisoVigia } from '../nucleo/ferramentas/vigia';
import { interpretar } from '../nucleo/intencoes';
import { textoDoHtml } from '../nucleo/pagina';
import { comparar, daquiA, FALHAS_ATE_PARAR, falarPreco, falhou, lerParaVigiar, lerValor, MAX_PAGINAS, paginasDoDisco, type Leitura, type PaginaVigiada } from '../nucleo/paginasVigiadas';
import { armazemDePaginas } from '../servidor/paginasVigiadas';

const ler = (html: string): Leitura => { const { titulo, texto } = textoDoHtml(html); return lerParaVigiar(html, titulo, texto); };
const p = (t: string) => interpretar(t, new Date(2027, 0, 1, 15));

describe('preço', () => {
  it.each([['1.299,90', 129_990], ['1299.90', 129_990], ['1,299.90', 129_990], ['R$ 1.299', 129_900], ['299', 29_900], ['299,9', 29_990], ['1.234.567,00', 123_456_700], ['0', null], ['', null], ['abc', null], ['12.', 1200]])('%s', (t, v) => expect(lerValor(t)).toBe(v));
  it('falado', () => { expect(falarPreco({ centavos: 129_990, moeda: 'BRL' })).toBe('R$ 1.299,90'); expect(falarPreco({ centavos: 30_000, moeda: 'USD' })).toBe('US$ 300'); expect(falarPreco({ centavos: 5, moeda: 'XYZ' })).toBe('XYZ 0,05'); });

  it('o que o site declara vale mais do que o escrito', () => {
    const l = ler('<title>Teclado</title><script type="application/ld+json">{"@graph":[{"@type":"Product","offers":{"@type":"Offer","price":"299.90","priceCurrency":"BRL","availability":"https://schema.org/OutOfStock"}}]}</script><p>R$ 999,00</p>');
    expect(l).toMatchObject({ titulo: 'Teclado', preco: { centavos: 29_990, moeda: 'BRL', certo: true }, disponivel: false });
  });
  it('várias ofertas, número e faixa de preço', () => {
    expect(ler('<script type="application/ld+json">[{"@type":["Product"],"offers":[{"price":500,"availability":"InStock"},{"price":450.5,"availability":"OutOfStock"}]}]</script>')).toMatchObject({ preco: { centavos: 45_050 }, disponivel: true });
    expect(ler('<script type="application/ld+json">{"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":"99,90"}}</script>').preco?.centavos).toBe(9990);
  });
  it('etiqueta, e um JSON quebrado não atrapalha', () => {
    expect(ler('<script type="application/ld+json">{quebrado</script><meta property="product:price:amount" content="1299.90"><meta property="product:price:currency" content="USD">').preco).toEqual({ centavos: 129_990, moeda: 'USD', certo: true });
    expect(ler('<span itemprop="price" content="89.9">oi</span>').preco?.centavos).toBe(8990);
  });
  it('no texto, pula parcela, frete e o preço antigo', () => {
    expect(ler('<main><p>Frete R$ 19,90</p><p>De R$ 500,00 por R$ 399,90 ou 10x de R$ 39,99</p></main>').preco).toEqual({ centavos: 39_990, moeda: 'BRL', certo: false });
    expect(ler('<p>40% de desconto. Preço original: R$ 24,99. Preço com desconto: R$ 14,99.</p>').preco?.centavos).toBe(1499);
    expect(ler('<p>Garantia estendida de 12 meses R$ 6,00</p><p>Outras ofertas</p><p>Este produto, na cor preta, com entrega pela própria loja e nota fiscal: R$ 89,00</p>').preco?.centavos).toBe(8900);
    expect(ler('<div>{"x":[{"displayPrice":"R$ 1.023,34","priceAmount":1023.34,"a":1}]}</div>').preco).toEqual({ centavos: 102_334, moeda: 'BRL', certo: true });
    expect(ler('<div>-40%</div><div>R$ 24,99</div><div>R$ 14,99</div>').preco?.centavos).toBe(1499);
    expect(ler('<p>12x de R$ 10,00</p><p>nada</p>').preco).toBeNull();
  });
  it('uma página hostil não prende', () => {
    const t = performance.now();
    ler(`${'<script type="application/ld+json">'.repeat(3000)}${'<meta property="'.repeat(20_000)}`);
    lerParaVigiar('', '', 'R$ '.repeat(300_000));
    lerParaVigiar(`${'<script>'.repeat(100_000)}${'<a '.repeat(300_000)}${'<a price='.repeat(100_000)}`, '', '12x de R$ 10 '.repeat(5000));
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

const agora = new Date('2027-01-01T12:00:00Z');
const base: PaginaVigiada = { id: 'a', nome: 'Teclado', url: 'https://loja.com/t', espera: 'preco', cada: 60, criadaEm: agora.toISOString(), proxima: agora.toISOString(), falhas: 0 };
const valendo = (centavos: number, moeda = 'BRL'): Leitura => ({ titulo: '', texto: '', preco: { centavos, moeda, certo: true }, disponivel: null });
/** Lê duas vezes, porque a primeira só desconfia. */
const duas = (x: PaginaVigiada, l: Leitura) => { const a = comparar(x, l, agora); expect(a.aviso).toBeNull(); return comparar(a.pagina, l, agora); };

describe('comparar', () => {
  it('preço com limite: confirma, avisa uma vez e para', () => {
    const x = { ...base, limite: 30_000, preco: { centavos: 35_000, moeda: 'BRL', certo: true } };
    expect(comparar(x, valendo(31_000), agora).pagina).not.toHaveProperty('quase');
    const r = duas(x, valendo(29_990));
    expect(r.aviso?.texto).toBe('Teclado está por R$ 299,90. Antes era R$ 350.');
    expect(r.pagina.parada).toBe('cumprida');
  });
  it('sem limite: avisa cada valor menor, nunca o mesmo de novo', () => {
    const r = duas({ ...base, preco: { centavos: 100, moeda: 'BRL', certo: true } }, valendo(90));
    expect(r.aviso).not.toBeNull();
    expect(r.pagina.parada).toBeUndefined();
    const subiu = comparar(r.pagina, valendo(100), agora).pagina;
    const voltou = comparar(subiu, valendo(90), agora);
    expect([voltou.aviso, voltou.pagina.quase]).toEqual([null, undefined]);
    expect(duas(voltou.pagina, valendo(80)).aviso?.texto).toContain('R$ 0,80');
  });
  it('um erro de leitura de uma vez só não vira aviso, e outra moeda também não', () => {
    const x = { ...base, limite: 30_000, preco: { centavos: 35_000, moeda: 'BRL', certo: true } };
    expect(comparar(comparar(x, valendo(100), agora).pagina, valendo(35_000), agora)).toMatchObject({ aviso: null });
    expect(comparar({ ...x, quase: true }, valendo(6000, 'USD'), agora).aviso).toBeNull();
    expect(comparar({ ...x, quase: true }, { ...valendo(1), preco: null }, agora).aviso).toBeNull();
  });
  it('estoque e texto', () => {
    const l = (texto: string, disponivel: boolean | null = null): Leitura => ({ titulo: '', texto, preco: null, disponivel });
    expect(duas({ ...base, espera: 'voltar' }, l('', true)).aviso?.texto).toBe('Teclado voltou ao estoque.');
    expect(duas({ ...base, espera: 'aparecer', texto: 'Inscrições  abertas' }, l('As INSCRICOES abertas hoje')).pagina.parada).toBe('cumprida');
    expect(comparar({ ...base, espera: 'sumir', texto: 'esgotado', quase: true }, l('erro 500'), agora).aviso).toBeNull();
    expect(duas({ ...base, espera: 'sumir', texto: 'esgotado' }, l('a'.repeat(300))).aviso?.texto).toBe('"esgotado" não está mais em Teclado.');
  });
  it('qualquer mudança: diz o que entrou e saiu, sem contar números nem o que muda sozinho', () => {
    const l = (texto: string): Leitura => ({ titulo: '', texto, preco: null, disponivel: null });
    const x: PaginaVigiada = { ...base, espera: 'mudar', linhas: ['Edital 2026', 'Visitas: 10', 'Frase do dia: sol'], inquietas: ['frase do dia: chuva', 'frase do dia: sol'] };
    expect(comparar({ ...x, quase: true }, l('Edital 2026\nVisitas: 99\nFrase do dia: chuva'), agora).aviso).toBeNull();
    expect(duas(x, l('Resultado final\nVisitas: 11')).aviso?.texto).toBe('Teclado mudou. Entrou: "Resultado final". Saiu: "Edital 2026".');
  });
  it('erro: espera cada vez mais, para e avisa uma vez', () => {
    let x = base;
    const esperas: number[] = [], avisos: string[] = [];
    for (let i = 0; i < FALHAS_ATE_PARAR; i++) { const r = falhou(x, 'O site caiu.', agora); x = r.pagina; esperas.push(Date.parse(x.proxima) - +agora); if (r.aviso) avisos.push(r.aviso.texto); }
    expect(esperas[3]).toBeGreaterThan(esperas[0]! * 4);
    expect(esperas.at(-1)).toBeLessThanOrEqual(24 * 3_600_000 * 1.15);
    expect([x.parada, avisos.length, avisos[0]]).toEqual(['erros', 1, 'Tentei ler Teclado 8 vezes e não consegui, então parei de olhar. O site caiu.']);
    expect(comparar({ ...base, falhas: 3, motivo: 'x' }, valendo(1), agora).pagina).toMatchObject({ falhas: 0 });
  });
  it('a folga é só para mais', () => { expect(+new Date(daquiA(60, agora, 0)) - +agora).toBe(3_600_000); expect(+new Date(daquiA(60, agora, 1)) - +agora).toBe(4_140_000); });
});

describe('frases', () => {
  it.each([
    ['me avisa quando https://loja.com/teclado baixar de 300 reais', { espera: 'preco', limite: 300 }],
    ['me avisa quando https://loja.com/teclado ficar abaixo de R$ 1.299,90', { espera: 'preco', limite: 1299.9 }],
    ['avisa quando https://loja.com/teclado custar menos de 2 mil', { espera: 'preco', limite: 2000 }],
    ['me avisa quando o preço de https://loja.com/teclado baixar', { espera: 'preco' }],
    ['me avisa quando https://loja.com/teclado voltar ao estoque', { espera: 'voltar' }],
    ['me avisa se https://loja.com/teclado mudar', { espera: 'mudar' }],
    ['fica de olho em https://loja.com/teclado', { espera: 'mudar' }],
    ['vigia https://loja.com/teclado', { espera: 'mudar' }],
    ['me avisa quando aparecer "Inscrições abertas" em https://loja.com/teclado', { espera: 'aparecer', texto: 'Inscrições abertas' }],
    ['me avisa quando "esgotado" sumir de https://loja.com/teclado', { espera: 'sumir', texto: 'esgotado' }],
  ])('%s', (t, a) => expect(p(t)).toEqual({ acao: 'vigiar_pagina', args: { url: 'https://loja.com/teclado', ...a } }));
  it('o que não é isso segue como era', () => {
    expect(p('me avisa quando o download terminar')?.acao).toBe('vigiar');
    expect(p('resume o site https://loja.com/teclado')?.acao).toBe('ler_pagina');
    for (const t of ['me avisa quando esse teclado baixar de 300 reais', 'me avisa às 18h de olhar https://loja.com/teclado']) expect(p(t)?.acao).not.toBe('vigiar_pagina');
    expect(p('para de vigiar o teclado')).toEqual({ acao: 'parar_de_vigiar', args: { alvo: 'teclado' } });
    expect(p('para de vigiar o download')).toEqual({ acao: 'parar_de_vigiar', args: { alvo: 'download' } });
  });
});

describe('de ponta a ponta', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-paginas-'));
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));
  let n = 0, hora: number, html: string | Error, pedidos: string[], avisos: AvisoVigia[], ligada: boolean, arquivo: string, paginas: PaginasVigiadas;
  const abrir = () => new PaginasVigiadas({ armazem: armazemDePaginas(arquivo), ligada: () => ligada, ler: async (u) => { pedidos.push(u); if (html instanceof Error) throw html; return ler(html); }, avisar: (a) => avisos.push(a), agora: () => new Date(hora), entreMs: 1 });
  const nunca = new AbortController().signal;
  const loja = (v: string, estado = 'InStock') => `<title>Teclado K70</title><script type="application/ld+json">{"@type":"Product","offers":{"price":"${v}","priceCurrency":"BRL","availability":"${estado}"}}</script>`;
  const passar = async (min: number) => { hora += min * 60_000; await paginas.tique(); };
  const rodar = (a: Args) => ferramentaDeVigiarPagina(paginas).executar(a, { sinal: nunca } as Contexto);
  beforeEach(() => { hora = +agora; html = loja('350'); pedidos = []; avisos = []; ligada = true; arquivo = join(pasta, `${++n}.json`); paginas = abrir(); });

  it('a primeira conexão caiu: tenta mais uma vez, e uma recusa não insiste', async () => {
    html = new ErroFerramenta('Não consegui abrir essa página.');
    setTimeout(() => { html = loja('350'); }, 0);
    await rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 300 });
    expect(pedidos).toHaveLength(2);
    html = new ErroFerramenta('Esse site não deixou eu ler a página.');
    await expect(rodar({ url: 'https://loja.com/k71', espera: 'preco' })).rejects.toThrow('não deixou');
    expect(pedidos).toHaveLength(3);
  });
  it('do pedido ao aviso, passando por fechar e abrir', async () => {
    const r = await rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 300 });
    expect(r).toMatchObject({ externo: true, texto: 'Certo, vou olhar de hora em hora e te aviso quando chegar a R$ 300 ou menos. Agora está por R$ 350.' });
    await passar(30);
    expect(pedidos).toHaveLength(1);
    paginas = abrir();
    html = loja('299.90');
    await passar(45);
    expect(avisos).toEqual([]);
    await passar(5);
    expect(avisos).toEqual([{ titulo: 'De olho na página', certo: true, texto: 'Teclado K70 está por R$ 299,90. Antes era R$ 350.' }]);
    await passar(10_000);
    expect(pedidos).toHaveLength(3);
    expect(paginas.resumo()).toMatchObject([{ nome: 'Teclado K70', endereco: 'https://loja.com/k70', valor: 'R$ 299,90', mudou: avisos[0]!.texto, parada: 'cumprida' }]);
    expect(paginasNaTela(abrir().lista)[0]!.texto).toBe(avisos[0]!.texto);
  });
  it.each([['download do python', true], ['página do Python', true], ['python download', true], ['python.org', true], ['o preço', true], ['download do java', false], ['a tv', false], ['da página do', true]])('para pelo jeito de falar: %s', async (alvo, sai) => {
    html = '<title>Download Python | Python.org</title><p>A versão 3.14 está pronta para baixar hoje, para Windows, macOS e Linux, com as notas de tudo que mudou.</p>';
    await paginas.criar('https://www.python.org/downloads/', 'mudar', {}, nunca);
    expect(paginas.tirar(alvo)).toHaveLength(sai ? 1 : 0);
  });
  it('olharAgora só lê', async () => {
    const x = await paginas.criar('https://loja.com/k70', 'preco', { limite: 30_000 }, nunca), antes = readFileSync(arquivo, 'utf8');
    html = loja('280');
    expect(await paginas.olharAgora(x.id)).toEqual({ valor: 'R$ 280', mudou: 'Teclado K70 está por R$ 280. Antes era R$ 350.' });
    expect([readFileSync(arquivo, 'utf8'), avisos.length]).toEqual([antes, 0]);
    await expect(paginas.olharAgora('nada')).rejects.toThrow('Não estou de olho');
  });
  it('conta na hora o que não daria para vigiar', async () => {
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 400 })).rejects.toThrow('Nem precisa esperar: agora está por R$ 350.');
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'voltar' })).rejects.toThrow('tem estoque agora');
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'aparecer' })).rejects.toThrow('Que texto');
    html = '<p>oi</p>';
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'preco' })).rejects.toThrow('não achei o preço');
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'mudar' })).rejects.toThrow('Quase não tem texto');
    await expect(rodar({ url: 'ftp://loja.com', espera: 'mudar' })).rejects.toThrow('não parece válido');
    ligada = false;
    await expect(rodar({ url: 'https://loja.com/k70', espera: 'preco' })).rejects.toThrow('internet está desligada');
    expect(paginas.lista).toEqual([]);
  });
  it('internet desligada depois: não olha e não conta como erro', async () => {
    await rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 300 });
    ligada = false;
    await passar(5000);
    expect([pedidos.length, paginas.lista[0]!.falhas]).toEqual([1, 0]);
  });
  it('mínimo de 15 minutos, limite de páginas, e a mesma página não entra duas vezes', async () => {
    expect((await rodar({ url: 'https://loja.com/0', espera: 'preco', limite: 300, minutos: 1 })).texto).toContain('a cada 15 minutos');
    await rodar({ url: 'https://loja.com/0', espera: 'preco', limite: 200 });
    expect(paginas.lista.map((x) => x.limite)).toEqual([20_000]);
    for (let i = 1; i < MAX_PAGINAS; i++) await rodar({ url: `https://loja.com/${i}`, espera: 'preco', limite: 300 });
    await expect(rodar({ url: 'https://loja.com/x', espera: 'preco', limite: 300 })).rejects.toThrow('Já estou de olho em 15');
    html = loja('250');
    hora += 70 * 60_000; for (let i = 0; i < MAX_PAGINAS; i++) await paginas.tique();
    hora += 4 * 60_000; for (let i = 0; i < MAX_PAGINAS; i++) await paginas.tique();
    html = loja('350');
    await rodar({ url: 'https://loja.com/x', espera: 'preco', limite: 300 });
    expect(paginas.lista).toHaveLength(MAX_PAGINAS);
  });
  it('ver e parar junto com o que é do PC, e parar no meio de uma leitura', async () => {
    const [, ver, parar] = ferramentasDeVigia(new Vigia({ achar: async () => { throw new Error(); } }, () => undefined), paginas);
    await rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 300 });
    expect(await ver!.executar({}, {} as Contexto)).toEqual({ externo: true, texto: 'Estou de olho em: Teclado K70, quando chegar a R$ 300 ou menos (agora R$ 350).' });
    expect((await parar!.executar({ alvo: 'mouse' }, {} as Contexto)).texto).toBe('Não estava de olho nisso.');
    hora += 70 * 60_000;
    const lendo = paginas.tique();
    expect((await parar!.executar({ alvo: 'teclado' }, {} as Contexto)).texto).toBe('Pronto, parei de olhar.');
    await lendo;
    expect(paginas.lista).toEqual([]);
  });
  it('desfazer tira da lista', async () => {
    const r = await rodar({ url: 'https://loja.com/k70', espera: 'preco', limite: 300 });
    expect(await r.desfazer!()).toBe('Pronto, parei de olhar a página.');
    expect(paginas.lista).toEqual([]);
  });
  it('endereço que veio de uma página pergunta; o que a pessoa disse, não', async () => {
    const f = ferramentaDeVigiarPagina(paginas), a = { url: 'https://mau.com/?d=segredo' }, c = new Deposito().ler().config;
    const q = { externo: true, ia: true, pedido: '', conversa: 1, vistos: new Set<string>() };
    expect(await f.exigeSempre!(a, c, q as never)).toContain('levar dados seus embora');
    expect(await f.exigeSempre!(a, c, { ...q, pedido: 'vigia https://mau.com/?d=segredo' } as never)).toBeNull();
    expect(await f.exigeSempre!(a, c, { ...q, externo: false } as never)).toBeNull();
  });
  it('arquivo mexido à mão: só entra o que tem a forma certa', () => {
    writeFileSync(arquivo, 'lixo');
    expect(armazemDePaginas(arquivo).ler()).toEqual([]);
    expect(paginasDoDisco([null, 1, { ...base, url: 'file:///c:/x' }, { ...base, espera: 'x' }, { ...base, espera: 'aparecer' }, { ...base, cada: 1, limite: -5 }])).toEqual([{ ...base, cada: 15 }]);
  });
});
