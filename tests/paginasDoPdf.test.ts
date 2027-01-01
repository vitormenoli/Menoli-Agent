import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares } from '../servidor/lugares';

type Abrir = Extract<DoServidor, { tipo: 'abrir_midia' }>;

describe('arrumar as páginas na janela', () => {
  const casa = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }, chegou: DoServidor[] = [];
  let base = '', docs = '', porta = 0, app: Aplicativo, ws: WebSocket, deposito: DepositoEmArquivo, vez = 0;
  const mandar = (m: DoCliente): void => ws.send(JSON.stringify(m));
  const postar = async (onde: string, body: string, mais: Record<string, string> = {}): Promise<{ status: number; v: { texto?: string; caminho?: string; erro?: string } }> => {
    const r = await fetch(`http://127.0.0.1:${porta}${onde}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: `http://127.0.0.1:${porta}`, ...mais }, body });
    return { status: r.status, v: await r.json().catch(() => ({})) as object };
  };
  const pedidos = (): Abrir[] => chegou.filter((m): m is Abrir => m.tipo === 'abrir_midia');
  /** Pede pela conversa e espera a janela receber o arquivo. */
  const abrir = async (nome: string): Promise<Abrir> => {
    const antes = pedidos().length, id = `p${++vez}`;
    mandar({ tipo: 'falar', id, texto: `mostra as páginas do ${nome}` });
    await vi.waitFor(() => expect(pedidos().length).toBe(antes + 1), 5000);
    const m = pedidos().at(-1)!;
    expect((await postar(`/api/midia/${m.id}/andou`, '1')).status).toBe(200);
    await vi.waitFor(() => expect(chegou.find((x) => x.tipo === 'resposta' && x.id === id)).toMatchObject({ texto: expect.stringContaining(`Abri as páginas de **${nome}**`) }), 5000);
    return m;
  };
  beforeAll(async () => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'paginas-'))); docs = join(base, 'Documents');
    for (const p of ['web/assets', 'Documents']) mkdirSync(join(base, p), { recursive: true });
    for (const a of ['index.html', 'assets/pdf.worker.min-Ab_1-x.mjs', 'assets/pdf-Ab.js']) writeFileSync(join(base, 'web', a), '1');
    for (const nome of ['contrato.pdf', 'outro.pdf']) { const d = await PDFDocument.create(); for (let i = 1; i <= 4; i++) d.addPage([100 + i, 100]); d.getPage(1).setRotation(degrees(90)); writeFileSync(join(docs, nome), await d.save()); }
    Object.assign(process.env, { HOME: base, USERPROFILE: base });
    deposito = new DepositoEmArquivo(join(base, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { primeiraVez: false, cerebro: 'comandos', acessoArquivos: 'pc' }); });
    app = new Aplicativo({ deposito, cofre: new Cofre(join(base, 'chaves')), pc: new PcDeVerdade(), lugares: new Lugares(base, [], false), pastaDados: base, pastasPlugins: [], pastaWeb: join(base, 'web'), token: 't', versao: '9.9.9', programas: async () => '' } as never);
    porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
    await new Promise<void>((ok, nao) => { ws.on('open', ok); ws.on('error', nao); });
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  });
  afterAll(async () => { ws.close(); await app.fechar(); for (const [k, v] of Object.entries(casa)) if (v === undefined) delete process.env[k]; else process.env[k] = v; await vi.waitFor(() => { rmSync(base, { recursive: true, force: true }); }); });

  it('salva em outro arquivo, mais de uma vez, e só a pasta da pessoa sabe o caminho', async () => {
    const m = await abrir('contrato.pdf'), original = readFileSync(join(docs, 'contrato.pdf'));
    expect(m).toMatchObject({ arrumar: 'contrato.pdf' });
    expect(JSON.stringify(m)).not.toContain(base.replaceAll('\\', '\\\\'));
    const pedaco = await fetch(`http://127.0.0.1:${porta}/midia/${m.id}`, { headers: { range: 'bytes=0-4' } });
    expect([pedaco.status, pedaco.headers.get('content-type'), await pedaco.text()]).toEqual([206, 'application/pdf', '%PDF-']);
    const r = await postar(`/api/midia/${m.id}/salvar`, '3, 2@90, 1');
    expect(r).toMatchObject({ status: 200, v: { caminho: join(docs, 'contrato (arrumado).pdf'), texto: expect.stringContaining('3 páginas') } });
    expect((await PDFDocument.load(readFileSync(r.v.caminho!))).getPages().map((p) => [p.getWidth(), p.getRotation().angle])).toEqual([[103, 0], [102, 180], [101, 0]]);
    expect((await postar(`/api/midia/${m.id}/salvar`, '1')).v.caminho).toBe(join(docs, 'contrato (página 1).pdf'));
    expect(readFileSync(join(docs, 'contrato.pdf'))).toEqual(original);
    // A janela fechou: o endereço não vale mais.
    await postar(`/api/midia/${m.id}`, JSON.stringify({ duracao: 0, largura: 0, altura: 0, de: 0, ate: 0, imagens: [], falas: [], semSom: '' }));
    await vi.waitFor(async () => expect((await postar(`/api/midia/${m.id}/salvar`, '2')).status).toBe(404));
  });

  it('sem a chave, com uma lista estranha ou com a ação bloqueada, nada é criado', async () => {
    const m = await abrir('outro.pdf'), onde = `/api/midia/${m.id}/salvar`, havia = readdirSync(docs);
    expect((await postar(onde, '1', { authorization: 'Bearer errado' })).status).toBe(401);
    expect((await postar(onde, '1', { origin: 'https://mau.example' })).status).toBe(403);
    expect((await postar(`/api/midia/${'a'.repeat(32)}/salvar`, '1')).status).toBe(404);
    for (const lista of ['9', '1; contrato.pdf', '../1', '']) {
      const avisos = chegou.length;
      expect((await postar(onde, lista)).v, lista).toEqual({});
      await vi.waitFor(() => expect(chegou.slice(avisos)).toContainEqual(expect.objectContaining({ tipo: 'aviso', tom: 'erro' })));
    }
    deposito.mudar((d) => { d.config.niveis = { ...d.config.niveis, mexer_pdf: 'bloqueada' }; });
    expect((await postar(onde, '1')).v).toEqual({});
    deposito.mudar((d) => { d.config.niveis = {}; });
    expect(readdirSync(docs)).toEqual(havia);
  });

  it('o arquivo que mudou depois de aberto não é salvo no lugar errado', async () => {
    const m = await abrir('outro.pdf'), havia = readdirSync(docs);
    utimesSync(join(docs, 'outro.pdf'), new Date(0), new Date(1000));
    expect(await postar(`/api/midia/${m.id}/salvar`, '1')).toMatchObject({ v: { erro: expect.stringContaining('mudou depois que você abriu') } });
    // Abrir outro fecha o de antes.
    const novo = await abrir('contrato.pdf');
    expect(chegou).toContainEqual({ tipo: 'soltar_midia', id: m.id });
    expect((await postar(`/api/midia/${m.id}/salvar`, '1')).status).toBe(404);
    expect((await postar(`/api/midia/${novo.id}/salvar`, '1-4')).v).toEqual({});
    expect(readdirSync(docs)).toEqual(havia);
  });

  it('WebAssembly só no código que desenha o PDF', async () => {
    const pedir = async (onde: string): Promise<[string, string]> => { const r = await fetch(`http://127.0.0.1:${porta}${onde}`); return [r.headers.get('content-security-policy')!, r.headers.get('content-type')!]; };
    const [csp, tipo] = await pedir('/assets/pdf.worker.min-Ab_1-x.mjs');
    expect([csp.includes("'wasm-unsafe-eval'"), tipo]).toEqual([true, 'text/javascript; charset=utf-8']);
    for (const outro of ['/', '/assets/pdf-Ab.js', '/assets/pdf.worker.min-Ab_1-x.mjs?x=1']) expect((await pedir(outro))[0], outro).not.toContain('wasm');
  });
});
