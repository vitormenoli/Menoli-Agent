import { spawn, type ChildProcess } from 'node:child_process';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import type { AcaoAba, AcaoJanela, Janela, Janelas, LugarDaJanela } from '../../nucleo/ferramentas/janelas';
import { jsonParaPowerShell, ambienteLimpo, encerrar, linhas } from '../processos';
import { CODIGO_WINDOWS, CSHARP } from './janelasWindows';

const ERROS: Record<string, string> = {
  sumiu: 'Essa janela não está mais aberta.',
  protegida: 'Não mexo em janela do sistema nem em programa aberto como administrador.',
  travada: 'Esse programa não está respondendo agora.',
  um_monitor: 'Só achei um monitor ligado.',
  sem_foco: 'O sistema não me deixou ir para o navegador. Clique nele e peça de novo.',
  teclas: 'Solte as teclas Ctrl, Shift, Alt e Windows e peça de novo.',
};
const PRAZO = 15_000;
const PARADO = 120_000;

interface Resposta { n: number; ok: boolean; r?: unknown; erro?: string }

/**
 * Um PowerShell escondido, que fica aberto por 2 minutos: preparar o código leva cerca de um segundo.
 * Para ele só vão ações desta lista e números de janela, nunca texto da pessoa nem da IA.
 */
export class JanelasDoPc implements Janelas {
  private p: ChildProcess | null = null;
  private n = 0;
  private readonly esperando = new Map<number, (r: Resposta) => void>();
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly sistema: NodeJS.Platform = process.platform) {}

  private ligar(): ChildProcess {
    if (this.p) return this.p;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CODIGO_WINDOWS, 'utf16le').toString('base64')], { windowsHide: true, env: ambienteLimpo(), stdio: 'pipe' });
    this.p = p;
    const caiu = () => {
      if (this.p !== p) return;
      this.p = null;
      for (const f of [...this.esperando.values()]) f({ n: 0, ok: false, erro: 'caiu' });
    };
    p.once('error', caiu);
    p.once('exit', caiu);
    p.stdin!.on('error', () => undefined);
    p.stderr!.resume();
    p.stdin!.write(`${jsonParaPowerShell(CSHARP)}\n`);
    void (async () => {
      for await (const l of linhas(p)) {
        try { const r = JSON.parse(l) as Resposta; this.esperando.get(r.n)?.(r); } catch { /* aviso do PowerShell */ }
      }
    })().catch(() => undefined);
    return p;
  }

  private pedir<T>(op: string, j?: Janela, mais: Record<string, string | number> = {}): Promise<T> {
    if (this.sistema !== 'win32') return Promise.reject(new ErroFerramenta('Mexer em janelas ainda só funciona no Windows.'));
    if (j && !/^\d{1,19}$/.test(j.id)) return Promise.reject(new ErroFerramenta(ERROS.sumiu));
    const n = ++this.n;
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = setTimeout(() => this.encerrar(), PARADO);
    this.relogio.unref();
    return new Promise<T>((ok, falha) => {
      const prazo = setTimeout(() => { this.encerrar(); fim({ n, ok: false, erro: 'prazo' }); }, PRAZO);
      const fim = (r: Resposta) => {
        if (!this.esperando.delete(n)) return;
        clearTimeout(prazo);
        if (r.ok) return ok(r.r as T);
        if (r.erro && !Object.hasOwn(ERROS, r.erro)) console.error('[janelas]', op, r.erro.slice(0, 120));
        falha(new ErroFerramenta((r.erro && Object.hasOwn(ERROS, r.erro) && ERROS[r.erro]) || 'O Windows não respondeu ao pedido sobre as janelas.'));
      };
      this.esperando.set(n, fim);
      this.ligar().stdin!.write(`${jsonParaPowerShell({ n, op, ...(j ? { id: j.id, pid: j.pid } : {}), ...mais })}\n`);
    });
  }

  encerrar(): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    const p = this.p;
    this.p = null;
    if (p) encerrar(p);
    for (const f of [...this.esperando.values()]) f({ n: 0, ok: false, erro: 'caiu' });
  }

  async listar(): Promise<Janela[]> { return (await this.pedir<Janela[] | null>('listar')) ?? []; }
  mover(j: Janela, acao: AcaoJanela): Promise<{ antes: LugarDaJanela; ok: boolean }> { return this.pedir('mover', j, { acao }); }
  async repor(j: Janela, antes: LugarDaJanela): Promise<void> { await this.pedir('repor', j, { ...antes }); }
  async aba(j: Janela, acao: AcaoAba): Promise<void> { await this.pedir('aba', j, { acao }); }

  async fechar(lista: Janela[]): Promise<Janela[]> {
    const abertas = async (js: Janela[]) => {
      const estado = await Promise.all(js.map((j) => this.pedir<boolean>('aberta', j)));
      return js.filter((_, i) => estado[i]);
    };
    let ficam = await abertas(lista);
    for (const j of ficam) await this.pedir('fechar', j).catch((e: unknown) => { if (!(e instanceof ErroFerramenta) || e.message !== ERROS.sumiu) throw e; });
    for (let i = 0; i < 10 && ficam.length; i++) {
      await new Promise((ok) => setTimeout(ok, 300));
      ficam = await abertas(ficam);
    }
    return ficam;
  }
}
