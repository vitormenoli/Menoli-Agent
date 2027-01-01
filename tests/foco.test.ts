import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { anotar } from '../nucleo/cadernos';
import { dadosVazios } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import type { Args } from '../nucleo/esquema';
import { conferirFechamento, contarFechamento, fechar } from '../nucleo/fechamento';
import { ferramentasDeFoco } from '../nucleo/ferramentas/foco';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { CuidarDoFoco, desvio, focoDoDisco, focoParaTela, interpretarFoco, minutosDitos } from '../nucleo/foco';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { VigiaDoFoco } from '../servidor/foco';

// Sexta-feira, 1 de janeiro de 2027, 10h.
const AGORA = new Date(2027, 0, 1, 10, 0);
const args = (t: string, atual = false) => interpretarFoco(t, AGORA, atual)?.args ?? null;

describe('o que a pessoa fala', () => {
  it.each([
    ['modo foco', {}], ['liga o modo foco', {}], ['foco', {}], ['quero um pomodoro', {}],
    ['foco por 50 minutos', { minutos: 50 }], ['modo foco por 1h30', { minutos: 90 }], ['foco por uma hora e meia', { minutos: 90 }], ['pomodoro de 25 minutos', { minutos: 25 }],
    ['modo foco até as 15h', { minutos: 300 }], ['me deixa focar até meio-dia', { minutos: 120 }],
    ['foco no roteiro por 1 hora', { minutos: 60, assunto: 'roteiro' }], ['modo foco por 40 minutos para editar o vídeo', { minutos: 40, assunto: 'editar o vídeo' }],
    ['foco sem youtube nem discord', { longe_de: 'youtube, discord' }], ['modo foco por 30 minutos sem abrir o Instagram', { minutos: 30, longe_de: 'Instagram' }],
    ['vou focar no roteiro por meia hora', { minutos: 30, assunto: 'roteiro' }], ['me deixa concentrar agora', {}],
  ])('%s', (t, sim) => expect(args(t)).toEqual({ fazer: 'comecar', ...sim }));
  it.each([
    'quero focar em vídeos de IA', 'o foco da câmera está ruim', 'foco de incêndio no parque', 'qual o foco do projeto', 'foco no cliente é importante?', 'vou focar mais na academia', 'modo foco até as 9h do ano que vem por favor me avisa', 'foco por 20 horas',
  ])('conversa: %s', (t) => expect(args(t)).toBeNull());
  it.each([['sai do foco', 'parar'], ['acabei o foco', 'parar'], ['desliga o modo foco', 'parar'], ['quanto falta', 'ver'], ['quanto tempo falta pro foco acabar', 'ver']])('em foco: %s', (t, fazer) => expect(args(t, true)).toEqual({ fazer }));
  it('"quanto falta" e "mais 15 minutos" só valem com o foco ligado', () => {
    expect(args('mais 15 minutos', true)).toEqual({ fazer: 'mais', minutos: 15 });
    for (const t of ['mais 15 minutos', 'quanto falta']) expect(args(t)).toBeNull();
    expect(args('mais 15 minutos de receita de bolo', true)).toBeNull();
  });
  it('quanto focou vem do caderno, e sem caderno não inventa', () => {
    const d = new Deposito(dadosVazios());
    expect(interpretarFoco('quanto eu foquei essa semana', AGORA, false, [])).toBeNull();
    anotar(d, 'Foco', { dia: '2027-01-01', valor: 50, oQue: '' }, { unidade: 'min', conta: 'soma' });
    expect(interpretarFoco('quanto eu foquei essa semana', AGORA, false, d.ler().cadernos)).toEqual({ acao: 'caderno', args: { caderno: 'Foco', fazer: 'ver', quando: 'essa semana' } });
  });
  it('uma hora que já passou não vira foco', () => expect(minutosDitos('até as 2', new Date(2027, 0, 1, 23, 0))).not.toBe(0));
});

function montar() {
  let agora = AGORA;
  const deposito = new Deposito(dadosVazios()), saiu: DoServidor[] = [];
  const foco = new CuidarDoFoco({ deposito, emitir: (m) => saiu.push(m), mudou: () => undefined, veJanelas: true, agora: () => agora });
  const [f] = ferramentasDeFoco({ deposito, foco });
  const usar = async (a: Args) => f!.executar(a, { deposito, agora: () => agora, sinal: new AbortController().signal, origem: 'comando', pedido: '', conversa: 1 } as unknown as Contexto);
  return { deposito, foco, saiu, usar, passar: (min: number) => { agora = new Date(+agora + min * 60_000); }, avisos: () => saiu.flatMap((m) => (m.tipo === 'aviso' ? [[m.titulo, m.texto, m.falar] as const] : [])) };
}

