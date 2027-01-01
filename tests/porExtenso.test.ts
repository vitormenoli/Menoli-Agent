import { expect, it } from 'vitest';
import { comoSeFala, numeroPorExtenso } from '../nucleo/porExtenso';
import { ehEco } from '../nucleo/texto';

const todos = (v: Record<string, string>): void => { for (const [a, b] of Object.entries(v)) expect(comoSeFala(a), a).toBe(b); };

it('números', () => {
  for (const [n, t] of [[0, 'zero'], [16, 'dezesseis'], [21, 'vinte e um'], [100, 'cem'], [101, 'cento e um'], [342, 'trezentos e quarenta e dois'], [1000, 'mil'], [1200, 'mil e duzentos'], [1050, 'mil e cinquenta'], [1250, 'mil duzentos e cinquenta'], [21_000, 'vinte e um mil'], [268_700, 'duzentos e sessenta e oito mil e setecentos'], [1_000_000, 'um milhão'], [2_500_000, 'dois milhões e quinhentos mil'], [1_234_567, 'um milhão duzentos e trinta e quatro mil quinhentos e sessenta e sete'], [3e9, 'três bilhões']] as const) expect(numeroPorExtenso(n)).toBe(t);
  expect([numeroPorExtenso(2, true), numeroPorExtenso(1250, true), numeroPorExtenso(2000, true)]).toEqual(['duas', 'mil duzentas e cinquenta', 'duas mil']);
});
it('dinheiro', () => todos({
  'Deu R$ 1.250,00 no total.': 'Deu mil duzentos e cinquenta reais no total.',
  'Custa R$ 50,00.': 'Custa cinquenta reais.', 'R$ 89,90': 'oitenta e nove reais e noventa centavos', 'R$1': 'um real', 'R$ 0,50': 'cinquenta centavos', 'R$ 0,01': 'um centavo', 'R$ 2,1': 'dois reais e dez centavos',
  'R$ 1,5 milhão': 'um milhão e meio de reais', 'R$ 2,3 bilhões': 'dois vírgula três bilhões de reais', '12,345 kg': 'doze vírgula trezentos e quarenta e cinco quilos', 'R$ 10 mil': 'dez mil reais', 'R$ 3.000.000,00': 'três milhões de reais', 'R$ 29,90/mês': 'vinte e nove reais e noventa centavos por mês',
  'US$ 5.76': 'cinco dólares e setenta e seis centavos', 'US$ 1,250.00': 'mil duzentos e cinquenta dólares', '€ 200': 'duzentos euros', '£ 200': 'duzentas libras', 'US$ 0,005': 'zero vírgula zero zero cinco dólares',
  'de R$ 10 a R$ 20, ou -R$ 5': 'de dez reais a vinte reais, ou menos cinco reais',
}));
it('milhar, vírgula, porcentagem e unidade', () => todos({
  '1.250 reais': 'mil duzentos e cinquenta reais', '1.250 pessoas': 'mil duzentas e cinquenta pessoas', '2.300 visualizações': 'duas mil e trezentas visualizações', '1.200 dias': 'mil e duzentos dias', '4.201 problemas': 'quatro mil duzentos e um problemas',
  '12,5%': 'doze vírgula cinco por cento', '100%': 'cem por cento', '-3,05 %': 'menos três vírgula zero cinco por cento', '3,14': 'três vírgula quatorze', '2,50': 'dois vírgula cinco',
  '23 °C': 'vinte e três graus', '1°C': 'um grau', '90 km/h': 'noventa quilômetros por hora', '5,2 GB': 'cinco vírgula dois gigas', '1 GB': 'um giga', '3 min 42 s': 'três minutos quarenta e dois segundos', '80 kg': 'oitenta quilos',
}));
it('hora e data', () => todos({
  'às 15h30': 'às quinze horas e trinta', 'às 9h': 'às nove horas', '1h15': 'uma hora e quinze', '0h': 'meia-noite', '00h10': 'meia-noite e dez', 'às 14:05': 'às quatorze horas e cinco',
  '31/12/2026': 'trinta e um de dezembro de 2026', 'sexta, 01/01': 'sexta, primeiro de janeiro', 'dia 05/03': 'dia cinco de março', '2ª e 3º': 'segunda e terceiro',
}));
it('o que não é quantia fica como está', () => {
  for (const t of ['3 arquivos', 'versão 0.4.0', 'Node 22.5', '192.168.0.1', '192.168.100.200', '123.456.789-00', '(11) 98765-4321', '11 98765-4321', 'proporção 16:9', 'parcela 3/12', 'em 2027', 'a RTX 3060', 'os passos 1,2,3', 'WAV', 'GPT-5.5', 'B2B', '10h48m41', 'mp4', 'o R$ subiu', '1/2 xícara', 'https://a.b/1.250', 'x1.250']) expect(comoSeFala(t), t).toBe(t);
});
it('repetir não muda, e texto grande é rápido', () => {
  const t = 'Deu R$ 1.250,00, 12,5% a mais, às 15h30 de 31/12/2026, com 1.250 pessoas e 5 GB. ', uma = comoSeFala(t), de = performance.now();
  expect(comoSeFala(uma)).toBe(uma);
  comoSeFala(t.repeat(500));
  comoSeFala('1'.repeat(4000));
  comoSeFala('1.'.repeat(4000));
  comoSeFala('1.111'.repeat(2000));
  expect(performance.now() - de).toBeLessThan(600);
});
it('a própria voz dizendo um valor continua sendo eco, do jeito que o ouvido escrever', () => {
  for (const ouvido of ['mil duzentos e cinquenta reais no total', 'R$ 1.250,00 no total']) expect(ehEco(ouvido, 'Deu R$ 1.250,00 no total.')).toBe(true);
  expect(ehEco('abre o navegador agora por favor', 'Deu R$ 1.250,00 no total.')).toBe(false);
});
