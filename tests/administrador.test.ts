import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Administrador } from '../servidor/administrador';
import { Terminal } from '../servidor/terminal';

const sinal = () => new AbortController().signal;

/** O aviso do Windows nunca aparece aqui: o ajudante abre com a conta comum, e o resto do caminho é o mesmo. */
describe.runIf(process.platform === 'win32')('o ajudante de administrador', () => {
  const pasta = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-adm-'))), 'pasta ação');
  mkdirSync(pasta);
  const adm = new Administrador({ verbo: '' });
  const terminal = new Terminal();
  const rodar = async (comando: string, qual: 'powershell' | 'cmd' = 'powershell') => {
    const c = terminal.abrir(comando, qual, pasta, adm);
    await terminal.esperar(c.numero, 20_000);
    return { codigo: c.codigo, texto: terminal.saida(c.numero), c };
  };
  afterAll(() => { terminal.fechar(); adm.fechar(); rmSync(join(pasta, '..'), { recursive: true, force: true }); });

  it('não roda nada antes de abrir', () => {
    expect(() => terminal.abrir('echo oi', 'powershell', pasta, adm)).toThrow('não está aberto');
    expect(terminal.todos()).toHaveLength(0);
  });

  it('abre uma vez, roda nos dois terminais e devolve a saída e o código', async () => {
    await Promise.all([adm.abrir(sinal()), adm.abrir(sinal())]);
    expect(adm.aberto).toBe(true);
    const [a, b] = await Promise.all([rodar('Write-Output "olá, ação"; (Get-Location).Path; [Console]::Error.WriteLine("quebrou"); exit 7'), rodar('echo "olá" a^&b & exit /b 3', 'cmd')]);
    expect(a.texto).toContain('olá, ação');
    expect(a.texto).toContain(pasta);
    expect(a.texto).toContain('quebrou');
    expect(a.codigo).toBe(7);
    expect(a.c.administrador).toBe(true);
    expect(b.texto).toContain('"olá" a&b');
    expect(b.codigo).toBe(3);
    expect(() => terminal.abrir('echo oi', 'bash', pasta, adm)).toThrow('PowerShell ou no cmd');
  }, 60_000);

  it('o segredo não aparece na lista de processos, e a porta não aceita mais ninguém', async () => {
    const lista = execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | % CommandLine"], { encoding: 'utf8', maxBuffer: 1e8 });
    const linhas = [...lista.matchAll(/-EncodedCommand ([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1]!, 'base64').toString('utf16le'));
    const nome = /NamedPipeClientStream\('\.','(menoli-[0-9a-f]{32})'/.exec(linhas.find((l) => l.includes('NamedPipeClientStream')) ?? '')?.[1];
    expect(nome).toBeTruthy();
    const doAjudante = linhas.find((l) => l.includes('NamedPipeClientStream'))!;
    // Só o nome da porta e a conta do texto aparecem. O segredo teria 64 letras seguidas.
    expect(lista + linhas.join('\n')).not.toMatch(/\b[0-9a-f]{64}\b/);
    // Passa pelo limite antigo do Windows para abrir programas.
    expect(lista.split(/\r?\n/).find((l) => l.includes(Buffer.from(doAjudante, 'utf16le').toString('base64').slice(0, 200)))!.length).toBeLessThan(2040);
    const entrar = (dir: string) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `try{$c=New-Object IO.Pipes.NamedPipeClientStream('.','${nome}',[IO.Pipes.PipeDirection]::${dir});$c.Connect(300);'entrou'}catch{'fora'};try{New-Object IO.Pipes.NamedPipeServerStream('${nome}');'criou'}catch{'nao criou'}`], { encoding: 'utf8' });
    expect(entrar('InOut')).toMatch(/fora\s+nao criou/);
  }, 30_000);

  it('para um comando com os filhos dele, e o resto continua', async () => {
    const c = terminal.abrir('Write-Output "comecei"; & "$env:SystemRoot\\System32\\ping.exe" -n 60 127.0.0.1', 'powershell', pasta, adm);
    await vi.waitFor(() => expect(terminal.saida(c.numero)).toContain('comecei'), 15_000);
    expect(await terminal.parar(c.numero)).toBe(true);
    expect((await rodar('echo ainda-aqui')).texto).toContain('ainda-aqui');
  }, 40_000);

  it('fechar encerra o ajudante e o que ele rodava', async () => {
    const c = terminal.abrir('Write-Output "pid=$PID"; Start-Sleep 60', 'powershell', pasta, adm);
    await vi.waitFor(() => expect(terminal.saida(c.numero)).toMatch(/pid=\d+/), 15_000);
    const pid = Number(/pid=(\d+)/.exec(terminal.saida(c.numero))![1]);
    adm.fechar();
    expect(adm.aberto).toBe(false);
    await vi.waitFor(() => expect(c.fim).toBeTruthy(), 10_000);
    await vi.waitFor(() => { expect(() => process.kill(pid, 0)).toThrow(); }, 10_000);
  }, 40_000);

  it('abre também pelo caminho do Windows que mostra o aviso', async () => {
    const outro = new Administrador({ verbo: 'open' });
    await outro.abrir(sinal());
    const c = terminal.abrir('echo pelo-windows', 'cmd', pasta, outro);
    await terminal.esperar(c.numero, 15_000);
    expect(terminal.saida(c.numero)).toBe('pelo-windows');
    outro.fechar();
  }, 40_000);

  // O Windows do GitHub aceita sem mostrar o aviso: é o único lugar em que o caminho inteiro roda sozinho.
  it.runIf(process.env.GITHUB_ACTIONS)('com administrador de verdade, o comando mexe onde a conta comum não alcança', async () => {
    const outro = new Administrador();
    await outro.abrir(sinal());
    const c = terminal.abrir('fltmc.exe filters; exit $LASTEXITCODE', 'powershell', pasta, outro);
    await terminal.esperar(c.numero, 20_000);
    expect(c.codigo).toBe(0);
    outro.fechar();
  }, 40_000);

  it('cancelar o pedido no meio da abertura não deixa nada aberto', async () => {
    const outro = new Administrador({ verbo: '' });
    const corte = new AbortController();
    const abrindo = outro.abrir(corte.signal);
    corte.abort();
    await expect(abrindo).rejects.toThrow();
    expect(outro.aberto).toBe(false);
  }, 20_000);
});
