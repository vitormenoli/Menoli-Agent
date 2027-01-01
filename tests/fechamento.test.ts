import { describe, expect, it } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import { dizerVem, conferirFechamento, contarFechamento, fechar, interpretarFechamento, lembrarQuando, periodoDoFechamento, soTrabalho } from '../nucleo/fechamento';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import type { Novidade } from '../nucleo/fora';
import { interpretar } from '../nucleo/intencoes';
import type { Dados } from '../nucleo/tipos';

/** Quinta, 7 de janeiro de 2027, 18h30. */
const AGORA = new Date(2027, 0, 7, 18, 30);
const em = (dia: number, hora: number, minuto = 0): string => new Date(2027, 0, dia, hora, minuto).toISOString();
const VAZIO = { tarefas: [], compromissos: [], lembretes: [], objetivos: [], pessoas: [] } as unknown as Dados;
const tarefa = (texto: string, criada: string, feitaEm?: string) => ({ id: texto, texto, feita: feitaEm !== undefined, criadaEm: criada, ...(feitaEm ? { feitaEm } : {}) });
const novidade = (x: Partial<Novidade>): Novidade => ({ id: 'n', grupo: 'feito', de: 'quadro', titulo: 'Pesquisa pronta', texto: '', quando: em(7, 15), ...x });

describe('o período', () => {
  it('o dia vai da meia-noite até agora, e a madrugada ainda é o dia que passou', () => {
    expect(periodoDoFechamento('dia', AGORA)).toMatchObject({ de: new Date(2027, 0, 7), ate: AGORA, vemAte: new Date(2027, 0, 9), nome: 'quinta-feira, 7 de janeiro' });
    const madrugada = new Date(2027, 0, 8, 1, 20);
    expect(periodoDoFechamento('dia', madrugada)).toMatchObject({ de: new Date(2027, 0, 7), ate: madrugada, vemAte: new Date(2027, 0, 9) });
  });
  it('a semana começa na segunda, e na segunda fecha a que passou', () => {
    expect(periodoDoFechamento('semana', AGORA)).toMatchObject({ de: new Date(2027, 0, 4), ate: AGORA, vemAte: new Date(2027, 0, 18), nome: 'Semana de 04/01 a 10/01' });
    expect(periodoDoFechamento('semana', new Date(2027, 0, 11, 9))).toMatchObject({ de: new Date(2027, 0, 4), ate: new Date(2027, 0, 11), vemAte: new Date(2027, 0, 18), nome: 'Semana de 04/01 a 10/01' });
    expect(periodoDoFechamento('semana', new Date(2027, 0, 10, 20))).toMatchObject({ de: new Date(2027, 0, 4), vemAte: new Date(2027, 0, 18) });
  });
  it('o lembrete fica para a manhã do próximo dia ou da próxima segunda', () => {
    expect(lembrarQuando('dia', AGORA)).toEqual(new Date(2027, 0, 8, 9));
    expect(lembrarQuando('dia', new Date(2027, 0, 8, 1))).toEqual(new Date(2027, 0, 8, 9));
    expect(lembrarQuando('semana', AGORA)).toEqual(new Date(2027, 0, 11, 9));
    expect(lembrarQuando('semana', new Date(2027, 0, 11, 9))).toEqual(new Date(2027, 0, 18, 9));
  });
});

