import { readFileSync, rmSync } from 'node:fs';
import { gravarSeguro } from './armazenamento';
import { powershell } from './processos';

/**
 * Chaves de API. No Windows ficam cifradas com a conta do usuário (DPAPI): copiar o arquivo para outro
 * PC não adianta. Nos outros sistemas, ficam em um arquivo que só o dono lê.
 * A tela só fica sabendo SE existe chave, nunca qual é.
 */
export class Cofre {
  private chaves = new Map<string, string>();
  private fila: Promise<void> = Promise.resolve();

  constructor(private readonly arquivo: string) {}

  async abrir(): Promise<void> {
    let cru: string;
    try { cru = readFileSync(this.arquivo, 'utf8').trim(); } catch { return; }
    try {
      const claro = cru.startsWith('dpapi:') ? await dpapi('Unprotect', cru.slice(6)) : cru;
      for (const [k, v] of Object.entries(JSON.parse(claro) as Record<string, unknown>)) if (typeof v === 'string') this.chaves.set(k, v);
    } catch {
      console.warn('Não consegui abrir as chaves salvas. Elas só funcionam na mesma conta do Windows em que foram gravadas.');
    }
  }

  static variavel(id: string): string {
    return `MENOLI_CHAVE_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  }

  doAmbiente(id: string): boolean { return Boolean(process.env[Cofre.variavel(id)]); }
  obter(id: string): string | undefined { return process.env[Cofre.variavel(id)] || this.chaves.get(id); }

  definir(id: string, chave: string): Promise<void> {
    const antes = this.chaves.get(id);
    if (chave) this.chaves.set(id, chave); else this.chaves.delete(id);
    const tarefa = this.fila.then(() => this.salvar()).catch((e: unknown) => {
      if (antes === undefined) this.chaves.delete(id); else this.chaves.set(id, antes);
      throw e;
    });
    this.fila = tarefa.catch(() => undefined);
    return tarefa;
  }

  private async salvar(): Promise<void> {
    if (!this.chaves.size) return rmSync(this.arquivo, { force: true });
    const claro = JSON.stringify(Object.fromEntries(this.chaves));
    gravarSeguro(this.arquivo, process.platform === 'win32' ? `dpapi:${await dpapi('Protect', Buffer.from(claro).toString('base64'), true)}` : claro);
  }
}

/** Entra e sai em base64 pela entrada padrão, para a chave não aparecer na linha de comando. */
async function dpapi(acao: 'Protect' | 'Unprotect', base64: string, cifrar = false): Promise<string> {
  const saida = (await powershell(`Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${acao}($b,$null,'CurrentUser')))`, base64)).trim();
  return cifrar ? saida : Buffer.from(saida, 'base64').toString('utf8');
}
