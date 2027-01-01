import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { juntarConfig } from '../nucleo/config';
import { lerDados } from '../nucleo/dados';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeMiniapps } from '../nucleo/ferramentas/miniapps';
import type { Args } from '../nucleo/esquema';
import type { Contexto, Ferramenta } from '../nucleo/ferramentas/registro';
import { iconeDe, interpretarMiniapp, lerGuardado, MAX_GUARDADO, miniappsDoDisco, paginaInteira, PERGUNTAS_POR_HORA, procurarMiniapp, tituloDaPagina, type Miniapp } from '../nucleo/miniapps';
import type { DoServidor } from '../nucleo/protocolo';
import type { Provedor } from '../nucleo/provedores/tipos';
import { Lugares } from '../servidor/lugares';
import { Copias } from '../servidor/copias';
import { LETRA_LEGIVEL } from '../servidor/legivel';
import { espiaoDoMiniapp, GuardadoDosMiniapps, miniappDoArquivo, miniappsNaCopia, miniappsNoDisco, PedidosDosMiniapps } from '../servidor/miniapps';
import { Previas } from '../servidor/previa';

const app = (nome: string, x: Partial<Miniapp> = {}): Miniapp => ({ id: `id-${nome.toLowerCase().replace(/[^a-z]/g, '')}`, nome, icone: '', arquivo: `/x/${nome}/index.html`, criadoEm: '2027-01-01T12:00:00.000Z', ...x });
const LISTA = [app('Pomodoro'), app('Controle de água'), app('Placar do vôlei')];

describe('o que a pessoa diz', () => {
  it.each<[string, unknown]>([
    ['meus miniapps', { acao: 'miniapp', args: { fazer: 'ver' } }], ['quais miniapps eu tenho?', { acao: 'miniapp', args: { fazer: 'ver' } }], ['mostra os meus mini apps', { acao: 'miniapp', args: { fazer: 'ver' } }],
    ['Abre o pomodoro', { acao: 'miniapp', args: { fazer: 'abrir', nome: 'Pomodoro' } }], ['abre o meu controle de agua', { acao: 'miniapp', args: { fazer: 'abrir', nome: 'Controle de água' } }],
    ['quero usar o miniapp placar', { acao: 'miniapp', args: { fazer: 'abrir', nome: 'Placar do vôlei' } }], ['fecha o pomodoro', { acao: 'fechar_previa', args: {} }], ['fecha o miniapp', { acao: 'fechar_previa', args: {} }],
    ['apaga o miniapp pomodoro', { acao: 'miniapp', args: { fazer: 'tirar', nome: 'Pomodoro' } }],
    ['guarda essa página como miniapp', { acao: 'criar_miniapp', args: { pagina: 'aberta' } }], ['transforma isso em um miniapp chamado Conta do Frete', { acao: 'criar_miniapp', args: { pagina: 'aberta', nome: 'Conta do Frete' } }],
  ])('%s', (frase, pedido) => expect(interpretarMiniapp(frase, LISTA)).toEqual(pedido));
  it.each(['abre o placar', 'abre o site do pomodoro', 'abre o Spotify', 'cria um miniapp de pomodoro', 'fecha o Discord', 'apaga o pomodoro.html', 'abre o miniapp xadrez', 'o que é um miniapp?', 'como funciona o pomodoro', 'mostra os aplicativos abertos', 'meu miniapp está feio'])('"%s" não é daqui', (frase) => expect(interpretarMiniapp(frase, LISTA)).toBeNull());
  it('acha pelo nome inteiro antes do pedaço, e não escolhe entre dois parecidos', () => {
    const dois = [app('Placar'), app('Placar do vôlei'), app('Água manhã'), app('Água noite')];
    expect(procurarMiniapp(dois, 'o placar')?.nome).toBe('Placar');
    expect(procurarMiniapp(dois, 'água')).toBeUndefined();
  });
});

