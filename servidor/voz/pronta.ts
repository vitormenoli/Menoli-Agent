import { spawn, type ChildProcess } from 'node:child_process';
import { pacoteDaVoz, PACOTES, type PacoteId } from '../../nucleo/vozes';
import { memoriaDoPacote, olharPrograma, type OlhosDoPc, type SomDeEstudio } from './estudio';

const OLHAR_MS = 10_000;
/** Abaixo disto a placa fica apertada para os outros programas. */
const FOLGA_MB = 1500;

export interface MotorDeEstudio {
  readonly aberto: boolean;
  readonly pacoteAberto: PacoteId | null;
  readonly vozAtual: number | null;
  estaPronta(voz: number): boolean;
  podeUsar(voz: number): Promise<boolean>;
  reservar(sim: boolean): void;
  aquecer(voz: number): Promise<void>;
  falar(texto: string, voz: number, sinal: AbortSignal): Promise<SomDeEstudio>;
  acordar(): void;
  soltar(): void;
  fechar(): void;
}

/**
 * Mantém carregada a voz escolhida. Ao trocar de modelo, a voz antiga continua falando até a nova
 * ficar pronta, se couberem as duas. Gravador, editor, render e jogo levam a placa, e ela volta depois.
 */
export class VozPronta {
  private atual: MotorDeEstudio;
  private nova: MotorDeEstudio | null = null;
  private alvo: number | null = null;
  private sempre = true;
  private vez = 0;
  private preparando = false;
  private reservada = false;
  private relogio: ReturnType<typeof setInterval> | null = null;
  /** Memória livre logo depois de carregar: só solta se alguém ocupou mais desde então. */
  private livreAoCarregar = Number.NaN;

  constructor(private readonly criar: () => MotorDeEstudio, private readonly pc: OlhosDoPc, private readonly aoCarregar: (sim: boolean) => void = () => undefined, private readonly olharMs = OLHAR_MS) { this.atual = criar(); }

  get aberto(): boolean { return this.atual.aberto || this.nova !== null; }
  estaPronta(voz: number): boolean { return this.atual.estaPronta(voz); }
  podeUsar(voz: number): Promise<boolean> { return this.atual.podeUsar(voz); }

  /** Qual voz fala agora. Enquanto a escolhida carrega ao lado, a anterior responde. */
  quemFala(voz: number): number { return this.nova && voz === this.alvo && this.atual.vozAtual !== null ? this.atual.vozAtual : voz; }
  falar(texto: string, voz: number, sinal: AbortSignal): Promise<SomDeEstudio> { return this.atual.falar(texto, voz, sinal); }

  /** Diz qual voz deve ficar pronta. Nulo solta tudo. */
  querer(voz: number | null, sempre: boolean): void {
    const mudou = voz !== this.alvo || sempre !== this.sempre;
    this.sempre = sempre;
    if (!mudou) return;
    const trocou = voz !== this.alvo;
    this.alvo = voz;
    if (voz === null) return this.fechar();
    if (!this.relogio) { this.relogio = setInterval(() => void this.olhar(), this.olharMs); this.relogio.unref(); }
    if (sempre || (trocou && this.atual.aberto)) void this.preparar();
  }

  /** Alguém chamou: carrega já, mesmo sem a opção de deixar sempre pronta. */
  adiantar(): void { if (!this.preparando) void this.preparar(); }

  /** O nome acabou de ser ouvido: deixa a placa desperta para a resposta. */
  acordar(): void { if (!this.reservada) this.atual.acordar(); }

  reservar(sim: boolean): void {
    this.reservada = sim;
    this.atual.reservar(sim);
    if (!sim && this.sempre) void this.preparar();
  }

  private async preparar(): Promise<void> {
    const vez = ++this.vez;
    const voz = this.alvo;
    this.largarNova();
    if (voz === null || this.reservada || this.atual.estaPronta(voz)) return;
    this.preparando = true;
    let avisou = false;
    try {
      const outro = this.atual.vozAtual !== null && this.atual.pacoteAberto !== pacoteDaVoz(voz);
      if (outro) {
        const n = this.criar();
        this.nova = n;
        const cabe = await n.podeUsar(voz);
        if (vez !== this.vez) return;
        if (cabe) {
          avisou = true;
          this.aoCarregar(true);
          await n.aquecer(voz);
          if (vez !== this.vez) return;
          if (n.estaPronta(voz)) {
            const velha = this.atual;
            this.atual = n;
            this.nova = null;
            velha.soltar();
            this.livreAoCarregar = Number.NaN;
            return;
          }
        }
        this.largarNova();
      }
      await this.atual.aquecer(voz);
      if (vez === this.vez) this.livreAoCarregar = Number.NaN;
    } finally {
      if (avisou) this.aoCarregar(false);
      if (vez === this.vez) this.preparando = false;
    }
  }

