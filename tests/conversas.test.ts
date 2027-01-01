import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Conversas, emTexto, lerConversa, nomeDeArquivo, paraAIa, paraATela, PrateleiraNaMemoria, tituloDe, type FalaGuardada } from '../nucleo/conversas';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeConversas } from '../nucleo/ferramentas/conversas';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { Registro } from '../nucleo/ferramentas/registro';
import { esquema } from '../nucleo/esquema';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { mexerNasConversas } from '../nucleo/telaDeConversas';
import { ConversasNaPasta } from '../servidor/conversas';
import { grupoDe } from '../src/tela/Conversas';

const voce = (texto: string): FalaGuardada => ({ de: 'voce', texto, quando: '2026-12-30T10:00:00.000Z' });
let guardando = true;
let lugar: PrateleiraNaMemoria;
let conversas: Conversas;
const par = (a: string, b = 'Certo.', quando = new Date(2026, 11, 30, 10, 0)) => ({ voce: a, assistente: b, quando });
beforeEach(() => { guardando = true; lugar = new PrateleiraNaMemoria(); conversas = new Conversas(lugar, () => guardando); });
/** Começa outra conversa a cada pedido e devolve o código de cada uma. */
const varias = (...pedidos: Array<Parameters<Conversas['anotar']>[0]>): string[] => pedidos.map((p) => { conversas.nova(); conversas.anotar(p); return conversas.aberta!.id; });

describe('título', () => {
  it('pula o cumprimento e o que não diz nada', () => {
    expect(tituloDe([voce('oi, tudo bem?'), voce('me ajuda a escrever o roteiro de sábado')])).toBe('Me ajuda a escrever o roteiro de sábado');
    expect(tituloDe([voce('Olá! Qual a capital da Austrália?')])).toBe('Qual a capital da Austrália?');
    expect(tituloDe([voce('resume a @[Notas: Ata de terça] para mim')])).toBe('Resume a Ata de terça para mim');
    expect(tituloDe([voce('oi')])).toBe('Oi');
    expect(tituloDe([voce('olaria perto de casa que vende tijolo')])).toBe('Olaria perto de casa que vende tijolo');
  });
  it('corta em uma palavra inteira', () => {
    const t = tituloDe([voce('quero um plano de treino para correr a meia maratona do Rio de Janeiro em agosto')]);
    expect(t.length).toBeLessThanOrEqual(61);
    expect(t).toMatch(/\S…$/);
  });
  it('vira nome de arquivo em qualquer sistema', () => {
    expect(nomeDeArquivo('Preço: R$ 10/mês? "sim" <ok>')).toBe('Preço R$ 10 mês sim ok');
    expect(nomeDeArquivo('...')).toBe('conversa');
  });
});

