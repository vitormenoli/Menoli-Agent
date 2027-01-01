import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { ferramentasDeLimites } from '../nucleo/ferramentas/limites';
import { interpretar } from '../nucleo/intencoes';
import { daBolinha, doCodex, doEventoDoClaude, dosCabecalhos, doUsoDoClaude, falarLimites, haQuanto, interpretarLimites, lerMudancaDosLimites, LIMITES, Limites, quandoFalado, textoDoAviso, type Limite } from '../nucleo/limites';
import { lerEstadoMini } from '../nucleo/mini';
import { ProvedorCompativel } from '../nucleo/provedores/compativel';
import { LimitesDoPc, perguntarAoClaude, perguntarAoCodex } from '../servidor/limites';
import { lerEvento } from '../servidor/provedores/agentes';

const AGORA = +new Date(2026, 11, 31, 1, 10);
const em = (dia: number, h: number, m = 0) => +new Date(2026, 11, dia, h, m);
const limite = (usado: number, extra: Partial<Limite> = {}): Limite => ({ provedor: 'claude-code', janela: 'sessao', usado, renovaEm: AGORA + 3_600_000, vistoEm: AGORA, ...extra });

// Os três formatos abaixo foram vistos no Claude Code 2.1.358 e no Codex 0.180.
const EVENTO = { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 1798697400, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 0.16, resetsAt: 1798697400, status: 'allowed' }, seven_day: { utilization: 0.55, resetsAt: 1798707600, status: 'allowed' } } } };
const USO = 'You are currently using your subscription to power your Claude Code usage\n\nCurrent session: 18% used · 3h 2m of 5h · resets Dec 31, 3:10am (America/Sao_Paulo)\nCurrent week (all models): 56% used · day 7 of 7 · resets Dec 31, 6am (America/Sao_Paulo)\nCurrent week (Fable): 0% used · resets Dec 31, 6am (America/Sao_Paulo)\n\nLast 24h · 1783 requests\n  99%  Start fresh';
const CODEX = { rateLimits: { limitId: 'codex', primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1798708244 }, secondary: { usedPercent: 11, windowDurationMins: 10080, resetsAt: 1799200477 }, planType: 'plus' } };

