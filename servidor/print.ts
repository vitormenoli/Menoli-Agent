import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nomeDaCaptura, type AlvoDoPrint } from '../nucleo/captura';
import type { Impressora, Print } from '../nucleo/ferramentas/captura';
import { nomeDoPrograma } from '../nucleo/ferramentas/janelas';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { lugarDaTela, UM_SO, type QualMonitor, type TelaDoPc } from '../nucleo/monitores';
import { powershell } from './processos';
import { LER_AS_JANELAS, proibida, type Janela } from './tela';

/** Um print de três monitores 4K passa de 60 MB em base64. */
const MAXIMO = 256 * 1024 * 1024;

/** A mesma conta de `qualTela`, para fotografar sem uma segunda ida ao PowerShell. Um teste no Windows confere que as duas dão igual. */
export const QUAL_TELA = String.raw`
function Get-QualTela($t,$qual,[int]$base){
  $n=@($t).Count; $y=@($t|%{$_.Bounds.Y})
  switch("$qual"){
    'principal'{ for($i=0;$i -lt $n;$i++){ if($t[$i].Primary){ return $i } }; return 0 }
    'outro'{ if($n -lt 2){ return -1 }; return ($base+1)%$n }
    'esquerda'{ return 0 }
    'direita'{ return $n-1 }
    'cima'{ $m=0; for($i=1;$i -lt $n;$i++){ if($y[$i] -lt $y[$m]){ $m=$i } }; return $m }
    'baixo'{ $m=0; for($i=1;$i -lt $n;$i++){ if($y[$i] -gt $y[$m]){ $m=$i } }; return $m }
    'meio'{ if($n -lt 3){ return -1 }; return [int][Math]::Floor($n/2) }
    '0'{ return $base }
    default { $k=0; if([int]::TryParse("$qual",[ref]$k) -and $k -ge 1 -and $k -le $n){ return $k-1 }; return -1 }
  }
}
function Get-Indice($s){ for($i=0;$i -lt $telas.Count;$i++){ if($telas[$i].DeviceName -eq $s.DeviceName){ return $i } }; return 0 }
`;

