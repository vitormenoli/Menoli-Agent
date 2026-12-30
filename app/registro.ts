import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SEGREDO = /\b(?:sk|pk|rk|gsk|xai|AIza|ghp|gho|github_pat|hf)[-_A-Za-z0-9]{12,}|\bBearer\s+\S+|#t=\S+|\b[A-Fa-f0-9]{32,}\b/g;

/** Diário de erros do aplicativo: um arquivo pequeno e o anterior a ele. */
export class Registro {
  readonly arquivo: string;
  private resto = '';
  constructor(readonly pasta: string, private readonly limite = 512 * 1024) { this.arquivo = join(pasta, 'menoli.log'); }

  anotar(texto: string): void {
    const casa = homedir();
    const limpo = texto.replace(/\s+/g, ' ').split(casa).join('~').split(casa.replace(/\\/g, '/')).join('~').replace(SEGREDO, '[oculto]').slice(0, 1200);
    try {
      mkdirSync(this.pasta, { recursive: true });
      try { if (statSync(this.arquivo).size > this.limite) renameSync(this.arquivo, `${this.arquivo}.1`); } catch { /* ainda não existe */ }
      appendFileSync(this.arquivo, `${new Date().toISOString()} ${limpo}\n`);
    } catch { /* sem disco, o assistente segue funcionando */ }
  }

  /** Aceita só linhas com a nossa etiqueta: o que as bibliotecas escrevem pode trazer trechos de fala. */
  receber(pedaco: string): void {
    const linhas = (this.resto + pedaco).split(/\r?\n/);
    this.resto = linhas.pop()!.slice(-4000);
    for (const l of linhas) if (/^\[[a-z]+\] /.test(l)) this.anotar(l);
  }
}
