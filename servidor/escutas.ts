import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { semOutroAlfabeto } from '../nucleo/ouvidas';
import { gravarSeguro } from './arquivoSeguro';
import type { Escutado, MidiaDoPc } from './midia';

type Ouvir = MidiaDoPc['escutar'];
interface Guardada extends Escutado { caminho: string; tamanho: number; mudou: number }
/** Uma live de quatro horas dá 1 MB. */
const MAX_GUARDADAS = 60, MAX_BYTES = 8e6;

/** Ouvir um vídeo de uma hora leva minutos. O que já foi ouvido fica guardado neste PC, e serve para os cortes, a legenda e para achar em que parte se falou de algo. */
export class Escutas {
  /** `pode`: falso quando a pessoa não quer que nada desta conversa fique guardado. */
  constructor(private readonly o: { pasta: string; pode(): boolean; ouvir: Ouvir }) {}

  private onde(caminho: string): string { return join(this.o.pasta, `${createHash('sha256').update(caminho).digest('hex').slice(0, 32)}.json`); }
  /** Só vale para o mesmo arquivo: se ele mudou, ouve de novo. */
  private async ler(arquivo: string): Promise<Guardada | null> {
    try {
      if ((await stat(arquivo)).size > MAX_BYTES) return null;
      const g = JSON.parse(await readFile(arquivo, 'utf8')) as Guardada, s = await stat(g.caminho);
      const inteira = Array.isArray(g.palavras) && g.palavras.every((p) => Array.isArray(p) && typeof p[0] === 'string' && Number.isFinite(p[1]) && Number.isFinite(p[2])) && [g.dura, g.largura, g.altura].every(Number.isFinite);
      return inteira && s.size === g.tamanho && Math.abs(s.mtimeMs - g.mudou) < 1 ? g : null;
    } catch { return null; }
  }
  async guardada(caminho: string): Promise<Escutado | null> {
    const g = await this.ler(this.onde(caminho));
    return g?.caminho === caminho ? { dura: g.dura, largura: g.largura, altura: g.altura, palavras: g.palavras, semSom: g.semSom } : null;
  }

  readonly ouvir: Ouvir = async (caminho, trecho, sinal, andou) => {
    const inteiro = trecho.de === undefined && trecho.ate === undefined;
    const tem = trecho.soMedir ? null : await this.guardada(caminho);
    if (tem) return inteiro ? tem : { ...tem, palavras: tem.palavras.filter(([, de, ate]) => ate > (trecho.de ?? 0) && de < (trecho.ate || Infinity)) };
    const antes = await stat(caminho).catch(() => null), cru = await this.o.ouvir(caminho, trecho, sinal, andou), r = cru && { ...cru, palavras: semOutroAlfabeto(cru.palavras) };
    if (r && antes && inteiro && !trecho.soMedir && r.palavras.length && this.o.pode()) await this.guardar({ ...r, caminho, tamanho: antes.size, mudou: antes.mtimeMs });
    return r;
  };
  private async guardar(g: Guardada): Promise<void> {
    try {
      mkdirSync(this.o.pasta, { recursive: true });
      gravarSeguro(this.onde(g.caminho), JSON.stringify(g));
      const todas = await this.arquivos();
      for (const velha of todas.slice(MAX_GUARDADAS)) await rm(velha, { force: true });
    } catch (e) { console.error('[escutas]', (e as NodeJS.ErrnoException).code ?? 'erro'); }
  }
  /** Do mais novo para o mais antigo. */
  private async arquivos(): Promise<string[]> {
    const nomes = (await readdir(this.o.pasta).catch(() => [])).filter((n) => /^[0-9a-f]{32}\.json$/.test(n)).map((n) => join(this.o.pasta, n));
    const quando = await Promise.all(nomes.map((n) => stat(n).then((s) => s.mtimeMs, () => 0)));
    return nomes.map((n, i) => ({ n, q: quando[i]! })).sort((a, b) => b.q - a.q).map((x) => x.n);
  }
  /** Tudo o que ele já ouviu e continua no mesmo lugar. Um de cada vez, para não abrir 60 MB de uma vez só. */
  async *todas(): AsyncGenerator<Escutado & { caminho: string }> {
    for (const a of await this.arquivos()) { const g = await this.ler(a); if (g) yield g; }
  }
  async quantas(): Promise<number> { return (await this.arquivos()).length; }
  async esquecer(): Promise<void> { await rm(this.o.pasta, { recursive: true, force: true }); }
}