/** A janela da frente é desenhada pelo próprio Windows, então sai inteira mesmo com outra por cima. Se vier toda preta, vale a imagem da tela, e aí contam todas as janelas daquele pedaço. */
const SCRIPT = LER_AS_JANELAS + QUAL_TELA + String.raw`
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;using System.Drawing;using System.Drawing.Imaging;using System.Runtime.InteropServices;
public static class P{public struct R{public int a,b,c,d;}
[DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]static extern bool PrintWindow(IntPtr h,IntPtr d,uint f);
public static Bitmap Janela(IntPtr h,Rectangle v){R r;if(!GetWindowRect(h,out r))return null;using(var b=new Bitmap(r.c-r.a,r.d-r.b,PixelFormat.Format24bppRgb)){bool ok;using(var g=Graphics.FromImage(b)){var d=g.GetHdc();ok=PrintWindow(h,d,2);g.ReleaseHdc(d);}
if(!ok)return null;var c=Rectangle.Intersect(new Rectangle(0,0,b.Width,b.Height),new Rectangle(v.X-r.a,v.Y-r.b,v.Width,v.Height));if(c.Width<1||c.Height<1)return null;
bool cor=false;for(int x=c.X+1;x<c.Right&&!cor;x+=Math.Max(1,c.Width/40))for(int y=c.Y+1;y<c.Bottom&&!cor;y+=Math.Max(1,c.Height/40)){var p=b.GetPixel(x,y);cor=p.R+p.G+p.B>0;}
return cor?b.Clone(c,PixelFormat.Format24bppRgb):null;}}}
'@
$todas=Read-Janelas
$uso=$todas|?{$_.programa -notin @('Menoli','electron','explorer','TextInputHost')}|Select-Object -First 1
$g=$null; $l=$null; $i=-1
if($pedido.janela){ $uso=$todas|?{"$($_.id)" -eq "$($pedido.janela)"}|Select-Object -First 1 }
if($pedido.alvo -eq 'janela'){
  if(!$uso){ ConvertTo-Json -Compress @{erro='janela'}; exit }
  $b=[Drawing.Rectangle]::Intersect($uso.r,[Windows.Forms.SystemInformation]::VirtualScreen)
  $g=[P]::Janela($uso.id,$uso.r)
  if($g){ $l=@($uso)+@(Read-Janelas|?{$_.id -eq $uso.id}) }
}elseif($pedido.alvo -eq 'tudo'){ $b=[Windows.Forms.SystemInformation]::VirtualScreen }
else{
  # Sem dizer qual, vale o monitor do programa em uso. Para "o outro", conta onde a pessoa está mesmo, inclusive na janela do Menoli.
  $base=[int]$pedido.base
  if("$($pedido.monitor)" -eq '0'){ $base=Get-Indice $(if($uso){[Windows.Forms.Screen]::FromRectangle($uso.r)}else{[Windows.Forms.Screen]::PrimaryScreen}) }
  elseif($base -lt 0){ $base=Get-Indice ([Windows.Forms.Screen]::FromHandle([T]::GetForegroundWindow())) }
  $i=Get-QualTela $telas $pedido.monitor $base
  if($i -lt 0 -or $i -ge $telas.Count){ ConvertTo-Json -Compress @{erro='monitor';monitores=$telas.Count}; exit }
  $b=$telas[$i].Bounds
}
if(!$g){
  $g=New-Object Drawing.Bitmap $b.Width,$b.Height,([Drawing.Imaging.PixelFormat]::Format24bppRgb); $d=[Drawing.Graphics]::FromImage($g); $d.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $d.Dispose()
  $l=@(($todas+(Read-Janelas))|?{$_.r.IntersectsWith($b)})
}
$o=New-Object IO.MemoryStream; $g.Save($o,[Drawing.Imaging.ImageFormat]::Png)
$e=[Math]::Min(1.0,480/[Math]::Max($g.Width,$g.Height)); $m=New-Object Drawing.Bitmap $g,([Math]::Max(1,[int]($g.Width*$e))),([Math]::Max(1,[int]($g.Height*$e)))
$c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $q=New-Object Drawing.Imaging.EncoderParameters 1; $q.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),([long]75)
$k=New-Object IO.MemoryStream; $m.Save($k,$c,$q)
$x=@{monitor=$i+1;telas=@($telas|%{@{x=$_.Bounds.X;y=$_.Bounds.Y;largura=$_.Bounds.Width;altura=$_.Bounds.Height;principal=$_.Primary}});largura=$g.Width;altura=$g.Height;janelas=@($l|%{@{titulo=$_.titulo;programa=$_.programa}});mini=[Convert]::ToBase64String($k.ToArray())}|ConvertTo-Json -Compress -Depth 4
[Console]::Out.WriteLine($x); [Console]::Out.Write([Convert]::ToBase64String($o.ToArray()))`;

export interface CruDoPrint { erro?: string; monitores?: number; /** Contando de 1. Zero quando não é o print de um monitor. */ monitor?: number; telas?: TelaDoPc[]; largura: number; altura: number; janelas: Janela[]; mini: string; png: Buffer }
/** `base`: o monitor de que "outro" é o outro, contando de zero. Em -1, o da janela em que a pessoa está. `janela`: o número dela no Windows. */
export interface PedidoDePrint { alvo: AlvoDoPrint; monitor: QualMonitor; base: number; janela?: string }
export type TirarPrint = (p: PedidoDePrint) => Promise<CruDoPrint>;
const tirarNoWindows: TirarPrint = async (p) => {
  const saida = await powershell(SCRIPT, JSON.stringify(p), 30_000, MAXIMO);
  const fim = saida.indexOf('\n');
  return { ...(JSON.parse(fim < 0 ? saida : saida.slice(0, fim)) as Omit<CruDoPrint, 'png'>), png: Buffer.from(fim < 0 ? '' : saida.slice(fim + 1).trim(), 'base64') };
};

/** Escreve sem nunca substituir: com o nome ocupado, usa o próximo. */
export async function salvarSemSubstituir(pasta: string, nome: (vez: number) => string, conteudo: Buffer): Promise<string> {
  await mkdir(pasta, { recursive: true });
  for (let vez = 1; ; vez++) {
    const caminho = join(pasta, nome(vez));
    try { await writeFile(caminho, conteudo, { flag: 'wx' }); return caminho; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || vez > 99) throw e; }
  }
}

