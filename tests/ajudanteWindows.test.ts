import { afterAll, describe, expect, it } from 'vitest';
import { AjudanteDoWindows } from '../servidor/ajudanteWindows';
import { DITADO_CSHARP } from '../servidor/escritorWindows';
import { CSHARP } from '../servidor/ferramentas/janelasWindows';
import { jsonParaPowerShell } from '../servidor/processos';

const em64 = (t: string) => Buffer.from(t, 'utf8').toString('base64');
const COMECO = "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$c=ConvertFrom-Json ([Console]::In.ReadLine())";
const RESPONDER = (conta: string) => `while($null -ne ($l=[Console]::In.ReadLine())){$q=$l.Split("\`t");$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($q[2]));[Console]::Out.WriteLine("$($q[0])\`tok\`t$(${conta})");[Console]::Out.Flush()}`;

it('o que vai para o PowerShell só tem ASCII e volta igual', () => {
  const texto = 'ação "ü" \\ \n 👋 cartão';
  expect(jsonParaPowerShell({ texto })).toMatch(/^[\x20-\x7e]+$/);
  expect(JSON.parse(jsonParaPowerShell({ texto }))).toEqual({ texto });
});

// Nenhum dos dois abre janela nem mexe em nada.
describe.runIf(process.platform === 'win32')('com o PowerShell de verdade', () => {
  const abertos: AjudanteDoWindows[] = [];
  const abrir = (script: string, codigo: string) => { const a = new AjudanteDoWindows(script, codigo, (m) => new Error(m)); abertos.push(a); return a; };
  afterAll(() => { for (const a of abertos) a.encerrar(); });

  it('o código chega com os acentos', async () => {
    const codigo = 'ação, "você" e 👋';
    const a = abrir(`${COMECO}\n${RESPONDER('[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($c))')}`, codigo);
    expect(Buffer.from((await a.pedir('ler', em64('x')))[0]!, 'base64').toString('utf8')).toBe(codigo);
  }, 60_000);

  it('o ditado reconhece pelo nome um campo de senha, de código e de cartão, com e sem acento', async () => {
    const a = abrir(`${COMECO}
Add-Type -TypeDefinition $c -ReferencedAssemblies System.Core,UIAutomationClient,UIAutomationTypes,WindowsBase
$r=[MDitado].GetField('Segredo','NonPublic,Static').GetValue($null)
${RESPONDER('$r.IsMatch($t)')}`, CSHARP + DITADO_CSHARP);
    const barra = async (nome: string) => (await a.pedir('ver', em64(nome)))[0];
    for (const nome of ['Código de segurança', 'codigo de seguranca', 'Código de verificação', 'Número do cartão', 'NÚMERO DO CARTÃO', 'numero do cartao', 'Cartão de crédito', 'Card number', 'Sua senha']) expect(await barra(nome), nome).toBe('True');
    for (const nome of ['Título do cartão', 'Mensagem', 'Código do produto', 'Descrição']) expect(await barra(nome), nome).toBe('False');
  }, 60_000);
});
