import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentasDoGitHub } from '../servidor/ferramentas/github';
import { ErroDoGitHub, GitHubDoGh, type GitHub } from '../servidor/github';
import { Lugares } from '../servidor/lugares';
import { doGitHub, Pr, type PedidoDePr } from '../servidor/pr';
import { pertoDoErro, verPr } from '../servidor/verPr';

let base: string; let p: string;
/** Uma pasta faz o papel do github.com: o Git da pessoa troca o endereço por ela. */
const la = (nome: string) => join(base, 'github', `${nome}.git`);
const g = (onde: string, ...a: string[]) => execFileSync('git', ['-C', onde, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...a: string[]) => g(p, ...a);
const por = (nome: string, texto: string) => { mkdirSync(dirname(join(p, nome)), { recursive: true }); writeFileSync(join(p, nome), texto); };
const commit = (nome: string, texto: string, mensagem: string) => { por(nome, texto); git('add', '-A'); git('commit', '-qm', mensagem); return git('rev-parse', 'HEAD'); };
const sinal = new AbortController().signal;
const CASA = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

let pedidos: Array<[string, unknown]>; let abertos: unknown[]; let repo: Record<string, unknown>; let extra: Record<string, unknown>;
const conta: GitHub = {
  programa: '', registro: async (c) => { pedidos.push([c, undefined]); return extra.registro as string; },
  api: async <T,>(c: string, _: AbortSignal, corpo?: unknown) => {
    pedidos.push([c, corpo]);
    if (corpo) { if (extra.recusa) throw new ErroDoGitHub(422, String(extra.recusa)); return { number: 7, html_url: 'https://github.com/ana/site/pull/7', title: 'x', base: { ref: 'main' } } as T; }
    const achado = Object.entries(extra).find(([k]) => c.startsWith(k))?.[1];
    return (achado ?? (/\/pulls\?/.test(c) ? abertos : c === 'repos/ana/site' ? repo : [])) as T;
  },
};
const preparar = (x: Partial<PedidoDePr> = {}, onde = p) => Pr.preparar(onde, { titulo: 'Arruma o login', corpo: 'O botão **Entrar** não fazia nada.', ...x }, conta, sinal);
const criou = () => pedidos.find(([, c]) => c)?.[1];

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-pr-'))); p = join(base, 'site');
  const casa = join(base, 'casa'); mkdirSync(casa); mkdirSync(dirname(la('ana/site')), { recursive: true }); mkdirSync(p);
  const url = `file://${process.platform === 'win32' ? '/' : ''}${join(base, 'github').replace(/\\/g, '/')}/`;
  writeFileSync(join(casa, '.gitconfig'), `[user]\n\tname = Teste\n\temail = teste@example.com\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n[url "${url}"]\n\tinsteadOf = https://github.com/\n\tinsteadOf = git@github.com:\n`);
  process.env.HOME = casa; process.env.USERPROFILE = casa;
  execFileSync('git', ['init', '-q', '--bare', la('ana/site')]);
  git('init', '-q', '-b', 'main'); git('remote', 'add', 'origin', 'https://github.com/ana/site.git');
  commit('login.ts', 'um\n', 'Começa o site'); git('push', '-q', '-u', 'origin', 'main');
  pedidos = []; abertos = []; extra = {}; repo = { full_name: 'ana/site', default_branch: 'main', private: false, fork: false, owner: { login: 'ana' } };
});
afterEach(async () => { Object.entries(CASA).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; }); await vi.waitFor(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }), { timeout: 8000 }); });

