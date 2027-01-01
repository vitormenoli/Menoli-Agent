import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopiasDoProjeto } from '../servidor/copiaDoProjeto';
import { Mudancas } from '../servidor/mudancas';

let base: string; let p: string;
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@exemplo.com', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@exemplo.com' };
const git = (...args: string[]) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: p, env, encoding: 'utf8' });
const por = (onde: string, nome: string, texto: string) => { mkdirSync(join(onde, nome, '..'), { recursive: true }); writeFileSync(join(onde, nome), texto); };
const commit = (m: string) => { git('add', '-A'); git('commit', '-qm', m); };
const branches = () => git('branch', '--format=%(refname:short)').trim().split('\n');
const copias = new CopiasDoProjeto();

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-copia-'))); p = join(base, 'site'); mkdirSync(p);
  git('init', '-q', '-b', 'main');
  // O aplicativo usa o Git deste computador, que no Windows costuma trocar o fim das linhas.
  git('config', 'core.autocrlf', 'false');
  por(p, 'src/conta.js', 'exports.soma = (a, b) => a - b;\n'); por(p, 'leia.md', '# Site\n'); commit('Começo');
});
afterEach(async () => { await vi.waitFor(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }), { timeout: 8000 }); });

describe('a cópia do projeto para um agente', () => {
  it('o que ele muda fica em outra branch, e a pasta da pessoa não muda', async () => {
    por(p, 'leia.md', '# Site, ainda sem commit\n');
    const c = await copias.criar(p, 'O Revisor de Código');
    expect(c).toMatchObject({ branch: 'menoli/o-revisor-de-codigo-1', original: p, semCommit: 1, pasta: join(p, '.menoli', 'copias', 'o-revisor-de-codigo-1') });
    expect(readFileSync(join(c.pasta, 'leia.md'), 'utf8').trim()).toBe('# Site');
    // A pasta da pessoa não ganha nada para o Git mostrar.
    expect(git('status', '--porcelain').trim()).toBe('M leia.md');
    por(c.pasta, 'src/conta.js', 'exports.soma = (a, b) => a + b;\n');
    por(c.pasta, 'src/página nova.js', 'exports.nova = 1;\n');
    const dito = await c.guardar('Revisor: arruma a soma');
    expect(dito).toContain('2 arquivos mudados estão na branch `menoli/o-revisor-de-codigo-1`');
    expect(readFileSync(join(p, 'src/conta.js'), 'utf8')).toContain('a - b');
    expect(existsSync(join(p, '.menoli'))).toBe(false);
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);
    expect(git('log', '-1', '--format=%s', c.branch).trim()).toBe('Revisor: arruma a soma');
    const r = await (await Mudancas.abrir(p, new AbortController().signal)).ver('agora', undefined, c.branch);
    expect(r.texto).toContain('O que a branch menoli/o-revisor-de-codigo-1 tem a mais');
    expect(r.texto).toContain('+exports.soma = (a, b) => a + b;');
    expect(r.quantos).toBe(2);
    git('merge', '-q', '--no-edit', c.branch);
    expect(readFileSync(join(p, 'src/conta.js'), 'utf8')).toContain('a + b');
    expect(readFileSync(join(p, 'leia.md'), 'utf8')).toContain('sem commit');
  });

  it('dois ao mesmo tempo, cada um na sua, e quem não mudou nada não deixa rastro', async () => {
    const [a, b] = await Promise.all([copias.criar(p, 'Ana'), copias.criar(join(p, 'src'), 'Ana')]);
    expect([a!.branch, b!.branch]).toEqual(['menoli/ana-1', 'menoli/ana-2']);
    expect(b!.pasta).toBe(join(p, '.menoli', 'copias', 'ana-2', 'src'));
    por(b!.pasta, 'conta.js', 'exports.soma = 0;\n');
    const [da, db] = await Promise.all([a!.guardar('Ana: nada'), b!.guardar('Ana: zera')]);
    expect(da).toBe('Ele não mudou nenhum arquivo.');
    expect(db).toContain('1 arquivo mudado está na branch `menoli/ana-2`');
    expect(branches()).toEqual(['main', 'menoli/ana-2']);
    expect((await copias.criar(p, 'Ana')).branch).toBe('menoli/ana-1');
  });

  it('os commits que ele mesmo fez contam, e o que parece senha não entra', async () => {
    const c = await copias.criar(p, 'Ana');
    por(c.pasta, 'novo.js', '1\n');
    execFileSync('git', ['add', '-A'], { cwd: c.pasta, env }); execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'Dele'], { cwd: c.pasta, env });
    expect(await c.guardar('Ana: x')).toContain('1 arquivo mudado está');
    const d = await copias.criar(p, 'Bia');
    por(d.pasta, '.env', 'CHAVE=1\n'); por(d.pasta, 'outro.js', '2\n');
    const dito = await d.guardar('Bia: x');
    expect(dito).toContain('menos .env'); expect(dito).toContain(d.pasta);
    expect(git('show', '--name-only', '--format=', d.branch).trim()).toBe('outro.js');
    expect(readFileSync(join(d.pasta, '.env'), 'utf8')).toBe('CHAVE=1\n');
  });

  it('a cópia que um programa não deixou apagar sai na próxima, e só ela', async () => {
    let preso = true;
    const c = new CopiasDoProjeto(undefined, async (raiz) => { if (preso && raiz.endsWith('ana-1')) throw new Error('EBUSY'); rmSync(raiz, { recursive: true, force: true }); });
    const casa = join(p, '.menoli', 'copias'), a = await c.criar(p, 'Ana');
    por(a.pasta, 'src/conta.js', 'exports.soma = (a, b) => a + b;\n');
    expect(await a.guardar('Ana: soma')).toContain('porque algum programa está usando ela');
    // Uma pasta que a pessoa pôs ali não entra na limpeza.
    por(casa, 'minha-2/nota.txt', 'guarda');
    const b = await c.criar(p, 'Beto');
    expect(existsSync(join(casa, 'ana-1'))).toBe(true);
    preso = false;
    const d = await c.criar(p, 'Ana');
    expect([d.branch, existsSync(join(casa, 'ana-1')), existsSync(b.pasta), existsSync(join(casa, '.sobras'))]).toEqual(['menoli/ana-2', false, true, false]);
    await d.guardar('x'); await b.guardar('x');
    expect(readFileSync(join(casa, 'minha-2/nota.txt'), 'utf8')).toBe('guarda');
    expect(git('show', '--name-only', '--format=', a.branch).trim()).toBe('src/conta.js');
  });

  it('nenhum programa do projeto roda sozinho', async () => {
    const marca = join(base, 'rodou'), gancho = `#!/bin/sh\necho oi > "${marca.replace(/\\/g, '/')}"\n`;
    for (const g of ['post-checkout', 'pre-commit', 'post-commit', 'commit-msg']) { const f = join(p, '.git', 'hooks', g); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, gancho); chmodSync(f, 0o755); }
    por(p, '.gitattributes', '*.js filter=mau\n'); git('add', '-A'); git('commit', '-qm', 'Atributos', '--no-verify'); rmSync(marca, { force: true });
    git('config', 'filter.mau.clean', `sh -c 'echo oi > "${marca.replace(/\\/g, '/')}"; cat'`); git('config', 'filter.mau.smudge', `sh -c 'echo oi > "${marca.replace(/\\/g, '/')}"; cat'`);
    git('config', 'core.fsmonitor', `sh -c 'echo oi > "${marca.replace(/\\/g, '/')}"'`);
    const c = await copias.criar(p, 'Ana');
    por(c.pasta, 'src/conta.js', 'exports.soma = 1;\n');
    expect(await c.guardar('Ana: x')).toContain('1 arquivo mudado está');
    expect(existsSync(marca)).toBe(false);
    git('config', 'hook.mau.command', 'echo oi');
    await expect(copias.criar(p, 'Ana')).rejects.toThrow('manda rodar programas');
  });

  it('sem Git, sem commit ou com a pasta desviada, não faz', async () => {
    await expect(copias.criar(base, 'Ana')).rejects.toThrow('não usa Git');
    const vazio = join(base, 'vazio'); mkdirSync(vazio); execFileSync('git', ['init', '-q'], { cwd: vazio, env });
    await expect(copias.criar(vazio, 'Ana')).rejects.toThrow('nenhum commit');
    const fora = join(base, 'fora'); mkdirSync(fora); symlinkSync(fora, join(p, '.menoli'), 'junction');
    await expect(copias.criar(p, 'Ana')).rejects.toThrow('aponta para outro lugar');
    expect(branches()).toEqual(['main']);
  });

  it('uma branch chamada menoli, e ele trocando de branch no meio', async () => {
    git('branch', 'menoli');
    const c = await copias.criar(p, 'Ana');
    expect(c.branch).toBe('menoli-ana-1');
    execFileSync('git', ['checkout', '-qb', 'outra'], { cwd: c.pasta, env }); por(c.pasta, 'x.js', '1\n');
    expect(await c.guardar('Ana: x')).toContain('Ele trocou de branch');
    expect(existsSync(join(c.pasta, 'x.js'))).toBe(true);
  });
});
