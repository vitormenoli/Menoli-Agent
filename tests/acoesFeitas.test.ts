import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { combina, contarAcoes, limparResumo, paraPlanilha, type AcaoFeita, type PedidoDeAcoes } from '../nucleo/acoesFeitas';
import { DepositoComOutraIa } from '../nucleo/agentes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeAcoesFeitas } from '../nucleo/ferramentas/acoesFeitas';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo } from '../nucleo/provedores/tipos';
import type { Atividade } from '../nucleo/tipos';
import { AcoesNaPasta } from '../servidor/acoesFeitas';
import { DepositoDoCelular } from '../servidor/celular';

const pasta = mkdtempSync(join(tmpdir(), 'menoli-historico-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));
let n = 0, onde: string, hora = new Date(2027, 0, 15, 10), ligado: boolean, guarda: AcoesNaPasta;
beforeEach(() => { onde = join(pasta, String(++n)); hora = new Date(2027, 0, 15, 10); ligado = true; guarda = new AcoesNaPasta(onde, () => ligado, () => hora); });
const acao = (o: Partial<AcaoFeita> = {}): AcaoFeita => ({ id: `a${++n}`, quando: hora.toISOString(), ferramenta: 'criar_arquivo', titulo: 'Criar arquivo', resumo: 'nota.txt', origem: 'ia', resultado: 'ok', ...o });
const tudo: PedidoDeAcoes = { busca: '', filtro: 'tudo' };
const ids = async (p: Partial<PedidoDeAcoes> = {}, max = 50) => (await guarda.procurar({ ...tudo, ...p }, max)).itens.map((a) => a.id);

describe('no disco', () => {
  it('guarda, continua depois de abrir de novo, e vem do mais novo para o mais velho', async () => {
    guarda.anotar(acao({ id: 'um' })); hora = new Date(2027, 0, 15, 11); guarda.anotar(acao({ id: 'dois' }));
    guarda = new AcoesNaPasta(onde, () => true, () => hora);
    expect(await ids()).toEqual(['dois', 'um']);
  });
  it('desfeita em outro mês continua ligada à ação', async () => {
    guarda.anotar(acao({ id: 'um' })); hora = new Date(2027, 1, 2); guarda.desfez('um', hora.toISOString());
    expect(readdirSync(onde)).toEqual(['2027-01.jsonl', '2027-02.jsonl']);
    expect((await guarda.procurar(tudo, 5)).itens[0]).toMatchObject({ id: 'um', voltou: hora.toISOString() });
    expect(await ids({ filtro: 'mudancas' })).toEqual([]);
    expect(await ids({ filtro: 'desfeitas' })).toEqual(['um']);
  });
  it('na primeira vez traz o que a versão antiga guardava, e só nela', async () => {
    const antiga = (id: string, quando: string, o: Partial<Atividade> = {}): Atividade => ({ id, quando, ferramenta: 'criar_arquivo', titulo: 'Criar arquivo', resumo: 'nota.txt', origem: 'ia', resultado: 'ok', podeDesfazer: false, ...o });
    const velhas = [antiga('tres', '2027-01-02T12:00:00.000Z'), antiga('dois', '2026-12-31T15:00:00.000Z', { resultado: 'desfeita' }), antiga('um', '2026-12-30T12:00:00.000Z', { dif: { caminho: '/a/b.txt', mais: 1, menos: 0, novo: true } }), antiga('x', 'ontem')];
    guarda.trazer(velhas);
    expect(readdirSync(onde)).toEqual(['2026-12.jsonl', '2027-01.jsonl']);
    expect(await ids()).toEqual(['tres', 'dois', 'um']);
    expect(await ids({ filtro: 'desfeitas' })).toEqual(['dois']);
    expect(await ids({ de: '2026-12-31', ate: '2026-12-31' })).toEqual(['dois']);
    expect((await guarda.procurar({ ...tudo, busca: 'b.txt' }, 5)).itens[0]!.onde).toEqual([{ fez: 'criou', caminho: '/a/b.txt' }]);
    guarda.trazer(velhas);
    expect(await ids()).toHaveLength(3);
    // Apagou: abrir de novo não pode trazer de volta.
    await guarda.apagarTudo(); guarda.trazer(velhas);
    expect(await ids()).toEqual([]);
  });
  it('com o histórico desligado, não traz nada', async () => {
    ligado = false; guarda.trazer([{ id: 'a', quando: hora.toISOString(), ferramenta: 'x', titulo: 'x', resumo: '', origem: 'ia', resultado: 'ok', podeDesfazer: false }]);
    ligado = true;
    expect(await ids()).toEqual([]);
  });
  it('uma linha estragada não leva as outras', async () => {
    guarda.anotar(acao({ id: 'um' }));
    appendFileSync(join(onde, '2027-01.jsonl'), '\n{"id":"cort');
    guarda.anotar(acao({ id: 'dois' }));
    appendFileSync(join(onde, '2027-01.jsonl'), '\nnull\n[]\n{"id":1,"quando":"ontem"}\n{"id":"x","quando":"2027-01-15T10:00:00Z"}');
    expect(await ids()).toEqual(['dois', 'um']);
  });
  it('página por página, sem repetir', async () => {
    for (let i = 0; i < 7; i++) { hora = new Date(2027, 0, 15, 10, i); guarda.anotar(acao({ id: `p${i}` })); }
    const a = await guarda.procurar(tudo, 3);
    expect(a).toMatchObject({ mais: true });
    const b = await guarda.procurar({ ...tudo, antes: a.itens.at(-1)!.quando }, 4);
    expect(b.mais).toBe(false);
    expect([...a.itens, ...b.itens].map((x) => x.id)).toEqual(['p6', 'p5', 'p4', 'p3', 'p2', 'p1', 'p0']);
  });
  it('tira o que passou de um ano, e só o que é dele', async () => {
    guarda.anotar(acao());
    for (const f of ['2025-12.jsonl', '2026-01.jsonl', '2025-12.txt']) writeFileSync(join(onde, f), '');
    guarda = new AcoesNaPasta(onde, () => true, () => hora); guarda.anotar(acao());
    await vi.waitFor(() => expect(readdirSync(onde).sort()).toEqual(['2025-12.txt', '2026-01.jsonl', '2027-01.jsonl']));
  });
  it('desligado não anota, e o que já tinha continua', async () => {
    guarda.anotar(acao({ id: 'um' })); ligado = false; guarda.anotar(acao()); guarda.desfez('um', hora.toISOString());
    expect(await ids()).toEqual(['um']);
  });
  it('sem conseguir gravar, a ação segue e o erro sai uma vez', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(onde, 'sou um arquivo');
    guarda.anotar(acao()); guarda.anotar(acao());
    expect(erro).toHaveBeenCalledTimes(1);
    erro.mockRestore();
  });
  it('apaga tudo', async () => { guarda.anotar(acao()); await guarda.apagarTudo(); expect(await ids()).toEqual([]); guarda.anotar(acao({ id: 'novo' })); expect(await ids()).toEqual(['novo']); });
  it('um ano cheio responde rápido', async () => {
    guarda.anotar(acao());
    for (let m = 1; m <= 12; m++) writeFileSync(join(onde, `2026-${String(m).padStart(2, '0')}.jsonl`), Array.from({ length: 4000 }, (_, i) => JSON.stringify(acao({ id: `${m}-${i}`, quando: new Date(2026, m - 1, 2).toISOString() }))).join('\n'));
    const t0 = performance.now();
    expect(await ids({ busca: 'não existe' })).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('busca', () => {
  const a = acao({ titulo: 'Mover arquivos', resumo: '3 fotos', onde: [{ fez: 'moveu', caminho: 'D:\\Viagem\\praia.jpg', de: 'C:\\Downloads\\praia.jpg' }], agente: 'Ana' });
  it.each([['viagem', true], ['downloads PRAIA', true], ['ana', true], ['mover neve', false], ['', true]])('%s', (busca, sim) => expect(combina(a, { ...tudo, busca })).toBe(sim));
  it('datas, contando os dois dias', () => {
    expect(combina(a, { ...tudo, de: '2027-01-15', ate: '2027-01-15' })).toBe(true);
    expect(combina(a, { ...tudo, de: '2027-01-16' })).toBe(false);
    expect(combina(a, { ...tudo, ate: '2027-01-14' })).toBe(false);
  });
});

describe('texto', () => {
  it('o resumo sai em uma linha, sem nada sigiloso', () => {
    const chave = `gh${'p'}_${'a1B2'.repeat(9)}`;
    expect(limparResumo(`roda\n\tcom ${chave} e cartão 4242 4242 4242 4242, CPF 529.982.247-25, senha: flor123`)).toBe('roda com [chave] e cartão [cartão], CPF [cpf], senha: [senha]');
    expect(limparResumo('x'.repeat(5000))).toHaveLength(200);
  });
  it('planilha: aspas, acento e nada vira fórmula', () => {
    const t = paraPlanilha([acao({ titulo: 'Diz "oi"; tchau', resumo: '=CMD()', agente: 'Ana' })]);
    expect(t.startsWith('\uFEFF"Quando";')).toBe(true);
    expect(t).toContain('"Diz ""oi""; tchau";"\'=CMD()";"Agente Ana";"Feita"');
  });
  it('conta', () => {
    expect(contarAcoes([], false, 'hoje')).toBe('Não fiz nada hoje.');
    expect(contarAcoes([acao()], false, 'ontem')).toBe('1 ação ontem.');
    expect(contarAcoes([acao(), acao({ resultado: 'negada' }), acao({ resultado: 'erro' }), acao({ voltou: 'x' })], false, 'hoje')).toBe('4 ações hoje: 1 você não autorizou, 1 deu erro, 1 foi desfeita.');
  });
  it.each([
    ['o que você fez ontem?', { dia: 'ontem' }], ['O que você fez hoje', { dia: 'hoje' }], ['me conta o que você fez na segunda', { dia: 'segunda' }], ['o que vc mexeu no meu pc hoje?', { dia: 'hoje' }], ['o que você fez dia 12/01', { dia: '12/01' }], ['o que você já fez?', {}],
    ['abre o histórico de ações', { abrir: 'sim' }], ['mostra o registro das suas ações', { abrir: 'sim' }],
  ])('%s', (t, args) => expect(interpretar(t, hora)).toEqual({ acao: 'ver_acoes', args }));
  it.each(['o que eu fiz ontem?', 'o que você fez com o relatório?', 'abre o histórico', 'o que você fez de errado?', 'o que você fez pra mim?', 'o que você já criou?'])('não é isso: %s', (t) => expect(interpretar(t, hora)?.acao).not.toBe('ver_acoes'));
});

describe('no assistente', () => {
  let deposito: Deposito, saidas: DoServidor[], assistente: Assistente, passos: Passo[], aceita: boolean;
  const f = (nome: string, o: Partial<Ferramenta>): Ferramenta => ({ nome, titulo: `T ${nome}`, descricao: '', grupo: 'pc', nivel: 'livre', parametros: esquema({ texto: { type: 'string', description: '' } }), executar: () => ({ texto: 'Foi.' }), ...o });
  const montar = (d: Deposito = deposito) => new Assistente({
    deposito: d, nomeProvedor: (id) => id, prazoConfirmacaoMs: 50, agora: () => hora,
    registro: new Registro([
      f('cria', { executar: () => ({ texto: 'Criei.', resumo: 'nota.txt', rastro: [{ fez: 'criou', caminho: 'D:\\nota.txt' }], desfazer: () => 'Voltei.' }) }),
      f('le', { soLeitura: true, executar: () => ({ texto: 'CONTEUDO DO ARQUIVO', externo: true }) }), f('falha', { executar: () => { throw new ErroFerramenta('Não achei.'); } }), f('pede', { nivel: 'confirmar' }), f('calada', { quieta: true }),
      ...ferramentasDeAcoesFeitas({ guarda, ligado: () => ligado, mostrar: (busca) => saidas.push({ tipo: 'mostrar_acoes', busca }) }),
    ]),
    emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => assistente.confirmar(m.pedido.id, aceita)); },
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift() ?? { texto: 'ok', chamadas: [] } }),
  });
  beforeEach(() => { deposito = new Deposito(); deposito.guardaDeAcoes = guarda; deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' } as never); }); saidas = []; passos = []; aceita = false; assistente = montar(); });
  const usar = async (...nomes: string[]) => { passos = [{ texto: '', chamadas: nomes.map((nome, i) => ({ id: String(i), nome, args: {} })) } as unknown as Passo]; await assistente.falar(`t${++n}`, 'faz aí'); };

  it('anota o que fez, leu, falhou e foi negado, sem o conteúdo lido', async () => {
    await usar('cria', 'calada', 'falha', 'pede', 'le');
    const { itens } = await guarda.procurar(tudo, 20);
    expect(itens.map((a) => [a.ferramenta, a.resultado, a.resumo])).toEqual([['le', 'ok', ''], ['pede', 'negada', 'Você não autorizou'], ['falha', 'erro', 'Não achei.'], ['cria', 'ok', 'nota.txt']]);
    expect(itens[3]!.onde).toEqual([{ fez: 'criou', caminho: 'D:\\nota.txt' }]);
    expect(itens[0]!.consulta).toBe(true);
    expect(readFileSync(join(onde, '2027-01.jsonl'), 'utf8')).not.toMatch(/CONTEUDO|faz aí/);
    expect(deposito.ler().atividades.map((a) => a.id)).toEqual(itens.filter((a) => !a.consulta).map((a) => a.id));
  });
  it('desfazer fica marcado', async () => {
    await usar('cria');
    await assistente.desfazer();
    expect((await guarda.procurar(tudo, 5)).itens[0]).toMatchObject({ ferramenta: 'cria', voltou: hora.toISOString() });
  });
  it('em conversa temporária, fica só o nome da ação', async () => {
    Object.defineProperty(assistente, 'temporaria', { get: () => true });
    await usar('cria');
    const a = (await guarda.procurar(tudo, 5)).itens[0]!;
    expect(a).toMatchObject({ titulo: 'T cria', resumo: 'Em uma conversa temporária' });
    expect(a.onde).toBeUndefined();
  });
  it('o que vem dos agentes e do celular entra na mesma lista', () => {
    expect(new DepositoComOutraIa(deposito, () => undefined).acoes()).toBe(guarda);
    expect(new DepositoDoCelular(deposito).acoes()).toBe(guarda);
  });
  it('sem o histórico, conta o que criou', async () => {
    const so = new Assistente({ deposito: new Deposito(), nomeProvedor: (id) => id, registro: new Registro([f('ver_criados', { executar: () => ({ texto: 'Criei um site.' }) })]), emitir: (m) => saidas.push(m), provedor: async () => { throw new Error('sem IA'); } });
    await so.falar('z', 'o que você fez ontem?');
    expect(saidas.findLast((m) => m.tipo === 'resposta')).toMatchObject({ texto: 'Criei um site.' });
  });
  it('responde "o que você fez hoje?" e abre a lista', async () => {
    await usar('cria');
    await assistente.falar('x', 'o que você fez hoje?');
    expect(saidas.findLast((m) => m.tipo === 'resposta')).toMatchObject({ texto: expect.stringMatching(/^1 ação hoje\.\n- 10:00 T cria: nota\.txt/), fala: '1 ação hoje.' });
    for (let i = 0; i < 60; i++) guarda.anotar(acao({ resultado: i ? 'ok' : 'erro' }));
    await assistente.falar('w', 'o que você fez hoje?');
    expect(saidas.findLast((m) => m.tipo === 'resposta')).toMatchObject({ fala: '61 ações hoje: 1 deu erro.' });
    await assistente.falar('y', 'abre o histórico de ações');
    expect(saidas).toContainEqual({ tipo: 'mostrar_acoes', busca: '' });
  });
});
