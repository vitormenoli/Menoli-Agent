import { ErroDaMao, TECLAS, type Clique, type Lugar, type Mexedor, type NoPonto, type Recusa, type Vista } from '../nucleo/maozinha';
import { AjudanteDoWindows } from './ajudanteWindows';
import { DITADO_CSHARP } from './escritorWindows';
import { CSHARP } from './ferramentas/janelasWindows';

/**
 * Vê, clica e escreve com o mouse e o teclado de verdade. Em cada ação, a janela esperada tem que estar ali naquele instante.
 * As travas de campo e a lista de terminais são as mesmas do ditado: por isso a classe dele vem junto, em duas partes.
 */
export const MAOZINHA_CSHARP = String.raw`
public static partial class MDitado {
 [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
 [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
 [StructLayout(LayoutKind.Sequential)] struct MI { public int len; public RECT mon, area; public int flags; }
 [StructLayout(LayoutKind.Explicit, Size = 40)] struct TOQUE { [FieldOffset(0)] public int tipo; [FieldOffset(8)] public int dx; [FieldOffset(12)] public int dy; [FieldOffset(16)] public int dado; [FieldOffset(20)] public uint mflags; [FieldOffset(8)] public ushort vk; [FieldOffset(10)] public ushort scan; [FieldOffset(12)] public uint tflags; }
 delegate bool EW(IntPtr h, IntPtr p); delegate bool EM(IntPtr m, IntPtr dc, IntPtr r, IntPtr p);
 [DllImport("user32")] static extern bool EnumWindows(EW f, IntPtr p);
 [DllImport("user32")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr r, EM f, IntPtr p);
 [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
 [DllImport("user32")] static extern IntPtr MonitorFromRect(ref RECT r, uint f);
 [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32")] static extern IntPtr WindowFromPoint(PT p);
 [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr h, uint f);
 [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32")] static extern bool GetCursorPos(out PT p);
 [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
 [DllImport("user32")] static extern int GetSystemMetrics(int i);
 [DllImport("user32")] static extern uint MapVirtualKey(uint c, uint t);
 [DllImport("user32", EntryPoint = "SendInput")] static extern uint Tocar(uint n, TOQUE[] t, int tam);
 [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
 [DllImport("user32")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r);
 [DllImport("user32")] static extern IntPtr GetDlgItem(IntPtr h, int id);
 [DllImport("winmm")] static extern uint timeBeginPeriod(uint n);
 [DllImport("winmm")] static extern uint timeEndPeriod(uint n);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int n);

 static readonly HashSet<string> Fundo = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow" };
 // "Título do cartão", de um quadro de tarefas, não é segredo: só o que identifica um cartão de pagamento.
 static readonly System.Text.RegularExpressions.Regex Cartao = new System.Text.RegularExpressions.Regex(@"n[uú]mero d[oe] cart[aã]o|cart[aã]o de (cr[eé]dito|d[eé]bito)|(nome|validade|vencimento|c[oó]digo).{0,20}cart[aã]o|\b(card|cc|credit card)[ -]?(number|num|exp|csc|holder)|(validade|vencimento|expir\w+).{0,12}\bmm\b|^\s*mm ?/ ?(aa|yy)|\biban\b|c[oó]digo de \d|\b\d[ -]?(digit|d[ií]gitos?)\b.*(code|c[oó]digo)|one.?time|(c[oó]digo|code).{0,20}(sms|e-?mail|autentica|verif)", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
 static readonly System.Text.RegularExpressions.Regex Numero = new System.Text.RegularExpressions.Regex(@"^\s*(\d[ -]?){13,19}\s*$");

 // ---- janelas ----
 class Vista1 { public IntPtr h; public RECT r; public string titulo, programa; public uint pid; public bool protegida, eu, terminal, passa, fundo; }
 static string Texto(IntPtr h) { StringBuilder s = new StringBuilder(400); GetWindowText(h, s, 400); return s.ToString(); }
 static RECT Borda(IntPtr h) { RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r); return r; }
 static Vista1 Ver(IntPtr h) {
  Vista1 v = new Vista1(); v.h = h; v.titulo = Texto(h); v.r = Borda(h); string caminho = "", classe = MJ.Classe(h);
  uint dono = MJ.Dono(h); v.pid = dono; v.protegida = dono == 0 || MJ.Protegido(dono, out caminho);
  string exe = Path.GetFileNameWithoutExtension(caminho); v.programa = exe;
  v.eu = caminho != "" && string.Equals(caminho, eu, StringComparison.OrdinalIgnoreCase);
  v.terminal = Terminais.Contains(exe) || classe == "ConsoleWindowClass" || classe == "CASCADIA_HOSTING_WINDOW_CLASS" || classe == "PseudoConsoleWindow";
  v.passa = (GetWindowLong(h, -20) & 0x20) != 0; v.fundo = Fundo.Contains(classe); return v;
 }
 static bool AVista(IntPtr h) { int k; return IsWindowVisible(h) && !IsIconic(h) && !(DwmGetWindowAttribute(h, 14, out k, 4) == 0 && k != 0); }
 // Da frente para trás. O desenho da mãozinha e a faixa do Menoli, que deixam o clique passar, não contam.
 static List<Vista1> Janelas() {
  List<Vista1> l = new List<Vista1>();
  EnumWindows(delegate(IntPtr h, IntPtr p) { if (!AVista(h) || Texto(h) == "") return true; RECT r = Borda(h); if (r.r <= r.l || r.b <= r.t) return true; Vista1 v = Ver(h); if (!v.eu || !v.passa) l.Add(v); return true; }, IntPtr.Zero);
  return l;
 }
 // Um menu ou uma lista aberta é uma janela sem título. Para a IA, ela é parte da janela que abriu.
 static IntPtr Titular(IntPtr h) {
  if (h == IntPtr.Zero) return h; h = GetAncestor(h, 2); if (Texto(h) != "" || Fundo.Contains(MJ.Classe(h))) return h;
  IntPtr dona = GetAncestor(h, 3); if (dona != IntPtr.Zero && dona != h && Texto(dona) != "") return dona;
  uint a, b; IntPtr f = GetAncestor(GetForegroundWindow(), 3); GetWindowThreadProcessId(h, out a); GetWindowThreadProcessId(f, out b); return f != IntPtr.Zero && a == b && Texto(f) != "" ? f : h;
 }
 // O Windows diz em quem o clique cairia, e já pula as janelas que deixam ele passar.
 static IntPtr NoPonto(int x, int y) { PT p; p.x = x; p.y = y; return Titular(WindowFromPoint(p)); }

 static List<RECT> Monitores() {
  List<RECT> l = new List<RECT>(); EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, IntPtr r, IntPtr p) { MI i = new MI(); i.len = Marshal.SizeOf(typeof(MI)); if (GetMonitorInfo(m, ref i)) l.Add(i.mon); return true; }, IntPtr.Zero);
  l.Sort(delegate(RECT a, RECT b) { return a.l != b.l ? a.l.CompareTo(b.l) : a.t.CompareTo(b.t); }); return l;
 }
 static bool Cruza(RECT a, RECT b) { return a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b; }

 // ---- JSON ----
 static void Str(StringBuilder s, string t, int max) {
  s.Append('"'); int n = 0;
  foreach (char c in t) { if (n++ >= max) break; if (c == '"' || c == '\\') s.Append('\\').Append(c); else if (char.IsControl(c)) s.Append(' '); else if (char.IsSurrogate(c) || c > 0x7e) s.Append("\\u").Append(((int)c).ToString("x4")); else s.Append(c); }
  s.Append('"');
 }
 static void Onde(StringBuilder s, RECT r) { s.Append("{\"x\":").Append(r.l).Append(",\"y\":").Append(r.t).Append(",\"l\":").Append(r.r - r.l).Append(",\"a\":").Append(r.b - r.t).Append('}'); }
 static void Json(StringBuilder s, Vista1 v) {
  s.Append("{\"id\":\"").Append(v.h.ToInt64()).Append("\",\"pid\":").Append(v.pid).Append(",\"programa\":"); Str(s, v.programa, 60); s.Append(",\"titulo\":"); Str(s, v.titulo, 200);
  s.Append(",\"protegida\":").Append(v.protegida ? "true" : "false").Append(",\"eu\":").Append(v.eu ? "true" : "false").Append(",\"area\":"); Onde(s, v.r); s.Append('}');
 }
 class Alvo1 { public string tipo, nome, valor; public RECT r; public bool segredo; }
 static void Json(StringBuilder s, Alvo1 a) {
  s.Append("{\"tipo\":\"").Append(a.tipo).Append("\",\"nome\":"); Str(s, a.nome, 120); s.Append(",\"area\":"); Onde(s, a.r);
  if (a.segredo) s.Append(",\"segredo\":true"); else if (a.valor != null) { s.Append(",\"valor\":"); Str(s, a.valor, 200); }
  s.Append('}');
 }

 // ---- alvos ----
 static readonly Dictionary<int, string> Tipos = new Dictionary<int, string>();
 static System.Windows.Automation.CacheRequest pedido; static System.Windows.Automation.Condition querem;
 static void PrepararAlvos() {
  if (pedido != null) return;
  object[] t = { System.Windows.Automation.ControlType.Button, "botao", System.Windows.Automation.ControlType.SplitButton, "botao", System.Windows.Automation.ControlType.Hyperlink, "link", System.Windows.Automation.ControlType.Edit, "campo", System.Windows.Automation.ControlType.Document, "campo", System.Windows.Automation.ControlType.CheckBox, "caixa", System.Windows.Automation.ControlType.RadioButton, "opcao", System.Windows.Automation.ControlType.TabItem, "aba", System.Windows.Automation.ControlType.MenuItem, "menu", System.Windows.Automation.ControlType.ListItem, "item", System.Windows.Automation.ControlType.TreeItem, "item", System.Windows.Automation.ControlType.DataItem, "item", System.Windows.Automation.ControlType.ComboBox, "lista", System.Windows.Automation.ControlType.Slider, "outro", System.Windows.Automation.ControlType.Spinner, "outro" };
  List<System.Windows.Automation.Condition> c = new List<System.Windows.Automation.Condition>();
  for (int i = 0; i < t.Length; i += 2) { System.Windows.Automation.ControlType k = (System.Windows.Automation.ControlType)t[i]; Tipos[k.Id] = (string)t[i + 1]; c.Add(new System.Windows.Automation.PropertyCondition(System.Windows.Automation.AutomationElement.ControlTypeProperty, k)); }
  querem = new System.Windows.Automation.AndCondition(new System.Windows.Automation.PropertyCondition(System.Windows.Automation.AutomationElement.IsOffscreenProperty, false), new System.Windows.Automation.PropertyCondition(System.Windows.Automation.AutomationElement.IsEnabledProperty, true), new System.Windows.Automation.OrCondition(c.ToArray()));
  System.Windows.Automation.CacheRequest p = new System.Windows.Automation.CacheRequest(); p.AutomationElementMode = System.Windows.Automation.AutomationElementMode.None; p.TreeFilter = System.Windows.Automation.Automation.RawViewCondition;
  foreach (System.Windows.Automation.AutomationProperty x in new System.Windows.Automation.AutomationProperty[] { System.Windows.Automation.AutomationElement.ControlTypeProperty, System.Windows.Automation.AutomationElement.NameProperty, System.Windows.Automation.AutomationElement.AutomationIdProperty, System.Windows.Automation.AutomationElement.BoundingRectangleProperty, System.Windows.Automation.AutomationElement.IsPasswordProperty, System.Windows.Automation.AutomationElement.IsKeyboardFocusableProperty, System.Windows.Automation.ValuePattern.ValueProperty, System.Windows.Automation.ValuePattern.IsReadOnlyProperty, System.Windows.Automation.TogglePattern.ToggleStateProperty, System.Windows.Automation.SelectionItemPattern.IsSelectedProperty }) p.Add(x);
  pedido = p;
 }
 static object Guardado(System.Windows.Automation.AutomationElement e, System.Windows.Automation.AutomationProperty p) { object v = e.GetCachedPropertyValue(p, true); return v == System.Windows.Automation.AutomationElement.NotSupported ? null : v; }
 static Alvo1 Alvo(System.Windows.Automation.AutomationElement e) {
  System.Windows.Automation.AutomationElement.AutomationElementInformation c = e.Cached; string tipo; if (c.ControlType == null || !Tipos.TryGetValue(c.ControlType.Id, out tipo)) return null;
  System.Windows.Rect q = c.BoundingRectangle; if (q.IsEmpty || double.IsInfinity(q.Width) || q.Width < 3 || q.Height < 3) return null;
  Alvo1 a = new Alvo1(); a.tipo = tipo; a.nome = (c.Name ?? "").Trim(); a.r.l = (int)q.Left; a.r.t = (int)q.Top; a.r.r = (int)q.Right; a.r.b = (int)q.Bottom;
  if (tipo == "campo" || tipo == "lista") {
   object soLe = c.IsPassword ? null : Guardado(e, System.Windows.Automation.ValuePattern.IsReadOnlyProperty);
   // A página inteira também se chama "documento": só interessa o que recebe texto.
   if (c.ControlType == System.Windows.Automation.ControlType.Document && !Equals(soLe, false)) return null;
   string id = (c.AutomationId ?? "").Replace('_', ' ').Replace('-', ' '), v = null;
   // O Windows recusa contar o que há em um campo de senha, e a recusa chega como erro.
   if (!c.IsPassword) try { v = Guardado(e, System.Windows.Automation.ValuePattern.ValueProperty) as string; } catch (Exception) { }
   bool documento = c.ControlType == System.Windows.Automation.ControlType.Document;
   a.segredo = c.IsPassword || !documento && (Segredo.IsMatch(a.nome) || Segredo.IsMatch(id) || Cartao.IsMatch(a.nome) || Cartao.IsMatch(id)) || v != null && Numero.IsMatch(v);
   if (!a.segredo && !string.IsNullOrEmpty(v)) a.valor = v;
  } else {
   object marcada = Guardado(e, System.Windows.Automation.TogglePattern.ToggleStateProperty), escolhida = Guardado(e, System.Windows.Automation.SelectionItemPattern.IsSelectedProperty);
   if (tipo == "caixa" && marcada != null) a.valor = Equals(marcada, System.Windows.Automation.ToggleState.On) ? "marcada" : "desmarcada";
   else if ((tipo == "opcao" || tipo == "aba") && Equals(escolhida, true)) a.valor = "escolhida";
  }
  return a;
 }

 static Thread perguntando;
 // Um programa que não responde não pode segurar a mão. Quem ainda espera por ele não atrapalha: a próxima pergunta só desiste.
 static bool ComPrazo(int ms, ThreadStart f) {
  if (perguntando != null && perguntando.IsAlive && !perguntando.Join(Math.Min(ms, 200))) return false;
  Thread t = new Thread(delegate() { try { MJ.Preparar(); f(); } catch (Exception) { } }); t.IsBackground = true; t.SetApartmentState(ApartmentState.MTA); perguntando = t; t.Start(); return t.Join(ms);
 }
 static RECT Corta(RECT a, RECT b) { RECT r; r.l = Math.Max(a.l, b.l); r.t = Math.Max(a.t, b.t); r.r = Math.Min(a.r, b.r); r.b = Math.Min(a.b, b.b); return r; }
 static List<Alvo1> Alvos(Vista1 j, RECT monitor) {
  List<Alvo1> l = new List<Alvo1>(); RECT dentro = Corta(j.r, monitor); IntPtr h = j.h;
  ComPrazo(1200, delegate() {
   PrepararAlvos(); System.Windows.Automation.AutomationElement raiz = System.Windows.Automation.AutomationElement.FromHandle(h);
   using (pedido.Activate()) foreach (System.Windows.Automation.AutomationElement e in raiz.FindAll(System.Windows.Automation.TreeScope.Descendants, querem)) {
    Alvo1 a; try { a = Alvo(e); } catch (Exception) { continue; } if (a == null) continue; a.r = Corta(a.r, dentro); if (a.r.r - a.r.l < 3 || a.r.b - a.r.t < 3) continue;
    lock (l) { if (l.Count >= 120) return; l.Add(a); }
   }
  });
  lock (l) return new List<Alvo1>(l);
 }
 static Alvo1 AlvoEm(int x, int y, int prazo) {
  Alvo1 achado = null;
  ComPrazo(prazo, delegate() {
   PrepararAlvos(); System.Windows.Automation.AutomationElement e = System.Windows.Automation.AutomationElement.FromPoint(new System.Windows.Point(x, y));
   System.Windows.Automation.CacheRequest p = pedido.Clone(); p.AutomationElementMode = System.Windows.Automation.AutomationElementMode.Full;
   // O texto dentro de um botão não é o botão: sobe até algo em que se clica.
   for (int i = 0; e != null && i < 6; i++) { e = e.GetUpdatedCache(p); Alvo1 a = Alvo(e); if (a != null) { achado = a; return; } e = System.Windows.Automation.TreeWalker.ControlViewWalker.GetParent(e); }
  });
  return achado;
 }

 static string Olhar(int n, bool comAlvos) {
  List<Vista1> todas = Janelas(); List<RECT> ms = Monitores(); int i = n - 1; if (ms.Count == 0 || i >= ms.Count) throw new Exception("acao");
  if (i < 0) {
   i = 0; Vista1 f = todas.Find(delegate(Vista1 v) { return !v.eu && !v.passa && !v.fundo; }); RECT r = f == null ? new RECT() : f.r; MI mi = new MI(); mi.len = Marshal.SizeOf(typeof(MI));
   GetMonitorInfo(MonitorFromRect(ref r, 1), ref mi); for (int k = 0; k < ms.Count; k++) if (ms[k].l == mi.mon.l && ms[k].t == mi.mon.t) i = k;
  }
  RECT m = ms[i]; int w = m.r - m.l, a = m.b - m.t; string foto;
  using (System.Drawing.Bitmap g = new System.Drawing.Bitmap(w, a, System.Drawing.Imaging.PixelFormat.Format32bppRgb)) {
   using (System.Drawing.Graphics d = System.Drawing.Graphics.FromImage(g)) d.CopyFromScreen(m.l, m.t, 0, 0, g.Size);
   double e = Math.Min(1, 1600.0 / Math.Max(w, a)); int nw = (int)Math.Round(w * e), na = (int)Math.Round(a * e);
   using (System.Drawing.Bitmap p = new System.Drawing.Bitmap(nw, na, System.Drawing.Imaging.PixelFormat.Format24bppRgb)) {
    using (System.Drawing.Graphics d = System.Drawing.Graphics.FromImage(p)) { d.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear; d.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.Half; d.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy; d.DrawImage(g, new System.Drawing.Rectangle(0, 0, nw, na)); }
    using (MemoryStream o = new MemoryStream()) using (System.Drawing.Imaging.EncoderParameters q = new System.Drawing.Imaging.EncoderParameters(1)) {
     q.Param[0] = new System.Drawing.Imaging.EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 80L);
     p.Save(o, Array.Find(System.Drawing.Imaging.ImageCodecInfo.GetImageEncoders(), delegate(System.Drawing.Imaging.ImageCodecInfo c) { return c.MimeType == "image/jpeg"; }), q); foto = Convert.ToBase64String(o.ToArray());
    }
   }
  }
  // De novo depois da foto: uma janela que abriu no meio também aparece na lista.
  List<Vista1> depois = Janelas(); foreach (Vista1 v in todas) if (!depois.Exists(delegate(Vista1 x) { return x.h == v.h; })) depois.Add(v);
  List<Vista1> aqui = depois.FindAll(delegate(Vista1 v) { return Cruza(v.r, m); }); Vista1 frente = aqui.Find(delegate(Vista1 v) { return !v.eu && !v.passa && !v.fundo; });
  List<Alvo1> alvos = comAlvos && frente != null && !frente.protegida ? Alvos(frente, m) : new List<Alvo1>();
  StringBuilder s = new StringBuilder("{\"monitor\":"); s.Append(i + 1).Append(",\"monitores\":").Append(ms.Count).Append(",\"area\":"); Onde(s, m);
  s.Append(",\"janelas\":["); for (int k = 0; k < aqui.Count; k++) { if (k > 0) s.Append(','); Json(s, aqui[k]); }
  s.Append("],\"alvos\":["); for (int k = 0; k < alvos.Count; k++) { if (k > 0) s.Append(','); Json(s, alvos[k]); }
  return "\t" + s.Append("]}").ToString() + "\t" + foto;
 }
 static string Ponto(int x, int y) {
  IntPtr h = NoPonto(x, y); Vista1 v = h == IntPtr.Zero ? null : Ver(h); Alvo1 a = v == null || v.protegida ? null : AlvoEm(x, y, 500); return Par(v, a);
 }
 static string Par(Vista1 v, Alvo1 a) {
  StringBuilder s = new StringBuilder("{\"janela\":"); if (v == null) s.Append("null"); else Json(s, v); s.Append(",\"alvo\":"); if (a == null) s.Append("null"); else Json(s, a); return "\t" + s.Append('}').ToString();
 }

 // Só as caixas de diálogo do próprio Windows contam qual botão o Enter aperta.
 static string Padrao(IntPtr h) {
  IntPtr r; if (MJ.Classe(h) != "#32770" || SendMessageTimeout(h, 0x400, IntPtr.Zero, IntPtr.Zero, 2, 100, out r) == IntPtr.Zero) return "";
  long v = r.ToInt64(); IntPtr b = (v >> 16 & 0xFFFF) == 0x534B ? GetDlgItem(h, (int)(v & 0xFFFF)) : IntPtr.Zero; return b == IntPtr.Zero ? "" : Texto(b).Replace("&", "").Trim();
 }
 // O que está em foco pode ser de um tipo que não interessa ao olhar, mas o Enter e o espaço apertam do mesmo jeito.
 static string FocoDaMao() {
  IntPtr h = Titular(GetForegroundWindow()); Vista1 v = h == IntPtr.Zero ? null : Ver(h); Alvo1 a = null;
  if (v != null && !v.protegida) ComPrazo(600, delegate() {
   PrepararAlvos(); System.Windows.Automation.AutomationElement e = EmFoco(h); if (e == null) return; e = e.GetUpdatedCache(pedido); Alvo1 x = Alvo(e);
   System.Windows.Automation.ControlType k = e.Cached.ControlType;
   if (x == null && k != System.Windows.Automation.ControlType.Document && k != System.Windows.Automation.ControlType.Window && k != System.Windows.Automation.ControlType.Pane) {
    System.Windows.Rect q = e.Cached.BoundingRectangle; if (q.IsEmpty || double.IsInfinity(q.Width)) return; x = new Alvo1(); x.tipo = "outro"; x.nome = (e.Cached.Name ?? "").Trim(); x.r.l = (int)q.Left; x.r.t = (int)q.Top; x.r.r = (int)q.Right; x.r.b = (int)q.Bottom;
   }
   a = x;
  });
  string par = Par(v, a), padrao = v == null || v.protegida ? "" : Padrao(h); if (padrao == "") return par;
  StringBuilder s = new StringBuilder(par, 0, par.Length - 1, par.Length + 80); s.Append(",\"padrao\":"); Str(s, padrao, 120); return s.Append('}').ToString();
 }
 static readonly HashSet<long> acordados = new HashSet<long>();
 // O navegador só conta onde está o campo depois da primeira pergunta: na primeira vez em cada janela, insiste um pouco.
 static System.Windows.Automation.AutomationElement EmFoco(IntPtr h) {
  string classe = MJ.Classe(h); bool insiste = (classe.StartsWith("Chrome_") || classe.StartsWith("Mozilla")) && acordados.Add(h.ToInt64()); System.Windows.Automation.AutomationElement e;
  for (int i = 0; ; i++) { e = System.Windows.Automation.AutomationElement.FocusedElement; if (!insiste || i >= 4 || e != null && e.Current.ControlType != System.Windows.Automation.ControlType.Document && e.Current.ControlType != System.Windows.Automation.ControlType.Pane) return e; Thread.Sleep(90); }
 }

 // ---- mouse e teclado ----
 static volatile bool parar; static readonly object trava = new object(); static uint preso; static readonly List<ushort> teclasPresas = new List<ushort>();
 static readonly bool trocado = GetSystemMetrics(23) != 0;
 static void Um(TOQUE t) { if (Tocar(1, new TOQUE[] { t }, 40) != 1) throw new Exception("barrado"); }
 static TOQUE Mouse(uint f, int dado) { TOQUE t = new TOQUE(); t.mflags = f; t.dado = dado; return t; }
 static void Ir(int x, int y) {
  int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), va = GetSystemMetrics(79); TOQUE t = Mouse(0xC001, 0);
  t.dx = (int)(((x - vx) * 65536L + 32768) / vw); t.dy = (int)(((y - vy) * 65536L + 32768) / va); Um(t);
  PT p; if (GetCursorPos(out p) && (p.x != x || p.y != y)) SetCursorPos(x, y);
 }
 static void Descer(bool direito) { bool d = direito != trocado; lock (trava) { if (parar) throw new Exception("ocupado"); preso = d ? 0x10u : 4u; Um(Mouse(d ? 8u : 2u, 0)); } }
 static void Subir() { lock (trava) { if (preso != 0) { uint s = preso; preso = 0; Tocar(1, new TOQUE[] { Mouse(s, 0) }, 40); } } }
 static TOQUE Botao(ushort vk, bool solta) {
  TOQUE t = new TOQUE(); t.tipo = 1; t.vk = vk; t.scan = (ushort)MapVirtualKey(vk, 0);
  // Setas, Home, End e Delete dividem o código com o teclado numérico.
  t.tflags = (solta ? 2u : 0u) | (vk >= 0x21 && vk <= 0x28 || vk == 0x2E ? 1u : 0u); return t;
 }
 static void Apertar(ushort vk) { lock (trava) { if (parar) throw new Exception("ocupado"); teclasPresas.Add(vk); Um(Botao(vk, false)); } }
 static void Largar() { lock (trava) { for (int i = teclasPresas.Count - 1; i >= 0; i--) Tocar(1, new TOQUE[] { Botao(teclasPresas[i], true) }, 40); teclasPresas.Clear(); } }
 static void SoltarTudo() { Subir(); Largar(); }
 // Depois de uma queda ninguém sabe o que ficou preso: solta o que o Windows ainda vê apertado.
 static void Resgatar() {
  SoltarTudo(); foreach (int k in new int[] { 1, 2 }) if ((GetAsyncKeyState(k) & 0x8000) != 0) { bool d = (k == 2) != trocado; Tocar(1, new TOQUE[] { Mouse(d ? 0x10u : 4u, 0) }, 40); }
  foreach (int k in new int[] { 0xA0, 0xA2 }) if ((GetAsyncKeyState(k) & 0x8000) != 0) Tocar(1, new TOQUE[] { Botao((ushort)k, true) }, 40);
 }
 static void EsperarLivre() {
  for (int i = 0; ; i++) {
   if (parar) throw new Exception("ocupado"); bool usa = Presa(); foreach (int k in new int[] { 1, 2, 4, 5, 6 }) usa |= (GetAsyncKeyState(k) & 0x8000) != 0;
   if (!usa) return; if (i >= 40) throw new Exception("ocupado"); Thread.Sleep(50);
  }
 }
 static void Dormir(int ms) { for (int i = 0; i < ms; i += 10) { if (parar) throw new Exception("ocupado"); Thread.Sleep(10); } }
 static Vista1 Esperada(int x, int y, string id) {
  IntPtr h = NoPonto(x, y); if (h == IntPtr.Zero) throw new Exception("mudou"); Vista1 v = Ver(h);
  if (v.eu) throw new Exception("eu"); if (v.protegida) throw new Exception("protegida"); if (h.ToInt64().ToString() != id) throw new Exception("mudou"); return v;
 }
 static void SemSegredo(int x, int y) { Alvo1 a = AlvoEm(x, y, 400); if (a != null && a.segredo) throw new Exception("segredo"); }
 // Faz com o mouse da pessoa emprestado. Se ela mexer nele no meio, fica onde ela deixou.
 static void Emprestar(int fx, int fy, ThreadStart f) { PT antes, agora; bool sei = GetCursorPos(out antes); try { f(); } finally { Subir(); if (sei && GetCursorPos(out agora) && Math.Abs(agora.x - fx) < 3 && Math.Abs(agora.y - fy) < 3) SetCursorPos(antes.x, antes.y); } }

 static void Clicar(int x, int y, string jeito, string id) {
  if (jeito != "um" && jeito != "dois" && jeito != "direito") throw new Exception("acao"); bool direito = jeito == "direito";
  Vista1 v = Esperada(x, y, id); if (direito && v.terminal) throw new Exception("terminal"); SemSegredo(x, y); EsperarLivre();
  Emprestar(x, y, delegate() {
   Ir(x, y); Dormir(40); Esperada(x, y, id); int n = jeito == "dois" ? 2 : 1;
   for (int i = 0; i < n; i++) { if (i > 0) Dormir(60); Descer(direito); Dormir(40); Subir(); }
   Dormir(60);
  });
 }
 static void Rolar(int x, int y, int passos, bool deLado, string id) {
  if (passos == 0 || Math.Abs(passos) > 30) throw new Exception("acao"); Esperada(x, y, id); EsperarLivre();
  Emprestar(x, y, delegate() {
   Ir(x, y); Dormir(30); Esperada(x, y, id); int um = (passos > 0) == deLado ? 120 : -120;
   for (int i = 0; i < Math.Abs(passos); i++) { if (parar) throw new Exception("ocupado"); Um(Mouse(deLado ? 0x1000u : 0x800u, um)); Dormir(20); }
   Dormir(60);
  });
 }
 static void Arrastar(int x, int y, int ax, int ay, int ms, string id) {
  ms = Math.Max(120, Math.Min(3000, ms)); Vista1 v = Esperada(x, y, id); SemSegredo(x, y);
  IntPtr la = NoPonto(ax, ay); if (la != IntPtr.Zero) { Vista1 d = Ver(la); if (d.eu) throw new Exception("eu"); if (d.protegida && !d.fundo) throw new Exception("protegida"); if (d.terminal && la != v.h) throw new Exception("terminal"); }
  EsperarLivre(); PT antes, agora; bool sei = GetCursorPos(out antes); int ox = x, oy = y; timeBeginPeriod(1);
  try {
   Ir(x, y); Dormir(40); Esperada(x, y, id); Descer(false); Dormir(60); Stopwatch t = Stopwatch.StartNew();
   for (;;) {
    double k = Math.Min(1, t.ElapsedMilliseconds / (double)ms), s = k * k * k * (k * (k * 6 - 15) + 10);
    if (parar || GetCursorPos(out agora) && Math.Abs(agora.x - ox) + Math.Abs(agora.y - oy) > 24) throw new Exception("ocupado");
    ox = x + (int)Math.Round((ax - x) * s); oy = y + (int)Math.Round((ay - y) * s); Ir(ox, oy); if (k >= 1) break; Thread.Sleep(8);
   }
   Dormir(60);
  } finally { Subir(); timeEndPeriod(1); Thread.Sleep(30); if (sei && GetCursorPos(out agora) && Math.Abs(agora.x - ox) < 3 && Math.Abs(agora.y - oy) < 3) SetCursorPos(antes.x, antes.y); }
 }

 static void Trazer(string id) {
  IntPtr h = new IntPtr(long.Parse(id, CI)); if (!AVista(h) && !IsIconic(h)) throw new Exception("mudou"); Vista1 v = Ver(h); if (v.eu) throw new Exception("eu"); if (v.protegida || v.fundo) throw new Exception("protegida");
  EsperarLivre(); uint p; GetWindowThreadProcessId(h, out p); bool foi; try { foi = MJ.Mover(id, (int)p, "frente").ok; } catch (Exception e) { throw new Exception(e.Message == "protegida" ? "protegida" : e.Message == "travada" ? "ocupado" : "mudou"); }
  // Uma janela de aviso aberta por ela fica no lugar dela, e isso também serve.
  if (!foi && Titular(GetForegroundWindow()) != h) throw new Exception("barrado");
 }
 static Vista1 NaFrente(string id) {
  IntPtr h = Titular(GetForegroundWindow()); if (h == IntPtr.Zero) throw new Exception("mudou"); Vista1 v = Ver(h);
  if (v.eu) throw new Exception("eu"); if (v.terminal) throw new Exception("terminal"); if (v.protegida) throw new Exception("protegida"); if (h.ToInt64().ToString() != id) throw new Exception("mudou"); return v;
 }
 static bool CampoSecreto(System.Windows.Automation.AutomationElement e) {
  System.Windows.Automation.AutomationElement.AutomationElementInformation c = e.Current; if (c.IsPassword) return true;
  if (c.ControlType != System.Windows.Automation.ControlType.Edit && c.ControlType != System.Windows.Automation.ControlType.ComboBox) return false;
  string nome = c.Name ?? "", ident = (c.AutomationId ?? "").Replace('_', ' ').Replace('-', ' '); return Segredo.IsMatch(nome) || Segredo.IsMatch(ident) || Cartao.IsMatch(nome) || Cartao.IsMatch(ident);
 }
 static void EscreverNaMao(string texto, string id) {
  if (texto.Length == 0 || texto.Length > 2000) throw new Exception("acao");
  foreach (char c in texto) if (char.IsControl(c) || c == '\u2028' || c == '\u2029') throw new Exception("acao");
  EsperarLivre(); NaFrente(id); Lido r = Foco();
  if (r.bloqueio == "senha") throw new Exception("segredo"); if (r.bloqueio == "admin" || r.bloqueio == "sistema") throw new Exception("protegida"); if (r.bloqueio != "") throw new Exception(r.bloqueio);
  if (CampoSecreto(r.onde)) throw new Exception("segredo"); if (Titular(r.janela).ToInt64().ToString() != id) throw new Exception("mudou");
  List<TECLA> t = new List<TECLA>(); foreach (char c in texto) { t.Add(Letra(c, false)); t.Add(Letra(c, true)); }
  if (parar || Presa()) throw new Exception("ocupado"); if (GetForegroundWindow() != r.janela) throw new Exception("mudou");
  if (SendInput((uint)t.Count, t.ToArray(), Marshal.SizeOf(typeof(TECLA))) != t.Count) throw new Exception("barrado"); Thread.Sleep(40);
 }
 static ushort Codigo(string n) {
  if (n.Length == 1 && (n[0] >= 'a' && n[0] <= 'z')) return (ushort)(n[0] - 32); if (n.Length == 1 && n[0] >= '0' && n[0] <= '9') return n[0];
  switch (n) { case "enter": return 0x0D; case "esc": return 0x1B; case "tab": return 9; case "espaco": return 0x20; case "backspace": return 8; case "delete": return 0x2E; case "cima": return 0x26; case "baixo": return 0x28; case "esquerda": return 0x25; case "direita": return 0x27; case "home": return 0x24; case "end": return 0x23; case "pageup": return 0x21; case "pagedown": return 0x22; case "shift": return 0xA0; case "ctrl": return 0xA2; }
  throw new Exception("acao");
 }
 static void Tecla(string qual, int ms, string id) {
  ushort[] v = Array.ConvertAll(qual.Split('+'), Codigo); ms = Math.Max(30, Math.Min(3000, ms)); EsperarLivre(); Vista1 j = NaFrente(id); IntPtr h = GetForegroundWindow();
  // A caixa Executar roda o que estiver escrito nela.
  if (string.Equals(j.programa, "explorer", StringComparison.OrdinalIgnoreCase) && MJ.Classe(j.h) != "CabinetWClass") throw new Exception("protegida");
  // Se o programa não disser onde está o foco, a tecla não sai: pode ser um campo de senha.
  bool sabe = false, secreto = false; ComPrazo(800, delegate() { System.Windows.Automation.AutomationElement e = EmFoco(h); secreto = e != null && CampoSecreto(e); sabe = true; }); if (secreto) throw new Exception("segredo"); if (!sabe) throw new Exception("ocupado");
  try {
   if (GetForegroundWindow() != h) throw new Exception("mudou"); foreach (ushort k in v) Apertar(k); Stopwatch t = Stopwatch.StartNew();
   while (t.ElapsedMilliseconds < ms) { if (parar) throw new Exception("ocupado"); if (GetForegroundWindow() != h) break; Thread.Sleep(10); }
  } finally { Largar(); }
  Thread.Sleep(30);
 }

 // ---- pedidos ----
 static readonly System.Globalization.CultureInfo CI = System.Globalization.CultureInfo.InvariantCulture;
 static int I(string s) { return int.Parse(s, CI); }
 static void Dizer(string l) { lock (Tipos) { Console.Out.WriteLine(l); Console.Out.Flush(); } }
 static void Fazer(string[] q) {
  string r;
  try {
   r = "ok";
   if (q[1] == "eu") eu = De64(q[2]);
   else if (q[1] == "olhar") r += Olhar(I(q[2]), q[3] == "1");
   else if (q[1] == "ponto") r += Ponto(I(q[2]), I(q[3]));
   else if (q[1] == "foco") r += FocoDaMao();
   else if (q[1] == "trazer") Trazer(q[2]);
   else if (q[1] == "clicar") Clicar(I(q[2]), I(q[3]), q[4], q[5]);
   else if (q[1] == "arrastar") Arrastar(I(q[2]), I(q[3]), I(q[4]), I(q[5]), I(q[6]), q[7]);
   else if (q[1] == "rolar") Rolar(I(q[2]), I(q[3]), I(q[4]), q[5] == "1", q[6]);
   else if (q[1] == "escrever") EscreverNaMao(De64(q[2]), q[3]);
   else if (q[1] == "tecla") Tecla(q[2], I(q[3]), q[4]);
   else if (q[1] == "resgatar") Resgatar();
   else throw new Exception("acao");
  } catch (Exception e) { string m = e.GetBaseException().Message; r = "erro\t" + (System.Text.RegularExpressions.Regex.IsMatch(m, "^[a-z_]{2,12}$") ? m : "caiu"); }
  Dizer(q[0] + "\t" + r);
 }
 // Quem lê os pedidos nunca espera uma ação: "soltar" vale na hora, no meio de um arrastar.
 public static void RodarMao() {
  try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
  Queue<string[]> fila = new Queue<string[]>(); int soltando = 0;
  Thread t = new Thread(delegate() {
   MJ.Preparar();
   for (;;) {
    string[] q; lock (fila) { while (fila.Count == 0) Monitor.Wait(fila); q = fila.Dequeue(); }
    if (q[1] == "soltar") { SoltarTudo(); lock (fila) if (--soltando == 0) parar = false; Dizer(q[0] + "\tok"); } else Fazer(q);
   }
  }); t.IsBackground = true; t.SetApartmentState(ApartmentState.MTA); t.Start();
  string linha; while ((linha = Console.In.ReadLine()) != null) {
   string[] q = linha.Split('\t');
   lock (fila) { if (q[1] == "soltar") { soltando++; parar = true; } fila.Enqueue(q); Monitor.Pulse(fila); }
   if (q[1] == "soltar") SoltarTudo();
  }
  parar = true; SoltarTudo();
 }
}`;

