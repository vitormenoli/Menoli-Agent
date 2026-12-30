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

/** Separa a fala dos blocos de ação enquanto o texto ainda está chegando. */
export class SeparadorDeAcoes {
  private tudo = '';
  private emitido = 0;

  constructor(private readonly aoTexto: (t: string) => void) {}

  receber(trecho: string): void {
    this.tudo += trecho;
    const i = this.tudo.indexOf(CERCA);
    let limite = i >= 0 ? i : this.tudo.length;
    if (i < 0) for (let n = Math.min(CERCA.length - 1, limite); n > 0; n--) if (this.tudo.endsWith(CERCA.slice(0, n))) { limite -= n; break; }
    this.soltar(limite);
  }

  terminar(): { texto: string; chamadas: Chamada[] } {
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

  private soltar(ate: number): void {
    if (ate <= this.emitido) return;
    this.aoTexto(this.tudo.slice(this.emitido, ate));
    this.emitido = ate;
  }
}