  private largarNova(): void { this.nova?.fechar(); this.nova = null; }

  /** Uma olhada na placa. Também chamada pelos testes. */
  async olhar(): Promise<void> {
    const voz = this.alvo;
    const pacote = voz === null ? null : pacoteDaVoz(voz);
    if (voz === null || !pacote) return;
    if (PACOTES.find((p) => p.id === pacote)!.placa) {
      if (await olharPrograma(this.pc)) { this.vez++; this.preparando = false; this.largarNova(); this.atual.soltar(); return; }
      if (this.reservada || this.preparando) return;
      const mb = Number.parseInt(await this.pc.memoriaLivre(), 10);
      if (this.preparando) return;
      if (this.atual.aberto) {
        if (Number.isNaN(this.livreAoCarregar)) this.livreAoCarregar = mb;
        else if (mb < FOLGA_MB && mb < this.livreAoCarregar - 300) { this.livreAoCarregar = Number.NaN; this.atual.soltar(); return; }
      } else if (mb < memoriaDoPacote(pacote) + FOLGA_MB) return;
    }
    if (this.sempre && !this.preparando && !this.atual.estaPronta(voz)) await this.preparar();
    else if (!this.sempre && this.atual.aberto && this.atual.vozAtual === null) this.atual.soltar();
  }

  fechar(): void {
    this.vez++;
    this.preparando = false;
    if (this.relogio && this.alvo === null) { clearInterval(this.relogio); this.relogio = null; }
    this.largarNova();
    this.atual.fechar();
  }

  /** Sai da placa agora, e volta sozinha quando couber. Quem está falando acaba a frase antes. */
  largar(): void { this.vez++; this.preparando = false; this.largarNova(); this.atual.soltar(); }

  /** Para de vez, ao encerrar o programa. */
  encerrar(): void { this.alvo = null; this.fechar(); }
}

/** Cobre a tela inteira, mas não é jogo. */
const NAO_E_JOGO = 'chrome|msedge|firefox|brave|opera|vivaldi|zen|vlc|mpc-hc64|mpv|powerpnt|menoli|electron|explorer|applicationframehost|video.ui|microsoft.media.player|spotify|obs64|obs32|adobe premiere pro|afterfx|resolve|photoshop|code|cursor|windowsterminal|acrobat|acrord32|teams|ms-teams|zoom|mstsc|discord|slack|photos|winword|excel|onenote';
const SCRIPT = `
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class J{[DllImport("shell32.dll")]public static extern int SHQueryUserNotificationState(out int s);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);}'
while($true){
  $s=0;[void][J]::SHQueryUserNotificationState([ref]$s);$j=0
  if($s -eq 3){$j=1}elseif($s -eq 2){$p=[uint32]0;[void][J]::GetWindowThreadProcessId([J]::GetForegroundWindow(),[ref]$p);try{$n=(Get-Process -Id $p -EA Stop).ProcessName}catch{$n='explorer'};if($n -notmatch '^(?:${NAO_E_JOGO})$'){$j=1}}
  try{[Console]::Out.WriteLine($j);[Console]::Out.Flush()}catch{exit}
  Start-Sleep -Seconds 4
}`;

/** Um processo só, que diz se há jogo em tela cheia. Ele sai sozinho quando este programa fecha. */
export class VigiaDeJogo {
  private p: ChildProcess | null = null;
  private jogo = false;
  constructor(private readonly sistema: NodeJS.Platform = process.platform) {}
  jogando(): boolean {
    if (this.sistema === 'win32' && !this.p) {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      this.p = p;
      p.stdout.on('data', (b: Buffer) => { this.jogo = b.toString().trim().endsWith('1'); });
      // Fica marcado como aberto mesmo se cair, para não tentar abrir de novo a cada olhada.
      p.on('error', () => { this.jogo = false; });
      p.on('exit', () => { this.jogo = false; });
      p.unref();
    }
    return this.jogo;
  }
  fechar(): void { this.p?.kill(); this.p = null; }
}
