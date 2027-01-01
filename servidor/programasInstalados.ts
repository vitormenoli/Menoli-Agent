import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { powershell } from './processos';

/** `id`: o que o sistema usa para abrir. Vem sempre da lista dele, nunca do que foi falado. */
export interface Programa { nome: string; id: string; /** O nome de fábrica, quando o sistema mostra outro. */ original?: string }

const ler = (pasta: string): Promise<string[]> => readdir(pasta).catch(() => []);

async function noWindows(): Promise<Programa[]> {
  const cru = JSON.parse(await powershell('ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)')) as Array<{ Name: string; AppID: string }>;
  return cru.map((x) => ({ nome: x.Name, id: x.AppID }));
}

export async function noMac(pastas = ['/Applications', '/Applications/Utilities', join(homedir(), 'Applications'), '/System/Applications', '/System/Applications/Utilities']): Promise<Programa[]> {
  const nomes = await Promise.all(pastas.map(async (p) => (await ler(p)).filter((n) => n.endsWith('.app')).map((n) => ({ nome: basename(n, '.app'), id: join(p, n) }))));
  return semRepetir(nomes.flat(), (p) => p.nome);
}

/** Um arquivo `.desktop`. Nulo no que não é programa, ou no que o próprio sistema esconde do menu. */
export function lerDesktop(texto: string, id: string): Programa | null {
  const campos = new Map<string, string>();
  let dentro = false;
  for (const l of texto.split(/\r?\n/)) {
    if (l.startsWith('[')) { if (dentro) break; dentro = l.trim() === '[Desktop Entry]'; continue; }
    const corte = l.indexOf('=');
    if (dentro && corte > 0 && !l.startsWith('#')) campos.set(l.slice(0, corte).trim(), l.slice(corte + 1).trim());
  }
  const original = campos.get('Name');
  if (!original || campos.get('Type') !== 'Application' || campos.get('NoDisplay') === 'true' || campos.get('Hidden') === 'true') return null;
  const nome = campos.get('Name[pt_BR]') ?? campos.get('Name[pt]') ?? original;
  return { nome, id, ...(nome === original ? {} : { original }) };
}

/** As pastas de sempre, e as do Flatpak e do Snap, que nem toda sessão declara. */
const pastasDoLinux = (): string[] => [
  process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean),
  join(homedir(), '.local/share/flatpak/exports/share'), '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop',
].map((p) => join(p, 'applications'));

export async function noLinux(pastas = pastasDoLinux()): Promise<Programa[]> {
  const arquivos = semRepetir((await Promise.all(pastas.map(async (p) => (await ler(p)).filter((n) => n.endsWith('.desktop')).map((n) => join(p, n))))).flat(), (c) => basename(c));
  const lidos = await Promise.all(arquivos.map(async (c) => lerDesktop(await readFile(c, 'utf8').catch(() => ''), c)));
  return semRepetir(lidos.filter((p) => p !== null), (p) => p.nome);
}

/** Fica o primeiro: a pasta da pessoa vale mais do que a do sistema. */
function semRepetir<T>(lista: T[], chave: (x: T) => string): T[] {
  const vistos = new Set<string>();
  return lista.filter((x) => !vistos.has(chave(x)) && vistos.add(chave(x)));
}

export const instalados = (): Promise<Programa[]> => (process.platform === 'win32' ? noWindows() : process.platform === 'darwin' ? noMac() : noLinux());

const VALE_MS = 5 * 60_000;
/** Na primeira vez, o PowerShell pode levar segundos. Quem pediu "abre o YouTube" não espera mais que isto. */
const ESPERA_MS = 3000;

/** A lista fica guardada e se renova por trás: ler o menu Iniciar leva de um a vários segundos, e abrir um programa não pode esperar. */
export class ListaDeProgramas {
  private lista: Programa[] | null = null;
  private quando = 0;
  private lendo: Promise<Programa[]> | null = null;
  constructor(private readonly ler: () => Promise<Programa[]> = instalados, private readonly esperaMs = ESPERA_MS) {}

  private reler(): Promise<Programa[]> {
    return this.lendo ??= this.ler().then((l) => { this.lista = l; this.quando = Date.now(); return l; }).finally(() => { this.lendo = null; });
  }
  aquecer(): void { if (Date.now() - this.quando > VALE_MS) void this.reler().catch(() => undefined); }

  /** Procura no que já sei. Se não está lá, pode ter sido instalado agora: leio de novo e procuro outra vez. */
  async procurar<T>(achar: (lista: Programa[]) => T): Promise<T> {
    const tinha = this.lista;
    if (!tinha) return achar(await this.reler());
    try { const r = achar(tinha); this.aquecer(); return r; } catch { return achar(await this.reler()); }
  }

  /** Nulo também quando a lista ainda não chegou: quem chama tem outro caminho. */
  async seJaSei(serve: (p: Programa) => boolean): Promise<Programa | null> {
    if (this.lista) this.aquecer();
    const lista = this.lista ?? await Promise.race([this.reler().catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), this.esperaMs).unref?.())]);
    return lista?.find(serve) ?? null;
  }
}
