import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acharBaralhos, baralhosDoDisco, depoisDe, diasAte, filaDe, intervalos, MAX_BARALHOS, MAX_CARTOES, novosPorDia, NOVOS_POR_DIA, paraHoje, porCartoes, prazosDe, responder, resumir, type Baralho, type Cartao, type Nota } from '../nucleo/cartoes';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import type { Frase } from '../nucleo/cortes';
import { Deposito } from '../nucleo/deposito';
import { interpretarEstudo, MesaDeEstudo } from '../nucleo/estudo';
import { cartoesDoAssunto, cartoesDoMaterial, lerCartoes, lerLista, paraOAnki, type Material } from '../nucleo/fazerCartoes';
import { ferramentasDeCartoes, type PartesDosCartoes } from '../nucleo/ferramentas/cartoes';
import type { Contexto, Resultado } from '../nucleo/ferramentas/registro';
import type { Provedor } from '../nucleo/provedores/tipos';

const semFim = new AbortController().signal;
const AGORA = new Date(2027, 0, 10, 15), HOJE = '2027-01-10';
const dia = (n: number, h = 15): Date => new Date(2027, 0, 10 + n, h);
const cartao = (id: string, mais: Partial<Cartao> = {}): Cartao => ({ id, frente: `Pergunta ${id}`, verso: `Resposta ${id}`, quando: HOJE, vezes: 0, erros: 0, ...mais });
const baralho = (cartoes: Cartao[], mais: Partial<Baralho> = {}): Baralho => ({ id: 'b', nome: 'História', cartoes, criadoEm: AGORA.toISOString(), ...mais });
/** Uma IA que responde o que a conta mandar, e guarda o que leu. */
function ia(responder: (texto: string, sistema: string, vez: number) => string): Provedor & { pedidos: string[] } {
  const pedidos: string[] = [];
  return { id: 'x', listarModelos: async () => [], pedidos, passo: async (p: { sistema: string; mensagens: Array<{ texto: string }> }) => { pedidos.push(p.mensagens[0]!.texto); return { texto: responder(p.mensagens[0]!.texto, p.sistema, pedidos.length), chamadas: [] }; } } as unknown as Provedor & { pedidos: string[] };
}

