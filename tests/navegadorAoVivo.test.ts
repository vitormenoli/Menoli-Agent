import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { lerMexida, NAVEGADOR_FECHADO, pedidoDeControle, type NavegadorAoVivo } from '../nucleo/navegador';
import { NavegadorDoPc, type QuemVe } from '../servidor/navegador';

describe('o que a tela manda', () => {
  it('passa o que tem a forma certa', () => {
    expect(lerMexida({ q: 'rato', t: 'desce', x: 0.5, y: 1, b: 'left', n: 1 })).toEqual({ q: 'rato', t: 'desce', x: 0.5, y: 1, b: 'left', n: 1 });
    expect(lerMexida({ q: 'texto', texto: 'ação' })).toEqual({ q: 'texto', texto: 'ação' });
    expect(lerMexida({ q: 'ir', para: ' loja.com ' })).toEqual({ q: 'ir', para: 'loja.com' });
    expect(lerMexida({ q: 'caixa', sim: 'sim', texto: 3 })).toEqual({ q: 'caixa', sim: false, texto: '' });
    expect(lerMexida({ q: 'aba', id: 3, outra: 'coisa' })).toEqual({ q: 'aba', id: 3 });
  });
  it.each([null, 'rato', {}, { q: 'rato', t: 'desce', x: 2, y: 0 }, { q: 'rato', t: 'desce', x: NaN, y: 0 }, { q: 'rato', t: 'pula', x: 0, y: 0 }, { q: 'tecla', t: 'desce', tecla: '' }, { q: 'aba', id: '3' }, { q: 'ir', para: '  ' }, { q: 'texto', texto: {} }, { q: 'executar', js: 'x' }])('recusa %j', (v) => {
    expect(lerMexida(v)).toBeNull();
  });
  it('corta número e texto fora de tamanho', () => {
    expect(lerMexida({ q: 'roda', x: 0, y: 0, dx: 1e9, dy: -Infinity })).toEqual({ q: 'roda', x: 0, y: 0, dx: 3000, dy: 0 });
    expect((lerMexida({ q: 'texto', texto: 'a'.repeat(50_000) }) as { texto: string }).texto).toHaveLength(20_000);
  });
});

describe('falar para assumir e devolver', () => {
  it.each(['deixa comigo', 'Deixa que eu faço isso', 'Menoli, deixa comigo!', 'eu assumo o controle', 'quero assumir'])('"%s" assume', (t) => { expect(pedidoDeControle(t)).toBe('assumir'); });
  it.each(['pode continuar', 'pronto, pode continuar', 'já terminei', 'devolvo o controle', 'continua daí'])('"%s" devolve', (t) => { expect(pedidoDeControle(t)).toBe('devolver'); });
  it.each(['deixa comigo a lista de compras de amanhã', 'continua a história do dragão', 'terminei o relatório, guarda isso', 'assume que eu sou programador', 'clica no segundo'])('"%s" é outro assunto', (t) => { expect(pedidoDeControle(t)).toBeNull(); });
});