describe('o que vem do disco ou da página', () => {
  it('só entra miniapp inteiro, e as permissões só com true', () => {
    expect(miniappsDoDisco([app('Certo', { ia: true }), { ...app('B'), internet: 'sim' }, { nome: 'Sem arquivo', id: 'abcd' }, null, app('Certo'), { ...app('C'), id: '../x' }])).toEqual([app('Certo', { ia: true }), app('B')]);
    expect(lerDados(JSON.stringify({ miniapps: [app('Um')] })).miniapps).toEqual([app('Um')]);
    expect(lerDados('{}').miniapps).toEqual([]);
  });
  it('o ícone é um desenho só', () => {
    expect([iconeDe('🍅'), iconeDe('👨‍👩‍👧 família'), iconeDe('🇧🇷'), iconeDe('abc'), iconeDe('7'), iconeDe(3)]).toEqual(['🍅', '👨‍👩‍👧', '🇧🇷', '', '', '']);
  });
  it('guarda só texto, até o limite', () => {
    expect(lerGuardado('{"a":"1"}')).toEqual({ a: '1' });
    for (const x of ['{"a":1}', '[1]', 'nada', '"a"', null, JSON.stringify({ a: 'x'.repeat(MAX_GUARDADO + 1) })]) expect(lerGuardado(x)).toBeNull();
  });
  it('completa a página que veio só com o miolo', () => {
    const p = paginaInteira('```html\n<h1>Olá</h1>\n```', 'A & B');
    expect(p).toMatch(/^<!doctype html>[\s\S]*charset="utf-8"[\s\S]*<title>A &amp; B<\/title>[\s\S]*<h1>Olá<\/h1>/);
    expect(p).not.toContain('```');
    expect(paginaInteira('<!doctype html><html><body>x</body></html>', 'A')).toBe('<!doctype html><html><body>x</body></html>');
    expect(tituloDaPagina('<head><title>Conta: do &amp; frete</title>')).toBe('Conta do & frete');
  });
});

/** A janela que a página presa vê. */
function pagina(guardado: Record<string, string>) {
  const mandou: Array<Record<string, unknown>> = [], ouvem: Record<string, (e: unknown) => void> = {}, cores: Record<string, string> = {};
  const parent = { postMessage: (m: Record<string, unknown>) => mandou.push(m) };
  const w: Record<string, unknown> = { parent, setTimeout, clearTimeout, DOMException, addEventListener: (t: string, f: (e: unknown) => void) => { ouvem[t] = f; }, document: { documentElement: { style: { setProperty: (k: string, v: string) => { cores[k] = v; } } } } };
  w.window = w;
  runInNewContext(espiaoDoMiniapp(guardado), w);
  return { w: w as { localStorage: Storage & Record<string, string>; menoli: { perguntar(t: string): Promise<string>; avisar(t: string): void } }, mandou, cores, parent, chegou: (data: unknown, source: unknown = parent) => ouvem.message!({ data, source }), sair: () => ouvem.pagehide!({}) };
}

describe('dentro da página', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('o localStorage começa com o que estava guardado e leva o que muda, uma vez só', () => {
    const { w, mandou } = pagina({ copos: '3', 'nome "x"\u2028': '</script>' });
    const l = w.localStorage;
    expect([l.getItem('copos'), l.getItem('nome "x"\u2028'), l.getItem('nada'), l.length, l.key(0)]).toEqual(['3', '</script>', null, 2, 'copos']);
    l.setItem('copos', '4'); l.meta = '8'; l.removeItem('nome "x"\u2028');
    expect([l.meta, l.copos, Object.keys(l)]).toEqual(['8', '4', ['copos', 'meta']]);
    expect(mandou).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(mandou.slice(1)).toEqual([{ de: 'previa', tipo: 'guardar', texto: '{"copos":"4","meta":"8"}' }]);
    l.setItem('copos', '4');
    vi.advanceTimersByTime(50);
    expect(mandou).toHaveLength(2);
  });
  it('leva o que falta quando a página fecha', () => {
    const { w, mandou, sair } = pagina({});
    w.localStorage.setItem('a', '1'); sair();
    expect(mandou.at(-1)).toMatchObject({ tipo: 'guardar', texto: '{"a":"1"}' });
  });
  it('recusa o que não cabe, como um navegador', () => {
    const { w } = pagina({});
    expect(() => w.localStorage.setItem('a', 'x'.repeat(MAX_GUARDADO + 1))).toThrow('já guardou tudo que cabe');
    expect(w.localStorage.getItem('a')).toBeNull();
  });
  it('pergunta, e só ouve a janela de fora', async () => {
    const { w, mandou, chegou, cores } = pagina({});
    const um = w.menoli.perguntar('oi'), dois = w.menoli.perguntar('tchau');
    dois.catch(() => undefined);
    expect(mandou.slice(1)).toEqual([{ de: 'previa', tipo: 'perguntar', vez: 1, texto: 'oi' }, { de: 'previa', tipo: 'perguntar', vez: 2, texto: 'tchau' }]);
    chegou({ de: 'menoli-app', tipo: 'resposta', vez: 1, texto: 'falso' }, {});
    chegou({ de: 'menoli-app', tipo: 'resposta', vez: 2, texto: 'A pessoa não deixou.', erro: true });
    chegou({ de: 'menoli-app', tipo: 'resposta', vez: 1, texto: 'olá' });
    chegou({ de: 'menoli-app', tipo: 'cores', cores: { 'app-cor': '#0f0' } });
    await expect(um).resolves.toBe('olá');
    await expect(dois).rejects.toThrow('A pessoa não deixou.');
    expect(cores).toEqual({ '--app-cor': '#0f0' });
  });
});

