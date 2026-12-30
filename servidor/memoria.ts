import { appendFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { escreverLembranca, escreverMemoria, Lembrancas, lerMemoria, type Lembranca } from '../nucleo/lembrancas';
import type { Atividade, Fato } from '../nucleo/tipos';
import { gravarSeguro } from './arquivoSeguro';

/** A memória em `memoria/completa.md`, na pasta de dados. A pessoa pode abrir e corrigir: ele relê sozinho. */
export class LembrancasEmArquivo extends Lembrancas {
  private visto = '';
  /** Ainda não existia: é a primeira vez com esta memória. */
  readonly nova: boolean;

  constructor(private readonly arquivo: string) {
    super();
    mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 });
    this.nova = !this.marca();
    this.conferir();
  }

  private marca(): string { try { const s = statSync(this.arquivo); return `${s.size}|${s.mtimeMs}`; } catch { return ''; } }

  protected override conferir(): void {
    const m = this.marca();
    if (m === this.visto) return;
    // O arquivo sumiu com o programa aberto: fica valendo o que está aqui, e a próxima gravação cria outro.
    if (!m) return;
    try { this.itens = lerMemoria(readFileSync(this.arquivo, 'utf8')); this.visto = m; } catch (e) { console.error('[memoria] Não consegui ler a memória:', e instanceof Error ? e.message : e); }
  }

  protected override gravar(nova?: Lembranca): void {
    try {
      if (nova && this.visto) appendFileSync(this.arquivo, `\n${escreverLembranca(nova)}`);
      else gravarSeguro(this.arquivo, escreverMemoria(this.itens));
      this.visto = this.marca();
    } catch (e) { console.error('[memoria] Não consegui salvar a memória:', e instanceof Error ? e.message : e); }
  }

  /** Traz o que as versões até a 0.3 guardavam, e os arquivos criados que ainda estão no registro de atividades. Devolve se já está tudo no disco. */
  trazerDaAntiga(fatos: readonly Fato[], atividades: readonly Atividade[]): boolean {
    const local = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? undefined : d; };
    for (const f of fatos) this.guardar({ tipo: /\b(?:prefiro|gosto|prefere|gosta)\b/i.test(f.texto) ? 'preferencia' : 'fato', texto: f.texto, fixa: true }, local(f.criadoEm));
    for (const a of [...atividades].reverse()) {
      const m = a.resultado === 'ok' && a.ferramenta.startsWith('criar_') ? /^Criei (a pasta )?(.+)\.$/.exec(a.resumo) : null;
      if (m && /^(?:[a-z]:[\\/]|\/)/i.test(m[2]!)) this.seguirRastro([{ fez: 'criou', caminho: m[2]!, ...(m[1] ? { pasta: true } : {}) }], '', local(a.quando));
    }
    if (!this.visto) this.gravar();
    return this.visto !== '' && this.visto === this.marca();
  }
}