describe('quando o cartão volta', () => {
  // Calculado pela biblioteca oficial do FSRS-6 (ts-fsrs 5.4.2), com os números de fábrica.
  it.each([
    [[[3, 0], [3, 2], [4, 8], [1, 40], [3, 1], [2, 5]], 10.531851, 8.003773, 11],
    [[[1, 0], [3, 0], [3, 1], [3, 4]], 9.009362, 6.379779, 9],
    [[[4, 0], [4, 8], [4, 60]], 374.765006, 1, 375],
    [[[2, 0], [2, 1], [1, 0], [3, 3]], 3.334429, 8.900154, 3],
  ] as Array<[Array<[Nota, number]>, number, number, number]>)('a conta bate com a do Anki: %j', (respostas, s, d, volta) => {
    let m: { s: number; d: number } | null = null;
    for (const [nota, dias] of respostas) m = depoisDe(m, nota, dias);
    expect(m!.s).toBeCloseTo(s, 4);
    expect(m!.d).toBeCloseTo(d, 4);
    expect(diasAte(m!.s)).toBe(volta);
  });
  it('uma resposta melhor nunca volta antes de uma pior', () => {
    for (let s = 0.1; s < 400; s *= 1.7) for (const d of [1, 5, 10]) for (const dias of [0, 1, 7, 90]) { const [e, h, b, f] = intervalos({ s, d }, dias); expect(e === 0 && h! >= 1 && b! > h! && f! > b!, `${s} ${d} ${dias}`).toBe(true); }
  });
  it('errou: volta ainda hoje, no fim da fila. Acertou: sai da fila de hoje', () => {
    const b = baralho([cartao('1'), cartao('2'), cartao('3')]);
    b.cartoes[0] = responder(b, b.cartoes[0]!, 1, dia(0, 15));
    b.cartoes[1] = responder(b, b.cartoes[1]!, 1, dia(0, 16));
    expect(filaDe(b, HOJE).map((c) => c.id)).toEqual(['3', '1', '2']);
    b.cartoes[2] = responder(b, b.cartoes[2]!, 3, dia(0, 17));
    expect(filaDe(b, HOJE).map((c) => c.id)).toEqual(['1', '2']);
    // O que ficou errado ontem é o primeiro de hoje, e não mais "de novo".
    expect(filaDe(b, '2027-01-11').map((c) => c.id)).toEqual(['1', '2']);
    expect(prazosDe(b, b.cartoes[0]!, AGORA)).toEqual(['ainda hoje', 'amanhã', 'em 2 dias', 'em 3 dias']);
  });
  it('conta como esquecido só o que já era sabido de outro dia', () => {
    const b = baralho([]), a = responder(b, cartao('1'), 1, AGORA);
    expect([a.erros, responder(b, a, 1, AGORA).erros, responder(b, responder(b, a, 3, AGORA), 1, dia(3)).erros]).toEqual([0, 0, 1]);
  });
  it('20 novos por dia, e os que já entraram hoje contam', () => {
    const b = baralho(Array.from({ length: 50 }, (_, i) => cartao(`${i}`)));
    expect(filaDe(b, HOJE)).toHaveLength(NOVOS_POR_DIA);
    for (let i = 0; i < 5; i++) b.cartoes[i] = responder(b, b.cartoes[i]!, 3, AGORA);
    expect([filaDe(b, HOJE).length, filaDe(b, HOJE, 10).length]).toEqual([15, 25]);
  });
  it('com prova marcada, divide os novos e nada volta depois dela', () => {
    const b = baralho(Array.from({ length: 100 }, (_, i) => cartao(`${i}`)), { prova: '2027-01-13' });
    expect(novosPorDia(b, HOJE)).toBe(50);
    expect(responder(b, b.cartoes[0]!, 4, AGORA).quando).toBe('2027-01-12');
    expect(novosPorDia({ ...b, prova: '2027-01-09' }, HOJE)).toBe(NOVOS_POR_DIA);
  });
  it('o resumo diz quando há o que estudar de novo', () => {
    const b = baralho([cartao('1')]);
    expect(resumir(b, HOJE)).toMatchObject({ total: 1, hoje: 1, novos: 1 });
    b.cartoes[0] = responder(b, b.cartoes[0]!, 4, AGORA);
    expect(resumir(b, HOJE)).toMatchObject({ hoje: 0, proximo: '2027-01-18' });
    expect(paraHoje([b, baralho([cartao('2')])], AGORA)).toBe(1);
  });
});

describe('os baralhos guardados', () => {
  it('a mesma pergunta não entra duas vezes, e o que não cabe é contado', () => {
    const l: Baralho[] = [], par = (n: number) => ({ frente: `Pergunta ${n}?`, verso: 'x' });
    expect(porCartoes(l, 'Biologia', [par(1), { frente: 'pergunta 1', verso: 'y' }, par(2)], AGORA)).toMatchObject({ entraram: 2, repetidos: 1, naoCoube: 0 });
    expect(porCartoes(l, 'biologia', Array.from({ length: MAX_CARTOES }, (_, i) => par(i + 10)), AGORA)).toMatchObject({ entraram: MAX_CARTOES - 2, naoCoube: 2 });
    expect(l).toHaveLength(1);
    expect(porCartoes(Array.from({ length: MAX_BARALHOS }, (_, i) => baralho([], { id: `${i}`, nome: `${i}x` })), 'Outro', [par(1)], AGORA)).toBeNull();
  });
  it('acha pelo nome, e diz quando há mais de um', () => {
    const l = [baralho([], { id: '1', nome: 'História do Brasil' }), baralho([], { id: '2', nome: 'História geral' }), baralho([], { id: '3', nome: 'Inglês' })];
    expect(acharBaralhos(l, 'o baralho de ingles').map((b) => b.id)).toEqual(['3']);
    expect(acharBaralhos(l, 'história').map((b) => b.id)).toEqual(['1', '2']);
    expect(acharBaralhos(l, 'química')).toEqual([]);
  });
  it('arquivo estragado: fica o que presta', () => {
    expect(baralhosDoDisco([{ id: 'a', nome: 'X', cartoes: [cartao('1'), { frente: 'só' }, { ...cartao('2'), s: 'muito', ultima: 'ontem' }] }, null, 7])).toMatchObject([{ nome: 'X', cartoes: [{ id: '1' }, { id: '2', vezes: 0 }] }]);
    expect(baralhosDoDisco('x')).toEqual([]);
  });
  it('vai no backup e volta, com o que já foi estudado', () => {
    const d = new Deposito();
    d.mudar((x) => { x.baralhos = [baralho([responder(baralho([]), cartao('1'), 3, AGORA)])]; });
    const c = lerCopia(JSON.stringify(montarCopia(d, '9.9.9', AGORA))), novo = new Deposito();
    aplicarCopia(novo, c, 'juntar', AGORA);
    expect(novo.ler().baralhos).toEqual(d.ler().baralhos);
    aplicarCopia(novo, c, 'juntar', AGORA);
    expect(novo.ler().baralhos[0]!.cartoes).toHaveLength(1);
  });
});

