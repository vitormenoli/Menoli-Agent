import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { ferramentaDeSorteio, interpretarSorteio, sortearAte } from '../nucleo/acaso';
import { falarHoraEm, interpretarHoraEm } from '../nucleo/fusos';
import { interpretarCalendario, lerDia, falarDia } from '../nucleo/calendario';
import { extrairQuando, falarRepeticao, lerCada, lerPeriodo, novoHorario, proximaVez } from '../nucleo/datas';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { Registro } from '../nucleo/ferramentas/registro';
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
    ['dentista na terça que vem às 14h', '2027-1-5 14h', 'dentista'],
    ['dentista terça-feira que vem às 14h', '2027-1-5 14h', 'dentista'],
    ['dentista na quinta da semana que vem às 14h', '2027-1-7 14h', 'dentista'],
    ['dentista semana que vem, na quinta, às 14h', '2027-1-7 14h', 'dentista'],
    ['dentista no domingo da outra semana às 14h', '2027-1-10 14h', 'dentista'],
    ['dentista quinta às 14h', '2026-12-31 14h', 'dentista'],
    ['me lembra na segunda de manhã de ligar pro banco', '2027-1-4 9h', 'me lembra de ligar pro banco'],
    ['me lembra hoje à noite de tirar o lixo', '2026-12-30 20h', 'me lembra de tirar o lixo'],
    ['dentista sexta à tarde', '2027-1-1 14h', 'dentista'],
    ['jantar amanhã às 8h da noite', '2026-12-31 20h', 'jantar'],
    ['remédio sexta às 12h da noite', '2027-1-2 0h', 'remédio'],
    ['jantar amanhã às 9 horas da noite', '2026-12-31 21h', 'jantar'],
    ['jantar amanhã às 20h: levar vinho', '2026-12-31 20h', 'jantar : levar vinho'],
    ['dentista sexta às 16h da tarde', '2027-1-1 16h', 'dentista'],
  ])('%s', (t, quando, resto) => {
    const q = extrairQuando(t, AGORA)!;
    expect(dia(q.quando)).toBe(quando);
    expect(q.resto.replace(/\s*,\s*$/, '').replace(/\s+/g, ' ')).toBe(resto);
  });
  it('na segunda, "terça da semana que vem" não é amanhã', () => {
    const segunda = new Date(2027, 0, 4, 10, 0);
    expect(dia(extrairQuando('dentista na terça da semana que vem às 9h', segunda)!.quando)).toBe('2027-1-12 9h');
    expect(dia(extrairQuando('dentista na terça às 9h', segunda)!.quando)).toBe('2027-1-5 9h');
    expect(dia(extrairQuando('dentista na segunda da semana que vem às 9h', new Date(2027, 0, 3, 10, 0))!.quando)).toBe('2027-1-4 9h');
  });
  it('a semana também conta as tarefas, que não têm dia', async () => {
    const deposito = new Deposito();
    const registro = new Registro(ferramentasDoDia());
    const ver = async (quando: string) => (await registro.obter('meu_dia')!.executar({ quando }, { deposito, agora: () => AGORA } as never)).texto;
    expect(await ver('essa semana')).toBe('Até domingo: nada marcado.');
    deposito.mudar((d) => { d.tarefas.push({ id: 'a', texto: 'Ligar pro contador', feita: false } as never, { id: 'b', texto: 'Comprar pilha', feita: true } as never); });
    expect(await ver('essa semana')).toBe('Até domingo: nada marcado. 1 tarefa pendente: Ligar pro contador.');
    expect(await ver('semana que vem')).toBe('Na semana que vem: nada marcado.');
    expect(await ver('amanhã')).not.toContain('contador');
  });
  it('o que se repete vira lembrete, e não um compromisso de um dia só', () => {
    for (const t of ['marca academia toda segunda às 7h', 'cria um compromisso toda segunda às 7h: academia']) {
      const p = interpretar(t, AGORA)!;
      expect(p).toMatchObject({ acao: 'criar_lembrete', args: { repetir: 'semanal' } });
      expect([String(p.args.texto).toLowerCase(), dia(new Date(String(p.args.quando)))]).toEqual(['academia', '2027-1-4 7h']);
    }
    expect(interpretar('marca academia segunda às 7h', AGORA)?.acao).toBe('criar_compromisso');
    expect(interpretar('marca almoço amanhã às 12h', AGORA)?.args.titulo).toBe('Almoço');
    expect(interpretar('marca uma ortodontista sexta às 9h', AGORA)?.args.titulo).toBe('Ortodontista');
    expect(extrairQuando('eu trabalho à noite', AGORA)).toBeNull();
  });
  it('a IA não marca uma vez só o que se repete, e separa do outro pedido da mesma frase', async () => {
    const registro = new Registro(ferramentasDoDia());
    const marcar = async (pedido: string, titulo: string) => registro.obter('criar_compromisso')!.executar({ titulo, inicio: '2027-01-08T09:00' }, { deposito: new Deposito(), agora: () => AGORA, origem: 'ia', pedido } as never);
    await expect(async () => marcar('põe academia na minha agenda toda sexta às 9h', 'Academia')).rejects.toThrow(/criar_lembrete/);
    await expect(async () => marcar('academia às 9h na agenda, toda sexta', 'Academia')).rejects.toThrow(/criar_lembrete/);
    expect((await marcar('marca dentista sexta às 9h e me lembra todo dia de beber água', 'Dentista')).texto).toContain('Dentista');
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

describe('aviso de compromisso', () => {
  const as = (h: number, m = 0, dia = 30) => new Date(2026, 11, dia, h, m);
  it.each([
    ['marca dentista amanhã às 14h e me avisa uma hora antes', { titulo: 'Dentista', avisar: 60 }],
    ['marca dentista amanhã às 14h, me lembra 30 minutos antes', { titulo: 'Dentista', avisar: 30 }],
    ['agenda reunião com a Bia amanhã às 14h com aviso de meia hora antes', { titulo: 'Reunião com a Bia', avisar: 30 }],
    ['marca prova amanhã às 14h e me avisa na véspera', { titulo: 'Prova', avisar: 1440 }],
    ['marca dentista amanhã às 14h', { titulo: 'Dentista' }],
  ])('%s', (t, args) => expect(interpretarVarios(t, AGORA)).toEqual([{ acao: 'criar_compromisso', args: { ...args, inicio: as(14, 0, 31).toISOString() } }]));
  it('o que ele não sabe fazer sozinho vai para a IA', () => { expect(interpretarVarios('marca dentista amanhã às 14h e me avisa no Discord', AGORA)).toBeNull(); expect(interpretar('me avisa uma hora antes do dentista', AGORA)).toEqual({ acao: 'remarcar', args: { texto: 'dentista', avisar: 60 } }); });
  const montar = () => {
    let agora = as(10);
    const deposito = new Deposito(); const avisos: string[] = [];
    const a = new Assistente({ deposito, registro: new Registro(ferramentasDoDia()), agora: () => agora, nomeProvedor: (x) => x, provedor: async () => { throw new Error('sem IA'); }, emitir: (m) => { if (m.tipo === 'aviso') avisos.push(m.texto); } });
    return { deposito, avisos, a, ir: (d: Date) => { agora = d; a.tique(); return avisos.splice(0); } };
  };
  it('avisa 10 minutos antes, uma vez só, ou quando a pessoa pediu', async () => {
    const x = montar();
    await x.a.falar('1', 'marca reunião hoje às 11h');
    await x.a.falar('2', 'marca dentista hoje às 14h e me avisa uma hora antes');
    expect(x.ir(as(10, 45))).toEqual([]);
    expect(x.ir(as(10, 50))).toEqual(['Reunião é daqui a 10 minutos.']);
    expect(x.ir(as(10, 55))).toEqual([]);
    expect(x.ir(as(13))).toEqual(['Dentista é hoje às 14h.']);
    await x.a.falar('3', 'muda o dentista para 16h');
    expect(x.ir(as(14, 30))).toEqual([]);
    expect(x.ir(as(15, 1))).toEqual(['Dentista é daqui a 59 minutos.']);
  });
  it('em cima da hora avisa no começo, e atrasado só até meia hora', async () => {
    const x = montar();
    await x.a.falar('1', 'marca café hoje às 10h05');
    expect(x.ir(as(10, 1))).toEqual([]);
    expect(x.ir(as(10, 5))).toEqual(['Café é agora.']);
    x.deposito.mudar((d) => { d.compromissos = [{ id: 'a', titulo: 'Aula', inicio: as(11).toISOString() }, { id: 'b', titulo: 'Velho', inicio: as(8).toISOString() }]; });
    expect(x.ir(as(11, 12))).toEqual(['Aula começou há 12 minutos.']);
    expect(x.deposito.ler().compromissos.every((c) => c.avisado)).toBe(true);
  });
  it('marcado para daqui a pouco e adiado: volta a avisar 10 minutos antes', async () => {
    const x = montar();
    await x.a.falar('1', 'marca café hoje às 10h05');
    await x.a.falar('2', 'muda o café para 15h');
    expect(x.ir(as(14, 45))).toEqual([]);
    expect(x.ir(as(14, 50))).toEqual(['Café é daqui a 10 minutos.']);
  });
  it('muda só o aviso, e desfaz', async () => {
    const x = montar();
    await x.a.falar('1', 'marca reunião hoje às 11h');
    await x.a.falar('2', 'me avisa meia hora antes da reunião');
    expect(x.deposito.ler().compromissos[0]).toMatchObject({ avisar: 30 });
    await x.a.falar('3', 'desfaz');
    expect(x.deposito.ler().compromissos[0]).not.toHaveProperty('avisar');
    await x.a.falar('4', 'me avisa duas horas antes da reunião');
    expect(x.deposito.ler().compromissos[0]).not.toHaveProperty('avisar');
  });
});

describe('vários horários na mesma frase', () => {
  const as = (h: number, m = 0, dia = 30) => new Date(2026, 11, dia, h, m).toISOString();
  it.each([
    ['me lembra em 2 minutos de beber água e daqui a 3 horas de almoçar', [['beber água', as(10, 2)], ['almoçar', as(13)]]],
    ['me lembra amanhã às 9h de ligar pro João e às 15h de pagar a luz', [['ligar pro João', as(9, 0, 31)], ['pagar a luz', as(15, 0, 31)]]],
    ['me lembra de tomar remédio às 14h e às 18h', [['tomar remédio', as(14)], ['tomar remédio', as(18)]]],
    ['me lembra às 14h, às 16h e às 18h de tomar remédio', [['tomar remédio', as(14)], ['tomar remédio', as(16)], ['tomar remédio', as(18)]]],
  ])('%s', (t, r) => expect(interpretarVarios(t, AGORA)?.map((p) => [p.args.texto, p.args.quando])).toEqual(r));
  it('todo dia vale para todos', () => expect(interpretarVarios('me lembra todo dia às 14h e às 18h de tomar remédio', AGORA)?.map((p) => p.args.repetir)).toEqual(['diario', 'diario']));
  it.each(['me lembra amanhã às 9h de comprar pão e leite', 'me lembra de 2 em 2 horas entre as 8h e as 18h de beber água', 'me lembra às 14h de ligar pra Ana e pro João'])('é um só: %s', (t) => expect(interpretarVarios(t, AGORA)).toHaveLength(1));
  it('cancela pelo assunto, mesmo dito de outro jeito', async () => {
    const deposito = new Deposito(); deposito.mudar((d) => { d.lembretes = [{ id: 'a', texto: 'almoçar', quando: as(13) }, { id: 'b', texto: 'ligar pro contador', quando: as(15) }] as never; });
    const f = ferramentasDoDia().find((x) => x.nome === 'cancelar_lembrete')!; const ctx = { deposito, agora: () => AGORA } as never;
    await f.executar({ texto: 'almoço' }, ctx);
    expect(deposito.ler().lembretes.some((l) => l.texto === 'almoçar')).toBe(false);
  });
});

it.each([
  ['o que eu baixei hoje?', { pasta: 'Downloads', periodo: 'hoje' }], ['o que baixei essa semana', { pasta: 'Downloads', periodo: 'semana' }], ['quais arquivos mudaram ontem na pasta site?', { pasta: 'site', periodo: 'ontem' }],
])('%s', (t, args) => expect(interpretar(t, AGORA)).toEqual({ acao: 'arquivos_recentes', args }));
it.each(['quais arquivos mudaram hoje no projeto?', 'o que mudou hoje', 'o que mudou hoje no mundo'])('não é regra: %s', (t) => expect(interpretar(t, AGORA)?.acao).not.toBe('arquivos_recentes') );

describe('hora em outro lugar e sorteio', () => {
  const quando = new Date(Date.UTC(2026, 11, 31, 21, 13));
  it.each([['que horas são em Tóquio?', 'Tóquio: 6h13 de sexta-feira'], ['que horas são agora no Japão', 'Japão: 6h13 de sexta-feira'], ['qual a hora em Nova York?', 'Nova York: 16h13 de quinta-feira'], ['que horas são na Índia', 'Índia: 2h43 de sexta-feira'], ['que horas são em Lisboa agora', 'Lisboa: 21h13 de quinta-feira']])('%s', (t, r) => {
    const p = interpretarHoraEm(t)!; expect(falarHoraEm(p.args.lugar, quando)).toContain(r);
  });
  it('sem resposta única, pergunta; sem o lugar na lista, é da IA', () => {
    expect(falarHoraEm('Estados Unidos', quando)).toContain('mais de um horário');
    for (const t of ['que horas são', 'que horas são em Xique-Xique', 'que horas é o jogo no Japão', 'que horas abre em Lisboa']) expect(interpretarHoraEm(t), t).toBeNull();
    expect(falarHoraEm('Atlântida', quando)).toBeNull();
  });
  it.each([
    ['joga uma moeda', { opcoes: 'cara, coroa' }], ['cara ou coroa?', { opcoes: 'cara, coroa' }], ['joga um dado', { de: 1, ate: 6 }], ['rola um dado de 20 lados', { de: 1, ate: 20 }],
    ['sorteia um número de 1 a 50', { de: 1, ate: 50 }], ['sorteia entre Ana, Bia e Caio', { opcoes: 'Ana, Bia e Caio' }],
  ])('%s', (t, args) => expect(interpretarSorteio(t)).toEqual({ acao: 'sortear', args }));
  it('todos os números podem sair, e só eles', async () => {
    const f = ferramentaDeSorteio(); const saiu = new Set<string>();
    for (let i = 0; i < 400; i++) saiu.add((await f.executar({ de: 1, ate: 3 }, {} as never)).texto);
    expect([...saiu].sort()).toEqual(['Deu 1.', 'Deu 2.', 'Deu 3.']);
    expect((await ferramentaDeSorteio(() => 2).executar({ opcoes: 'Ana, Bia e Caio' }, {} as never)).texto).toBe('Deu Caio.');
    expect(sortearAte(3, (() => { const l = [2 ** 32 - 1, 4]; return () => l.shift()!; })())).toBe(1);
    await expect((async () => f.executar({ de: 1.5, ate: 3 }, {} as never))()).rejects.toThrow('inteiros');
  });
});

it('uma vírgula no nome da pasta é outro pedido', () => {
  expect(interpretarVarios('cria uma pasta chamada escola, dentro dela cria aluno1.txt e no fim me lista o que ficou na pasta', AGORA)).toBeNull();
  expect(interpretarVarios('cria uma pasta chamada escola', AGORA)).toEqual([{ acao: 'criar_pasta', args: { caminho: 'escola' } }]);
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
