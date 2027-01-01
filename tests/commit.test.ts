import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { Commit } from '../servidor/commit';
import { ferramentasDeCodigo } from '../servidor/ferramentas/codigo';
import { Lugares } from '../servidor/lugares';
import { Mudancas } from '../servidor/mudancas';

let base: string; let p: string;
const git = (...a: string[]) => execFileSync('git', ['-C', p, '-c', 'core.quotePath=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const por = (nome: string, texto: string) => { mkdirSync(dirname(join(p, nome)), { recursive: true }); writeFileSync(join(p, nome), texto); };
const sinal = new AbortController().signal;
const preparar = (mensagem: string, arquivos = '', onde = p) => Commit.preparar(onde, mensagem, arquivos, sinal);
const noCommit = () => git('show', '--format=', '--name-only', 'HEAD').split('\n').filter(Boolean).sort();

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-commit-'))); p = join(base, 'site'); mkdirSync(p);
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Teste'); git('config', 'user.email', 'teste@example.com'); git('config', 'core.autocrlf', 'false');
  por('conta.ts', 'um\n'); por('leia.md', '# Site\n'); git('add', '.'); git('commit', '-qm', 'Começa o site');
});
afterEach(async () => { await vi.waitFor(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }), { timeout: 8000 }); });

describe('gravar um commit', () => {
  it('leva só os escolhidos, com a mensagem inteira, e dá para desfazer', async () => {
    por('conta.ts', 'dois\n'); por('página nova.ts', 'nova\n'); por('rascunho.txt', 'x\n'); rmSync(join(p, 'leia.md'));
    const mensagem = `Arruma a conta "certa" & o $preço\n\nPorque 'sim'; %PATH% \`x\``;
    const c = await preparar(mensagem, 'conta.ts\n"página nova.ts"\nleia.md');
    for (const x of [mensagem, 'Na branch main', 'página nova.ts', 'nada é enviado']) expect(c.detalhe).toContain(x);
    expect(git('rev-list', '--count', 'HEAD')).toBe('1');
    const { desfazer } = await c.gravar();
    expect(git('log', '-1', '--format=%B')).toBe(mensagem);
    expect(noCommit()).toEqual(['conta.ts', 'leia.md', 'página nova.ts']);
    expect(git('status', '--short')).toBe('?? rascunho.txt');
    await desfazer();
    expect(git('log', '--format=%s')).toBe('Começa o site');
    expect(git('status', '--short').split('\n').map((l) => l.trim()).sort()).toEqual(['?? "página nova.ts"', '?? rascunho.txt', 'D leia.md', 'M conta.ts']);
    expect(readFileSync(join(p, 'conta.ts'), 'utf8')).toBe('dois\n');
  });
  it('sem escolher, leva o que já estava preparado, e o resto fica', async () => {
    por('conta.ts', 'dois\n'); por('leia.md', '# Outro\n');
    await expect(preparar('x')).rejects.toThrow('Diga quais arquivos');
    git('add', 'leia.md');
    await (await preparar('Troca o título')).gravar();
    expect(noCommit()).toEqual(['leia.md']);
    expect(git('status', '--short')).toBe('M conta.ts');
  });
  it('escolhendo, o que estava preparado continua preparado', async () => {
    por('conta.ts', 'dois\n'); por('leia.md', '# Outro\n'); git('add', 'leia.md');
    await (await preparar('Muda a conta', 'conta.ts')).gravar();
    expect(noCommit()).toEqual(['conta.ts']);
    expect(git('diff', '--cached', '--name-only')).toBe('leia.md');
  });
  it('o primeiro commit, e um arquivo que mudou de nome', async () => {
    git('mv', 'leia.md', 'README.md');
    await (await preparar('Muda o nome', 'README.md')).gravar();
    expect(git('ls-files').split('\n')).toEqual(['README.md', 'conta.ts']);
    p = join(base, 'novo'); mkdirSync(p); git('init', '-q', '-b', 'main'); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.com'); por('a.txt', 'oi\n');
    const { desfazer } = await (await preparar('Começa', 'a.txt')).gravar();
    expect(git('log', '--format=%s')).toBe('Começa');
    await desfazer();
    expect(git('status', '--short')).toBe('?? a.txt');
  });
  it('recusa senha, nome que não mudou, pasta de fora e mensagem vazia', async () => {
    por('.env', 'CHAVE=1\n'); por('conta.ts', 'dois\n');
    await expect(preparar('x', 'conta.ts\n.env')).rejects.toThrow('senha');
    for (const n of ['leia.md', '../fora.txt', '.', '*', '--all', ':/']) await expect(preparar('x', n), n).rejects.toThrow('não está entre');
    await expect(preparar(' \n ', 'conta.ts')).rejects.toThrow('mensagem');
    git('add', '-f', '.env');
    await expect(preparar('x')).rejects.toThrow('senha');
    git('reset', '-q', '--hard');
    rmSync(join(p, '.env'), { force: true });
    await expect(preparar('x', 'conta.ts')).rejects.toThrow('Nada mudou');
  });
  it('não roda nada do projeto: gancho avisa, filtro e gancho na configuração recusam', async () => {
    const marca = join(base, 'rodou').replace(/\\/g, '/');
    por('.git/hooks/pre-commit', `#!/bin/sh\necho x > "${marca}"\nexit 1\n`); chmodSync(join(p, '.git/hooks/pre-commit'), 0o755);
    por('conta.ts', 'dois\n');
    const c = await preparar('Muda', 'conta.ts');
    expect(c.detalhe).toContain('(pre-commit) não vai rodar');
    await c.gravar();
    expect([noCommit(), existsSync(marca)]).toEqual([['conta.ts'], false]);
    por('conta.ts', 'três\n'); git('config', 'filter.x.clean', `echo x > "${marca}"`);
    await expect(preparar('Muda', 'conta.ts')).rejects.toThrow('roda');
    git('config', '--unset', 'filter.x.clean'); git('config', 'hook.x.command', 'calc');
    await expect(preparar('Muda', 'conta.ts')).rejects.toThrow('roda');
    expect(existsSync(marca)).toBe(false);
  });
  it('se o Git recusar, o arquivo novo volta a ficar fora, e não desfaz por cima de outro commit', async () => {
    por('nova.ts', 'x\n'); por('conta.ts', 'dois\n');
    const c = await preparar('Muda', 'nova.ts\nconta.ts');
    por('.git/HEAD.lock', '');
    await expect(c.gravar()).rejects.toThrow('não gravou');
    rmSync(join(p, '.git/HEAD.lock'));
    expect(git('status', '--short').split('\n').map((l) => l.trim()).sort()).toEqual(['?? nova.ts', 'M conta.ts']);
    const { desfazer } = await c.gravar();
    por('conta.ts', 'três\n'); git('commit', '-qam', 'Outro');
    await expect(desfazer()).rejects.toThrow('depois desse commit');
  });
});

