import { AjudanteDoWindows } from './ajudanteWindows';
import { CSHARP } from './ferramentas/janelasWindows';

/** O que havia debaixo da mão quando ela fechou. Só `janela` fica presa na mão. */
export const ALVOS = ['janela', 'eu', 'nada', 'tela_cheia', 'protegida', 'travada'] as const;
export type Alvo = (typeof ALVOS)[number];

/** Pega, leva e solta uma janela. Não clica, não digita e não fecha nada: só muda o lugar e o tamanho. */
export interface Carregador {
  /** `eu` é a janela do próprio Menoli, que não sai do lugar quando a mão fecha em cima do núcleo. */
  pegar(x: number, y: number, eu: string): Promise<Alvo>;
  /** Falso quando a janela fechou no meio do caminho. */
  mover(x: number, y: number, f: number): Promise<boolean>;
  soltar(): Promise<void>;
  encerrar(): void;
}

export const MAO_CSHARP = String.raw`
public static class MMao {
 [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
 [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
 [StructLayout(LayoutKind.Sequential)] struct MI { public int len; public RECT mon, area; public int flags; }
 delegate bool EW(IntPtr h, IntPtr p);
 [DllImport("user32")] static extern bool EnumWindows(EW f, IntPtr p);
 [DllImport("user32")] static extern bool IsWindow(IntPtr h);
 [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32")] static extern bool IsZoomed(IntPtr h);
 [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr h);
 [DllImport("user32")] static extern int GetWindowTextLength(IntPtr h);
 [DllImport("user32")] static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr d, int x, int y, int w, int a, uint f);
 [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int c);
 [DllImport("user32")] static extern IntPtr MonitorFromPoint(PT p, uint f);
 [DllImport("user32")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
 [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int n);

 static IntPtr presa = IntPtr.Zero; static RECT antes; static int px, py; static bool cheia, estica, mudou;

 static MI Monitor(int x, int y) { PT p; p.x = x; p.y = y; MI i = new MI(); i.len = Marshal.SizeOf(typeof(MI)); GetMonitorInfo(MonitorFromPoint(p, 2), ref i); return i; }
 // De cima para baixo, a primeira janela de verdade naquele ponto.
 static IntPtr Embaixo(int x, int y) {
  IntPtr achada = IntPtr.Zero;
  EnumWindows(delegate(IntPtr h, IntPtr p) {
   if (!IsWindowVisible(h) || IsIconic(h)) return true;
   int ex = GetWindowLong(h, -20); string classe = MJ.Classe(h); bool casca = classe == "Shell_TrayWnd" || classe == "Shell_SecondaryTrayWnd" || classe == "Progman" || classe == "WorkerW";
   // O clique passa por estas: legenda, cursor da mão e os avisos por cima da tela.
   if ((ex & 0x20) != 0 || !casca && ((ex & 0x80) != 0 || GetWindowTextLength(h) == 0 || classe == "Windows.UI.Core.CoreWindow")) return true;
   int escondida; if (DwmGetWindowAttribute(h, 14, out escondida, 4) == 0 && escondida != 0) return true;
   RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0 && !GetWindowRect(h, out r)) return true;
   if (x < r.l || x >= r.r || y < r.t || y >= r.b) return true;
   if (!casca) achada = h; return false;
  }, IntPtr.Zero);
  return achada;
 }
 static string Pegar(int x, int y, long eu) {
  presa = IntPtr.Zero; IntPtr h = Embaixo(x, y); string c;
  if (h == IntPtr.Zero) return "nada";
  if (eu != 0 && h.ToInt64() == eu) return "eu";
  uint dono = MJ.Dono(h); if (dono == 0 || MJ.Protegido(dono, out c)) return "protegida";
  if (IsHungAppWindow(h)) return "travada";
  int estilo = GetWindowLong(h, -16); RECT r; if (!GetWindowRect(h, out r)) return "nada"; RECT m = Monitor(x, y).mon;
  // Um jogo ou um vídeo em tela cheia fica onde está.
  if (!IsZoomed(h) && r.l <= m.l && r.t <= m.t && r.r >= m.r && r.b >= m.b) return "tela_cheia";
  antes = r; px = x; py = y; cheia = IsZoomed(h); estica = (estilo & 0x40000) != 0; mudou = false; presa = h;
  // Vem para a frente sem tirar o teclado de onde a pessoa está escrevendo.
  if ((GetWindowLong(h, -20) & 8) == 0) { SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x4013); SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x4013); }
  return "janela";
 }
 static string Mover(int x, int y, double f) {
  if (presa == IntPtr.Zero) return "sumiu";
  if (!IsWindow(presa) || !IsWindowVisible(presa)) { presa = IntPtr.Zero; return "sumiu"; }
  // Um programa que travou agora não pode prender a mão.
  if (IsHungAppWindow(presa)) return "ok";
  if (cheia) {
   if (Math.Abs(x - px) + Math.Abs(y - py) < 60 && Math.Abs(f - 1) < 0.1) return "ok";
   // Maximizada, ela volta ao tamanho de antes debaixo da mão, como quando se arrasta com o mouse.
   double onde = (px - antes.l) / (double)Math.Max(1, antes.r - antes.l); int alto = py - antes.t;
   ShowWindow(presa, 9); cheia = false; RECT n; if (!GetWindowRect(presa, out n)) return "ok";
   int l = n.r - n.l, a = n.b - n.t; antes.l = px - (int)(onde * l); antes.t = py - Math.Min(alto, a / 2); antes.r = antes.l + l; antes.b = antes.t + a;
  }
  int larg = antes.r - antes.l, alt = antes.b - antes.t; RECT area = Monitor(x, y).area; int nl = larg, na = alt;
  if (estica && Math.Abs(f - 1) > 0.02) mudou = true;
  if (mudou) {
   // O mesmo limite para os dois lados, para a janela não mudar de forma.
   double min = Math.Max(320.0 / larg, 200.0 / alt), max = Math.Min((area.r - area.l) / (double)larg, (area.b - area.t) / (double)alt);
   double g = Math.Max(Math.Min(1, min), Math.Min(Math.Max(1, max), f)); nl = (int)(larg * g); na = (int)(alt * g);
  }
  int esq = x - (int)((px - antes.l) / (double)larg * nl), topo = y - (int)((py - antes.t) / (double)alt * na);
  // O alto da janela nunca sai da tela: é por ele que o mouse pega.
  topo = Math.Max(area.t, topo);
  // Sem mexer no tamanho, quem passa para um monitor com outra escala se ajusta sozinho.
  SetWindowPos(presa, IntPtr.Zero, esq, topo, nl, na, 0x4214u | (mudou ? 0u : 1u));
  return "ok";
 }
 public static void Rodar() {
  MJ.Preparar(); System.Globalization.CultureInfo ci = System.Globalization.CultureInfo.InvariantCulture; string linha;
  while ((linha = Console.In.ReadLine()) != null) {
   string[] q = linha.Split('\t'); string r;
   try {
    if (q[1] == "pegar") r = "ok\t" + Pegar(int.Parse(q[2], ci), int.Parse(q[3], ci), long.Parse(q[4], ci));
    else if (q[1] == "mover") r = "ok\t" + Mover(int.Parse(q[2], ci), int.Parse(q[3], ci), int.Parse(q[4], ci) / 1000.0);
    else if (q[1] == "soltar") { presa = IntPtr.Zero; r = "ok"; }
    else throw new Exception("acao");
   } catch (Exception e) { presa = IntPtr.Zero; r = "erro\t" + e.GetBaseException().GetType().Name; }
   Console.Out.WriteLine(q[0] + "\t" + r); Console.Out.Flush();
  }
 }
}`;

