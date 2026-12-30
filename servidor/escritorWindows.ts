import { spawn, type ChildProcess } from 'node:child_process';
import { ErroDitado, type Bloqueio, type Escritor, type Foco } from './ditado';
import { CSHARP } from './ferramentas/janelasWindows';
import { ambienteLimpo, encerrar, linhas } from './processos';

/**
 * Escreve no campo em foco como se fosse o teclado, letra por letra em Unicode, sem usar a área de transferência.
 * Na dúvida, não escreve: o campo precisa dizer ao Windows que recebe texto e que não é de senha.
 */
export const DITADO_CSHARP = String.raw`
public static class MDitado {
 [StructLayout(LayoutKind.Explicit, Size = 40)] struct TECLA { [FieldOffset(0)] public int tipo; [FieldOffset(8)] public ushort vk; [FieldOffset(10)] public ushort letra; [FieldOffset(12)] public uint flags; }
 [StructLayout(LayoutKind.Sequential)] struct ULTIMA { public uint len, quando; }
 [DllImport("user32")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32")] static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32")] static extern short GetAsyncKeyState(int k);
 [DllImport("user32")] static extern bool GetLastInputInfo(ref ULTIMA u);
 [DllImport("user32")] static extern uint SendInput(uint n, TECLA[] t, int tam);

 static readonly HashSet<string> Terminais = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "windowsterminal", "windowsterminalpreview", "wt", "openconsole", "conhost", "cmd", "powershell", "powershell_ise", "pwsh", "mintty", "bash", "wsl", "wslhost", "ubuntu", "debian", "alacritty", "wezterm-gui", "kitty", "putty", "kitty_portable", "hyper", "tabby", "conemu", "conemu64", "cmder", "warp", "mobaxterm", "securecrt", "xshell", "ghostty", "rio" };
 static readonly System.Text.RegularExpressions.Regex Segredo = new System.Text.RegularExpressions.Regex(@"\b(senhas?|passwords?|passwd|pwd|passcode|passphrase|pin|cvv|cvc|otp|2fa|token)\b|c[oó]digo de (seguran|verifica|acesso)|(security|verification) code|chave (de api|secreta)|api key|secret key|frase secreta|seed phrase", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);

 static string eu = "", campoAntes = "", escrito = ""; static uint tique;

 class Lido { public string programa = "", campo = "", bloqueio = ""; public IntPtr janela; public System.Windows.Automation.AutomationElement onde; }

 static Lido Janela() {
  Lido r = new Lido(); r.janela = GetForegroundWindow(); if (r.janela == IntPtr.Zero) { r.bloqueio = "sem_campo"; return r; }
  string classe = MJ.Classe(r.janela), caminho = ""; uint dono = MJ.Dono(r.janela); bool prot = dono == 0 || MJ.Protegido(dono, out caminho);
  string exe = Path.GetFileNameWithoutExtension(caminho); r.programa = caminho == "" ? "" : MJ.Nome(caminho).Trim(); if (r.programa == "") r.programa = exe;
  if (caminho != "" && string.Equals(caminho, eu, StringComparison.OrdinalIgnoreCase)) r.bloqueio = "eu";
  else if (Terminais.Contains(exe) || classe == "ConsoleWindowClass" || classe == "CASCADIA_HOSTING_WINDOW_CLASS" || classe == "PseudoConsoleWindow") r.bloqueio = "terminal";
  // O Executar, a barra de endereço e o menu Iniciar rodam o que estiver escrito.
  else if (string.Equals(exe, "explorer", StringComparison.OrdinalIgnoreCase) || MJ.DoSistema(caminho)) r.bloqueio = "sistema";
  else if (prot) r.bloqueio = "admin";
  return r;
 }

 static string Conferir(System.Windows.Automation.AutomationElement e) {
  System.Windows.Automation.AutomationElement.AutomationElementInformation c = e.Current;
  if (c.IsPassword) return "senha";
  string classe = c.ClassName ?? "", nome = c.Name ?? "", id = c.AutomationId ?? "";
  if (classe.IndexOf("xterm", StringComparison.OrdinalIgnoreCase) >= 0 || classe.IndexOf("TermControl", StringComparison.OrdinalIgnoreCase) >= 0) return "terminal";
  int h = c.NativeWindowHandle;
  if (h != 0 && classe.IndexOf("edit", StringComparison.OrdinalIgnoreCase) >= 0 && (GetWindowLong(new IntPtr(h), -16) & 0x20) != 0) return "senha";
  bool documento = c.ControlType == System.Windows.Automation.ControlType.Document;
  // O nome de um documento é o título dele, e não o que o campo pede.
  if (!documento && (Segredo.IsMatch(nome) || Segredo.IsMatch(id.Replace('_', ' ').Replace('-', ' ')))) return "senha";
  if (!c.IsEnabled || !c.IsKeyboardFocusable) return "sem_campo";
  // Em um navegador, "documento" é a página inteira, sem nenhum campo clicado.
  if (documento && (c.FrameworkId == "Chrome" || c.FrameworkId == "Gecko")) return "sem_campo";
  object v; bool temValor = e.TryGetCurrentPattern(System.Windows.Automation.ValuePattern.Pattern, out v);
  if (temValor && ((System.Windows.Automation.ValuePattern)v).Current.IsReadOnly) return "sem_campo";
  // Um leitor de PDF também é um documento, e nele uma letra pode ser um atalho.
  if (documento) { object d; return e.TryGetCurrentPattern(System.Windows.Automation.TextPattern.Pattern, out d) && Equals(((System.Windows.Automation.TextPattern)d).DocumentRange.GetAttributeValue(System.Windows.Automation.TextPattern.IsReadOnlyAttribute), true) ? "sem_campo" : ""; }
  return temValor || c.ControlType == System.Windows.Automation.ControlType.Edit ? "" : "sem_campo";
 }

 static Lido Foco() {
  Lido r = Janela(); if (r.bloqueio != "") return r;
  string classe = MJ.Classe(r.janela); bool navegador = classe.StartsWith("Chrome_") || classe.StartsWith("Mozilla");
  // O navegador só conta onde está o campo depois da primeira pergunta.
  for (int i = 0; ; i++) {
   r.bloqueio = "sem_campo";
   try {
    r.onde = System.Windows.Automation.AutomationElement.FocusedElement;
    if (r.onde != null) { r.bloqueio = Conferir(r.onde); int[] n = r.onde.GetRuntimeId(); r.campo = r.janela.ToInt64() + ":" + string.Join(".", Array.ConvertAll(n, delegate(int x) { return x.ToString(); })); }
   } catch (System.Windows.Automation.ElementNotAvailableException) { r.bloqueio = "sem_campo"; }
   if (r.bloqueio != "sem_campo" || !navegador || i >= 7) break;
   Thread.Sleep(90);
  }
  if (GetForegroundWindow() != r.janela) throw new Exception("mudou");
  return r;
 }

 static bool Presa() { foreach (int m in new int[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }) if ((GetAsyncKeyState(m) & 0x8000) != 0) return true; return false; }
 // Espera soltarem Ctrl, Shift, Alt e Windows antes de olhar o campo: um Tab nessa espera poderia levar a um campo de senha.
 static Lido NoCampo(string campo) {
  for (int i = 0; Presa(); i++) { if (i >= 20) throw new Exception("teclas"); Thread.Sleep(50); }
  Lido r = Foco(); if (r.bloqueio != "") throw new Exception(r.bloqueio); if (r.campo != campo) throw new Exception("mudou"); return r;
 }
 static uint Quando() { ULTIMA u = new ULTIMA(); u.len = 8; return GetLastInputInfo(ref u) ? u.quando : 0; }
 static TECLA Vk(ushort vk, bool solta) { TECLA t = new TECLA(); t.tipo = 1; t.vk = vk; t.flags = solta ? 2u : 0u; return t; }
 static TECLA Letra(char c, bool solta) { TECLA t = new TECLA(); t.tipo = 1; t.letra = c; t.flags = solta ? 6u : 4u; return t; }

 // Tudo em um envio só: nada que a pessoa digite entra no meio, e o foco não muda entre uma letra e outra.
 static void Mandar(List<TECLA> t, IntPtr janela) {
  if (Presa()) throw new Exception("teclas");
  if (GetForegroundWindow() != janela) throw new Exception("mudou");
  if (SendInput((uint)t.Count, t.ToArray(), Marshal.SizeOf(typeof(TECLA))) != t.Count) throw new Exception("barrado");
  Thread.Sleep(40); tique = Quando();
 }
 static int Letras(string s) { return new System.Globalization.StringInfo(s).LengthInTextElements; }
 static string Fim(string s, int n) { System.Globalization.StringInfo i = new System.Globalization.StringInfo(s); return n >= i.LengthInTextElements ? s : i.SubstringByTextElements(i.LengthInTextElements - n); }

 static void Escrever(string campo, string texto, bool junta) {
  if (texto.Length == 0 || texto.Length > 2100) throw new Exception("acao");
  // Última barreira: uma quebra de linha aqui poderia mandar uma mensagem.
  foreach (char c in texto) if (char.IsControl(c) || c == '\u2028' || c == '\u2029') throw new Exception("acao");
  Lido r = NoCampo(campo); List<TECLA> t = new List<TECLA>();
  foreach (char c in texto) { t.Add(Letra(c, false)); t.Add(Letra(c, true)); }
  escrito = junta && campoAntes == campo ? escrito + texto : texto; campoAntes = campo; Mandar(t, r.janela);
 }
 // Shift+Enter pula a linha sem mandar a mensagem nos programas de conversa.
 static void Linha(string campo, int n) {
  if (n < 1 || n > 2) throw new Exception("acao");
  Lido r = NoCampo(campo); List<TECLA> t = new List<TECLA>(); t.Add(Vk(0x10, false));
  for (int i = 0; i < n; i++) { t.Add(Vk(0x0D, false)); t.Add(Vk(0x0D, true)); }
  t.Add(Vk(0x10, true)); escrito = new string('\n', n); campoAntes = campo; Mandar(t, r.janela);
 }
 static string Igual(string s) { return System.Text.RegularExpressions.Regex.Replace(s.Replace("\r\n", "\n"), @"[\r\v\n\u2028\u2029]", "\n").Replace('\u00a0', ' '); }
 // Antes do cursor tem que estar o que ele escreveu. Se o programa não conta, ninguém pode ter tocado em nada desde então.
 static bool Intocado(Lido r) {
  try {
   object p; if (r.onde.TryGetCurrentPattern(System.Windows.Automation.TextPattern.Pattern, out p)) {
    System.Windows.Automation.Text.TextPatternRange[] s = ((System.Windows.Automation.TextPattern)p).GetSelection();
    if (s.Length == 1) {
     if (s[0].GetText(1) != "") return false;
     System.Windows.Automation.Text.TextPatternRange a = s[0].Clone();
     // Cada programa conta "um caractere" do seu jeito: volta de sobra e olha só o final.
     a.MoveEndpointByUnit(System.Windows.Automation.Text.TextPatternRangeEndpoint.Start, System.Windows.Automation.Text.TextUnit.Character, -(escrito.Length + escrito.Split('\n').Length));
     string antes = a.GetText(-1); if (antes != "") return Igual(antes).EndsWith(Igual(escrito), StringComparison.Ordinal);
    }
   }
  } catch (Exception) { }
  return tique != 0 && Quando() == tique;
 }
 static void Apagar(string campo, int n) {
  if (campoAntes != campo || escrito == "") throw new Exception("nada");
  Lido r = NoCampo(campo); if (!Intocado(r)) { escrito = ""; throw new Exception("mexeu"); }
  int todas = Letras(escrito), quantas = n <= 0 || n > todas ? todas : n; List<TECLA> t = new List<TECLA>();
  for (int i = 0; i < quantas; i++) { t.Add(Vk(8, false)); t.Add(Vk(8, true)); }
  escrito = escrito.Substring(0, escrito.Length - Fim(escrito, quantas).Length); Mandar(t, r.janela);
 }

 static string De64(string s) { return Encoding.UTF8.GetString(Convert.FromBase64String(s)); }
 static string Para64(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s)); }
 // O texto entra e sai por aqui, sem passar por nenhum comando do PowerShell, que pode ter registro ligado.
 public static void Rodar() {
  string linha; while ((linha = Console.In.ReadLine()) != null) {
   string[] q = linha.Split('\t'); string r;
   try {
    Lido f = null;
    if (q[1] == "eu") eu = De64(q[2]);
    else if (q[1] == "janela") f = Janela();
    else if (q[1] == "foco") f = Foco();
    else if (q[1] == "escrever") Escrever(q[2], De64(q[3]), q[4] == "1");
    else if (q[1] == "linha") Linha(q[2], int.Parse(q[3]));
    else if (q[1] == "apagar") Apagar(q[2], int.Parse(q[3]));
    else throw new Exception("acao");
    r = "ok" + (f == null ? "" : "\t" + Para64(f.programa) + "\t" + f.campo + "\t" + f.bloqueio);
   } catch (Exception e) { string m = e.GetBaseException().Message; r = "erro\t" + (System.Text.RegularExpressions.Regex.IsMatch(m, "^[a-z_]{2,12}$") ? m : e.GetBaseException().GetType().Name); }
   Console.Out.WriteLine(q[0] + "\t" + r); Console.Out.Flush();
  }
 }
}`;

