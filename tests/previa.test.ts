import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { daParaVer, enderecoLocal } from '../nucleo/previa';
import type { DoServidor } from '../nucleo/protocolo';
import { ferramentasDePrevia } from '../servidor/ferramentas/previa';
import { Lugares } from '../servidor/lugares';
import { comEspiao, ESPIAO, Previas } from '../servidor/previa';
import { PROVA, ProvaDePaginas } from '../servidor/provaDaPagina';

let pasta: string;
let casa: Server;
let porta: number;
let previas: Previas;
let mudou: ReturnType<typeof vi.fn<(id: string) => void>>;
beforeEach(async () => {
  pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-previa-')));
  mkdirSync(join(pasta, 'site', 'img'), { recursive: true });
  writeFileSync(join(pasta, 'fora.html'), 'segredo');
  writeFileSync(join(pasta, 'site', 'index.html'), '<!doctype html><html><head><title>Loja</title></head><body>oi</body></html>');
  writeFileSync(join(pasta, 'site', 'som.mp3'), '0123456789');
  writeFileSync(join(pasta, 'site', 'dados.csv'), 'a,b');
  writeFileSync(join(pasta, 'site', '.env'), 'CHAVE=1');
  writeFileSync(join(pasta, 'site', 'programa.exe'), 'x');
  writeFileSync(join(pasta, 'site', 'img', 'logo final.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  mudou = vi.fn<(id: string) => void>();
  previas = new Previas(mudou);
  casa = createServer((req, res) => void previas.servir(new URL(req.url!, 'http://x').pathname, req, res, porta).then((foi) => { if (!foi) res.writeHead(404).end(); }));
  await new Promise<void>((ok) => casa.listen(0, '127.0.0.1', ok));
  porta = (casa.address() as AddressInfo).port;
});
afterEach(async () => {
  previas.fecharTodas();
  await new Promise((ok) => { casa.close(ok); casa.closeAllConnections(); });
  await vi.waitFor(() => rm(pasta, { recursive: true, force: true }), 10_000);
});

/** Sem arrumar o caminho, como um programa mal-intencionado pediria. */
const pedir = (caminho: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; texto: string; cab: Record<string, unknown> }>((ok, erro) => {
  request({ host: '127.0.0.1', port: porta, path: caminho, headers, method }, (r) => { let texto = ''; r.setEncoding('utf8').on('data', (d) => { texto += d; }).on('end', () => ok({ status: r.statusCode!, texto, cab: r.headers })); }).on('error', erro).end();
});

describe('uma página do disco', () => {
  it('sai presa, com os arquivos ao lado dela', async () => {
    const p = await previas.abrir(join(pasta, 'site', 'index.html'));
    const r = await pedir(`/previa/${p.id}/index.html`);
    expect(r.status).toBe(200);
    expect(r.texto).toContain(`<head><script src="/previa/${p.id}/~espiao.js"></script><title>Loja`);
    const regra = String(r.cab['content-security-policy']);
    expect(regra).toMatch(/^sandbox allow-scripts allow-forms/);
    expect(regra).not.toContain('allow-same-origin');
    expect(regra).not.toMatch(/https:|wss:/);
    expect(regra).toContain(`frame-ancestors http://127.0.0.1:${porta} `);
    expect((await pedir(`/previa/${p.id}/img/logo%20final.svg`)).cab['content-type']).toBe('image/svg+xml');
    expect((await pedir(`/previa/${p.id}/~espiao.js`)).texto).toBe(ESPIAO);
    expect((await previas.abrir(join(pasta, 'site', 'index.html'))).id).toBe(p.id);
  });

  it('não entrega nada de fora da pasta, nem senha, nem programa', async () => {
    const p = await previas.abrir(join(pasta, 'site', 'index.html'));
    try { symlinkSync(join(pasta, 'fora.html'), join(pasta, 'site', 'atalho.html')); } catch { /* o Windows só deixa com permissão */ }
    for (const c of ['..%2ffora.html', '%2e%2e/fora.html', 'img/..%5c..%5cfora.html', 'atalho.html', '.env', '%2eenv', 'programa.exe', 'img', 'nada.html', '%00', '%E0%A4%A', 'C:%5cWindows%5cwin.ini', '//etc/passwd']) expect([c, (await pedir(`/previa/${p.id}/${c}`)).status]).toEqual([c, 404]);
    expect((await pedir(`/previa/${'a'.repeat(32)}/index.html`)).status).toBe(404);
    previas.fechar(p.id);
    expect((await pedir(`/previa/${p.id}/index.html`)).status).toBe(404);
  });

  it('só fala com a internet depois do clique, e aí não lê mais as tabelas da pasta', async () => {
    const p = await previas.abrir(join(pasta, 'site', 'index.html'));
    expect((await pedir(`/previa/${p.id}/dados.csv`)).status).toBe(200);
    expect(previas.internet(p.id, true)).toMatchObject({ internet: true });
    expect(String((await pedir(`/previa/${p.id}/index.html`)).cab['content-security-policy'])).toMatch(/connect-src [^;]*https: wss:/);
    expect((await pedir(`/previa/${p.id}/dados.csv`)).status).toBe(404);
    previas.internet(p.id, false);
    expect(String((await pedir(`/previa/${p.id}/index.html`)).cab['content-security-policy'])).not.toContain('https:');
  });

  it('entrega vídeo e áudio aos pedaços', async () => {
    const p = await previas.abrir(join(pasta, 'site', 'index.html'));
    const r = await pedir(`/previa/${p.id}/som.mp3`, { range: 'bytes=2-4' });
    expect([r.status, r.texto, r.cab['content-range']]).toEqual([206, '234', 'bytes 2-4/10']);
    expect((await pedir(`/previa/${p.id}/som.mp3`, { range: 'bytes=50-' })).status).toBe(416);
    expect(await pedir(`/previa/${p.id}/som.mp3`, {}, 'HEAD')).toMatchObject({ status: 200, texto: '' });
  });

  it('avisa quando um arquivo dela muda', async () => {
    const p = await previas.abrir(join(pasta, 'site', 'index.html'));
    await pedir(`/previa/${p.id}/index.html`);
    // No Mac, o aviso de pasta leva um instante para começar a valer.
    await vi.waitFor(() => { writeFileSync(join(pasta, 'site', 'index.html'), `novo ${Date.now()}`); expect(mudou).toHaveBeenCalledWith(p.id); }, { timeout: 10_000, interval: 400 });
  });

  it('põe o vigia antes de qualquer script, sem mudar o número das linhas', () => {
    expect(comEspiao('<!-- a -->\n<!DOCTYPE html>\n<p>', '/x.js')).toBe('<!-- a -->\n<!DOCTYPE html><script src="/x.js"></script>\n<p>');
    expect(comEspiao('<p>oi', '/x.js')).toBe('<script src="/x.js"></script><p>oi');
    expect(comEspiao('<html><header>a</header>', '/x.js')).toBe('<script src="/x.js"></script><html><header>a</header>');
  });
});

describe('o teste escondido', () => {
  const sinal = new AbortController().signal;
  it('a janela abre a página presa, conta o que viu, e depois ela some', async () => {
    const saiu: DoServidor[] = [], provas = new ProvaDePaginas({ previas, emitir: (m) => saiu.push(m), temTela: () => true }), vai = provas.provar('<html><head></head><body>oi</body></html>', sinal), { id } = saiu[0] as { id: string };
    const r = await pedir(`/previa/${id}/prova.html`), espiao = await pedir(`/previa/${id}/~espiao.js`);
    expect(r.texto).toBe(`<html><head><script src="/previa/${id}/~espiao.js"></script></head><body>oi</body></html>`);
    expect(String(r.cab['content-security-policy'])).toMatch(/^sandbox allow-scripts/);
    expect(String(r.cab['content-security-policy'])).not.toMatch(/allow-same-origin|https:/);
    expect(espiao.texto.endsWith(PROVA)).toBe(true);
    expect((await pedir(`/previa/${id}/index.html`)).status).toBe(404);
    provas.receber('outro', ['x']);
    provas.receber(id, ['parou\n\u0007aqui', 3, 'x'.repeat(900), 'c', 'd']);
    expect((await vai).map((x) => x.slice(0, 20))).toEqual(['parou aqui', 'x'.repeat(20), 'c']);
    expect((await pedir(`/previa/${id}/prova.html`)).status).toBe(404);
    expect(saiu.at(-1)).toEqual({ tipo: 'provar_pagina', id, acabou: true });
  });
  it('sem janela, ou sem resposta, não há defeito para contar', async () => {
    const saiu: DoServidor[] = [];
    expect(await new ProvaDePaginas({ previas, emitir: (m) => saiu.push(m), temTela: () => false }).provar('x', sinal)).toEqual([]);
    expect(saiu).toEqual([]);
    expect(await new ProvaDePaginas({ previas, emitir: (m) => saiu.push(m), temTela: () => true, prazoMs: 10 }).provar('x', sinal)).toEqual([]);
    const corte = new AbortController(), vai = new ProvaDePaginas({ previas, emitir: () => undefined, temTela: () => true }).provar('x', corte.signal);
    corte.abort();
    expect(await vai).toEqual([]);
  });
  it('o código do teste abre', () => { expect(() => new Function(PROVA)).not.toThrow(); });
});

describe('pedir para ver', () => {
  const vistos: DoServidor[] = [];
  let criados: string[] = [];
  const [mostrar, fechar] = [0, 1].map((i) => ({ get f() { return ferramentasDePrevia({ previas, lugares: new Lugares(join(pasta, 'dados'), [], false), criados: () => criados, emitir: (m) => vistos.push(m), minhas: () => [porta] })[i]!; } }));
  const contexto = (mais: Partial<Contexto> = {}): Contexto => { const deposito = new Deposito(); deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pastas', pastasBusca: [pasta] }); }); return { deposito, agora: () => new Date(), sinal: new AbortController().signal, ...mais } as Contexto; };
  beforeEach(() => { vistos.length = 0; criados = []; });

  it('acha pelo caminho, pela pasta, pela pasta de trabalho e pelo que ele criou', async () => {
    for (const [pagina, pastaDele] of [[join(pasta, 'site', 'index.html')], [join(pasta, 'site')], ['index.html', join(pasta, 'site')], ['', join(pasta, 'site')]] as Array<[string, string?]>) {
      vistos.length = 0;
      expect(await mostrar!.f.executar({ pagina }, contexto(pastaDele ? { pasta: pastaDele } : {}))).toMatchObject({ texto: 'Aqui está index.html.' });
      expect(vistos).toMatchObject([{ tipo: 'previa', abrir: true, previa: { nome: 'index.html', internet: false } }]);
    }
    criados = [join(pasta, 'site', 'dados.csv'), join(pasta, 'site', 'sumiu.html'), join(pasta, 'fora.html')];
    expect(await mostrar!.f.executar({}, contexto())).toMatchObject({ texto: 'Aqui está fora.html.' });
    // Quem disse o nome do arquivo não recebe outro.
    expect(await mostrar!.f.executar({ pagina: 'Fora.html' }, contexto())).toMatchObject({ texto: 'Aqui está fora.html.' });
    await expect(mostrar!.f.executar({ pagina: 'frete.html' }, contexto())).rejects.toThrow('Não achei a página "frete.html"');
  });

  it('recusa o que não é página, o que não é deste PC e ele mesmo', async () => {
    await expect(mostrar!.f.executar({ pagina: join(pasta, 'site', 'dados.csv') }, contexto())).rejects.toThrow('Só mostro páginas');
    for (const pagina of ['visitas-14.pdf, 9', 'visitas-14.pdf', 'C:\\notas\\ata.docx']) await expect(mostrar!.f.executar({ pagina }, contexto({ origem: 'ia' }))).rejects.toThrow('use ler_arquivo');
    await expect(mostrar!.f.executar({ pagina: 'notas.txt.html' }, contexto({ origem: 'ia' }))).rejects.toThrow('Não achei a página');
    await expect(mostrar!.f.executar({ pagina: 'https://exemplo.com' }, contexto())).rejects.toThrow('deste PC');
    await expect(mostrar!.f.executar({ pagina: `http://localhost:${porta}` }, contexto())).rejects.toThrow('próprio Menoli');
    await expect(mostrar!.f.executar({ pagina: 'localhost:9' }, contexto())).rejects.toThrow('Nada respondeu');
    await expect(mostrar!.f.executar({}, contexto())).rejects.toThrow('Ainda não criei');
    await expect(mostrar!.f.executar({}, contexto({ deLonge: true } as Partial<Contexto>))).rejects.toThrow('no PC');
    expect(vistos).toEqual([]);
  });

  it('mostra um servidor local, e pergunta se a IA inventou o endereço', async () => {
    const outro = createServer((_q, r) => r.end('oi'));
    await new Promise<void>((ok) => outro.listen(0, '127.0.0.1', ok));
    const endereco = `http://127.0.0.1:${(outro.address() as AddressInfo).port}/`;
    await mostrar!.f.executar({ pagina: endereco }, contexto());
    outro.close();
    expect(vistos).toMatchObject([{ previa: { endereco, caminho: '' } }]);
    const quando = { ia: true, externo: false, conversa: 0, pedido: 'mostra localhost:3000/loja', vistos: new Set<string>() };
    const exige = (pagina: string) => mostrar!.f.exige!({ pagina }, contexto().deposito.ler().config, quando);
    expect([exige('http://localhost:3000'), exige('localhost:3000/loja'), exige('index.html')]).toEqual([null, null, null]);
    expect(exige('http://localhost:3000/apagar?tudo=1')).toContain('não disse');
  });

  it('entende os pedidos sem IA', () => {
    expect(daParaVer('a.HTML') && daParaVer('b.svg') && !daParaVer('c.png')).toBe(true);
    expect([enderecoLocal('localhost:5173'), enderecoLocal('http://127.0.0.1:80/a'), enderecoLocal('http://localhost.golpe.com'), enderecoLocal('http://localhost:80@golpe.com'), enderecoLocal('https://a.com')]).toEqual(['http://localhost:5173/', 'http://127.0.0.1/a', null, null, null]);
    for (const [t, args] of [['mostra a prévia do Loja.html', { pagina: 'Loja.html' }], ['abre a prévia da página C:\\Site\\Index.html', { pagina: 'C:\\Site\\Index.html' }], ['mostra a prévia', {}], ['deixa eu ver o site aqui', {}], ['mostra essa página aqui', {}], ['quero ver a prévia do site', {}]] as const) expect([t, interpretar(t, new Date())]).toEqual([t, { acao: 'mostrar_previa', args }]);
    for (const t of ['fecha a prévia', 'tira a prévia da página']) expect([t, interpretar(t, new Date())]).toEqual([t, { acao: 'fechar_previa', args: {} }]);
    for (const t of ['mostra a prévia da câmera', 'fecha o site', 'mostra a página 2']) expect([t, interpretar(t, new Date())?.acao]).not.toEqual([t, expect.stringMatching(/_previa$/)]);
    fechar!.f.executar({}, contexto());
    expect(vistos).toEqual([{ tipo: 'previa_fim' }]);
  });
});
