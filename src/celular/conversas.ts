import { ehIdDeConversa, type Prateleira } from '../../nucleo/conversas';
import type { Ponte } from './ponte';

const NOME = /^conversa-(.+)\.json$/;

/** Cada conversa em um arquivo dentro do aplicativo. Outro aplicativo não consegue ler. */
export class ConversasNoAparelho implements Prateleira {
  constructor(private readonly ponte: Ponte) {}

  private nome(id: string): string {
    if (!ehIdDeConversa(id)) throw new Error('nome de conversa inválido');
    return `conversa-${id}.json`;
  }
  async ids(): Promise<string[]> { return (await this.ponte.pedir<string[]>('arquivos')).flatMap((n) => { const id = NOME.exec(n)?.[1]; return id && ehIdDeConversa(id) ? [id] : []; }); }
  ler(id: string): Promise<string | null> { return this.ponte.pedir<string | null>('ler', { nome: this.nome(id) }); }
  async guardar(id: string, texto: string): Promise<void> { await this.ponte.pedir('guardar', { nome: this.nome(id), texto }); }
  async apagar(id: string): Promise<void> { await this.ponte.pedir('apagar', { nome: this.nome(id) }); }
}
