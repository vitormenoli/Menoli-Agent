import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { combina, daAtividade, lerLinha, type AcaoFeita, type GuardaDeAcoes, type PaginaDeAcoes, type PedidoDeAcoes } from '../nucleo/acoesFeitas';
import type { Atividade } from '../nucleo/tipos';

const DO_MES = /^(\d{4}-\d{2})\.jsonl$/;
/** Um ano inteiro, mais o mês em que estamos. */
const MESES_GUARDADOS = 13;
const mesDe = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** O que ele fez, um arquivo por mês e uma linha por ação. Só cresce no fim, então uma queda de energia estraga no máximo a última linha. */
export class AcoesNaPasta implements GuardaDeAcoes {
  private falhou = false;
  private mes = '';
  constructor(private readonly pasta: string, private readonly ligado: () => boolean, private readonly agora: () => Date = () => new Date()) {}

  private meses(): string[] {
    try { return readdirSync(this.pasta).flatMap((n) => DO_MES.exec(n)?.[1] ?? []).sort().reverse(); } catch { return []; }
  }

  private escrever(linha: object): void {
    try {
      const mes = mesDe(this.agora());
      if (mes !== this.mes) { mkdirSync(this.pasta, { recursive: true, mode: 0o700 }); this.mes = mes; void this.tirarVelhos(); }
      // A quebra de linha vem antes: uma linha cortada pela metade não leva a próxima junto.
      appendFileSync(join(this.pasta, `${mes}.jsonl`), `\n${JSON.stringify(linha)}`, { mode: 0o600 });
      this.falhou = false;
    } catch (e) {
      // Disco cheio não pode impedir a ação que ele já fez. Um aviso por vez chega.
      if (!this.falhou) console.error('[histórico] Não consegui anotar:', (e as NodeJS.ErrnoException).code ?? '');
      this.falhou = true;
      this.mes = '';
    }
  }

  private async tirarVelhos(): Promise<void> {
    const d = this.agora(), limite = mesDe(new Date(d.getFullYear(), d.getMonth() - MESES_GUARDADOS + 1, 1));
    await Promise.all(this.meses().filter((m) => m < limite).map((m) => rm(join(this.pasta, `${m}.jsonl`), { force: true }).catch(() => undefined)));
  }

  /** Na primeira vez, o que a versão antiga guardava em outro lugar entra aqui. Quem apagou o histórico continua sem ele: a pasta fica. */
  trazer(antigas: readonly Atividade[]): void {
    if (!antigas.length || !this.ligado() || existsSync(this.pasta)) return;
    const meses = new Map<string, string>();
    for (const a of antigas.toSorted((x, y) => x.quando.localeCompare(y.quando))) {
      if (Number.isNaN(Date.parse(a.quando))) continue;
      const mes = mesDe(new Date(a.quando));
      meses.set(mes, `${meses.get(mes) ?? ''}\n${JSON.stringify(daAtividade(a))}${a.resultado === 'desfeita' ? `\n${JSON.stringify({ desfez: a.id, quando: a.quando })}` : ''}`);
    }
    try {
      mkdirSync(this.pasta, { recursive: true, mode: 0o700 });
      for (const [mes, linhas] of meses) appendFileSync(join(this.pasta, `${mes}.jsonl`), linhas, { mode: 0o600 });
    } catch (e) { console.error('[histórico] Não consegui trazer o que já existia:', (e as NodeJS.ErrnoException).code ?? ''); }
  }

  anotar(a: AcaoFeita): void { if (this.ligado()) this.escrever(a); }
  desfez(id: string, quando: string): void { if (this.ligado()) this.escrever({ desfez: id, quando }); }

  async procurar(p: PedidoDeAcoes, maximo: number): Promise<PaginaDeAcoes> {
    const itens: AcaoFeita[] = [], voltaram = new Map<string, string>();
    for (const mes of this.meses()) {
      // Um dia de folga nas pontas: o nome do arquivo segue a hora daqui, e a busca também.
      if (p.de && mes < p.de.slice(0, 7)) break;
      const linhas = (await readFile(join(this.pasta, `${mes}.jsonl`), 'utf8').catch(() => '')).split('\n');
      for (let i = linhas.length - 1; i >= 0; i--) {
        const l = linhas[i] ? lerLinha(linhas[i]!) : null;
        if (!l) continue;
        if ('desfez' in l) { voltaram.set(l.desfez, l.quando); continue; }
        const voltou = voltaram.get(l.id), a = voltou ? { ...l, voltou } : l;
        if (!combina(a, p)) continue;
        if (itens.length >= maximo) return { itens, mais: true };
        itens.push(a);
      }
    }
    return { itens, mais: false };
  }

  async apagarTudo(): Promise<void> {
    await Promise.all(this.meses().map((m) => rm(join(this.pasta, `${m}.jsonl`), { force: true })));
  }
}
