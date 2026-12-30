import { powershell } from '../servidor/processos';

/**
 * No Windows, a primeira abertura do PowerShell em uma máquina recém-ligada passa de 15 segundos.
 * Ela acontece aqui, uma vez só, para não contar no prazo do primeiro teste que cifra algo.
 */
export async function setup(): Promise<void> {
  if (process.platform !== 'win32') return;
  await powershell('Add-Type -AssemblyName System.Security;[Security.Cryptography.ProtectedData].Name', undefined, 90_000).catch((e: unknown) => console.warn('[preparo] o PowerShell não abriu:', e instanceof Error ? e.message : e));
}