describe('o que entra', () => {
  const dados = {
    ...VAZIO,
    tarefas: [tarefa('pagar a luz', em(6, 9), em(7, 10)), tarefa('de ontem', em(5, 9), em(6, 10)), tarefa('ligar para o banco', em(7, 9)), tarefa('trocar o pneu', new Date(2026, 11, 20).toISOString())],
    compromissos: [{ id: 'a', titulo: 'Reunião com a Ana', inicio: em(7, 14) }, { id: 'b', titulo: 'Jantar', inicio: em(7, 20) }, { id: 'c', titulo: 'Dentista', inicio: em(8, 9) }, { id: 'd', titulo: 'Longe', inicio: em(9, 9) }],
    lembretes: [{ id: 'l', texto: 'tirar o lixo', quando: em(8, 7), avisado: false }, { id: 'm', texto: 'beber água', quando: em(7, 19), avisado: false, cada: 60 }, { id: 'n', texto: 'já tocou', quando: em(7, 19), avisado: true }],
  } as unknown as Dados;
  const f = fechar('dia', dados, AGORA, {
    novidades: [novidade({}), novidade({ grupo: 'precisa', titulo: 'Apagar a pasta antiga' }), novidade({ grupo: 'erro', titulo: 'Agente Testador' }), novidade({ de: 'acoes', titulo: '4 ações' }), novidade({ grupo: 'precisa', de: 'ronda', titulo: 'texto de um site' }), novidade({ quando: em(5, 1), titulo: 'velha' })],
    arquivos: [{ titulo: 'orçamento.html', quando: em(7, 16) }, { titulo: 'antigo.html', quando: em(3, 16) }],
    programas: [{ programa: 'VS Code', ms: 3 * 3_600_000, janelas: [{ janela: 'segredo.ts', ms: 1 }] }, { programa: 'Chrome', ms: 1_800_000, janelas: [] }],
  });
  it('o feito de hoje, na ordem, com quem fez', () => {
    expect(f.feito.map((x) => [x.texto, x.quem])).toEqual([['pagar a luz', 'voce'], ['Reunião com a Ana', 'voce'], ['Pesquisa pronta', 'menoli'], ['Criei orçamento.html', 'menoli']]);
  });
  it('o que ficou: cartão parado, erro, e as tarefas abertas com a idade das velhas', () => {
    expect(f.falta).toEqual([{ texto: 'Apagar a pasta antiga', nota: 'Espera você' }, { texto: 'Agente Testador', nota: 'Não deu certo' }, { id: 'ligar para o banco', texto: 'ligar para o banco' }, { id: 'trocar o pneu', texto: 'trocar o pneu', nota: 'Na lista há 18 dias' }]);
  });
  it('o que vem até o fim de amanhã, sem o que toca de hora em hora', () => {
    expect(f.vem.map((v) => dizerVem(v, AGORA))).toEqual(['Jantar, hoje às 20h', 'Lembrete: tirar o lixo, amanhã às 7h', 'Dentista, amanhã às 9h']);
  });
  it('dos programas só fica o nome e o tempo, sem o título da janela', () => {
    expect(f.pc).toEqual({ ms: 12_600_000, programas: [{ programa: 'VS Code', ms: 10_800_000 }, { programa: 'Chrome', ms: 1_800_000 }] });
    expect(JSON.stringify(f)).not.toContain('segredo');
  });
  it('o texto: curto ao lado do cartão, cheio para quem está longe, e falado', () => {
    const t = contarFechamento(f, AGORA);
    expect(t.curto).toBe('Hoje: 4 coisas feitas e 4 para depois.');
    expect(t.cheio).toContain('**Você fez**\n- pagar a luz\n- Reunião com a Ana\n**Eu fiz**\n- Pesquisa pronta');
    expect(t.cheio).toContain('- trocar o pneu (na lista há 18 dias)');
    expect(t.cheio).toContain('3 h 30 min no PC. Mais tempo em VS Code (3 h) e Chrome (30 min).');
    expect(t.fala).toBe('Hoje foram 4 coisas feitas, como pagar a luz e Reunião com a Ana. Ficaram 4 para depois, como Apagar a pasta antiga e Agente Testador. O próximo é Jantar, hoje às 20h.');
  });
  it('a semana conta por dia, de segunda a domingo', () => {
    expect(fechar('semana', dados, AGORA).porDia).toEqual([0, 0, 1, 2, 0, 0, 0]);
    expect(f.porDia).toBeUndefined();
  });
  it('sem nada, diz que não tem nada, e não inventa elogio', () => {
    expect(contarFechamento(fechar('dia', VAZIO, AGORA), AGORA).curto).toBe('Hoje não tenho nada anotado: nenhuma tarefa feita e nada para depois.');
  });
  it('listas grandes contam o que não coube, e o feito guarda o mais novo', () => {
    const muitas = { ...VAZIO, tarefas: [...Array.from({ length: 40 }, (_, i) => tarefa(`feita ${i}`, em(7, 1), em(7, 2, i))), ...Array.from({ length: 25 }, (_, i) => tarefa(`aberta ${i}`, em(7, 1)))] } as unknown as Dados;
    const g = fechar('dia', muitas, AGORA);
    expect([g.feito.length, g.feito.at(-1)!.texto, g.falta.length, g.mais]).toEqual([30, 'feita 39', 20, [10, 5, 0]]);
    expect(contarFechamento(g, AGORA).curto).toBe('Hoje: 40 coisas feitas e 25 para depois.');
  });
  it('volta inteiro do disco, e o que foi mexido não passa', () => {
    expect(conferirFechamento(JSON.parse(JSON.stringify(f)))).toEqual(f);
    for (const ruim of [null, 7, {}, { ...f, que: 'ano' }, { ...f, inicio: 'ontem' }]) expect(conferirFechamento(ruim)).toBeNull();
    expect(conferirFechamento({ ...f, feito: [{ texto: 3 }, { texto: 'ok', quando: em(7, 1), quem: 'x' }], mais: 'a', porDia: [1] })).toMatchObject({ feito: [{ texto: 'ok', quem: 'voce' }], mais: [0, 0, 0] });
  });
});

