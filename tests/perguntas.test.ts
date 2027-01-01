import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { escolherFerramentas } from '../nucleo/escolha';
import { ferramentaDeEtapas } from '../nucleo/ferramentas/etapas';
import { ferramentaDePerguntas } from '../nucleo/ferramentas/perguntas';
import { Registro } from '../nucleo/ferramentas/registro';
import { ehSoBarulho } from '../nucleo/interrupcao';
import { contarEscolha, lerEscolha, lerOpcoes, lerRespostaDada, perguntaFalada, semInterrogacao, type Opcao } from '../nucleo/perguntas';
import type { DoServidor, PedidoConfirmacao } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

const CORES: Opcao[] = [{ nome: 'Azul (recomendado)', detalhe: 'combina com o site' }, { nome: 'Azul claro' }, { nome: 'Verde' }, { nome: 'Roxo' }];
const nomes = (t: string) => lerOpcoes(t).map((o) => o.nome);

describe('as opções que a IA manda', () => {
  it.each([
    ['uma por linha', 'Azul: combina com o site\nVerde\nRoxo: chama atenção'],
    ['numerada', '1. Azul: combina com o site\n2) Verde\n3. Roxo: chama atenção'],
    ['lista do Markdown', '- **Azul**: combina com o site\n- **Verde**\n* Roxo: chama atenção\n'],
    ['quebra escrita', 'Azul: combina com o site\\nVerde\\nRoxo: chama atenção'],
    ['na mesma linha', 'Azul: combina com o site; Verde; Roxo: chama atenção'],
    ['JSON', '["Azul: combina com o site", "Verde", "Roxo: chama atenção"]'],
  ])('%s', (_n, cru) => expect(lerOpcoes(cru)).toEqual([{ nome: 'Azul', detalhe: 'combina com o site' }, { nome: 'Verde' }, { nome: 'Roxo', detalhe: 'chama atenção' }]));
  it('tira a repetida e a "outra", que o app já oferece, e corta o excesso', () => {
    expect(nomes('Azul\nazul\nOutra\nOutra opção\nVocê decide\nVerde')).toEqual(['Azul', 'Verde']);
    expect(nomes('a1\na2\na3\na4\na5\na6\na7\na8')).toHaveLength(6);
  });
  it('a pergunta repetida na primeira linha não vira opção', () => {
    expect(nomes('Quando vai ser a festa?\nEste mês\nNo próximo mês')).toEqual(['Este mês', 'No próximo mês']);
    expect(nomes('Com login?\nSem login?\nTanto faz?')).toHaveLength(3);
    expect(nomes('Uma loja\nUm blog\nQualquer outra coisa que você imaginar')).toEqual(['Uma loja', 'Um blog']);
  });
  it('um endereço não é partido nos dois-pontos', () => expect(nomes('https://a.com/x\nhttp://localhost:3000')).toEqual(['https://a.com/x', 'http://localhost:3000']));
  it('a pergunta vira título e fala', () => {
    expect(semInterrogacao('  Qual  cor ? ')).toBe('Qual cor');
    expect(perguntaFalada('Qual cor?', CORES)).toBe('Qual cor? Azul, Azul claro, Verde ou Roxo?');
  });
});

describe('o que a pessoa responde', () => {
  it.each([
    ['Azul claro', ['Azul claro']], ['azul', ['Azul (recomendado)']], ['quero o azul claro', ['Azul claro']], ['a verde, por favor', ['Verde']],
    ['2', ['Azul claro']], ['a segunda', ['Azul claro']], ['opção três', ['Verde']], ['número 4', ['Roxo']], ['a última', ['Roxo']], ['Menoli, a primeira', ['Azul (recomendado)']],
  ])('"%s"', (t, e) => expect(lerEscolha(t, { opcoes: CORES })).toEqual({ escolhidas: e }));
  it.each(['você escolhe', 'tanto faz', 'Decide você', 'pode escolher', 'qualquer uma', 'pula', 'não sei', 'o que você achar melhor', ''])('"%s" deixa com a IA', (t) => expect(lerEscolha(t, { opcoes: CORES })).toBeNull());
  it.each(['não quero verde', 'azul ou verde', 'laranja', '7', 'faz em 2 colunas', 'nenhuma dessas'])('"%s" vai do jeito que ela disse', (t) => expect(lerEscolha(t, { opcoes: CORES })).toEqual({ escolhidas: [], disse: t }));
  it('a escolha com um recado leva os dois', () => expect(lerEscolha('verde, mas com a borda preta', { opcoes: CORES })).toEqual({ escolhidas: ['Verde'], disse: 'verde, mas com a borda preta' }));
  it('marcando mais de uma', () => {
    const p = { opcoes: CORES, varias: true as const };
    expect(lerEscolha('3 e 1', p)).toEqual({ escolhidas: ['Azul (recomendado)', 'Verde'] });
    expect(lerEscolha('a primeira e a terceira', p)).toEqual({ escolhidas: ['Azul (recomendado)', 'Verde'] });
    expect(lerEscolha('verde e roxo', p)).toEqual({ escolhidas: ['Verde', 'Roxo'] });
    expect(lerEscolha('todas', p)?.escolhidas).toHaveLength(4);
  });
  it('uma opção que tem "não" ou "sem" no nome ainda serve', () => expect(lerEscolha('sem login', { opcoes: [{ nome: 'Com login' }, { nome: 'Sem login' }] })).toEqual({ escolhidas: ['Sem login'] }));
  it('falar só a opção não é barulho', () => { for (const t of ['azul', 'a segunda', 'dois', 'sim']) expect(ehSoBarulho(t, true), t).toBe(false); });
  it('o que chega de fora é conferido', () => {
    expect(lerRespostaDada({ marcadas: [0, 0, 2, -1, 99, 1.5, '1'], resposta: 7 })).toEqual({ marcadas: [0, 2] });
    expect(lerRespostaDada({ marcadas: 'x', resposta: ` ${'a'.repeat(5000)}` }).resposta).toHaveLength(2000);
    expect(lerRespostaDada({})).toEqual({});
  });
  it('o que a IA lê', () => {
    expect(contarEscolha({ escolhidas: ['Verde'], disse: 'verde, com borda' })).toBe('A pessoa escolheu: Verde. Ela disse: "verde, com borda"');
    expect(contarEscolha({ escolhidas: [], disse: 'laranja' })).toBe('A pessoa respondeu: "laranja"');
    expect(contarEscolha(null, 'tempo')).toContain('não respondeu a tempo');
  });
});