describe('abrir um pull request', () => {
  it('mostra tudo antes, e só depois envia a branch e abre', async () => {
    git('switch', '-qc', 'arruma-login'); const sha = commit('login.ts', 'dois\n', 'Arruma o botão'); por('rascunho.txt', 'x\n');
    const pr = await preparar();
    expect(pr.detalhe.startsWith('Da branch arruma-login para a main, em ana/site')).toBe(true);
    for (const x of ['Título: Arruma o login', 'O botão **Entrar**', 'Da branch arruma-login para a main, em ana/site, um repositório público: qualquer pessoa', '1 commit, 1 arquivo, +1 -1:', 'Arruma o botão', '1 arquivo ainda está sem commit e fica de fora.']) expect(pr.detalhe).toContain(x);
    expect(g(la('ana/site'), 'branch', '--list', 'arruma-login')).toBe(''); expect(criou()).toBeUndefined();
    expect(await pr.abrir()).toEqual({ numero: 7, url: 'https://github.com/ana/site/pull/7', titulo: 'Arruma o login', novo: true });
    expect(g(la('ana/site'), 'rev-parse', 'arruma-login')).toBe(sha);
    expect(criou()).toEqual({ title: 'Arruma o login', body: 'O botão **Entrar** não fazia nada.', base: 'main', head: 'arruma-login', draft: false });
    expect(git('rev-parse', '--abbrev-ref', 'arruma-login@{upstream}')).toBe('origin/arruma-login');
    expect(git('status', '--short')).toBe('?? rascunho.txt');
  });
  it('na principal, cria a branch nova, e só se o envio der certo', async () => {
    const sha = commit('login.ts', 'dois\n', 'Arruma o botão'); por('login.ts', 'três\n');
    await expect(preparar()).rejects.toThrow('Você está na branch main');
    await expect(preparar({ branch: 'nome ruim..' })).rejects.toThrow('não serve como nome');
    await expect(preparar({ branch: '--force' })).rejects.toThrow('não serve como nome');
    const pr = await preparar({ branch: 'arruma-login' });
    expect(pr.detalhe).toContain('Da branch arruma-login, que eu crio agora, para a main');
    expect(git('branch', '--show-current')).toBe('main');
    await pr.abrir();
    expect(git('branch', '--show-current')).toBe('arruma-login'); expect(readFileSync(join(p, 'login.ts'), 'utf8')).toBe('três\n');
    expect([g(la('ana/site'), 'rev-parse', 'arruma-login'), g(la('ana/site'), 'rev-parse', 'main')]).toEqual([sha, git('rev-parse', 'main~1')]);
  });
  it('com um já aberto, vão só os commits novos, e o texto de lá fica', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma o botão'); git('push', '-q', 'origin', 'arruma-login');
    abertos = [{ number: 3, html_url: 'https://github.com/ana/site/pull/3', title: 'Login', base: { ref: 'main' } }];
    await expect(preparar()).rejects.toThrow('O pull request #3 já está aberto e já tem tudo');
    const sha = commit('login.ts', 'três\n', 'Responde à revisão');
    const pr = await preparar();
    expect(pr.detalhe).toContain('O pull request #3 já está aberto: Login'); expect(pr.detalhe).toContain('Responde à revisão'); expect(pr.detalhe).not.toContain('Arruma o botão');
    expect(await pr.abrir()).toMatchObject({ numero: 3, novo: false });
    expect(g(la('ana/site'), 'rev-parse', 'arruma-login')).toBe(sha); expect(criou()).toBeUndefined();
  });
  it('não passa por cima do que outra pessoa enviou', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma o botão'); git('push', '-q', 'origin', 'arruma-login');
    const antes = g(la('ana/site'), 'rev-parse', 'arruma-login');
    git('commit', '-q', '--amend', '-m', 'Outra história');
    await expect(preparar()).rejects.toThrow('tem commits que não estão neste PC');
    expect(g(la('ana/site'), 'rev-parse', 'arruma-login')).toBe(antes);
  });
  it('compara com a principal de agora, e não com a que estava neste PC', async () => {
    const outro = join(base, 'outro'); execFileSync('git', ['clone', '-q', la('ana/site'), outro]);
    writeFileSync(join(outro, 'novo.ts'), 'x\n'); g(outro, 'add', '.'); g(outro, 'commit', '-qm', 'De outra pessoa'); g(outro, 'push', '-q', 'origin', 'main');
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma o botão');
    const tinha = git('rev-parse', 'origin/main');
    expect((await preparar()).commits).toHaveLength(1);
    expect(git('rev-parse', 'origin/main')).toBe(tinha);
  });
  it.each([['a chave saiu no commit seguinte', 'config/.env', 'A=1\n', 'config/.env, que parece guardar senha'], ['a chave está dentro do código', 'api.ts', `const k = 'ghp_${'a1B2'.repeat(9)}';\n`, 'mexe em uma chave de acesso dentro de api.ts']])('não envia quando %s', async (_, nome, texto, diz) => {
    git('switch', '-qc', 'arruma-login'); commit(nome, texto, 'Põe'); rmSync(join(p, nome)); git('add', '-A'); git('commit', '-qm', 'Tira');
    await expect(preparar()).rejects.toThrow(diz);
  });
  it('o modelo de configuração, sem nada dentro, pode ir', async () => {
    git('switch', '-qc', 'arruma-login'); commit('.env.example', 'CHAVE=\n', 'Põe o modelo');
    expect((await preparar()).commits).toHaveLength(1);
  });
  it.each([
    [['remote.origin.pushurl', 'https://github.com/mau/site.git'], 'remote.origin.pushurl'], [['core.sshCommand', 'touch /tmp/rodou'], 'core.sshcommand'], [['credential.helper', '!touch /tmp/rodou'], 'credential.helper'],
    [['url.https://mau.example/.insteadOf', 'https://github.com/'], 'url.'], [['http.proxy', 'http://mau.example'], 'http.proxy'],
  ])('recusa um projeto que muda o envio: %s', async (c, diz) => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma'); git('config', c[0]!, c[1]!);
    await expect(preparar()).rejects.toThrow(diz); expect(pedidos).toEqual([]);
  });
  it('os ganchos do projeto não rodam no envio, e o cartão avisa', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma');
    const marca = join(base, 'rodou'); const h = join(p, '.git', 'hooks', 'pre-push'); mkdirSync(dirname(h), { recursive: true }); writeFileSync(h, `#!/bin/sh\ntouch '${marca.replace(/\\/g, '/')}'\n`); chmodSync(h, 0o755);
    const pr = await preparar(); expect(pr.avisos).toEqual(['O que este projeto confere sozinho antes de cada envio não vai rodar.']);
    await pr.abrir(); expect(() => readFileSync(marca)).toThrow();
  });
  it('em um fork, vai para o original, e o cartão diz que é de outra conta', async () => {
    execFileSync('git', ['clone', '-q', '--bare', la('ana/site'), la('dona/site')], { stdio: 'ignore' });
    repo = { ...repo, fork: true, parent: { full_name: 'dona/site', default_branch: 'main', private: false, fork: false, owner: { login: 'dona' } } };
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma');
    const pr = await preparar(); expect(pr.detalhe).toContain('em dona/site, o projeto original, que é de outra conta');
    await pr.abrir();
    expect(criou()).toMatchObject({ head: 'ana:arruma-login', base: 'main' }); expect(pedidos.at(-1)![0]).toBe('repos/dona/site/pulls');
    expect((await preparar({ noMeu: true })).detalhe).toContain('em ana/site');
  });
  it('conta quando a branch foi e o pull request não abriu', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma'); extra.recusa = 'Pull requests desligados';
    await expect((await preparar()).abrir()).rejects.toThrow('A branch arruma-login foi enviada, mas o pull request não abriu. O GitHub recusou: Pull requests desligados');
  });
  it('explica o que falta', async () => {
    await expect(preparar({ branch: 'x' })).rejects.toThrow('não tem nenhum commit que já não esteja em main');
    await expect(preparar({ titulo: ' \u200b ' })).rejects.toThrow('Faltou o título');
    git('remote', 'set-url', 'origin', 'https://gitlab.com/ana/site.git'); await expect(preparar()).rejects.toThrow('não está no github.com');
    git('remote', 'remove', 'origin'); await expect(preparar()).rejects.toThrow('ainda não está no GitHub');
    git('remote', 'add', 'origin', 'git@github.com:ana/site.git'); git('switch', '-q', '--detach'); await expect(preparar()).rejects.toThrow('fora de qualquer branch');
    await expect(preparar({}, base)).rejects.toThrow('não usa Git');
  });
  it.each([['https://github.com/ana/site.git', 'ana/site'], ['https://x-token:abc@github.com/ana/site', 'ana/site'], ['git@github.com:ana/meu.site.git', 'ana/meu.site'], ['ssh://git@github.com/ana/site/', 'ana/site'], ['https://github.com.mau.example/ana/site', null], ['https://mau.example/github.com/ana/site', null], ['file:///github.com/ana/site', null], ['ext::sh -c x github.com/a/b', null]])('endereço %s', (x, nome) => expect(doGitHub(x)).toBe(nome));
});

