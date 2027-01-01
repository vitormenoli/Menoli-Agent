import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { cadernosDoDisco, diaQuePassou, emPlanilha, grupoDe, interpretarCaderno, trechoDito, valorDito, type Caderno } from '../nucleo/cadernos';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDePaineis } from '../nucleo/ferramentas/paineis';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import { fatosDaRonda } from '../nucleo/ronda';

const HOJE = new Date(2027, 0, 13, 14, 10); // quarta
const caderno = (nome: string, anotacoes: Array<[string, number, string?, string?]>, mais: Partial<Caderno> = {}): Caderno => ({ id: nome.toLowerCase(), nome, unidade: 'R$', conta: 'soma', anotacoes: anotacoes.map(([dia, valor, oQue = '', grupo], i) => ({ id: `${nome}-${i}`, dia, valor, oQue, ...(grupo ? { grupo } : {}) })), ...mais });
const GASTOS = caderno('Gastos', [['2026-12-20', 900, 'Presente', 'Lazer'], ['2027-01-05', 200, 'Mercado', 'Mercado'], ['2027-01-12', 50, 'Uber', 'Transporte']]);
const PESO = caderno('Peso', [['2026-12-01', 74], ['2027-01-10', 72.5]], { unidade: 'kg', conta: 'medida' });

function montar(cadernos: Caderno[] = [], agora = HOJE) {
  const deposito = new Deposito(), saiu: DoServidor[] = [], abriu: string[] = [], salvou: Array<[string, string]> = [];
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); d.cadernos = structuredClone(cadernos); });
  const registro = new Registro(ferramentasDePaineis({ deposito, mostrar: (id) => abriu.push(id), salvar: (n, c) => salvou.push([n, c]) }));
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => { throw new Error('sem IA'); }, nomeProvedor: (id) => id, agora: () => agora });
  let n = 0;
  const diz = async (t: string) => { await assistente.falar(`f${++n}`, t); return saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])).at(-1) ?? ''; };
  return { deposito, registro, assistente, saiu, abriu, salvou, diz, c: (nome: string) => deposito.ler().cadernos.find((x) => x.nome === nome) };
}

describe('valores e dias ditos', () => {
  it('entende números escritos e falados', () => {
    for (const [dito, v] of [['50', 50], ['1.250,50', 1250.5], ['72,5', 72.5], ['2 mil', 2000], ['cento e vinte e três', 123], ['dois mil e quinhentos', 2500], ['mil', 1000], ['quinze', 15]] as const) expect(valorDito(dito), dito).toBe(v);
    for (const t of ['muito', '', 'e']) expect(valorDito(t), t).toBeNull();
  });
  it('um dia dito é sempre um que já passou', () => {
    expect(diaQuePassou('', HOJE)).toBe('2027-01-13');
    expect(diaQuePassou('ontem', HOJE)).toBe('2027-01-12');
    expect(diaQuePassou('anteontem', HOJE)).toBe('2027-01-11');
    expect(diaQuePassou('segunda', HOJE)).toBe('2027-01-11');
    expect(diaQuePassou('dia 3', HOJE)).toBe('2027-01-03');
    expect(diaQuePassou('dia 25', HOJE)).toBe('2026-12-25');
    expect(diaQuePassou('qualquer hora', HOJE)).toBeNull();
  });
  it('os períodos', () => {
    expect(trechoDito('', HOJE)).toMatchObject({ de: '2027-01-01', ate: '2027-01-31', nome: 'em janeiro' });
    expect(trechoDito('esta semana', HOJE)).toMatchObject({ de: '2027-01-11', ate: '2027-01-17', tipo: 'semana' });
    expect(trechoDito('mês passado', HOJE)).toMatchObject({ de: '2026-12-01', ate: '2026-12-31' });
    expect(trechoDito('dezembro', HOJE)).toMatchObject({ de: '2026-12-01', nome: 'em dezembro de 2026' });
    expect(trechoDito('últimos 7 dias', HOJE)).toMatchObject({ de: '2027-01-07', ate: '2027-01-13' });
    expect(trechoDito('quando der', HOJE)).toBeNull();
  });
});