describe('no meio de um pedido', () => {
  let deposito: Deposito;
  let saidas: DoServidor[];
  let pedidos: PedidoPasso[];
  let roda: (n: number) => Passo;
  const perguntar = (extra = {}): Passo => ({ texto: '', chamadas: [{ id: 'p', nome: 'perguntar_com_opcoes', args: { pergunta: 'Qual cor?', opcoes: 'Azul: combina com o site\nVerde\nRoxo', ...extra } }] });
  const criar = (mais = {}) => new Assistente({
    deposito, registro: new Registro([ferramentaDeEtapas(), ferramentaDePerguntas()]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id,
    provedor: () => ({ passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); return roda(pedidos.length); } }), ...mais,
  } as never);
  const cartao = async (n = 1): Promise<PedidoConfirmacao> => vi.waitFor(() => { const c = saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])); expect(c).toHaveLength(n); return c[n - 1]!; });
  const lido = () => { const m = pedidos.at(-1)!.mensagens.at(-1)!; return m.papel === 'ferramentas' ? m.resultados[0]!.texto : ''; };
  const passos = () => saidas.flatMap((m) => (m.tipo === 'passo' ? [m.titulo] : []));
  const resposta = () => saidas.findLast((m) => m.tipo === 'resposta');

  beforeEach(() => {
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    saidas = []; pedidos = [];
    roda = (n) => (n === 1 ? perguntar() : { texto: 'Certo, entendi.', chamadas: [] });
  });

  it('o clique responde, e o pedido continua de onde estava', async () => {
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    const p = await cartao();
    expect(p).toMatchObject({ titulo: 'Qual cor', detalhe: '1. Azul: combina com o site\n2. Verde\n3. Roxo', escolha: { opcoes: [{ nome: 'Azul', detalhe: 'combina com o site' }, { nome: 'Verde' }, { nome: 'Roxo' }] }, prazo: 600 });
    expect(a.esperandoEscolha).toBe(true);
    a.confirmar(p.id, true, false, { marcadas: [1] });
    await fim;
    expect(a.esperandoEscolha).toBe(false);
    expect(lido()).toBe('A pessoa escolheu: Verde.');
    expect(passos()).toEqual(['Você respondeu: Verde']);
    expect(pedidos).toHaveLength(2);
    // No pedido seguinte, a IA ainda sabe o que foi escolhido.
    roda = () => ({ texto: 'Verde, como você pediu.', chamadas: [] });
    await a.falar('2', 'qual cor ficou?');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).toContain('ela respondeu Verde');
  });

  const LISTA = 'Tenho duas ideias:\n1. Azul\n2. Verde\n\nQual você prefere?';
  it('a resposta que termina em opções leva os botões, e a IA deste PC sabe disso', async () => {
    roda = () => ({ texto: LISTA, chamadas: [] });
    await criar().falar('1', 'faz um site');
    expect(resposta()).toMatchObject({ texto: LISTA, escolher: { nomes: ['Azul', 'Verde'] } });
    expect(pedidos[0]!.sistema).toContain('no fim "Qual você prefere?"');
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'openai' }); });
    await criar().falar('2', 'faz um site');
    expect(pedidos.at(-1)!.sistema).not.toContain('Qual você prefere?');
  });
  it('se já perguntou com o cartão neste pedido, a resposta não leva botões', async () => {
    roda = (n) => (n === 1 ? perguntar() : { texto: LISTA, chamadas: [] });
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    a.confirmar((await cartao()).id, true, false, { marcadas: [1] });
    await fim;
    expect(resposta()).toMatchObject({ texto: LISTA });
    expect(resposta()).not.toHaveProperty('escolher');
  });

  it('falando ou escrevendo, a frase é a resposta e não um pedido novo', async () => {
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    await cartao();
    await a.falar('2', 'Menoli, a terceira');
    await fim;
    expect(lido()).toBe('A pessoa escolheu: Roxo.');
    expect(saidas).toContainEqual({ tipo: 'calado', id: '2' });
    expect(resposta()).toMatchObject({ id: '1', texto: 'Certo, entendi.' });
  });

  it('uma conversa da sala não responde, mas a opção dita sem o nome sim', async () => {
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    await cartao();
    await a.falar('2', 'você viu o jogo ontem', true);
    expect(a.esperandoEscolha).toBe(true);
    await a.falar('3', 'verde', true);
    await fim;
    expect(lido()).toBe('A pessoa escolheu: Verde.');
  });

  it('"para" com a pergunta aberta para o pedido', async () => {
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    const p = await cartao();
    await a.falar('2', 'para');
    await fim;
    expect(a.esperandoEscolha).toBe(false);
    expect(saidas).toContainEqual({ tipo: 'confirmacao_fim', id: p.id });
    expect(saidas.some((m) => m.tipo === 'resposta' && m.id === '1')).toBe(false);
  });

  it('sem resposta, ou deixando com ele, a IA decide e conta', async () => {
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    a.confirmar((await cartao()).id, false);
    await fim;
    expect(lido()).toMatch(/^A pessoa deixou você decidir\. Não pergunte isso de novo/);
    expect(passos()).toEqual(['Você deixou comigo']);
    vi.useFakeTimers();
    try {
      pedidos = [];
      const outro = a.falar('2', 'faz outro');
      await vi.advanceTimersByTimeAsync(601_000);
      await outro;
      expect(lido()).toMatch(/^A pessoa não respondeu a tempo/);
    } finally { vi.useRealTimers(); }
  });

  it('marcando mais de uma e escrevendo junto', async () => {
    roda = (n) => (n === 1 ? perguntar({ varias: true }) : { texto: 'Certo, entendi.', chamadas: [] });
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    const p = await cartao();
    expect(p.escolha?.varias).toBe(true);
    a.confirmar(p.id, true, false, { marcadas: [2, 0], resposta: 'sem degradê' });
    await fim;
    expect(lido()).toBe('A pessoa escolheu: Azul; Roxo. Ela disse: "sem degradê"');
  });

  it('não vira interrogatório: depois de quatro, ele segue sozinho', async () => {
    roda = (n) => (n <= 5 ? perguntar({ pergunta: `Pergunta ${n}?` }) : { texto: 'Certo, entendi.', chamadas: [] });
    const a = criar();
    const fim = a.falar('1', 'faz um site');
    for (let i = 1; i <= 4; i++) a.confirmar((await cartao(i)).id, true, false, { marcadas: [0] });
    await fim;
    expect(saidas.filter((m) => m.tipo === 'confirmacao')).toHaveLength(4);
    expect(lido()).toContain('Chega de perguntas');
  });

  it('com uma opção só, o erro ensina a IA', async () => {
    roda = (n) => (n === 1 ? perguntar({ opcoes: 'Azul' }) : { texto: 'Certo, entendi.', chamadas: [] });
    await criar().falar('1', 'faz um site');
    expect(lido()).toContain('Mande de 2 a 6');
    expect(saidas.some((m) => m.tipo === 'confirmacao')).toBe(false);
  });

  it('agente e pedido sem IA não têm a ação; no "só planeja" ela continua valendo', async () => {
    roda = () => ({ texto: 'Certo, entendi.', chamadas: [] });
    await criar({ agente: { nome: () => 'Beto', memoria: () => true, instrucao: () => '', passos: () => 8 } }).falar('1', 'me faz três perguntas antes de montar o site');
    expect(JSON.stringify(pedidos.at(-1)!.ferramentas)).not.toContain('perguntar_com_opcoes');
    await criar().falar('2', '/planejar montar o site');
    expect(JSON.stringify(pedidos.at(-1)!.ferramentas)).toContain('perguntar_com_opcoes');
  });
});

it('entra na lista quando o pedido é grande ou quando a pessoa quer escolher', () => {
  const todas = [ferramentaDePerguntas(), ...Array.from({ length: 80 }, (_, i) => ({ ...ferramentaDeEtapas(), nome: `outra_${i}`, titulo: `Outra ${i}`, descricao: 'x'.repeat(600) }))];
  const abre = (texto: string) => escolherFerramentas(todas, { texto }).abertas.some((f) => f.nome === 'perguntar_com_opcoes');
  for (const t of ['me faz umas perguntas antes de começar o site', 'me dá três opções de nome', 'me pergunta o que eu quero no jantar', 'faz um quiz de história', 'cria um site de receitas em react com login e testes']) expect(abre(t), t).toBe(true);
  for (const t of ['que horas são', 'abre o Chrome', 'cria um lembrete para amanhã às 9h']) expect(abre(t), t).toBe(false);
});
