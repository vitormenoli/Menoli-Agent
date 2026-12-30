import { closeSync, fsyncSync, openSync, renameSync, writeSync } from 'node:fs';

/** Grava em um arquivo novo e troca pelo antigo, para uma queda de energia não estragar os dados. */
export function gravarSeguro(arquivo: string, conteudo: string): void {
  const novo = `${arquivo}.novo`;
  const fd = openSync(novo, 'w', 0o600);
  try {
    writeSync(fd, conteudo);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(novo, arquivo);
}
