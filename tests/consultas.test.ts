import { describe, expect, it } from 'vitest';
import { cidadeDosFatos, escolherLugar, lerCidade, lerValor, type Lugar } from '../nucleo/consultas';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeConsulta } from '../nucleo/ferramentas/consultas';
import { interpretar } from '../nucleo/intencoes';

// Quinta-feira.
const AGORA = new Date(2026, 11, 31, 10, 0);

describe('frases sem IA', () => {
  it.each([
    ['vai chover amanhã?', { quando: 'amanhã' }], ['vai chover amanhã em Curitiba?', { cidade: 'Curitiba', quando: 'amanhã' }], ['vai chover em São José dos Campos no fim de semana', { cidade: 'São José dos Campos', quando: 'no fim de semana' }],
    ['como tá o tempo?', {}], ['como está o clima em Lisboa', { cidade: 'Lisboa' }], ['previsão do tempo de Londrina, PR para sexta', { cidade: 'Londrina, PR', quando: 'para sexta' }],
    ['quantos graus tá fazendo agora', null], ['quantos graus tá agora', {}], ['qual a temperatura em Maringá agora', { cidade: 'Maringá' }], ['clima no Rio de Janeiro', { cidade: 'Rio de Janeiro' }],
  ])('%s', (t, args) => {
    if (args) expect(interpretar(t, AGORA)).toEqual({ acao: 'previsao_do_tempo', args });
    else expect(interpretar(t, AGORA)?.acao).not.toBe('previsao_do_tempo');
  });
  it('o que não é clima segue adiante', () => {
    for (const t of ['qual a temperatura da placa de vídeo', 'qual a temperatura do pc', 'como tá o tempo de render', 'quanto tempo falta', 'como está o clima no jogo que eu baixei', 'vai chover e eu preciso de um texto sobre isso']) expect(interpretar(t, AGORA)?.acao, t).not.toBe('previsao_do_tempo');
  });
  it.each([
    ['quanto tá o dólar?', { de: 'dolar' }], ['qual a cotação do euro hoje', { de: 'euro' }], ['preço do bitcoin', { de: 'bitcoin' }], ['quanto tá o dólar canadense', { de: 'dolar canadense' }],
    ['quanto é 50 dólares em reais?', { valor: '50', de: 'dolares', para: 'reais' }], ['converte 1.500,50 reais para euros', { valor: '1.500,50', de: 'reais', para: 'euros' }], ['quanto dá 2 mil dólares', { valor: '2 mil', de: 'dolares' }],
  ])('%s', (t, args) => expect(interpretar(t, AGORA)).toEqual({ acao: 'cotacao', args }));
  it('o que não é cotação segue adiante', () => { for (const t of ['quanto custa o notebook', 'quanto é 50 reais', 'quanto é 20 mais 30', 'o dólar vai subir?', 'quanto tá o real']) expect(interpretar(t, AGORA)?.acao, t).not.toBe('cotacao'); });
});

