import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { Conversas } from '../nucleo/conversas';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { ConversasNaPasta } from '../servidor/conversas';

const TEXTO = 'me mostra as notícias de tecnologia do Brasil';
const pasta = mkdtempSync(join(tmpdir(), 'menoli-repete-'));
let app: Aplicativo, ws: WebSocket, retrato: Partial<Retrato> = {}, jogando = true;
const avisos: string[] = [];
const mandar = (m: DoCliente): void => ws.send(JSON.stringify(m));

beforeAll(async () => {
  mkdirSync(join(pasta, 'web'));
  writeFileSync(join(pasta, 'web', 'index.html'), 'oi');
  const antes = new Conversas(new ConversasNaPasta(join(pasta, 'conversas')), () => true);
  const falar = (voce: string, dias: number, h: number): void => { const quando = new Date(); quando.setDate(quando.getDate() - dias); quando.setHours(h, dias * 4, 0, 0); antes.nova(); antes.anotar({ voce, assistente: 'ok', quando } as Parameters<Conversas['anotar']>[0]); };
  for (const d of [1, 2, 3]) { falar(TEXTO, d, 9); falar('apaga os arquivos da pasta de testes', d, 15); }
  await antes.assentar();
  const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  deposito.mudar((d) => { d.config.cerebro = 'lmstudio'; d.config.primeiraVez = false; });
  app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], jogoAberto: () => jogando, olharRepeteMs: 50 });
  const porta = await app.iniciar(0);
  ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
  ws.on('message', (m) => { const r = JSON.parse(String(m)) as DoServidor & { retrato?: Retrato; dados?: Partial<Retrato> }; if (r.retrato) retrato = r.retrato; if (r.tipo === 'aviso') avisos.push(r.titulo); });
  await new Promise((ok) => ws.on('open', ok));
  mandar({ tipo: 'entrar', token: 't' });
});
afterAll(async () => { ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });

it('com um jogo aberto espera; depois sugere só o que é seguro, e o clique cria a rotina', async () => {
  await vi.waitFor(() => expect(retrato.versao).toBe('0'));
  await new Promise((r) => setTimeout(r, 300));
  expect(retrato.repetido).toBeUndefined();
  jogando = false;
  await vi.waitFor(() => expect(retrato.repetido?.texto).toBe(TEXTO), { timeout: 5000 });
  // Um código que não é o da tela não cria nada.
  mandar({ tipo: 'repetido', codigo: 'outro', criar: true });
  mandar({ tipo: 'repetido', codigo: retrato.repetido!.codigo, criar: true });
  await vi.waitFor(() => expect(retrato.rotinas).toHaveLength(1), { timeout: 5000 });
  expect(retrato.rotinas![0]).toMatchObject({ nome: 'Me mostra as notícias de tecnologia', passos: [TEXTO], ligada: true });
  expect(retrato.repetido).toBeUndefined();
  await vi.waitFor(() => expect(avisos).toContain('Rotina criada'));
});
