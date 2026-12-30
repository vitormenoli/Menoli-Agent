import { spawn, type ChildProcess } from 'node:child_process';
import { MAX_COPIADO } from '../nucleo/copiados';
import { ambienteLimpo, linhas, powershell } from './processos';

/** Respeita os três avisos que gerenciadores de senha põem na cópia. Olha os avisos e o texto com a área aberta uma vez só. */
export const LEITOR = `
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class Area{
[DllImport("user32.dll")]public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")]static extern bool OpenClipboard(IntPtr w);
[DllImport("user32.dll")]static extern bool CloseClipboard();
[DllImport("user32.dll")]static extern bool IsClipboardFormatAvailable(uint f);
[DllImport("user32.dll")]static extern IntPtr GetClipboardData(uint f);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern uint RegisterClipboardFormat(string n);
[DllImport("kernel32.dll")]static extern IntPtr GlobalLock(IntPtr h);
[DllImport("kernel32.dll")]static extern bool GlobalUnlock(IntPtr h);
[DllImport("kernel32.dll")]static extern UIntPtr GlobalSize(IntPtr h);
static bool Tem(string n){return IsClipboardFormatAvailable(RegisterClipboardFormat(n));}
public static bool Ler(out string t){
t=null;if(!OpenClipboard(IntPtr.Zero))return false;
try{
if(Tem("ExcludeClipboardContentFromMonitorProcessing")||Tem("Clipboard Viewer Ignore"))return true;
if(Tem("CanIncludeInClipboardHistory")){
IntPtr h=GetClipboardData(RegisterClipboardFormat("CanIncludeInClipboardHistory"));IntPtr p=h==IntPtr.Zero?IntPtr.Zero:GlobalLock(h);
if(p==IntPtr.Zero)return true;
try{if((ulong)GlobalSize(h)<4||Marshal.ReadInt32(p)==0)return true;}finally{GlobalUnlock(h);}}
if(!IsClipboardFormatAvailable(13))return true;
IntPtr d=GetClipboardData(13);if(d==IntPtr.Zero)return true;
if((ulong)GlobalSize(d)>${(MAX_COPIADO + 1) * 2})return true;
IntPtr q=GlobalLock(d);if(q==IntPtr.Zero)return true;
try{t=Marshal.PtrToStringUni(q);}finally{GlobalUnlock(d);}
return true;}finally{CloseClipboard();}}}
'@
`;
export const VIGIA = (pai: number): string => `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';${LEITOR}
$pai=[Diagnostics.Process]::GetProcessById(${pai});[void]$pai.Handle
$u=[Area]::GetClipboardSequenceNumber();$v=0
while(-not $pai.HasExited){
  Start-Sleep -Milliseconds 500
  $n=[Area]::GetClipboardSequenceNumber()
  if($n -ne $u){
    $t=$null
    if([Area]::Ler([ref]$t) -or ++$v -ge 6){$u=$n;$v=0;if($t){try{[Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t)));[Console]::Out.Flush()}catch{exit}}}
  }
}`;

/** Fecha sozinho se o Menoli cair. */
const abrirVigia = (): ChildProcess => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(VIGIA(process.pid), 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: ['ignore', 'pipe', 'ignore'] });

/** Um processo só, aberto apenas com a opção ligada. O que já estava copiado antes de ligar não entra. */
export class VigiaDeCopia {
  readonly existe: boolean;
  private p: ChildProcess | null = null;
  constructor(private readonly aoCopiar: (texto: string) => void, sistema: NodeJS.Platform = process.platform, private readonly abrir = abrirVigia) { this.existe = sistema === 'win32'; }

  ligar(sim: boolean): void {
    if (!sim || !this.existe) return this.fechar();
    if (this.p) return;
    const p = this.abrir();
    this.p = p;
    p.on('error', () => { if (this.p === p) this.p = null; });
    p.on('exit', () => { if (this.p === p) this.p = null; });
    void (async () => { for await (const l of linhas(p)) if (this.p === p) this.aoCopiar(Buffer.from(l, 'base64').toString('utf8')); })().catch(() => undefined);
  }
  fechar(): void { const p = this.p; this.p = null; p?.kill(); }
}

export async function copiar(texto: string): Promise<void> {
  if (process.platform !== 'win32') throw new Error('Só no Windows.');
  await powershell('Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))', Buffer.from(texto, 'utf8').toString('base64'));
}
