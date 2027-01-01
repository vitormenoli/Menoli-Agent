import { spawn } from 'node:child_process';
import { accessSync, chmodSync, constants, copyFileSync, existsSync, lstatSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { JeitoDeAtualizar } from '../nucleo/versao';

export interface EsteAplicativo {
  plataforma: NodeJS.Platform;
  empacotado: boolean;
  /** O caminho do próprio programa. */
  programa: string;
  /** No Linux, o arquivo .AppImage que a pessoa abriu. */
  appImage?: string | undefined;
}

/** Só a versão instalada se troca sozinha. Uma pasta copiada na mão ganharia uma segunda instalação ao lado. */
export function comoAtualiza(a: EsteAplicativo): JeitoDeAtualizar | undefined {
  if (!a.empacotado) return undefined;
  if (a.plataforma === 'win32') return existsSync(join(dirname(a.programa), 'Uninstall Menoli.exe')) ? 'reabre' : undefined;
  if (a.plataforma === 'darwin') return 'abre';
  if (!a.appImage) return undefined;
  try { accessSync(a.appImage, constants.W_OK); accessSync(dirname(a.appImage), constants.W_OK); return 'reabre'; } catch { return undefined; }
}

const DO_SISTEMA: Partial<Record<NodeJS.Platform, RegExp>> = { win32: /^\d+\.\d+\.\d+-Menoli-Windows\.exe$/, darwin: /^\d+\.\d+\.\d+-Menoli-macOS\.dmg$/, linux: /^\d+\.\d+\.\d+-Menoli-Linux\.AppImage$/ };

/** O arquivo que o servidor conferiu: direto na pasta das atualizações, com o nome que ele dá, e sem atalho para outro lugar. */
export function ehAtualizacao(arquivo: string, pasta: string, plataforma: NodeJS.Platform): boolean {
  try { return resolve(dirname(arquivo)) === resolve(pasta) && (DO_SISTEMA[plataforma]?.test(basename(arquivo)) ?? false) && lstatSync(arquivo).isFile(); } catch { return false; }
}

export interface Ligacoes { abrir(caminho: string): Promise<string>; reabrir(programa: string): void; soltar?: typeof spawn }

/** O que fazer depois que tudo fechou. O instalador do Windows troca os arquivos sem janela e abre o Menoli de novo. */
export function instalador(arquivo: string, a: EsteAplicativo, l: Ligacoes): () => Promise<void> {
  return async () => {
    if (a.plataforma === 'win32') { (l.soltar ?? spawn)(arquivo, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return; }
    if (a.plataforma === 'darwin') { await l.abrir(arquivo); return; }
    // Troca em um passo só: se faltar luz no meio, o arquivo antigo continua inteiro.
    const novo = `${a.appImage!}.novo`;
    try { copyFileSync(arquivo, novo); chmodSync(novo, 0o755); renameSync(novo, a.appImage!); } catch (e) { rmSync(novo, { force: true }); throw e; }
    rmSync(arquivo, { force: true });
    l.reabrir(a.appImage!);
  };
}
