import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { Diario, SEM_DIARIO, type Foco, type ResumoDiario } from '../nucleo/diario';
import { gravarCifrado, lerCifrado } from './cofre';
import { CSHARP } from './ferramentas/janelasWindows';
import { jsonParaPowerShell, ambienteLimpo, linhas } from './processos';
import { proibida } from './tela';

const DE_QUANTO_EM_QUANTO = 10_000;
const SALVA_A_CADA = 10 * 60_000;

/**
 * Só o nome do programa e o título da janela da frente. Não lê teclas, texto de dentro da janela nem a tela.
 * Uma linha vazia quer dizer "nada que conte": ninguém no PC, tela bloqueada, programa do sistema ou de administrador.
 */
export const DIARIO_CSHARP = String.raw`
public static class MDiario {
 [StructLayout(LayoutKind.Sequential)] struct ULTIMA { public uint len, quando; }
 [DllImport("user32")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32")] static extern bool GetLastInputInfo(ref ULTIMA u);
 [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("shell32")] static extern int SHQueryUserNotificationState(out int s);
 static string Para64(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s)); }
 public static string Olhar(string eu, uint paradoMax) {
  int estado; if (SHQueryUserNotificationState(out estado) != 0) estado = 0;
  if (estado == 1) return "";
  // Filme e apresentação em tela cheia contam, mesmo sem ninguém mexer no mouse.
  bool cheia = estado == 2 || estado == 3 || estado == 4;
  ULTIMA u = new ULTIMA(); u.len = 8;
  if (!cheia && GetLastInputInfo(ref u) && unchecked((uint)Environment.TickCount - u.quando) > paradoMax) return "";
  IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return "";
  string caminho; uint dono = MJ.Dono(h); if (dono == 0 || MJ.Protegido(dono, out caminho) || MJ.DoSistema(caminho)) return "";
  if (string.Equals(caminho, eu, StringComparison.OrdinalIgnoreCase)) return "";
  string exe = Path.GetFileNameWithoutExtension(caminho);
  // A área de trabalho e a barra de tarefas também são do Explorer.
  if (string.Equals(exe, "explorer", StringComparison.OrdinalIgnoreCase) && MJ.Classe(h) != "CabinetWClass") return "";
  string nome = MJ.Nome(caminho).Trim(); if (nome == "") nome = exe;
  StringBuilder s = new StringBuilder(512); GetWindowText(h, s, 512);
  return Para64(nome) + "\t" + Para64(s.ToString());
 }
 public static void Rodar(int pai, string eu, int espera, uint paradoMax) {
  Process p = Process.GetProcessById(pai); IntPtr segura = p.Handle;
  while (!p.HasExited) {
   string r; try { r = Olhar(eu, paradoMax); } catch (Exception) { r = ""; }
   try { Console.Out.WriteLine(r == "" ? "-" : r); Console.Out.Flush(); } catch (IOException) { return; }
   Thread.Sleep(espera);
  }
 }
}`;

export const CODIGO_DIARIO = (pai: number, eu: string, espera = DE_QUANTO_EM_QUANTO, paradoMax = 5 * 60_000): string => `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition (ConvertFrom-Json ([Console]::In.ReadLine())) -ReferencedAssemblies System.Core
[MDiario]::Rodar(${pai},[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(eu, 'utf8').toString('base64')}')),${espera},${paradoMax})`;

export function abrirOlheiro(codigo = CODIGO_DIARIO(process.pid, process.execPath), csharp = CSHARP + DIARIO_CSHARP): ChildProcess {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(codigo, 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: ['pipe', 'pipe', 'ignore'] });
  p.stdin!.on('error', () => undefined);
  p.stdin!.end(`${jsonParaPowerShell(csharp)}\n`);
  return p;
}

export function lerFoco(linha: string): Foco | null {
  const [programa, titulo] = linha.split('\t').map((x) => Buffer.from(x, 'base64').toString('utf8'));
  return linha !== '-' && programa ? { programa, titulo: titulo ?? '' } : null;
}

/** Guarda a memória do dia cifrada com a conta do Windows. Só existe um processo olhando enquanto a opção está ligada. */
export class DiarioDoPc {
  readonly existe: boolean;
  readonly diario = new Diario();
  private p: ChildProcess | null = null;
  private relogio: NodeJS.Timeout | null = null;
  private fila: Promise<void> = Promise.resolve();
  private avisado = 0;

  constructor(private readonly o: { arquivo: string; nuncaVer(): string[]; mudou(): void; sistema?: NodeJS.Platform; abrir?: () => ChildProcess }) {
    this.existe = (o.sistema ?? process.platform) === 'win32';
  }

  /** O que já estava guardado, mesmo com a opção desligada. */
  async abrir(): Promise<void> {
    if (!this.existe || !existsSync(this.o.arquivo)) return;
    try { this.diario.abrir(await lerCifrado(this.o.arquivo), Date.now()); this.o.mudou(); } catch {
      // De outra conta do Windows, ou estragado: não dá para ler, mas também não é para apagar.
      console.warn('[diario] Não consegui abrir a memória do dia. Comecei outra e deixei a antiga de lado.');
      try { renameSync(this.o.arquivo, `${this.o.arquivo}.antigo`); } catch { /* continua no lugar */ }
    }
  }

  ligar(sim: boolean): void {
    if (!sim || !this.existe) {
      if (this.p) void this.guardar();
      return this.soltar();
    }
    if (this.p) return;
    const p = (this.o.abrir ?? abrirOlheiro)();
    this.p = p;
    const caiu = () => { if (this.p === p) this.soltar(); };
    p.on('error', caiu);
    p.on('exit', caiu);
    this.relogio = setInterval(() => void this.guardar(), SALVA_A_CADA);
    this.relogio.unref();
    void (async () => { for await (const l of linhas(p)) if (this.p === p) this.olhar(lerFoco(l), Date.now()); })().catch(() => undefined);
  }

  olhar(foco: Foco | null, agora: number): void {
    this.diario.olhar(foco && !proibida(foco, this.o.nuncaVer()) ? foco : null, agora);
    if (agora - this.avisado < 60_000) return;
    this.avisado = agora;
    this.o.mudou();
  }

  resumo(): ResumoDiario { return this.existe ? { existe: true, ...this.diario.resumo(Date.now()) } : SEM_DIARIO; }

  guardar(): Promise<void> {
    this.fila = this.fila.then(async () => {
      if (!this.diario.mudou) return;
      this.diario.mudou = false;
      const texto = this.diario.escrever();
      try {
        if (texto) await gravarCifrado(this.o.arquivo, texto); else rmSync(this.o.arquivo, { force: true });
      } catch (e) {
        this.diario.mudou = true;
        console.error('[diario] Não consegui guardar.', e instanceof Error ? e.name : '');
      }
    });
    return this.fila;
  }

  private soltar(): void {
    const p = this.p;
    this.p = null;
    if (this.relogio) clearInterval(this.relogio);
    this.relogio = null;
    this.diario.parar();
    p?.kill();
  }

  fechar(): Promise<void> { this.soltar(); return this.guardar(); }
}