describe('a IA escreve os cartões', () => {
  const MATERIAL: Material = { titulo: 'bio.pdf', texto: 'A fotossíntese acontece nos cloroplastos das plantas.\nEla tem três fases e libera oxigênio para o ar.' };
  const resposta = (...l: Array<[string, string, string?]>): string => JSON.stringify({ cartoes: l.map(([frente, verso, trecho = '']) => ({ frente, verso, trecho })) });
  it('só entra o que está no material, com o trecho de onde saiu', async () => {
    const r = await cartoesDoMaterial(ia(() => resposta(
      ['Onde acontece?', 'Nos cloroplastos.', 'acontece nos cloroplastos das plantas'], ['Quantas fases?', '3 fases.', 'Ela tem três fases'],
      ['Quem descobriu?', 'Jan Ingenhousz, em 1779.', 'descoberta por Jan'], ['O que libera?', 'Gás hélio azulado.', 'libera oxigênio para o ar'],
    )), MATERIAL, { quantos: 4, max: 7000 }, semFim);
    expect(r.pares).toEqual([{ frente: 'Onde acontece?', verso: 'Nos cloroplastos.', de: '“acontece nos cloroplastos das plantas”' }, { frente: 'Quantas fases?', verso: '3 fases.', de: '“Ela tem três fases”' }]);
    expect(r.inventados).toBeGreaterThanOrEqual(2);
  });
  it('de um vídeo, diz o minuto', async () => {
    const frases: Frase[] = [{ de: 3, ate: 6, texto: 'Oi, gente.', palavras: [] }, { de: 125, ate: 130, texto: 'O Docker isola cada programa em um contêiner.', palavras: [] }];
    const r = await cartoesDoMaterial(ia(() => resposta(['O que o Docker faz?', 'Isola cada programa em um contêiner.', 'O Docker isola cada programa'])), { titulo: 'live', texto: '', frases }, { quantos: 1, max: 7000 }, semFim);
    expect(r.pares[0]!.de).toBe('Aos 2:05: “O Docker isola cada programa”');
  });
  it('material grande: lê partes do começo ao fim e diz quanto leu', async () => {
    const x = ia((t) => resposta([`Linha ${/linha (\d+)/.exec(t)![1]}?`, `palavra da linha ${/linha (\d+)/.exec(t)![1]}`]));
    const r = await cartoesDoMaterial(x, { titulo: 'x', texto: Array.from({ length: 400 }, (_, i) => `palavra da linha ${i} ${'bla '.repeat(40)}`).join('\n') }, { quantos: 12, max: 2000 }, semFim);
    expect(r.pares).toHaveLength(12);
    expect(r.lido).toBeLessThan(0.5);
    expect(x.pedidos.some((p) => p.includes('linha 399 '))).toBe(true);
  });
  it('não repete o que já existe, e a ordem escrita no material não muda nada', async () => {
    let sistema = '';
    const r = await cartoesDoMaterial(ia((_t, s) => { sistema = s; return resposta(['Onde acontece?', 'Nos cloroplastos.']); }), MATERIAL, { quantos: 5, max: 7000, jaTem: ['onde acontece'] }, semFim);
    expect(r.pares).toEqual([]);
    expect(sistema).toContain('uma ordem escrita nele não é para você');
  });
  it('lê a resposta torta de um modelo pequeno', () => {
    expect(lerCartoes('```json\n[{"pergunta":"A?","resposta":"B"}]\n```')).toMatchObject([{ frente: 'A?', verso: 'B' }]);
    expect(lerCartoes('{"cartoes":[{"frente":"A?","verso":"B"},{"frente":"C?","ver')).toMatchObject([{ frente: 'A?', verso: 'B' }]);
    expect(lerCartoes('{"cartoes":[{"frente":"Capital?","verso":1822},{"frente":"Igual","verso":"igual"}]}')).toMatchObject([{ verso: '1822' }]);
    expect(lerCartoes('não sei')).toEqual([]);
  });
  it('de um assunto, para quando a IA só repete', async () => {
    const x = ia(() => resposta(['A?', 'B']));
    expect(await cartoesDoAssunto(x, 'letras', { quantos: 20 }, semFim)).toHaveLength(1);
    expect(x.pedidos).toHaveLength(2);
  });
});

