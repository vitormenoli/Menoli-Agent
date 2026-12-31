import { spawn, type ChildProcess } from 'node:child_process';
import { ambienteLimpo, encerrar, jsonParaPowerShell, linhas } from './processos';

const PRAZO = 6000;
/** Na primeira vez, o Windows ainda prepara o código. */
const PRAZO_LIGANDO = 30_000;

/**
 * Um PowerShell escondido que fica aberto enquanto é preciso. A primeira linha é o C#, que não cabe na linha de comando.
 * Depois vai um pedido por linha, "número, ação e dados" separados por tab, e volta "número, ok ou erro e dados".
 */
export class AjudanteDoWindows {
  private p: ChildProcess | null = null;
  private n = 0;
  private quente = false;
  private readonly esperando = new Map<number, (campos: string[]) => void>();

  constructor(private readonly script: string, private readonly codigo: string, private readonly erro: (motivo: string) => Error, private readonly primeira = '') {}

  ligar(): ChildProcess {
    if (this.p) return this.p;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(this.script, 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: 'pipe' });
    this.p = p;
    this.quente = false;
    const caiu = () => {
      if (this.p !== p) return;
      this.p = null;
      this.soltar();
    };
    p.once('error', caiu);
    p.once('exit', caiu);
    p.stdin!.on('error', () => undefined);
    p.stderr!.resume();
    p.stdin!.write(`${jsonParaPowerShell(this.codigo)}\n${this.primeira ? `${this.primeira}\n` : ''}`);
    void (async () => {
      for await (const l of linhas(p)) {
        if (this.p !== p) return;
        this.quente = true;
        const [n, ...campos] = l.split('\t');
        this.esperando.get(Number(n))?.(campos);
      }
    })().catch(() => undefined);
    return p;
  }

  private soltar(): void { for (const f of [...this.esperando.values()]) f(['erro', 'caiu']); }

  pedir(op: string, ...args: string[]): Promise<string[]> {
    const n = ++this.n;
    return new Promise((ok, falha) => {
      const p = this.ligar();
      const prazo = setTimeout(() => { this.encerrar(); }, this.quente ? PRAZO : PRAZO_LIGANDO);
      this.esperando.set(n, ([tipo, ...campos]) => {
        this.esperando.delete(n);
        clearTimeout(prazo);
        if (tipo === 'ok') ok(campos); else falha(this.erro(campos[0] ?? 'caiu'));
      });
      p.stdin!.write(`${[n, op, ...args].join('\t')}\n`);
    });
  }

  encerrar(): void {
    const p = this.p;
    this.p = null;
    if (p) encerrar(p);
    this.soltar();
  }
}