describe('o que cada um informa', () => {
  it('lê o evento do Claude Code, também pela leitura normal da conversa', () => {
    const certo = [{ provedor: 'claude-code', janela: 'sessao', usado: 0.16, renovaEm: 1798697400000, vistoEm: AGORA }, { provedor: 'claude-code', janela: 'semana', usado: 0.55, renovaEm: 1798707600000, vistoEm: AGORA }];
    expect(doEventoDoClaude(EVENTO, AGORA)).toEqual(certo);
    expect(lerEvento('claude-code', JSON.stringify(EVENTO))?.limites).toHaveLength(2);
    for (const x of [null, {}, { type: 'rate_limit_event' }, { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 'x' } } } }]) expect(doEventoDoClaude(x, AGORA)).toEqual([]);
  });

  it('lê o /usage e joga fora os hábitos e o limite de um modelo só', () => {
    expect(doUsoDoClaude(USO, AGORA)).toEqual([
      { provedor: 'claude-code', janela: 'sessao', usado: 0.18, renovaEm: em(31, 3, 10), vistoEm: AGORA },
      { provedor: 'claude-code', janela: 'semana', usado: 0.56, renovaEm: em(31, 6), vistoEm: AGORA },
    ]);
    expect(doUsoDoClaude('Current session: 5% used · resets 12:30am', AGORA)[0]!.renovaEm).toBe(+new Date(2027, 0, 1, 0, 30));
    expect(doUsoDoClaude('Current session: 5% used · resets Jan 2, 3pm', AGORA)[0]!.renovaEm).toBe(+new Date(2027, 0, 2, 15));
    expect(doUsoDoClaude('Current session: 5% used', AGORA)).toEqual([{ provedor: 'claude-code', janela: 'sessao', usado: 0.05, vistoEm: AGORA }]);
    expect(doUsoDoClaude('Unknown command: /usage', AGORA)).toEqual([]);
  });

  it('lê o Codex pelo tamanho da janela', () => {
    expect(doCodex(CODEX, AGORA)).toEqual([{ provedor: 'codex', janela: 'sessao', usado: 0, renovaEm: 1798708244000, vistoEm: AGORA }, { provedor: 'codex', janela: 'semana', usado: 0.11, renovaEm: 1799200477000, vistoEm: AGORA }]);
    expect(doCodex({ rateLimits: { primary: { usedPercent: 40, windowDurationMins: 60 }, secondary: null } }, AGORA)).toEqual([{ provedor: 'codex', janela: 'outra', usado: 0.4, vistoEm: AGORA }]);
    expect(doCodex(undefined, AGORA)).toEqual([]);
  });

  it('lê os cabeçalhos, e só diz a janela de quem documenta', () => {
    const de = (o: Record<string, string>) => (n: string) => o[n] ?? null;
    const comuns = { 'x-ratelimit-limit-requests': '1000', 'x-ratelimit-remaining-requests': '250', 'x-ratelimit-reset-requests': '2m59.56s', 'x-ratelimit-limit-tokens': '6000', 'x-ratelimit-remaining-tokens': '6000', 'x-ratelimit-reset-tokens': '120ms' };
    expect(dosCabecalhos('groq', de(comuns), AGORA)).toEqual([{ provedor: 'groq', janela: 'dia', medida: 'pedidos', usado: 0.75, renovaEm: AGORA + 179_560, vistoEm: AGORA }, { provedor: 'groq', janela: 'minuto', medida: 'tokens', usado: 0, renovaEm: AGORA + 120, vistoEm: AGORA }]);
    expect(dosCabecalhos('openai', de(comuns), AGORA).map((l) => l.janela)).toEqual(['outra', 'outra']);
    expect(dosCabecalhos('anthropic', de({ 'anthropic-ratelimit-tokens-limit': '100', 'anthropic-ratelimit-tokens-remaining': '10', 'anthropic-ratelimit-tokens-reset': '2026-12-31T04:11:00Z' }), AGORA)).toEqual([{ provedor: 'anthropic', janela: 'minuto', medida: 'tokens', usado: 0.9, renovaEm: Date.UTC(2026, 11, 31, 4, 11), vistoEm: AGORA }]);
    expect(dosCabecalhos('openrouter', de({ 'X-RateLimit-Limit': '1' }), AGORA)).toEqual([]);
    expect(dosCabecalhos('openrouter', de({ 'x-ratelimit-limit': '50', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798707600000' }), AGORA)).toEqual([{ provedor: 'openrouter', janela: 'outra', usado: 1, renovaEm: 1798707600000, vistoEm: AGORA }]);
    for (const estranho of ['0', '-1', 'abc', '']) expect(dosCabecalhos('groq', de({ ...comuns, 'x-ratelimit-limit-requests': estranho, 'x-ratelimit-limit-tokens': estranho }), AGORA)).toEqual([]);
  });

  it('a API compatível conta os cabeçalhos também quando recusa por limite', async () => {
    const vistos: Array<string | null> = [];
    const ia = new ProvedorCompativel({ id: 'groq', url: 'https://exemplo.test', modelo: 'm', aoResponder: (ler) => vistos.push(ler('x-ratelimit-limit-requests')), buscar: async () => new Response('{}', { status: 429, headers: { 'x-ratelimit-limit-requests': '30' } }) });
    await expect(ia.listarModelos(AbortSignal.timeout(1000))).rejects.toMatchObject({ codigo: 'limite' });
    expect(vistos).toEqual(['30']);
  });
});

describe('guardar e avisar', () => {
  it('avisa uma vez ao passar de 80% e uma ao passar de 95%, e de novo só na próxima janela', () => {
    const l = new Limites();
    const niveis = (x: Limite) => l.anotar([x]).map((a) => a.nivel);
    expect(niveis(limite(0.79))).toEqual([]);
    expect(niveis(limite(0.81))).toEqual(['alto']);
    expect(niveis(limite(0.8))).toEqual([]);
    expect(niveis(limite(0.79))).toEqual([]);
    expect(niveis(limite(0.9, { renovaEm: AGORA + 3_660_000 }))).toEqual([]);
    expect(niveis(limite(0.96))).toEqual(['fim']);
    expect(niveis(limite(1))).toEqual([]);
    expect(niveis(limite(0.85, { renovaEm: AGORA + 5 * 3_600_000, vistoEm: AGORA + 3_700_000 }))).toEqual(['alto']);
    expect(l.lista()).toHaveLength(1);
  });

  it('pula direto para o aviso de 95%, e não avisa do limite por minuto', () => {
    const l = new Limites();
    expect(l.anotar([limite(0.97)]).map((a) => a.nivel)).toEqual(['fim']);
    expect(l.anotar([limite(1, { provedor: 'groq', janela: 'minuto', medida: 'tokens' })])).toEqual([]);
  });

  it('abre o que guardou sem repetir o aviso, e ignora arquivo estragado', () => {
    const a = new Limites();
    a.anotar([limite(0.85)]);
    const b = new Limites();
    b.abrir(a.paraGuardar(), () => true);
    expect(b.lista()).toEqual(a.lista());
    expect(b.anotar([limite(0.86)])).toEqual([]);
    const c = new Limites();
    c.abrir('{estragado', () => true);
    c.abrir('[1, null, {"l":{"provedor":"claude-code","janela":"ano","usado":1,"vistoEm":1}}, {"l":{"provedor":"outro","janela":"dia","usado":1,"vistoEm":1}}]', (id) => id !== 'outro');
    expect(c.lista()).toEqual([]);
  });
});

/** Um programa de mentira, que responde a cada linha que recebe. */
function programa(responder: (linha: string) => object[]) {
  const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: undefined, exitCode: null });
  const chamado: string[][] = [];
  p.stdin.on('data', (d: Buffer) => { for (const l of String(d).split('\n').filter(Boolean)) for (const r of responder(l)) p.stdout.write(`${JSON.stringify(r)}\n`); });
  return { chamado, abrir: ((_: string, args: string[]) => { chamado.push(args); return p as unknown as ChildProcess; }) };
}

