import { spawn } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { quaoParecido } from '../nucleo/ferramentas/janelas';
import type { Gatilho, ProgramaAberto } from '../nucleo/gatilhos';
import type { Rotina } from '../nucleo/tipos';
import { BAIXANDO, processosDoPc } from './ferramentas/vigia';

export interface FonteDeProgramas { fechar(): void }

/** Um processo só, que conta quais programas estão abertos quando a lista muda. A linha vazia serve para ele notar que este programa fechou. */
const SCRIPT = `
[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false
$c=@{};$u=''
while($true){
  $n=@([Diagnostics.Process]::GetProcesses()|Where-Object{$_.Id -gt 4}|ForEach-Object{$p=$_.ProcessName;if(-not $c.ContainsKey($p)){$d='';try{$d=[string]$_.MainModule.FileVersionInfo.FileDescription}catch{};$c[$p]=$d};$p}|Sort-Object -Unique)
  $k=$n -join '|'
  try{if($k -ne $u){$u=$k;[Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject @($n|ForEach-Object{[pscustomobject]@{processo=$_;nome=$c[$_]}})))}else{[Console]::Out.WriteLine('')};[Console]::Out.Flush()}catch{exit}
  Start-Sleep -Seconds 3
}`;

export function programasDoPc(aoMudar: (l: ProgramaAberto[]) => void, sistema: NodeJS.Platform = process.platform): FonteDeProgramas {
  if (sistema !== 'win32') {
    let parou = false;
    const olhar = async (): Promise<void> => { if (parou) return; const l = await processosDoPc(sistema).catch(() => null); if (l && !parou) aoMudar(l); };
    void olhar();
    const relogio = setInterval(() => void olhar(), 5000);
    return { fechar: () => { parou = true; clearInterval(relogio); } };
  }
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let resto = '';
  p.stdout.setEncoding('utf8').on('data', (t: string) => {
    const linhas = (resto + t).split(/\r?\n/);
    resto = linhas.pop()!;
    for (const l of linhas) if (l) { try { aoMudar(JSON.parse(l) as ProgramaAberto[]); } catch { /* uma linha quebrada não vale nada */ } }
  });
  p.on('error', () => undefined);
  p.unref();
  return { fechar: () => { p.kill(); } };
}

const ESPERA_VEZ_MS = 2 * 60_000;
/** O Menoli que fecha e abre logo depois, como em uma troca de versão, não ligou o PC de novo. */
const REABRIU_MS = 10 * 60_000;
const JANELA_DO_FREIO_MS = 10 * 60_000;
const MAX_NO_FREIO = 8;
const MAX_ARQUIVOS = 20;
const ESCONDIDO = /^(?:\.|~\$|desktop\.ini$|thumbs\.db$)|\.tmp$/i;

interface NaPasta { conhecidos: Set<string>; crescendo: Map<string, number> }
interface NoPrograma { aberto: boolean; nivel: number }

/** Nota o que acontece no PC e roda as rotinas que esperavam por isso. Só olha o que alguma rotina ligada pede. */
export class Gatilhos {
  private fonte: FonteDeProgramas | null = null;
  private programas: ProgramaAberto[] | null = null;
  private readonly doPrograma = new Map<string, NoPrograma>();
  private readonly daPasta = new Map<string, NaPasta>();
  private readonly rodou = new Map<string, number[]>();
  private fila: Array<{ id: string; chegaram: string[]; ate: number }> = [];
  private olhando = false;

  constructor(private readonly o: {
    rotinas(): readonly Rotina[];
    /** Falso: ocupado agora. */
    disparar(id: string, chegaram: string[]): boolean;
    pausar(r: Rotina, porque: string): void;
    pular(r: Rotina): void;
    /** O caminho da pasta, se ela existe e está liberada. */
    pasta(alvo: string): Promise<string>;
    programas?: typeof programasDoPc;
    agora?: () => number;
  }) {}

  private agora(): number { return this.o.agora?.() ?? Date.now(); }
  private ligadas(...tipos: Array<Gatilho['tipo']>): Array<Rotina & { gatilho: Gatilho }> {
    return this.o.rotinas().filter((r): r is Rotina & { gatilho: Gatilho } => r.ligada && r.gatilho !== undefined && tipos.includes(r.gatilho.tipo));
  }

  /** O Menoli abriu. */
  ligou(): void {
    for (const r of this.ligadas('ligou')) if (!r.disparou || this.agora() - Date.parse(r.disparou) > REABRIU_MS) this.aconteceu(r);
  }

  /** A pessoa mexeu no mouse ou desbloqueou a tela depois de um tempo fora. */
  voltou(): void { for (const r of this.ligadas('voltou')) this.aconteceu(r); }

  /** Chamado a cada dois segundos. */
  async tique(): Promise<void> {
    this.ajustarProgramas();
    if (!this.olhando) {
      this.olhando = true;
      try { await this.olharPastas(); } finally { this.olhando = false; }
    }
    this.escoar();
  }

  fechar(): void { this.fonte?.fechar(); this.fonte = null; this.programas = null; this.doPrograma.clear(); this.daPasta.clear(); this.fila = []; }

