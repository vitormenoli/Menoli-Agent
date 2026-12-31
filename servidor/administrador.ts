import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { ambienteLimpo, encerrar, jsonParaPowerShell, linhas } from './processos';

/** O que o terminal precisa de um comando que está rodando, seja aqui ou no ajudante. */
export interface Rodando extends EventEmitter { stdout: NodeJS.ReadableStream; stderr: NodeJS.ReadableStream; encerrar(): void }

/**
 * A porta entre o Menoli e o ajudante. Roda sem administrador. A porta aceita uma conexão só, só da conta da pessoa,
 * e o texto do ajudante só sai depois de conferir que quem conectou é o programa que o Windows acabou de abrir.
 */
const PORTA = String.raw`using System;using System.ComponentModel;using System.Diagnostics;using System.IO;using System.IO.Pipes;using System.Runtime.InteropServices;using System.Security.AccessControl;using System.Security.Principal;using System.Text;using System.Threading;
public static class PortaDoMenoli {
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetNamedPipeClientProcessId(IntPtr porta, out uint id);
  public static void Abrir(string nome, string ajudante, string args, string verbo) {
    var utf8 = new UTF8Encoding(false);
    var sai = new StreamWriter(Console.OpenStandardOutput(), utf8); sai.AutoFlush = true;
    var regras = new PipeSecurity();
    regras.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
    regras.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
    using (var porta = new NamedPipeServerStream(nome, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, regras)) {
      var sistema = Environment.SystemDirectory;
      var i = new ProcessStartInfo(sistema + "\\WindowsPowerShell\\v1.0\\powershell.exe", args);
      i.WorkingDirectory = sistema; i.WindowStyle = ProcessWindowStyle.Hidden; i.CreateNoWindow = true;
      i.UseShellExecute = verbo != ""; if (verbo != "") i.Verb = verbo;
      Process p;
      try { p = Process.Start(i); }
      catch (Win32Exception e) { sai.WriteLine(e.NativeErrorCode == 1223 ? "recusado" : "falhou"); return; }
      var espera = porta.BeginWaitForConnection(null, null);
      if (!espera.AsyncWaitHandle.WaitOne(20000)) { sai.WriteLine("falhou"); return; }
      porta.EndWaitForConnection(espera);
      uint quem;
      if (!GetNamedPipeClientProcessId(porta.SafePipeHandle.DangerousGetHandle(), out quem) || quem != (uint)p.Id) { sai.WriteLine("falhou"); return; }
      var para = new StreamWriter(porta, utf8); para.AutoFlush = true; para.WriteLine(ajudante);
      var ouve = new Thread(() => {
        try { var de = new StreamReader(porta, utf8); string l; while ((l = de.ReadLine()) != null) sai.WriteLine(l); } catch (Exception) { }
        Environment.Exit(0);
      });
      ouve.IsBackground = true; ouve.Start();
      try { string l; while ((l = Console.In.ReadLine()) != null) para.WriteLine(l); } catch (Exception) { }
    }
  }
}`;
const ABRE_PORTA = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition ([Console]::In.ReadLine()|ConvertFrom-Json)
$o=[Console]::In.ReadLine()|ConvertFrom-Json
[PortaDoMenoli]::Abrir($o.nome,$o.ajudante,$o.args,$o.verbo)`;

/**
 * O que o Windows abre como administrador. A linha é curta porque não há garantia de que uma longa passe pelo aviso.
 * O resto do ajudante chega pela porta, e só roda se a conta (SHA-256) dele for a que está nesta linha. Assim nenhum arquivo
 * guarda o texto, e quem ouvisse a porta no lugar do Menoli não conseguiria trocar nada.
 * Nada aqui depende de pastas nem de variáveis que a conta comum consegue mudar.
 */
const comeco = (nome: string, conta: string): string => `$ErrorActionPreference='Stop';$sis=[Environment]::SystemDirectory
$env:PSModulePath="$sis\\WindowsPowerShell\\v1.0\\Modules"
$c=New-Object IO.Pipes.NamedPipeClientStream('.','${nome}',3,1073741824,1)
$c.Connect(15000);$r=New-Object IO.StreamReader $c
$v=$r.ReadLineAsync();if(!$v.Wait(10000)){exit 3}
$b=[Convert]::FromBase64String($v.Result)
if([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)) -cne '${conta}'){exit 3}
. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b)))`;

/** O ajudante em si, que recebe pedidos pela porta e fecha junto com ela. */
const AJUDANTE = `$ProgressPreference='SilentlyContinue'
$env:PSModulePath+=';'+[Environment]::GetFolderPath('ProgramFiles')+'\\WindowsPowerShell\\Modules'
$u=New-Object Text.UTF8Encoding $false
$w=New-Object IO.StreamWriter($c,$u);$w.AutoFlush=$true
function Enviar($o){$w.WriteLine((ConvertTo-Json -Compress -InputObject $o))}
function Matar($a){if(-not $a.p.HasExited){$k=New-Object Diagnostics.ProcessStartInfo("$sis\\taskkill.exe","/PID $($a.p.Id) /T /F");$k.UseShellExecute=$false;$k.CreateNoWindow=$true;[void][Diagnostics.Process]::Start($k).WaitForExit(5000)}}
$adm=(New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Enviar @{aberto=$true;adm=$adm}
$abertos=@{}
$vem=$r.ReadLineAsync()
try{while($true){
  $espera=@($vem);foreach($a in $abertos.Values){foreach($f in $a.fios){if($f.t){$espera+=$f.t}}}
  [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]$espera,$(if($abertos.Count){150}else{-1}))
  if($vem.IsCompleted){
    if($vem.IsFaulted -or $null -eq $vem.Result){break}
    $m=ConvertFrom-Json $vem.Result;$vem=$r.ReadLineAsync()
    if($m.fazer -eq 'rodar'){try{
      $i=New-Object Diagnostics.ProcessStartInfo
      $i.FileName=$(if($m.terminal -eq 'cmd'){"$sis\\cmd.exe"}else{"$sis\\WindowsPowerShell\\v1.0\\powershell.exe"})
      $i.Arguments=$m.args;$i.WorkingDirectory=$m.pasta;$i.UseShellExecute=$false;$i.CreateNoWindow=$true
      $i.RedirectStandardInput=$true;$i.RedirectStandardOutput=$true;$i.RedirectStandardError=$true
      $i.EnvironmentVariables['ComSpec']="$sis\\cmd.exe";$i.EnvironmentVariables['MENOLI_DENTRO']='1'
      if($m.comando){$i.EnvironmentVariables['COMANDO_DO_MENOLI']=$m.comando}
      $p=[Diagnostics.Process]::Start($i);$p.StandardInput.Close()
      $fios=@(foreach($x in @('o',$p.StandardOutput.BaseStream),@('e',$p.StandardError.BaseStream)){$b=New-Object byte[] 16384;@{q=$x[0];s=$x[1];b=$b;t=$x[1].ReadAsync($b,0,16384)}})
      $abertos[[int]$m.n]=@{p=$p;fios=$fios;saiu=0}
    }catch{Enviar @{n=$m.n;erro=$_.Exception.Message}}}
    elseif($m.fazer -eq 'parar' -and $abertos[[int]$m.n]){Matar $abertos[[int]$m.n]}
  }
  foreach($n in @($abertos.Keys)){$a=$abertos[$n]
    foreach($f in $a.fios){if($f.t -and $f.t.IsCompleted){
      $k=$(if($f.t.IsFaulted){0}else{$f.t.Result})
      if($k -gt 0){Enviar @{n=$n;q=$f.q;d=[Convert]::ToBase64String($f.b,0,$k)};$f.t=$f.s.ReadAsync($f.b,0,16384)}else{$f.t=$null}}}
    if($a.p.HasExited){
      if(-not $a.saiu){$a.saiu=[Diagnostics.Stopwatch]::StartNew()}
      if((-not $a.fios[0].t -and -not $a.fios[1].t) -or $a.saiu.ElapsedMilliseconds -gt 400){$abertos.Remove($n);Enviar @{n=$n;codigo=$a.p.ExitCode}}}}
}}finally{foreach($a in $abertos.Values){try{Matar $a}catch{}}}`;

/** Um argumento do jeito que os programas do Windows separam de volta. */
const entreAspas = (a: string): string => (/^[^\s"]+$/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`);

