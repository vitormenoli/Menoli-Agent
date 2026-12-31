import { tudoLiberado } from '../nucleo/autonomo';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { conferirIa, falaDaTela, telaSempre, type EstadoTela, type Olhar, type Olhos } from '../nucleo/ferramentas/tela';
import { normalizar } from '../nucleo/texto';
import type { Imagem } from '../nucleo/provedores/tipos';
import type { Config } from '../nucleo/tipos';
import { powershell } from './processos';
import { guardaSegredo } from './segredo';

/** Senhas, bancos e navegação privada. Vale para o título da janela e para o nome do programa. */
const NUNCA = /1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton ?pass|enpass|roboform|gerenciador de senhas|password manager|\bbanco\b(?! de dados)|\bbank(?:ing)?\b|nubank|\bitau\b|bradesco|santander|sicredi|sicoob|picpay|mercado pago|paypal|metamask|inprivate|incognito|anonima|navegacao privativa|private browsing/;

export interface Janela { titulo: string; programa: string }
/** Editor com um arquivo de chave ou senha aberto: ".env - site - Visual Studio Code", "senhas.txt - Bloco de Notas". */
const temSegredo = (titulo: string): boolean => titulo.split(/\s[-–—|•]\s/).some((x) => {
  const nome = x.trim().replace(/^[^\p{L}\p{N}.\\/]+/u, '').split(/[\\/]/).at(-1)!;
  return /^\.|^id_|\.\w{1,10}$/.test(nome) && guardaSegredo(nome);
});
export function proibida(j: Janela, extras: string[]): boolean {
  const t = normalizar(`${j.titulo} ${j.programa}`);
  return NUNCA.test(t) || temSegredo(j.titulo) || extras.some((x) => { const n = normalizar(x).trim(); return n.length > 1 && t.includes(n); });
}

/** O tamanho vem do DWM (9): o GetWindowRect conta a borda invisível, e uma janela maximizada passaria para o monitor vizinho.
 * O começo dos scripts que fotografam a tela: monitores, da esquerda para a direita, e janelas visíveis, da frente para trás. */
export const LER_AS_JANELAS = String.raw`
$pedido=[Console]::In.ReadToEnd()|ConvertFrom-Json
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition @'
using System;using System.Collections.Generic;using System.Runtime.InteropServices;using System.Text;
public static class T{
delegate bool F(IntPtr h,IntPtr l);public struct R{public int a,b,c,d;}
[DllImport("user32.dll")]static extern bool EnumWindows(F f,IntPtr l);[DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out R r);
[DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);[DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr h,int a,out int v,int n);[DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr h,int a,out R v,int n);
[DllImport("user32.dll")]public static extern bool SetProcessDpiAwarenessContext(IntPtr v);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
public class J{public IntPtr Id;public string Titulo;public uint Pid;public int X,Y,W,H;}
public static List<J> Ver(){var l=new List<J>();EnumWindows((h,_)=>{int k;if(!IsWindowVisible(h)||IsIconic(h))return true;if(DwmGetWindowAttribute(h,14,out k,4)==0&&k!=0)return true;
var s=new StringBuilder(400);GetWindowText(h,s,400);R r;if(DwmGetWindowAttribute(h,9,out r,16)!=0)GetWindowRect(h,out r);uint p;GetWindowThreadProcessId(h,out p);if(s.Length>0&&r.c>r.a&&r.d>r.b)l.Add(new J{Id=h,Titulo=s.ToString(),Pid=p,X=r.a,Y=r.b,W=r.c-r.a,H=r.d-r.b});return true;},IntPtr.Zero);return l;}}
'@
[void][T]::SetProcessDpiAwarenessContext([IntPtr]-4)
$telas=@([Windows.Forms.Screen]::AllScreens|Sort-Object {$_.Bounds.X},{$_.Bounds.Y})
function Read-Janelas{ @([T]::Ver()|%{ $n=try{(Get-Process -Id $_.Pid -EA Stop).ProcessName}catch{''}; [pscustomobject]@{id=$_.Id;titulo=$_.Titulo;programa=$n;r=New-Object Drawing.Rectangle $_.X,$_.Y,$_.W,$_.H} }) }
`;
/** Fotografa um monitor e lista as janelas visíveis nele. Quem chama joga a foto fora se alguma for proibida. */
const SCRIPT = LER_AS_JANELAS + String.raw`$todas=Read-Janelas
$i=[int]$pedido.monitor-1
if($i -lt 0){
  $uso=$todas|?{$_.programa -notin @('Menoli','electron','explorer','TextInputHost')}|Select-Object -First 1
  $s=if($uso){[Windows.Forms.Screen]::FromRectangle($uso.r)}else{[Windows.Forms.Screen]::PrimaryScreen}
  $i=0; for($k=0;$k -lt $telas.Count;$k++){ if($telas[$k].DeviceName -eq $s.DeviceName){$i=$k} }
}
if($i -ge $telas.Count){ ConvertTo-Json -Compress @{erro='monitor';monitores=$telas.Count}; exit }
$b=$telas[$i].Bounds
$g=New-Object Drawing.Bitmap $b.Width,$b.Height; $d=[Drawing.Graphics]::FromImage($g); $d.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $d.Dispose()
$e=[Math]::Min(1.0,1600/[Math]::Max($b.Width,$b.Height)); $m=New-Object Drawing.Bitmap $g,([int]($b.Width*$e)),([int]($b.Height*$e))
$c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $q=New-Object Drawing.Imaging.EncoderParameters 1; $q.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),([long]80)
$o=New-Object IO.MemoryStream; $m.Save($o,$c,$q); $foto=[Convert]::ToBase64String($o.ToArray()); $g.Dispose(); $m.Dispose()
$todas=$todas+(Read-Janelas)
$l=@($todas|?{$_.r.IntersectsWith($b)}|%{@{titulo=$_.titulo;programa=$_.programa}})
ConvertTo-Json -Compress -Depth 4 @{monitor=$i+1;monitores=$telas.Count;janelas=$l;foto=$foto}`;

