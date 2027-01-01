import { describe, expect, it, vi } from 'vitest';
import { doQueProcura, listasDeLoja, produtosDe } from '../nucleo/comparar';
import { enderecoDoDuck, lerDuck, PEDIU_PROVA } from '../nucleo/duckduckgo';
import { linksDoHtml } from '../nucleo/links';
import { atributo, htmlDe, lerPagina, montadaDepois, type Baixado } from '../nucleo/pagina';
import { lerPedidoDePagina } from '../nucleo/paginaEscondida';
import { Busca, DuckDuckGo } from '../servidor/busca';
import { PaginasDoAplicativo } from '../servidor/paginasEscondidas';

const nunca = new AbortController().signal;
const para = (u: string) => `//duckduckgo.com/l/?uddg=${encodeURIComponent(u)}&amp;rut=abc`;
const resultado = (titulo: string, href: string, resumo: string) => `<div class="result results_links results_links_deep web-result "><div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="${href}">${titulo}</a></h2><div class="result__extras"><a class="result__url" href="${href}">site</a></div><a class="result__snippet" href="${href}">${resumo}</a></div></div>`;
const pagina = (...r: string[]) => `<!DOCTYPE html><html><head><title>x at DuckDuckGo</title></head><body><div id="links" class="results">${r.join('\n')}</div></body></html>`;
const baixado = (html: string, endereco = 'https://loja.com/a'): Baixado => ({ endereco, tipo: 'text/html; charset=utf-8', dados: new TextEncoder().encode(html), cortado: false });

describe('a página do DuckDuckGo', () => {
  it('tira título, endereço de verdade e resumo', () => {
    expect(lerDuck(pagina(resultado('Fone <b>bluetooth</b> &amp; cabo', para('https://loja.com/fone?a=1&b=2'), 'O melhor <b>fone</b> de 2026.'), resultado('Direto', 'https://outro.com/x', 'Sem passar por ele.')))).toEqual([
      { titulo: 'Fone bluetooth & cabo', endereco: 'https://loja.com/fone?a=1&b=2', resumo: 'O melhor fone de 2026.' },
      { titulo: 'Direto', endereco: 'https://outro.com/x', resumo: 'Sem passar por ele.' },
    ]);
  });
  it('anúncio, repetido e endereço estranho ficam de fora', () => {
    const anuncio = resultado('Compre já', 'https://duckduckgo.com/y.js?ad_domain=loja.com&amp;ad_provider=bing', 'Anúncio').replace('web-result', 'result--ad');
    const r = lerDuck(pagina(anuncio, resultado('A', para('https://a.com/'), 'a'), resultado('A de novo', para('https://a.com/'), 'a'), resultado('Ruim', para('javascript:alert(1)'), 'r'), resultado('Ajuda', '/settings', 's')));
    expect(r.map((x) => x.titulo)).toEqual(['A']);
  });
  it('um resultado sem resumo não pega o do seguinte', () => {
    const sem = resultado('A', para('https://a.com/'), '').replace(/<a class="result__snippet"[\s\S]*?<\/a>/, '');
    expect(lerDuck(pagina(sem, resultado('B', para('https://b.com/'), 'do B')))).toEqual([{ titulo: 'A', endereco: 'https://a.com/', resumo: '' }, { titulo: 'B', endereco: 'https://b.com/', resumo: 'do B' }]);
  });
  it('sem resultado é lista vazia, pedido de prova e página mudada são erro', () => {
    expect(lerDuck(pagina('<div class="no-results">No results.</div>'))).toEqual([]);
    expect(() => lerDuck('<form id="challenge-form"><div class="anomaly-modal__title">Unfortunately, bots use DuckDuckGo too.</div></form>')).toThrow(PEDIU_PROVA);
    expect(() => lerDuck('<html><body>Olá</body></html>')).toThrow('mudou a página');
  });
  it('o endereço leva só as palavras', () => expect(enderecoDoDuck('fone & cabo')).toBe('https://html.duckduckgo.com/html/?q=fone%20%26%20cabo&kl=br-pt'));
});