/** Pedir "o outro monitor" de novo logo em seguida quer dizer que saiu o errado. Depois disso, é um print novo. */
const REPETIU = 60_000;
/** Até quando "não, o outro" ainda é sobre o último print. */
const CORRIGE = 2 * 60_000;

/** Tira o print e salva em Imagens\Menoli. Com uma janela proibida na imagem, nada chega ao disco. */
export class ImpressoraDoPc implements Impressora {
  private ultimo: { i: number; quando: number; monitores: number } | null = null;

  constructor(private readonly o: { nuncaVer(): string[]; pasta(): Promise<string>; semMini?(sim: boolean): Promise<void>; /** Põe a imagem na área de transferência. */ copiar?(caminho: string): Promise<boolean>; tirar?: TirarPrint; sistema?: NodeJS.Platform; agora?(): Date; salvou?(caminho: string): void }) {}

  /** O último foi de um monitor, há outro e acabou de sair: "não, o outro" é sobre ele. */
  acabouDeTirar(): boolean { return this.ultimo !== null && this.ultimo.monitores > 1 && this.agora().getTime() - this.ultimo.quando < CORRIGE; }
  private agora(): Date { return this.o.agora?.() ?? new Date(); }

  async tirar({ alvo, monitor, janela }: { alvo: AlvoDoPrint; monitor: QualMonitor; janela?: { id: string; nome: string } }): Promise<Print> {
    if ((this.o.sistema ?? process.platform) !== 'win32') throw new ErroFerramenta('Por enquanto eu só tiro print no Windows.');
    const quando = this.agora();
    const outro = monitor === 'outro' || monitor === 'trocar';
    const base = outro && this.ultimo && quando.getTime() - this.ultimo.quando < (monitor === 'trocar' ? CORRIGE : REPETIU) ? this.ultimo.i : -1;
    let r: CruDoPrint;
    try { await this.o.semMini?.(true); r = await (this.o.tirar ?? tirarNoWindows)({ alvo, monitor: outro ? 'outro' : monitor, base, ...(janela ? { janela: janela.id } : {}) }); } catch (e) {
      console.error('[print]', e instanceof Error ? e.name : 'erro');
      throw new ErroFerramenta('Não consegui tirar o print.');
    } finally { void this.o.semMini?.(false); }
    if (r.erro === 'monitor') throw new ErroFerramenta(r.monitores === 1 ? UM_SO : `Não existe ${typeof monitor === 'number' ? `o monitor ${monitor}` : 'esse monitor'}. Este PC tem ${r.monitores}.`);
    if (r.erro) throw new ErroFerramenta(janela ? `A janela de ${janela.nome} não está aparecendo. Abra e peça de novo.` : 'Não achei nenhuma janela aberta para o print.');
    if (r.janelas.some((j) => proibida(j, this.o.nuncaVer()))) throw new ErroFerramenta('Não tirei o print: ali tem uma janela de senhas ou chaves, banco, navegação privada ou da sua lista de "nunca olhar". Feche ou minimize e peça de novo.');
    let caminho: string;
    try { caminho = await salvarSemSubstituir(await this.o.pasta(), (vez) => nomeDaCaptura('Print', quando, 'png', vez), r.png); } catch (e) {
      console.error('[print]', (e as NodeJS.ErrnoException).code ?? 'erro');
      throw new ErroFerramenta((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'O disco está cheio, então não consegui salvar o print.' : 'Tirei o print, mas não consegui salvar na pasta Imagens.');
    }
    this.o.salvou?.(caminho);
    const telas = r.telas ?? [];
    const i = (r.monitor ?? 0) - 1;
    this.ultimo = alvo === 'tela' && i >= 0 ? { i, quando: quando.getTime(), monitores: telas.length } : null;
    const programa = alvo !== 'janela' ? '' : janela?.nome ?? (r.janelas[0]?.programa ? nomeDoPrograma(r.janelas[0].programa) : '');
    const nome = caminho.slice(caminho.search(/[^\\/]+$/));
    return { caminho, nome, largura: r.largura, altura: r.altura, copiou: (await this.o.copiar?.(caminho).catch(() => false)) === true, foto: { nome, mini: r.mini, abrir: true }, ...(this.ultimo && telas.length > 1 ? { monitor: { numero: i + 1, de: telas.length, lugar: lugarDaTela(telas, i) } } : {}), ...(programa ? { programa } : {}) };
  }
}
