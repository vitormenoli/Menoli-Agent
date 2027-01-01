import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gravarSeguro } from './arquivoSeguro';
import { jsonParaPowerShell, powershell } from './processos';

const LANCADOR = `@echo off
setlocal
set MENOLI_LINHA=%*
"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0menoli-console.ps1"
exit /b %errorlevel%
`;

const aspas = (t: string): string => `'${t.replace(/'/g, "''")}'`;

/**
 * O Menoli.exe é um programa de janela, e o Windows não dá console para ele. Então este script lê cada tecla e escreve no
 * terminal, e o Menoli.exe faz o resto por trás, sem janela.
 */
const console_ = (programa: string, cli: string): string => `$ErrorActionPreference = 'Stop'
$comPessoa = -not ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected)
$i = New-Object Diagnostics.ProcessStartInfo
$i.FileName = ${aspas(programa)}
$i.Arguments = '"' + ${aspas(cli)} + '" ' + $env:MENOLI_LINHA
$i.UseShellExecute = $false
$i.CreateNoWindow = $true
$i.RedirectStandardInput = $true
$i.RedirectStandardOutput = $true
$i.RedirectStandardError = $true
$i.StandardErrorEncoding = [Text.Encoding]::UTF8
$i.WorkingDirectory = (Get-Location -PSProvider FileSystem).ProviderPath
$i.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
$i.EnvironmentVariables['MENOLI_DADOS'] = Split-Path $PSScriptRoot
$i.EnvironmentVariables['MENOLI_TTY'] = [string][int]$comPessoa
$codigo = 1
$p = $null
$antes = [Console]::OutputEncoding
try {
  if ($comPessoa) { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; [Console]::TreatControlCAsInput = $true }
  $p = [Diagnostics.Process]::Start($i)
  $copias = @($p.StandardOutput.BaseStream.CopyToAsync([Console]::OpenStandardOutput()), $p.StandardError.BaseStream.CopyToAsync([Console]::OpenStandardError()))
  $para = $p.StandardInput.BaseStream
  if ($comPessoa) {
    $esc = [string][char]27
    $setas = @{ UpArrow = 'A'; DownArrow = 'B'; RightArrow = 'C'; LeftArrow = 'D'; End = 'F'; Home = 'H' }
    $largura = 0
    while (-not $p.HasExited) {
      $t = New-Object Text.StringBuilder
      while ([Console]::KeyAvailable) {
        $k = [Console]::ReadKey($true)
        $ctrl = ($k.Modifiers -band 4) -and -not ($k.Modifiers -band 1)
        $tecla = [string]$k.Key
        if ($setas.ContainsKey($tecla)) { $e = $esc + '[' + $(if ($ctrl) { '1;5' }) + $setas[$tecla] }
        elseif ($tecla -eq 'Delete') { $e = $esc + '[3~' }
        elseif ($tecla -eq 'Backspace') { $e = [string][char]$(if ($ctrl) { 23 } else { 127 }) }
        elseif ($tecla -eq 'Enter') { $e = $(if ($k.Modifiers) { "\`n" } else { "\`r" }) }
        # Sem texto copiado, pode ser uma imagem. No Terminal do Windows, o Ctrl+V sem texto não chega aqui, e o Alt+V chega.
        elseif ([int]$k.KeyChar -eq 22) { $c = ([string](Get-Clipboard -Raw)).Replace($esc, ''); $e = $(if ($c) { $esc + '[200~' + $c + $esc + '[201~' } else { [string][char]22 }) }
        elseif ($tecla -eq 'V' -and [int]$k.Modifiers -eq 1) { $e = $esc + 'v' }
        elseif ([int]$k.KeyChar) { $e = [string]$k.KeyChar }
        else { $e = '' }
        [void]$t.Append($e)
        # O que foi colado chega tecla por tecla.
        if ($t.Length -gt 1 -and -not [Console]::KeyAvailable) { Start-Sleep -Milliseconds 5 }
      }
      $t = $t.ToString()
      if ($t -match "\`r[^\`r$esc]") { $t = $esc + '[200~' + $t.Replace($esc, '') + $esc + '[201~' }
      if ([Console]::WindowWidth -ne $largura) { $largura = [Console]::WindowWidth; $t = [char]0 + [string]$largura + [char]0 + $t }
      if (-not $t) { Start-Sleep -Milliseconds 20; continue }
      $bytes = [Text.Encoding]::UTF8.GetBytes($t)
      try { $para.Write($bytes, 0, $bytes.Length); $para.Flush() } catch { }
    }
    $p.WaitForExit()
  } else {
    if ($env:MENOLI_LINHA -match '\\s"?-"?(\\s+"?--json"?)?\\s*$' -and [Console]::IsInputRedirected) { try { [Console]::OpenStandardInput().CopyTo($para) } catch { } }
    try { $para.Close() } catch { }
    $p.WaitForExit()
  }
  [void][Threading.Tasks.Task]::WaitAll($copias, 3000)
  $codigo = $p.ExitCode
} finally {
  if ($p -and -not $p.HasExited) { try { $p.Kill() } catch { } }
  if ($comPessoa) { [Console]::OutputEncoding = $antes; [Console]::TreatControlCAsInput = $false }
}
exit $codigo
`;

