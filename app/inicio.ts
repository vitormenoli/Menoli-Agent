import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** No Linux não existe um jeito do Electron: cada ambiente gráfico lê os arquivos desta pasta ao entrar. */
export class InicioLinux {
  private readonly arquivo: string;
  constructor(private readonly programa: string, pasta = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart')) {
    this.arquivo = join(pasta, 'menoli.desktop');
    this.pasta = pasta;
  }
  private readonly pasta: string;

  get ligado(): boolean { try { return /^Exec=/m.test(readFileSync(this.arquivo, 'utf8')); } catch { return false; } }

  definir(ligar: boolean): void {
    if (!ligar) return rmSync(this.arquivo, { force: true });
    // Aspas, barras e cifrões têm sentido próprio neste formato.
    const caminho = this.programa.replace(/[\\"`$]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%');
    mkdirSync(this.pasta, { recursive: true });
    writeFileSync(this.arquivo, `[Desktop Entry]\nType=Application\nName=Menoli\nExec="${caminho}" --escondido\nTerminal=false\n`);
  }
}
