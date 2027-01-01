import { describe, expect, it } from 'vitest';
import { laudo, pontos, type Olhado } from '../nucleo/ferramentas/diagnostico';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { interpretar } from '../nucleo/intencoes';
import { pedidoDeQuadro } from '../nucleo/linhaDeComando';
import { ProvedorOllama } from '../nucleo/provedores/ollama';
import type { Retrato } from '../nucleo/protocolo';

const AGORA = new Date('2027-01-02T10:00:00'), GB = 1024 ** 3;
const ollama = { id: 'ollama', nome: 'Ollama', grupo: 'local', chave: 'nenhuma', temChave: false, instalado: true, modelo: 'qwen3', url: 'http://127.0.0.1:11434' };
const claude = { id: 'anthropic', nome: 'Claude (API)', grupo: 'nuvem', chave: 'obrigatoria', temChave: true, instalado: true, modelo: 'opus', url: 'https://api.exemplo' };
const codigo = { id: 'claude-code', nome: 'Claude Code', grupo: 'agente', chave: 'nenhuma', temChave: false, instalado: true, modelo: '', url: '' };
const retrato = (config: object = {}, m: object = {}): Retrato => ({
  versao: '0.5.0', config: juntarConfig(configPadrao(), { cerebro: 'ollama', pastasBusca: ['/casa/textos'], ...config } as never), provedores: [ollama, claude, codigo],
  vozes: { instaladas: true }, estudio: { qwen: { instaladas: true }, voxcpm: { instaladas: true }, chatterbox: { instaladas: true }, pocket: { instaladas: true } }, conectores: {}, copias: [{ nome: 'a', criadoEm: '2027-01-02T03:00:00Z' }], celular: { situacao: 'sem_bot' }, elo: { situacao: 'desligado' },
  comandoMenoli: { existe: true, ligado: true }, ...m,
} as never);
const olhado = (m: Partial<Olhado> = {}): Olhado => ({ ia: ['qwen3:latest', 'outro'], naPlaca: 1, sumidas: [], git: true, github: true, livre: 300 * GB, ...m });
const ponto = (nome: string, r: Retrato, o: Olhado = olhado()) => pontos(r, o, AGORA).find((p) => p.nome === nome);