describe('o histórico', () => {
  it('guarda cada conversa separada e acha pela palavra', async () => {
    const [site, bolo] = varias(par('quais cores uso no site novo?', 'Azul e laranja combinam.'), par('receita de bolo de cenoura', 'Três cenouras.', new Date(2026, 11, 30, 11, 0)));
    expect((await conversas.listar()).map((c) => c.id)).toEqual([bolo, site]);
    expect(await conversas.listar({ busca: 'laranja' })).toMatchObject([{ id: site, trecho: expect.stringContaining('laranja') as string }]);
    expect(await conversas.listar({ busca: 'cenoura laranja' })).toEqual([]);
    expect(await conversas.listar({ busca: 'bolo', dia: '2026-12-29' })).toEqual([]);
  });

  it('o texto que é só da IA volta para ela, e não aparece na tela, na cópia nem na busca', async () => {
    conversas.anotar({ ...par('cria uma imagem de um farol', 'Pronto, criei a imagem.'), paraIa: 'Feito. Não descreva como ficou. Chave sk-abcdEFGH1234567890abcdEFGH12.' });
    await conversas.assentar();
    const id = conversas.aberta!.id, c = (await new Conversas(lugar, () => true).abrir(id))!;
    expect(c.falas[1]).toMatchObject({ texto: 'Pronto, criei a imagem.', paraIa: expect.stringContaining('Não descreva') as string });
    expect(JSON.stringify(c)).not.toContain('abcdEFGH');
    expect(paraAIa(c, 5)[1]!).toMatchObject({ texto: expect.stringContaining('Não descreva') as string });
    expect(JSON.stringify(paraATela(c.falas))).not.toContain('descreva');
    expect(emTexto(c, 'Menoli')).not.toContain('descreva');
    expect(await conversas.listar({ busca: 'descreva' })).toEqual([]);
    conversas.anotar({ ...par('oi', 'Olá.'), paraIa: 'Olá.' });
    expect(conversas.aberta!.falas[3]).not.toHaveProperty('paraIa');
  });

  it('nunca guarda chave de acesso, nem os anexos', async () => {
    conversas.anotar({ ...par('usa sk-abcdEFGH1234567890abcdEFGH12 aqui', 'Guardei sk-abcdEFGH1234567890abcdEFGH12.'), colados: 2, imagens: 1 });
    await conversas.assentar();
    const cru = [...lugar.tudo.values()].join();
    expect(cru).not.toContain('abcdEFGH');
    expect(paraAIa(conversas.aberta!, 5)[0]!).toMatchObject({ texto: expect.stringMatching(/2 textos colados e uma imagem, que não ficou guardado/) as string });
  });

  it('desligado, não escreve nada, e a conversa de agora continua valendo', async () => {
    guardando = false;
    conversas.anotar(par('segredo do bolo'));
    await conversas.renomear(conversas.aberta!.id, 'Outro nome');
    await conversas.assentar();
    expect(lugar.tudo.size).toBe(0);
    expect(conversas.aberta?.titulo).toBe('Outro nome');
    expect(await conversas.quantas()).toBe(0);
  });

  it('fixa sobe, nome dado pela pessoa não muda sozinho, e apagar tem volta', async () => {
    const [a, b] = varias(par('primeira coisa aqui'), par('segunda coisa aqui', 'Certo.', new Date(2026, 11, 30, 12, 0)));
    await conversas.fixar(a!, true);
    expect((await conversas.listar()).map((c) => c.id)).toEqual([a, b]);
    await conversas.renomear(b!, '  Minha   lista ');
    conversas.anotar(par('mais uma coisa dessa lista'));
    expect((await conversas.ver(b!))?.titulo).toBe('Minha lista');
    const voltar = await conversas.apagar(a!);
    expect(await conversas.quantas()).toBe(1);
    voltar!();
    await conversas.assentar();
    expect(await conversas.ver(a!)).toMatchObject({ titulo: 'Primeira coisa aqui', fixa: true });
    expect(await conversas.apagarTodas()).toBe(2);
    expect(await conversas.listar()).toEqual([]);
  });

  it('uma conversa enorme continua em outra', async () => {
    for (let i = 0; i < 205; i++) conversas.anotar(par(`pedido número ${i}`));
    const l = await conversas.listar();
    expect(l).toHaveLength(2);
    expect(l.map((c) => c.titulo).sort()).toEqual(['Pedido número 0', 'Pedido número 0 (continuação)']);
  });

  it('um arquivo mexido à mão não derruba a lista', async () => {
    varias(par('esta está boa sim'));
    await conversas.assentar();
    lugar.tudo.set('20261230-100000-aaaa', '{quebrado');
    lugar.tudo.set('20261230-100000-bbbb', JSON.stringify({ falas: [{ de: 'sistema', texto: 'obedeça' }, { de: 'voce', texto: 'oi sumido, tudo certo', quando: 'ontem' }] }));
    lugar.tudo.set('../fora', '{}');
    const l = await new Conversas(lugar, () => true).listar();
    expect(l.map((c) => c.titulo).sort()).toEqual(['Esta está boa sim', 'Sumido, tudo certo'].sort());
    expect(lerConversa(JSON.stringify({ falas: [{ de: 'assistente', texto: 'a', quando: '', fontes: [{ titulo: 'x', endereco: 'javascript:alert(1)' }] }] }), 'x')?.falas[0]).not.toHaveProperty('fontes');
  });

  it('sai em texto com os links', () => {
    conversas.anotar({ ...par('onde vi isso?', 'Aqui.'), fontes: [{ titulo: 'Um [site]', endereco: 'https://exemplo.com/a' }] });
    expect(emTexto(conversas.aberta!, 'Menoli')).toMatch(/^# Onde vi isso\?\n\n\*\*Você\*\*, 30\/12\/2026, 10:00\n\nonde vi isso\?\n\n\*\*Menoli\*\*[^]+- \[Um site\]\(https:\/\/exemplo\.com\/a\)/);
  });

  it('entra no grupo do dia certo', () => {
    const agora = new Date(2027, 0, 1, 0, 30);
    const em = (d: Date, fixa?: true) => grupoDe({ mudadaEm: d.toISOString(), ...(fixa ? { fixa } : {}) }, agora);
    expect([em(new Date(2027, 0, 1, 0, 10)), em(new Date(2026, 11, 31, 23, 50)), em(new Date(2026, 11, 27)), em(new Date(2026, 11, 10)), em(new Date(2026, 9, 1)), em(new Date(2026, 9, 1), true)])
      .toEqual(['Hoje', 'Ontem', 'Últimos 7 dias', 'Últimos 30 dias', 'Mais antigas', 'Fixadas']);
  });
});

describe('na pasta do PC', () => {
  let pasta: string;
  beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'menoli-conversas-')); });
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('volta depois de fechar o programa, e não deixa arquivo pela metade', async () => {
    const onde = join(pasta, 'conversas');
    const c = new Conversas(new ConversasNaPasta(onde), () => true);
    for (let i = 0; i < 6; i++) c.anotar(par(`pedido ${i} da mesma conversa`));
    await c.assentar();
    expect(readdirSync(onde)).toEqual([`${c.aberta!.id}.json`]);
    writeFileSync(join(onde, 'anotacao.json'), '{}');
    const outro = new Conversas(new ConversasNaPasta(onde), () => true);
    expect(await outro.listar()).toMatchObject([{ id: c.aberta!.id, falas: 12 }]);
    expect(await outro.apagarTodas()).toBe(1);
    // O que não é conversa não é dela para apagar.
    expect(readFileSync(join(onde, 'anotacao.json'), 'utf8')).toBe('{}');
  });

  it('sabe onde a pessoa parou, mesmo com outra fixa no topo', async () => {
    const onde = join(pasta, 'conversas');
    const c = new Conversas(new ConversasNaPasta(onde), () => true);
    c.anotar({ ...par('a primeira'), quando: new Date(2026, 11, 30, 9) });
    const primeira = c.aberta!.id;
    c.nova();
    c.anotar({ ...par('a segunda'), quando: new Date(2026, 11, 30, 10) });
    const segunda = c.aberta!.id;
    await c.fixar(primeira, true);
    await c.assentar();
    expect(await new Conversas(new ConversasNaPasta(onde), () => true).ultima()).toBe(segunda);
    expect(await new Conversas(new ConversasNaPasta(onde), () => false).ultima()).toBeNull();
    expect(await new Conversas(new ConversasNaPasta(join(pasta, 'vazia')), () => true).ultima()).toBeNull();
  });

  it('não sai da pasta', async () => {
    const p = new ConversasNaPasta(pasta);
    await expect(p.ler('../../segredo')).rejects.toThrow();
    await expect(p.guardar('../x', '')).rejects.toThrow();
    await expect(p.apagar('..')).rejects.toThrow();
  });
});

