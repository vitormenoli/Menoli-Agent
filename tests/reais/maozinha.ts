import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alvo, JanelaVista, Vista } from '../../nucleo/maozinha';
import { CSHARP } from '../../servidor/ferramentas/janelasWindows';
import { CODIGO_DA_MAO, MexedorDoWindows } from '../../servidor/maozinhaWindows';
import { powershell } from '../../servidor/processos';
import { lerEstado } from './lerEstado';

/** Uma janela com um de cada: botão, campo, senha, cartão, lista que rola e uma caixa que se arrasta. O teste manda por um arquivo. */
const JANELA = String.raw`
using System; using System.Drawing; using System.IO; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Vidro : Form { protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80000 | 0x20; return c; } } protected override bool ShowWithoutActivation { get { return true; } } }
public static class Bancada {
 [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
 [STAThread] public static void Main(string[] a) {
  string pasta = a[0], antes = "", teclas = ""; int um = 0, dois = 0, direito = 0; bool pega = false; Point onde = Point.Empty;
  Form f = new Form(); f.Text = "Teste da maozinha"; f.KeyPreview = true; f.StartPosition = FormStartPosition.Manual; f.Bounds = new Rectangle(80, 60, 520, 460);
  Button botao = new Button(); botao.Name = "botao"; botao.Text = "Aperte aqui"; botao.Bounds = new Rectangle(10, 10, 140, 40); botao.Click += delegate { um++; };
  Label alvo = new Label(); alvo.Name = "alvo"; alvo.Text = "Dois ou direito"; alvo.BackColor = Color.Khaki; alvo.Bounds = new Rectangle(170, 10, 140, 40);
  alvo.MouseDoubleClick += delegate { dois++; }; alvo.MouseClick += delegate(object s, MouseEventArgs e) { if (e.Button == MouseButtons.Right) direito++; };
  TextBox texto = new TextBox(); texto.Name = "texto"; texto.AccessibleName = "Nome completo"; texto.Bounds = new Rectangle(10, 70, 300, 24);
  TextBox senha = new TextBox(); senha.Name = "segredo1"; senha.UseSystemPasswordChar = true; senha.Text = "nao-pode-sair"; senha.Bounds = new Rectangle(10, 100, 300, 24);
  TextBox cartao = new TextBox(); cartao.Name = "caixa"; cartao.AccessibleName = "Número do cartão"; cartao.Text = "nem-isto"; cartao.Bounds = new Rectangle(10, 130, 300, 24);
  TextBox codigo = new TextBox(); codigo.Name = "verso"; codigo.AccessibleName = "Código de segurança"; codigo.Text = "nem-esse"; codigo.Bounds = new Rectangle(10, 160, 300, 24);
  ListBox lista = new ListBox(); lista.Name = "lista"; lista.Bounds = new Rectangle(330, 70, 160, 150); for (int i = 1; i <= 80; i++) lista.Items.Add("Item " + i);
  Panel caixa = new Panel(); caixa.Name = "arrasta"; caixa.BackColor = Color.SteelBlue; caixa.Bounds = new Rectangle(20, 250, 50, 50);
  caixa.MouseDown += delegate(object s, MouseEventArgs e) { pega = true; onde = e.Location; }; caixa.MouseUp += delegate { pega = false; };
  caixa.MouseMove += delegate(object s, MouseEventArgs e) { if (pega) { caixa.Left += e.X - onde.X; caixa.Top += e.Y - onde.Y; } };
  TextBox tarefa = new TextBox(); tarefa.Name = "tarefa"; tarefa.AccessibleName = "Título do cartão"; tarefa.Text = "Comprar pão"; tarefa.Bounds = new Rectangle(10, 190, 300, 24);
  f.Controls.AddRange(new Control[] { tarefa, botao, alvo, texto, senha, cartao, codigo, lista, caixa });
  f.KeyDown += delegate(object s, KeyEventArgs e) { teclas += (e.Control ? "C" : "") + (e.Shift ? "S" : "") + e.KeyCode + ";"; };
  Form outra = new Form(); outra.Text = "Outra janela"; outra.StartPosition = FormStartPosition.Manual; outra.Bounds = new Rectangle(620, 60, 260, 200);
  Vidro v = new Vidro(); v.Text = "Vidro"; v.FormBorderStyle = FormBorderStyle.None; v.TopMost = true; v.Opacity = 0.1; v.ShowInTaskbar = false; v.StartPosition = FormStartPosition.Manual; v.Bounds = new Rectangle(0, 0, 950, 700);
  Timer t = new Timer(); t.Interval = 40; t.Tick += delegate {
   try {
    string q = File.Exists(pasta + "\\pedido") ? File.ReadAllText(pasta + "\\pedido") : "";
    if (q != antes) {
     antes = q; string[] p = q.Split(' ');
     if (p[0] == "zerar") { um = dois = direito = 0; teclas = ""; texto.Text = ""; senha.Text = "nao-pode-sair"; cartao.Text = "nem-isto"; codigo.Text = "nem-esse"; lista.TopIndex = 0; caixa.Location = new Point(20, 250); f.WindowState = FormWindowState.Normal; f.Bounds = new Rectangle(80, 60, 520, 460); SetForegroundWindow(f.Handle); f.Activate(); botao.Focus(); }
     if (p[0] == "foco") { SetForegroundWindow(f.Handle); f.Activate(); foreach (Control c in f.Controls) if (c.Name == p[1]) c.Focus(); }
     if (p[0] == "outra") { SetForegroundWindow(outra.Handle); outra.Activate(); }
     if (p[0] == "aviso") MessageBox.Show(f, "Pode?", "Aviso de teste", MessageBoxButtons.OKCancel);
     if (p[0] == "minimizar") f.WindowState = FormWindowState.Minimized;
    }
    File.WriteAllText(pasta + "\\estado", string.Join("|", new string[] { antes, um.ToString(), dois.ToString(), direito.ToString(), texto.Text, senha.Text + "," + cartao.Text + "," + codigo.Text, lista.TopIndex.ToString(), caixa.Left + "," + caixa.Top, pega.ToString(), teclas, Form.ActiveForm == f ? "f" : Form.ActiveForm == outra ? "o" : "", Cursor.Position.X + "," + Cursor.Position.Y, f.Bounds.X + "," + f.Bounds.Y + "," + f.Bounds.Width + "," + f.Bounds.Height }));
   } catch (IOException) { }
  };
  f.Shown += delegate { outra.Show(); v.Show(); SetForegroundWindow(f.Handle); f.Activate(); t.Start(); };
  Application.Run(f);
 }
}`;

