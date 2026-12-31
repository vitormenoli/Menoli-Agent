import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CSHARP } from '../../servidor/ferramentas/janelasWindows';
import { CarregadorDoWindows, MAO_CSHARP } from '../../servidor/maoWindows';
import { powershell } from '../../servidor/processos';
import { lerEstado } from './lerEstado';

/** Uma janela comum com um vidro por cima, que deixa o clique passar, como a legenda e o cursor da mão. O teste manda por um arquivo. */
const JANELA = String.raw`
using System; using System.Drawing; using System.IO; using System.Windows.Forms;
public class Vidro : Form { protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80000 | 0x20; return c; } } protected override bool ShowWithoutActivation { get { return true; } } }
public static class Janela {
 [STAThread] public static void Main(string[] a) {
  string pasta = a[0]; string antes = "";
  Form f = new Form(); f.Text = "Teste da mao"; f.StartPosition = FormStartPosition.Manual; f.Bounds = new Rectangle(100, 100, 500, 400);
  Vidro v = new Vidro(); v.Text = "Vidro"; v.FormBorderStyle = FormBorderStyle.None; v.TopMost = true; v.Opacity = 0.1; v.ShowInTaskbar = false; v.StartPosition = FormStartPosition.Manual; v.Bounds = new Rectangle(0, 0, 900, 700);
  Timer t = new Timer(); t.Interval = 40; t.Tick += delegate {
   try {
    string q = File.Exists(pasta + "\\pedido") ? File.ReadAllText(pasta + "\\pedido") : "";
    if (q != antes) {
     antes = q; string fazer = q.Split(' ')[0];
     if (fazer == "fechar") { f.Close(); return; }
     f.FormBorderStyle = fazer == "cheia" ? FormBorderStyle.None : FormBorderStyle.Sizable; f.WindowState = FormWindowState.Normal;
     f.Bounds = fazer == "cheia" ? Screen.PrimaryScreen.Bounds : new Rectangle(100, 100, 500, 400);
     if (fazer == "maximizar") f.WindowState = FormWindowState.Maximized;
     f.Activate();
    }
    File.WriteAllText(pasta + "\\estado", antes + "|" + f.Left + "|" + f.Top + "|" + f.Width + "|" + f.Height + "|" + f.WindowState + "|" + f.Handle.ToInt64());
   } catch (IOException) { }
  };
  f.Shown += delegate { v.Show(); t.Start(); };
  Application.Run(f);
 }
}`;

