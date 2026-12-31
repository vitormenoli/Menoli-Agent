import { readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { agentesDoDisco } from '../nucleo/agentes';
import { configPadrao, dadosVazios, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { habilidadesDoDisco } from '../nucleo/habilidades';
import { lerRotinas } from '../nucleo/rotinas';
import type { Dados } from '../nucleo/tipos';
import { gravarSeguro } from './arquivoSeguro';
import { LembrancasEmArquivo } from './memoria';

export { gravarSeguro };

function carregar(arquivo: string): Dados {
  let cru: string;
  try { cru = readFileSync(arquivo, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return dadosVazios();
    throw e;
  }
  try {
    const j = JSON.parse(cru) as Partial<Dados>;
    const lista = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
    const g = j.gravacao;
    return {
      config: juntarConfig(configPadrao(), j.config),
      desenhos: lista(j.desenhos).filter((d) => typeof d?.id === 'string' && typeof d.nome === 'string' && typeof d.pecas === 'string'),
      tarefas: lista(j.tarefas), lembretes: lista(j.lembretes), compromissos: lista(j.compromissos),
      notas: lista(j.notas), fatos: lista(j.fatos), rotinas: lerRotinas(j.rotinas), habilidades: habilidadesDoDisco(j.habilidades), agentes: agentesDoDisco(j.agentes), atividades: lista(j.atividades),
      ...(typeof j.criadorCitadoEm === 'string' ? { criadorCitadoEm: j.criadorCitadoEm.slice(0, 10) } : {}),
      ...(typeof j.aoVivo?.dia === 'string' && Number.isFinite(j.aoVivo.segundos) ? { aoVivo: { dia: j.aoVivo.dia.slice(0, 10), segundos: Math.max(0, j.aoVivo.segundos) } } : {}),
      ...(g && !Number.isNaN(Date.parse(g.inicio)) && (g.fim === undefined || !Number.isNaN(Date.parse(g.fim))) ? { gravacao: {
        inicio: g.inicio, ...(g.fim ? { fim: g.fim } : {}),
        marcas: lista(g.marcas).filter((m) => Number.isFinite(m?.em) && typeof m.nota === 'string'), avisos: lista(g.avisos).filter((a) => typeof a === 'string'),
      } } : {}),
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
    const memoria = new LembrancasEmArquivo(join(dirname(arquivo), 'memoria', 'completa.md'));
    super(carregar(arquivo), memoria);
    this.eventos.em('mudou', () => { this.relogio ??= setTimeout(() => this.salvar(), 250); });
    // Primeira vez com a memória infinita: traz a antiga. Ela só sai do lugar velho depois de estar no novo.
    if ((memoria.nova || this.dados.fatos.length) && memoria.trazerDaAntiga(this.dados.fatos, memoria.nova ? this.dados.atividades : []) && this.dados.fatos.length) this.mudar((d) => { d.fatos = []; });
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
