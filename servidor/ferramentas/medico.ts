import { readdir, readFile } from 'node:fs/promises';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import type { Exame, Medico, Processo } from '../../nucleo/ferramentas/medico';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import { powershell, rodar } from '../processos';

const ESPERA_MS = 1000;

/** Lê os contadores do Windows duas vezes, com um segundo no meio. Não precisa de administrador e não muda nada. */
const WINDOWS = `
$qp='SELECT Name,IDProcess,PercentProcessorTime,WorkingSetPrivate,Timestamp_Sys100NS FROM Win32_PerfRawData_PerfProc_Process'
$qd='SELECT Name,PercentIdleTime,Timestamp_Sys100NS FROM Win32_PerfRawData_PerfDisk_PhysicalDisk'
$n=[Environment]::ProcessorCount
$a=@{}; foreach($p in Get-CimInstance -Query $qp){$a["$($p.IDProcess)|$($p.Name -replace '#.*','')"]=$p}
$da=@{}; foreach($d in Get-CimInstance -Query $qd){$da[$d.Name]=$d}
Start-Sleep -Milliseconds ${ESPERA_MS}
$ps=foreach($p in Get-CimInstance -Query $qp){
  $nome=$p.Name -replace '#.*',''
  if($nome -eq '_Total' -or $nome -eq 'Idle'){continue}
  $v=$a["$($p.IDProcess)|$nome"]; $c=0.0
  if($v){$t=[double]($p.Timestamp_Sys100NS-$v.Timestamp_Sys100NS); if($t -gt 0){$c=100*[double]($p.PercentProcessorTime-$v.PercentProcessorTime)/$t/$n}}
  $o=@{nome=$nome;cpu=$c;memoria=[double]$p.WorkingSetPrivate}
  if($c -gt 2 -or $p.WorkingSetPrivate -gt 150MB){try{$x=(Get-Process -Id $p.IDProcess).Description; if($x){$o.apelido=$x}}catch{}}
  $o
}
$ds=foreach($d in Get-CimInstance -Query $qd){
  $v=$da[$d.Name]; if($d.Name -eq '_Total' -or !$v){continue}
  $t=[double]($d.Timestamp_Sys100NS-$v.Timestamp_Sys100NS)
  if($t -gt 0){@{nome=($d.Name -replace '^\\d+ *','');uso=100-100*[double]($d.PercentIdleTime-$v.PercentIdleTime)/$t}}
}
$ini=[Collections.Generic.List[string]]::new()
$base='Software\\Microsoft\\Windows\\CurrentVersion'
function Test-Ligado($raiz,$lista,$nome){$k=Get-Item -LiteralPath "$($raiz):\\$base\\Explorer\\StartupApproved\\$lista" -ErrorAction SilentlyContinue; if(!$k){return $true}; $v=$k.GetValue($nome); !($v -is [byte[]] -and ($v[0] -band 1))}
foreach($c in @(@('HKCU',$base,'Run'),@('HKLM',$base,'Run'),@('HKLM','Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion','Run32'))){
  $k=Get-Item -LiteralPath "$($c[0]):\\$($c[1])\\Run" -ErrorAction SilentlyContinue
  if($k){foreach($nome in $k.GetValueNames()){if($nome -and (Test-Ligado $c[0] $c[2] $nome)){$ini.Add($nome)}}}
}
foreach($c in @(@('HKCU','Startup'),@('HKLM','CommonStartup'))){
  $p=[Environment]::GetFolderPath($c[1])
  if($p -and (Test-Path -LiteralPath $p)){foreach($f in Get-ChildItem -LiteralPath $p -File){if($f.Name -ne 'desktop.ini' -and (Test-Ligado $c[0] 'StartupFolder' $f.Name)){$ini.Add($f.BaseName)}}}
}
@{processos=@($ps);discos=@($ds);inicio=@($ini)} | ConvertTo-Json -Compress -Depth 4
`;

const num = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);
const lista = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Array<Record<string, unknown>> : []);

/** O que o PowerShell devolveu, sem confiar no formato. */
export function lerWindows(cru: string, nucleos: number): Exame {
  const j = Object(JSON.parse(cru)) as Record<string, unknown>;
  return {
    nucleos, temperatura: null,
    processos: lista(j.processos).map((p) => ({ nome: String(p.nome ?? ''), cpu: num(p.cpu, 100), memoria: num(p.memoria, 1e15), ...(typeof p.apelido === 'string' ? { apelido: p.apelido } : {}) })),
    discos: lista(j.discos).map((d) => ({ nome: String(d.nome ?? ''), uso: num(d.uso, 100) })),
    inicio: [...new Set((Array.isArray(j.inicio) ? j.inicio : []).map(String))],
  };
}

