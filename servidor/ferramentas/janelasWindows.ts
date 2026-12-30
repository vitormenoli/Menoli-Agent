/** Janelas do Windows pelas funções do próprio sistema. É C# 5, o que o PowerShell do Windows compila sozinho. */
export const CSHARP = String.raw`using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public class MJanela { public string id, processo, nome, titulo; public int pid; public bool minimizada, protegida, ocupada; }
public class MLugar { public int modo, l, t, r, b; }
public class MFeito { public MLugar antes; public bool ok; }
public static class MJ {
 [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
 [StructLayout(LayoutKind.Sequential)] struct WP { public int len, flags, show, minx, miny, maxx, maxy; public RECT n; }
 [StructLayout(LayoutKind.Sequential)] struct MI { public int len; public RECT mon, area; public int flags; }
 [StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public int tipo; [FieldOffset(8)] public ushort vk; [FieldOffset(12)] public uint flags; }
 delegate bool EW(IntPtr h, IntPtr p); delegate bool EM(IntPtr m, IntPtr dc, IntPtr r, IntPtr p);
 [DllImport("user32")] static extern bool EnumWindows(EW f, IntPtr p);
 [DllImport("user32")] static extern bool EnumChildWindows(IntPtr h, EW f, IntPtr p);
 [DllImport("user32")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr r, EM f, IntPtr p);
 [DllImport("user32")] static extern bool IsWindow(IntPtr h);
 [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32")] static extern bool IsZoomed(IntPtr h);
 [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr h);
 [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint c);
 [DllImport("user32")] static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
 [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32")] static extern bool AttachThreadInput(uint a, uint b, bool sim);
 [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int c);
 [DllImport("user32")] static extern bool GetWindowPlacement(IntPtr h, ref WP p);
 [DllImport("user32")] static extern bool SetWindowPlacement(IntPtr h, ref WP p);
 [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr d, int x, int y, int w, int a, uint f);
 [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
 [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
 [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("user32")] static extern short GetAsyncKeyState(int k);
 [DllImport("user32")] static extern uint SendInput(uint n, INPUT[] i, int t);
 [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int n);
 [DllImport("kernel32")] static extern uint GetCurrentThreadId();
 [DllImport("kernel32")] static extern IntPtr OpenProcess(uint a, bool h, uint pid);
 [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
 [DllImport("advapi32")] static extern bool OpenProcessToken(IntPtr h, uint a, out IntPtr t);
 [DllImport("advapi32")] static extern bool GetTokenInformation(IntPtr t, int c, out int v, int n, out int s);

 static readonly HashSet<string> Sistema = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "taskmgr", "regedit", "mmc", "consent", "credentialuibroker", "sechealthui", "logonui", "lockapp", "startmenuexperiencehost", "shellexperiencehost", "searchhost", "textinputhost", "systemsettings", "useraccountcontrolsettings" };
 static readonly HashSet<string> Casca = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow" };
 static readonly Dictionary<string, string> nomes = new Dictionary<string, string>();

 public static void Preparar() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { } }
 static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
 public static string Classe(IntPtr h) { StringBuilder s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }

 // Na dúvida, protegida: sem acesso ao processo, ele tem mais poder que este app.
 public static bool Protegido(uint pid, out string caminho) {
  caminho = ""; IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return true;
  try {
   StringBuilder s = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageName(h, 0, s, ref n)) caminho = s.ToString();
   IntPtr t; if (caminho == "" || !OpenProcessToken(h, 8, out t)) return true;
   try { int alto, tam; return !GetTokenInformation(t, 20, out alto, 4, out tam) || alto != 0 || Sistema.Contains(Path.GetFileNameWithoutExtension(caminho)); } finally { CloseHandle(t); }
  } finally { CloseHandle(h); }
 }
 // Aplicativos da loja ficam dentro de uma janela de outro programa.
 public static uint Dono(IntPtr h) {
  uint fora = Pid(h); if (Classe(h) != "ApplicationFrameWindow") return fora;
  uint dentro = 0; EnumChildWindows(h, delegate(IntPtr f, IntPtr p) { uint x = Pid(f); if (x != fora) { dentro = x; return false; } return true; }, IntPtr.Zero);
  return dentro;
 }
 public static bool DoSistema(string caminho) { return caminho != "" && Sistema.Contains(Path.GetFileNameWithoutExtension(caminho)); }
 public static string Nome(string caminho) {
  string n; if (nomes.TryGetValue(caminho, out n)) return n;
  try { n = FileVersionInfo.GetVersionInfo(caminho).FileDescription ?? ""; } catch (Exception) { n = ""; }
  nomes[caminho] = n; return n;
 }
 public static MJanela[] Listar() {
  List<MJanela> r = new List<MJanela>();
  EnumWindows(delegate(IntPtr h, IntPtr p) {
   if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero || (GetWindowLong(h, -20) & 0x80) != 0 || Casca.Contains(Classe(h))) return true;
   int escondida; if (DwmGetWindowAttribute(h, 14, out escondida, 4) == 0 && escondida != 0) return true;
   StringBuilder s = new StringBuilder(512); GetWindowText(h, s, 512); if (s.Length == 0) return true;
   uint dono = Dono(h); string caminho = ""; bool prot = dono == 0 || Protegido(dono, out caminho);
   MJanela j = new MJanela(); j.id = h.ToInt64().ToString(); j.pid = (int)Pid(h); j.titulo = s.ToString();
   j.processo = Path.GetFileNameWithoutExtension(caminho); j.nome = caminho == "" ? "Janela do sistema" : Nome(caminho);
   j.minimizada = IsIconic(h); j.ocupada = !IsWindowEnabled(h); j.protegida = prot; r.Add(j); return true;
  }, IntPtr.Zero);
  return r.ToArray();
 }
 // O número de uma janela pode ser reaproveitado, então o dono é conferido em toda ação.
 static IntPtr Achar(string id, int pid) {
  IntPtr h = new IntPtr(long.Parse(id)); string c; if (!IsWindow(h) || Pid(h) != (uint)pid) throw new Exception("sumiu");
  uint dono = Dono(h); if (Casca.Contains(Classe(h)) || dono == 0 || Protegido(dono, out c)) throw new Exception("protegida");
  if (IsHungAppWindow(h)) throw new Exception("travada");
  return h;
 }
 static WP Lugar(IntPtr h) { WP p = new WP(); p.len = Marshal.SizeOf(typeof(WP)); GetWindowPlacement(h, ref p); return p; }
 static MI Monitor(IntPtr m) { MI i = new MI(); i.len = Marshal.SizeOf(typeof(MI)); GetMonitorInfo(m, ref i); return i; }
 static void Normal(IntPtr h) { for (int i = 0; i < 2 && (IsIconic(h) || IsZoomed(h)); i++) ShowWindow(h, IsZoomed(h) ? 9 : 4); }
 static bool Frente(IntPtr h) {
  if (IsIconic(h)) ShowWindow(h, 9);
  SetForegroundWindow(h);
  if (GetForegroundWindow() != h) {
   uint x, eu = GetCurrentThreadId(), outro = GetWindowThreadProcessId(GetForegroundWindow(), out x);
   bool preso = outro != 0 && outro != eu && AttachThreadInput(eu, outro, true);
   try { BringWindowToTop(h); SetForegroundWindow(h); } finally { if (preso) AttachThreadInput(eu, outro, false); }
  }
  for (int i = 0; i < 10; i++) { if (GetForegroundWindow() == h) return true; Thread.Sleep(30); }
  return false;
 }
 static void Por(IntPtr h, int x, int y, int w, int a) {
  SetWindowPos(h, IntPtr.Zero, x, y, w, a, 0x10);
  // A borda invisível do Windows deixaria um vão entre as janelas.
  RECT f, d; if (!GetWindowRect(h, out f) || DwmGetWindowAttribute(h, 9, out d, 16) != 0) return;
  int e = d.l - f.l, c = d.t - f.t, dir = f.r - d.r, b = f.b - d.b;
  if (e < 0 || c < 0 || dir < 0 || b < 0 || e > 40 || c > 40 || dir > 40 || b > 40) return;
  SetWindowPos(h, IntPtr.Zero, x - e, y - c, w + e + dir, a + c + b, 0x10);
 }
 public static MFeito Mover(string id, int pid, string acao) {
  IntPtr h = Achar(id, pid); WP p = Lugar(h); MFeito r = new MFeito(); r.ok = true; r.antes = new MLugar();
  r.antes.modo = p.show; r.antes.l = p.n.l; r.antes.t = p.n.t; r.antes.r = p.n.r; r.antes.b = p.n.b;
  if (acao == "frente") r.ok = Frente(h);
  else if (acao == "minimizar") ShowWindow(h, 7);
  else if (acao == "maximizar") ShowWindow(h, 3);
  else if (acao == "restaurar") Normal(h);
  else if (acao == "esquerda" || acao == "direita") {
   RECT a = Monitor(MonitorFromWindow(h, 2)).area; Normal(h); int meio = (a.r - a.l) / 2;
   Por(h, acao == "esquerda" ? a.l : a.l + meio, a.t, acao == "esquerda" ? meio : a.r - a.l - meio, a.b - a.t);
  } else if (acao == "outro_monitor") {
   List<IntPtr> ms = new List<IntPtr>(); EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, IntPtr q, IntPtr z) { ms.Add(m); return true; }, IntPtr.Zero);
   if (ms.Count < 2) throw new Exception("um_monitor");
   IntPtr aqui = MonitorFromWindow(h, 2); RECT de = Monitor(aqui).area, pa = Monitor(ms[(ms.IndexOf(aqui) + 1) % ms.Count]).area;
   bool cheia = IsZoomed(h) || (p.flags & 2) != 0 && IsIconic(h); Normal(h); RECT w; GetWindowRect(h, out w);
   int larg = Math.Min(w.r - w.l, pa.r - pa.l), alt = Math.Min(w.b - w.t, pa.b - pa.t);
   int x = Math.Max(pa.l, Math.Min(pa.l + w.l - de.l, pa.r - larg)), y = Math.Max(pa.t, Math.Min(pa.t + w.t - de.t, pa.b - alt));
   SetWindowPos(h, IntPtr.Zero, x, y, larg, alt, 0x10); if (cheia) ShowWindow(h, 3);
  } else throw new Exception("acao");
  return r;
 }
 public static bool Repor(string id, int pid, int modo, int l, int t, int r, int b) {
  IntPtr h = Achar(id, pid); WP p = Lugar(h); p.flags = 0; p.show = modo == 2 ? 7 : modo == 3 ? 3 : 4; p.n.l = l; p.n.t = t; p.n.r = r; p.n.b = b; SetWindowPlacement(h, ref p); return true;
 }
 public static bool Fechar(string id, int pid) { PostMessage(Achar(id, pid), 0x10, IntPtr.Zero, IntPtr.Zero); return true; }
 public static bool Aberta(string id, int pid) { IntPtr h = new IntPtr(long.Parse(id)); return IsWindow(h) && Pid(h) == (uint)pid && IsWindowVisible(h); }
 static INPUT Tecla(ushort vk, bool solta) { INPUT i = new INPUT(); i.tipo = 1; i.vk = vk; i.flags = solta ? 2u : 0u; return i; }
 // Só estes quatro atalhos existem. Texto nunca é digitado.
 public static bool Aba(string id, int pid, string acao) {
  IntPtr h = Achar(id, pid); ushort k = acao == "nova" ? (ushort)0x54 : acao == "fechar" ? (ushort)0x57 : acao == "proxima" || acao == "anterior" ? (ushort)9 : (ushort)0; if (k == 0) throw new Exception("acao");
  foreach (int m in new int[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }) if ((GetAsyncKeyState(m) & 0x8000) != 0) throw new Exception("teclas");
  if (!Frente(h)) throw new Exception("sem_foco");
  List<INPUT> e = new List<INPUT>(); bool volta = acao == "anterior";
  e.Add(Tecla(0x11, false)); if (volta) e.Add(Tecla(0x10, false)); e.Add(Tecla(k, false)); e.Add(Tecla(k, true)); if (volta) e.Add(Tecla(0x10, true)); e.Add(Tecla(0x11, true));
  if (GetForegroundWindow() != h) throw new Exception("sem_foco");
  return SendInput((uint)e.Count, e.ToArray(), Marshal.SizeOf(typeof(INPUT))) == e.Count;
 }
}`;

/** A primeira linha é o C#, que não cabe na linha de comando. Depois, lê um pedido por linha e responde um JSON por linha. Fecha sozinho quando o app fecha. */
export const CODIGO_WINDOWS = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition (ConvertFrom-Json ([Console]::In.ReadLine()))
while($null -ne ($linha=[Console]::In.ReadLine())){
$q=$null
try{
$q=ConvertFrom-Json $linha;[MJ]::Preparar()
$r=switch($q.op){
'listar'{,[MJ]::Listar()}
'mover'{[MJ]::Mover($q.id,$q.pid,$q.acao)}
'repor'{[MJ]::Repor($q.id,$q.pid,$q.modo,$q.l,$q.t,$q.r,$q.b)}
'fechar'{[MJ]::Fechar($q.id,$q.pid)}
'aberta'{[MJ]::Aberta($q.id,$q.pid)}
'aba'{[MJ]::Aba($q.id,$q.pid,$q.acao)}
default{throw 'acao'}}
if($q.op -eq 'listar'){$r=@($r)}
$s=@{n=$q.n;ok=$true;r=$r}
}catch{$s=@{n=$q.n;ok=$false;erro=$_.Exception.GetBaseException().Message}}
[Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 5 $s))
}`;