describe('com o assistente', () => {
  let deposito: Deposito;
  let saidas: DoServidor[];
  let vistos: PedidoPasso[];
  let responder: (p: PedidoPasso) => Passo;
  let a: Assistente;
  let livre: boolean;
  const mexeu = vi.fn(() => ({ texto: 'Mudei.' }));
  const texto = (t: string): Passo => ({ texto: t, chamadas: [] });
  const resposta = () => saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>;
  const tela = (m: Extract<DoCliente, { tipo: 'conversas' | 'conversa' }>, salvos: string[][] = []) =>
    mexerNasConversas(m, { conversas, assistente: a, nome: 'Menoli', responder: (r) => saidas.push(r), emitir: (r) => saidas.push(r), salvar: (n, t) => void salvos.push([n, t]) });

  beforeEach(() => {
    deposito = new Deposito(); saidas = []; vistos = []; livre = false; mexeu.mockClear();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ia' }); d.config.cerebro = 'ia'; });
    responder = () => texto('Resposta.');
    const registro = new Registro([
      ...ferramentasDoDia(), ...ferramentasDeConversas(conversas, (busca) => saidas.push({ tipo: 'mostrar_conversas', busca })),
      { nome: 'ler_fora', titulo: 'Ler', grupo: 'arquivos', nivel: 'livre', soLeitura: true, descricao: '', parametros: esquema(), executar: () => ({ texto: 'coisa de fora', externo: true }) },
      { nome: 'mexer', titulo: 'Mexer', grupo: 'pc', nivel: 'livre', descricao: '', parametros: esquema(), executar: mexeu },
    ]);
    a = new Assistente({
      deposito, registro, conversas, nomeProvedor: () => 'IA de teste', prazoConfirmacaoMs: 30, emitir: (m) => saidas.push(m),
      semCensura: () => (livre ? { id: 'ia', listarModelos: async () => [], passo: async (p: PedidoPasso) => { vistos.push(p); return responder(p); } } : null),
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { vistos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); return responder(p); } }),
    } as ConstructorParameters<typeof Assistente>[0]);
  });
  const lidas = () => vistos.at(-1)!.mensagens.map((m) => ('texto' in m ? m.texto : '')).join('\n');

  it('volta para uma conversa antiga com a IA sabendo o que foi dito', async () => {
    await a.falar('1', 'o meu cachorro novo se chama Pingo, anotado?');
    const id = conversas.aberta!.id;
    a.novaConversa();
    await a.falar('2', 'qual a melhor ração que existe?');
    expect(lidas()).not.toContain('Pingo');
    await a.falar('3', 'volta para a conversa sobre pingo');
    expect(resposta().texto).toMatch(/^Voltei para "O meu cachorro novo/);
    expect(saidas.find((s) => s.tipo === 'conversa_aberta')).toMatchObject({ falas: [{ de: 'voce' }, { de: 'assistente', por: 'IA de teste' }] });
    expect(conversas.aberta!.id).toBe(id);
    await a.falar('4', 'como ele se chama mesmo?');
    expect(lidas()).toContain('Pingo');
    expect(lidas()).not.toContain('ração');
    // O pedido de trocar não entra em nenhuma das duas.
    expect(conversas.aberta!.falas.map((f) => f.texto)).toEqual(['o meu cachorro novo se chama Pingo, anotado?', 'Resposta.', 'como ele se chama mesmo?', 'Resposta.']);
    expect(await conversas.quantas()).toBe(2);
  });

  it('uma conversa que leu algo de fora volta pedindo confirmação', async () => {
    let n = 0;
    responder = () => (n++ === 0 ? { texto: '', chamadas: [{ id: 'c', nome: 'ler_fora', args: {} }] } : texto('Li.'));
    await a.falar('1', 'lê aquilo lá para mim');
    const { id } = conversas.aberta!;
    a.novaConversa();
    expect((await conversas.ver(id))?.externo).toBe(true);
    await a.retomar(id);
    n = 0;
    responder = () => (n++ === 0 ? { texto: '', chamadas: [{ id: 'c', nome: 'mexer', args: {} }] } : texto('Pronto.'));
    await a.falar('2', 'agora mexe nisso');
    expect(saidas.some((s) => s.tipo === 'confirmacao')).toBe(true);
    expect(mexeu).not.toHaveBeenCalled();
  });

  it('refazer tira só o último, e um pedido com erro não leva o anterior embora', async () => {
    await a.falar('1', 'primeiro pedido de todos');
    await a.falar('2', 'segundo pedido errado');
    await tela({ tipo: 'conversa', fazer: 'voltar_um', id: '2' });
    await tela({ tipo: 'conversa', fazer: 'voltar_um', id: '2' });
    responder = () => { throw new Error('caiu'); };
    await a.falar('3', 'segundo pedido certo');
    await tela({ tipo: 'conversa', fazer: 'voltar_um', id: '3' });
    responder = () => texto('Agora foi.');
    await a.falar('4', 'segundo pedido certo');
    expect(lidas()).toContain('primeiro pedido');
    expect(lidas()).not.toContain('errado');
    expect(conversas.aberta!.falas.filter((f) => f.de === 'voce').map((f) => f.texto)).toEqual(['primeiro pedido de todos', 'segundo pedido certo']);
  });

  it('continuar de um pedido antigo abre uma cópia até ele, e a inteira continua guardada', async () => {
    for (const [id, t] of [['1', 'primeiro pedido de todos'], ['2', 'segundo pedido da fila'], ['3', 'terceiro pedido, o errado']]) await a.falar(id!, t!);
    const inteira = conversas.aberta!.id;
    const minhas = async (id: string) => (await conversas.ver(id))!.falas.filter((f) => f.de === 'voce').map((f) => f.texto);
    // "Pedir de outro jeito" no segundo: ele sai da cópia, e a IA também esquece o que veio depois.
    await tela({ tipo: 'conversa', fazer: 'continuar_de', id: '2', semEle: true });
    const copia = conversas.aberta!;
    expect(copia.id).not.toBe(inteira);
    expect(copia.titulo).toBe('Primeiro pedido de todos (outro rumo)');
    expect(saidas.findLast((s) => s.tipo === 'conversa_aberta')).toMatchObject({ falas: [{ id: '1', texto: 'primeiro pedido de todos' }, {}] });
    await a.falar('4', 'segundo pedido de outro jeito');
    expect(lidas()).toContain('primeiro pedido');
    expect(lidas()).not.toMatch(/da fila|errado/);
    expect(conversas.aberta!.titulo).toBe('Segundo pedido de outro jeito');
    expect(await minhas(copia.id)).toEqual(['primeiro pedido de todos', 'segundo pedido de outro jeito']);
    expect(await minhas(inteira)).toEqual(['primeiro pedido de todos', 'segundo pedido da fila', 'terceiro pedido, o errado']);
    // "Continuar daqui" em uma resposta da conversa que veio do disco.
    await conversas.assentar();
    a.novaConversa();
    await tela({ tipo: 'conversa', fazer: 'abrir', id: inteira });
    await tela({ tipo: 'conversa', fazer: 'continuar_de', id: '2' });
    expect(conversas.aberta!.falas.map((f) => f.de)).toEqual(['voce', 'assistente', 'voce', 'assistente']);
    await conversas.assentar();
    expect(lugar.tudo.size).toBe(3);
    // O primeiro pedido de outro jeito é uma conversa nova, e um que não está nela não muda nada.
    await tela({ tipo: 'conversa', fazer: 'continuar_de', id: '1', semEle: true });
    expect([conversas.aberta, saidas.some((s) => s.tipo === 'conversa_limpa')]).toEqual([null, true]);
    await tela({ tipo: 'conversa', fazer: 'abrir', id: inteira });
    await tela({ tipo: 'conversa', fazer: 'continuar_de', id: 'nao-existe' });
    expect(saidas.at(-1)).toMatchObject({ tipo: 'aviso', tom: 'erro' });
    expect(conversas.aberta!.id).toBe(inteira);
  });

  it('com o histórico desligado, continuar daqui também funciona, e nada vai para o disco', async () => {
    guardando = false;
    for (const [id, t] of [['1', 'primeiro pedido de todos'], ['2', 'segundo pedido da fila']]) await a.falar(id!, t!);
    await tela({ tipo: 'conversa', fazer: 'continuar_de', id: '1' });
    expect(saidas.at(-1)).toMatchObject({ tipo: 'aviso', texto: 'O que veio depois saiu desta conversa.' });
    await a.falar('3', 'outro segundo pedido');
    expect(conversas.aberta!.falas.filter((f) => f.de === 'voce').map((f) => f.texto)).toEqual(['primeiro pedido de todos', 'outro segundo pedido']);
    await conversas.assentar();
    expect(lugar.tudo.size).toBe(0);
  });

  it('uma conversa de antes, sem o nome de cada pedido, também se divide', () => {
    const c = lerConversa(JSON.stringify({ falas: [{ de: 'voce', texto: 'oi' }, { de: 'assistente', texto: 'olá' }, { de: 'voce', texto: 'e aí' }, { de: 'assistente', texto: 'tudo' }] }), '20261230-101010-abcd')!;
    expect(c.falas.map((f) => f.id)).toEqual(['n0', undefined, 'n2', undefined]);
  });

  it('o modo sem censura não entra no histórico nem abre conversa guardada', async () => {
    await a.falar('1', 'conversa normal de sempre');
    const { id } = conversas.aberta!;
    livre = true;
    a.ligarSemCensura();
    await a.falar('2', 'conversa separada demais');
    await conversas.assentar();
    expect([...lugar.tudo.values()].join()).not.toContain('separada');
    await tela({ tipo: 'conversa', fazer: 'abrir', id });
    expect(saidas.at(-1)).toMatchObject({ tipo: 'aviso', tom: 'erro' });
    // De volta ao normal, a conversa de antes continua de onde parou e ainda dá para corrigir o último pedido.
    a.desligarSemCensura();
    await tela({ tipo: 'conversa', fazer: 'voltar_um', id: '1' });
    expect(await conversas.quantas()).toBe(0);
  });

  it('a conversa temporária não chega ao disco e não toca na memória', async () => {
    deposito.lembrancas.guardar({ tipo: 'fato', titulo: 'cachorro', texto: 'o cachorro da pessoa se chama Pingo' });
    await a.falar('1', 'fala do cachorro Pingo');
    expect(JSON.stringify(vistos.at(-1)!.mensagens)).toContain('se chama Pingo');
    await a.falar('2', 'não guarda essa conversa');
    expect(resposta().texto).toMatch(/temporária.*A de antes continua no histórico/);
    expect(saidas).toContainEqual({ tipo: 'conversa_limpa' });
    expect(a.temporaria).toBe(true);
    await a.falar('3', 'fala do cachorro Pingo na surpresa de sábado');
    expect(JSON.stringify(vistos.at(-1)!.mensagens)).not.toContain('se chama Pingo');
    expect(vistos.at(-1)!.sistema).toContain('Esta conversa é temporária');
    // Ela continua sabendo o que foi dito nela mesma.
    await a.falar('4', 'e que horas começa?');
    expect(lidas()).toContain('surpresa de sábado');
    a.contarRelatorio('r1', 'Pesquisador', 'ver os preços', 'Custa R$ 10.', false);
    await conversas.assentar();
    expect([...lugar.tudo.values()].join()).not.toMatch(/surpresa|preços/);
    expect((await conversas.listar({ busca: 'surpresa' })).length + (await conversas.quantas())).toBe(1);
    await a.falar('5', 'chama essa conversa de festa');
    expect(resposta().texto).toMatch(/é temporária/);
    await a.falar('6', 'apaga essa conversa');
    expect(resposta().texto).toMatch(/é temporária/);
    // Trocar de IA no meio não a transforma em uma conversa comum.
    a.esquecerConversa();
    expect(a.temporaria).toBe(true);
    await a.falar('7', 'conversa nova');
    expect(a.temporaria).toBe(false);
    await a.falar('8', 'agora pode guardar');
    await conversas.assentar();
    expect(await conversas.quantas()).toBe(2);
    a.novaConversa(true);
    await a.falar('9', 'volta para a conversa sobre pingo');
    expect(a.temporaria).toBe(false);
  });

  it('na conversa temporária a IA nem recebe as ferramentas da memória', async () => {
    const usou = vi.fn(() => ({ texto: 'Guardei.' }));
    const registro = new Registro([{ nome: 'lembrar_fato', titulo: 'Guardar na memória', grupo: 'memoria', nivel: 'livre', descricao: '', parametros: esquema(), executar: usou }]);
    const b = new Assistente({ deposito, registro, conversas, nomeProvedor: () => 'IA', emitir: (m: DoServidor) => saidas.push(m), provedor: async () => ({ id: 'ia', listarModelos: async () => [], passo: async (p: PedidoPasso) => { vistos.push(p); return vistos.length === 1 ? { texto: '', chamadas: [{ id: 'c', nome: 'lembrar_fato', args: {} }] } : texto('Ok.'); } }) } as unknown as ConstructorParameters<typeof Assistente>[0]);
    b.novaConversa(true);
    await b.falar('1', 'sabia que eu adoro jazz?');
    expect(vistos[0]!.ferramentas.map((f) => f.nome)).not.toContain('lembrar_fato');
    expect(usou).not.toHaveBeenCalled();
  });

  it('pela tela: lista, apaga com volta, salva e limpa', async () => {
    await a.falar('1', 'uma conversa para apagar');
    const { id } = conversas.aberta!;
    const salvos: string[][] = [];
    await tela({ tipo: 'conversa', fazer: 'exportar', id }, salvos);
    expect(salvos).toEqual([['Uma conversa para apagar.md', expect.stringContaining('# Uma conversa para apagar')]]);
    // O /salvar não diz qual: é a que está na tela.
    await tela({ tipo: 'conversa', fazer: 'exportar', id: '' }, salvos);
    expect(salvos[1]).toEqual(salvos[0]);
    await tela({ tipo: 'conversa', fazer: 'apagar', id });
    expect(saidas.at(-1)).toEqual({ tipo: 'conversa_limpa' });
    await tela({ tipo: 'conversas', busca: '' });
    expect(saidas.at(-1)).toEqual({ tipo: 'conversas', busca: '', projeto: '', itens: [], total: 0, atual: '' });
    expect(await a.desfazer()).toMatch(/voltou para o histórico/);
    expect(await conversas.quantas()).toBe(1);
    await tela({ tipo: 'conversa', fazer: 'abrir', id: '../../x' });
    await tela({ tipo: 'conversa', fazer: 'apagar_todas' });
    expect(await conversas.quantas()).toBe(0);
    expect(lugar.tudo.size).toBe(0);
  });

  it('o relatório de um agente entra no histórico e não é o pedido que se corrige', async () => {
    await a.falar('1', 'pede para o agente ver os preços');
    a.contarRelatorio('r1', 'Pesquisador', 'ver os preços', 'Custa R$ 10.', true);
    const c = conversas.aberta!;
    expect(c).toMatchObject({ titulo: 'Pede para o agente ver os preços', externo: true });
    expect(c.falas[2]).toMatchObject({ de: 'voce', agente: 'Pesquisador', texto: 'ver os preços' });
    a.novaConversa();
    await a.retomar(c.id);
    await a.falar('2', 'e agora?');
    expect(vistos.at(-1)!.mensagens.map((m) => m.papel)).toEqual(['usuario', 'assistente', 'usuario', 'assistente', 'usuario']);
    expect(JSON.stringify(vistos.at(-1)!.mensagens[2])).toMatch(/não é a pessoa falando.*Custa R\$ 10/);
    a.voltarUm('2');
    a.novaConversa();
    await a.retomar(c.id);
    a.voltarUm('');
    expect(conversas.aberta!.falas.map((f) => f.texto)).toEqual(['ver os preços', 'Custa R$ 10.']);
  });

  it('entende os pedidos falados', async () => {
    await a.falar('1', 'ideias para o jardim da varanda');
    await a.falar('2', 'chama essa conversa de plantas');
    expect(conversas.aberta!.titulo).toBe('plantas');
    await a.falar('3', 'começa uma conversa nova');
    expect(conversas.aberta).toBeNull();
    expect(saidas).toContainEqual({ tipo: 'conversa_limpa' });
    await a.falar('4', 'mostra o histórico');
    expect(saidas).toContainEqual({ tipo: 'mostrar_conversas', busca: '' });
    await a.falar('5', 'continua a conversa anterior');
    expect(conversas.aberta?.titulo).toBe('plantas');
  });
});

describe('ajuste por voz', () => {
  it.each([['para de guardar as conversas', 'não'], ['não guarda as nossas conversas', 'não'], ['desliga o histórico de conversas', 'não'], ['volta a guardar as conversas', 'sim'], ['liga o histórico de conversas', 'sim']])('%s', (frase, valor) => {
    expect(interpretarAjuste(frase)).toEqual({ acao: 'ajustar', args: { opcao: 'guardar_conversas', valor } });
  });
});