/** `ps` do Mac: %cpu de um núcleo, memória em KB e o nome, que pode ter espaços. */
export function lerPs(cru: string, nucleos: number): Processo[] {
  return cru.split('\n').flatMap((l) => {
    const m = /^\s*([\d.,]+)\s+(\d+)\s+(.+?)\s*$/.exec(l);
    return m ? [{ nome: m[3]!, cpu: Number(m[1]!.replace(',', '.')) / nucleos, memoria: Number(m[2]) * 1024 }] : [];
  });
}

/** /proc/<pid>/stat do Linux. O nome vem entre parênteses e pode ter espaços e parênteses dentro. */
export function lerStat(cru: string): { nome: string; tempo: number; paginas: number } | null {
  const fim = cru.lastIndexOf(')');
  const inicio = cru.indexOf('(');
  const c = cru.slice(fim + 2).split(' ');
  return inicio < 0 || fim < inicio || c.length < 22 ? null : { nome: cru.slice(inicio + 1, fim), tempo: Number(c[11]) + Number(c[12]), paginas: Number(c[21]) };
}

async function nomesEm(pastas: string[], final: string, ligado: (texto: string) => boolean = () => true): Promise<string[]> {
  const todos = await Promise.all(pastas.map(async (p) => {
    const nomes = (await readdir(p).catch(() => [])).filter((n) => n.endsWith(final));
    const certos = await Promise.all(nomes.map(async (n) => ligado(await readFile(join(p, n), 'utf8').catch(() => ''))));
    return nomes.filter((_, i) => certos[i]).map((n) => n.slice(0, -final.length));
  }));
  return [...new Set(todos.flat())];
}

async function processosDoLinux(): Promise<Processo[]> {
  const ler = async () => {
    const pids = (await readdir('/proc')).filter((n) => /^\d+$/.test(n));
    const [geral, ...cada] = await Promise.all([readFile('/proc/stat', 'utf8'), ...pids.map(async (p) => [p, lerStat(await readFile(`/proc/${p}/stat`, 'utf8').catch(() => ''))] as const)]);
    // Na primeira linha está o tempo de todos os núcleos somados, na mesma unidade dos processos.
    return { total: geral.split('\n')[0]!.trim().split(/\s+/).slice(1, 9).reduce((s, x) => s + Number(x), 0), por: new Map(cada) };
  };
  const antes = await ler();
  await new Promise((ok) => setTimeout(ok, ESPERA_MS));
  const depois = await ler();
  const tempo = Math.max(1, depois.total - antes.total);
  const pagina = Number((await rodar('getconf', ['PAGESIZE']).catch(() => '4096')).trim()) || 4096;
  return [...depois.por].flatMap(([pid, d]) => {
    const a = antes.por.get(pid);
    return d ? [{ nome: d.nome, cpu: a && a.nome === d.nome ? (100 * Math.max(0, d.tempo - a.tempo)) / tempo : 0, memoria: d.paginas * pagina }] : [];
  });
}

async function temperaturaDoLinux(): Promise<number | null> {
  const base = '/sys/class/thermal';
  const zonas = (await readdir(base).catch(() => [])).filter((z) => z.startsWith('thermal_zone'));
  const lidas = await Promise.all(zonas.map(async (z) => {
    const [tipo, graus] = await Promise.all(['type', 'temp'].map((f) => readFile(join(base, z, f), 'utf8').catch(() => '')));
    return /pkg|cpu|soc|k10/i.test(tipo!) && Number(graus) > 0 ? Number(graus) / 1000 : 0;
  }));
  return Math.max(0, ...lidas) || null;
}

/** Olha o computador uma vez, só quando perguntam. Nada fica rodando depois. */
export class MedicoDoPc implements Medico {
  private andando: Promise<Exame> | null = null;
  constructor(private readonly sistema: NodeJS.Platform = process.platform) {}

  examinar(): Promise<Exame> {
    // Duas perguntas ao mesmo tempo dividem o mesmo exame.
    return this.andando ??= this.olhar().catch((e: unknown) => {
      console.error('[medico]', e instanceof Error ? e.name : 'falhou');
      throw new ErroFerramenta('O sistema não me deixou ver os programas abertos agora. Tente de novo.');
    }).finally(() => { this.andando = null; });
  }

  private async olhar(): Promise<Exame> {
    const nucleos = availableParallelism();
    if (this.sistema === 'win32') return lerWindows(await powershell(WINDOWS), nucleos);
    const casa = homedir();
    if (this.sistema === 'darwin') {
      const [ps, inicio] = await Promise.all([rodar('ps', ['-Aceo', 'pcpu=,rss=,comm=']), nomesEm([join(casa, 'Library/LaunchAgents'), '/Library/LaunchAgents'], '.plist')]);
      return { nucleos, processos: lerPs(ps, nucleos), discos: [], inicio, temperatura: null };
    }
    const [processos, inicio, temperatura] = await Promise.all([
      processosDoLinux(),
      nomesEm([join(casa, '.config/autostart'), '/etc/xdg/autostart'], '.desktop', (t) => !/^(?:Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/im.test(t)),
      temperaturaDoLinux(),
    ]);
    return { nucleos, processos, discos: [], inicio, temperatura };
  }
}