describe('o pedido', () => {
  it('fecha o dia ou a semana, do jeito que se fala', () => {
    for (const t of ['fecha o dia', 'Menoli, vamos fechar o dia?', 'encerra o expediente', 'acabei por hoje', 'terminei o dia', 'faz um balanço do dia', 'bora encerrar o dia de trabalho']) expect(interpretar(t.replace('Menoli, ', ''), AGORA), t).toEqual({ acao: 'meu_dia', args: { fechar: 'dia' } });
    for (const t of ['fecha a semana', 'como foi minha semana?', 'resumo da semana', 'o que eu fiz essa semana?', 'me faz um balanço da semana', 'terminei a semana']) expect(interpretar(t, AGORA), t).toEqual({ acao: 'meu_dia', args: { fechar: 'semana' } });
  });
  it('não pega o que é outra coisa', () => {
    for (const t of ['fecha o Word', 'fecha o dia na planilha', 'resumo do dia', 'como foi meu dia', 'termina o texto da semana', 'marca fechar o dia às 18h']) expect(interpretarFechamento(t), t).toBeNull();
    expect(interpretar('resumo do dia', AGORA)).toEqual({ acao: 'meu_dia', args: {} });
    expect(interpretar('como foi meu dia', AGORA)?.acao).toBe('o_que_eu_fiz');
  });
});

describe('a ferramenta', () => {
  const usar = async (mais: object, partes = {}) => {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.tarefas = [tarefa('pagar a luz', em(6, 9), em(7, 10)), tarefa('ligar para o banco', em(7, 9))]; });
    return ferramentasDoDia(partes).find((f) => f.nome === 'meu_dia')!.executar({ fechar: 'dia' }, { deposito, agora: () => AGORA, origem: 'ia', pedido: '', ...mais } as never);
  };
  it('perto, o texto é curto e o cartão leva a lista', async () => {
    const r = await usar({});
    expect(r.texto).toBe('Hoje: 1 coisa feita e 1 para depois.');
    expect(r.fechamento?.feito).toHaveLength(1);
    expect(r.paraIa).toContain('Não repita a lista');
    expect(r.paraIa).toContain('ligar para o banco');
  });
  it('longe, o texto vem inteiro', async () => {
    const r = await usar({ deLonge: true });
    expect(r.texto).toContain('- pagar a luz');
    expect(r.paraIa).toContain('só vê o que você escrever');
  });
  it('direto, sem a IA, a conversa guarda só a lista', async () => {
    const r = await usar({ origem: 'painel' });
    expect(r.paraIa).toContain('- pagar a luz');
    expect(r.paraIa).not.toContain('Não repita');
  });
  it('pedido à toa não é trabalho do dia, mas o que teve etapas ou demorou é', () => {
    const l = ['a', 'b', 'c', 'd'].map((id) => novidade({ id }));
    const pedidos = [{ id: 'a', inicio: em(7, 10), fim: em(7, 10) }, { id: 'b', inicio: em(7, 10), fim: em(7, 10, 2) }, { id: 'c', inicio: em(7, 10), fim: em(7, 10), etapas: [1] }];
    expect(soTrabalho(l, pedidos).map((n) => n.id)).toEqual(['b', 'c', 'd']);
    expect(soTrabalho([novidade({ id: 'a', grupo: 'erro' })], pedidos)).toHaveLength(1);
  });
  it('pede ao aplicativo só o período que vai mostrar', async () => {
    const pedidos: Date[][] = [];
    await usar({}, { novidades: (de: Date, ate: Date) => { pedidos.push([de, ate]); return []; } });
    expect(pedidos).toEqual([[new Date(2027, 0, 7), AGORA]]);
  });
});
