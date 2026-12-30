import { expect, it } from 'vitest';
import { esperarMais, juntarFala } from '../nucleo/turno';

const agora = new Date(2026, 11, 30, 15);
const espera = (t: string, p: 'rapida' | 'normal' | 'calma' = 'normal') => esperarMais(t, p, agora);

it('espera mais quando a frase ficou no meio, e quase nada quando já acabou', () => {
  for (const t of ['abre o', 'me lembra de', 'eu queria que', 'cria uma tarefa,', 'então...', 'hum']) expect(espera(t), t).toBe(1800);
  for (const t of ['que horas são?', 'abre o Chrome', 'sim', 'desfaz isso']) expect(espera(t), t).toBeLessThanOrEqual(250);
  expect(espera('Me lembra de comprar pão.')).toBe(1000);
  expect(espera('Qual a melhor placa de vídeo para IA?')).toBe(700);
  expect(espera('Me conta uma história.', 'calma')).toBeGreaterThan(espera('Me conta uma história.', 'rapida'));
});
it('junta os pedaços sem o ponto que o reconhecedor inventa na pausa', () => {
  expect(juntarFala('', ' oi ')).toBe('oi');
  expect(juntarFala('Abre o.', 'Chrome.')).toBe('Abre o Chrome.');
  expect(juntarFala('Tudo bem?', 'E aí')).toBe('Tudo bem? E aí');
});