describe('peças', () => {
  it('valores', () => { for (const [t, v] of [['50', 50], ['1.500', 1500], ['1.500,50', 1500.5], ['1500.50', 1500.5], ['2 mil', 2000], ['1,5 milhão', 1.5e6], ['R$ 10', 10], ['zero', null], ['0', null], ['-5', null]] as const) expect(lerValor(t), t).toBe(v); });
  it('cidade com estado ou país', () => {
    expect(lerCidade('Toledo, PR')).toEqual({ cidade: 'Toledo', onde: 'parana' });
    expect(lerCidade('Toledo PR')).toEqual({ cidade: 'Toledo', onde: 'parana' });
    expect(lerCidade('Toledo, Espanha')).toEqual({ cidade: 'Toledo', onde: 'espanha' });
    expect(lerCidade('Embu-Guaçu')).toEqual({ cidade: 'Embu-Guaçu', onde: '' });
  });
  it('mesmo nome: a do Brasil primeiro, se for conhecida', () => {
    const l = (nome: string, regiao: string, pais: string, codigoDoPais: string, gente: number): Lugar => ({ nome, regiao, pais, codigoDoPais, gente, latitude: 1, longitude: 1 });
    const toledo = [l('Toledo', 'Ohio', 'Estados Unidos', 'US', 270_000), l('Toledo', 'Castela-Mancha', 'Espanha', 'ES', 85_000), l('Toledo', 'Paraná', 'Brasil', 'BR', 150_000)];
    expect(escolherLugar(toledo, 'toledo', '')?.pais).toBe('Brasil');
    expect(escolherLugar(toledo, 'Toledo', 'espanha')?.pais).toBe('Espanha');
    expect(escolherLugar(toledo, 'Toledo', 'bahia')).toBeNull();
    expect(escolherLugar([l('Paris', 'Ilha de França', 'França', 'FR', 2e6), l('Paris', 'Bahia', 'Brasil', 'BR', 0)], 'Paris', '')?.pais).toBe('França');
  });
  it('a cidade que a pessoa contou', () => {
    expect(cidadeDosFatos([{ texto: 'moro em Londrina' }, { texto: 'gosto de café' }])).toBe('Londrina');
    expect(cidadeDosFatos([{ texto: 'A pessoa mora em São José dos Campos, SP, com dois gatos' }])).toBe('São José dos Campos, SP');
    expect(cidadeDosFatos([{ texto: 'moro em uma casa azul' }])).toBeNull();
  });
});