describe('o tempo de foco', () => {
  it('acaba sozinho, anota no caderno e conta o que esperou', async () => {
    const c = montar();
    expect((await c.usar({ fazer: 'comecar', minutos: 50, assunto: 'roteiro', longe_de: 'YouTube, Discord' })).texto).toBe('Foco até 10h50: roteiro. Meus avisos esperam até lá. Lembretes, compromissos e rotinas continuam. Se você abrir YouTube ou Discord, eu chamo de volta.');
    c.foco.guardar('Página: o preço caiu');
    c.passar(49); c.foco.tique();
    expect(c.saiu).toHaveLength(0);
    c.passar(1); c.foco.tique(); c.foco.tique();
    expect(c.avisos()).toEqual([['Foco', 'Foco encerrado: 50 minutos, em roteiro.', true], ['Enquanto você focava', 'Página: o preço caiu', true]]);
    expect(c.deposito.ler().cadernos[0]).toMatchObject({ nome: 'Foco', unidade: 'min', conta: 'soma' });
    expect(c.deposito.ler().cadernos[0]!.anotacoes).toMatchObject([{ valor: 50, oQue: 'roteiro' }]);
    await c.usar({ fazer: 'comecar', minutos: 30 });
    c.passar(30); c.foco.tique();
    expect(c.avisos().at(-1)![1]).toBe('Foco encerrado: 30 minutos. Hoje já são 1h20.');
  });
  it('sair antes conta só o que passou, e um engano não conta', async () => {
    const c = montar();
    await c.usar({ fazer: 'comecar' });
    c.passar(2);
    expect((await c.usar({ fazer: 'parar' })).texto).toBe('Foco encerrado: 2 minutos.');
    expect(c.deposito.ler().cadernos).toHaveLength(0);
    expect((await c.usar({ fazer: 'parar' })).texto).toBe('Você não está em foco agora.');
  });
  it('mudar no meio continua de onde estava; mais tempo soma', async () => {
    const c = montar();
    await c.usar({ fazer: 'comecar', minutos: 30, assunto: 'roteiro', longe_de: 'YouTube' });
    c.passar(10);
    await c.usar({ fazer: 'comecar', minutos: 60 });
    expect(c.foco.atual).toMatchObject({ desde: AGORA.toISOString(), assunto: 'roteiro', evitar: ['YouTube'] });
    expect((await c.usar({ fazer: 'mais', minutos: 15 })).texto).toBe('Foco até 11h25.');
    expect((await c.usar({ fazer: 'ver' })).texto).toBe('Faltam 1h15, até 11h25: roteiro.');
    await expect(c.usar({ fazer: 'mais', minutos: 480 })).rejects.toThrow('8 horas');
  });
  it('com o app fechado na hora do fim, não conta o tempo nem fala, e ainda entrega os avisos', async () => {
    const c = montar();
    await c.usar({ fazer: 'comecar', minutos: 30 });
    c.foco.guardar('Ronda: duas novidades');
    c.passar(300); c.foco.tique();
    expect(c.avisos()).toEqual([['Enquanto você focava', 'Ronda: duas novidades', false]]);
    expect(c.deposito.ler().cadernos).toHaveLength(0);
    expect(c.foco.atual).toBeNull();
  });
  it('o fechamento do dia conta o tempo em foco, e só o desse dia', async () => {
    const c = montar();
    anotar(c.deposito, 'Foco', { dia: '2026-12-31', valor: 90, oQue: '' }, { unidade: 'min', conta: 'soma' });
    await c.usar({ fazer: 'comecar', minutos: 50 });
    c.passar(50); c.foco.tique();
    const f = fechar('dia', c.deposito.ler(), new Date(2027, 0, 1, 18, 0));
    expect(f.foco).toBe(50);
    expect(contarFechamento(f, new Date(2027, 0, 1, 18, 0)).fala).toContain('Você ficou 50 minutos em foco.');
    expect(conferirFechamento(JSON.parse(JSON.stringify(f)))?.foco).toBe(50);
    expect(fechar('semana', c.deposito.ler(), new Date(2027, 0, 1, 18, 0)).foco).toBe(140);
  });
  it('o arquivo mexido à mão não derruba', () => {
    for (const v of [null, 3, {}, { desde: 'x', ate: 'y' }, { desde: '2027-01-01T12:00:00.000Z', ate: '2027-01-01T11:00:00.000Z' }]) expect(focoDoDisco(v)).toBeNull();
    expect(focoDoDisco({ desde: '2027-01-01T10:00:00.000Z', ate: '2027-01-01T11:00:00.000Z', evitar: ['a', 4], guardados: 'x' })).toEqual({ desde: '2027-01-01T10:00:00.000Z', ate: '2027-01-01T11:00:00.000Z', assunto: '', evitar: ['a'], guardados: [] });
    expect(focoParaTela(null)).toEqual({});
  });
});

