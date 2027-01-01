import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { escreverCitado, type RecursoAchado } from '../nucleo/conectores/recursos';
import { COMANDOS } from '../nucleo/linhaDeComando';
import { normalizar } from '../nucleo/texto';

const FORA = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target']);
const MAX_VISTOS = 4000;
const MAX_ACHADOS = 40;
const PRAZO_MS = 120;
/** No Windows e no Mac, a maiúscula não muda o arquivo. */
const SEM_CAIXA = process.platform !== 'linux';
const igual = (t: string): string => (SEM_CAIXA ? t.toLowerCase() : t);

export const caminhoDito = (nome: string, pasta: string): string => resolve(pasta, /^~[\\/]/.test(nome) ? join(homedir(), nome.slice(2)) : nome);

const ler = (pasta: string) => { try { return readdirSync(pasta, { withFileTypes: true }); } catch { return []; } };

/** Os que continuam o que já foi escrito, na pasta que já foi escrita. */
function naPasta(termo: string, pasta: string): string[] {
  const corte = Math.max(termo.lastIndexOf('/'), process.platform === 'win32' ? termo.lastIndexOf('\\') : -1) + 1;
  const antes = termo.slice(0, corte), comeco = igual(termo.slice(corte));
  return ler(caminhoDito(antes || '.', pasta))
    .filter((e) => igual(e.name).startsWith(comeco) && (comeco.startsWith('.') || !e.name.startsWith('.')))
    .map((e) => `${antes}${e.name}${e.isDirectory() ? '/' : ''}`).sort((a, b) => a.localeCompare(b));
}

/** Os que têm o termo no nome, em qualquer pasta daqui para baixo. */
function emQualquerLugar(termo: string, pasta: string): string[] {
  const busca = normalizar(termo), achados: string[] = [], fila = [''];
  const fim = Date.now() + PRAZO_MS;
  let vistos = 0;
  while (fila.length && vistos < MAX_VISTOS && achados.length < MAX_ACHADOS && Date.now() < fim) {
    const dentro = fila.shift()!;
    for (const e of ler(join(pasta, dentro))) {
      vistos += 1;
      if (e.name.startsWith('.') || FORA.has(e.name)) continue;
      const nome = `${dentro}${e.name}`;
      if (e.isDirectory()) fila.push(`${nome}/`);
      if (normalizar(e.name).includes(busca)) achados.push(`${nome}${e.isDirectory() ? '/' : ''}`);
    }
  }
  return achados.sort((a, b) => a.length - b.length || a.localeCompare(b));
}

/**
 * O que o Tab faz. Devolve as opções que continuam o que foi escrito, e o pedaço que elas trocam. `mostrar` recebe as que
 * só têm o nome no meio: o terminal apagaria o que a pessoa escreveu para juntar essas.
 */
export function completar(linha: string, pasta: string, doConector: readonly string[], mostrar: (nomes: string[]) => void): [string[], string] {
  const barra = /^\/([\p{L}\p{N}-]*)$/u.exec(linha);
  if (barra) return [[...COMANDOS, ...doConector].map((c) => `/${c} `).filter((c) => c.startsWith(linha.toLowerCase())), linha];
  // O nome pode ter espaço, então vale desde o último @.
  const arroba = /(?:^|[\s(])@([^"@\n]*)$/.exec(linha);
  if (!arroba) return [[], ''];
  const termo = arroba[1]!;
  const certos = naPasta(termo, pasta);
  if (certos.length) return [certos.length === 1 && !certos[0]!.endsWith('/') ? [`${certos[0]} `] : certos, termo];
  if (termo.trim().length < 2 || /[\\/]/.test(termo)) return [[], ''];
  const longe = emQualquerLugar(termo.trim(), pasta);
  if (longe.length === 1) return [[longe[0]!.endsWith('/') ? longe[0]! : `${longe[0]} `], termo];
  if (longe.length) mostrar(longe);
  return [[], ''];
}

/** O mesmo Tab, depois que nenhum arquivo serviu: uma página ou nota de um conector. Com `@[` na frente, só isso. */
export async function completarDoConector(linha: string, procurar: (termo: string) => Promise<RecursoAchado[]>, mostrar: (nomes: string[]) => void): Promise<[string[], string]> {
  const termo = /(?:^|[\s(])@([^"@\]\n]*)$/.exec(linha)?.[1];
  if (termo === undefined || termo.replace('[', '').trim().length < 2) return [[], ''];
  const achados = (await procurar(termo)).map((r) => escreverCitado(r.conector.nome, r.nome).slice(1));
  if (achados.length === 1) return [[`${achados[0]} `], termo];
  if (achados.length) mostrar(achados);
  return [[], ''];
}

