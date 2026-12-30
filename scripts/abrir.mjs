import { spawn } from 'node:child_process';

/** Abre o navegador padrão. Se não der, o endereço já está no terminal. */
export function abrirNavegador(url) {
  if (process.env.MENOLI_NAO_ABRIR) return;
  const [programa, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(programa, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
}