class ComandoNoAjudante extends EventEmitter implements Rodando {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  constructor(private readonly parar: () => void) { super(); }
  encerrar(): void { this.parar(); }
  acabou(codigo: number): void { this.stdout.end(); this.stderr.end(); setImmediate(() => this.emit('close', codigo)); }
}

type DoAjudante = { aberto?: boolean; adm?: boolean; n?: number; q?: 'o' | 'e'; d?: string; codigo?: number; erro?: string };

/** Comandos como administrador. O Menoli continua sem administrador: quem tem é um ajudante, aberto pelo aviso do Windows. */
export class Administrador {
  private porta: ChildProcess | null = null;
  private pronta = false;
  private abrindo: Promise<void> | null = null;
  private readonly comandos = new Map<number, ComandoNoAjudante>();
  private proximo = 1;

  constructor(private readonly o: { mudou?: () => void; /** Só os testes trocam, para o Windows não mostrar o aviso. */ verbo?: string; existe?: boolean } = {}) {}

  get existe(): boolean { return this.o.existe ?? process.platform === 'win32'; }
  get aberto(): boolean { return this.pronta; }

  /** Na primeira vez, o Windows pergunta. Depois, fica aberto até a pessoa encerrar ou o Menoli fechar. */
  async abrir(sinal: AbortSignal): Promise<void> {
    if (this.pronta) return;
    this.abrindo ??= this.ligar().finally(() => { this.abrindo = null; });
    const largar = () => this.fechar();
    sinal.addEventListener('abort', largar, { once: true });
    try { await this.abrindo; } finally { sinal.removeEventListener('abort', largar); }
  }