export const CODIGO_MAO = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition (ConvertFrom-Json ([Console]::In.ReadLine()))
[MMao]::Rodar()`;

/** Só existe enquanto o controle com a mão está ligado. */
export class CarregadorDoWindows implements Carregador {
  private readonly ajudante: AjudanteDoWindows;
  constructor(codigo = CSHARP + MAO_CSHARP) { this.ajudante = new AjudanteDoWindows(CODIGO_MAO, codigo, (motivo) => new Error(motivo)); }

  /** O Windows demora um pouco na primeira vez: começa antes de a mão fechar. */
  preparar(): void { this.ajudante.ligar(); }
  async pegar(x: number, y: number, eu: string): Promise<Alvo> {
    const [alvo] = await this.ajudante.pedir('pegar', String(Math.round(x)), String(Math.round(y)), /^\d{1,19}$/.test(eu) ? eu : '0');
    return ALVOS.find((a) => a === alvo) ?? 'nada';
  }
  async mover(x: number, y: number, f: number): Promise<boolean> { return (await this.ajudante.pedir('mover', String(Math.round(x)), String(Math.round(y)), String(Math.round(f * 1000))))[0] === 'ok'; }
  async soltar(): Promise<void> { await this.ajudante.pedir('soltar'); }
  encerrar(): void { this.ajudante.encerrar(); }
}