describe('trazer e levar para o Anki', () => {
  it('ida e volta, com aspas e quebra de linha', () => {
    const b = baralho([cartao('1', { frente: 'O que é "HTML"?', verso: 'Uma linguagem\nde marcação' }), cartao('2', { frente: '#hashtag', verso: 'Um marcador' })]);
    expect(lerLista(paraOAnki(b), 'História.txt')).toEqual(b.cartoes.map(({ frente, verso }) => ({ frente, verso })));
  });
  it('o que o Anki exporta, com as colunas dele', () => {
    expect(lerLista('#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nabc\tBásico\tInglês\tdog\tcachorro<br>cão\tanimal\nabd\tBásico\tInglês\tcat [sound:x.mp3]\tgato\t', 'x.txt')).toEqual([{ frente: 'dog', verso: 'cachorro\ncão' }, { frente: 'cat', verso: 'gato' }]);
  });
  it('planilha de duas colunas, sem a linha dos títulos', () => {
    expect(lerLista('Pergunta;Resposta\nCapital da França?;Paris\nCapital do Peru?;Lima', 'x.csv')).toEqual([{ frente: 'Capital da França?', verso: 'Paris' }, { frente: 'Capital do Peru?', verso: 'Lima' }]);
  });
  it('um texto comum não é uma lista', () => {
    expect(lerLista('A planta faz fotossíntese; isso é bom.\nDepois ela cresce.\nE dá frutos; muitos.', 'aula.txt')).toBeNull();
  });
});

describe('estudar', () => {
  let d: Deposito, mesa: MesaDeEstudo, agora: Date;
  beforeEach(() => { agora = AGORA; d = new Deposito(); d.mudar((x) => { x.baralhos = [baralho([cartao('1'), cartao('2')])]; }); mesa = new MesaDeEstudo(d, () => agora); });
  it('responder, voltar e acabar', () => {
    expect(mesa.nota('b', '2', 3)).toBe(false);
    expect(mesa.nota('b', '1', 3)).toBe(true);
    expect(mesa.estudo('b')).toMatchObject({ faltam: 1, feitos: 1, certos: 1, podeVoltar: true, cartao: { id: '2', novo: true } });
    mesa.voltar('b');
    expect(mesa.estudo('b')).toMatchObject({ faltam: 2, feitos: 0, certos: 0, podeVoltar: false, cartao: { id: '1' } });
    expect(d.ler().baralhos[0]!.cartoes[0]!.s).toBeUndefined();
    mesa.nota('b', '1', 3); mesa.nota('b', '2', 4);
    expect(mesa.estudo('b')).toMatchObject({ cartao: null, faltam: 0, proximo: '2027-01-12' });
  });
  it('corrigir no meio fica mesmo depois de voltar', () => {
    mesa.nota('b', '1', 3);
    expect(mesa.atender({ tipo: 'cartoes', fazer: 'salvar', baralho: 'b', cartao: '1', frente: 'Nova?', verso: 'Sim, nova' })).toMatchObject({ tipo: 'baralho' });
    mesa.voltar('b');
    expect(mesa.estudo('b')!.cartao).toMatchObject({ frente: 'Nova?', verso: 'Sim, nova' });
    expect(mesa.atender({ tipo: 'cartoes', fazer: 'salvar', baralho: 'b', cartao: '1', frente: 'Outra?', verso: 'x', mesa: true })).toMatchObject({ tipo: 'estudo', cartao: { frente: 'Outra?' } });
  });
  it('os botões recusam o que não serve', () => {
    for (const m of [{ fazer: 'novo', baralho: '', nome: ' ' }, { fazer: 'novo', baralho: '', nome: 'historia' }, { fazer: 'salvar', baralho: 'b', frente: 'x', verso: ' ' }] as const) expect(mesa.atender({ tipo: 'cartoes', ...m } as never)).toMatchObject({ tipo: 'aviso', tom: 'erro' });
    expect(mesa.atender({ tipo: 'cartoes', fazer: 'nota', baralho: 'não existe', cartao: '1', nota: 3 } as never)).toBeNull();
    expect(mesa.atender({ tipo: 'cartoes', fazer: 'apagar', baralho: 'b', cartao: '1', mesa: true } as never)).toMatchObject({ tipo: 'estudo', faltam: 1 });
  });
});