export const CODIGO_DITADO = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition (ConvertFrom-Json ([Console]::In.ReadLine())) -ReferencedAssemblies System.Core,UIAutomationClient,UIAutomationTypes,WindowsBase
[MDitado]::Rodar()`;

const PRAZO = 6000;
/** Na primeira vez, o Windows ainda prepara o código. */
const PRAZO_LIGANDO = 30_000;
const BLOQUEIOS: ReadonlySet<string> = new Set<Bloqueio>(['senha', 'admin', 'terminal', 'sistema', 'eu', 'sem_campo']);
const em64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');

/** Um PowerShell escondido que só existe enquanto o ditado está ligado. */
export class EscritorDoWindows implements Escritor {
  private p: ChildProcess | null = null;
  private n = 0;
  private quente = false;
  private readonly esperando = new Map<number, (campos: string[]) => void>();

  constructor(private readonly codigo = CSHARP + DITADO_CSHARP) {}

  private ligar(): ChildProcess {
    if (this.p) return this.p;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CODIGO_DITADO, 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: 'pipe' });
    this.p = p;
    this.quente = false;
    const caiu = () => {
      if (this.p !== p) return;
      this.p = null;
      this.soltar();
    };
    p.once('error', caiu);
    p.once('exit', caiu);
    p.stdin!.on('error', () => undefined);
    p.stderr!.resume();
    p.stdin!.write(`${JSON.stringify(this.codigo)}\n0\teu\t${em64(process.execPath)}\n`);
    void (async () => {
      for await (const l of linhas(p)) {
        if (this.p !== p) return;
        this.quente = true;
        const [n, ...campos] = l.split('\t');
        this.esperando.get(Number(n))?.(campos);
      }
    })().catch(() => undefined);
    return p;
  }

  private soltar(): void { for (const f of [...this.esperando.values()]) f(['erro', 'caiu']); }

  private pedir(op: string, ...args: string[]): Promise<string[]> {
    const n = ++this.n;
    return new Promise((ok, falha) => {
      const p = this.ligar();
      const prazo = setTimeout(() => { this.encerrar(); }, this.quente ? PRAZO : PRAZO_LIGANDO);
      this.esperando.set(n, ([tipo, ...campos]) => {
        this.esperando.delete(n);
        clearTimeout(prazo);
        if (tipo === 'ok') ok(campos); else falha(new ErroDitado(campos[0] ?? 'caiu'));
      });
      p.stdin!.write(`${[n, op, ...args].join('\t')}\n`);
    });
  }

  private async olhar(op: 'janela' | 'foco'): Promise<Foco> {
    const [programa = '', campo = '', bloqueio = ''] = await this.pedir(op);
    // Uma resposta que ele não conhece conta como bloqueio.
    return { programa: Buffer.from(programa, 'base64').toString('utf8').slice(0, 60), campo, bloqueio: bloqueio === '' ? '' : BLOQUEIOS.has(bloqueio) ? bloqueio as Bloqueio : 'sistema' };
  }

  janela(): Promise<Foco> { return this.olhar('janela'); }
  foco(): Promise<Foco> { return this.olhar('foco'); }
  async escrever(campo: string, texto: string, junta: boolean): Promise<void> { await this.pedir('escrever', campo, em64(texto), junta ? '1' : '0'); }
  async linha(campo: string, quantas: number): Promise<void> { await this.pedir('linha', campo, String(quantas)); }
  async apagar(campo: string, letras = 0): Promise<void> { await this.pedir('apagar', campo, String(letras)); }

  encerrar(): void {
    const p = this.p;
    this.p = null;
    if (p) encerrar(p);
    this.soltar();
  }
}
