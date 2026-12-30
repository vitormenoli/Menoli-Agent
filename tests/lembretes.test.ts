import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';

const pasta = mkdtempSync(join(tmpdir(), 'menoli-lembretes-'));
const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
let app: Aplicativo;
let porta: number;
beforeAll(async () => {
  mkdirSync(join(pasta, 'web'));
  app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [] });
  porta = await app.iniciar(0);
});
afterAll(async () => { await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const entrar = async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
  const chegou: DoServidor[] = [];
  ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
  await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
  ws.send(JSON.stringify({ tipo: 'entrar', token: 't' }));
  await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  return { ws, avisos: () => chegou.filter((m) => m.tipo === 'aviso').map((m) => JSON.stringify(m)) };
};

it('lembrete que vence sem nenhuma tela aberta espera a próxima e avisa uma vez só', async () => {
  deposito.mudar((d) => { d.lembretes.push({ id: 'l1', texto: 'beber água', quando: new Date(Date.now() - 10 * 60_000).toISOString(), avisado: false }); });
  await esperar(1300);
  expect(deposito.ler().lembretes[0]?.avisado).toBe(false);

  const primeira = await entrar();
  await vi.waitFor(() => expect(primeira.avisos()).toHaveLength(1), 3000);
  expect(primeira.avisos()[0]).toContain('Passou o horário deste lembrete: beber água');
  await esperar(1300);
  expect(primeira.avisos()).toHaveLength(1);
  primeira.ws.close();

  const segunda = await entrar();
  await esperar(1300);
  expect(segunda.avisos()).toHaveLength(0);
  segunda.ws.close();
}, 15_000);
