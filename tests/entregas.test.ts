import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { abrirPeca, pecas } from '../nucleo/documentos/zip';
import { conferirEntregas, MAX_ENTREGAS, somarEntregas } from '../nucleo/entregas';
import type { Rastro } from '../nucleo/lembrancas';
import { Entregas, nomeLimpo } from '../servidor/entregas';
import { Lugares } from '../servidor/lugares';
import { comOsLugares, type NaBarra } from '../src/tela/Anexos';

const casa = realpathSync.native(mkdtempSync(join(tmpdir(), 'entregas-'))), livre = join(casa, 'trabalho'), recebidos = join(livre, 'Recebidos');
let agora = 1_000_000, s: Server, onde = '';
const entregas = new Entregas({ lugares: new Lugares(casa, [], false), acesso: () => ({ acessoArquivos: 'pastas', pastasBusca: [livre] }), recebidos, agora: () => agora });

beforeAll(async () => {
  mkdirSync(join(livre, 'site', 'node_modules', 'x'), { recursive: true });
  mkdirSync(join(livre, 'site', 'img'));
  writeFileSync(join(livre, 'site', 'index.html'), '<h1>Olá</h1>'.repeat(500));
  writeFileSync(join(livre, 'site', 'img', 'ação.txt'), 'acentos');
  writeFileSync(join(livre, 'site', 'vazio.txt'), '');
  writeFileSync(join(livre, 'site', '.env'), 'CHAVE=1');
  writeFileSync(join(livre, 'site', 'node_modules', 'x', 'a.js'), '1');
  writeFileSync(join(livre, "relatório d'água.txt"), '0123456789');
  writeFileSync(join(casa, 'fora.txt'), 'não sai');
  if (process.platform !== 'win32') symlinkSync(join(casa, 'fora.txt'), join(livre, 'site', 'atalho.txt'));
  s = createServer((q, r) => {
    const id = /^\/baixar\/(.+)$/.exec(q.url!)?.[1];
    void (id ? entregas.servir(id, q, r, {}).then((foi) => { if (!foi) r.writeHead(404).end(); }) : entregas.receber(decodeURIComponent(String(q.headers['x-nome'])), q).then((v) => r.end(JSON.stringify(v)), (e: Error) => r.writeHead(502).end(e.message)));
  });
  await new Promise<void>((ok) => { s.listen(0, '127.0.0.1', ok); });
  onde = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
});
afterAll(async () => { s.closeAllConnections(); await new Promise((ok) => { s.close(ok); }); rmSync(casa, { recursive: true, force: true }); });

describe('baixar do servidor', () => {
  it('um arquivo vem inteiro ou em pedaços, com o nome certo', async () => {
    const e = await entregas.preparar(join(livre, "relatório d'água.txt"));
    expect(e).toMatchObject({ nome: "relatório d'água.txt", tamanho: 10 });
    const r = await fetch(`${onde}/baixar/${e.id}`);
    expect(r.headers.get('content-disposition')).toBe("attachment; filename=\"relat_rio d__gua.txt\"; filename*=UTF-8''relat%C3%B3rio%20d%27%C3%A1gua.txt");
    expect(r.headers.get('content-type')).toBe('application/octet-stream');
    expect(await r.text()).toBe('0123456789');
    const parte = await fetch(`${onde}/baixar/${e.id}`, { headers: { range: 'bytes=3-5' } });
    expect([parte.status, parte.headers.get('content-range'), await parte.text()]).toEqual([206, 'bytes 3-5/10', '345']);
    expect((await fetch(`${onde}/baixar/${e.id}`, { headers: { range: 'bytes=99-' } })).status).toBe(416);
  });
  it('uma pasta vem em um zip que abre, sem node_modules, sem senha e sem atalho', async () => {
    const e = await entregas.preparar(join(livre, 'site'));
    expect(e.nome).toBe('site.zip');
    const b = new Uint8Array(await (await fetch(`${onde}/baixar/${e.id}`)).arrayBuffer());
    const dentro = pecas(b);
    expect(dentro.map((p) => p.nome)).toEqual(['site/img/ação.txt', 'site/index.html', 'site/vazio.txt']);
    const ler = (n: number): string => new TextDecoder().decode(abrirPeca(dentro[n]!));
    expect([ler(0), ler(1), ler(2)]).toEqual(['acentos', '<h1>Olá</h1>'.repeat(500), '']);
    if (process.platform === 'linux') {
      const zip = join(casa, 'x.zip');
      writeFileSync(zip, b);
      expect(execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))', zip], { encoding: 'utf8' }).trim()).toBe('None 3');
    }
  });
  it('não entrega o que está fora das pastas, guarda senha ou sumiu', async () => {
    await expect(entregas.preparar(join(casa, 'fora.txt'))).rejects.toThrow('fora das pastas');
    await expect(entregas.preparar(join(livre, 'site', '.env'))).rejects.toThrow('senha ou chave');
    await expect(entregas.preparar(join(livre, 'nada.txt'))).rejects.toThrow('não está mais aqui');
    if (process.platform !== 'win32') await expect(entregas.preparar(join(livre, 'site', 'atalho.txt'))).rejects.toThrow('fora das pastas');
  });
  it('o link vence em quinze minutos, e um inventado não abre nada', async () => {
    const e = await entregas.preparar(join(livre, "relatório d'água.txt"));
    agora += 16 * 60_000;
    expect((await fetch(`${onde}/baixar/${e.id}`)).status).toBe(404);
    expect((await fetch(`${onde}/baixar/${'a'.repeat(32)}`)).status).toBe(404);
  });
});

