import { beforeEach, describe, expect, it } from 'vitest';
import { interpretarCalendario, lerDia, falarDia } from '../nucleo/calendario';
import { extrairQuando, falarRepeticao, lerCada, lerPeriodo, novoHorario, proximaVez } from '../nucleo/datas';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';

// Quarta-feira.
const AGORA = new Date(2026, 11, 30, 10, 0);
const dia = (d: Date | undefined) => d && `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}h`;

describe('datas do calendário', () => {
  it.each([
    ['me lembra dia 5 às 10h de pagar o boleto', '2027-1-5 10h', 'me lembra de pagar o boleto'],
    ['dentista dia 31 às 15h', '2026-12-31 15h', 'dentista'],
    ['prova 5 de março às 8h', '2027-3-5 8h', 'prova'],
    ['prova dia primeiro de fevereiro às 8h', '2027-2-1 8h', 'prova'],
    ['viagem 12/02 às 7h', '2027-2-12 7h', 'viagem'],
    ['viagem dia 1/2 às 7h', '2027-2-1 7h', 'viagem'],
    ['festa 10/08/2028 às 20h', '2028-8-10 20h', 'festa'],
    ['festa dia 10/08/28 às 20h', '2028-8-10 20h', 'festa'],
    ['reunião sexta, dia 8 às 9h', '2027-1-8 9h', 'reunião'],
    ['aula 29 de fevereiro às 9h', '2028-2-29 9h', 'aula'],
  ])('%s', (t, quando, resto) => {
    const q = extrairQuando(t, AGORA)!;
    expect(dia(q.quando)).toBe(quando);
    expect(q.resto.replace(/\s*,\s*$/, '').replace(/\s+/g, ' ')).toBe(resto);
  });
  it('data que não existe não vira hoje', () => { for (const t of ['dentista 31 de fevereiro às 9h', 'dentista dia 40 às 9h', 'dentista 10/13 às 9h']) expect(extrairQuando(t, AGORA), t).toBeNull(); });
  it('número que não é data fica no texto', () => { for (const t of ['funciona 24/7', 'comprar 1/2 quilo de farinha', 'fazer os 5 de ontem']) expect(extrairQuando(t, AGORA), t).toBeNull(); });
  it('aniversário continua sendo um fato, e não um lembrete', () => {
    expect(interpretar('lembra que meu aniversário é dia 5 de março', AGORA)).toEqual({ acao: 'lembrar_fato', args: { texto: 'meu aniversário é dia 5 de março' } });
  });
});

describe('agenda de outros dias', () => {
  it.each([
    ['o que eu tenho amanhã?', 'amanha'], ['o que tenho marcado para sexta?', 'para sexta'], ['minha agenda da semana que vem', 'da semana que vem'],
    ['como tá minha agenda de amanhã', 'de amanha'], ['tenho algum compromisso no fim de semana?', 'no fim de semana'], ['o que eu tenho dia 5?', 'dia 5'], ['o que tem marcado nessa semana', 'nessa semana'],
  ])('%s', (t, quando) => {
    expect(interpretar(t, AGORA)).toEqual({ acao: 'meu_dia', args: { quando } });
    expect(lerPeriodo(quando, AGORA), quando).not.toBeNull();
  });
  it('hoje é o resumo de sempre, e o resto da conversa não entra', () => {
    expect(interpretar('o que eu tenho hoje?', AGORA)).toEqual({ acao: 'meu_dia', args: {} });
    for (const t of ['o que tem amanhã na tv', 'o que eu tenho que estudar amanhã', 'tenho medo de amanhã']) expect(interpretar(t, AGORA)?.acao, t).not.toBe('meu_dia');
  });
  it.each([
    ['amanhã', '2026-12-31 0h', '2027-1-1 0h'], ['semana que vem', '2027-1-4 0h', '2027-1-11 0h'], ['essa semana', '2026-12-30 0h', '2027-1-4 0h'],
    ['fim de semana', '2027-1-2 0h', '2027-1-4 0h'], ['esse mês', '2026-12-30 0h', '2027-1-1 0h'], ['2027-01-05', '2027-1-5 0h', '2027-1-6 0h'],
  ])('período: %s', (t, de, ate) => { const p = lerPeriodo(t, AGORA)!; expect([dia(p.de), dia(p.ate)]).toEqual([de, ate]); });
  it('no domingo, o fim de semana é o de agora', () => { const p = lerPeriodo('fim de semana', new Date(2027, 0, 3, 9))!; expect([dia(p.de), dia(p.ate)]).toEqual(['2027-1-3 0h', '2027-1-4 0h']); });

  describe('meu_dia', () => {
    let deposito: Deposito;
    const usar = async (args: Record<string, string>) => (await ferramentasDoDia().find((f) => f.nome === 'meu_dia')!.executar(args, { deposito, agora: () => AGORA, origem: 'ia', pedido: '' } as never)).texto;
    beforeEach(() => {
      deposito = new Deposito();
      deposito.mudar((d) => {
        d.compromissos = [{ id: 'a', titulo: 'Dentista', inicio: new Date(2026, 11, 31, 14).toISOString() }, { id: 'b', titulo: 'Reunião', inicio: new Date(2027, 0, 5, 9).toISOString() }];
        d.lembretes = [
          { id: 'c', texto: 'tomar remédio', quando: new Date(2026, 11, 30, 21).toISOString(), avisado: false, repetir: 'diario' },
          { id: 'd', texto: 'ligar para o Moinho', quando: new Date(2026, 11, 31, 9).toISOString(), avisado: false },
        ];
      });
    });
    it('um dia', async () => {
      expect(await usar({ quando: 'amanhã' })).toBe('Amanhã: lembrete de ligar para o Moinho às 9h, Dentista às 14h e lembrete de tomar remédio às 21h.');
      expect(await usar({ quando: '10/02' })).toContain('lembrete de tomar remédio às 21h');
      deposito.mudar((d) => { d.lembretes = []; });
      expect(await usar({ quando: 'sexta' })).toBe('Sexta, 01/01: nada marcado.');
    });
    it('vários dias dizem de qual é cada um', async () => {
      deposito.mudar((d) => { d.lembretes = []; });
      expect(await usar({ quando: 'semana que vem' })).toBe('Na semana que vem: Reunião, terça, 05/01, às 9h.');
    });
    it('hoje, ou nada, é o resumo de sempre, e o que não é dia vira erro', async () => {
      expect(await usar({})).toContain('Bom dia!');
      expect(await usar({ quando: 'hoje' })).toBe(await usar({}));
      await expect(usar({ quando: 'banana' })).rejects.toThrow('Não entendi o dia');
    });
  });
});

