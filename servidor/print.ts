import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nomeDaCaptura, type AlvoDoPrint } from '../nucleo/captura';
import type { Impressora, Print } from '../nucleo/ferramentas/captura';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { powershell } from './processos';
import { LER_AS_JANELAS, proibida, type Janela } from './tela';

/** Um print de três monitores 4K passa de 60 MB em base64. */
const MAXIMO = 256 * 1024 * 1024;

/** A janela da frente é desenhada pelo próprio Windows, então sai inteira mesmo com outra por cima. Se vier toda preta, vale a imagem da tela, e aí contam todas as janelas daquele pedaço. */
const SCRIPT = LER_AS_JANELAS + String.raw`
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
$n=[int]$pedido.monitor; $g=$null; $l=$null
if($pedido.alvo -eq 'janela'){
  if(!$uso){ ConvertTo-Json -Compress @{erro='janela'}; exit }
  $b=[Drawing.Rectangle]::Intersect($uso.r,[Windows.Forms.SystemInformation]::VirtualScreen)
  $g=[P]::Janela($uso.id,$uso.r)
  if($g){ $l=@($uso)+@(Read-Janelas|?{$_.id -eq $uso.id}) }
}elseif($pedido.alvo -eq 'tudo'){ $b=[Windows.Forms.SystemInformation]::VirtualScreen }
else{
  if($n -gt $telas.Count){ ConvertTo-Json -Compress @{erro='monitor';monitores=$telas.Count}; exit }
  $s=if($n -gt 0){$telas[$n-1]}elseif($uso){[Windows.Forms.Screen]::FromRectangle($uso.r)}else{[Windows.Forms.Screen]::PrimaryScreen}
  $b=$s.Bounds
}
if(!$g){
  $g=New-Object Drawing.Bitmap $b.Width,$b.Height,([Drawing.Imaging.PixelFormat]::Format24bppRgb); $d=[Drawing.Graphics]::FromImage($g); $d.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $d.Dispose()
  $l=@(($todas+(Read-Janelas))|?{$_.r.IntersectsWith($b)})
}
$o=New-Object IO.MemoryStream; $g.Save($o,[Drawing.Imaging.ImageFormat]::Png)
$e=[Math]::Min(1.0,480/[Math]::Max($g.Width,$g.Height)); $m=New-Object Drawing.Bitmap $g,([Math]::Max(1,[int]($g.Width*$e))),([Math]::Max(1,[int]($g.Height*$e)))
$c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $q=New-Object Drawing.Imaging.EncoderParameters 1; $q.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),([long]75)
$k=New-Object IO.MemoryStream; $m.Save($k,$c,$q)
$x=@{largura=$g.Width;altura=$g.Height;janelas=@($l|%{@{titulo=$_.titulo;programa=$_.programa}});mini=[Convert]::ToBase64String($k.ToArray())}|ConvertTo-Json -Compress -Depth 4
[Console]::Out.WriteLine($x); [Console]::Out.Write([Convert]::ToBase64String($o.ToArray()))`;

export interface CruDoPrint { erro?: string; monitores?: number; largura: number; altura: number; janelas: Janela[]; mini: string; png: Buffer }
export type TirarPrint = (alvo: AlvoDoPrint, monitor: number) => Promise<CruDoPrint>;
const tirarNoWindows: TirarPrint = async (alvo, monitor) => {
  const saida = await powershell(SCRIPT, JSON.stringify({ alvo, monitor }), 30_000, MAXIMO);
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

/** Tira o print e salva em Imagens\Menoli. Com uma janela proibida na imagem, nada chega ao disco. */
export class ImpressoraDoPc implements Impressora {
  constructor(private readonly o: { nuncaVer(): string[]; pasta(): Promise<string>; semMini?(sim: boolean): Promise<void>; /** Põe a imagem na área de transferência. */ copiar?(caminho: string): Promise<boolean>; tirar?: TirarPrint; sistema?: NodeJS.Platform; agora?(): Date; salvou?(caminho: string): void }) {}

  async tirar({ alvo, monitor }: { alvo: AlvoDoPrint; monitor: number }): Promise<Print> {
    if ((this.o.sistema ?? process.platform) !== 'win32') throw new ErroFerramenta('Por enquanto eu só tiro print no Windows.');
    const quando = this.o.agora?.() ?? new Date();
    let r: CruDoPrint;
    try { await this.o.semMini?.(true); r = await (this.o.tirar ?? tirarNoWindows)(alvo, monitor); } catch (e) {
      console.error('[print]', e instanceof Error ? e.name : 'erro');
      throw new ErroFerramenta('Não consegui tirar o print.');
    } finally { void this.o.semMini?.(false); }
    if (r.erro === 'monitor') throw new ErroFerramenta(`Não existe o monitor ${monitor}. Este PC tem ${r.monitores}.`);
    if (r.erro) throw new ErroFerramenta('Não achei nenhuma janela aberta para o print.');
    if (r.janelas.some((j) => proibida(j, this.o.nuncaVer()))) throw new ErroFerramenta('Não tirei o print: ali tem uma janela de senhas ou chaves, banco, navegação privada ou da sua lista de "nunca olhar". Feche ou minimize e peça de novo.');
    let caminho: string;
    try { caminho = await salvarSemSubstituir(await this.o.pasta(), (vez) => nomeDaCaptura('Print', quando, 'png', vez), r.png); } catch (e) {
      console.error('[print]', (e as NodeJS.ErrnoException).code ?? 'erro');
      throw new ErroFerramenta((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'O disco está cheio, então não consegui salvar o print.' : 'Tirei o print, mas não consegui salvar na pasta Imagens.');
    }
    this.o.salvou?.(caminho);
    const nome = caminho.slice(caminho.search(/[^\\/]+$/));
    return { caminho, nome, largura: r.largura, altura: r.altura, copiou: (await this.o.copiar?.(caminho).catch(() => false)) === true, foto: { nome, mini: r.mini, abrir: true } };
  }
}
