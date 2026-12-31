import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { lerFoco, abrirOlheiro, CODIGO_DIARIO, DIARIO_CSHARP } from '../../servidor/diario';
import { DITADO_CSHARP, EscritorDoWindows } from '../../servidor/escritorWindows';
import { CSHARP } from '../../servidor/ferramentas/janelasWindows';
import { linhas, powershell } from '../../servidor/processos';

/** Uma janela com um campo comum, um de senha, um só de leitura e um botão. O teste escolhe o foco por um arquivo. */
const JANELA = String.raw`
using System; using System.Drawing; using System.IO; using System.Runtime.InteropServices; using System.Windows.Forms;
public static class Campos {
 [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
 [STAThread] public static void Main(string[] a) {
  string pasta = a[0]; string antes = "";
  Form f = new Form(); f.Text = "Teste do ditado"; f.Size = new Size(420, 320); f.TopMost = true; f.StartPosition = FormStartPosition.CenterScreen;
  TextBox texto = new TextBox(); texto.Name = "texto"; texto.Multiline = true; texto.Bounds = new Rectangle(10, 10, 380, 80);
  TextBox senha = new TextBox(); senha.Name = "segredo1"; senha.UseSystemPasswordChar = true; senha.Bounds = new Rectangle(10, 100, 380, 24);
  TextBox pin = new TextBox(); pin.Name = "caixa"; pin.AccessibleName = "Digite sua senha"; pin.Bounds = new Rectangle(10, 130, 380, 24);
  TextBox verso = new TextBox(); verso.Name = "verso"; verso.AccessibleName = "Código de segurança"; verso.Bounds = new Rectangle(10, 226, 180, 24);
  TextBox cartao = new TextBox(); cartao.Name = "frente"; cartao.AccessibleName = "Número do cartão"; cartao.Bounds = new Rectangle(200, 226, 180, 24);
  TextBox fixo = new TextBox(); fixo.Name = "fixo"; fixo.ReadOnly = true; fixo.Bounds = new Rectangle(10, 160, 380, 24);
  Button botao = new Button(); botao.Name = "botao"; botao.Text = "Enviar"; botao.Bounds = new Rectangle(10, 190, 120, 30);
  f.Controls.AddRange(new Control[] { texto, senha, pin, fixo, botao, verso, cartao });
  Timer t = new Timer(); t.Interval = 50; t.Tick += delegate {
   try {
    string q = File.Exists(pasta + "\\foco") ? File.ReadAllText(pasta + "\\foco") : "";
    if (q != antes) { antes = q; SetForegroundWindow(f.Handle); f.Activate(); foreach (Control c in f.Controls) if (c.Name == q) c.Focus(); }
    string quem = f.ActiveControl == null || !f.ContainsFocus ? "" : f.ActiveControl.Name;
    File.WriteAllText(pasta + "\\estado", quem + "|" + texto.Text.Replace("\r\n", "\n") + "|" + senha.Text + pin.Text + fixo.Text + verso.Text + cartao.Text);
   } catch (IOException) { }
  };
  f.Shown += delegate { SetForegroundWindow(f.Handle); f.Activate(); texto.Focus(); t.Start(); };
  Application.Run(f);
 }
}`;

