import type { ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { doCodex, doUsoDoClaude, Limites, type AvisoDeLimite, type Limite } from '../nucleo/limites';
import { gravarSeguro } from './arquivoSeguro';
import { PASTA_VAZIA } from './caminhos';
import { encerrar, iniciar, linhas } from './processos';

const PRAZO_MS = 25_000;
/** Dois pedidos seguidos aproveitam a mesma resposta. */
const FRESCO_MS = 30_000;

/** Lê as linhas do programa até `ler` devolver algo, e sempre encerra o que abriu. */
async function conversar<T>(p: ChildProcess, ler: (linha: string) => T | undefined): Promise<T | null> {
  const prazo = setTimeout(() => encerrar(p), PRAZO_MS);
  p.on('error', () => undefined);
  p.stdin!.on('error', () => undefined);
  p.stderr!.resume();
  try {
    for await (const l of linhas(p)) { const r = ler(l); if (r !== undefined) return r; }
    return null;
  } finally { clearTimeout(prazo); encerrar(p); }
}

const comoJson = (l: string): Record<string, unknown> | null => { try { const v: unknown = JSON.parse(l); return v && typeof v === 'object' ? v as Record<string, unknown> : null; } catch { return null; } };

/** `/usage` é respondido pelo próprio Claude Code, sem falar com o modelo. `gastou`: esta versão mandou para a IA. */
export async function perguntarAoClaude(programa: string, abrir = iniciar): Promise<{ limites: Limite[]; gastou: boolean }> {
  const p = abrir(programa, ['-p', '--output-format', 'stream-json', '--verbose', '--tools=', '--strict-mcp-config', '--setting-sources=', '--no-session-persistence'], PASTA_VAZIA);
  p.stdin!.end('/usage');
  const r = await conversar(p, (l) => { const e = comoJson(l); return e?.type === 'result' ? e : undefined; });
  const uso = (r?.usage ?? {}) as { output_tokens?: number };
  return { limites: typeof r?.result === 'string' ? doUsoDoClaude(r.result, Date.now()) : [], gastou: Number(r?.num_turns ?? 0) > 0 || Number(uso.output_tokens ?? 0) > 0 };
}

/** O Codex tem uma leitura própria para isto, que não abre conversa nenhuma. */
export async function perguntarAoCodex(programa: string, abrir = iniciar): Promise<Limite[]> {
  const p = abrir(programa, ['app-server'], PASTA_VAZIA, { OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined });
  const mandar = (m: object) => p.stdin!.write(`${JSON.stringify(m)}\n`);
  mandar({ id: 1, method: 'initialize', params: { clientInfo: { name: 'menoli', version: '1' } } });
  const r = await conversar(p, (l) => {
    const m = comoJson(l);
    if (m?.id === 1) { if (m.error) return m; mandar({ method: 'initialized' }); mandar({ id: 2, method: 'account/rateLimits/read' }); }
    return m?.id === 2 ? m : undefined;
  });
  return doCodex(r?.result, Date.now());
}

export interface LigacoesDosLimites {
  arquivo: string;
  conhecidos(id: string): boolean;
  programa(id: 'claude-code' | 'codex'): string | null;
  mudou(): void;
  avisar(a: AvisoDeLimite): void;
  claude?: typeof perguntarAoClaude;
  codex?: typeof perguntarAoCodex;
}

export class LimitesDoPc {
  private readonly limites = new Limites();
  private readonly olhando = new Map<string, Promise<void>>();
  private readonly olhado = new Map<string, number>();
  private semClaude = false;
  private guardado = '[]';

  constructor(private readonly o: LigacoesDosLimites) {}

  async abrir(): Promise<void> {
    try { this.limites.abrir(await readFile(this.o.arquivo, 'utf8'), this.o.conhecidos); this.guardado = this.limites.paraGuardar(); } catch { /* ainda não existe */ }
    this.o.mudou();
  }

  lista(): Limite[] { return this.limites.lista(); }

  anotar(novos: readonly Limite[]): void {
    if (!novos.length) return;
    for (const a of this.limites.anotar(novos)) this.o.avisar(a);
    this.o.mudou();
  }

  guardar(): void {
    const texto = this.limites.paraGuardar();
    if (texto === this.guardado) return;
    try { gravarSeguro(this.o.arquivo, texto); this.guardado = texto; } catch { /* tenta de novo na próxima */ }
  }

  /** Só pergunta a quem responde sem gastar uso. Os outros contam sozinhos, junto da resposta. */
  async olhar(ids: readonly string[]): Promise<void> {
    await Promise.all(ids.map((id) => {
      if (id !== 'claude-code' && id !== 'codex') return undefined;
      const agora = this.olhando.get(id);
      if (agora) return agora;
      if (Date.now() - (this.olhado.get(id) ?? 0) < FRESCO_MS) return undefined;
      const vez = this.perguntar(id).catch(() => undefined).finally(() => { this.olhando.delete(id); this.olhado.set(id, Date.now()); });
      this.olhando.set(id, vez);
      return vez;
    }));
  }

  private async perguntar(id: 'claude-code' | 'codex'): Promise<void> {
    if (id === 'claude-code' && this.semClaude) return;
    const programa = this.o.programa(id);
    if (!programa) return;
    if (id === 'codex') return this.anotar(await (this.o.codex ?? perguntarAoCodex)(programa));
    const r = await (this.o.claude ?? perguntarAoClaude)(programa);
    // Medir não pode gastar: uma versão que manda isto para a IA não é perguntada de novo.
    if (r.gastou) this.semClaude = true;
    this.anotar(r.limites);
  }
}
