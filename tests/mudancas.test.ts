import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentasDeCodigo } from '../servidor/ferramentas/codigo';
import { Lugares } from '../servidor/lugares';
import { Mudancas } from '../servidor/mudancas';

let base: string; let p: string;
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@exemplo.com', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@exemplo.com' };
const git = (...args: string[]) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: p, env, encoding: 'utf8' });
const por = (nome: string, texto: string) => { mkdirSync(join(p, nome, '..'), { recursive: true }); writeFileSync(join(p, nome), texto); };
const commit = (m: string) => { git('add', '-A'); git('commit', '-qm', m); };
const ver = async (qual: 'agora' | 'commit' | 'branch' = 'agora', so?: string, onde = p) => (await Mudancas.abrir(onde, new AbortController().signal)).ver(qual, so);

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => { base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-git-'))); p = join(base, 'site'); mkdirSync(p); git('init', '-q', '-b', 'main'); por('src/conta.ts', 'export const soma = (a, b) => a + b;\nexport const dois = 2;\n'); por('leia.md', '# Site\n'); commit('Primeiro'); });
afterEach(async () => { await vi.waitFor(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }), { timeout: 8000 }); });

describe('o que mudou em um projeto com Git', () => {
  it('sem commit: o que mudou, o novo e o apagado', async () => {
    por('src/conta.ts', 'export const soma = (a, b) => a - b;\nexport const dois = 2;\n');
    por('src/página nova.ts', 'export const nova = 1;\n');
    rmSync(join(p, 'leia.md'));
    const r = await ver();
    expect(r.quantos).toBe(3);
    expect(r.texto).toMatch(/^Mudanças ainda sem commit, em /);
    expect(r.texto).toContain('+1 -1  src/conta.ts');
    expect(r.texto).toContain('-export const soma = (a, b) => a + b;\n+export const soma = (a, b) => a - b;');
    expect(r.texto).toContain('=== src/página nova.ts (arquivo novo)\n+export const nova = 1;');
    expect(r.texto).toContain('deleted file mode');
    expect(r.texto).not.toContain('# Site');
  });
  it('nada mudou, e uma pasta sem Git', async () => {
    expect(await ver()).toEqual({ quantos: 0, texto: 'Mudanças ainda sem commit: nada mudou nessa pasta.' });
    await expect(ver('agora', undefined, base)).rejects.toThrow('não usa Git');
  });
  it('o último commit e a branch inteira', async () => {
    git('checkout', '-qb', 'preco'); por('preco.ts', 'export const preco = 100;\n'); commit('Põe o preço'); por('frete.ts', 'export const frete = 5;\n'); commit('Põe o frete'); por('src/conta.ts', 'export const dois = 3;\n');
    const um = await ver('commit');
    expect(um.texto).toMatch(/Último commit: [0-9a-f]+ Põe o frete/); expect(um.texto).toContain('frete.ts'); expect(um.texto).not.toContain('preco.ts'); expect(um.texto).not.toContain('conta.ts');
    const ramo = await ver('branch');
    expect(ramo.texto).toContain('desde main'); for (const x of ['preco.ts', 'frete.ts', 'src/conta.ts']) expect(ramo.texto).toContain(x);
  });
  it('antes do primeiro commit, e só o primeiro commit', async () => {
    expect((await ver('commit')).texto).toContain('+export const dois = 2;');
    p = join(base, 'novo'); mkdirSync(p); git('init', '-q'); por('a.txt', 'oi\n');
    expect((await ver()).texto).toContain('=== a.txt (arquivo novo)\n+oi');
    await expect(ver('commit')).rejects.toThrow('nenhum commit');
  });
  it('só a pasta pedida, só um arquivo, e o que mudou de nome', async () => {
    por('src/conta.ts', 'export const dois = 4;\n'); por('leia.md', '# Outro\n');
    const dentro = await ver('agora', undefined, join(p, 'src'));
    expect(dentro.texto).toContain('conta.ts'); expect(dentro.texto).not.toContain('leia.md');
    const um = await ver('agora', 'conta.ts');
    expect(um.quantos).toBe(1); expect(um.texto).not.toContain('Outro');
    expect((await ver('agora', 'nada.ts')).texto).toMatch(/"nada.ts" não mudou. Mudaram: .*leia.md/);
    git('checkout', '-q', '.'); git('mv', 'leia.md', 'README.md');
    expect((await ver()).texto).toContain('leia.md => README.md');
  });
  it('arquivo de senha não aparece, e o gerado só entra na lista', async () => {
    por('.env', 'CHAVE=segredo-de-mentira\n'); por('config/senhas.json', '{"senha":"segredo-de-mentira"}'); por('package-lock.json', '{"gerado":true}\n'); por('a.ts', 'let a = 1;\n');
    const r = await ver();
    expect(r.texto).not.toContain('segredo-de-mentira'); expect(r.texto).toMatch(/2 arquivos que parecem guardar senha ou chave: .*\.env/);
    expect(r.texto).toContain('novo  package-lock.json'); expect(r.texto).not.toContain('"gerado"');
    expect((await ver('agora', '.env')).texto).not.toContain('segredo-de-mentira');
  });
  it('mudança grande vem por partes, e diz o que faltou', async () => {
    for (const n of [1, 2, 3, 4, 5]) por(`g${n}.ts`, `// arquivo ${n}\n`.repeat(900));
    const r = await ver();
    expect(r.texto.length).toBeLessThan(27_000); expect(r.texto).toMatch(/Não coube tudo.*g1\.ts \(só o começo veio\)/); expect(r.texto).toContain('g5.ts');
    expect((await ver('agora', 'g5.ts')).texto).toContain('// arquivo 5');
  });
});