describe('perguntar aos programas', () => {
  it('pede o /usage ao Claude Code sem ferramentas, e percebe se gastou', async () => {
    const certo = programa((l) => (l === '/usage' ? [{ type: 'system' }, { type: 'result', result: USO, num_turns: 0, usage: { output_tokens: 0 } }] : []));
    const r = await perguntarAoClaude('claude', certo.abrir);
    expect(r.gastou).toBe(false);
    expect(r.limites.map((x) => x.usado)).toEqual([0.18, 0.56]);
    expect(certo.chamado[0]).toEqual(expect.arrayContaining(['--tools=', '--no-session-persistence']));
    expect((await perguntarAoClaude('claude', programa(() => [{ type: 'result', result: 'Oi!', num_turns: 1, usage: { output_tokens: 3 } }]).abrir)).gastou).toBe(true);
  });

  it('pergunta ao Codex sem abrir conversa', async () => {
    const pedidos: string[] = [];
    const p = programa((l) => { const m = JSON.parse(l) as { id?: number; method: string }; pedidos.push(m.method); return m.id === 1 ? [{ id: 1, result: {} }] : m.id === 2 ? [{ method: 'outra/coisa' }, { id: 2, result: CODEX }] : []; });
    expect((await perguntarAoCodex('codex', p.abrir)).map((x) => x.usado)).toEqual([0, 0.11]);
    expect(pedidos).toEqual(['initialize', 'initialized', 'account/rateLimits/read']);
    expect(await perguntarAoCodex('codex', programa(() => [{ id: 1, error: { message: 'sem login' } }]).abrir)).toEqual([]);
  });

  it('não pergunta duas vezes seguidas, para de vez se gastou uso, e guarda só os números', async () => {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    try {
      const arquivo = join(mkdtempSync(join(tmpdir(), 'limites-')), 'limites.json');
      let gastou = false;
      const claude = vi.fn(async () => ({ limites: [limite(0.9)], gastou }));
      const avisar = vi.fn();
      const pc = new LimitesDoPc({ arquivo, conhecidos: () => true, programa: () => 'claude', mudou: () => undefined, avisar, claude });
      await pc.abrir();
      await Promise.all([pc.olhar(['claude-code', 'openai']), pc.olhar(['claude-code'])]);
      await pc.olhar(['claude-code']);
      expect(claude).toHaveBeenCalledTimes(1);
      expect(avisar).toHaveBeenCalledTimes(1);
      gastou = true;
      vi.setSystemTime(AGORA + 60_000); await pc.olhar(['claude-code']);
      vi.setSystemTime(AGORA + 120_000); await pc.olhar(['claude-code']);
      expect(claude).toHaveBeenCalledTimes(2);
      pc.guardar();
      expect(JSON.parse(readFileSync(arquivo, 'utf8'))).toEqual([{ l: limite(0.9), avisado: 1 }]);
      writeFileSync(arquivo, 'lixo');
      const outro = new LimitesDoPc({ arquivo, conhecidos: () => true, programa: () => null, mudou: () => undefined, avisar });
      await outro.abrir(); await outro.olhar(['codex', 'claude-code']);
      expect(outro.lista()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
});

describe('na tela e na voz', () => {
  const lista = [limite(0.18, { renovaEm: em(31, 3, 10) }), limite(0.56, { janela: 'semana', renovaEm: em(31, 6) }), limite(0.75, { provedor: 'groq', janela: 'dia', medida: 'pedidos', vistoEm: AGORA - 1 })];

  it('a bolinha é da IA em uso ou, sem número dela, de quem tem sessão e semana', () => {
    expect(daBolinha(lista, 'claude-code')).toEqual({ provedor: 'claude-code', sessao: lista[0], semana: lista[1] });
    expect(daBolinha(lista, 'ollama')?.provedor).toBe('claude-code');
    expect(daBolinha(lista, 'groq')).toEqual({ provedor: 'groq', sessao: lista[2], semana: null });
    expect(daBolinha([lista[2]!], 'ollama')).toBeNull();
    expect(daBolinha([], 'claude-code')).toBeNull();
  });

  it('fala quanto resta e quando renova, e não repete número vencido', () => {
    expect(falarLimites(lista, 'claude-code', 'Claude Code', AGORA)).toBe('Claude Code: restam 82% da sessão de 5 horas, que renova às 3:10; restam 44% da semana, que renova às 6:00.');
    expect(falarLimites(lista, 'groq', 'Groq', AGORA)).toBe('Groq: restam 25% do limite de pedidos por dia, que renova às 2:10.');
    expect(falarLimites(lista, 'claude-code', 'Claude Code', em(31, 4))).toBe('Claude Code: o limite da sessão de 5 horas já renovou, e eu ainda não tenho o número novo; restam 44% da semana, que renova às 6:00. Vi isso há 2 h.');
    expect(falarLimites(lista, 'xai', 'xAI', AGORA)).toBeNull();
    expect(textoDoAviso({ limite: limite(0.81, { renovaEm: em(31, 3, 10) }), nivel: 'alto' }, 'Claude Code', AGORA)).toBe('Você já usou 81% da sessão de 5 horas do Claude Code. Renova às 3:10.');
    expect([haQuanto(AGORA, AGORA), haQuanto(AGORA - 300_000, AGORA), haQuanto(AGORA - 50 * 3_600_000, AGORA)]).toEqual(['agora', 'há 5 min', 'há 2 dias']);
    expect(quandoFalado(AGORA + 40_000, AGORA)).toBe('em 40 s');
    expect(quandoFalado(+new Date(2027, 0, 1, 6), AGORA)).toBe('amanhã às 6:00');
  });

  it('entende as frases, e não confunde com outros limites', () => {
    for (const f of ['quanto falta do meu limite?', 'Quanto ainda resta do meu limite do Claude Code?', 'qual é o meu limite?', 'como está o meu limite da semana', 'quanto eu já usei do meu limite hoje?']) expect(interpretar(f, new Date(AGORA)), f).toEqual({ acao: 'ver_limites', args: {} });
    expect(interpretarLimites('mostra os limites de todas as IAs')).toEqual({ acao: 'ver_limites', args: { todos: true } });
    const valor = (f: string) => { const p = interpretarLimites(f); return p?.acao === 'ajustar' ? p.args.valor : null; };
    for (const f of ['mostra meus limites', 'liga a bolinha dos limites', 'mostra os meus limites na tela']) expect(valor(f), f).toBe('mostrar');
    for (const f of ['esconde os limites', 'tira a bolinha do limite', 'esconde os limites da tela']) expect(valor(f), f).toBe('esconder');
    for (const [f, canto] of [['limites no canto de cima', 'cima-direita'], ['coloca os limites no canto esquerdo', 'baixo-esquerda'], ['limites em cima na esquerda', 'cima-esquerda']] as const) expect(lerMudancaDosLimites(valor(f) ?? '', LIMITES)?.m, f).toEqual({ mostrar: true, canto });
    for (const f of ['qual o limite do meu cartão?', 'qual o limite de velocidade na estrada', 'limite de caracteres do título do YouTube', 'quanto falta para o limite do prazo', 'mostra os limites do Brasil', 'esconde a barra']) expect(interpretarLimites(f), f).toBeNull();
    expect(lerMudancaDosLimites('banana', LIMITES)).toBeNull();
  });

  it('a configuração só aceita canto conhecido, e a janelinha só recebe número certo', () => {
    expect(configPadrao().limites).toEqual({ mostrar: true, canto: 'baixo-direita' });
    expect(juntarConfig(configPadrao(), { limites: { mostrar: false, canto: 'meio' } }).limites).toEqual({ mostrar: false, canto: 'baixo-direita' });
    expect(lerEstadoMini({ limites: { nome: 'Claude Code', sessao: 0.2, semana: 7 } }).limites).toEqual({ nome: 'Claude Code', sessao: 0.2, semana: null });
    expect(lerEstadoMini({ limites: 'x' }).limites).toBeNull();
  });

  it('a ferramenta pergunta antes de responder e admite quem não informa', async () => {
    const olhar = vi.fn(async () => undefined);
    const [f] = ferramentasDeLimites({ lista: () => lista, olhar, cerebro: () => 'claude-code', prontas: () => [{ id: 'claude-code', nome: 'Claude Code' }, { id: 'gemini', nome: 'Google Gemini' }], gasto: () => { throw new Error('não pediu'); }, verPrecos: async () => undefined });
    const c = { agora: () => new Date(AGORA) } as Parameters<NonNullable<typeof f>['executar']>[1];
    expect((await f!.executar({}, c)).texto).toMatch(/^Claude Code: restam 82%/);
    expect(olhar).toHaveBeenLastCalledWith(['claude-code']);
    expect((await f!.executar({ todos: true }, c)).texto.split('\n')[1]).toBe('Google Gemini: não informa.');
    expect(olhar).toHaveBeenLastCalledWith(['claude-code', 'gemini']);
    // Programa que demora não segura a resposta quando já há um número recente.
    olhar.mockImplementationOnce(() => new Promise(() => undefined));
    expect((await f!.executar({}, c)).texto).toMatch(/82%/);
  });
});
