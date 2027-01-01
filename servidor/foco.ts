import type { ChildProcess } from 'node:child_process';
import type { CuidarDoFoco } from '../nucleo/foco';
import { abrirOlheiro, lerFoco } from './diario';
import { linhas } from './processos';

/** Só enquanto a pessoa está em foco e pediu para ficar longe de algo: olha o nome do programa e o título da janela da frente, compara e esquece. */
export class VigiaDoFoco {
  private p: ChildProcess | null = null;
  constructor(private readonly foco: CuidarDoFoco, private readonly abrir: () => ChildProcess = abrirOlheiro) {}

  conferir(): void {
    const precisa = this.foco.veJanelas && Boolean(this.foco.atual?.evitar.length);
    if (!precisa) return this.fechar();
    if (this.p) return;
    const p = this.abrir();
    this.p = p;
    const caiu = (): void => { if (this.p === p) this.p = null; };
    p.on('error', caiu);
    p.on('exit', caiu);
    void (async () => { for await (const l of linhas(p)) if (this.p === p) this.foco.naFrente(lerFoco(l)); })().catch(() => undefined);
  }
  fechar(): void { const p = this.p; this.p = null; p?.kill(); }
}
