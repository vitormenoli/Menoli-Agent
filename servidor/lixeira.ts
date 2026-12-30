import { lstat, opendir, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharNoPath, powershell, rodar } from './processos';

/**
 * No Windows, a Lixeira apaga de vez o que não cabe nela e expulsa o mais antigo quando enche.
 * Por isso o espaço é conferido antes, e na dúvida nada é apagado.
 */
const CONSULTA = String.raw`Add-Type -Namespace M -Name L -MemberDefinition '[StructLayout(LayoutKind.Sequential)] public struct I { public int cb; public long tam; public long n; } [DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern int SHQueryRecycleBin(string r, ref I i);'`;
const WINDOWS = `${CONSULTA}${String.raw`
$itens=@([Console]::In.ReadToEnd()|ConvertFrom-Json)
Add-Type -AssemblyName Microsoft.VisualBasic
$soma=@{}
foreach($c in $itens){
  $i=Get-Item -LiteralPath $c -Force
  $t=if($i.PSIsContainer){[long](Get-ChildItem -LiteralPath $c -Recurse -Force -File|Measure-Object Length -Sum).Sum}else{$i.Length}
  $r=[IO.Path]::GetPathRoot($c); $soma[$r]=[long]$soma[$r]+$t
}
foreach($r in $soma.Keys){
  $d=New-Object IO.DriveInfo $r
  if($d.DriveType -ne 'Fixed'){'sem';exit}
  $guid=[regex]::Match((mountvol $r /L),'\{.+\}').Value
  $k=Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$guid" -EA SilentlyContinue
  if($k -and $k.NukeOnDelete -eq 1){'sem';exit}
  $max=if($k -and $k.MaxCapacity){[long]$k.MaxCapacity*1MB}else{[long]($d.TotalSize*0.04)}
  $q=New-Object M.L+I; $q.cb=[Runtime.InteropServices.Marshal]::SizeOf($q)
  if([M.L]::SHQueryRecycleBin($r,[ref]$q) -ne 0){'sem';exit}
  if($q.tam+$soma[$r] -gt $max){'cheia';exit}
}
foreach($c in $itens){
  if(Test-Path -LiteralPath $c -PathType Container){[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($c,'OnlyErrorDialogs','SendToRecycleBin','ThrowException')}
  else{[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($c,'OnlyErrorDialogs','SendToRecycleBin','ThrowException')}
}
'ok'`}`;

const TAMANHO = `${CONSULTA}${String.raw`
$b=[long]0;$n=[long]0
foreach($d in [IO.DriveInfo]::GetDrives()){
  if($d.DriveType -ne 'Fixed' -or -not $d.IsReady){continue}
  $q=New-Object M.L+I; $q.cb=[Runtime.InteropServices.Marshal]::SizeOf($q)
  if([M.L]::SHQueryRecycleBin($d.Name,[ref]$q) -eq 0){$b+=$q.tam;$n+=$q.n}
}
"$b $n"`}`;

/** Quanto a Lixeira ocupa. No Mac, o sistema não deixa ler sem uma permissão a mais, então devolve nulo. */
export async function tamanhoDaLixeira(): Promise<{ bytes: number; itens: number } | null> {
  if (process.platform === 'win32') {
    const m = /^(\d+) (\d+)$/.exec((await powershell(TAMANHO, '', 15_000)).trim());
    return m && { bytes: Number(m[1]), itens: Number(m[2]) };
  }
  if (process.platform !== 'linux') return null;
  const pasta = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'Trash', 'files');
  const itens = await readdir(pasta).catch(() => []);
  const fim = Date.now() + 5000;
  let bytes = 0;
  const fila = itens.map((n) => join(pasta, n));
  for (let c = fila.pop(); c !== undefined; c = fila.pop()) {
    if (Date.now() > fim) return null;
    const s = await lstat(c).catch(() => null);
    if (s?.isDirectory()) fila.push(...(await readdir(c).catch(() => [])).map((n) => join(c!, n))); else bytes += s?.size ?? 0;
  }
  return { bytes, itens: itens.length };
}

/** O Windows apaga de vez, sem Lixeira, o que tem caminho comprido demais. */
export async function temCaminhoComprido(caminho: string, limite = 248): Promise<boolean> {
  if (caminho.length > limite) return true;
  if (!(await lstat(caminho)).isDirectory()) return false;
  for await (const e of await opendir(caminho)) {
    const c = join(caminho, e.name);
    if (c.length > limite || (e.isDirectory() && await temCaminhoComprido(c, limite))) return true;
  }
  return false;
}

/** Manda para a Lixeira. Se não der, lança erro e nunca apaga de vez. */
export async function paraLixeira(caminhos: string[]): Promise<void> {
  try {
    if (process.platform === 'win32') {
      for (const c of caminhos) if (await temCaminhoComprido(c)) throw new ErroFerramenta('Tem um caminho comprido demais aí dentro, e o Windows apagaria de vez em vez de usar a Lixeira. Então não apaguei nada.');
      // Só ASCII na entrada: o PowerShell 5 lê a entrada na página de código antiga.
      const lista = JSON.stringify(caminhos).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      const r = (await powershell(WINDOWS, lista, 60_000)).trim();
      if (r === 'cheia') throw new ErroFerramenta('A Lixeira está sem espaço para isso, e o Windows apagaria coisas de vez. Esvazie a Lixeira ou apague você mesmo.');
      if (r !== 'ok') throw new ErroFerramenta('Esse disco não tem Lixeira, então não apaguei nada.');
    } else if (process.platform === 'darwin') {
      await rodar('osascript', ['-e', 'on run argv', '-e', 'repeat with c in argv', '-e', 'tell application "Finder" to delete (POSIX file (c as text) as alias)', '-e', 'end repeat', '-e', 'end run', ...caminhos], { prazoMs: 60_000 });
    } else {
      const gio = acharNoPath('gio');
      if (!gio) throw new ErroFerramenta('Não achei a Lixeira deste sistema (o programa gio), então não apaguei nada.');
      await rodar(gio, ['trash', '--', ...caminhos], { prazoMs: 60_000 });
    }
  } catch (e) {
    if (e instanceof ErroFerramenta) throw e;
    console.error('[lixeira]', e instanceof Error ? e.message.slice(0, 300) : e);
    throw new ErroFerramenta('Não consegui mandar para a Lixeira. Veja se o arquivo está aberto em outro programa.');
  }
}