  private ligar(): Promise<void> {
    const nome = `menoli-${randomBytes(16).toString('hex')}`;
    // O ajudante é público. Com um segredo sorteado dentro dele, só o Menoli tem o texto que bate com a conta.
    const texto = Buffer.from(`#${randomBytes(32).toString('hex')}\n${AJUDANTE}`);
    const conta = createHash('sha256').update(texto).digest('hex').toUpperCase().match(/../g)!.join('-');
    const args = `-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ${Buffer.from(comeco(nome, conta), 'utf16le').toString('base64')}`;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ABRE_PORTA, 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: 'pipe' });
    this.porta = p;
    p.stdin!.on('error', () => undefined);
    p.stderr!.resume();
    p.stdin!.write(`${jsonParaPowerShell(PORTA)}\n${jsonParaPowerShell({ nome, ajudante: texto.toString('base64'), args, verbo: this.o.verbo ?? 'runas' })}\n`);
    return new Promise((ok, falha) => {
      let motivo = 'O ajudante de administrador não abriu.';
      const caiu = () => {
        if (this.porta === p) { this.porta = null; this.pronta = false; }
        for (const [n, c] of this.comandos) { this.comandos.delete(n); c.acabou(1); }
        falha(new ErroFerramenta(motivo));
        this.o.mudou?.();
      };
      p.once('error', caiu);
      p.once('exit', caiu);
      void (async () => {
        for await (const l of linhas(p)) {
          if (l === 'recusado') { motivo = 'A pessoa não aceitou o aviso do Windows. Não tente de novo neste pedido.'; continue; }
          if (l === 'falhou') continue;
          const m = JSON.parse(l) as DoAjudante;
          if (m.aberto) {
            // Sem o "sim" de verdade, o comando rodaria como a conta comum e ninguém saberia.
            if (!m.adm && this.o.verbo === undefined) { motivo = 'O Windows abriu o ajudante sem administrador.'; encerrar(p); continue; }
            if (this.porta !== p) continue;
            this.pronta = true;
            this.o.mudou?.();
            ok();
            continue;
          }
          const c = this.comandos.get(m.n ?? 0);
          if (!c) continue;
          if (m.d) (m.q === 'e' ? c.stderr : c.stdout).write(Buffer.from(m.d, 'base64'));
          if (m.erro !== undefined) c.stderr.write(`Não consegui abrir o terminal: ${m.erro}`);
          if (m.erro !== undefined || m.codigo !== undefined) { this.comandos.delete(m.n!); c.acabou(m.codigo ?? 1); }
        }
      })().catch(() => encerrar(p));
    });
  }

  rodar(terminal: 'powershell' | 'cmd', m: { args: string[]; aoPeDaLetra?: true }, comando: string, pasta: string): Rodando {
    if (!this.pronta) throw new ErroFerramenta('O ajudante de administrador não está aberto.');
    const n = this.proximo++;
    const mandar = (x: object) => this.porta?.stdin!.write(`${jsonParaPowerShell(x)}\n`);
    const c = new ComandoNoAjudante(() => mandar({ fazer: 'parar', n }));
    this.comandos.set(n, c);
    mandar({ fazer: 'rodar', n, terminal, pasta, args: m.aoPeDaLetra ? m.args.join(' ') : m.args.map(entreAspas).join(' '), ...(terminal === 'cmd' ? { comando } : {}) });
    return c;
  }

  /** Fecha a porta. O ajudante percebe, para o que estava rodando e sai. */
  fechar(): void {
    const p = this.porta;
    if (!p) return;
    this.porta = null;
    this.pronta = false;
    // Com a entrada fechada, a porta fecha sozinha. Se o aviso do Windows ainda está na tela, ela não lê: então é encerrada.
    p.stdin!.end();
    setTimeout(() => encerrar(p), 1500).unref();
    this.o.mudou?.();
  }
}