describe('anotar falando, sem IA', () => {
  const lido = (t: string, l: Caderno[] = [GASTOS, PESO]) => interpretarCaderno(t, l);
  it('gastos, ganhos e peso', () => {
    expect(lido('gastei 50 reais no mercado')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Gastos', valor: 50, o_que: 'mercado' } });
    expect(lido('anota aí que eu gastei R$ 32,90 com Uber ontem')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Gastos', valor: 32.9, o_que: 'Uber', quando: 'ontem' } });
    expect(lido('ontem paguei cento e vinte reais de luz')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Gastos', valor: 120, o_que: 'luz', quando: 'ontem' } });
    expect(lido('recebi 2 mil de salário')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Ganhos', valor: 2000, o_que: 'salário' } });
    expect(lido('meu peso é 72,5')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Peso', valor: 72.5, unidade: 'kg' } });
    expect(lido('anota 5 km no caderno corrida')).toEqual({ acao: 'anotar_valor', args: { caderno: 'Corrida', valor: 5, unidade: 'km' } });
  });
  it('criar e anotar no mesmo pedido, e dizer o caderno no fim', () => {
    const anota = (t: string, l?: Caderno[]): unknown => { const r = lido(t, l); return r?.acao === 'anotar_valor' ? r.args : r; };
    expect(anota('cria um caderno de gastos e anota 35 reais de almoço', [])).toEqual({ caderno: 'Gastos', valor: 35, o_que: 'almoço' });
    expect(anota('cria um caderno pra obra e já anota 1.200 reais de cimento', [])).toEqual({ caderno: 'Obra', valor: 1200, o_que: 'cimento', unidade: 'R$' });
    expect(anota('cria um caderno de água, anota 2 litros hoje')).toEqual({ caderno: 'Água', valor: 2, unidade: 'litros', quando: 'hoje' });
    expect(anota('anota 35 reais de almoço no caderno de gastos', [])).toEqual({ caderno: 'Gastos', valor: 35, o_que: 'almoço' });
    expect(anota('coloca 30 reais de gasolina nos gastos')).toEqual({ caderno: 'Gastos', valor: 30, o_que: 'gasolina' });
    expect(anota('anota 35 reais de almoço')).toEqual({ caderno: 'Gastos', valor: 35, o_que: 'almoço' });
    expect(anota('anota 500 reais de salário')).toEqual({ caderno: 'Ganhos', valor: 500, o_que: 'salário' });
    expect(lido('cria um caderno de leitura')).toEqual({ acao: 'caderno', args: { caderno: 'leitura', fazer: 'criar' } });
  });
  it('o que parece e não é fica para a IA', () => {
    for (const t of ['cria um caderno de gastos e anota 35 de almoço e 20 de uber', 'cria um caderno de gastos e anota 35 reais de almoço e vinte de uber', 'anota 50 reais que o João me deve', 'anota 50 reais de dívida do João', 'anota 50 reais do João', 'marca 3 horas de reunião na agenda', 'coloca 10 minutos no timer', 'bota 3 músicas na fila', 'cria um caderno para mim', 'cria um caderno de estudos e me lembra de usar todo dia', 'gastei 3 horas nisso', 'gastei 2 mil tokens', 'ganhei 2 jogos', 'gastei 50 no mercado e 30 no uber', 'paguei quanto de luz?', 'recebi 3 e-mails do João', 'gastei muito esse mês', 'coloca 5 no volume', 'anota 50 no papel', 'meu peso é importante'])
      expect(lido(t), t).toBeNull();
  });
  it('perguntas', () => {
    expect(lido('quanto gastei esse mês?')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver', quando: 'esse mes' } });
    expect(lido('quanto eu gastei com mercado em dezembro?')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver', quando: 'em dezembro', texto: 'mercado' } });
    expect(lido('quanto eu já gastei no caderno')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver' } });
    expect(lido('quanto eu já gastei no caderno de gastos esse mês?')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver', quando: 'esse mes' } });
    expect(lido('quanto gastei com mercado no meu caderno?')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver', texto: 'mercado' } });
    expect(lido('meus gastos')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'ver' } });
    expect(lido('meus arquivos')).toBeNull();
    expect(lido('apaga o último gasto')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'tirar', texto: 'última' } });
    expect(lido('coloca um limite de 1500 reais nos gastos')).toEqual({ acao: 'caderno', args: { caderno: 'Gastos', fazer: 'meta', texto: '1500' } });
  });
});

describe('os cadernos', () => {
  it('a frase anota, soma o mês e dá para desfazer', async () => {
    const m = montar([GASTOS]);
    expect(await m.diz('gastei 50 reais no mercado')).toBe('Anotei em Gastos: R$ 50,00, mercado. Gastos em janeiro: R$ 300,00.');
    expect(m.c('Gastos')!.anotacoes.at(-1)).toMatchObject({ dia: '2027-01-13', valor: 50, oQue: 'Mercado', grupo: 'Mercado' });
    await m.diz('desfaz');
    expect(m.c('Gastos')!.anotacoes).toHaveLength(3);
  });
  it('o primeiro valor cria o caderno, e desfazer leva o caderno junto', async () => {
    const m = montar();
    await m.diz('meu peso é 72,5');
    expect(m.c('Peso')).toMatchObject({ unidade: 'kg', conta: 'medida' });
    await m.diz('desfaz');
    expect(m.c('Peso')).toBeUndefined();
  });
  it('um caderno criado vazio pega a unidade da primeira anotação', async () => {
    const m = montar();
    expect(await m.diz('cria um caderno de corrida')).toBe('Criei o caderno Corrida. Para anotar, diga "anota 5 no caderno corrida".');
    expect(m.c('Corrida')).toMatchObject({ unidade: '', conta: 'soma', anotacoes: [] });
    expect(await m.diz('cria um caderno de corrida')).toBe('Você já tem o caderno Corrida.');
    expect(await m.diz('anota 5 km no caderno corrida')).toContain('Anotei em Corrida: 5 km.');
    expect(m.c('Corrida')).toMatchObject({ unidade: 'km' });
    expect(m.deposito.ler().cadernos).toHaveLength(1);
  });
  it('o nome do próprio caderno não vira categoria', async () => {
    const m = montar([GASTOS]), f = m.registro.obter('caderno')!, ver = async (texto: string): Promise<string> => (await f.executar({ caderno: 'Gastos', fazer: 'ver', texto }, { agora: () => HOJE } as never)).texto;
    expect(await ver('caderno')).toContain('Gastos em janeiro: R$ 250,00');
    expect(await ver('mercado')).toContain('Gastos com mercado em janeiro');
  });
  it('uma medida conta o que mudou, e não soma', async () => {
    expect(await montar([PESO]).diz('meu peso é 72')).toBe('Anotei em Peso: 72 kg. Caiu 2 kg desde 01/12.');
    expect(await montar([PESO]).diz('meu peso')).toContain('Peso: 72,5 kg em 10/01');
  });
  it('avisa perto do limite e ao passar dele', async () => {
    const m = montar([{ ...GASTOS, meta: 400 }]);
    expect(await m.diz('gastei 80 reais com pizza')).toContain('Já foi 83% do limite de R$ 400,00');
    expect(fatosDaRonda(m.deposito.ler(), HOJE).join('\n')).toContain('Caderno Gastos: já foi 83% do limite do mês, que é R$ 400,00');
    expect(await m.diz('gastei 100 reais com pizza')).toContain('Atenção: passou do limite');
  });
  it('a ronda não fala de um limite longe, nem de um alvo bom', () => {
    const m = montar([{ ...GASTOS, meta: 4000 }, caderno('Corrida', [['2027-01-12', 48]], { unidade: 'km', meta: 50 })]);
    expect(fatosDaRonda(m.deposito.ler(), HOJE).join('\n')).not.toContain('Caderno');
  });
  it('conta por categoria e por assunto', async () => {
    const m = montar([GASTOS]);
    expect(await m.diz('quanto gastei esse mês?')).toBe('Gastos em janeiro: R$ 250,00, em 2 anotações. Mais em Mercado (R$ 200,00), Transporte (R$ 50,00).');
    expect(await m.diz('quanto gastei com uber?')).toBe('Gastos com uber em janeiro: R$ 50,00, em uma anotação.');
    expect(await m.diz('quanto gastei em dezembro?')).toContain('R$ 900,00');
  });
  it('apagar um caderno sempre pergunta, mesmo com tudo permitido', () => {
    const m = montar([GASTOS]), f = m.registro.obter('caderno')!, c = m.deposito.ler().config;
    expect(f.exigeSempre!({ fazer: 'apagar', caderno: 'gastos' }, c, { externo: false } as never)).toBe('Apaga o caderno Gastos e as 3 anotações dele.');
    expect(f.exigeSempre!({ fazer: 'ver', caderno: 'gastos' }, c, { externo: false } as never)).toBeNull();
  });
  it('renomear leva os painéis que mostram o caderno', async () => {
    const m = montar([GASTOS]);
    m.deposito.mudar((d) => { d.paineis = [{ id: 'p', nome: 'Meu', blocos: [{ id: 'b', titulo: '', fonte: { de: 'caderno', caderno: 'Gastos', mostra: 'total', quando: '' } }] }]; });
    await m.assistente.acaoDoPainel('caderno', { fazer: 'renomear', caderno: 'Gastos', texto: 'Despesas' });
    expect(m.c('Gastos')).toBeDefined();
    await m.assistente.acaoDoPainel('caderno', { fazer: 'renomear', caderno: 'Gastos', texto: 'Obra da casa' });
    expect(m.deposito.ler().paineis[0]!.blocos[0]!.fonte).toMatchObject({ caderno: 'Obra da casa' });
  });
  it('a categoria que a pessoa usou antes vale mais que o palpite', () => {
    expect(grupoDe(GASTOS, 'gasolina')).toBe('Transporte');
    expect(grupoDe(caderno('Gastos', [['2027-01-02', 10, 'Gasolina', 'Trabalho']]), 'gasolina')).toBe('Trabalho');
    expect(grupoDe(GASTOS, 'coisa qualquer')).toBe('');
  });
  it('a planilha abre no Excel, e um texto não vira fórmula', async () => {
    const m = montar([caderno('Gastos', [['2027-01-05', 12.5, '=SOMA(A1)'], ['2027-01-06', 3, 'pão; leite']])]);
    await m.assistente.acaoDoPainel('caderno', { fazer: 'planilha', caderno: 'Gastos' });
    expect(m.salvou[0]![0]).toBe('Gastos.csv');
    expect(m.salvou[0]![1]).toBe(emPlanilha(m.c('Gastos')!));
    expect(m.salvou[0]![1]).toContain("05/01/2027;12,5;'=SOMA(A1);");
    expect(m.salvou[0]![1]).toContain('06/01/2027;3;"pão; leite";');
  });
  it('um arquivo estragado não derruba nada', () => {
    expect(cadernosDoDisco('x')).toEqual([]);
    const [c] = cadernosDoDisco([null, { nome: 'Sem id' }, { id: 'agua', nome: 'Água', conta: 'x', meta: 'y', anotacoes: [{ id: 'um-1', dia: '2027-01-02', valor: 2 }, { id: 'um-2', dia: 'ontem', valor: 2 }, { id: 'um-3', dia: '2027-01-01', valor: Number.NaN }, null] }]);
    expect(c).toMatchObject({ nome: 'Água', conta: 'soma' });
    expect(c!.meta).toBeUndefined();
    expect(c!.anotacoes).toHaveLength(1);
  });
});
