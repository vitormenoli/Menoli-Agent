import { stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { normalizar } from '../nucleo/texto';
import { EH_MUSICA, MAX_MUSICA_BYTES } from '../nucleo/trilha';
import type { Acesso, Lugares } from './lugares';
import { doMaisNovo, passear, type Achado } from './passear';

/** As músicas que a pessoa tem no computador, para tocar atrás de uma narração. */
export type MusicaDoPc = Achado;
/** O que o Menoli gravou falando não é música. */
const FALADO = /^Narração \d{4}-\d{2}-\d{2} /, DELE = /^Música \d{4}-\d{2}-\d{2} .*\.wav$/;
const NO_MENU = 60;

export class MusicasDoPc {
  constructor(private readonly lugares: Lugares) {}

  private readonly todas = (acesso: Acesso): Promise<MusicaDoPc[]> => passear(this.lugares, acesso, [['Músicas', 4], ['Downloads', 2], ['Área de Trabalho', 1]], (nome) => EH_MUSICA.test(nome) && !FALADO.test(nome));

  /** Da mais nova para a mais antiga. */
  async listar(acesso: Acesso): Promise<MusicaDoPc[]> { return doMaisNovo(await this.todas(acesso), NO_MENU, MAX_MUSICA_BYTES); }

  /** "chuva.mp3", "chuva", um caminho inteiro. Vazio: a última que o Menoli criou. */
  async achar(qual: string, acesso: Acesso): Promise<MusicaDoPc> {
    if (!qual) {
      const dele = (await this.listar(acesso)).find((m) => DELE.test(m.nome));
      if (!dele) throw new ErroFerramenta('Ainda não criei nenhuma música. Peça uma, ou diga o nome de um arquivo seu.');
      return dele;
    }
    const comFim = extname(qual) !== '' && !/\s/.test(extname(qual));
    if (comFim && !EH_MUSICA.test(qual)) throw new ErroFerramenta('Para tocar atrás da voz eu uso um arquivo de som, como MP3 ou WAV.');
    if (/[\\/]/.test(qual) || comFim) {
      const r = await this.lugares.conferir(qual, acesso).catch((e: unknown) => { if (/[\\/]/.test(qual)) throw e; return null; });
      if (r?.existe && EH_MUSICA.test(r.caminho)) return this.cabe({ caminho: r.caminho, nome: basename(r.caminho) });
      if (/[\\/]/.test(qual)) throw new ErroFerramenta('Não achei essa música.');
    }
    const limpo = (t: string): string => normalizar(t.replace(EH_MUSICA, '')).replace(/[^a-z0-9]+/g, ' ').trim(), quer = limpo(qual), palavras = quer.split(' ').filter(Boolean);
    const todas = (await this.todas(acesso)).map((m) => ({ m, n: limpo(m.nome) }));
    const achadas = [todas.filter((x) => x.n === quer), todas.filter((x) => x.n.startsWith(quer)), todas.filter((x) => palavras.length > 0 && palavras.every((p) => ` ${x.n} `.includes(` ${p} `)))].find((l) => l.length) ?? [];
    if (!achadas.length) throw new ErroFerramenta(acesso.acessoArquivos === 'pc' ? `Não achei a música "${qual}" em Músicas, em Downloads nem na Área de Trabalho. Diga o caminho dela.` : `Não achei a música "${qual}" nas pastas liberadas. Se ela estiver em outra pasta, escolha no Estúdio, em Música de fundo, ou libere a pasta.`);
    if (new Set(achadas.map((x) => x.n)).size > 1) throw new ErroFerramenta(`Achei mais de uma música com esse nome: ${achadas.slice(0, 5).map((x) => x.m.nome).join('; ')}. Diga qual.`);
    return this.cabe(achadas[0]!.m);
  }

  private async cabe(m: MusicaDoPc): Promise<MusicaDoPc> {
    const s = await stat(m.caminho).catch(() => null);
    if (!s?.size) throw new ErroFerramenta('Essa música está vazia.');
    if (s.size > MAX_MUSICA_BYTES) throw new ErroFerramenta(`Essa música passa de ${MAX_MUSICA_BYTES / 1024 / 1024} MB. Use um MP3.`);
    return m;
  }
}