/** A lista vem da frente para trás. O próprio Menoli e a barra de tarefas não contam. */
const daFrente = (janelas: Janela[]): string => {
  const j = janelas.find((x) => !/^(?:menoli|electron|explorer|textinputhost)$/i.test(x.programa));
  return j ? `"${j.titulo.replace(/\s+/g, ' ').slice(0, 160)}"${j.programa ? `, do programa ${j.programa}` : ''}` : '';
};

interface Cru { erro?: string; monitor: number; monitores: number; janelas: Janela[]; foto: string }
export type Fotografar = (monitor: number) => Promise<Cru>;
const fotografar: Fotografar = async (monitor) => JSON.parse(await powershell(SCRIPT, JSON.stringify({ monitor }))) as Cru;

/** Fotografa só quando alguém pede. A imagem passa pela memória e nunca vai para o disco nem para o registro. */
export class OlhosDoPc implements Olhos {
  private ate = 0;
  private ia = '';
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly o: { cfg(): Readonly<Config>; aoMudar(): void; tirar?: Fotografar; /** A mesma foto por um processo que já está aberto. Se falhar, vale a de sempre. */ rapida?: Fotografar; /** Desliga o "sempre". */ esquecerSempre?: () => void; /** Tira a janelinha do Menoli da frente da foto. */ semMini?: (sim: boolean) => Promise<void>; sistema?: NodeJS.Platform }) {}

  podeVer(c: Readonly<Config>): void {
    if ((this.o.sistema ?? process.platform) !== 'win32') throw new ErroFerramenta('Por enquanto eu só vejo a tela no Windows.');
    conferirIa(c);
  }

  async ver(monitor = 0): Promise<Olhar> {
    const { rapida } = this.o;
    const tirar: Fotografar = this.o.tirar ?? (rapida ? (n) => rapida(n).catch(() => fotografar(n)) : fotografar);
    let r: Cru;
    // A lista é tirada antes e depois da foto, para uma janela que abriu no meio também contar.
    try { await this.o.semMini?.(true); r = await tirar(monitor); } catch (e) {
      console.error('[tela]', e instanceof Error ? e.name : 'erro');
      throw new ErroFerramenta('Não consegui fotografar a tela.');
    } finally { void this.o.semMini?.(false); }
    if (r.erro) throw new ErroFerramenta(`Não existe o monitor ${monitor}. Este PC tem ${r.monitores}.`);
    if (r.janelas.some((j) => proibida(j, this.o.cfg().nuncaVer))) throw new ErroFerramenta('Não olhei: nessa tela tem uma janela de senhas ou chaves, banco, navegação privada ou da sua lista de "nunca olhar". Feche ou minimize e peça de novo.');
    const frente = daFrente(r.janelas);
    return { imagem: { tipo: 'image/jpeg', dados: r.foto }, monitor: r.monitor, monitores: r.monitores, ...(frente ? { frente } : {}) };
  }

  /** A foto que vai junto com um pedido. `nao` diz à IA por que ela não veio, quando a pessoa não está olhando para um aviso. */
  async junto(texto: string): Promise<{ imagem: Imagem } | { nao: string } | null> {
    this.conferir();
    if (this.estado().ate) return { imagem: (await this.ver()).imagem };
    const c = this.o.cfg();
    if (!telaSempre(c) || !falaDaTela(texto)) return null;
    try { this.podeVer(c); return { imagem: (await this.ver()).imagem }; } catch (e) {
      if (e instanceof ErroFerramenta) return { nao: e.message };
      throw e;
    }
  }

  acompanhar(minutos: number): void {
    this.largar();
    this.ate = Date.now() + minutos * 60_000;
    this.ia = this.o.cfg().cerebro;
    this.relogio = setTimeout(() => this.largar(), minutos * 60_000);
    this.relogio.unref();
    this.o.aoMudar();
  }

  parar(): boolean {
    const sempre = telaSempre(this.o.cfg());
    if (sempre) this.o.esquecerSempre?.();
    return this.largar() || sempre;
  }

  private largar(): boolean {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    const estava = this.ate > Date.now();
    if (this.ate) { this.ate = 0; this.ia = ''; this.o.aoMudar(); }
    return estava;
  }

  /** O ok vale para a IA que estava em uso. Trocar de IA ou desligar a opção encerra. */
  conferir(): void { if (this.ate && (this.o.cfg().cerebro !== this.ia || !(this.o.cfg().verTela || tudoLiberado(this.o.cfg())))) this.largar(); }
  estado(): EstadoTela { return this.ate > Date.now() ? { ate: this.ate, ia: this.ia } : { ate: 0, ia: '' }; }
}
