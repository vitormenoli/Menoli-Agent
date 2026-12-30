import type { Chamada, DescricaoFerramenta, Mensagem } from './tipos';

/**
 * Ferramentas para cérebros que só trocam texto (Claude Code e OpenCode pela linha de comando).
 * A IA pede uma ação escrevendo um bloco ```acao com JSON; nada roda sem passar pelas mesmas permissões.
 */
const CERCA = '```acao';

export function explicarFerramentas(fs: DescricaoFerramenta[]): string {
  if (!fs.length) return '';
  const lista = fs.map((f) => `- ${f.nome}: ${f.descricao} Argumentos: ${JSON.stringify(f.parametros.properties)}${f.parametros.required?.length ? ` Obrigatórios: ${f.parametros.required.join(', ')}` : ''}`);
  return `\n\nVocê pode agir no computador da pessoa pelas ferramentas abaixo. Para usar uma, termine a resposta com um bloco exatamente assim, e pare:\n${CERCA}\n{"nome":"nome_da_ferramenta","args":{}}\n\`\`\`\nPode mandar mais de um bloco seguido. O resultado chega na próxima mensagem, dentro de <resultado>. Nunca diga que fez algo antes de receber o resultado.\n\nFerramentas:\n${lista.join('\n')}`;
}

export function montarConversa(mensagens: Mensagem[]): string {
  return mensagens.map((m) => {
    if (m.papel === 'usuario') return `<pessoa>\n${m.texto}\n</pessoa>`;
    if (m.papel === 'ferramentas') return m.resultados.map((r) => `<resultado ferramenta="${r.nome}"${r.erro ? ' erro="sim"' : ''}>\n${r.texto}\n</resultado>`).join('\n');
    return `<voce>\n${[m.texto, ...m.chamadas.map((c) => `${CERCA}\n${JSON.stringify({ nome: c.nome, args: c.args })}\n\`\`\``)].filter(Boolean).join('\n')}\n</voce>`;
  }).join('\n\n') + '\n\nResponda à última mensagem, só com a sua fala, sem as marcações acima.';
}

/** Uma ação escrita sem a cerca, sozinha em uma linha. A IA às vezes esquece, e o JSON apareceria na conversa. */
const SEM_CERCA = /(?:^|\n)[ \t]*(?:```(?:json)?[ \t]*\n[ \t]*)?\{\s*"nome"\s*:/;
/** O fim do texto pode ser o começo de uma dessas: espera o próximo trecho para saber. */
const TALVEZ = /(?:^|\n)[ \t]*(?:```(?:j(?:s(?:on?)?)?)?[ \t]*(?:\n[ \t]*)?)?(?:\{\s*(?:"(?:n(?:o(?:me?)?)?)?"?\s*)?)?$/;

/** Separa a fala dos blocos de ação enquanto o texto ainda está chegando. */
export class SeparadorDeAcoes {
  private tudo = '';
  private emitido = 0;

  /** `nomes`: as ferramentas que existem. Sem cerca, só uma delas vira ação. */
  constructor(private readonly aoTexto: (t: string) => void, private readonly nomes: readonly string[] = []) {}

  receber(trecho: string): void {
    this.tudo += trecho;
    const i = this.comeco();
    let limite = i >= 0 ? i : this.tudo.length;
    if (i < 0) for (let n = Math.min(CERCA.length - 1, limite); n > 0; n--) if (this.tudo.endsWith(CERCA.slice(0, n))) { limite -= n; break; }
    if (i < 0 && this.nomes.length) {
      const de = Math.max(0, this.tudo.length - 200);
      const m = TALVEZ.exec(this.tudo.slice(de));
      if (m) limite = Math.min(limite, de + m.index);
    }
    this.soltar(limite);
  }

  terminar(): { texto: string; chamadas: Chamada[] } {
    const soltas = this.semCerca();
    if (soltas) { this.soltar(soltas.em); return { texto: this.tudo.slice(0, soltas.em).trim(), chamadas: soltas.chamadas }; }
    const i = this.tudo.indexOf(CERCA);
    this.soltar(i >= 0 ? i : this.tudo.length);
    const chamadas: Chamada[] = [];
    for (const m of this.tudo.matchAll(/```acao\s*\n?([\s\S]*?)```/g)) {
      let valor: { nome?: unknown; args?: unknown } | null = null;
      try { valor = JSON.parse(m[1]!); } catch { /* vira uma chamada inválida, que a IA recebe de volta como erro */ }
      chamadas.push({ id: `acao_${chamadas.length}`, nome: typeof valor?.nome === 'string' ? valor.nome : 'desconhecida', args: valor ? valor.args ?? {} : null });
    }
    return { texto: (i >= 0 ? this.tudo.slice(0, i) : this.tudo).trim(), chamadas };
  }

  private comeco(): number {
    const cerca = this.tudo.indexOf(CERCA);
    const solta = this.nomes.length ? SEM_CERCA.exec(this.tudo)?.index ?? -1 : -1;
    return cerca < 0 ? solta : solta < 0 ? cerca : Math.min(cerca, solta);
  }

  /** Só vale no fim da resposta, com o formato exato e uma ferramenta que existe. No meio do texto é só um exemplo. */
  private semCerca(): { em: number; chamadas: Chamada[] } | null {
    if (!this.nomes.length || this.tudo.includes(CERCA)) return null;
    const em = SEM_CERCA.exec(this.tudo)?.index;
    if (em === undefined) return null;
    const chamadas: Chamada[] = [];
    for (const linha of this.tudo.slice(em).replace(/```(?:json)?/g, '').split(/\n(?=\s*\{\s*"nome"\s*:)/)) {
      if (!linha.trim()) continue;
      let v: Record<string, unknown>;
      try { v = JSON.parse(linha) as Record<string, unknown>; } catch { return null; }
      if (typeof v.nome !== 'string' || !this.nomes.includes(v.nome) || Object.keys(v).some((k) => k !== 'nome' && k !== 'args')) return null;
      chamadas.push({ id: `acao_${chamadas.length}`, nome: v.nome, args: v.args ?? {} });
    }
    return chamadas.length ? { em, chamadas } : null;
  }

  private soltar(ate: number): void {
    if (ate <= this.emitido) return;
    this.aoTexto(this.tudo.slice(this.emitido, ate));
    this.emitido = ate;
  }
}