describe('dá para ler', () => {
  type El = { tagName: string; childNodes: unknown[]; filhos?: El[]; parentElement: El | null; cor: string; fundo: string; imagem?: string; off?: boolean; virou?: string; getBoundingClientRect(): object; matches(): boolean; style: object };
  const olhar = (...quais: Array<Partial<El> & { pai?: Partial<El> }>): Array<string | undefined> => {
    class HTMLElement { /* só para o instanceof */ }
    const criar = (x: Partial<El>, pai: El | null): El => { const e = Object.assign(new HTMLElement(), { tagName: 'P', childNodes: [{ nodeType: 3, data: 'oi' }], parentElement: pai, cor: 'rgb(0, 0, 0)', fundo: 'rgba(0, 0, 0, 0)', getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), matches: () => e.off === true, ...x }) as El; e.style = { setProperty: (_: string, v: string) => { e.virou = v; } }; return e; };
    const body = criar({ tagName: 'BODY', childNodes: [], fundo: 'rgb(10, 10, 10)' }, null), els = quais.map(({ pai, ...x }) => criar(x, pai ? criar({ childNodes: [], ...pai }, body) : body)), ouvem: Record<string, () => void> = {}, w: Record<string, unknown> = {};
    Object.assign(w, { HTMLElement, innerWidth: 100, innerHeight: 100, setTimeout: (f: () => void) => { f(); return 1; }, addEventListener: (t: string, f: () => void) => { ouvem[t] = f; }, MutationObserver: class { observe(): void { /* nada muda */ } },
      getComputedStyle: (e: El) => ({ color: e.cor, backgroundColor: e.fundo, backgroundImage: e.imagem ?? 'none', visibility: 'visible', webkitTextFillColor: e.cor }),
      document: { body: Object.assign(body, { querySelectorAll: () => els, append: () => undefined }), documentElement: {}, elementsFromPoint: () => [], createElement: () => Object.assign(criar({ cor: 'rgb(238, 238, 238)' }, body), { remove: () => undefined }) } });
    w.window = w;
    runInNewContext(LETRA_LEGIVEL, w);
    ouvem.load!();
    return els.map((e) => e.virou);
  };
  it('a letra que some no fundo ganha a cor do texto, e a que dá para ler fica como está', () => {
    expect(olhar({ cor: 'rgb(34, 34, 34)' }, { cor: 'rgb(136, 136, 136)' }, { cor: 'rgb(119, 221, 119)' }, { cor: 'rgb(142, 224, 142)', fundo: 'rgb(119, 221, 119)' }, { cor: 'rgba(0, 0, 0, 0.5)', pai: { fundo: 'rgba(255, 255, 255, 0.9)' } }))
      .toEqual(['var(--app-texto)', undefined, undefined, '#111', undefined]);
  });
  it('não mexe onde não sabe a cor de trás, nem no botão desligado', () => {
    expect(olhar({ cor: 'rgb(34, 34, 34)', pai: { imagem: 'linear-gradient(#000, #111)' } }, { cor: 'rgb(34, 34, 34)', pai: { tagName: 'svg' } }, { cor: 'rgb(34, 34, 34)', off: true }, { cor: 'color(srgb 1 1 1)' }, { cor: 'rgb(34, 34, 34)', childNodes: [] })).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('no disco', () => {
  let casa: string, deposito: Deposito, guardado: GuardadoDosMiniapps, previas: Previas, emitiu: DoServidor[], lixo: string[][], f: Record<string, Ferramenta>;
  beforeEach(() => {
    casa = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-mini-')));
    for (const p of ['Documents', 'Desktop', 'Downloads', 'Pictures', 'Videos', 'Music', 'Movies']) mkdirSync(join(casa, p));
    emitiu = []; lixo = [];
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pc' }); });
    guardado = new GuardadoDosMiniapps(join(casa, 'dados', 'miniapps'));
    previas = new Previas(() => undefined, { de: (c) => miniappDoArquivo(deposito.ler().miniapps, c), guardado: (id) => guardado.ler(id), internet: () => undefined });
    f = Object.fromEntries(ferramentasDeMiniapps(miniappsNoDisco({ deposito, lugares: new Lugares(casa, [], false), previas, guardado, criados: () => [], lixeira: async (c) => { lixo.push(c); }, emitir: (m) => emitiu.push(m) })).map((x) => [x.nome, x]));
  });
  afterEach(async () => { guardado.terminar(); previas.fecharTodas(); await vi.waitFor(() => rm(casa, { recursive: true, force: true }), 10_000); });
  const ctx = (x: Partial<Contexto> = {}): Contexto => ({ deposito, agora: () => new Date('2027-01-01T12:00:00Z'), sinal: new AbortController().signal, origem: 'painel', pedido: '', conversa: 1, ...x });
  const fazer = async (nome: string, args: Args, x?: Partial<Contexto>) => f[nome]!.executar(args, ctx(x));

  it('cria a página em uma pasta dela, entra na lista e abre como miniapp', async () => {
    const r = await fazer('criar_miniapp', { nome: 'Água', icone: '💧', html: '<h1>Oi</h1>' });
    const [m] = deposito.ler().miniapps;
    expect(m).toMatchObject({ nome: 'Água', icone: '💧', arquivo: join(casa, 'Documents', 'Miniapps', 'Água', 'index.html') });
    expect(readFileSync(m!.arquivo, 'utf8')).toContain('<h1>Oi</h1>');
    expect(r).toMatchObject({ texto: 'O miniapp Água está pronto. Para abrir depois, diga "abre o Água".', rastro: [{ fez: 'criou', caminho: m!.arquivo }] });
    expect(r.paraIa).toContain(`editar_arquivo em ${m!.arquivo}`);
    expect(emitiu).toMatchObject([{ tipo: 'previa', abrir: true, previa: { miniapp: { id: m!.id, nome: 'Água', icone: '💧', ia: false } } }]);
    const outro = await fazer('criar_miniapp', { nome: 'água', html: '<h1>Dois</h1>' });
    expect(deposito.ler().miniapps.map((x) => x.nome)).toEqual(['Água', 'água 2']);
    expect(await outro.desfazer!()).toBe('Tirei o miniapp água 2. Mandei a página para a Lixeira.');
    expect([deposito.ler().miniapps.length, lixo]).toEqual([1, [[join(casa, 'Documents', 'Miniapps', 'água 2')]]]);
  });
  it('página que não roda volta para a IA arrumar, e na terceira entra com o aviso', async () => {
    const quebrada = { nome: 'Cronômetro', html: '<b id="t">0</b><script>\nlet n = 0;\n<button>Iniciar</button>\n</script>' }, pede = (pedido: string) => fazer('criar_miniapp', quebrada, { origem: 'ia', pedido });
    for (let i = 0; i < 2; i++) await expect(pede('faz um cronômetro')).rejects.toThrow('Não criei, porque a página não funciona assim:\n- Há HTML dentro do <script>, na linha 3');
    expect([deposito.ler().miniapps, existsSync(join(casa, 'Documents', 'Miniapps'))]).toEqual([[], false]);
    const r = await pede('faz um cronômetro');
    expect(r.texto).toContain('Criei o miniapp Cronômetro. Mas a página tem um defeito que eu não consegui arrumar: Há HTML dentro');
    expect(r.paraIa).toContain('não diga que está pronto');
    await expect(pede('outro pedido')).rejects.toThrow('Não criei');
  });
  it('a página que abre mas não anda também volta, e só a da IA é testada', async () => {
    const provar = vi.fn(async (html: string) => (html.includes('anda') ? [] : ['Cliquei em "Iniciar" e o relógio ficou parado em 00:00.']));
    f = Object.fromEntries(ferramentasDeMiniapps(miniappsNoDisco({ deposito, lugares: new Lugares(casa, [], false), previas, guardado, provar, criados: () => [], lixeira: async () => undefined, emitir: () => undefined })).map((x) => [x.nome, x]));
    await expect(fazer('criar_miniapp', { nome: 'Relógio', html: '<b>00:00</b>' }, { origem: 'ia', pedido: 'faz um relógio' })).rejects.toThrow('- Cliquei em "Iniciar" e o relógio ficou parado em 00:00.');
    expect((await fazer('criar_miniapp', { nome: 'Relógio', html: '<b>anda</b>' }, { origem: 'ia', pedido: 'faz um relógio' })).texto).toContain('está pronto');
    await fazer('criar_miniapp', { nome: 'Meu', html: '<b>00:00</b>' });
    expect(provar).toHaveBeenCalledTimes(2);
  });
  it('o que a IA cria aparece pela resposta, e não por cima do que a pessoa faz', async () => {
    await fazer('criar_miniapp', { nome: 'Placar', html: '<b>1</b>' }, { origem: 'ia' });
    expect(emitiu).toEqual([]);
  });
  it('guarda a página que está aberta, com o nome que ela tem', async () => {
    await expect(fazer('criar_miniapp', { pagina: 'aberta' })).rejects.toThrow('Abra a página primeiro');
    const pagina = join(casa, 'Documents', 'frete.html');
    writeFileSync(pagina, '<html><head><title>Conta do frete</title></head></html>');
    const r = await fazer('criar_miniapp', { pagina });
    expect(deposito.ler().miniapps).toMatchObject([{ nome: 'Conta do frete', arquivo: pagina }]);
    expect((await fazer('criar_miniapp', { pagina })).texto).toBe('Essa página já é o miniapp Conta do frete.');
    expect(await r.desfazer!()).toBe('Tirei o miniapp Conta do frete. O arquivo continua no lugar.');
    expect(existsSync(pagina)).toBe(true);
    writeFileSync(join(casa, 'Documents', 'nota.txt'), 'x');
    await expect(fazer('criar_miniapp', { pagina: join(casa, 'Documents', 'nota.txt') })).rejects.toThrow('Um miniapp é uma página HTML');
    await expect(fazer('criar_miniapp', { html: 'só texto' })).rejects.toThrow('precisa ser a página');
  });
  it('lê o guardado como coisa de fora, e tirar tem volta', async () => {
    await fazer('criar_miniapp', { nome: 'Água', html: '<h1>Oi</h1>' });
    const { id, arquivo } = deposito.ler().miniapps[0]!;
    expect((await fazer('miniapp', { fazer: 'dados', nome: 'água' })).texto).toBe('O Água ainda não guardou nada.');
    guardado.gravar(id, { copos: '5' });
    expect(await fazer('miniapp', { fazer: 'dados', nome: 'água' })).toMatchObject({ externo: true, texto: expect.stringContaining('"copos": "5"') });
    const r = await fazer('miniapp', { fazer: 'tirar', nome: 'água' });
    expect([deposito.ler().miniapps, guardado.ler(id), existsSync(arquivo)]).toEqual([[], {}, true]);
    await r.desfazer!();
    expect([deposito.ler().miniapps[0]?.nome, guardado.ler(id)]).toEqual(['Água', { copos: '5' }]);
  });
  it('abre, conta quando o arquivo sumiu e não abre no PC para quem está longe', async () => {
    await fazer('criar_miniapp', { nome: 'Placar', html: '<b>1</b>' });
    emitiu.length = 0;
    expect((await fazer('miniapp', { fazer: 'abrir', nome: 'placar' }, { deLonge: true })).texto).toBe('Ele abre na janela do Menoli, no PC.');
    expect(emitiu).toEqual([]);
    expect((await fazer('miniapp', { fazer: 'abrir', nome: 'placar' })).texto).toBe('Aqui está o Placar.');
    expect(emitiu).toHaveLength(1);
    await fazer('miniapp', { fazer: 'renomear', nome: 'placar', novo: 'Jogo' });
    await rm(deposito.ler().miniapps[0]!.arquivo);
    await expect(fazer('miniapp', { fazer: 'abrir', nome: 'jogo' })).rejects.toThrow('não está mais em');
    await expect(fazer('miniapp', { fazer: 'abrir', nome: 'xadrez' })).rejects.toThrow('Você tem: Jogo.');
  });
  it('com só algumas pastas liberadas, cria na primeira delas', async () => {
    const so = join(casa, 'Desktop', 'trabalho');
    mkdirSync(so);
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pastas', pastasBusca: [so] }); });
    await fazer('criar_miniapp', { nome: 'Placar', html: '<b>1</b>' });
    expect(deposito.ler().miniapps[0]!.arquivo).toBe(join(so, 'Miniapps', 'Placar', 'index.html'));
  });
  it('vai e volta no backup, com o que guardou e sem as permissões', async () => {
    await fazer('criar_miniapp', { nome: 'Água', icone: '💧', html: '<h1>Oi</h1>' });
    const m = deposito.ler().miniapps[0]!;
    deposito.mudar((d) => { d.miniapps = d.miniapps.map((x) => ({ ...x, ia: true as const, internet: true as const })); });
    guardado.gravar(m.id, { copos: '5' });
    const partes = miniappsNoDisco({ deposito, lugares: new Lugares(casa, [], false), previas, guardado, criados: () => [], lixeira: async () => undefined, emitir: () => undefined });
    const mini = miniappsNaCopia({ ...partes, guardado });
    const copias = new Copias({ pasta: join(casa, 'dados', 'copias'), deposito, versao: '1', mudou: () => undefined, conferir: async (c) => c, mudarPasta: async () => undefined, miniapps: mini });
    const { copia } = await copias.fazer();
    expect(copia.contagem.miniapps).toBe(1);
    const texto = await copias.baixar(copia.nome);
    expect(texto).not.toMatch(/"(?:ia|internet)": true/);

    // Mudou depois: trocar traz o do dia, em outra pasta, e a página de agora fica onde está.
    writeFileSync(m.arquivo, '<h1>Novo</h1>'); guardado.gravar(m.id, { copos: '9' });
    await fazer('criar_miniapp', { nome: 'Placar', html: '<b>1</b>' });
    expect(await copias.voltar(copia.nome, 'juntar')).toContain('Já tenho tudo');
    expect(guardado.ler(m.id)).toEqual({ copos: '9' });
    await copias.voltar(copia.nome, 'trocar');
    const [agora, ...resto] = deposito.ler().miniapps;
    expect([resto, guardado.ler(agora!.id), readFileSync(agora!.arquivo, 'utf8').includes('Oi'), readFileSync(m.arquivo, 'utf8')]).toEqual([[], { copos: '5' }, true, '<h1>Novo</h1>']);

    // Em outro PC, a partir do arquivo: chega sem poder usar a IA nem a internet.
    deposito.mudar((d) => { d.miniapps = []; });
    expect(await copias.voltarDeArquivo(texto, 'juntar')).toContain('Juntei 1 item');
    const [novo] = deposito.ler().miniapps;
    expect([novo!.nome, novo!.icone, novo!.ia, novo!.internet, guardado.ler(novo!.id)]).toEqual(['Água', '💧', undefined, undefined, { copos: '5' }]);
  });
  it('conta qual miniapp do backup não deu para trazer', async () => {
    const mini = miniappsNaCopia({ deposito, guardado, escrever: async () => { throw new Error('sem acesso'); } });
    expect(await mini.por([{ nome: 'Água', icone: '', criadoEm: '2027-01-01T00:00:00Z', html: '<b>1</b>', guardado: '{}' }], 'juntar')).toEqual({ novos: 0, faltaram: ['Água'] });
    expect(deposito.ler().miniapps).toEqual([]);
  });
  it('o guardado volta depois de fechar o app, e um id estranho não vira caminho', () => {
    guardado.gravar('abcd1234', { a: '1' });
    guardado.gravar('abcd1234', { a: '2' });
    guardado.terminar();
    expect(new GuardadoDosMiniapps(join(casa, 'dados', 'miniapps')).ler('abcd1234')).toEqual({ a: '2' });
    expect(() => guardado.gravar('../fora', {})).toThrow();
    guardado.apagar('abcd1234');
    expect(new GuardadoDosMiniapps(join(casa, 'dados', 'miniapps')).ler('abcd1234')).toEqual({});
  });
});

describe('o que a página pede para a IA', () => {
  const montar = (x: { ia?: true; impede?: string; responder?: () => Promise<string> } = {}) => {
    const pediu: unknown[] = [], emitiu: DoServidor[] = [], respostas: DoServidor[] = [];
    let agora = new Date('2027-01-01T12:00:00Z');
    const provedor = { passo: async (p: unknown) => { pediu.push(p); return { texto: x.responder ? await x.responder() : ' dez ideias ', chamadas: [] }; } } as unknown as Provedor;
    const guardado = { gravar: vi.fn() };
    const p = new PedidosDosMiniapps({ deposito: new Deposito(), guardado: guardado as never, emitir: (m) => emitiu.push(m), agora: () => agora, impede: () => x.impede ?? null, provedor: () => provedor });
    const a = app('Ideias', x.ia ? { ia: true } : {});
    return { pediu, emitiu, respostas, guardado, depois: (ms: number) => { agora = new Date(agora.getTime() + ms); }, pedir: (fazer: 'perguntar' | 'avisar' | 'guardar', texto: string, vez = 1) => p.tratar({ tipo: 'miniapp', fazer, id: a.id, texto, vez }, a, (m) => respostas.push(m)) };
  };
  it('só depois de a pessoa deixar, e sem nada dela junto', async () => {
    const nao = montar();
    await nao.pedir('perguntar', 'oi');
    expect([nao.pediu, nao.respostas]).toEqual([[], [{ tipo: 'miniapp_resposta', id: 'id-ideias', vez: 1, texto: 'A pessoa ainda não deixou este miniapp falar com a IA.', erro: true }]]);
    const sim = montar({ ia: true });
    await sim.pedir('perguntar', 'dá ideias', 7);
    expect(sim.respostas).toEqual([{ tipo: 'miniapp_resposta', id: 'id-ideias', vez: 7, texto: 'dez ideias' }]);
    expect(sim.pediu).toMatchObject([{ ferramentas: [], mensagens: [{ papel: 'usuario', texto: 'dá ideias' }] }]);
  });
  it('uma por vez, com limite por hora, e conta por que não responde', async () => {
    let soltar = (_: string) => undefined as void;
    const um = montar({ ia: true, responder: () => new Promise((ok) => { soltar = ok; }) });
    const primeira = um.pedir('perguntar', 'a', 1);
    await um.pedir('perguntar', 'b', 2);
    expect(um.respostas).toMatchObject([{ vez: 2, erro: true, texto: 'Ainda estou respondendo a pergunta anterior.' }]);
    await vi.waitFor(() => expect(um.pediu).toHaveLength(1));
    soltar('ok'); await primeira;
    const muitas = montar({ ia: true });
    for (let i = 0; i < PERGUNTAS_POR_HORA + 1; i++) await muitas.pedir('perguntar', 'x', i);
    expect([muitas.pediu.length, (muitas.respostas.at(-1) as { erro?: true }).erro]).toEqual([PERGUNTAS_POR_HORA, true]);
    muitas.depois(3_600_001);
    await muitas.pedir('perguntar', 'x', 99);
    expect(muitas.pediu).toHaveLength(PERGUNTAS_POR_HORA + 1);
    const sem = montar({ ia: true, impede: 'Para isso eu preciso de uma IA.' });
    await sem.pedir('perguntar', 'x');
    expect([sem.pediu, sem.respostas]).toMatchObject([[], [{ texto: 'Para isso eu preciso de uma IA.', erro: true }]]);
  });
  it('avisa em voz alta, com o nome dele e sem repetir demais', async () => {
    const a = montar();
    await a.pedir('avisar', '  Acabou\n o tempo ');
    await a.pedir('avisar', 'de novo');
    a.depois(5000);
    await a.pedir('avisar', 'x'.repeat(900));
    expect(a.emitiu).toMatchObject([{ tipo: 'aviso', titulo: 'Ideias', texto: 'Acabou o tempo', falar: true }, { texto: 'x'.repeat(300) }]);
  });
  it('guarda só o que presta', async () => {
    const a = montar();
    await a.pedir('guardar', '{"a":"1"}'); await a.pedir('guardar', '{"a":{}}');
    expect(a.guardado.gravar.mock.calls).toEqual([['id-ideias', { a: '1' }]]);
  });
});