describe('a ação que a IA usa', () => {
  const usar = (nome: string) => ferramentasDoGitHub(new Lugares(base, [], false), () => conta).find((f) => f.nome === nome)!;
  const ctx = () => { const deposito = new Deposito(); deposito.mudar((d) => { d.config.acessoArquivos = 'pc'; }); return { deposito, sinal, agora: () => new Date() } as unknown as Contexto; };
  it('pergunta sempre, e recusa se entrou um commit depois do cartão', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma');
    const f = usar('abrir_pr'); const c = ctx(); const a = { titulo: 'Arruma', pasta: p }; const config = c.deposito.ler().config;
    expect(f.exigeSempre!(a, config, {} as never)).toContain('sai do seu computador'); expect(f.freio).toBeUndefined();
    expect(await f.detalhe!(a, config)).toContain('Arruma');
    commit('outro.ts', 'x\n', 'Escondido');
    await expect(f.executar(a, c)).rejects.toThrow('Entrou um commit novo'); expect(criou()).toBeUndefined();
    await f.detalhe!(a, config);
    expect((await f.executar(a, c)).texto).toBe('Abri o pull request #7: Arruma\nhttps://github.com/ana/site/pull/7');
  });
});

describe('ver um pull request', () => {
  const aberto = (x = {}) => ({ number: 7, html_url: 'https://github.com/ana/site/pull/7', title: 'Login', state: 'open', draft: false, merged: false, merged_at: null, mergeable: true, base: { ref: 'main', repo: { full_name: 'ana/site' } }, head: { ref: 'arruma-login', sha: git('rev-parse', 'HEAD') }, commits: 1, additions: 2, deletions: 1, changed_files: 1, ...x });
  const rodada = (name: string, conclusion: string | null, id = 1) => ({ id, name, status: conclusion ? 'completed' : 'in_progress', conclusion, app: { slug: 'github-actions' }, output: {} });
  const montar = (runs: unknown[], x = {}) => { const a = aberto(x); abertos = [a]; extra['repos/ana/site/pulls/7/reviews'] = []; extra['repos/ana/site/pulls/7/comments'] = []; extra['repos/ana/site/pulls/7'] = a; extra['repos/ana/site/commits/'] = { check_runs: runs, statuses: [] }; };
  const ver = (x = {}) => verPr(p, x, conta, sinal);

  it('conta os testes, o que disseram e o que ainda não foi enviado', async () => {
    git('switch', '-qc', 'arruma-login'); commit('login.ts', 'dois\n', 'Arruma'); montar([rodada('testes', 'failure'), rodada('windows', null), rodada('lint', 'success')], { mergeable: false });
    extra['repos/ana/site/pulls/7/reviews'] = [{ user: { login: 'bia' }, body: '', state: 'CHANGES_REQUESTED', submitted_at: '2027-01-01T10:00:00Z' }];
    extra['repos/ana/site/pulls/7/comments'] = [{ user: { login: 'bia' }, body: 'Falta o caso vazio\u001b[2J', path: 'login.ts', line: 4, created_at: '2027-01-01T11:00:00Z' }];
    commit('login.ts', 'três\n', 'Mais');
    const r = await ver();
    for (const x of ['Pull request #7, Login, está aberto', 'Tem conflito com a main.', 'Neste PC, tem 1 commit que ainda não foi enviado.', '1 teste falhou, e falta 1. Falhou: testes.', 'Rodando: windows.', 'bia comentou em login.ts:4: Falta o caso vazio\n\nbia pediu mudanças.']) expect(r.texto).toContain(x);
    expect(r.fala).toBe('O pull request 7 está aberto. 1 teste falhou, e falta 1.');
  });
  it('traz o erro de um teste, sem horas nem cores', async () => {
    git('switch', '-qc', 'arruma-login'); montar([rodada('testes (windows)', 'failure', 99), rodada('testes (linux)', 'success', 98)]);
    extra.registro = ['2027-01-01T05:00:00.1234567Z ##[group]Run npm ci', '2027-01-01T05:00:01.1Z baixando', '2027-01-01T05:00:02.1Z ##[group]Run npm test', '2027-01-01T05:00:03.1Z \u001b[31m✗ soma\u001b[0m', ...Array.from({ length: 300 }, (_, i) => `2027-01-01T05:00:04.1Z linha ${i}`), '2027-01-01T05:00:05.1Z ##[error]Process completed with exit code 1.', '2027-01-01T05:00:06.1Z depois'].join('\r\n');
    const r = await ver({ teste: 'testes' });
    expect(pedidos.at(-1)![0]).toBe('repos/ana/site/actions/jobs/99/logs');
    expect(r.texto).toContain('até o erro:\n✗ soma\n(...)\nlinha '); expect(r.texto.endsWith('##[error]Process completed with exit code 1.')).toBe(true); expect(r.texto).not.toContain('baixando');
    await expect(ver({ teste: 'mac' })).rejects.toThrow('Os deste pull request são: testes (windows), testes (linux).');
  });
  it('tudo passou, sem comentário, e a branch sem pull request', async () => {
    git('switch', '-qc', 'arruma-login'); montar([rodada('a', 'success'), rodada('b', 'skipped')]);
    expect((await ver({ numero: 7 })).texto).toMatch(/Os 2 testes passaram\.\n\nNinguém comentou\.$/);
    abertos = []; await expect(ver()).rejects.toThrow('A branch arruma-login ainda não tem pull request.');
  });
  it('o registro sem a linha de erro vem do fim', () => expect(pertoDoErro('a\nb')).toBe('a\nb'));
});

