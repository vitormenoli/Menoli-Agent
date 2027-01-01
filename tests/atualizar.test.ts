import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comoAtualiza, ehAtualizacao, instalador } from '../app/atualizar';
import { lerLancamento, type VersaoNova } from '../nucleo/versao';
import { Atualizador } from '../servidor/atualizar';

const ARQUIVO = Buffer.alloc(300_000, 'menoli');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const versao = (v = '0.5.0', o: Partial<VersaoNova> = {}): VersaoNova => ({ versao: v, pagina: 'p', baixar: `https://github.com/vitormenoli/Menoli-Agent/releases/download/v${v}/Menoli-Windows.exe`, conferir: { tamanho: ARQUIVO.length, sha256: sha(ARQUIVO) }, novidades: [], ...o });

let pasta: string, servidor: Server, base: string;
let responder: (r: ServerResponse) => void;
beforeEach(async () => {
  pasta = join(mkdtempSync(join(tmpdir(), 'menoli-versao-')), 'atualizacao');
  responder = (r) => r.end(ARQUIVO);
  servidor = createServer((_q, r) => responder(r));
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterEach(() => { servidor.closeAllConnections(); servidor.close(); });

const montar = (o: Partial<ConstructorParameters<typeof Atualizador>[0]> = {}) => {
  const terminou = vi.fn(), pedidos: string[] = [];
  const a = new Atualizador({ pasta, atual: '0.4.0', jeito: 'reabre', buscar: (url, signal) => { pedidos.push(url); return fetch(url.replace('https://github.com', base), { signal }); }, confiavel: () => true, mudou: () => undefined, terminou, ...o });
  return { a, terminou, pedidos, passo: (v = versao()) => a.com(v).passo };
};

describe('baixar a versão nova', () => {
  it('baixa, confere e fica pronta', async () => {
    const x = montar();
    expect(x.passo()).toEqual({ fase: 'pode' });
    expect(x.a.baixar(versao())).toBe(true);
    expect(x.passo()).toMatchObject({ fase: 'baixando' });
    await vi.waitFor(() => expect(x.passo()).toEqual({ fase: 'pronta' }));
    expect(x.terminou).toHaveBeenCalledWith('0.5.0');
    const caminho = await x.a.paraInstalar(versao());
    expect(caminho).toBe(join(pasta, '0.5.0-Menoli-Windows.exe'));
    expect(readFileSync(caminho!).equals(ARQUIVO)).toBe(true);
    expect(readdirSync(pasta)).toEqual(['0.5.0-Menoli-Windows.exe']);
  });
  it('o que já chegou não baixa de novo depois de abrir outra vez', async () => {
    const x = montar(); x.a.baixar(versao()); await vi.waitFor(() => expect(x.passo()?.fase).toBe('pronta'));
    const y = montar(); await y.a.limpar(); y.a.baixar(versao()); await vi.waitFor(() => expect(y.passo()?.fase).toBe('pronta'));
    expect(y.pedidos).toEqual([]);
  });
  it.each([
    ['conteúdo trocado', (r: ServerResponse) => r.end(Buffer.alloc(ARQUIVO.length, 'golpes')), /diferente/],
    ['maior que o publicado', (r: ServerResponse) => r.end(Buffer.alloc(ARQUIVO.length + 1)), /diferente/],
    ['menor que o publicado', (r: ServerResponse) => r.end(ARQUIVO.subarray(1)), /diferente/],
    ['erro do GitHub', (r: ServerResponse) => { r.statusCode = 503; r.end(); }, /503/],
    ['queda no meio', (r: ServerResponse) => { r.setHeader('content-length', ARQUIVO.length); r.write(ARQUIVO.subarray(0, 1000)); setTimeout(() => r.destroy(), 30); }, /internet caiu/],
  ])('%s: conta o motivo, não deixa arquivo e deixa tentar de novo', async (_n, faz, motivo) => {
    responder = faz;
    const x = montar(); x.a.baixar(versao());
    await vi.waitFor(() => expect(x.passo()).toMatchObject({ fase: 'falhou', motivo: expect.stringMatching(motivo) }));
    expect(readdirSync(pasta)).toEqual([]);
    expect(await x.a.paraInstalar(versao())).toBeNull();
    responder = (r) => r.end(ARQUIVO);
    x.a.baixar(versao()); await vi.waitFor(() => expect(x.passo()?.fase).toBe('pronta'));
  });
  it('só aceita o que veio do GitHub', async () => {
    const x = montar({ confiavel: undefined as never }); x.a.baixar(versao());
    await vi.waitFor(() => expect(x.passo()).toMatchObject({ fase: 'falhou', motivo: 'O arquivo não veio do GitHub.' }));
  });
  it('cancelar volta ao começo e limpa', async () => {
    responder = (r) => { r.write(ARQUIVO.subarray(0, 1000)); };
    const x = montar(); x.a.baixar(versao());
    await vi.waitFor(() => expect(existsSync(pasta) && readdirSync(pasta)).toHaveLength(1));
    x.a.cancelar();
    expect(x.passo()).toEqual({ fase: 'pode' });
    await vi.waitFor(() => expect(readdirSync(pasta)).toEqual([]));
    expect(x.terminou).not.toHaveBeenCalled();
  });
  it('arquivo trocado depois de pronto não abre', async () => {
    const x = montar(); x.a.baixar(versao()); await vi.waitFor(() => expect(x.passo()?.fase).toBe('pronta'));
    writeFileSync(join(pasta, '0.5.0-Menoli-Windows.exe'), Buffer.alloc(ARQUIVO.length));
    expect(await x.a.paraInstalar(versao())).toBeNull();
    expect(x.passo()).toMatchObject({ fase: 'falhou', motivo: expect.stringContaining('sumiu ou mudou') });
  });
  it('ao abrir, apaga o que já entrou e o que ficou pela metade, e só isso', async () => {
    mkdirSync(pasta, { recursive: true });
    for (const n of ['0.4.0-Menoli-Windows.exe', '0.5.0-Menoli-Windows.exe', '0.6.0-Menoli-Windows.exe.parte', 'outra coisa.txt']) writeFileSync(join(pasta, n), 'x');
    await montar().a.limpar();
    expect(readdirSync(pasta).sort()).toEqual(['0.5.0-Menoli-Windows.exe', 'outra coisa.txt']);
  });
  it('sem a conta publicada, ou fora do aplicativo instalado, fica só o link', () => {
    const { conferir: _c, ...semConta } = versao();
    expect(montar().a.com(semConta)).not.toHaveProperty('passo');
    expect(montar().a.baixar(semConta)).toBe(false);
    expect(montar({ jeito: undefined as never }).a.com(versao())).not.toHaveProperty('passo');
  });
});

describe('o que o GitHub publica sobre o arquivo', () => {
  const ler = (a: object) => lerLancamento({ tag_name: 'v0.5.0', body: '', assets: [{ name: 'Menoli-Windows.exe', ...a }] }, 'windows');
  it('aproveita o tamanho e a conta só quando fazem sentido', () => {
    const digest = `sha256:${'a'.repeat(64)}`;
    expect(ler({ size: 10, digest })!.conferir).toEqual({ tamanho: 10, sha256: 'a'.repeat(64) });
    for (const a of [{ size: 10 }, { size: 10, digest: 'sha256:abc' }, { size: 10, digest: `md5:${'a'.repeat(64)}` }, { size: 0, digest }, { size: 9e9, digest }, { digest }]) { expect(ler(a)).not.toHaveProperty('conferir'); expect(ler(a)).toHaveProperty('baixar'); }
  });
});

describe('trocar o aplicativo', () => {
  const base = { empacotado: true, programa: '/x/Menoli' };
  it('só a versão instalada se troca sozinha', () => {
    const d = mkdtempSync(join(tmpdir(), 'menoli-app-')), programa = join(d, 'Menoli.exe');
    expect(comoAtualiza({ ...base, plataforma: 'win32', programa })).toBeUndefined();
    writeFileSync(join(d, 'Uninstall Menoli.exe'), '');
    expect(comoAtualiza({ ...base, plataforma: 'win32', programa })).toBe('reabre');
    expect(comoAtualiza({ ...base, plataforma: 'win32', programa, empacotado: false })).toBeUndefined();
    expect(comoAtualiza({ ...base, plataforma: 'darwin' })).toBe('abre');
    expect(comoAtualiza({ ...base, plataforma: 'linux' })).toBeUndefined();
    writeFileSync(join(d, 'Menoli.AppImage'), 'velho');
    expect(comoAtualiza({ ...base, plataforma: 'linux', appImage: join(d, 'Menoli.AppImage') })).toBe('reabre');
    expect(comoAtualiza({ ...base, plataforma: 'linux', appImage: join(d, 'sumiu.AppImage') })).toBeUndefined();
  });
  it('só abre o arquivo que o servidor deixou na pasta certa', () => {
    mkdirSync(pasta, { recursive: true });
    const certo = join(pasta, '0.5.0-Menoli-Windows.exe'); writeFileSync(certo, '');
    expect(ehAtualizacao(certo, pasta, 'win32')).toBe(true);
    expect(ehAtualizacao(certo, pasta, 'linux')).toBe(false);
    expect(ehAtualizacao(certo, join(pasta, '..'), 'win32')).toBe(false);
    for (const n of ['golpe.exe', '0.5.0-Menoli-Windows.exe.bat']) { writeFileSync(join(pasta, n), ''); expect(ehAtualizacao(join(pasta, n), pasta, 'win32')).toBe(false); }
    expect(ehAtualizacao(join(pasta, '0.9.0-Menoli-Windows.exe'), pasta, 'win32')).toBe(false);
  });
  it.skipIf(process.platform === 'win32')('recusa atalho para outro lugar, e troca o AppImage de uma vez', async () => {
    mkdirSync(pasta, { recursive: true });
    const novo = join(pasta, '0.5.0-Menoli-Linux.AppImage'), atalho = join(pasta, '0.6.0-Menoli-Linux.AppImage'), velho = join(pasta, '..', 'Menoli.AppImage');
    writeFileSync(novo, 'novo'); symlinkSync(novo, atalho); writeFileSync(velho, 'velho'); chmodSync(velho, 0o755);
    expect(ehAtualizacao(atalho, pasta, 'linux')).toBe(false);
    const reabrir = vi.fn();
    await instalador(novo, { ...base, plataforma: 'linux', appImage: velho }, { abrir: async () => '', reabrir })();
    expect(readFileSync(velho, 'utf8')).toBe('novo');
    expect(statSync(velho).mode & 0o111).toBe(0o111);
    expect(existsSync(novo)).toBe(false);
    expect(reabrir).toHaveBeenCalledWith(velho);
  });
  it('no Windows o instalador roda sem janela e reabre; no Mac, só abre', async () => {
    const soltar = vi.fn(() => ({ unref: () => undefined })), abrir = vi.fn(async () => '');
    await instalador('C:\\a.exe', { ...base, plataforma: 'win32' }, { abrir, reabrir: vi.fn(), soltar: soltar as never })();
    expect(soltar).toHaveBeenCalledWith('C:\\a.exe', ['--updated', '/S', '--force-run'], expect.objectContaining({ detached: true }));
    await instalador('/a.dmg', { ...base, plataforma: 'darwin' }, { abrir, reabrir: vi.fn() })();
    expect(abrir).toHaveBeenCalledWith('/a.dmg');
  });
});