// Abre uma janela e leva para lá e para cá de verdade: só na máquina de testes, nunca no PC de quem desenvolve.
describe.runIf(process.platform === 'win32' && Boolean(process.env.CI))('levando uma janela de verdade no Windows', () => {
  let pasta: string;
  let janela: ChildProcess;
  let n = 0;
  // A máquina de testes roda tudo como administrador, e isso ele recusa. Só esta conferência sai, e o teste de baixo prova que ela existe.
  const SEM_ADMIN = CSHARP.replace(' || alto != 0', '');
  const mao = new CarregadorDoWindows(SEM_ADMIN + MAO_CSHARP);
  const estado = () => { try { const [pedido = '', x, y, l, a, jeito = '', id = ''] = lerEstado(join(pasta, 'estado')).split('|'); return { pedido, lugar: [x, y, l, a].map(Number), jeito, id }; } catch { return { pedido: '', lugar: [], jeito: '', id: '' }; } };
  const pedir = async (fazer: string) => {
    const pedido = `${fazer} ${++n}`;
    await vi.waitFor(() => writeFileSync(join(pasta, 'pedido'), pedido), { timeout: 5000, interval: 20 });
    if (fazer !== 'fechar') await vi.waitFor(() => expect(estado().pedido).toBe(pedido), { timeout: 10_000, interval: 50 });
  };
  const ficou = (...lugar: number[]) => vi.waitFor(() => expect(estado().lugar).toEqual(lugar), { timeout: 5000, interval: 50 });

  beforeAll(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-mao-real-'));
    writeFileSync(join(pasta, 'Janela.cs'), JANELA);
    const exe = join(pasta, 'Janela.exe');
    await powershell(`Add-Type -TypeDefinition ([IO.File]::ReadAllText('${join(pasta, 'Janela.cs')}')) -OutputAssembly '${exe}' -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms,System.Drawing`, undefined, 90_000);
    expect(existsSync(exe)).toBe(true);
    janela = spawn(exe, [pasta], { stdio: 'ignore' });
    mao.preparar();
    await pedir('normal');
  }, 120_000);
  beforeEach(async () => { await pedir('normal'); await ficou(100, 100, 500, 400); }, 20_000);
  afterAll(async () => {
    mao.encerrar();
    janela?.kill();
    await new Promise((ok) => setTimeout(ok, 500));
    rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('pega por baixo do vidro, leva, e solta no lugar', async () => {
    expect(await mao.pegar(350, 300, '0')).toBe('janela');
    expect(await mao.mover(380, 340, 1)).toBe(true);
    await ficou(130, 140, 500, 400);
    await mao.mover(300, 280, 1);
    await ficou(50, 80, 500, 400);
    await mao.soltar();
    expect(await mao.mover(600, 500, 1)).toBe(false);
    await new Promise((ok) => setTimeout(ok, 200));
    expect(estado().lugar).toEqual([50, 80, 500, 400]);
  }, 60_000);

  it('muda o tamanho em volta da mão, e o alto da janela não sai da tela', async () => {
    await mao.pegar(350, 300, '0');
    await mao.mover(350, 300, 1.2);
    await ficou(50, 60, 600, 480);
    await mao.mover(350, 300, 0.2);
    await vi.waitFor(() => expect(estado().lugar.slice(2)).toEqual([320, 256]), { timeout: 5000 });
    await mao.soltar();
    await pedir('normal');
    await ficou(100, 100, 500, 400);
    await mao.pegar(350, 300, '0');
    await mao.mover(350, 50, 1);
    await ficou(100, 0, 500, 400);
    await mao.soltar();
  }, 60_000);

  it('maximizada, volta ao tamanho de antes debaixo da mão', async () => {
    await pedir('maximizar');
    await vi.waitFor(() => expect(estado().jeito).toBe('Maximized'), { timeout: 5000 });
    expect(await mao.pegar(400, 200, '0')).toBe('janela');
    await mao.mover(410, 205, 1);
    expect(estado().jeito).toBe('Maximized');
    await mao.mover(450, 300, 1);
    await mao.mover(460, 310, 1);
    await vi.waitFor(() => {
      const { lugar: [x = 0, y = 0, l, a], jeito } = estado();
      expect({ jeito, l, a }).toEqual({ jeito: 'Normal', l: 500, a: 400 });
      expect(x < 460 && x + 500 > 460 && y < 310 && y + 400 > 310).toBe(true);
    }, { timeout: 5000 });
    await mao.soltar();
  }, 60_000);

  it('não tira do lugar o Menoli, a tela cheia nem um programa de administrador', async () => {
    expect(await mao.pegar(350, 300, estado().id)).toBe('eu');
    expect(await mao.mover(500, 500, 1)).toBe(false);
    expect(SEM_ADMIN).not.toBe(CSHARP);
    const deVerdade = new CarregadorDoWindows();
    try { expect(await deVerdade.pegar(350, 300, '0')).toBe('protegida'); expect(await deVerdade.mover(500, 500, 1)).toBe(false); } finally { deVerdade.encerrar(); }
    await pedir('cheia');
    expect(await mao.pegar(350, 300, '0')).toBe('tela_cheia');
    await pedir('normal');
    await ficou(100, 100, 500, 400);
  }, 90_000);

  // Fica por último: depois dele não há mais janela.
  it('a janela que fecha no caminho sai da mão', async () => {
    expect(await mao.pegar(350, 300, '0')).toBe('janela');
    await pedir('fechar');
    await vi.waitFor(async () => expect(await mao.mover(360, 310, 1)).toBe(false), { timeout: 10_000, interval: 100 });
  }, 60_000);
});
