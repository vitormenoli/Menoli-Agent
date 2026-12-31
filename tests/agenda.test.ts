import { beforeEach, describe, expect, it } from 'vitest';
import { extrairQuando, lerPeriodo, novoHorario } from '../nucleo/datas';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { interpretar } from '../nucleo/intencoes';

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
