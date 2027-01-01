import { readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { normalizar } from '../nucleo/texto';
import { EH_MUSICA, MAX_MUSICA_BYTES } from '../nucleo/trilha';
import type { Acesso, Lugares } from './lugares';

/** As músicas que a pessoa tem no computador, para tocar atrás de uma narração. */
export interface MusicaDoPc { caminho: string; nome: string }
/** O que o Menoli gravou falando não é música. */
const FALADO = /^Narração \d{4}-\d{2}-\d{2} /, DELE = /^Música \d{4}-\d{2}-\d{2} .*\.wav$/;
/** Uma coleção enorme não pode segurar a tela. */
const MAX_OLHADOS = 4000, MAX_FUNDO = 4, NO_MENU = 60;

export class MusicasDoPc {
  constructor(private readonly lugares: Lugares) {}

  private async todas(acesso: Acesso): Promise<MusicaDoPc[]> {
    const r: MusicaDoPc[] = [];
    let olhados = 0;
    const descer = async (pasta: string, niveis: number): Promise<void> => {
      if (this.lugares.fechado(pasta)) return;
      const itens = await readdir(pasta, { withFileTypes: true }).catch(() => []);
      for (const i of itens) {
        if (++olhados > MAX_OLHADOS) return;
        const nome = i.name.normalize('NFC');
        if (nome.startsWith('.')) continue;
        if (i.isDirectory()) { if (niveis > 1) await descer(join(pasta, i.name), niveis - 1); } else if (i.isFile() && EH_MUSICA.test(nome) && !FALADO.test(nome)) r.push({ caminho: join(pasta, i.name), nome });
      }
    };
    const casa = new Map((await this.lugares.deCostume()).map((l) => [l.nome, l.caminho]));
    for (const [nome, niveis] of [['Músicas', MAX_FUNDO], ['Downloads', 2], ['Área de Trabalho', 1]] as const) { const p = casa.get(nome); if (p) await descer(p, niveis); }
    // Só entra o que ele já pode abrir.
    const podem = await Promise.all(r.map(async (m) => (acesso.acessoArquivos === 'pc' ? !this.lugares.fechado(m.caminho) : this.lugares.conferir(m.caminho, acesso).then(() => true, () => false))));
    return r.filter((_, i) => podem[i]);
  }

  /** Da mais nova para a mais antiga. */
  async listar(acesso: Acesso): Promise<MusicaDoPc[]> {
    const todas = await this.todas(acesso), quando = await Promise.all(todas.map((m) => stat(m.caminho).then((s) => (s.size && s.size <= MAX_MUSICA_BYTES ? s.mtimeMs : 0), () => 0)));
    return todas.map((m, i) => ({ m, quando: quando[i]! })).filter((x) => x.quando).sort((a, b) => b.quando - a.quando).slice(0, NO_MENU).map((x) => x.m);
  }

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
