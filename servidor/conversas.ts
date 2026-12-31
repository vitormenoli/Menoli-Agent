import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ehIdDeConversa, type Prateleira } from '../nucleo/conversas';

const FIM = '.json';
const ausente = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT';

/** Cada conversa em um arquivo, na pasta `conversas` dos dados do programa. */
export class ConversasNaPasta implements Prateleira {
  constructor(private readonly pasta: string) {}

  private onde(id: string): string {
    if (!ehIdDeConversa(id)) throw new Error('nome de conversa inválido');
    return join(this.pasta, id + FIM);
  }
  async ids(): Promise<string[]> {
    try { return (await readdir(this.pasta)).filter((n) => n.endsWith(FIM)).map((n) => n.slice(0, -FIM.length)).filter(ehIdDeConversa); } catch (e) { if (ausente(e)) return []; throw e; }
  }
  async ler(id: string): Promise<string | null> {
    try { return await readFile(this.onde(id), 'utf8'); } catch (e) { if (ausente(e)) return null; throw e; }
  }
  /** Primeiro em outro arquivo: uma queda de energia no meio não estraga o que já estava guardado. */
  async guardar(id: string, texto: string): Promise<void> {
    const certo = this.onde(id);
    await mkdir(this.pasta, { recursive: true, mode: 0o700 });
    await writeFile(`${certo}.novo`, texto, { mode: 0o600, flush: true });
    // No Windows, a troca é recusada enquanto alguém lê o arquivo: a busca do próprio app ou o antivírus.
    for (let vez = 1; ; vez++) {
      try { return await rename(`${certo}.novo`, certo); } catch (e) {
        if (vez > 5 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
        await new Promise((ok) => setTimeout(ok, vez * 40));
      }
    }
  }
  async apagar(id: string): Promise<void> { await rm(this.onde(id), { force: true }); }
}
