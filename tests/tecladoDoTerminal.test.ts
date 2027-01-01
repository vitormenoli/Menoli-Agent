import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { completar, completarDoConector } from '../app/completar';
import { Teclado } from '../app/teclado';
import { AJUDA, COMANDOS, comArquivos, type DoTerminal } from '../nucleo/linhaDeComando';
import { ComandoNoPc } from '../servidor/comandoNoPc';

/** Um terminal de mentira: o bastante para ver o que a pessoa veria. */
class Terminal {
  linhas: string[][] = [[]];
  y = 0;
  x = 0;
  constructor(readonly largura: number) {}
  escrever(t: string): void {
    for (const [p] of t.matchAll(/\u001b\[\??[\d;]*[A-Za-z]|[\s\S]/g)) {
      const m = /^\u001b\[(\d*)([A-Z])$/.exec(p), n = Number(m?.[1] || 1);
      if (m?.[2] === 'A') this.y = Math.max(0, this.y - n);
      else if (m?.[2] === 'B') this.y += n;
      else if (m?.[2] === 'G') this.x = n - 1;
      else if (m?.[2] === 'C') this.x = Math.min(this.largura - 1, this.x + n);
      else if (m?.[2] === 'D') this.x = Math.max(0, this.x - n);
      else if (m?.[2] === 'J') { this.linhas.length = Math.min(this.linhas.length, this.y + 1); this.linhas[this.y]!.length = Math.min(this.linhas[this.y]!.length, this.x); }
      else if (p.startsWith('\u001b')) continue;
      else if (p === '\n') { this.y += 1; this.x = 0; } else if (p === '\r') this.x = 0;
      else {
        if (this.x === this.largura) { this.y += 1; this.x = 0; }
        while (this.linhas.length <= this.y) this.linhas.push([]);
        const l = this.linhas[this.y]!;
        while (l.length < this.x) l.push(' ');
        l[this.x] = p;
        this.x += 1;
      }
      while (this.linhas.length <= this.y) this.linhas.push([]);
    }
  }
  get tela(): string { return this.linhas.map((l) => l.join('').trimEnd()).join('\n').trimEnd(); }
}

const montar = (largura = 40, naHora?: (l: string) => boolean) => {
  const terminal = new Terminal(largura);
  const entrada = new PassThrough();
  const saida = Object.assign(new Writable({ decodeStrings: false, write: (t: string | Buffer, _e, ok) => { terminal.escrever(String(t)); ok(); } }), { columns: largura });
  const interromper = vi.fn<(onde: string, escrevia: boolean) => void>();
  const fechar = vi.fn(), imagem = vi.fn<(n: number) => void>();
  const t = new Teclado({ ...(naHora ? { naHora } : {}), entrada, saida, interromper, fechar, imagem, completar: (l) => (l === '/me' ? [['/meta '], l] : [[], '']), marcaDaFila: (f) => `${f.length ? `[${f.length} na fila] ` : ''}> ` });
  return { t, terminal, interromper, fechar, imagem, bater: (x: string) => { entrada.emit('data', Buffer.from(x)); } };
};
const CIMA = '\u001b[A', ESQUERDA = '\u001b[D';

describe('o teclado do comando menoli', () => {
  it('o que é atendido na hora não entra na fila', async () => {
    const naHora = vi.fn((l: string) => l.startsWith('/rapida')), { t, bater } = montar(40, naHora);
    bater('/rapida o que é isso?\r');
    bater('depois faz isto\r');
    expect(naHora.mock.calls.map((c) => c[0])).toEqual(['/rapida o que é isso?', 'depois faz isto']);
    expect(await t.pedido('> ')).toBe('depois faz isto');
    expect(t.esvaziarFila()).toBe(0);
  });
  it('o que não deu para juntar volta para a fila, ou vai na hora se ela já espera um pedido', async () => {
    const { t, terminal, bater } = montar(40, (l) => l.startsWith('+'));
    bater('+ em azul\r');
    expect(t.temFila).toBe(false);
    t.enfileirar('em azul');
    expect(t.temFila).toBe(true);
    expect(await t.pedido('> ')).toBe('em azul');
    const p = t.pedido('> ');
    bater('outra co');
    t.enfileirar('em verde');
    expect(await p).toBe('em verde');
    expect(terminal.tela).toContain('> em verde');
    bater('isa\r');
    expect(await t.pedido('> ')).toBe('outra coisa');
  });
  it('uma dúvida no meio de uma pergunta não responde a pergunta', async () => {
    const { t, terminal, bater } = montar(40, (l) => l.startsWith('/rapida')), resposta = vi.fn();
    const p = t.pergunta('Autorizar? ').then(resposta);
    bater('/rapida o que é isso?\r');
    await new Promise((ok) => setTimeout(ok, 20));
    expect(resposta).not.toHaveBeenCalled();
    expect(terminal.tela.split('\n').at(-1)).toContain('Autorizar?');
    bater('s\r');
    await p;
    expect(resposta).toHaveBeenCalledWith('s');
  });
  it('edita no meio, completa com Tab e traz o pedido antigo com a seta', async () => {
    const { t, terminal, bater } = montar();
    let l = t.pedido('> ');
    bater(`olá mundo${ESQUERDA.repeat(6)}X\r`);
    expect(await l).toBe('oláX mundo');
    l = t.pedido('> ');
    bater('/me\t');
    await vi.waitFor(() => expect(terminal.tela).toContain('> /meta'));
    bater('arruma\r');
    expect(await l).toBe('/meta arruma');
    const sim = t.pergunta('Certo? ');
    bater('s\r');
    expect(await sim).toBe('s');
    l = t.pedido('> ');
    bater(`${CIMA}${CIMA}\r`);
    // O "s" não é pedido, então não volta.
    expect(await l).toBe('oláX mundo');
  });

  it('o que eu escrevo sai acima do que a pessoa digita, sem quebrar a minha linha', () => {
    const { t, terminal, bater } = montar();
    t.escrever('Linha 1 da ');
    bater('próximo');
    expect(terminal.tela).toBe('Linha 1 da\n> próximo');
    t.escrever('resposta');
    expect(terminal.tela).toBe('Linha 1 da\n> próximo');
    t.escrever(' inteira.\nLinha 2');
    expect(terminal.tela).toBe('Linha 1 da resposta inteira.\n> próximo');
    bater('\u007f'.repeat(7));
    expect(terminal.tela).toBe('Linha 1 da resposta inteira.\nLinha 2');
    t.escrever(' segue.\n');
    expect(terminal.tela).toBe('Linha 1 da resposta inteira.\nLinha 2 segue.');
  });

  it('uma linha maior que a janela se ajeita inteira, e sai inteira', () => {
    const { t, terminal, bater } = montar(20);
    t.escrever('Resposta: ');
    bater('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(terminal.tela).toBe('Resposta:\n> abcdefghijklmnopqr\nstuvwxyz0123456789');
    bater(`${ESQUERDA.repeat(20)}#`);
    expect(terminal.tela).toBe('Resposta:\n> abcdefghijklmnop#q\nrstuvwxyz0123456789');
    t.escrever('pronta.\n');
    expect(terminal.tela).toBe('Resposta: pronta.\n> abcdefghijklmnop#q\nrstuvwxyz0123456789');
    bater('\u0005');
    bater('\u007f'.repeat(40));
    expect(terminal.tela).toBe('Resposta: pronta.');
  });

  it('o pedido escrito enquanto eu trabalho espera a vez, e o rascunho fica', async () => {
    const { t, terminal, bater } = montar();
    t.escrever('Trabal');
    bater('depois isto\r');
    bater('meu ras');
    expect(terminal.tela).toBe('Trabal\n[1 na fila] > meu ras');
    t.escrever('hando.\n');
    expect(await t.pedido('> ')).toBe('depois isto');
    expect(terminal.tela).toBe('Trabalhando.\n> depois isto\n> meu ras');
    t.escrever('Feito.\n');
    const l = t.pedido('> ');
    bater('cunho\r');
    expect(await l).toBe('meu rascunho');
    expect(t.esvaziarFila()).toBe(0);
  });

  it('a pergunta que aparece no meio de uma palavra não come o que a pessoa digitava', async () => {
    vi.useFakeTimers();
    try {
      const { t, terminal, bater } = montar();
      bater('sim, mas ');
      const p = t.pergunta('Rodar? (s/N) ', true);
      bater('antes ');
      expect(terminal.tela).toBe('Rodar? (s/N)');
      vi.advanceTimersByTime(500);
      bater('s\r');
      expect(await p).toBe('s');
      expect(terminal.tela).toBe('Rodar? (s/N) s\n> sim, mas antes');
      // Sem ninguém digitando, a primeira tecla já é a resposta.
      bater('\u0015');
      vi.advanceTimersByTime(2000);
      const q = t.pergunta('Rodar? (s/N) ', true);
      bater('n\r');
      expect(await q).toBe('n');
    } finally { vi.useRealTimers(); }
  });

  it('uma pergunta com o pedido esperando: o que a pessoa escrevia volta, e o pedido continua valendo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { t, terminal, bater } = montar();
    const pedido = t.pedido('> ');
    bater('meu próximo');
    vi.setSystemTime(Date.now() + 5000);
    t.escrever('O comando 2 terminou.\n');
    const sim = t.pergunta('Copiar? ');
    expect(terminal.tela).toBe('O comando 2 terminou.\nCopiar?');
    bater('s\r');
    expect(await sim).toBe('s');
    expect(terminal.tela).toBe('O comando 2 terminou.\nCopiar? s\n> meu próximo');
    bater(' pedido\r');
    expect(await pedido).toBe('meu próximo pedido');
    // O Enter que saiu junto com a pergunta vale para o pedido.
    const outro = t.pedido('> ');
    bater('roda');
    const nao = t.pergunta('Apagar? ', true);
    bater(' de novo\r');
    vi.setSystemTime(Date.now() + 5000);
    t.largar();
    expect(await outro).toBe('roda de novo');
    void nao;
    const fim = t.pedido('> ');
    void t.pergunta('E agora? ');
    bater('\u0004');
    expect(await fim).toBeNull();
    vi.useRealTimers();
  });

  it('um texto colado com várias linhas vira uma marca, e vai inteiro', async () => {
    const { t, terminal, bater } = montar();
    const l = t.pedido('> ');
    bater('explica \u001b[20');
    bater('0~um\r\ndois\u001b[31m\u001b[201~ e \u001b[200~só isto\u001b[201~');
    expect(terminal.tela).toBe('> explica [Colado 1: 2 linhas] e só isto');
    bater(`\u001b[200~${'x'.repeat(3000)}\u001b[201~\r`);
    const lido = t.abrirColados((await l)!);
    expect(lido.texto).toBe('explica um\ndois[31m e só isto[Colado 2: 3000 letras]');
    expect(lido.anexos).toEqual(['x'.repeat(3000)]);
    expect(t.abrirColados('[Colado 9: 2 linhas]').texto).toBe('[Colado 9: 2 linhas]');
  });

  it('Ctrl+V e Alt+V põem a marca da imagem onde o cursor está, e ela sai se não tinha imagem', async () => {
    const { t, terminal, imagem, bater } = montar();
    let l = t.pedido('> ');
    bater('olha isto\u0016e isto ');
    expect(terminal.tela).toBe('> olha isto [Imagem 1] e isto');
    bater('\u001bv');
    expect(imagem.mock.calls).toEqual([[1], [2]]);
    bater('fim');
    t.tirarImagem(1);
    t.escrever('Não tem nenhuma imagem copiada.\n');
    expect(terminal.tela).toBe('Não tem nenhuma imagem copiada.\n> olha isto e isto [Imagem 2] fim');
    bater('!\r');
    const lido = t.abrirColados((await l)!);
    expect(lido).toEqual({ texto: 'olha isto e isto [Imagem 1] fim!', anexos: [], imagens: [2] });
    expect(t.abrirColados('[Imagem 2] e [Imagem 1] e [Imagem 2] e [Imagem 7]')).toMatchObject({ texto: '[Imagem 1] e [Imagem 2] e [Imagem 1] e [Imagem 7]', imagens: [2, 1] });
    // Em uma pergunta de sim ou não, não entra nada.
    const sim = t.pergunta('Certo? ');
    bater('\u0016s\r');
    expect(await sim).toBe('s');
    expect(imagem).toHaveBeenCalledTimes(2);
    // Enquanto eu trabalho, vai para o próximo pedido.
    bater('\u0016');
    expect(terminal.tela).toMatch(/> \[Imagem 3\]$/);
    t.tirarImagem(3);
    expect(terminal.tela).toMatch(/Certo\? s$/);
    // O /imagem começa o próximo pedido com ela.
    expect(t.porImagem()).toBe(4);
    l = t.pedido('> ');
    bater('o que é?\r');
    expect(t.abrirColados((await l)!)).toMatchObject({ texto: '[Imagem 1] o que é?', imagens: [4] });
  });

  it('Ctrl+J, Alt+Enter e uma barra sozinha no fim pulam linha', async () => {
    const { t, bater } = montar();
    let l = t.pedido('> ');
    bater('um\ndois\u001b\rtrês \\\rquatro\r');
    expect(await l).toBe('um\ndois\ntrês \nquatro');
    l = t.pedido('> ');
    bater('\u001b[A\r');
    expect(await l).toBe('um\ndois\ntrês \nquatro');
    l = t.pedido('> ');
    bater('abre C:\\jogos\\\r');
    expect(await l).toBe('abre C:\\jogos\\');
  });

  it('Ctrl+C apaga a linha, para o trabalho ou recusa a pergunta, e Ctrl+D sai', async () => {
    const { t, interromper, fechar, bater } = montar();
    const l = t.pedido('> ');
    bater('apaga isto\u0003');
    expect(interromper).toHaveBeenLastCalledWith('pedido', true);
    bater('\u0003');
    expect(interromper).toHaveBeenLastCalledWith('pedido', false);
    bater('vai\r');
    expect(await l).toBe('vai');
    bater('\u0003');
    expect(interromper).toHaveBeenLastCalledWith('trabalho', false);
    const p = t.pergunta('Rodar? ');
    bater('\u0003');
    expect(await p).toBe('');
    expect(interromper).toHaveBeenLastCalledWith('pergunta', false);
    bater('\u0004');
    expect(fechar).toHaveBeenCalledOnce();
    expect(await t.pedido('> ')).toBeNull();
  });
});

describe('os arquivos citados no terminal', () => {
  const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-cita-')));
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));
  for (const p of ['notas', 'src/partes', 'node_modules/botao']) mkdirSync(join(pasta, p), { recursive: true });
  for (const f of ['notas/reunião de hoje.md', 'src/partes/botao.ts', 'src/partes/botaozinho.ts', 'src/unico-aqui.ts', '.segredo']) writeFileSync(join(pasta, f), 'x');

  it('o que existe vira o caminho inteiro, mesmo com espaço no nome', () => {
    const tem = ['notas/reunião de hoje.md', 'leia.txt', 'notas'];
    const c = (t: string) => comArquivos(t, (n) => (tem.includes(n) ? `/p/${n}` : null));
    expect(c('resume @notas/reunião de hoje.md e @leia.txt, tá?')).toBe('resume "/p/notas/reunião de hoje.md" e "/p/leia.txt", tá?');
    expect(c('@"leia.txt"\n(@notas)')).toBe('"/p/leia.txt"\n("/p/notas")');
    for (const igual of ['manda para ana@leia.txt', '@nada aqui', 'oi @', '@ leia.txt', 'sem nada']) expect(c(igual)).toBe(igual);
  });
  it('com as linhas no fim, o pedido diz quais são', () => {
    const c = (x: string) => comArquivos(x, (n) => (['app.ts', 'dois nomes.ts', 'nota#2'].includes(n) ? `/p/${n}` : null));
    expect(c('explica @app.ts#L10-40.')).toBe('explica "/p/app.ts" (linhas 10 a 40).');
    expect(c('e @app.ts#7 e @dois nomes.ts#L9-L3')).toBe('e "/p/app.ts" (linha 7) e "/p/dois nomes.ts" (linhas 3 a 9)');
    expect(c('@"dois nomes.ts"#L2-5 tá?')).toBe('"/p/dois nomes.ts" (linhas 2 a 5) tá?');
    expect(c('lê @nota#2')).toBe('lê "/p/nota#2"');
    for (const igual of ['@nada.ts#L1-2', '@app.ts#L0', '@app.ts#titulo']) expect(c(igual)).toBe(igual);
  });
  it('o Tab completa comandos, pastas e nomes que estão mais fundo', () => {
    const mostrar = vi.fn();
    const c = (l: string) => completar(l, pasta, ['canal:resumo'], mostrar);
    expect(c('/mod')).toEqual([['/modelo '], '/mod']);
    expect(c('/can')[0]).toEqual(['/canal:resumo ']);
    expect(c('/meta arruma')).toEqual([[], '']);
    expect(c('lê @')[0]).toEqual(['node_modules/', 'notas/', 'src/']);
    expect(c('lê @notas/reunião de')).toEqual([['notas/reunião de hoje.md '], 'notas/reunião de']);
    expect(c('lê @.s')[0]).toEqual(['.segredo ']);
    expect(c('lê @unico')).toEqual([['src/unico-aqui.ts '], 'unico']);
    expect(mostrar).not.toHaveBeenCalled();
    expect(c('lê @BOTAO')).toEqual([[], '']);
    expect(mostrar).toHaveBeenCalledWith(['src/partes/botao.ts', 'src/partes/botaozinho.ts']);
    expect(c('sem nada')).toEqual([[], '']);
    for (const x of COMANDOS) expect(AJUDA).toContain(`/${x}`);
  });
  it('sem arquivo que sirva, o Tab procura nos conectores', async () => {
    const r = (nome: string) => ({ uri: nome, nome, descricao: '', conector: { id: 'n', nome: 'Notas' } });
    const mostrar = vi.fn(), procurar = vi.fn(async (t: string) => (t === 'ata' ? [r('Ata de terça')] : t === '[Notas: l' ? [r('Lista 1'), r('Lista 2')] : []));
    expect(await completarDoConector('resume @ata', procurar, mostrar)).toEqual([['[Notas: Ata de terça] '], 'ata']);
    expect(await completarDoConector('resume @[Notas: l', procurar, mostrar)).toEqual([[], '']);
    expect(mostrar).toHaveBeenCalledWith(['[Notas: Lista 1]', '[Notas: Lista 2]']);
    procurar.mockClear();
    for (const x of ['resume @', 'resume @a', 'sem nada', 'resume @[Notas: Ata de terça] ', 'ana@casa']) expect(await completarDoConector(x, procurar, mostrar)).toEqual([[], '']);
    expect(procurar).not.toHaveBeenCalled();
  });
});

