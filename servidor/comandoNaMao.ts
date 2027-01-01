import { spawn } from 'node:child_process';
import { ambienteLimpo, encerrar } from './processos';
import { montar, Saida } from './terminal';

const WINDOWS = process.platform === 'win32';

/** O terminal em que a pessoa já está. No Windows é o PowerShell, que também abre os programas e os .cmd do cmd. */
function comoRodar(comando: string): ReturnType<typeof montar> {
  if (WINDOWS) return montar('powershell', comando);
  const dela = process.env.SHELL;
  return dela?.startsWith('/') ? { programa: dela, args: ['-c', comando] } : montar('sh', comando);
}

/**
 * O `!comando` do terminal: foi a pessoa que escreveu, então roda na hora, com a conta dela e sem passar pela IA.
 * Mostra enquanto roda e devolve o que a IA vai ler no próximo pedido. Ctrl+C para o comando, e não a conversa.
 */
export async function rodarNaMao(comando: string, mostrar: (t: string) => void, comoParar?: (parar: () => void) => void): Promise<string> {
  const { programa, args } = comoRodar(comando);
  const env = ambienteLimpo();
  delete env.ELECTRON_RUN_AS_NODE;
  // No mesmo grupo, para o Ctrl+C do terminal chegar nele.
  const p = spawn(programa, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const saida = new Saida();
  let ultima = '\n';
  for (const fluxo of [p.stdout, p.stderr]) {
    fluxo.setEncoding('utf8');
    fluxo.on('data', (t: string) => { saida.por(t); ultima = t.at(-1) ?? ultima; mostrar(t); });
  }
  const segue = (): void => undefined;
  let parou = false;
  const parar = (): void => { if (WINDOWS) encerrar(p); else p.kill(); };
  // No Windows, o Ctrl+C chega como tecla.
  comoParar?.(() => { parou = true; parar(); });
  process.on('SIGINT', segue);
  process.once('exit', parar);
  const fim = await new Promise<string>((ok) => {
    p.on('error', () => ok('não abriu'));
    p.on('close', (codigo, sinal) => ok(parou || sinal || codigo === 130 ? 'parado por ela' : `código ${codigo}`));
  });
  process.off('SIGINT', segue);
  process.off('exit', parar);
  if (ultima !== '\n') mostrar('\n');
  if (fim !== 'código 0') mostrar(fim === 'não abriu' ? 'Não consegui abrir o terminal.\n' : fim === 'parado por ela' ? 'Parado.\n' : `Terminou com ${fim}.\n`);
  return `A pessoa rodou este comando no terminal dela (${fim}): ${comando}\n\n${saida.texto() || '(sem saída)'}`;
}