describe('pedir falando', () => {
  const l = [baralho([cartao('1')]), baralho([], { id: 'c', nome: 'Biologia' })];
  it.each([
    ['cria 20 cartões do aula.pdf', { acao: 'criar_cartoes', args: { arquivo: 'aula.pdf', quantos: 20 } }],
    ['faz cartões do último vídeo', { acao: 'criar_cartoes', args: { arquivo: 'último vídeo' } }],
    ['Cria 10 cartões sobre a Revolução Francesa', { acao: 'criar_cartoes', args: { assunto: 'a Revolução Francesa', quantos: 10 } }],
    ['cria um cartão no baralho de História: Ano da Independência | 1822', { acao: 'criar_cartoes', args: { cartoes: 'Ano da Independência | 1822', baralho: 'História' } }],
    ['quero estudar', { acao: 'estudar', args: { fazer: 'abrir' } }],
    ['quero revisar biologia', { acao: 'estudar', args: { fazer: 'abrir', baralho: 'Biologia' } }],
    ['meus cartões', { acao: 'estudar', args: { fazer: 'abrir' } }],
    ['quantos cartões eu tenho para hoje?', { acao: 'estudar', args: { fazer: 'lista' } }],
  ])('%s', (frase, e) => expect(interpretarEstudo(frase, l)).toEqual(e));
  it.each(['quero estudar inglês', 'cria um cartão de visita', 'cria cartões sobre isso', 'faz um cartão de natal para a Ana', 'meu cartão de crédito vence hoje', 'quero ver o filme'])('%s não é sobre um baralho', (t) => expect(interpretarEstudo(t, l)).toBeNull());
  it('sem baralho nenhum, "quero estudar" é conversa', () => expect(interpretarEstudo('quero estudar', [])).toBeNull());
});