describe('mandar para o servidor', () => {
  const mandar = async (nome: string, corpo: string): Promise<{ caminho: string; nome: string; tamanho: number }> => (await fetch(onde, { method: 'POST', headers: { 'x-nome': encodeURIComponent(nome) }, body: corpo })).json() as never;
  it('guarda inteiro, sem passar por cima de outro com o mesmo nome', async () => {
    expect(await mandar('planilha.csv', 'a,b')).toMatchObject({ caminho: join(recebidos, 'planilha.csv'), tamanho: 3 });
    expect(await mandar('planilha.csv', 'c,d')).toMatchObject({ nome: 'planilha (2).csv' });
    expect(readFileSync(join(recebidos, 'planilha.csv'), 'utf8')).toBe('a,b');
    expect(readdirSync(recebidos).sort()).toEqual(['planilha (2).csv', 'planilha.csv']);
  });
  it('o nome não leva para outra pasta nem esconde o arquivo', async () => {
    expect((await mandar('../../.bashrc', 'x')).caminho).toBe(join(recebidos, 'bashrc'));
    expect(['..', '', 'C:\\x\\foto?.png', 'a\u202egnp.exe', `${'n'.repeat(300)}.pdf`].map(nomeLimpo)).toEqual(['arquivo', 'arquivo', 'foto.png', 'agnp.exe', `${'n'.repeat(120)}.pdf`]);
  });
});

describe('os botões de baixar', () => {
  const r = (fez: Rastro['fez'], caminho: string, de?: string): Rastro => ({ fez, caminho, ...(de ? { de } : {}) });
  it('seguem o arquivo que muda de lugar e somem com o que foi apagado', () => {
    const um = somarEntregas([], [r('criou', '/t/a.txt'), r('criou', '/t/p/b.txt'), r('criou', '/t/.env'), { fez: 'criou', caminho: '/t/p', pasta: true }]);
    expect(um).toEqual([{ caminho: '/t/a.txt', nome: 'a.txt' }, { caminho: '/t/p/b.txt', nome: 'b.txt' }]);
    expect(somarEntregas(um, [r('moveu', '/t/c.txt', '/t/a.txt')]).map((x) => x.nome)).toEqual(['b.txt', 'c.txt']);
    expect(somarEntregas(um, [r('apagou', '/t/p')]).map((x) => x.nome)).toEqual(['a.txt']);
    expect(somarEntregas(um, [r('editou', '/t/a.txt')]).map((x) => x.nome)).toEqual(['b.txt', 'a.txt']);
    expect(somarEntregas([], Array.from({ length: 30 }, (_, i) => r('criou', `/t/${i}`)))).toHaveLength(MAX_ENTREGAS);
  });
  it('do disco só volta o que tem cara de entrega', () => {
    expect(conferirEntregas([{ caminho: '/t/a', nome: 'outro' }, null, { nome: 'x' }, { caminho: '/t/p', pasta: true }])).toEqual([{ caminho: '/t/a', nome: 'a' }, { caminho: '/t/p', nome: 'p', pasta: true }]);
    expect(conferirEntregas('x')).toEqual([]);
  });
  it('o que foi mandado chega com o lugar, em um texto só', () => {
    const item = (nome: string, mais: Partial<NaBarra>): NaBarra => ({ id: nome, nome, especie: 'outro', passo: '', corte: new AbortController(), pronto: { nome, mini: '', imagens: [] }, ...mais });
    const [a, b, c] = comOsLugares([item('a.zip', { onde: '/t/Recebidos/a.zip' }), item('b.csv', { onde: '/t/Recebidos/b.csv' }), item('c.zip', { erro: 'não deu' })]);
    expect(a!.texto).toBe('Os arquivos que eu mandei estão guardados aqui no servidor:\n- a.zip: /t/Recebidos/a.zip\n- b.csv: /t/Recebidos/b.csv');
    expect([b!.texto, c]).toEqual([undefined, undefined]);
  });
});
