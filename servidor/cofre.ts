import { existsSync, readFileSync, rmSync } from 'node:fs';
import { configPadrao } from '../nucleo/config';
import { provedorPorId } from '../nucleo/provedores/catalogo';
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
    if (!existsSync(this.arquivo)) return;
    try {
      const claro = await lerCifrado(this.arquivo);
      for (const [k, v] of Object.entries(JSON.parse(claro) as Record<string, unknown>)) if (typeof v === 'string') this.chaves.set(k, v);
    } catch {
      console.warn('[chaves] Não consegui abrir as chaves salvas. Elas só funcionam na mesma conta do Windows em que foram gravadas.');
    }
  }

  static variavel(id: string): string {
    return `MENOLI_CHAVE_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  }

  /**
   * A chave do ambiente só vale para o endereço padrão do provedor, ou para o de MENOLI_URL_<ID>.
   * Sem isto, trocar o endereço na tela mandaria a chave para outro servidor.
   */
  doAmbiente(id: string, url: string): boolean {
    const nome = Cofre.variavel(id);
    if (!process.env[nome]) return false;
    const certo = process.env[nome.replace('_CHAVE_', '_URL_')] || (id === 'voz' ? configPadrao().voz.urlLocal : provedorPorId(id)?.url);
    try { return new URL(certo!).origin === new URL(url).origin; } catch { return false; }
  }
  guardada(id: string): boolean { return this.chaves.has(id); }
  obter(id: string, url: string): string | undefined { return this.doAmbiente(id, url) ? process.env[Cofre.variavel(id)] : this.chaves.get(id); }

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
    await gravarCifrado(this.arquivo, JSON.stringify(Object.fromEntries(this.chaves)));
  }
}

export async function lerCifrado(arquivo: string): Promise<string> {
  const cru = readFileSync(arquivo, 'utf8').trim();
  return cru.startsWith('dpapi:') ? dpapi('Unprotect', cru.slice(6)) : cru;
}
/** No Windows, só abre na mesma conta em que foi gravado. Nos outros sistemas, só o dono do arquivo lê. */
export async function gravarCifrado(arquivo: string, claro: string): Promise<void> {
  gravarSeguro(arquivo, process.platform === 'win32' ? `dpapi:${await dpapi('Protect', Buffer.from(claro).toString('base64'), true)}` : claro);
}

/** Entra e sai em base64 pela entrada padrão, para a chave não aparecer na linha de comando. */
async function dpapi(acao: 'Protect' | 'Unprotect', base64: string, cifrar = false): Promise<string> {
  const saida = (await powershell(`Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${acao}($b,$null,'CurrentUser')))`, base64)).trim();
  return cifrar ? saida : Buffer.from(saida, 'base64').toString('utf8');
}