describe('na conversa', () => {
  it('a lista mostra o que está preparado e o jeito das mensagens antigas', async () => {
    por('conta.ts', 'dois\n');
    const ver = async () => (await (await Mudancas.abrir(p, sinal)).ver('agora')).texto;
    expect(await ver()).not.toContain('preparados');
    git('add', 'conta.ts');
    expect(await ver()).toMatch(/Já preparados para o commit: conta\.ts\.[\s\S]*jeito de escrever a mensagem:\n- Começa o site/);
  });
  it('a ferramenta sempre pergunta, e conta o que gravou', async () => {
    const deposito = new Deposito(); deposito.mudar((d) => { d.config.pastasBusca = [p]; d.config.acessoArquivos = 'pastas'; });
    const f = ferramentasDeCodigo(new Lugares(base, [], false)).find((x) => x.nome === 'gravar_commit')!;
    expect(f).toMatchObject({ nivel: 'confirmar', nivelMinimo: 'confirmar', naPasta: true });
    expect(f.soLeitura).toBeUndefined();
    const config = deposito.ler().config;
    expect(f.exigeSempre!({}, config, {} as never)).toBeTruthy();
    por('conta.ts', 'dois\n');
    const args = { pasta: p, mensagem: 'Muda a conta', arquivos: 'conta.ts' };
    expect(await f.detalhe!(args, config)).toContain('Muda a conta\n\nNa branch main');
    const r = await f.executar(args, { deposito, sinal } as unknown as Contexto);
    expect(r.texto).toMatch(/^Gravei o commit [0-9a-f]+, com 1 arquivo: Muda a conta$/);
    expect(r.desfazer).toBeTypeOf('function');
  });
});
