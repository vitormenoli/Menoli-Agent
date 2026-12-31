import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LER_CAMINHOS, paraLixeira } from '../servidor/lixeira';
import { jsonParaPowerShell, powershell } from '../servidor/processos';

const noWindows = process.platform === 'win32';

describe.runIf(noWindows)('Lixeira do Windows', () => {
  let pasta: string;
  let nomes: string[];
  beforeEach(async () => {
    pasta = await mkdtemp(join(realpathSync.native(tmpdir()), 'menoli-lixeira-'));
    nomes = ['um só.txt', "dois 'aspas' [1].txt", 'três.txt'].map((n) => join(pasta, n));
    for (const n of nomes) await writeFile(n, 'teste');
  });
  afterEach(() => rm(pasta, { recursive: true, force: true, maxRetries: 5 }));

  it.each([1, 2, 3])('o PowerShell recebe %i caminho(s) como itens separados', async (n) => {
    const saida = await powershell(`${LER_CAMINHOS};"$($itens.Count)";$itens|ForEach-Object{"$(Test-Path -LiteralPath $_)"}`, jsonParaPowerShell(nomes.slice(0, n)));
    expect(saida.trim().split(/\r?\n/)).toEqual([String(n), ...Array<string>(n).fill('True')]);
  }, 30_000);

  it('com um arquivo preso em outro programa, diz qual é e não apaga nenhum', async () => {
    const p = spawn('powershell.exe', ['-NoProfile', '-Command', "$f=[IO.File]::Open($env:PRESO,'Open','ReadWrite','None');'preso';[void][Console]::In.ReadLine();$f.Close()"], { env: { ...process.env, PRESO: nomes[2]! }, windowsHide: true });
    try {
      await new Promise<void>((ok, falha) => { p.stdout.once('data', () => ok()); p.once('exit', () => falha(new Error('não abriu'))); });
      await expect(paraLixeira(nomes)).rejects.toThrow('três.txt está aberto em outro programa, então não apaguei nada.');
      expect(nomes.map((n) => existsSync(n))).toEqual([true, true, true]);
    } finally {
      const saiu = new Promise((ok) => p.once('exit', ok));
      p.stdin.end('\n');
      await saiu;
    }
  }, 40_000);

  // Só na conferência automática: no PC de quem programa, encheria a Lixeira da pessoa.
  it.runIf(process.env.CI)('manda três de uma vez', async () => {
    await paraLixeira(nomes);
    expect(nomes.map((n) => existsSync(n))).toEqual([false, false, false]);
  }, 60_000);
});