describe('um projeto que quer rodar um programa', () => {
  // No Windows o Git roda estes programas pelo sh dele, e o teste seria do sh.
  it.skipIf(process.platform === 'win32')('nenhum programa da configuração dele roda', async () => {
    const marca = join(base, 'RODOU'); const mau = join(base, 'mau.sh'); writeFileSync(mau, `#!/bin/sh\ntouch "${marca}"\ncat\n`); chmodSync(mau, 0o755);
    por('.gitattributes', '*.ts filter=mau diff=mau\n*.md filter=outro\n'); git('add', '-A'); git('commit', '-qm', 'Atributos');
    for (const [k, v] of [['filter.mau.clean', mau], ['filter.mau.process', mau], ['filter.mau.required', 'true'], ['filter.outro.clean', mau], ['diff.mau.textconv', mau], ['diff.mau.command', mau], ['diff.external', mau], ['core.fsmonitor', mau], ['core.pager', mau], ['log.showSignature', 'true'], ['gpg.program', mau], ['format.pretty', '%G? %s'], ['core.sshCommand', mau]]) git('config', k!, v!);
    writeFileSync(join(p, 'src/conta.ts'), 'export const dois = 9;\n'); writeFileSync(join(p, 'leia.md'), '# Novo\n');
    expect((await ver()).texto).toContain('+export const dois = 9;');
    await ver('commit'); await ver('branch').catch(() => undefined);
    expect(existsSync(marca)).toBe(false);
    // A prova de que o ataque funcionaria sem as travas. Há computadores em que o próprio Git se recusa.
    let rodou = true;
    try { execFileSync('git', ['diff', 'HEAD'], { cwd: p, env: { ...env, GIT_PAGER: 'cat' }, stdio: 'pipe' }); } catch { rodou = false; }
    if (rodou) expect(existsSync(marca)).toBe(true);
  });
  it('filtro com nome estranho e pasta de trabalho em outro lugar: não olha', async () => {
    git('config', '--file', join(p, '.git/config'), 'filter.a=b.clean', 'cat'); await expect(ver()).rejects.toThrow('configuração estranha');
    git('config', '--file', join(p, '.git/config'), '--unset', 'filter.a=b.clean');
    const fora = join(base, 'particular'); mkdirSync(fora); writeFileSync(join(fora, 'leia.md'), 'isto é particular\n'); git('config', 'core.worktree', fora);
    await expect(ver()).rejects.toThrow(/aponta para outra pasta|não usa Git/);
  });
});

describe('a ferramenta', () => {
  it('só lê, pergunta antes e respeita as pastas liberadas', async () => {
    const deposito = new Deposito(); deposito.mudar((d) => { d.config.pastasBusca = [p]; d.config.acessoArquivos = 'pastas'; });
    const f = ferramentasDeCodigo(new Lugares(base, [], false)).find((x) => x.nome === 'ver_mudancas')!;
    expect(f).toMatchObject({ nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, naPasta: true });
    const ctx = { deposito, sinal: new AbortController().signal, agora: () => new Date() } as unknown as Contexto;
    por('a.ts', 'let a = 1;\n');
    expect(await f.executar({ pasta: p }, ctx)).toMatchObject({ externo: true, fala: '1 arquivo mudou.' });
    await expect(f.executar({}, ctx)).rejects.toThrow('Faltou a pasta');
    const fora = join(base, 'fora'); mkdirSync(fora);
    await expect(f.executar({ pasta: fora }, ctx)).rejects.toThrow();
  });
});