describe('o buscador sem chave', () => {
  const html = pagina(resultado('A', para('https://a.com/'), 'a'));
  it('faz uma pesquisa por vez, com intervalo, e a mesma não sai de novo', async () => {
    let juntas = 0, mais = 0;
    const quando: number[] = [];
    const d = new DuckDuckGo(async () => { quando.push(Date.now()); mais = Math.max(mais, ++juntas); await new Promise((ok) => setTimeout(ok, 5)); juntas--; return html; }, { intervaloMs: 40 });
    await Promise.all([d.buscar('um', nunca), d.buscar('dois', nunca), d.buscar('Um ', nunca)]);
    expect([quando.length, mais]).toEqual([2, 1]);
    expect(quando[1]! - quando[0]!).toBeGreaterThanOrEqual(40);
  });
  it('pediu prova: descansa em vez de insistir, e depois volta', async () => {
    let agora = 1e9, vezes = 0, prova = true;
    const d = new DuckDuckGo(async () => { vezes++; return prova ? '<div class="anomaly-modal"></div>' : html; }, { intervaloMs: 0, agora: () => agora });
    await expect(d.buscar('a', nunca)).rejects.toThrow(PEDIU_PROVA);
    await expect(d.buscar('b', nunca)).rejects.toThrow(PEDIU_PROVA);
    expect(vezes).toBe(1);
    agora += 16 * 60_000; prova = false;
    expect(await d.buscar('b', nunca)).toHaveLength(1);
  });
  it('uma que falha não trava a seguinte', async () => {
    let n = 0;
    const d = new DuckDuckGo(async () => { if (n++ === 0) throw new Error('caiu'); return html; }, { intervaloMs: 0 });
    const primeira = d.buscar('a', nunca), segunda = d.buscar('b', nunca);
    await expect(primeira).rejects.toThrow('caiu');
    expect(await segunda).toHaveLength(1);
  });
  it('entra no lugar da Wikipédia, e cede para a chave e para o Claude', () => {
    const quem = (chave: boolean, claude: string | null, janela: boolean) => new Busca({ chave: (q) => (chave && q === 'tavily' ? 'k' : undefined), claude: () => claude, ...(janela ? { pagina: async () => html } : {}) }).estado().quem;
    expect([quem(false, null, true), quem(true, null, true), quem(false, '/x', true), quem(false, null, false)]).toEqual(['duckduckgo', 'tavily', 'claude-code', 'wikipedia']);
  });
  it('a chave falhou: o DuckDuckGo assume e conta por quê', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    try {
      const r = await new Busca({ chave: (q) => (q === 'tavily' ? 'k' : undefined), claude: () => null, pagina: async () => html }).buscar('a', nunca);
      expect(r).toEqual({ quem: 'duckduckgo', achados: [{ titulo: 'A', endereco: 'https://a.com/', resumo: 'a' }], falhou: 'Tavily recusou a chave.' });
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('a lista da loja', () => {
  const lista = `<ul><li><a href="/fone-bluetooth-x100/p/MLB12345678?pos=1#reviews"><img alt="Fone Bluetooth X100" src="a.jpg"></a><a href="/fone-bluetooth-x100/p/MLB12345678?pos=1">Fone Bluetooth X100 preto com microfone</a></li>
    <li><a title="Capa para fone" href='https://loja.com/capa/p/MLB999999'><span></span></a></li><li><a href="javascript:abrir()">Ver</a></li><li><a href="/ajuda">Ajuda</a></li><li><a href="/fone-bluetooth-z/p/MLB555555">Fone de ouvido Bluetooth Z</a></li></ul>`;
  const links = linksDoHtml(lista, 'https://www.mercadolivre.com.br/lista');
  it('junta a foto com o nome e ignora o que não é endereço', () => {
    expect(links[0]).toEqual({ titulo: 'Fone Bluetooth X100 preto com microfone', endereco: 'https://www.mercadolivre.com.br/fone-bluetooth-x100/p/MLB12345678?pos=1' });
    expect(links.map((l) => l.titulo)).toEqual(['Fone Bluetooth X100 preto com microfone', 'Capa para fone', 'Ajuda', 'Fone de ouvido Bluetooth Z']);
  });
  it('fica só com os produtos do que a pessoa quer', () => {
    const p = doQueProcura('melhores fones bluetooth até 300 reais', produtosDe(links));
    expect(p.map((o) => o.nome)).toEqual(['Fone Bluetooth X100 preto com microfone', 'Fone de ouvido Bluetooth Z']);
    expect(doQueProcura('bluetooth speaker', produtosDe(links)).length).toBe(2);
    expect(doQueProcura('geladeira', produtosDe(links))).toEqual([]);
  });
  it('sabe o que é lista de loja, uma por loja', () => {
    const f = (...e: string[]) => e.map((endereco) => ({ titulo: 'x', endereco }));
    expect(listasDeLoja(f('https://lista.mercadolivre.com.br/fone', 'https://www.amazon.com.br/s?k=fone', 'https://www.amazon.com.br/s?k=outro', 'https://www.amazon.com.br/dp/B012345', 'https://www.kabum.com.br/', 'https://blog.com/melhores-fones', 'https://www.zoom.com.br/fone', 'https://falsaamazon.com.br/s?k=1')))
      .toEqual(['https://lista.mercadolivre.com.br/fone', 'https://www.amazon.com.br/s?k=fone', 'https://www.zoom.com.br/fone']);
  });
  it('lê atributo de todo jeito', () => {
    expect([atributo(' href="a&amp;b" title=\'c\'', 'href'), atributo(" href=a title='c d'", 'title'), atributo(' href=/x class=y', 'href'), atributo(' data-href="z"', 'href'), atributo('', 'href')]).toEqual(['a&b', 'c d', '/x', '', '']);
  });
  it('um link que não fecha não trava a leitura', () => {
    const t = performance.now();
    linksDoHtml('<a href="/x">'.repeat(40_000), 'https://a.com');
    lerDuck(pagina('<a class="result__a" href="/l/">'.repeat(20_000), 'no-results'));
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('a página que só aparece com JavaScript', () => {
  it('sabe quando o texto vem depois', () => {
    const de = (h: string) => { const b = baixado(h); return montadaDepois(b, lerPagina(b)); };
    expect([de('<div id="root"></div><script src="/a.js"></script>'), de('<p>Oi</p>'), de(`<p>${'texto '.repeat(200)}</p><script>1</script>`)]).toEqual([true, false, false]);
  });
  it('o aplicativo só aceita endereço da internet, sem porta', () => {
    expect(lerPedidoDePagina({ n: 1, url: 'https://a.com/x', ms: 99_999, proibidos: ['b.com'] })).toEqual({ n: 1, url: 'https://a.com/x', ms: 20_000, proibidos: ['b.com'] });
    expect([{ n: 1, url: 'file:///c:/x' }, { n: 1, url: 'https://a.com:8443/' }, { n: 'a', url: 'https://a.com' }, null, { n: 2 }].map(lerPedidoDePagina)).toEqual([null, null, null, null, null]);
    expect(lerPedidoDePagina({ n: 3, parar: true })).toEqual({ n: 3, parar: true });
  });
  const montar = (o: { prazoMs?: number } = {}) => { const foi: Array<Record<string, unknown>> = []; const p = new PaginasDoAplicativo({ mandar: (m) => foi.push(m as Record<string, unknown>), proibidos: () => ['ruim.com'], ...o }); return { p, foi }; };
  it('pede, recebe o HTML e leva os sites proibidos', async () => {
    const { p, foi } = montar(), vem = p.abrir('https://a.com/', nunca);
    await vi.waitFor(() => expect(foi).toHaveLength(1));
    expect(foi[0]).toMatchObject({ url: 'https://a.com/', proibidos: ['ruim.com'] });
    p.receber({ n: foi[0]!.n, r: { html: '<p>Olá</p>', endereco: 'https://a.com/b', status: 200 } });
    const b = await vem;
    expect([htmlDe(b), b.endereco]).toEqual(['<p>Olá</p>', 'https://a.com/b']);
  });
  it.each([[403, 'não deixou'], [429, 'não deixou'], [404, 'não existe'], [500, 'erro 500']])('código %i', async (status, texto) => {
    const { p, foi } = montar(), vem = p.abrir('https://a.com/', nunca);
    await vi.waitFor(() => expect(foi).toHaveLength(1));
    p.receber({ n: foi[0]!.n, r: { html: 'x', endereco: 'https://a.com/', status } });
    await expect(vem).rejects.toThrow(texto);
  });
  it('três de cada vez, e cancelar fecha a página e libera a vez', async () => {
    const { p, foi } = montar(), c = new AbortController(), todas = [1, 2, 3, 4].map((i) => p.abrir(`https://a.com/${i}`, i === 1 ? c.signal : nunca).catch((e: Error) => e.message));
    await new Promise((ok) => setTimeout(ok, 10));
    expect(foi).toHaveLength(3);
    c.abort();
    await vi.waitFor(() => expect(foi.filter((m) => m.url)).toHaveLength(4));
    expect(foi).toContainEqual({ n: 1, parar: true });
    for (const n of [2, 3, 4]) p.receber({ n, r: null });
    expect(await Promise.all(todas)).toEqual(['Cancelado.', 'Não consegui abrir essa página.', 'Não consegui abrir essa página.', 'Não consegui abrir essa página.']);
  });
});