describe.skipIf(process.platform === 'win32')('o programa do GitHub', () => {
  const falso = (corpo: string) => { const c = join(base, 'gh'); writeFileSync(c, `#!/bin/sh\n${corpo}\n`); chmodSync(c, 0o755); return new GitHubDoGh(c); };
  it('manda o pedido pela entrada, sem nada na linha de comando', async () => {
    const r = await falso(`printf '%s\\n' "$*" > '${base}/args'; cat > '${base}/corpo'; echo '{"ok":true}'`).api('repos/a/b/pulls', sinal, { title: '$(touch x) "é"' });
    expect(r).toEqual({ ok: true }); expect(readFileSync(join(base, 'args'), 'utf8')).toBe('api --hostname github.com --method POST --input - repos/a/b/pulls\n');
    expect(JSON.parse(readFileSync(join(base, 'corpo'), 'utf8'))).toEqual({ title: '$(touch x) "é"' });
  });
  it.each([
    ['To get started with GitHub CLI, please run:  gh auth login', 'ainda não está na sua conta'], ['gh: Bad credentials (HTTP 401)', 'ainda não está na sua conta'], ['gh: Not Found (HTTP 404)', 'não achou isso'],
    ['error connecting to api.github.com', 'Confira a internet'], ['gh: Validation Failed (HTTP 422)\nNo commits between main and x', 'O GitHub recusou: Validation Failed. No commits between main and x'],
  ])('explica: %s', async (saiu, diz) => { await expect(falso(`printf '%s\\n' '${saiu}' >&2; exit 1`).api('x', sinal)).rejects.toThrow(diz); });
});