describe('lembrete que repete', () => {
  const em = (q: string, cada: object, agora = AGORA) => { const d = proximaVez({ quando: q, ...cada }, agora)!; return `${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const as = (dia: number, h: number, m = 0) => new Date(2026, 11, dia, h, m).toISOString();
  it('pula o que passou, sem disparar tudo de uma vez', () => {
    expect(em(as(30, 6, 10), { cada: 60 })).toBe('30/12 10:10');
    expect(em(as(30, 10), { cada: 60 })).toBe('30/12 11:00');
    expect(em(as(30, 9, 30), { cada: 30 })).toBe('30/12 10:30');
    expect(em(as(28, 8), { repetir: 'diario' })).toBe('31/12 8:00');
    expect(em(as(28, 8), { repetir: 'semanal' })).toBe('4/1 8:00');
  });
  it('fica dentro do horário', () => {
    const noite = new Date(2026, 11, 30, 18, 0);
    expect(em(as(30, 17, 30), { cada: 60, entre: [8, 18] }, noite)).toBe('31/12 8:00');
    expect(em(as(30, 17), { cada: 60, entre: [8, 18] }, new Date(2026, 11, 30, 17, 0))).toBe('30/12 18:00');
    expect(em(as(30, 5), { cada: 60, entre: [22, 6] })).toBe('30/12 22:00');
    expect(em(as(30, 2), { cada: 60, entre: [8, 18] }, new Date(2026, 11, 30, 2, 0))).toBe('30/12 8:00');
  });
  it('o dia 31 não se perde nos meses curtos', () => {
    const jan = new Date(2027, 0, 31, 9).toISOString();
    expect(em(jan, { repetir: 'mensal', noDia: 31 }, new Date(2027, 0, 31, 9))).toBe('28/2 9:00');
    expect(em(new Date(2027, 1, 28, 9).toISOString(), { repetir: 'mensal', noDia: 31 }, new Date(2027, 1, 28, 9))).toBe('31/3 9:00');
  });
  it.each([
    ['de hora em hora', 60], ['de meia em meia hora', 30], ['de 2 em 2 horas', 120], ['de vinte em vinte minutos', 20], ['a cada hora', 60], ['a cada 45 minutos', 45], ['a cada meia hora', 30], ['a cada 3h', 180],
  ])('%s', (t, cada) => expect(lerCada(`${t} beber água`)).toEqual({ cada, resto: 'beber água' }));
  it.each([
    ['me lembra de beber água de hora em hora', { texto: 'beber água', quando: new Date(2026, 11, 30, 11).toISOString(), cada: 60 }],
    ['me lembra de levantar a cada 45 minutos das 9h às 18h', { texto: 'levantar', quando: new Date(2026, 11, 30, 10, 45).toISOString(), cada: 45, entre: '9-18' }],
    ['a cada 2 horas me lembra de alongar', { texto: 'alongar', quando: new Date(2026, 11, 30, 12).toISOString(), cada: 120 }],
    ['me lembra todo dia 10 às 9h de pagar o aluguel', { texto: 'pagar o aluguel', quando: new Date(2027, 0, 10, 9).toISOString(), repetir: 'mensal' }],
    ['todo dia 30 às 8h me lembra de fechar o caixa', { texto: 'fechar o caixa', quando: new Date(2027, 0, 30, 8).toISOString(), repetir: 'mensal' }],
    ['me lembra todo dia às 10h30 de tomar o remédio', { texto: 'tomar o remédio', quando: new Date(2026, 11, 30, 10, 30).toISOString(), repetir: 'diario' }],
  ])('%s', (t, args) => expect(interpretarVarios(t, AGORA)).toEqual([{ acao: 'criar_lembrete', args }]));
  it('"todo dia 10" não vira rotina de todo dia', () => { expect(JSON.stringify(interpretarVarios('todo dia 10 às 8h abre o site do banco', AGORA))).not.toContain('salvar_rotina'); expect(JSON.stringify(interpretarVarios('todo dia 8h abre o Spotify', AGORA) ?? '')).not.toContain('mensal'); });
  it('a ferramenta guarda, diz e mostra na lista e na agenda uma vez só', async () => {
    const deposito = new Deposito();
    const usar = async (nome: string, args: object) => ferramentasDoDia().find((f) => f.nome === nome)!.executar(args as never, { deposito, agora: () => AGORA, origem: 'comando', pedido: '' } as never);
    expect((await usar('criar_lembrete', { texto: 'beber água', quando: new Date(2026, 11, 30, 11).toISOString(), cada: 60, entre: '8-18' })).texto).toBe('Combinado, te lembro hoje às 11h, e depois de hora em hora, das 8h às 18h: beber água.');
    expect(deposito.ler().lembretes[0]).toMatchObject({ cada: 60, entre: [8, 18] });
    expect((await usar('listar_lembretes', {})).texto).toContain('de hora em hora');
    expect((await usar('meu_dia', { quando: 'amanhã' })).texto.match(/beber água/g)).toHaveLength(1);
    await expect(usar('criar_lembrete', { texto: 'x', quando: 'amanhã às 9h', cada: 0 })).rejects.toThrow('intervalo');
    expect(falarRepeticao({ repetir: 'mensal', noDia: 10 })).toBe('todo dia 10');
  });
});

describe('calendário', () => {
  const resposta = (t: string) => { const p = interpretarCalendario(t, AGORA); return p && falarDia(lerDia(p.args.data, AGORA)!, AGORA); };
  it.each([
    ['que dia da semana cai 7 de setembro de 2027?', '7 de setembro de 2027 cai numa terça-feira. Faltam 251 dias.'],
    ['quantos dias faltam pro natal?', 'Natal: 25 de dezembro de 2027 cai num sábado. Faltam 360 dias.'],
    ['quando é a Páscoa?', 'Páscoa: 28 de março de 2027 cai num domingo. Faltam 88 dias.'],
    ['quando é o carnaval', 'Terça de Carnaval: 9 de fevereiro de 2027 cai numa terça-feira. Faltam 41 dias.'],
    ['quando é o dia das mães?', 'Dia das Mães: 9 de maio de 2027 cai num domingo. Faltam 130 dias.'],
    ['quando é a Black Friday?', 'Black Friday: 26 de novembro de 2027 cai numa sexta-feira. Faltam 331 dias.'],
    ['que dia da semana foi 15 de março de 1990', '15 de março de 1990 caiu numa quinta-feira. Faz 13.439 dias.'],
    ['quanto falta pro ano novo', 'Ano Novo: 1º de janeiro de 2027 cai numa sexta-feira. Faltam 2 dias.'],
  ])('%s', (t, r) => expect(resposta(t)).toBe(r));
  it('o que não é data segue adiante', () => { for (const t of ['quando é o jogo do Palmeiras', 'quantos dias faltam pra reunião', 'quanto falta pro render acabar', 'que dia da semana é melhor para postar', 'quando é meu aniversário']) expect(interpretarCalendario(t, AGORA), t).toBeNull(); });
});

describe('remarcar', () => {
  const MARCADO = new Date(2027, 0, 1, 14, 30);
  it.each([
    ['16h', '2027-1-1 16h'], ['às 9 da manhã', '2027-1-1 9h'], ['segunda', '2027-1-4 14h'], ['segunda às 10h', '2027-1-4 10h'], ['uma hora mais tarde', '2027-1-1 15h'], ['2 horas mais cedo', '2027-1-1 12h'],
    ['uma hora depois', '2027-1-1 15h'], ['meia hora antes', '2027-1-1 14h'], ['um dia', '2027-1-2 14h'], ['2027-01-05T08:00:00', '2027-1-5 8h'], ['dia 10', '2027-1-10 14h'], ['daqui a 2 dias', '2027-1-1 14h'],
  ])('%s', (dito, fim) => expect(dia(novoHorario(MARCADO, dito, AGORA)!)).toBe(fim));
  it('antecipar, e o que não é horário', () => {
    expect(dia(novoHorario(MARCADO, 'uma hora', AGORA, true)!)).toBe('2027-1-1 13h');
    expect(novoHorario(MARCADO, 'azul', AGORA)).toBeNull();
  });
  it.each([
    ['muda a reunião da Bia pra 16h', 'reunião da Bia', '16h'], ['adia a reunião da Bia para segunda às 10h', 'reunião da Bia', 'segunda às 10h'], ['adia o dentista uma hora', 'dentista', 'uma hora'],
    ['passa o lembrete de pagar a luz para amanhã', 'pagar a luz', 'amanhã'], ['muda o horário da consulta para as 9h', 'consulta', '9h'], ['antecipa a aula em meia hora', 'aula', 'em meia hora'],
  ])('%s', (t, texto, quando) => expect(interpretar(t, AGORA)).toEqual({ acao: 'remarcar', args: { texto, quando } }));
  it('mudar outra coisa segue adiante', () => { for (const t of ['muda a cor para azul', 'muda o volume para 40', 'troca o título para Padaria', 'passa o arquivo para a pasta dia 5 antigo', 'muda o nome do arquivo para reunião das 16h']) expect(interpretar(t, AGORA)?.acao, t).not.toBe('remarcar'); });
  it('a ferramenta muda, avisa e desfaz', async () => {
    const deposito = new Deposito();
    deposito.mudar((d) => {
      d.compromissos = [{ id: 'a', titulo: 'Reunião com a Bia', inicio: MARCADO.toISOString() }];
      d.lembretes = [{ id: 'b', texto: 'pagar a luz', quando: new Date(2026, 11, 30, 18).toISOString(), avisado: false }];
      d.tarefas = [{ id: 't', texto: 'pagar a luz', feita: false, criadaEm: AGORA.toISOString() }];
    });
    const usar = async (nome: string, args: Record<string, string>) => ferramentasDoDia().find((f) => f.nome === nome)!.executar(args, { deposito, agora: () => AGORA, origem: 'ia', pedido: '' } as never);
    const r = await usar('remarcar', { texto: 'reunião da Bia', quando: '16h' });
    expect(r.texto).toBe('Mudei Reunião com a Bia: era sexta, 01/01, às 14h30, agora é sexta, 01/01, às 16h.');
    expect(dia(new Date(deposito.ler().compromissos[0]!.inicio))).toBe('2027-1-1 16h');
    await r.desfazer!();
    expect(deposito.ler().compromissos[0]!.inicio).toBe(MARCADO.toISOString());
    await usar('remarcar', { texto: 'a luz', quando: 'amanhã' });
    expect(dia(new Date(deposito.ler().lembretes[0]!.quando))).toBe('2026-12-31 18h');
    await expect(usar('remarcar', { texto: 'luz', quando: 'hoje às 8h' })).rejects.toThrow('já passou');
    await expect(usar('remarcar', { texto: 'praia', quando: '16h' })).rejects.toThrow('Não achei');
    expect((await usar('concluir_tarefa', { texto: 'da luz' })).texto).toContain('pagar a luz');
  });
  it('a IA não marca de novo o que a pessoa só quis mudar', async () => {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.compromissos = [{ id: 'a', titulo: 'Reunião com a Bia', inicio: MARCADO.toISOString() }]; });
    const marcar = async (pedido: string, origem = 'ia') => ferramentasDoDia().find((f) => f.nome === 'criar_compromisso')!.executar({ titulo: 'reunião com a Bia', inicio: 'sexta às 17h' }, { deposito, agora: () => AGORA, origem, pedido } as never);
    await expect(marcar('minha reunião com a Bia vai ter que ser mais tarde')).rejects.toThrow('use remarcar');
    expect(deposito.ler().compromissos).toHaveLength(1);
    await marcar('marca outra reunião com a Bia sexta às 17h');
    await marcar('', 'comando');
    expect(deposito.ler().compromissos).toHaveLength(3);
  });
});