describe('ficar longe de', () => {
  it.each([
    ['chrome', 'Receita de bolo - YouTube - Google Chrome', 'YouTube'], ['Discord', '#geral', 'Discord'],
    ['chrome', 'YouTube Studio - Google Chrome', null], ['Code', 'youtube.ts - projeto', 'YouTube'], ['notepad', 'discordia.txt', null],
  ])('%s, %s', (programa, titulo, sim) => expect(desvio({ programa, titulo }, ['YouTube', 'Discord'])).toBe(sim));
  it('passar por ali não chama; ficar chama, com intervalo, e no máximo três vezes', async () => {
    const c = montar(), yt = { programa: 'chrome', titulo: 'YouTube' };
    await c.usar({ fazer: 'comecar', minutos: 120, assunto: 'roteiro', longe_de: 'YouTube' });
    c.foco.naFrente(yt); c.foco.naFrente({ programa: 'Code', titulo: 'x' }); c.foco.naFrente(yt);
    expect(c.saiu).toHaveLength(0);
    c.foco.naFrente(yt); c.foco.naFrente(yt);
    expect(c.saiu).toEqual([{ tipo: 'aviso', titulo: 'Foco', texto: 'Você pediu para ficar longe de YouTube até 12h. Volta para: roteiro.', falar: true, tom: 'info', urgente: true }]);
    for (let i = 0; i < 6; i++) { c.passar(6); c.foco.naFrente(yt); }
    expect(c.saiu).toHaveLength(3);
  });
  it('só olha enquanto precisa, e fecha quando o foco acaba', async () => {
    const c = montar(), abertos: Array<EventEmitter & { stdout: PassThrough; kill: () => void; morto: boolean }> = [];
    const vigia = new VigiaDoFoco(c.foco, () => { const p = Object.assign(new EventEmitter(), { stdout: new PassThrough(), morto: false, kill() { p.morto = true; } }); abertos.push(p); return p as unknown as ChildProcess; });
    await c.usar({ fazer: 'comecar', minutos: 30 }); vigia.conferir();
    expect(abertos).toHaveLength(0);
    await c.usar({ fazer: 'comecar', minutos: 30, longe_de: 'YouTube' }); vigia.conferir(); vigia.conferir();
    expect(abertos).toHaveLength(1);
    const b = (t: string) => Buffer.from(t).toString('base64');
    abertos[0]!.stdout.write(`${b('chrome')}\t${b('Vídeo - YouTube')}\n${b('chrome')}\t${b('Vídeo - YouTube')}\n`);
    await vi.waitFor(() => expect(c.saiu).toHaveLength(1));
    expect(JSON.stringify(c.deposito.ler())).not.toContain('Vídeo');
    await c.usar({ fazer: 'parar' }); vigia.conferir();
    expect(abertos[0]!.morto).toBe(true);
  });
});

describe('no aplicativo', () => {
  let app: Aplicativo | null = null, ws: WebSocket | null = null, pasta = '';
  afterEach(async () => { ws?.close(); await app?.fechar(); if (pasta) rmSync(pasta, { recursive: true, force: true }); });
  it('segura o aviso da rotina, deixa passar o lembrete e entrega ao sair', async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-foco-'));
    mkdirSync(join(pasta, 'web'));
    writeFileSync(join(pasta, 'web', 'index.html'), 'oi');
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config.cerebro = 'comandos'; d.config.primeiraVez = false; });
    app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [] });
    const porta = await app.iniciar(0), chegou: DoServidor[] = [];
    let retrato: Partial<Retrato> = {};
    const c = ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    c.on('message', (m) => { const r = JSON.parse(String(m)) as DoServidor & { retrato?: Retrato }; if (r.retrato) retrato = r.retrato; chegou.push(r); });
    await new Promise((ok) => c.on('open', ok));
    const mandar = (m: DoCliente): void => c.send(JSON.stringify(m));
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(retrato.versao).toBe('0'));
    mandar({ tipo: 'falar', id: 'a', texto: 'foco no roteiro por 50 minutos' });
    await vi.waitFor(() => expect(retrato.foco).toMatchObject({ assunto: 'roteiro', avisos: 0 }));
    const titulos = () => chegou.flatMap((m) => (m.tipo === 'aviso' ? [m.titulo] : []));
    (app as unknown as { emitir(m: DoServidor): void }).emitir({ tipo: 'aviso', titulo: 'De olho na página', texto: 'O preço caiu.', falar: true, tom: 'ok' });
    deposito.mudar((d) => { d.lembretes.push({ id: 'l', texto: 'beber água', quando: new Date(Date.now() - 1000).toISOString(), avisado: false }); });
    await vi.waitFor(() => expect(titulos()).toContain('Lembrete'));
    expect(titulos()).not.toContain('De olho na página');
    expect(retrato.foco).toMatchObject({ avisos: 1 });
    mandar({ tipo: 'falar', id: 'b', texto: 'sai do foco' });
    await vi.waitFor(() => expect(chegou.find((m) => m.tipo === 'resposta' && m.id === 'b')).toMatchObject({ texto: expect.stringContaining('De olho na página: O preço caiu.') as string }));
    await vi.waitFor(() => expect(retrato.foco).toBeUndefined());
  });
});
