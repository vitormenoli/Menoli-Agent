import { describe, expect, it } from 'vitest';
import { compararValores, horaEscrita, valoresDitos, type LinguaDosNumeros } from '../nucleo/valoresDitos';
const C: Array<[LinguaDosNumeros, string, string]> = [
  ['en', 'Breakfast is at a quarter to seven.', '6:45'], ['en', 'We close at half past ten.', '10:30'], ['en', "It's ten past four", '4:10'], ['en', 'at six forty-five in the morning', '6:45'], ['en', 'the train leaves at 7:05 p.m.', '7:05'], ['en', "see you at seven o'clock", '7:00'], ['en', 'check-out is at noon', '12:00'], ['en', 'at seven.', '7:00'], ['en', 'by five pm', '5:00'], ['en', 'six oh five', '6:05'], ['en', 'we have two rooms for three people', ''], ['en', 'It costs fifty-eight reais and ninety cents.', '$58.9'], ['en', 'ninety dollars a night', '$90'], ['en', 'one thousand two hundred and fifty dollars', '$1250'], ['en', 'a hundred dollars', '$100'], ['en', "it's $58.90", '$58.9'], ['en', 'fifteen for seven', ''], ['en', 'between seven and nine', ''], ['en', 'at seven thirty', '7:30'],
  ['pt', 'O café é às quinze para as sete.', '6:45'], ['pt', 'às sete e meia', '7:30'], ['pt', 'seis e quarenta e cinco da manhã', '6:45'], ['pt', 'duas e meia da manhã', '2:30'], ['pt', 'seis e quinze da tarde', '6:15'], ['pt', 'às 18h45', '6:45'], ['pt', 'chega às 7h', '7:00'], ['pt', 'ao meio-dia e meia', '12:30'], ['pt', 'dez pra uma', '12:50'], ['pt', 'custa cinquenta e oito reais e noventa centavos', '$58.9'], ['pt', 'custa R$ 1.250,00 por mês', '$1250'], ['pt', 'sai por cinquenta e oito reais e noventa.', '$58.9'], ['pt', 'dois mil e quinhentos reais', '$2500'], ['pt', 'São duas horas de viagem', '2:00'], ['pt', 'um quarto para duas pessoas', ''], ['pt', 'das nove às dezoito horas', '6:00 9:00'], ['pt', 'às vinte e uma e trinta', '9:30'], ['pt', 'mesa para quatro às oito da noite', '8:00'], ['pt', 'uma hora e meia', ''], ['pt', 'as duas meninas chegaram', ''], ['pt', 'às seis e quarenta e cinco', '6:45'],
  ['es', 'El desayuno es a las siete menos cuarto.', '6:45'], ['es', 'a las siete y media', '7:30'], ['es', 'siete menos cuarto', '6:45'], ['es', 'cinco de la tarde, a las siete', '7:00'], ['es', 'son las veintidós y quince', '10:15'], ['es', 'sesenta y ocho reales cincuenta centavos', '$68.5'], ['es', 'cincuenta y ocho reales con noventa centavos', '$58.9'], ['es', 'noventa dólares', '$90'], ['es', 'a la una en punto', '1:00'], ['es', 'las dos chicas', ''], ['es', 'a las seis y cuarenta y cinco de la mañana', '6:45'], ['es', 'mil doscientos pesos', '$1200'],
  ['fr', 'le petit-déjeuner est à sept heures moins le quart', '6:45'], ['fr', 'à dix-neuf heures trente', '7:30'], ['fr', 'quatre-vingt-dix-sept euros', '$97'], ['fr', 'soixante-quinze euros et cinquante centimes', '$75.5'], ['fr', 'à midi et demi', '12:30'], ['fr', 'deux cents euros', '$200'], ['fr', 'pendant deux heures', ''], ['fr', 'à 19h30', '7:30'], ['fr', "jusqu'à vingt-deux heures", '10:00'], ['fr', 'quatre-vingts euros', '$80'],
  ['it', 'la colazione è alle sette meno un quarto', '6:45'], ['it', 'alle sette e mezza', '7:30'], ['it', 'cinquantotto euro e novanta centesimi', '$58.9'], ['it', 'alle ventuno e quarantacinque', '9:45'], ['it', "all'una", '1:00'], ['it', 'duecentocinquanta euro', '$250'], ['it', 'alle sei e quarantacinque', '6:45'], ['it', 'duemila euro', '$2000'],
  ['de', 'Frühstück gibt es um Viertel vor sieben.', '6:45'], ['de', 'um halb acht', '7:30'], ['de', 'um neunzehn Uhr fünfundvierzig', '7:45'], ['de', 'achtundfünfzig Euro und neunzig Cent', '$58.9'], ['de', 'zehn nach vier', '4:10'], ['de', 'um 18.30 Uhr', '6:30'], ['de', 'zweitausendfünfhundert Euro', '$2500'], ['it', 'alle sette e un quarto', '7:15'], ['it', 'millecinquecento euro', '$1500'], ['de', 'zweihundertfünfzig Euro', '$250'], ['de', 'fünfundvierzig Dollar', '$45'],
];
describe('horas e valores ditos', () => {
  it.each(C)('%s: %s', (l, t, q) => {
    const v = valoresDitos(t, l);
    expect([...v.horas.map(horaEscrita), ...v.dinheiro.map((x) => `$${x}`)].join(' ')).toBe(q);
  });
  it('compara sem se importar com a ordem nem com manhã e tarde', () => {
    const pt = (t: string) => valoresDitos(t, 'pt'), en = (t: string) => valoresDitos(t, 'en');
    expect(compararValores(en('at a quarter to seven'), pt('às 18h45'))).toBe('');
    expect(compararValores(en('at a quarter to seven'), pt('às duas e meia da manhã'))).toBe('outro');
    expect(compararValores(pt('às quinze para as sete'), en('fifteen for seven'))).toBe('falta');
    expect(compararValores(pt('uma viagem longa'), en('at seven'))).toBe('');
  });
});
