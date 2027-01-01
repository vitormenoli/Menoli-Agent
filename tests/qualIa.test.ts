import { describe, expect, it } from 'vitest';
import { acharCerebro, citarCerebro } from '../nucleo/ajustes';
import { acharIa, modelosComo } from '../nucleo/qualIa';

const MODELOS: Record<string, string[]> = {
  ollama: ['qwen3.5:9b', 'deepseek-r1:14b', 'deepseek-r1:8b', 'ornith:latest'], 'claude-code': ['fable', 'opus', 'sonnet', 'haiku'],
  anthropic: ['claude-opus-5-6', 'claude-sonnet-5-6'], openrouter: ['anthropic/claude-opus-5.6', 'deepseek/deepseek-v4', 'mistral/large'], gemini: [],
};
const ias = (...ids: string[]) => ids.map((id) => ({ id, nome: `IA ${id}` }));
const achar = (dito: string, agora: string, ...ids: string[]) => acharIa(dito, agora, ias(...ids), async (id) => MODELOS[id] ?? []);

describe('a IA que a pessoa escreveu', () => {
  it('acha o modelo pelos pedaços do nome, e o nome inteiro vale sozinho', () => {
    expect(modelosComo(['gpt-5', 'gpt-5-mini'], 'gpt 5')).toEqual(['gpt-5']);
    expect(modelosComo(['gpt-5-mini', 'gpt-5-nano'], 'gpt5')).toEqual([]);
    expect(modelosComo(['gpt-5-mini-longo', 'gpt-5-mini-x'], 'mini gpt')).toEqual(['gpt-5-mini-x', 'gpt-5-mini-longo']);
    expect(modelosComo(['a'], ' ?! ')).toEqual([]);
  });
  it('separa o nome da IA do resto', () => {
    expect(citarCerebro('Claude Opus')).toEqual({ id: 'claude-code', resto: 'opus' });
    expect(citarCerebro('ollama')).toEqual({ id: 'ollama', resto: '' });
    expect(citarCerebro('qwen')).toBeNull();
    expect(acharCerebro('a api do Claude')).toBe('anthropic');
  });
  it('a IA de agora vem na frente, e depois a citada ou a única que tem o modelo', async () => {
    expect(await achar('deepseek 8b', 'ollama', 'ollama', 'openrouter')).toEqual({ cerebro: 'ollama', modelo: 'deepseek-r1:8b' });
    expect(await achar('opus', 'ollama', 'ollama', 'claude-code')).toEqual({ cerebro: 'claude-code', modelo: 'opus' });
    expect(await achar('claude', 'ollama', 'ollama', 'claude-code')).toEqual({ cerebro: 'claude-code', modelo: '' });
    expect(await achar('claude', 'ollama', 'ollama', 'anthropic')).toEqual({ cerebro: 'anthropic', modelo: '' });
    expect(await achar('claude-sonnet-5-6', 'ollama', 'ollama', 'claude-code', 'anthropic')).toEqual({ cerebro: 'anthropic', modelo: 'claude-sonnet-5-6' });
    expect(await achar('openrouter mistral', 'comandos', 'openrouter')).toEqual({ cerebro: 'openrouter', modelo: 'mistral/large' });
    expect(await achar('padrão', 'ollama', 'ollama')).toEqual({ cerebro: '', modelo: '' });
  });
  it('na dúvida, diz o que falta em vez de escolher', async () => {
    expect(await achar('deepseek', 'ollama', 'ollama')).toEqual({ porque: 'Achei mais de um: deepseek-r1:8b, deepseek-r1:14b. Escreva mais um pedaço do nome.' });
    expect(await achar('opus', 'ollama', 'ollama', 'claude-code', 'openrouter')).toEqual({ porque: 'Mais de uma IA tem esse modelo: IA claude-code, IA openrouter. Diga o nome dela junto.' });
    expect(await achar('claude gigante', 'ollama', 'ollama', 'claude-code')).toEqual({ porque: 'Não achei "gigante" em IA claude-code.' });
    expect(await achar('gemini', 'ollama', 'ollama')).toMatchObject({ porque: expect.stringContaining('ainda não está pronta') as string });
    expect(await achar('zzz', 'ollama', 'ollama', 'gemini')).toEqual({ porque: 'Não achei a IA nem o modelo "zzz".' });
  });
});
