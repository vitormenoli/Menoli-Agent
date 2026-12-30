import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { configPadrao, dadosVazios, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { lerRotinas } from '../nucleo/rotinas';
import type { Dados } from '../nucleo/tipos';

/** Grava em um arquivo novo e troca pelo antigo, para uma queda de energia não estragar os dados. */
export function gravarSeguro(arquivo: string, conteudo: string): void {
  const novo = `${arquivo}.novo`;
  const fd = openSync(novo, 'w', 0o600);
  try {
    writeSync(fd, conteudo);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(novo, arquivo);
}

function carregar(arquivo: string): Dados {
  let cru: string;
  try { cru = readFileSync(arquivo, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return dadosVazios();
    throw e;
  }
  try {
    const j = JSON.parse(cru) as Partial<Dados>;
    const lista = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
    return {
      config: juntarConfig(configPadrao(), j.config),
      desenhos: lista(j.desenhos).filter((d) => typeof d?.id === 'string' && typeof d.nome === 'string' && typeof d.pecas === 'string'),
      tarefas: lista(j.tarefas), lembretes: lista(j.lembretes), compromissos: lista(j.compromissos),
      notas: lista(j.notas), fatos: lista(j.fatos), rotinas: lerRotinas(j.rotinas), atividades: lista(j.atividades),
      ...(typeof j.criadorCitadoEm === 'string' ? { criadorCitadoEm: j.criadorCitadoEm.slice(0, 10) } : {}),
      ...(typeof j.aoVivo?.dia === 'string' && Number.isFinite(j.aoVivo.segundos) ? { aoVivo: { dia: j.aoVivo.dia.slice(0, 10), segundos: Math.max(0, j.aoVivo.segundos) } } : {}),
    };
  } catch {
    const copia = `${arquivo}.estragado-${Date.now()}`;
    renameSync(arquivo, copia);
    console.warn(`[dados] Os dados estavam ilegíveis. Guardei uma cópia em ${copia} e comecei do zero.`);
    return dadosVazios();
  }
}

export class DepositoEmArquivo extends Deposito {
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly arquivo: string) {
    super(carregar(arquivo));
    this.eventos.em('mudou', () => { this.relogio ??= setTimeout(() => this.salvar(), 250); });
  }

  salvar(): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    try {
      gravarSeguro(this.arquivo, JSON.stringify(this.dados, null, 2));
    } catch (e) {
      console.error('[dados] Não consegui salvar os dados:', e instanceof Error ? e.message : e);
      this.relogio = setTimeout(() => this.salvar(), 5000);
      this.relogio.unref();
    }
  }
}