describe('o Menoli confere a si mesmo', () => {
  it('com tudo certo, diz isso em uma frase e mostra o resto na tela', () => {
    const l = laudo(pontos(retrato(), olhado(), AGORA));
    expect(l.fala).toBe('Conferi tudo aqui e está funcionando.');
    expect(l.texto).toContain('**Funcionando**\n- IA: Ollama (qwen3) respondeu, com o modelo inteiro na placa de vídeo.');
    expect(l.texto).not.toContain('Para arrumar');
  });
  it('a IA: desligada, sem o modelo, sem caber na placa, sem chave e sem resposta', () => {
    expect(ponto('IA', retrato(), olhado({ ia: { porque: 'caiu', fora: true }, naPlaca: null }))).toMatchObject({ certo: false, diz: expect.stringMatching(/não respondeu em http:\/\/127\.0\.0\.1:11434\. Abra ele/) as string });
    expect(ponto('IA', retrato(), olhado({ ia: { porque: 'O Ollama respondeu com erro 500.' }, naPlaca: null }))).toMatchObject({ certo: false, diz: 'Ollama: O Ollama respondeu com erro 500.' });
    expect(ponto('IA', retrato(), olhado({ ia: ['outro'], naPlaca: null }))).toMatchObject({ certo: false, diz: expect.stringContaining('ollama pull qwen3') as string });
    expect(ponto('IA', retrato(), olhado({ naPlaca: 0.42 }))).toMatchObject({ certo: false, diz: expect.stringContaining('só 42% do modelo') as string });
    expect(ponto('IA', retrato({ cerebro: 'anthropic' }, { provedores: [{ ...claude, temChave: false }] }))).toMatchObject({ certo: false, diz: expect.stringContaining('Falta a chave') as string });
    expect(ponto('IA', retrato({ cerebro: 'anthropic' }), olhado({ ia: { porque: 'A chave foi recusada.' }, naPlaca: null }))).toMatchObject({ certo: false, diz: 'Claude (API): A chave foi recusada.' });
  });
  it('sem gastar o plano nem falar com ninguém no modo sem censura, e sem dizer que testou', () => {
    expect(ponto('IA', retrato({ cerebro: 'claude-code' }), olhado({ ia: null, naPlaca: null }))).toMatchObject({ certo: true, diz: expect.stringContaining('Não pedi uma resposta de teste') as string });
    expect(ponto('IA', retrato(), olhado({ ia: null, naPlaca: null }))).toMatchObject({ certo: null, diz: expect.stringContaining('Não falei com ele agora') as string });
    expect(ponto('IA', retrato({ cerebro: 'comandos' }))).toMatchObject({ certo: null });
  });
  it('o que a pessoa desligou não é defeito', () => {
    const r = retrato({ voz: { falar: 'desligado', ouvir: 'desligado' }, pastasBusca: [], copias: { automatica: false } });
    const l = pontos(r, olhado({ git: false, github: false }), AGORA);
    expect(l.filter((p) => p.certo === false)).toEqual([]);
    expect(l.filter((p) => p.certo === null).map((p) => p.nome)).toEqual(['Minha voz', 'Microfone', 'Arquivos', 'Git', 'GitHub CLI', 'Backup']);
  });
  it('pasta que sumiu, conector parado, backup velho e disco cheio entram no que falta arrumar', () => {
    const r = retrato({}, { conectores: { n: { situacao: 'entrar' } }, copias: [{ nome: 'a', criadoEm: '2026-12-20T03:00:00Z' }] });
    r.config.conectores = [{ id: 'n', nome: 'Notion', ligado: true }] as never;
    const l = laudo(pontos(r, olhado({ sumidas: ['D:\\velha'], livre: 2.5 * GB }), AGORA));
    expect(l.fala).toBe('Achei 4 coisas para arrumar: Arquivos, Conector Notion, Backup, Disco. Como resolver cada uma está na tela.');
    expect(l.texto).toMatch(/^\*\*Para arrumar\*\*\n- Arquivos: Não achei mais esta pasta: D:\\velha\./);
    expect(l.texto).toContain('Só 2,5 GB livres');
  });
  it('entende quando é sobre ele, e só quando é', () => {
    for (const t of ['/diagnóstico', 'faz um diagnóstico do Menoli', 'confere se você está funcionando', 'vê se está tudo funcionando com você', 'você está funcionando direito?', 'faz um autodiagnóstico', 'o que falta configurar em você?']) expect([t, interpretar(t, AGORA)?.acao]).toEqual([t, 'diagnostico_menoli']);
    for (const t of ['tudo bem com você?', 'confere se está tudo funcionando', 'faz um diagnóstico do meu projeto', 'como está o meu PC?', 'o que está errado no meu código?']) expect([t, interpretar(t, AGORA)?.acao === 'diagnostico_menoli']).toEqual([t, false]);
    expect(pedidoDeQuadro('/diagnóstico')).toEqual({ quadro: 'diagnostico' });
  });
  it('no Ollama, conta quanto do modelo está na placa', async () => {
    const com = (models: object[]) => new ProvedorOllama({ url: 'http://127.0.0.1:1/v1', modelo: 'qwen3', buscar: async () => new Response(JSON.stringify({ models })) }).naPlaca(AbortSignal.timeout(1000));
    expect(await com([{ name: 'qwen3:latest', size: 10, size_vram: 4 }])).toBe(0.4);
    expect(await com([{ name: 'outro:latest', size: 10, size_vram: 4 }])).toBeNull();
  });
});
