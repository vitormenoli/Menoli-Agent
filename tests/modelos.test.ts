import { expect, it } from 'vitest';
import { juntarConfig, configPadrao } from '../nucleo/config';
import { instrucoes } from '../nucleo/instrucoes';
import { interpretar } from '../nucleo/intencoes';
import { separarModelos } from '../nucleo/modelos';
import { Deposito } from '../nucleo/deposito';

const agora = new Date(2026, 11, 30, 15);

it('mostra todos os modelos, mesmo com um já escolhido, e separa por empresa', () => {
  expect(separarModelos(['fable', 'opus', 'sonnet', 'haiku'])).toEqual([{ nome: '', modelos: ['fable', 'opus', 'sonnet', 'haiku'] }]);
  const varios = ['qwen/qwen4:free', 'anthropic/claude-opus', 'qwen/qwen4', 'solto'];
  expect(separarModelos(varios).map((g) => [g.nome, g.modelos.length])).toEqual([['', 1], ['anthropic', 1], ['qwen', 2]]);
  expect(separarModelos(varios, 'QWEN free')).toEqual([{ nome: '', modelos: ['qwen/qwen4:free'] }]);
  expect(separarModelos(varios, 'nada disso')).toEqual([]);
});

it.each([
  ['troca pro opus', 'modelo', 'opus'], ['usa o sonnet', 'modelo', 'sonnet'], ['coloca o claude opus', 'modelo', 'opus'],
  ['muda o modelo para fable', 'modelo', 'fable'], ['usa o claude', 'cerebro', 'claude'],
  ['ativa o modo direto', 'modo_direto', 'sim'], ['sai do modo direto', 'modo_direto', 'não'],
])('%s', (frase, opcao, valor) => {
  expect(interpretar(frase, agora)).toEqual({ acao: 'ajustar', args: { opcao, valor } });
});

it('modo direto muda só o jeito de falar, e começa desligado', () => {
  const d = new Deposito();
  expect(configPadrao().direto).toBe(false);
  expect(instrucoes(d.ler(), agora)).not.toContain('Modo direto');
  d.mudar((x) => { x.config = juntarConfig(x.config, { direto: true }); });
  expect(instrucoes(d.ler(), agora)).toContain('Modo direto ligado');
  expect(juntarConfig(d.ler().config, { direto: 'talvez' }).direto).toBe(true);
});