/** Mexe só no PATH da conta da pessoa, sem abrir as variáveis que já estão nele, como %USERPROFILE%. */
const NO_PATH = `$e=[Console]::In.ReadToEnd()|ConvertFrom-Json
$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($e.chave)
$tipo=[Microsoft.Win32.RegistryValueKind]::ExpandString
if($k.GetValueNames() -contains 'Path'){$tipo=$k.GetValueKind('Path');if('String','ExpandString' -notcontains [string]$tipo){throw 'PATH estranho'}}
$v=[string]$k.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$minha={param($x) $x.Trim().Trim('"').TrimEnd('\\') -ieq $e.pasta}
$tem=@($v -split ';' | Where-Object {& $minha $_}).Count -gt 0
$novo=$v
if($e.ligar -and -not $tem){$novo=$(if($v -and -not $v.EndsWith(';')){"$v;"}else{$v})+$e.pasta}
if(-not $e.ligar -and $tem){$novo=@($v -split ';' | Where-Object {-not (& $minha $_)}) -join ';'}
if($novo -cne $v){$k.SetValue('Path',$novo,$tipo)
if($e.avisar){[Environment]::SetEnvironmentVariable('MENOLI_AVISO_DE_PATH',$null,'User')}}
$k.Close()
'ok'`;

/** O comando `menoli` no terminal da pessoa: dois arquivos na pasta de dados e uma entrada no PATH da conta dela. */
export class ComandoNoPc {
  private readonly pasta: string;
  private readonly arquivos: Record<string, string>;
  ligado = false;

  constructor(private readonly o: { pastaDados: string; programa: string; cli: string; /** Trocado nos testes. */ chave?: string; existe?: boolean }) {
    this.pasta = join(o.pastaDados, 'bin');
    this.arquivos = {
      'menoli.cmd': LANCADOR.replace(/\n/g, '\r\n'),
      // Com a marca no começo, o PowerShell 5 lê os acentos do caminho.
      'menoli-console.ps1': `\ufeff${console_(o.programa, o.cli).replace(/\n/g, '\r\n')}`,
    };
    this.ligado = this.existe && Object.keys(this.arquivos).every((n) => existsSync(join(this.pasta, n)));
  }

  get existe(): boolean { return this.o.existe ?? process.platform === 'win32'; }

  /** O aplicativo pode ter mudado de pasta desde a última vez, então o comando passa a apontar para este. */
  ajustar(): void { if (this.ligado) this.gravar(); }

  private gravar(): void {
    mkdirSync(this.pasta, { recursive: true });
    for (const [nome, texto] of Object.entries(this.arquivos)) {
      const arquivo = join(this.pasta, nome);
      if (!existsSync(arquivo) || readFileSync(arquivo, 'utf8') !== texto) gravarSeguro(arquivo, texto);
    }
  }

  async mudar(ligar: boolean): Promise<void> {
    if (!this.existe) throw new Error('Só no Windows.');
    if (/[;"%]/.test(this.pasta)) throw new Error('A pasta de dados tem um caractere que o PATH não aceita.');
    if (ligar) this.gravar();
    await powershell(NO_PATH, jsonParaPowerShell({ chave: this.o.chave ?? 'Environment', pasta: this.pasta, ligar, avisar: !this.o.chave }));
    if (!ligar) for (const nome of Object.keys(this.arquivos)) rmSync(join(this.pasta, nome), { force: true });
    this.ligado = ligar;
  }
}
