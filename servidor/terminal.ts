import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { type AoAcabar, ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { Administrador, Rodando } from './administrador';
import { acharNoPath, ambienteLimpo, encerrar } from './processos';

const WINDOWS = process.platform === 'win32';
export const TERMINAIS = WINDOWS ? ['powershell', 'cmd', 'pwsh', 'bash'] as const : ['sh', 'bash', 'pwsh'] as const;
export type QualTerminal = 'powershell' | 'cmd' | 'pwsh' | 'bash' | 'sh';

/** O começo diz o que rodou e o fim diz como acabou: o meio é o que menos faz falta. */
const COMECO = 4_000;
const FIM = 6_500;
const MAX_ABERTOS = 8;
const MAX_GUARDADOS = 20;
/** Um neto pode segurar a saída aberta depois que o comando já acabou. */
const ESPERA_DA_SAIDA = 400;

export interface Comando {
  numero: number;
  comando: string;
  pasta: string;
  terminal: QualTerminal;
  inicio: number;
  fim?: number;
  codigo?: number;
  parado?: 'pessoa' | 'prazo';
  administrador?: true;
  /** Ficou rodando depois da resposta, então a pessoa é avisada quando ele acabar. */
  ficou?: true;
  /** O que foi combinado para quando ele acabar. */
  depois?: string;
  /** Quem combinou. */
  entregar?: AoAcabar;
  /** A IA está esperando por ele agora, então ela mesma conta. */
  olhando?: true;
}
interface Aberto extends Comando { processo: Pick<Rodando, 'encerrar'> & { pid?: number | undefined }; saida: Saida; acabou: Promise<void> }

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
const CHAVES = /\b(?:sk|gsk|nvapi|xai|pk|rk)[-_][A-Za-z0-9_-]{16,}|\bAIza[\w-]{30,}|\b(?:gh[pousr]|github_pat)_\w{20,}/g;

/** Sem cores, sem a mesma barra de progresso cem vezes e sem o que tem cara de chave. */
export const limparSaida = (t: string): string => t.replace(ANSI, '').split(/\r*\n/).map((l) => l.replace(/\r+$/, '')).map((l) => l.slice(l.lastIndexOf('\r') + 1)).join('\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(CHAVES, '[chave]');

/** Guarda só o começo e o fim: um comando pode escrever gigas. */
export class Saida {
  private comeco = '';
  private fim = '';
  private total = 0;
  por(t: string): void {
    this.total += t.length;
    const cabe = COMECO * 2 - this.comeco.length;
    if (cabe > 0) { this.comeco += t.slice(0, cabe); t = t.slice(cabe); }
    if (t) this.fim = (this.fim + t).slice(-FIM * 2);
  }
  texto(): string {
    // Sem nada fora, os dois pedaços se encostam.
    const perdeu = this.total > this.comeco.length + this.fim.length;
    const limpo = (perdeu ? [this.comeco, this.fim] : [this.comeco + this.fim]).map((t) => limparSaida(t).trim());
    if (!perdeu && limpo[0]!.length <= COMECO + FIM) return limpo[0]!;
    return `${limpo[0]!.slice(0, COMECO)}\n[...o meio da saída ficou de fora...]\n${limpo.at(-1)!.slice(-FIM)}`;
  }
}

/** O Git do Windows traz um bash. O da pasta do sistema é o do WSL, que é outro computador por dentro. */
function bashDoWindows(): string | null {
  const git = acharNoPath('git');
  const perto = git ? [join(dirname(git), '..', 'bin', 'bash.exe'), join(dirname(git), 'bash.exe')] : [];
  return perto.find((p) => existsSync(p)) ?? null;
}

/** O programa do terminal e os argumentos dele, sempre em lista. O comando é um argumento só. */
export function montar(qual: QualTerminal, comando: string): { programa: string; args: string[]; aoPeDaLetra?: true; env?: NodeJS.ProcessEnv } {
  if (qual === 'powershell' || qual === 'pwsh') {
    const programa = qual === 'pwsh' ? acharNoPath('pwsh') : 'powershell.exe';
    if (!programa) throw new ErroFerramenta('O PowerShell 7 (pwsh) não está instalado neste computador.');
    // Vai em base64 para nenhuma aspa se perder no caminho. Com -EncodedCommand, o PowerShell 5 escreveria os erros em XML.
    // O código de saída do último programa se perderia: o PowerShell só diz 0 ou 1.
    const script = `$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Console]::OutputEncoding\n${comando}\n$menoliDeu=$?;if($LASTEXITCODE){exit $LASTEXITCODE}elseif(-not $menoliDeu){exit 1}`;
    return { programa, args: ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', ...(WINDOWS ? ['-ExecutionPolicy', 'Bypass'] : []), '-Command', `. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(script).toString('base64')}'))))`] };
  }
  if (qual === 'cmd') {
    if (/[\r\n]/.test(comando)) throw new ErroFerramenta('No cmd, mande um comando por vez, em uma linha só. Para várias linhas, use o PowerShell.');
    // O acento só sai certo em um cmd que já nasce em UTF-8, então são dois. O comando entra por último, depois que o de fora já leu a linha dele.
    return { programa: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/v:on', '/s', '/c', '"chcp 65001>nul & "%ComSpec%" /d /s /c "!COMANDO_DO_MENOLI!""'], aoPeDaLetra: true, env: { COMANDO_DO_MENOLI: comando } };
  }
  const programa = WINDOWS ? bashDoWindows() : qual === 'bash' ? acharNoPath('bash') : '/bin/sh';
  if (!programa) throw new ErroFerramenta('Não achei o bash neste computador.');
  return { programa, args: ['-c', comando] };
}

/** Os comandos que ele abriu. Todos param quando o aplicativo fecha. */
export class Terminal {
  private readonly lista: Aberto[] = [];
  private proximo = 1;

  /** `acabou`: um que tinha ficado rodando terminou sozinho. */
  constructor(private readonly mudou: () => void = () => undefined, private readonly acabou: (c: Comando) => void = () => undefined) {}

  /** Aqui mesmo, com a conta da pessoa. */
  private naConta(qual: QualTerminal, comando: string, pasta: string): Rodando & { pid?: number | undefined } {
    const { programa, args, aoPeDaLetra, env: extra } = montar(qual, comando);
    // Um comando que chamasse o `menoli` daqui de dentro poderia ficar se chamando sem fim.
    const env: NodeJS.ProcessEnv = { ...ambienteLimpo(), ...extra, MENOLI_DENTRO: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const p = spawn(programa, args, { cwd: pasta, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'], detached: !WINDOWS, ...(aoPeDaLetra ? { windowsVerbatimArguments: true } : {}) });
    return Object.assign(p, { encerrar: () => encerrar(p) });
  }

  /** Com `administrador`, quem roda é o ajudante, que já tem que estar aberto. */
  abrir(comando: string, qual: QualTerminal, pasta = homedir(), administrador?: Administrador): Comando {
    if (this.abertos().length >= MAX_ABERTOS) throw new ErroFerramenta(`Já tem ${MAX_ABERTOS} comandos rodando. Pare algum antes.`);
    if (administrador && qual !== 'powershell' && qual !== 'cmd') throw new ErroFerramenta('Como administrador, só rodo no PowerShell ou no cmd do Windows.');
    const processo: Rodando & { pid?: number | undefined } = administrador ? administrador.rodar(qual as 'powershell' | 'cmd', montar(qual, comando), comando, pasta) : this.naConta(qual, comando, pasta);
    const saida = new Saida();
    for (const s of [processo.stdout, processo.stderr]) { s.setEncoding('utf8'); s.on('data', (t: string) => saida.por(t)); }
    const c: Aberto = { numero: this.proximo++, comando, pasta, terminal: qual, inicio: Date.now(), processo, saida, acabou: Promise.resolve(), ...(administrador ? { administrador: true as const } : {}) };
    c.acabou = new Promise((ok) => {
      const fim = (codigo: number | null) => {
        if (c.fim) return;
        c.fim = Date.now();
        c.codigo = codigo ?? 1;
        this.mudou();
        ok();
        if (c.ficou && !c.parado && !c.olhando) this.acabou(c);
      };
      processo.once('error', (e) => { saida.por(`Não consegui abrir o terminal: ${(e as NodeJS.ErrnoException).code ?? 'erro'}`); fim(1); });
      processo.once('close', fim);
      processo.once('exit', (codigo) => setTimeout(() => fim(codigo), ESPERA_DA_SAIDA).unref());
    });
    this.lista.unshift(c);
    for (let i = this.lista.length - 1; i >= 0 && this.lista.length > MAX_GUARDADOS; i--) if (this.lista[i]!.fim) this.lista.splice(i, 1);
    this.mudou();
    return c;
  }

  /** Espera acabar. Verdadeiro: acabou sozinho. Passou do prazo ou a pessoa parou: devolve falso, sem mexer no comando. */
  async esperar(numero: number, ms: number, sinal?: AbortSignal): Promise<boolean> {
    const c = this.achar(numero);
    let largar = () => undefined as void;
    const parou = new Promise<void>((ok) => {
      const t = setTimeout(ok, ms);
      sinal?.addEventListener('abort', () => ok(), { once: true });
      if (sinal?.aborted) ok();
      largar = () => clearTimeout(t);
    });
    await Promise.race([c.acabou, parou]);
    largar();
    return c.fim !== undefined;
  }

  /** A resposta vai sair e ele continua. `depois`: o que fazer quando ele acabar. */
  deixar(numero: number, depois = '', entregar?: AoAcabar): void {
    const c = this.achar(numero);
    if (c.fim !== undefined) return;
    c.ficou = true;
    if (depois) c.depois = depois;
    if (entregar) c.entregar = entregar;
    this.mudou();
  }

  /** Ele continua rodando, e eu só aviso quando acabar. Falso: não havia nada combinado. */
  soAvisar(numero: number): boolean {
    const c = this.achar(numero);
    if (c.fim !== undefined || !c.depois) return false;
    delete c.depois;
    this.mudou();
    return true;
  }

  async parar(numero: number, por: 'pessoa' | 'prazo' = 'pessoa'): Promise<boolean> {
    const c = this.achar(numero);
    if (c.fim) return false;
    c.parado = por;
    c.processo.encerrar();
    const espera = () => Promise.race([c.acabou, new Promise((ok) => setTimeout(ok, 2500))]);
    await espera();
    // Fora do Windows, o primeiro pedido é educado, e o comando pode ignorar.
    if (!c.fim && !WINDOWS && c.processo.pid) { try { process.kill(-c.processo.pid, 'SIGKILL'); } catch { /* já foi */ } await espera(); }
    return c.fim !== undefined;
  }

  achar(numero: number): Aberto {
    const c = this.lista.find((x) => x.numero === numero);
    if (!c) throw new ErroFerramenta(`Não tenho um comando de número ${numero}.`);
    return c;
  }

  saida(numero: number): string { return this.achar(numero).saida.texto(); }
  abertos(): Comando[] { return this.lista.filter((c) => !c.fim); }
  todos(): Comando[] { return this.lista; }
  fechar(): void { for (const c of this.lista) if (!c.fim) { c.parado = 'pessoa'; c.processo.encerrar(); } }
}

/** Quem mostra que um comando acabou: a conversa da janela. */
interface NaFrente { comandoAcabou(c: Parameters<AoAcabar>[0]): true | 'ocupada' }

/**
 * Os comandos que acabaram sozinhos, até alguém receber. Vai para a conversa que combinou. Se ela fechou, para a que está na
 * janela. Quem está ocupada recebe depois.
 */
export class ComandosProntos {
  private readonly lista: Comando[] = [];
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly p: { saida(numero: number): string; nome(comando: string): string; naFrente(): NaFrente; espera?: number }) {}

  chegou(c: Comando): void { this.lista.push(c); this.entregar(); }

  private entregar(): void {
    this.relogio = null;
    for (const c of this.lista.splice(0)) if (this.um(c) === 'ocupada') this.lista.push(c);
    if (this.lista.length) this.relogio = setTimeout(() => this.entregar(), this.p.espera ?? 1000);
  }

  private um(c: Comando): boolean | 'ocupada' {
    const pronto = { numero: c.numero, comando: this.p.nome(c.comando), codigo: c.codigo ?? 1, saida: this.p.saida(c.numero), fazer: c.depois ?? '' };
    return c.entregar?.(pronto) || this.p.naFrente().comandoAcabou(pronto);
  }

  fechar(): void { if (this.relogio) clearTimeout(this.relogio); this.lista.length = 0; }
}
