import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const WINDOWS = process.platform === 'win32';

/** Os outros programas não recebem as chaves nem as configurações deste app. */
export const ambienteLimpo = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^MENOLI_/i.test(k)));

/** Roda um programa fixo com argumentos separados, sem shell. O texto da pessoa só entra por `entrada`. */
export function rodar(programa: string, args: string[], o: { entrada?: string; prazoMs?: number; sinal?: AbortSignal; /** Em bytes. */ maximo?: number; env?: NodeJS.ProcessEnv } = {}): Promise<string> {
  return new Promise((ok, falha) => {
    const p = execFile(programa, args, { windowsHide: true, env: o.env ?? ambienteLimpo(), timeout: o.prazoMs ?? 10_000, maxBuffer: o.maximo ?? 8 * 1024 * 1024, encoding: 'utf8', ...(o.sinal ? { signal: o.sinal } : {}) }, (e, saida) => (e ? falha(e) : ok(saida)));
    p.stdin?.on('error', () => undefined);
    p.stdin?.end(o.entrada ?? '');
  });
}

/** Um JSON só com ASCII: o PowerShell 5 lê a entrada na página de código antiga, e um "ã" viraria duas letras. */
export const jsonParaPowerShell = (v: unknown): string => JSON.stringify(v).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function powershell(script: string, entrada?: string, prazoMs = 20_000, maximo?: number): Promise<string> {
  const cabeca = "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);";
  return rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(cabeca + script, 'utf16le').toString('base64')], { ...(entrada === undefined ? {} : { entrada }), prazoMs, ...(maximo ? { maximo } : {}) });
}

/** Procura no PATH só em pastas absolutas, para um programa plantado na pasta do projeto não ser usado. */
export function acharNoPath(nome: string, onde = process.env.PATH ?? ''): string | null {
  const finais = WINDOWS ? ['.exe', '.cmd'] : [''];
  for (const fim of finais) {
    for (const pasta of onde.split(delimiter)) {
      if (!pasta || !/^([a-z]:[\\/]|\/)/i.test(pasta)) continue;
      const caminho = join(pasta, nome + fim);
      try { if (statSync(caminho).isFile()) return caminho; } catch { /* não está aqui */ }
    }
  }
  return null;
}

/** Só estes caracteres podem virar argumento em um .cmd do Windows, que passa pelo cmd.exe. */
const ARG_SEGURO = /^[\w.,:/@#+=-]*$/;

export function iniciar(programa: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): ChildProcess {
  const opcoes = { cwd, windowsHide: true, env: { ...ambienteLimpo(), ...env }, stdio: 'pipe' as const, detached: !WINDOWS };
  if (!/\.cmd$/i.test(programa)) return spawn(programa, args, opcoes);
  if (!args.every((a) => ARG_SEGURO.test(a)) || /["%&|<>^!]/.test(programa)) throw new Error('Argumento não permitido.');
  return spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${programa}" ${args.map((a) => `"${a}"`).join(' ')}"`], { ...opcoes, windowsVerbatimArguments: true });
}

/** Encerra o processo que nós iniciamos e os filhos dele. */
export function encerrar(p: ChildProcess): void {
  if (!p.pid || p.exitCode !== null) return;
  if (WINDOWS) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => undefined);
  else try { process.kill(-p.pid, 'SIGTERM'); } catch { p.kill(); }
}

export async function* linhas(p: ChildProcess): AsyncGenerator<string> {
  let sobra = '';
  p.stdout!.setEncoding('utf8');
  for await (const pedaco of p.stdout! as AsyncIterable<string>) {
    const partes = (sobra + pedaco).split(/\r?\n/);
    sobra = partes.pop() ?? '';
    for (const l of partes) if (l.trim()) yield l;
  }
  if (sobra.trim()) yield sobra;
}