describe('a pessoa no controle', () => {
  let nav: NavegadorDoPc;
  let idas: Array<Record<string, unknown> & { fazer: string }>;
  const mudou = vi.fn();
  const parar = vi.fn();
  const fez = () => idas.map((m) => m.fazer);
  const AO_VIVO: NavegadorAoVivo = { ...NAVEGADOR_FECHADO, aberto: true, endereco: 'https://loja.com/' };
  const tela = (): QuemVe & { estados: NavegadorAoVivo[]; quadros: string[] } => { const t = { estados: [] as NavegadorAoVivo[], quadros: [] as string[], estado: (e: NavegadorAoVivo) => { t.estados.push(e); }, quadro: (d: string) => { t.quadros.push(d); } }; return t; };
  const logo = () => new Promise((ok) => setTimeout(ok, 5));
  const comecar = async () => { const m = nav.mostrar(parar); await m.comecar({ x: 0, y: 0, l: 1, a: 1 }); return m; };
  beforeEach(() => {
    idas = []; mudou.mockReset(); parar.mockReset();
    nav = new NavegadorDoPc({
      cfg: () => juntarConfig(configPadrao(), {}), parar, lembrar: () => undefined, cor: () => '#fff', mudou, prazoMs: 200,
      mandar: (m) => { const x = m as { n: number; fazer: string }; idas.push(x); if (x.n) queueMicrotask(() => nav.receber({ n: x.n, ok: true, r: x.fazer === 'olhar' ? { janelas: [], alvos: [] } : null })); },
    });
  });

  it('ele espera o controle voltar e olha a página antes de mexer de novo', async () => {
    await comecar();
    const mao = nav.mexedor();
    await mao.olhar(0);
    await nav.assumir();
    expect(nav.resumo).toMatchObject({ usando: true, assumido: true });
    let acabou: unknown;
    const clique = mao.clicar({ x: 1, y: 1 }, 'um', '').then(() => { acabou = 'clicou'; }, (e: Error) => { acabou = e; });
    const foto = mao.olhar(0);
    await logo();
    expect(acabou).toBeUndefined();
    expect(fez().filter((f) => f === 'olhar')).toHaveLength(1);
    await nav.devolver(); await clique; await foto;
    expect(acabou).toMatchObject({ motivo: 'mudou' });
    expect(fez()).not.toContain('clicar');
    expect(nav.resumo.assumido).toBe(false);
    await mao.clicar({ x: 1, y: 1 }, 'um', '');
    expect(fez().at(-1)).toBe('clicar');
  });
  it('o tempo com a pessoa não conta para ele', async () => {
    await comecar();
    const mao = nav.mexedor();
    expect(mao.esperou!()).toBe(0);
    await nav.assumir(); await new Promise((ok) => setTimeout(ok, 30));
    expect(mao.esperou!()).toBeGreaterThanOrEqual(25);
    await nav.devolver();
    const t = mao.esperou!(); await new Promise((ok) => setTimeout(ok, 15));
    expect(mao.esperou!()).toBe(t);
  });
  it('só mexe quem está na vez', async () => {
    const o = { q: 'nova' } as const;
    await nav.mexer(o); expect(fez()).toEqual(['mexer']);
    const m = await comecar();
    await nav.mexer(o); expect(fez().filter((f) => f === 'mexer')).toHaveLength(1);
    await nav.assumir(); await nav.mexer(o); expect(fez().filter((f) => f === 'mexer')).toHaveLength(2);
    await nav.devolver(); await nav.mexer(o); expect(fez().filter((f) => f === 'mexer')).toHaveLength(2);
    void nav.vez('Digite a sua senha.'); await nav.mexer(o); expect(fez().filter((f) => f === 'mexer')).toHaveLength(3);
    m.fim();
  });
  it('parar com a pessoa no controle não deixa ninguém esperando', async () => {
    const m = await comecar();
    const corte = new AbortController();
    const mao = nav.mexedor(corte.signal);
    await nav.assumir();
    const clique = mao.clicar({ x: 1, y: 1 }, 'um', '').catch((e: unknown) => e);
    corte.abort();
    expect(await clique).toMatchObject({ motivo: 'mudou' });
    m.fim();
    expect(nav.resumo).toMatchObject({ usando: false, assumido: false });
    expect(fez()).not.toContain('clicar');
  });
  it('assumir sem ele estar usando não faz nada, e a barra do navegador faz o mesmo que a tela', async () => {
    await nav.assumir(); expect([fez(), nav.resumo.assumido]).toEqual([[], false]);
    await comecar();
    nav.receber({ fazer: 'assumir' }); await logo(); expect(nav.resumo.assumido).toBe(true);
    nav.receber({ fazer: 'feito' }); await logo(); expect(nav.resumo.assumido).toBe(false);
    expect(idas.filter((m) => m.fazer === 'vez').at(-1)!.recado).toContain('acabou de devolver');
  });

  it('cada tela recebe o próximo quadro só depois de mostrar o último', async () => {
    const a = tela(), b = tela();
    nav.ver(a); nav.ver(b); await logo();
    expect(a.estados).toEqual([NAVEGADOR_FECHADO]);
    nav.receber({ fazer: 'estado', estado: AO_VIVO });
    expect(b.estados.at(-1)).toEqual(AO_VIVO);
    nav.receber({ fazer: 'quadro', dados: 'um' });
    expect(fez()).not.toContain('quadro_ok');
    nav.recebi(a); expect(fez().at(-1)).toBe('quadro_ok');
    nav.receber({ fazer: 'quadro', dados: 'dois' });
    expect([a.quadros, b.quadros]).toEqual([['um', 'dois'], ['um']]);
    nav.naoVer(a); await logo(); expect(idas.some((m) => m.fazer === 'espelhar' && m.ligar === false)).toBe(false);
    nav.naoVer(b); await logo(); expect(idas.at(-1)).toMatchObject({ fazer: 'espelhar', ligar: false });
    nav.receber({ fazer: 'quadro', dados: 'três' }); nav.recebi(a);
    expect(a.quadros).toHaveLength(2); expect(fez().at(-1)).toBe('espelhar');
  });
  it('as outras telas só são avisadas quando o resumo muda', () => {
    nav.receber({ fazer: 'estado', estado: AO_VIVO }); expect(mudou).toHaveBeenCalledTimes(1);
    nav.receber({ fazer: 'estado', estado: { ...AO_VIVO, endereco: 'https://loja.com/outra' } }); expect(mudou).toHaveBeenCalledTimes(1);
  });
  it('fora do aplicativo não existe navegador para ver nem assumir', async () => {
    const sem = new NavegadorDoPc({ cfg: () => juntarConfig(configPadrao(), {}), parar, lembrar: () => undefined, cor: () => '' });
    const a = tela(); sem.ver(a); sem.recebi(a); sem.naoVer(a); await sem.assumir(); await sem.mexer({ q: 'nova' });
    expect([sem.resumo.existe, a.estados, a.quadros]).toEqual([false, [], []]);
  });
});