/** Entra no console de outro processo, aperta teclas nele e lê a tela. É assim que dá para testar sem uma janela na frente da pessoa. */
const ALHEIO = `$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Alheio {
  [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)] public struct Tecla { [FieldOffset(0)] public ushort tipo; [FieldOffset(4)] public int desce; [FieldOffset(8)] public ushort vezes; [FieldOffset(10)] public ushort vk; [FieldOffset(12)] public ushort scan; [FieldOffset(14)] public char letra; [FieldOffset(16)] public uint controle; }
  [StructLayout(LayoutKind.Sequential)] public struct Info { public short larg, alt, x, y; public ushort cor; public short e, t, d, b, ml, ma; }
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "WriteConsoleInputW", SetLastError = true)] static extern bool Por(IntPtr h, Tecla[] t, uint n, out uint foi);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "ReadConsoleOutputCharacterW")] static extern bool Ler(IntPtr h, StringBuilder t, uint n, int onde, out uint foi);
  [DllImport("kernel32.dll")] static extern bool GetConsoleScreenBufferInfo(IntPtr h, out Info i);
  static IntPtr Abrir(string n) { return CreateFile(n, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); }
  public static void Entrar(uint pid) { FreeConsole(); if (!AttachConsole(pid)) throw new Exception("AttachConsole " + Marshal.GetLastWin32Error()); }
  public static void Apertar(string s) {
    var t = new Tecla[s.Length * 2];
    for (int i = 0; i < s.Length; i++) for (int k = 0; k < 2; k++) {
      char c = s[i]; ushort vk = 0; uint ctrl = 0; char letra = c;
      if (c == '\\u2191') { vk = 0x26; letra = '\\0'; ctrl = 0x100; } else if (c == '\\u2190') { vk = 0x25; letra = '\\0'; ctrl = 0x100; }
      else if (c == '\\u24e5') { vk = 0x56; letra = 'v'; ctrl = 2; }
      else if (c == '\\r') vk = 0x0D; else if (c == '\\b') vk = 8; else if (c == '\\t') vk = 9; else if (c < ' ') { vk = (ushort)(c + 64); ctrl = 8; }
      t[i * 2 + k] = new Tecla { tipo = 1, desce = k == 0 ? 1 : 0, vezes = 1, vk = vk, letra = letra, controle = ctrl };
    }
    uint foi; if (!Por(Abrir("CONIN$"), t, (uint)t.Length, out foi)) throw new Exception("WriteConsoleInput " + Marshal.GetLastWin32Error());
  }
  public static string Tela() {
    var h = Abrir("CONOUT$"); Info i; GetConsoleScreenBufferInfo(h, out i);
    var r = new StringBuilder();
    for (int y = 0; y <= i.y; y++) { var l = new StringBuilder(i.larg + 1); uint foi; Ler(h, l, (uint)i.larg, y << 16, out foi); r.Append(l.ToString().Substring(0, (int)foi).TrimEnd()).Append('\\n'); }
    return r.ToString();
  }
}
'@
$p = Start-Process -FilePath $env:ALVO -WorkingDirectory $env:ONDE -WindowStyle Hidden -PassThru
$null = $p.Handle
Start-Sleep -Milliseconds 800
[Alheio]::Entrar($p.Id)
$sai = New-Object IO.StreamWriter ([Console]::OpenStandardOutput()); $sai.AutoFlush = $true
$sai.WriteLine('pronto')
$le = New-Object IO.StreamReader ([Console]::OpenStandardInput()), ([Text.Encoding]::ASCII)
while ($null -ne ($l = $le.ReadLine())) {
  if ($l -eq 'tela') { $r = $(try { [Alheio]::Tela() } catch { '' }) } elseif ($l -eq 'saiu') { $r = $(if ($p.WaitForExit(8000)) { [string]$p.ExitCode } else { 'vivo' }) }
  elseif ($l -eq 'mata') { if (-not $p.HasExited) { $null = taskkill.exe /pid $p.Id /t /f }; $r = '' }
  else { [Alheio]::Apertar([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l))); $r = '' }
  $sai.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($r)))
}
`;

