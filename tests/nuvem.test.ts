import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares } from '../servidor/lugares';

class PcFalso extends PcDeVerdade {
  override async abrirEndereco() { /* não abre nada */ }
  override async estado() { return { cpu: 1, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
}

const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'nuvem-'))), trabalho = join(pasta, 'trabalho');
let app: Aplicativo, porta = 0, ia: Server, soltar: Array<() => void> = [];
const pedidos: Array<{ messages: Array<{ role: string; content: string }>; tools?: Array<{ function: { name: string } }> }> = [];
/** Quem fala por ela segura a resposta até o teste deixar. */
let fala: (m: { role: string; content: string }) => { segura?: true; content: string; tool_calls?: unknown[] } = () => ({ content: 'certo' });

beforeAll(async () => {
  mkdirSync(join(pasta, 'web')); mkdirSync(trabalho);
  writeFileSync(join(pasta, 'web', 'index.html'), 'oi');
  ia = createServer((q, s) => {
    let corpo = '';
    q.on('data', (x) => { corpo += x; }).on('end', () => {
      if (q.url !== '/api/chat') return void s.end(JSON.stringify({ models: [{ name: 'falso' }], capabilities: ['tools', 'completion'] }));
      const p = JSON.parse(corpo) as (typeof pedidos)[number];
      pedidos.push(p);
      const { segura, ...m } = fala(p.messages.at(-1)!);
      const manda = () => { s.end(`${JSON.stringify({ model: 'falso', message: { role: 'assistant', ...m }, done: true, done_reason: 'stop' })}\n`); };
      if (segura) soltar.push(manda); else manda();
    });
  });
  await new Promise<void>((ok) => { ia.listen(0, '127.0.0.1', ok); });
  const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { primeiraVez: false, pastasBusca: [trabalho], cerebro: 'ollama', provedores: { ollama: { modelo: 'falso', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}` } } }); });
  app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), pc: new PcFalso(), lugares: new Lugares(pasta, [], false), pastaDados: pasta, pastasPlugins: [], pastaWeb: join(pasta, 'web'), token: 't', versao: '9.9.9', nuvem: true });
  porta = await app.iniciar(0);
});
afterAll(async () => { await app.fechar(); ia.closeAllConnections(); ia.close(); rmSync(pasta, { recursive: true, force: true }); });

const entrar = async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
  const chegou: DoServidor[] = [];
  ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
  await new Promise<void>((ok, nao) => { ws.on('open', ok); ws.on('error', nao); });
  const mandar = (m: DoCliente) => { ws.send(JSON.stringify(m)); };
  mandar({ tipo: 'entrar', token: 't' });
  await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  return { chegou, mandar, sair: () => new Promise<void>((ok) => { ws.on('close', () => ok()); ws.close(); }), de: <T extends DoServidor['tipo']>(t: T) => chegou.filter((m): m is Extract<DoServidor, { tipo: T }> => m.tipo === t) };
};
const esperar = (f: () => void) => vi.waitFor(f, 15_000);

describe('o Menoli em um servidor', () => {
  it('a tela sabe onde ele está, e as ferramentas de PC não vão para a IA', async () => {
    const c = await entrar();
    expect(c.de('retrato')[0]!.retrato.nuvem).toBe(true);
    c.mandar({ tipo: 'falar', id: 'a', texto: 'me conta uma coisa qualquer sobre arquivos e programas' });
    await esperar(() => expect(c.de('resposta').some((m) => m.id === 'a')).toBe(true));
    const nomes = pedidos.at(-1)!.tools!.map((t) => t.function.name);
    expect(nomes).toContain('criar_arquivo');
    for (const n of ['abrir_programa', 'clicar', 'ver_tela', 'usar_navegador', 'mexer_janela']) expect(nomes).not.toContain(n);
    await c.sair();
  });

  it('fechar a página não para o trabalho, e quem volta vê o resultado com o botão de baixar', async () => {
    const arquivo = join(trabalho, 'lista.txt');
    fala = (m) => (m.role === 'tool' ? { content: 'Prontinho, criei a lista.' } : { segura: true, content: '', tool_calls: [{ function: { name: 'criar_arquivo', arguments: { caminho: arquivo, conteudo: 'pão e leite' } } }] });
    const c = await entrar();
    c.mandar({ tipo: 'nova_conversa' });
    c.mandar({ tipo: 'falar', id: 'b', texto: 'escreve um arquivo com a minha lista de compras' });
    await esperar(() => expect(soltar).toHaveLength(1));
    await c.sair();
    soltar.splice(0).forEach((f) => f());
    // Ninguém está olhando, e mesmo assim ele chega até a pergunta. A primeira criação pede um sim.
    const volta = await entrar();
    await esperar(() => expect(volta.de('confirmacao').length + volta.de('resposta').length).toBeGreaterThan(0));
    const cartao = volta.de('confirmacao')[0]?.pedido;
    if (cartao) volta.mandar({ tipo: 'confirmar', id: cartao.id, aceita: true });
    await esperar(() => expect(volta.de('resposta').some((m) => m.texto.includes('Prontinho'))).toBe(true));
    expect(readFileSync(arquivo, 'utf8')).toContain('pão e leite');
    expect(volta.de('entregas').at(-1)!.entregas).toEqual([{ caminho: arquivo, nome: 'lista.txt' }]);
    await volta.sair();
    const depois = await entrar();
    await esperar(() => expect(depois.de('conversa_aberta').at(-1)?.falas.at(-1)).toMatchObject({ de: 'assistente', entregas: [{ caminho: arquivo, nome: 'lista.txt' }] }));
    const r = await fetch(`http://127.0.0.1:${porta}/api/baixar`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}` }, body: JSON.stringify({ caminho: arquivo }) });
    const { id } = await r.json() as { id: string };
    expect(await (await fetch(`http://127.0.0.1:${porta}/baixar/${id}`)).text()).toContain('pão e leite');
    await depois.sair();
  });

  it('o aviso que saiu sem ninguém olhando espera a pessoa voltar, uma vez só', async () => {
    (app as unknown as { emitir(m: DoServidor): void }).emitir({ tipo: 'aviso', titulo: 'Lembrete', texto: 'Ligar para a dentista', falar: true, tom: 'info' });
    const c = await entrar();
    await esperar(() => expect(c.de('aviso')).toMatchObject([{ texto: 'Ligar para a dentista', falar: false }]));
    await c.sair();
    const outra = await entrar();
    await new Promise((ok) => { setTimeout(ok, 150); });
    expect(outra.de('aviso')).toEqual([]);
    await outra.sair();
  });

  it('entende "como está o servidor", e diz que a tela da pessoa fica no aplicativo do PC', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'd', texto: 'como está o servidor?' });
    await esperar(() => expect(c.de('resposta').some((m) => m.id === 'd')).toBe(true));
    expect(c.de('resposta').find((m) => m.id === 'd')!.texto).toMatch(/processador|memória/i);
    await c.sair();
  });

  it('guarda o que a pessoa manda sem pedir nada para a IA', async () => {
    const antes = pedidos.length;
    const r = await fetch(`http://127.0.0.1:${porta}/api/receber`, { method: 'POST', headers: { authorization: 'Bearer errado', origin: `http://127.0.0.1:${porta}`, 'x-nome': 'a.txt' }, body: 'x' });
    expect(r.status).toBe(401);
    expect(pedidos).toHaveLength(antes);
    expect(existsSync(join(pasta, 'a.txt'))).toBe(false);
  });
});