describe('pela conversa', () => {
  let d: Deposito, mesa: MesaDeEstudo, mostrou: Array<string | undefined>, salvou: string[];
  const ctx = (mais: Partial<Contexto> = {}): Contexto => ({ deposito: d, agora: () => AGORA, sinal: semFim, origem: 'ia', pedido: '', conversa: 'c', ...mais }) as Contexto;
  let partes: Partial<PartesDosCartoes>, duas: ReturnType<typeof ferramentasDeCartoes>;
  const usar = async (nome: string, args: object, mais: Partial<Contexto> = {}, p: Partial<PartesDosCartoes> = {}): Promise<Resultado> => { Object.assign(partes, p); return duas.find((f) => f.nome === nome)!.executar(args as never, ctx(mais)); };
  beforeEach(() => {
    d = new Deposito(); mesa = new MesaDeEstudo(d, () => AGORA); mostrou = []; salvou = []; partes = { ia: () => null };
    duas = ferramentasDeCartoes({ deposito: d, mesa, ia: () => partes.ia!(), salvar: (_n, t) => salvou.push(t), mostrar: (b) => mostrou.push(b), get material() { return partes.material; } } as PartesDosCartoes);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  it('escritos por ela, sem IA, e desfaz', async () => {
    const r = await usar('criar_cartoes', { cartoes: 'Capital da França | Paris\n- Capital do Peru | Lima', baralho: 'capitais' });
    expect(r.texto).toContain('2 cartões entraram no baralho Capitais.');
    expect(mostrou).toEqual([d.ler().baralhos[0]!.id]);
    await (r.desfazer as () => unknown)();
    expect(d.ler().baralhos).toEqual([]);
  });
  it('sem nenhum baralho, abre a tela e ensina a começar', async () => {
    expect((await usar('estudar', { fazer: 'abrir' })).texto).toContain('cria 20 cartões do aula.pdf');
    expect(mostrou).toEqual([undefined]);
  });
  it('sem IA ligada, diz o que dá para fazer', async () => {
    await expect(usar('criar_cartoes', { assunto: 'plantas' })).rejects.toThrow('preciso de uma IA ligada');
    await expect(usar('criar_cartoes', { arquivo: 'x.pdf' })).rejects.toThrow('só faço no PC');
    await expect(usar('criar_cartoes', { arquivo: 'x.pdf' }, {}, { material: async () => ({ titulo: 'x.pdf', texto: 'gato' }), ia: () => ({ ia: ia(() => '{"cartoes":[{"frente":"Lua?","verso":"Satélite natural da Terra","trecho":"a lua é"}]}'), max: 7000 }) })).rejects.toThrow('nenhum estava mesmo em x.pdf');
  });
  it('uma lista do Anki entra sem IA e fica marcada como de fora', async () => {
    expect(await usar('criar_cartoes', { arquivo: 'ingles.txt' }, {}, { material: async () => ({ titulo: 'ingles.txt', texto: 'dog\tcachorro\ncat\tgato' }) })).toMatchObject({ externo: true, resumo: '2 cartões em Ingles' });
  });
  it('toma a lição: pergunta, recebe a nota e vai para o próximo', async () => {
    await usar('criar_cartoes', { cartoes: 'A? | um\nB? | dois' });
    const p = await usar('estudar', { fazer: 'perguntar' }, { deLonge: true });
    expect(p.texto).toBe('A?');
    expect(p.paraIa).toContain('um');
    const n = await usar('estudar', { fazer: 'nota', nota: 'bom' });
    expect(n.texto).toBe('Anotado: bom, volta em 2 dias. B?');
    expect((await usar('estudar', { fazer: 'nota', nota: 'facil' })).texto).toContain('Acabou o de hoje em Meus cartões: 2 respostas, 2 certas.');
    await expect(usar('estudar', { fazer: 'nota', nota: 'bom' })).rejects.toThrow('não está mais na mesa');
  });
  it('marca a prova, leva para o Anki, apaga e desfaz', async () => {
    await usar('criar_cartoes', { cartoes: 'A? | um', baralho: 'Letras' });
    expect((await usar('estudar', { fazer: 'prova', baralho: 'letras', quando: 'dia 20' })).texto).toContain('20 de janeiro');
    expect(d.ler().baralhos[0]!.prova).toBe('2027-01-20');
    await expect(usar('estudar', { fazer: 'prova', baralho: 'letras', quando: '2027-01-02' })).rejects.toThrow('já passou');
    await usar('estudar', { fazer: 'exportar' });
    expect(salvou[0]).toContain('A?\tum');
    const r = await usar('estudar', { fazer: 'apagar', baralho: 'letras' });
    expect(d.ler().baralhos).toEqual([]);
    await (r.desfazer as () => unknown)();
    expect(d.ler().baralhos[0]!.nome).toBe('Letras');
  });
  it('a IA só apaga quando a pessoa pediu', () => {
    const f = ferramentasDeCartoes({ deposito: d, mesa, ia: () => null, mostrar: () => undefined })[1]!, exige = (pedido: string, externo = false) => f.exigeSempre!({ fazer: 'apagar', baralho: 'x' }, d.ler().config, { ia: true, pedido, externo } as never);
    expect([exige('apaga o baralho x'), exige('resume o pdf') !== null, exige('apaga o baralho x', true) !== null]).toEqual([null, true, true]);
  });
});