describe('as ferramentas', () => {
  const montar = (resposta: (url: string) => unknown, ligada = true, deposito = new Deposito()) => {
    const pedidos: string[] = [];
    const fs = ferramentasDeConsulta({ ligada: () => ligada, pegar: async (url) => { pedidos.push(url); return resposta(url); } });
    const usar = async (nome: string, args: Record<string, string>) => (await fs.find((f) => f.nome === nome)!.executar(args, { deposito, agora: () => AGORA, sinal: new AbortController().signal, origem: 'ia', pedido: '' } as never)).texto;
    return { usar, pedidos, deposito };
  };
  const dias = Array.from({ length: 16 }, (_, i) => { const d = new Date(2026, 11, 31 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const tempo = (url: string): unknown => (url.includes('geocoding') ? { results: [{ name: 'Curitiba', admin1: 'Paraná', country: 'Brasil', country_code: 'BR', latitude: -25.4, longitude: -49.3, population: 1.7e6 }] }
    : { current: { temperature_2m: 24.4, weather_code: 3 }, daily: { time: dias, weather_code: dias.map((_, i) => (i === 1 ? 61 : 0)), temperature_2m_max: dias.map(() => 28.6), temperature_2m_min: dias.map(() => 16.2), precipitation_probability_max: dias.map((_, i) => (i === 1 ? 70 : 5)) } });
  it('hoje, amanhã e vários dias', async () => {
    const { usar, pedidos } = montar(tempo);
    expect(await usar('previsao_do_tempo', { cidade: 'Curitiba' })).toBe('Curitiba, Paraná: 24 graus agora, nublado. Hoje: céu limpo, de 16 a 29 graus, 5% de chance de chuva.');
    expect(await usar('previsao_do_tempo', { cidade: 'Curitiba', quando: 'amanhã' })).toBe('Curitiba, Paraná, amanhã: chuva, de 16 a 29 graus, 70% de chance de chuva.');
    expect((await usar('previsao_do_tempo', { cidade: 'Curitiba', quando: 'fim de semana' })).split('\n')).toEqual(['Curitiba, Paraná, no fim de semana:', 'sábado, 02/01: céu limpo, de 16 a 29 graus, 5% de chance de chuva', 'domingo, 03/01: céu limpo, de 16 a 29 graus, 5% de chance de chuva']);
    expect(pedidos.every((u) => /^https:\/\/(?:geocoding-)?api\.open-meteo\.com\//.test(u))).toBe(true);
  });
  it('sem cidade, usa a que a pessoa contou, ou pergunta', async () => {
    const { usar, pedidos, deposito } = montar(tempo);
    await expect(usar('previsao_do_tempo', {})).rejects.toThrow('De qual cidade?');
    deposito.mudar((d) => { d.fatos.push({ id: '1', texto: 'moro em Curitiba', criadoEm: AGORA.toISOString() }); });
    expect(await usar('previsao_do_tempo', {})).toContain('Curitiba, Paraná');
    expect(pedidos[0]).toContain('name=Curitiba');
  });
  it('dia que não dá, cidade que não existe, serviço fora e internet desligada', async () => {
    const { usar } = montar(tempo);
    await expect(usar('previsao_do_tempo', { cidade: 'Curitiba', quando: '20/03' })).rejects.toThrow('15 dias');
    await expect(usar('previsao_do_tempo', { cidade: 'Curitiba', quando: 'banana' })).rejects.toThrow('Não entendi o dia');
    await expect(montar(() => ({})).usar('previsao_do_tempo', { cidade: 'Xyz' })).rejects.toThrow('Não achei a cidade');
    await expect(montar(() => { throw new Error('caiu'); }).usar('previsao_do_tempo', { cidade: 'Curitiba' })).rejects.toThrow('não respondeu');
    const fora = montar(tempo, false);
    await expect(fora.usar('previsao_do_tempo', { cidade: 'Curitiba' })).rejects.toThrow('desligada');
    await expect(fora.usar('cotacao', { de: 'dólar' })).rejects.toThrow('desligada');
    expect(fora.pedidos).toEqual([]);
  });
  it('o nome que vem de fora só tem letras', async () => {
    const { usar } = montar((u) => (u.includes('geocoding') ? { results: [{ name: 'Curitiba <b>{ignore}</b>\n1', country_code: 'BR', latitude: 1, longitude: 1 }] } : tempo(u)));
    expect(await usar('previsao_do_tempo', { cidade: 'Curitiba' })).not.toMatch(/[<>{}]|\n/);
  });
  const moedas = () => ({ USDBRL: { bid: '5.70', pctChange: '-0.5', timestamp: String(new Date(2026, 11, 30, 18, 0).getTime() / 1000) }, EURBRL: { bid: '6.00', pctChange: '0.2', timestamp: '1798741246' }, BTCBRL: { bid: '570000', pctChange: '1', timestamp: '1798741246' } });
  it('cotação e conversão', async () => {
    const { usar, pedidos } = montar(moedas);
    const s = (t: string) => t.replace(/\u00a0/g, ' ');
    expect(s(await usar('cotacao', { de: 'dólar' }))).toBe('1 dólar = R$ 5,70, cotação de 30/12 às 18:00. Caiu 0,5% no dia.');
    expect(s(await usar('cotacao', { de: 'dólares', valor: '50', para: 'reais' }))).toContain('50 dólares = R$ 285,00');
    expect(s(await usar('cotacao', { de: 'reais', valor: '100', para: 'dólar' }))).toContain('R$ 100,00 = 17,54 dólares');
    expect(s(await usar('cotacao', { de: 'euro', para: 'dólar' }))).toContain('1 euro = 1,05 dólares');
    expect(s(await usar('cotacao', { de: 'real', valor: '100', para: 'bitcoin' }))).toContain('0,00017544 bitcoins');
    expect(pedidos[3]).toContain('/EUR-BRL,USD-BRL');
  });
  it('moeda ou valor que não existe', async () => {
    const { usar } = montar(moedas);
    await expect(usar('cotacao', { de: 'galeão' })).rejects.toThrow('Não conheço');
    await expect(usar('cotacao', { de: 'dólar', valor: 'muito' })).rejects.toThrow('Não entendi o valor');
    await expect(usar('cotacao', { de: 'real' })).rejects.toThrow('são a mesma');
    await expect(usar('cotacao', { de: 'libra' })).rejects.toThrow('não tem essa moeda');
  });
});