/** O PowerShell lê a entrada na página de código antiga, e um "ã" viraria duas letras: as buscas por "cartão" e "código" vão escritas em \\uXXXX. */
const semAcento = (t: string): string => t.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
/** A classe do ditado aceita a segunda parte, com a mesma lista de terminais e a mesma conferência de campo. */
export const CODIGO_DA_MAO = (janelas = CSHARP): string => semAcento(janelas + DITADO_CSHARP.replace('public static class MDitado {', 'public static partial class MDitado {') + MAOZINHA_CSHARP);

const SCRIPT = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition (ConvertFrom-Json ([Console]::In.ReadLine())) -ReferencedAssemblies System.Core,System.Drawing,UIAutomationClient,UIAutomationTypes,WindowsBase
[MDitado]::RodarMao()`;

const RECUSAS: ReadonlySet<string> = new Set<Recusa>(['mudou', 'protegida', 'eu', 'segredo', 'terminal', 'sem_campo', 'ocupado', 'barrado', 'acao', 'caiu']);
const em64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');
const int = (n: number) => { if (!Number.isFinite(n)) throw new ErroDaMao('acao'); return String(Math.round(n)); };
const idCerto = (id: string) => { if (!/^\d{1,19}$/.test(id)) throw new ErroDaMao('mudou'); return id; };

/** Só existe enquanto a mãozinha está em uso. */
export class MexedorDoWindows implements Mexedor {
  private ajudante: AjudanteDoWindows | null = null;

  constructor(private readonly codigo = CODIGO_DA_MAO(), private readonly eu = process.execPath) {}

  private aberto(): AjudanteDoWindows {
    return this.ajudante ??= new AjudanteDoWindows(SCRIPT, this.codigo, (m) => new ErroDaMao(RECUSAS.has(m) ? m as Recusa : 'caiu'), `0\teu\t${em64(this.eu)}`);
  }
  private pedir(op: string, ...args: string[]): Promise<string[]> { return this.aberto().pedir(op, ...args); }

  preparar(): void { this.aberto().ligar(); }

  async olhar(monitor = 0, comAlvos = true): Promise<Vista> {
    const [json = '{}', dados = ''] = await this.pedir('olhar', int(monitor), comAlvos ? '1' : '0');
    return { ...JSON.parse(json) as Omit<Vista, 'imagem'>, imagem: { tipo: 'image/jpeg', dados } };
  }
  async ponto(p: Lugar): Promise<NoPonto> { return JSON.parse((await this.pedir('ponto', int(p.x), int(p.y)))[0] ?? '{}') as NoPonto; }
  async foco(): Promise<NoPonto> { return JSON.parse((await this.pedir('foco'))[0] ?? '{}') as NoPonto; }

  /** Se o ajudante cair no meio, um botão pode ter ficado apertado: abre outro só para soltar. */
  private async mexer(op: string, ...args: string[]): Promise<void> {
    try { await this.pedir(op, ...args); } catch (e) {
      if (e instanceof ErroDaMao && e.motivo === 'caiu') await this.pedir('resgatar').catch(() => undefined);
      throw e;
    }
  }
  async trazer(janela: string): Promise<void> { await this.mexer('trazer', idCerto(janela)); }
  async clicar(p: Lugar, jeito: Clique, janela: string): Promise<void> { await this.mexer('clicar', int(p.x), int(p.y), jeito, idCerto(janela)); }
  async arrastar(de: Lugar, ate: Lugar, ms: number, janela: string): Promise<void> { await this.mexer('arrastar', int(de.x), int(de.y), int(ate.x), int(ate.y), int(ms), idCerto(janela)); }
  async rolar(p: Lugar, passos: number, deLado: boolean, janela: string): Promise<void> { await this.mexer('rolar', int(p.x), int(p.y), int(passos), deLado ? '1' : '0', idCerto(janela)); }
  async escrever(texto: string, janela: string): Promise<void> { await this.mexer('escrever', em64(texto), idCerto(janela)); }
  async tecla(tecla: string, ms: number, janela: string): Promise<void> {
    if (!(TECLAS as readonly string[]).includes(tecla)) throw new ErroDaMao('acao');
    await this.mexer('tecla', tecla, int(ms), idCerto(janela));
  }
  async soltar(): Promise<void> { if (this.ajudante) await this.ajudante.pedir('soltar'); }

  /** Solta antes de fechar: um processo cortado no meio deixaria o botão do mouse apertado. */
  encerrar(): void {
    const a = this.ajudante;
    this.ajudante = null;
    if (a) void a.pedir('soltar').catch(() => undefined).finally(() => a.encerrar());
  }
}
