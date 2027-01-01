import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { ProvedorOllama } from '../nucleo/provedores/ollama';

interface Pedido { model: string; messages: Array<{ role: string; content: string }>; tools: unknown[]; options: { num_predict?: number } }
let servidor: Server;
let pedidos: Pedido[];
let cortados: number;
let prontos: string[];
let prender: boolean;
let deposito: Deposito;
let menoli: Assistente;

const acao = (nome: string): Ferramenta => ({ nome, titulo: nome, descricao: `${nome} `.repeat(30), grupo: 'dia', nivel: 'livre', parametros: esquema(), executar: async () => ({ texto: 'ok' }) });
/** As leituras adiantadas, sem os pedidos de verdade. */
const lidos = (): Pedido[] => pedidos.filter((p) => p.options.num_predict);
const ate = async (certo: () => boolean) => { for (let i = 0; i < 200 && !certo(); i++) await new Promise((r) => setTimeout(r, 10)); expect(certo()).toBe(true); };

beforeEach(async () => {
  pedidos = []; cortados = 0; prontos = ['m:latest']; prender = false;
  servidor = createServer(async (q, r) => {
    let b = '';
    for await (const c of q) b += c;
    if (q.url === '/api/ps') return void r.end(JSON.stringify({ models: prontos.map((name) => ({ name })) }));
    const p = JSON.parse(b) as Pedido;
    pedidos.push(p);
    r.writeHead(200, { 'content-type': 'application/x-ndjson' });
    if (!p.messages.length) { await new Promise((ok) => setTimeout(ok, 80)); return void r.end('{"done":true}'); }
    if (prender && p.options.num_predict) { r.on('close', () => { cortados++; }); r.write('\n'); return; }
    r.end(`${JSON.stringify({ message: { content: 'Oi.' }, done: true })}\n`);
  });
  await new Promise<void>((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/v1`;
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
  menoli = new Assistente({
    deposito, registro: new Registro([...Array.from({ length: 80 }, (_, i) => acao(`coisa_${i}`)), acao('regar_plantas')]), nomeProvedor: (id) => id, emitir: () => undefined,
    provedor: async () => new ProvedorOllama({ url, modelo: 'm' }),
  });
});
afterEach(async () => { servidor.closeAllConnections(); await new Promise((ok) => { servidor.close(ok); }); });

it('a IA do PC já lê o mesmo começo que o pedido vai ter, sem ver o que está sendo escrito', async () => {
  await menoli.adiantar('rega as minhas plantas');
  await menoli.falar('1', 'rega as minhas plantas do quintal');
  const [antes, depois] = pedidos as [Pedido, Pedido];
  expect(antes.options.num_predict).toBe(1);
  expect(depois.options).not.toHaveProperty('num_predict');
  expect(antes.tools).toEqual(depois.tools);
  expect(JSON.stringify(antes.tools)).toContain('regar_plantas');
  expect(antes.messages[0]).toEqual(depois.messages[0]);
  expect(JSON.stringify(antes.messages)).not.toContain('quintal');
  expect(antes.messages.slice(1)).toEqual([{ role: 'user', content: '.' }]);
});

it('a mesma lista não é lida duas vezes, e a última palavra não muda a lista à toa', async () => {
  await menoli.adiantar('rega as minhas plantas');
  await menoli.adiantar('rega as minhas plantas e a coisa');
  expect(lidos()).toHaveLength(1);
  await menoli.falar('1', 'rega as minhas plantas e a coisa');
  expect(pedidos.at(-1)!.tools).toEqual(lidos()[0]!.tools);
});

it('apagou e escreveu outra coisa: a lista começa de novo', async () => {
  await menoli.adiantar('rega as minhas plantas');
  await menoli.falar('1', 'escreve um poema bonito');
  expect(JSON.stringify(pedidos.at(-1)!.tools.slice(1))).not.toContain('regar_plantas');
});

it('com poucas letras só carrega o modelo, e lê depois o texto mais novo', async () => {
  prontos = [];
  const primeira = menoli.adiantar('re');
  await ate(() => pedidos.length === 1);
  void menoli.adiantar('rega as minhas');
  void menoli.adiantar('rega as minhas plantas');
  await primeira;
  expect(pedidos[0]!.messages).toEqual([]);
  expect(lidos()).toHaveLength(1);
  expect(JSON.stringify(lidos()[0]!.tools)).toContain('regar_plantas');
  prontos = ['m:latest'];
  menoli.novaConversa();
  await menoli.adiantar('es');
  expect(pedidos).toHaveLength(2);
});

it('no meio da conversa só adianta se o modelo saiu da placa, para não perder a conversa já lida', async () => {
  await menoli.falar('1', 'escreve um poema');
  await menoli.adiantar('rega as minhas plantas');
  expect(pedidos).toHaveLength(1);
  prontos = [];
  await menoli.adiantar('rega as minhas plantas');
  expect(lidos()).toHaveLength(1);
});

it('o pedido de verdade corta a leitura que ainda roda', async () => {
  prender = true;
  void menoli.adiantar('rega as minhas plantas');
  await ate(() => pedidos.length === 1);
  await menoli.falar('1', 'rega as minhas plantas e a coisa');
  await ate(() => cortados === 1);
  expect(pedidos).toHaveLength(2);
  expect(pedidos[1]!.tools).toEqual(pedidos[0]!.tools);
});

it('com outra IA, não adianta nada', async () => {
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'openai' }); });
  await menoli.adiantar('rega as plantas');
  expect(pedidos).toHaveLength(0);
});