const meio = (a: Alvo) => ({ x: a.area.x + Math.round(a.area.l / 2), y: a.area.y + Math.round(a.area.a / 2) });

// Mexe no mouse e no teclado de verdade: só na máquina de testes, nunca no PC de quem desenvolve.
describe.runIf(process.platform === 'win32' && Boolean(process.env.CI))('mexendo no mouse e no teclado de verdade no Windows', () => {
  let pasta: string;
  let programa: ChildProcess;
  let n = 0;
  let vista: Vista;
  let janela: JanelaVista;
  // A máquina de testes roda tudo como administrador, e isso ele recusa. Só esta conferência sai, e o teste de baixo prova que ela existe.
  const SEM_ADMIN = CSHARP.replace(' || alto != 0', '');
  const mao = new MexedorDoWindows(CODIGO_DA_MAO(SEM_ADMIN));
  const estado = () => {
    const [pedido = '', um, dois, direito, texto = '', secretos = '', topo, caixa = '', pega = '', teclas = '', ativa = '', mouse = '', lugar = ''] = lerEstado(join(pasta, 'estado')).split('|');
    return { pedido, um: Number(um), dois: Number(dois), direito: Number(direito), texto, secretos, topo: Number(topo), caixa, pega, teclas, ativa, mouse, lugar };
  };
  // A janela escreve este arquivo o tempo todo, e o Windows recusa ler no instante da escrita.
  const fica = (o: Partial<ReturnType<typeof estado>>) => vi.waitFor(() => expect(estado()).toMatchObject(o), { timeout: 5000, interval: 50 });
  const pedir = async (fazer: string) => {
    const pedido = `${fazer} ${++n}`;
    await vi.waitFor(() => writeFileSync(join(pasta, 'pedido'), pedido), { timeout: 5000, interval: 20 });
    await fica({ pedido });
  };
  const alvo = (nome: string) => { const a = vista.alvos.find((x) => x.nome === nome); if (!a) throw new Error(`sem "${nome}" em ${vista.alvos.map((x) => x.nome).join(', ')}`); return a; };
  const recusa = (p: Promise<unknown>, motivo: string) => expect(p).rejects.toMatchObject({ motivo });

  beforeAll(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-maozinha-real-'));
    writeFileSync(join(pasta, 'Bancada.cs'), `\uFEFF${JANELA}`);
    const exe = join(pasta, 'Bancada.exe');
    await powershell(`Add-Type -TypeDefinition ([IO.File]::ReadAllText('${join(pasta, 'Bancada.cs')}')) -OutputAssembly '${exe}' -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms,System.Drawing`, undefined, 90_000);
    expect(existsSync(exe)).toBe(true);
    programa = spawn(exe, [pasta], { stdio: 'ignore' });
    mao.preparar();
    await vi.waitFor(() => estado(), { timeout: 20_000, interval: 100 });
  }, 120_000);
  beforeEach(async () => {
    await pedir('zerar');
    await fica({ ativa: 'f', um: 0, caixa: '20,250' });
    // Com a máquina cheia, as primeiras olhadas voltam sem os alvos: o tempo de ler cada janela acaba antes.
    await vi.waitFor(async () => { vista = await mao.olhar(1); expect(vista.alvos.length).toBeGreaterThan(0); }, { timeout: 15_000, interval: 300 });
    janela = vista.janelas.find((j) => j.titulo === 'Teste da maozinha')!;
    expect(janela).toMatchObject({ programa: 'Bancada', protegida: false, eu: false });
  }, 30_000);
  afterAll(async () => {
    mao.encerrar();
    programa?.kill();
    await new Promise((ok) => setTimeout(ok, 700));
    rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('olha: foto, janelas e alvos, sem o valor da senha nem do cartão', () => {
    expect(Buffer.from(vista.imagem.dados, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(vista.janelas.map((j) => j.titulo)).toEqual(expect.arrayContaining(['Teste da maozinha', 'Outra janela']));
    expect(alvo('Aperte aqui')).toMatchObject({ tipo: 'botao' });
    expect(alvo('Nome completo')).toMatchObject({ tipo: 'campo' });
    expect(alvo('Número do cartão')).toMatchObject({ tipo: 'campo', segredo: true });
    expect(alvo('Título do cartão')).toEqual({ tipo: 'campo', nome: 'Título do cartão', valor: 'Comprar pão', area: expect.anything() });
    expect(vista.alvos.filter((a) => a.segredo)).toHaveLength(3);
    expect(JSON.stringify(vista.alvos)).not.toMatch(/nao-pode-sair|nem-isto|nem-esse/);
    // Só o que está à vista: a lista tem 80 itens.
    expect(vista.alvos.filter((a) => a.nome.startsWith('Item ')).length).toBeLessThan(20);
  });

  it('clica por baixo do vidro com um, dois e o direito, e devolve o mouse', async () => {
    const { mouse } = estado();
    expect(await mao.ponto(meio(alvo('Aperte aqui')))).toMatchObject({ janela: { id: janela.id }, alvo: { tipo: 'botao', nome: 'Aperte aqui' } });
    await mao.clicar(meio(alvo('Aperte aqui')), 'um', janela.id);
    await fica({ um: 1, mouse });
    const dois = { x: meio(alvo('Aperte aqui')).x + 160, y: meio(alvo('Aperte aqui')).y };
    await mao.clicar(dois, 'dois', janela.id);
    await fica({ dois: 1 });
    await mao.clicar(dois, 'direito', janela.id);
    await fica({ um: 1, dois: 1, direito: 1, mouse });
  }, 30_000);

  it('não clica em outra janela, em senha, no próprio Menoli nem em programa de administrador', async () => {
    const outra = vista.janelas.find((j) => j.titulo === 'Outra janela')!;
    await recusa(mao.clicar(meio(alvo('Aperte aqui')), 'um', outra.id), 'mudou');
    await recusa(mao.clicar(meio(alvo('Número do cartão')), 'um', janela.id), 'segredo');
    const eu = new MexedorDoWindows(CODIGO_DA_MAO(SEM_ADMIN), join(pasta, 'Bancada.exe'));
    try { await recusa(eu.clicar(meio(alvo('Aperte aqui')), 'um', janela.id), 'eu'); await recusa(eu.trazer(janela.id), 'eu'); } finally { eu.encerrar(); }
    expect(SEM_ADMIN).not.toBe(CSHARP);
    const deVerdade = new MexedorDoWindows();
    try { await recusa(deVerdade.clicar(meio(alvo('Aperte aqui')), 'um', janela.id), 'protegida'); await recusa(deVerdade.tecla('a', 30, janela.id), 'protegida'); } finally { deVerdade.encerrar(); }
    await fica({ um: 0, teclas: '' });
  }, 90_000);

  it('rola a lista e arrasta a caixa até o lugar', async () => {
    const item = vista.alvos.find((a) => a.nome === 'Item 3')!;
    await mao.rolar(meio(item), 3, false, janela.id);
    await vi.waitFor(() => expect(estado().topo).toBeGreaterThan(2), { timeout: 5000 });
    await mao.rolar(meio(item), -3, false, janela.id);
    await fica({ topo: 0 });
    const botao = meio(alvo('Aperte aqui'));
    const de = { x: botao.x - 80 + 45, y: botao.y - 30 + 275 };
    await mao.arrastar(de, { x: de.x + 150, y: de.y + 40 }, 400, janela.id);
    await fica({ caixa: '170,290', pega: 'False' });
  }, 30_000);

  it('soltar para um arrastar no meio e não deixa o botão preso', async () => {
    const botao = meio(alvo('Aperte aqui'));
    const de = { x: botao.x - 80 + 45, y: botao.y - 30 + 275 };
    const indo = recusa(mao.arrastar(de, { x: de.x + 300, y: de.y }, 3000, janela.id), 'ocupado');
    await vi.waitFor(() => expect(estado().pega).toBe('True'), { timeout: 5000, interval: 20 });
    const t = Date.now();
    await mao.soltar();
    await indo;
    expect(Date.now() - t).toBeLessThan(1000);
    await fica({ pega: 'False' });
    // Depois de soltar, volta a obedecer.
    await mao.clicar(botao, 'um', janela.id);
    await fica({ um: 1 });
  }, 30_000);

  it('escreve só no campo comum, e nunca em senha, cartão ou com quebra de linha', async () => {
    await mao.clicar(meio(alvo('Nome completo')), 'um', janela.id);
    expect((await mao.foco()).alvo).toMatchObject({ tipo: 'campo', nome: 'Nome completo' });
    await mao.escrever('Olá, ação 👋', janela.id);
    await fica({ texto: 'Olá, ação 👋' });
    await recusa(mao.escrever('uma\nduas', janela.id), 'acao');
    for (const campo of ['segredo1', 'caixa', 'verso']) {
      await pedir(`foco ${campo}`);
      await recusa(mao.escrever('vazou', janela.id), 'segredo');
      await recusa(mao.tecla('a', 30, janela.id), 'segredo');
      expect((await mao.foco()).alvo).toMatchObject({ segredo: true });
    }
    await pedir('foco botao');
    await recusa(mao.escrever('nada', janela.id), 'sem_campo');
    await fica({ texto: 'Olá, ação 👋', secretos: 'nao-pode-sair,nem-isto,nem-esse' });
  }, 60_000);

  it('aperta e segura teclas só com a janela certa na frente, e solta quando mandam', async () => {
    await mao.tecla('a', 30, janela.id);
    await mao.tecla('ctrl+c', 30, janela.id);
    await fica({ teclas: 'A;CControlKey;CC;' });
    const indo = recusa(mao.tecla('d', 3000, janela.id), 'ocupado');
    await vi.waitFor(() => expect(estado().teclas).toContain('D;'), { timeout: 5000, interval: 20 });
    await mao.soltar();
    await indo;
    await recusa(mao.tecla('win' as 'a', 30, janela.id), 'acao');
    await pedir('outra');
    await fica({ ativa: 'o' });
    await recusa(mao.tecla('b', 30, janela.id), 'mudou');
    expect(estado().teclas).not.toContain('B;');
  }, 60_000);

  it('em um aviso do Windows, conta qual botão o Enter aperta', async () => {
    expect((await mao.foco()).padrao).toBeUndefined();
    await pedir('aviso');
    const aviso = await vi.waitFor(async () => { const f = await mao.foco(); expect(f.janela?.titulo).toBe('Aviso de teste'); return f; }, { timeout: 5000, interval: 100 });
    expect(aviso).toMatchObject({ padrao: 'OK', alvo: { tipo: 'botao', nome: 'OK' } });
    await mao.tecla('esc', 30, aviso.janela!.id);
    await fica({ ativa: 'f' });
  }, 30_000);

  it('traz a janela para a frente, minimizada ou atrás de outra, no mesmo lugar', async () => {
    const { lugar } = estado();
    await pedir('outra');
    await fica({ ativa: 'o' });
    await mao.trazer(janela.id);
    await fica({ ativa: 'f', lugar });
    await pedir('minimizar');
    await mao.trazer(janela.id);
    await fica({ ativa: 'f', lugar });
    await recusa(mao.trazer('1'), 'mudou');
  }, 60_000);
});