// Abre uma janela e digita de verdade: só na máquina de testes, nunca no PC de quem desenvolve.
describe.runIf(process.platform === 'win32' && Boolean(process.env.CI))('digitando de verdade no Windows', () => {
  let pasta: string;
  let janela: ChildProcess;
  // A máquina de testes roda tudo como administrador, e isso ele recusa. Só esta conferência sai, e o teste de baixo prova que ela existe.
  const SEM_ADMIN = CSHARP.replace(' || alto != 0', '');
  const escritor = new EscritorDoWindows(SEM_ADMIN + DITADO_CSHARP);
  const estado = () => { try { const [foco = '', texto = '', resto = ''] = readFileSync(join(pasta, 'estado'), 'utf8').split('|'); return { foco, texto, resto }; } catch { return { foco: '', texto: '', resto: '' }; } };
  // A janela lê este arquivo o tempo todo, e o Windows recusa escrever no instante da leitura.
  const focar = async (nome: string) => { await vi.waitFor(() => writeFileSync(join(pasta, 'foco'), nome), { timeout: 5000, interval: 20 }); await vi.waitFor(() => expect(estado().foco).toBe(nome), { timeout: 10_000, interval: 50 }); };
  const tem = (texto: string) => vi.waitFor(() => expect(estado().texto).toBe(texto), { timeout: 5000, interval: 50 });

  beforeAll(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-ditado-real-'));
    writeFileSync(join(pasta, 'Campos.cs'), `\uFEFF${JANELA}`);
    const exe = join(pasta, 'Campos.exe');
    await powershell(`Add-Type -TypeDefinition ([IO.File]::ReadAllText('${join(pasta, 'Campos.cs')}')) -OutputAssembly '${exe}' -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms,System.Drawing`, undefined, 90_000);
    expect(existsSync(exe)).toBe(true);
    janela = spawn(exe, [pasta], { stdio: 'ignore' });
    await focar('texto');
  }, 120_000);
  afterAll(async () => {
    escritor.encerrar();
    janela?.kill();
    await new Promise((ok) => setTimeout(ok, 500));
    rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('recusa programa de administrador', async () => {
    expect(SEM_ADMIN).not.toBe(CSHARP);
    const deVerdade = new EscritorDoWindows();
    try { expect(await deVerdade.foco()).toMatchObject({ programa: 'Campos', campo: '', bloqueio: 'admin' }); } finally { deVerdade.encerrar(); }
  }, 60_000);

  it('escreve com acento, pula linha, apaga só o que escreveu e recusa senha', async () => {
    const f = await escritor.foco();
    expect(f).toMatchObject({ bloqueio: '' });
    await escritor.escrever(f.campo, 'Olá, ação!', false);
    await tem('Olá, ação!');
    await escritor.apagar(f.campo, 1);
    await tem('Olá, ação');
    await escritor.escrever(f.campo, ',', true);
    await tem('Olá, ação,');
    await escritor.linha(f.campo, 2);
    await tem('Olá, ação,\n\n');
    await escritor.apagar(f.campo);
    await tem('Olá, ação,');
    await escritor.linha(f.campo, 1);
    await escritor.escrever(f.campo, 'Segunda.', false);
    await tem('Olá, ação,\nSegunda.');
    await escritor.apagar(f.campo);
    await tem('Olá, ação,\n');

    for (const [campo, bloqueio] of [['segredo1', 'senha'], ['caixa', 'senha'], ['verso', 'senha'], ['frente', 'senha'], ['fixo', 'sem_campo'], ['botao', 'sem_campo']] as const) {
      await focar(campo);
      expect((await escritor.foco()).bloqueio, campo).toBe(bloqueio);
      // Mesmo com o campo antigo na mão, ele olha de novo antes de digitar.
      await expect(escritor.escrever(f.campo, 'vazou', false), campo).rejects.toThrow(bloqueio);
    }
    await new Promise((ok) => setTimeout(ok, 300));
    await vi.waitFor(() => expect(estado()).toMatchObject({ foco: 'botao', texto: 'Olá, ação,\n', resto: '' }));
  }, 90_000);

  it('não apaga depois que a pessoa mexeu, e conta certo uma letra de dois códigos', async () => {
    await focar('texto');
    const f = await escritor.foco();
    await escritor.escrever(f.campo, 'Oi 👋', false);
    await tem('Olá, ação,\nOi 👋');
    await escritor.apagar(f.campo);
    await tem('Olá, ação,\n');
    await escritor.escrever(f.campo, 'Dele.', false);
    await tem('Olá, ação,\nDele.');
    // Outro "alguém" escreve no mesmo campo, sem este escritor saber.
    const pessoa = new EscritorDoWindows(SEM_ADMIN + DITADO_CSHARP);
    try { await pessoa.escrever((await pessoa.foco()).campo, ' Meu.', false); } finally { pessoa.encerrar(); }
    await tem('Olá, ação,\nDele. Meu.');
    await expect(escritor.apagar(f.campo)).rejects.toThrow('mexeu');
    await tem('Olá, ação,\nDele. Meu.');
  }, 90_000);

  // Aqui, e não em outro arquivo: dois testes brigando pela janela da frente atrapalhariam um ao outro.
  it('a memória do dia vê a janela da frente, menos a de administrador e com ninguém no PC', async () => {
    await focar('texto');
    const olhar = async (csharp: string, paradoMax: number) => {
      const p = abrirOlheiro(CODIGO_DIARIO(process.pid, process.execPath, 200, paradoMax), csharp + DIARIO_CSHARP);
      try { for await (const l of linhas(p)) return lerFoco(l); throw new Error('não respondeu'); } finally { p.kill(); }
    };
    expect(await olhar(SEM_ADMIN, 1_000_000_000)).toEqual({ programa: 'Campos', titulo: 'Teste do ditado' });
    expect(await olhar(CSHARP, 1_000_000_000)).toBeNull();
    await new Promise((ok) => setTimeout(ok, 400));
    expect(await olhar(SEM_ADMIN, 100)).toBeNull();
  }, 90_000);
});