describe.runIf(process.platform === 'win32')('o teclado no console do Windows', () => {
  const dados = mkdtempSync(join(tmpdir(), 'menoli-console-'));
  const chave = `Software\\MenoliTesteConsole-${process.pid}`;
  const chegou: DoTerminal[] = [];
  let servidor: WebSocketServer;
  let ponte: ChildProcessWithoutNullStreams;
  let veio = '';
  const esperas: Array<(l: string) => void> = [];
  const dizer = (l: string): Promise<string> => new Promise((ok) => { esperas.push(ok); if (l) ponte.stdin.write(`${l}\n`); });
  const tela = async (): Promise<string> => Buffer.from(await dizer('tela'), 'base64').toString();
  const bater = (t: string): Promise<string> => dizer(Buffer.from(t).toString('base64'));
  const aparece = (t: string | RegExp) => vi.waitFor(async () => expect(await tela()).toMatch(t), { timeout: 20_000, interval: 250 });

  beforeAll(async () => {
    servidor = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((ok) => servidor.once('listening', ok));
    servidor.on('connection', (s) => s.on('message', (cru) => {
      const m = JSON.parse(String(cru)) as DoTerminal;
      chegou.push(m);
      const mandar = (x: unknown) => s.send(JSON.stringify(x));
      if (m.tipo === 'entrar') mandar({ tipo: 'pronto', nome: 'Menoli', ia: 'teste' });
      if (m.tipo === 'ver_imagem') mandar({ tipo: 'imagem', n: m.n, porque: 'Sem imagem.' });
      if (m.tipo !== 'falar') return;
      if (m.texto.startsWith('devagar')) return mandar({ tipo: 'trecho', id: m.id, texto: 'Fazendo com ação…' });
      mandar({ tipo: 'trecho', id: m.id, texto: `Ouvi: ${m.texto.length}` });
      mandar({ tipo: 'resposta', id: m.id, texto: `Ouvi: ${m.texto.length}` });
    }));
    writeFileSync(join(dados, 'sessao.json'), JSON.stringify({ porta: (servidor.address() as AddressInfo).port, token: 't' }));
    const cli = join(dados, 'cli.cjs');
    await build({ entryPoints: ['app/cli.ts'], outfile: cli, bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron'], logLevel: 'silent' });
    await new ComandoNoPc({ pastaDados: dados, programa: process.execPath, cli, chave }).mudar(true);
    writeFileSync(join(dados, 'alheio.ps1'), `\ufeff${ALHEIO}`);
    ponte = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(dados, 'alheio.ps1')], { windowsHide: true, env: { ...process.env, NO_COLOR: '1', ALVO: join(dados, 'bin', 'menoli.cmd'), ONDE: dados } });
    ponte.stderr.on('data', (d: Buffer) => console.error(String(d)));
    ponte.stdout.on('data', (d: Buffer) => { veio += String(d); for (let i = veio.indexOf('\n'); i >= 0; i = veio.indexOf('\n')) { esperas.shift()?.(veio.slice(0, i).trim()); veio = veio.slice(i + 1); } });
    expect(await dizer('')).toBe('pronto');
  }, 90_000);
  afterAll(async () => {
    if (ponte?.exitCode === null) { await dizer('mata'); ponte.kill(); }
    servidor.close();
    try { execFileSync('reg.exe', ['delete', `HKCU\\${chave}`, '/f'], { windowsHide: true, stdio: 'ignore' }); } catch { /* não chegou a criar */ }
    await vi.waitFor(() => rmSync(dados, { recursive: true, force: true }), 10_000).catch(() => undefined);
  }, 30_000);

  it('edita, traz o pedido antigo, cola várias linhas, para com Ctrl+C e sai', async () => {
    await aparece(/^> ?$/m);
    await bater('olá munddo\u2190\bX\r');
    await aparece(/^Ouvi: 10$/m);
    const falas = () => chegou.filter((m) => m.tipo === 'falar').map((m) => m.texto);
    expect(falas()).toEqual(['olá mundXo']);
    await bater('\u2191');
    await aparece(/> olá mundXo\n$/);
    await bater('!\r');
    await vi.waitFor(() => expect(falas().at(-1)).toBe('olá mundXo!'), 10_000);
    await aparece(/^Ouvi: 11\n\n> ?$/m);
    await bater('um\rdois\rtrês');
    await aparece('[Colado 1: 3 linhas]');
    await bater('\r');
    await vi.waitFor(() => expect(falas().at(-1)).toBe('um\ndois\ntrês'), 10_000);
    await aparece(/^Ouvi: 12\n\n> ?$/m);
    // Alt+V: o console conta a tecla, e a marca sai quando não tem imagem.
    await bater('olha \u24e5');
    await aparece(/^Sem imagem\.\n> olha$/m);
    expect(chegou.at(-1)).toEqual({ tipo: 'ver_imagem', n: 1 });
    await bater(`${'\b'.repeat(5)}devagar\r`);
    await aparece('Fazendo com ação…');
    await bater('\u0003');
    await aparece(/^Parei\.\n\n> ?$/m);
    expect(chegou.at(-1)).toEqual({ tipo: 'parar' });
    await bater('\u0003\u0003');
    expect(Buffer.from(await dizer('saiu'), 'base64').toString()).toBe('130');
  }, 90_000);
});