  private ajustarProgramas(): void {
    const l = this.ligadas('abriu', 'fechou');
    const chaves = new Set(l.map(chaveDe));
    for (const k of this.doPrograma.keys()) if (!chaves.has(k)) this.doPrograma.delete(k);
    if (!l.length) { this.fonte?.fechar(); this.fonte = null; this.programas = null; return; }
    this.fonte ??= (this.o.programas ?? programasDoPc)((p) => { this.programas = p; this.olharProgramas(); });
    // Uma rotina nova começa do que já está aberto: só vale o que acontecer daqui para a frente.
    if (this.programas) for (const r of l) if (!this.doPrograma.has(chaveDe(r))) this.doPrograma.set(chaveDe(r), noComeco(this.programas, r.gatilho.alvo));
  }

  private olharProgramas(): void {
    for (const r of this.ligadas('abriu', 'fechou')) {
      const antes = this.doPrograma.get(chaveDe(r));
      if (!antes) { this.doPrograma.set(chaveDe(r), noComeco(this.programas!, r.gatilho.alvo)); continue; }
      const n = quaoParecido(this.programas!, r.gatilho.alvo);
      // O serviço da Steam fica aberto sem a Steam. Quando o nome igual aparece, só ele conta dali em diante.
      const aberto = n >= 0 && n <= antes.nivel;
      const novo = aberto && (!antes.aberto || n < antes.nivel);
      this.doPrograma.set(chaveDe(r), { aberto, nivel: aberto ? n : antes.nivel });
      if (r.gatilho.tipo === 'abriu' ? novo : antes.aberto && !aberto) this.aconteceu(r);
    }
  }

  private async olharPastas(): Promise<void> {
    const l = this.ligadas('chegou');
    const alvos = new Set(l.map((r) => r.gatilho.alvo));
    for (const a of this.daPasta.keys()) if (!alvos.has(a)) this.daPasta.delete(a);
    for (const alvo of alvos) {
      const novos = await this.chegaram(alvo).catch(() => []);
      if (novos.length) for (const r of l) if (r.gatilho.alvo === alvo) this.aconteceu(r, novos);
    }
  }

  /** Os arquivos que apareceram e já pararam de crescer. */
  private async chegaram(alvo: string): Promise<string[]> {
    const pasta = await this.o.pasta(alvo);
    const nomes = (await readdir(pasta, { withFileTypes: true })).filter((e) => e.isFile() && !BAIXANDO.test(e.name) && !ESCONDIDO.test(e.name)).map((e) => e.name);
    const estado = this.daPasta.get(alvo);
    if (!estado) { this.daPasta.set(alvo, { conhecidos: new Set(nomes), crescendo: new Map() }); return []; }
    const agora = new Set(nomes);
    // O que saiu da pasta pode chegar de novo.
    for (const n of estado.conhecidos) if (!agora.has(n)) estado.conhecidos.delete(n);
    for (const n of estado.crescendo.keys()) if (!agora.has(n)) estado.crescendo.delete(n);
    const prontos: string[] = [];
    for (const n of nomes) {
      if (estado.conhecidos.has(n)) continue;
      const tamanho = (await stat(join(pasta, n)).catch(() => null))?.size;
      if (tamanho === undefined) continue;
      if (estado.crescendo.get(n) !== tamanho) { estado.crescendo.set(n, tamanho); continue; }
      estado.crescendo.delete(n);
      estado.conhecidos.add(n);
      prontos.push(join(pasta, n));
    }
    return prontos;
  }

  private aconteceu(r: Rotina, chegaram: string[] = []): void {
    const agora = this.agora();
    // Uma rotina que causa o próprio gatilho rodaria para sempre.
    const vezes = [...(this.rodou.get(r.id) ?? []).filter((t) => agora - t < JANELA_DO_FREIO_MS), agora];
    this.rodou.set(r.id, vezes);
    if (vezes.length > MAX_NO_FREIO) { this.rodou.delete(r.id); this.fila = this.fila.filter((x) => x.id !== r.id); this.o.pausar(r, `rodou ${MAX_NO_FREIO} vezes em 10 minutos`); return; }
    const esperando = this.fila.find((x) => x.id === r.id);
    if (esperando) esperando.chegaram = [...new Set([...esperando.chegaram, ...chegaram])].slice(-MAX_ARQUIVOS);
    else this.fila.push({ id: r.id, chegaram: chegaram.slice(-MAX_ARQUIVOS), ate: agora + ESPERA_VEZ_MS });
    this.escoar();
  }

  private escoar(): void {
    const agora = this.agora();
    const fila = this.fila;
    this.fila = [];
    const ficam: typeof fila = [];
    for (const x of fila) {
      const r = this.o.rotinas().find((y) => y.id === x.id && y.ligada);
      if (!r) continue;
      if (this.o.disparar(x.id, x.chegaram)) continue;
      if (agora > x.ate) this.o.pular(r); else ficam.push(x);
    }
    this.fila = [...ficam, ...this.fila];
  }
}

const chaveDe = (r: Rotina & { gatilho: Gatilho }): string => `${r.id}|${r.gatilho.tipo}|${r.gatilho.alvo}`;
function noComeco(abertos: readonly ProgramaAberto[], alvo: string): NoPrograma { const n = quaoParecido(abertos, alvo); return { aberto: n >= 0, nivel: n >= 0 ? n : 9 }; }
