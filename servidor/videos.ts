import { extname } from 'node:path';
import { jaDiminuido, jaJunto } from '../nucleo/conversao';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { ehSom, VIDEOS } from '../nucleo/midia';
import { acharMidia } from './acharMidia';
import type { Acesso, Lugares } from './lugares';
import { doMaisNovo, passear, type Achado } from './passear';

const ehVideo = (nome: string): boolean => VIDEOS.includes(extname(nome).toLowerCase());
/** Um corte não é o vídeo de onde se corta, e acabou de sair: sem isto ele seria sempre "o último vídeo". */
const naoEhCorte = (nome: string): boolean => !/^Corte \d{4}-\d{2}-\d{2} /.test(nome);
const NO_MENU = 60;

/** O que o próprio Menoli gravou não é uma gravação da pessoa. */
const naoEhNosso = (nome: string): boolean => !/^(?:Narração|Música|Efeito) \d{4}-\d{2}-\d{2} /.test(nome);

/** Os vídeos e as gravações da pessoa, de onde saem os cortes, as legendas e as notas. */
export class VideosDoPc {
  constructor(private readonly lugares: Lugares) {}

  async listar(acesso: Acesso): Promise<Achado[]> {
    const videos = await passear(this.lugares, acesso, [['Vídeos', 3], ['Downloads', 2], ['Área de Trabalho', 1]], (nome) => ehVideo(nome) && naoEhCorte(nome));
    // O gravador do Windows guarda em Documentos. Em Músicas ficam as músicas, e ninguém quer a letra delas em uma lista de reuniões.
    const sons = await passear(this.lugares, acesso, [['Downloads', 2], ['Área de Trabalho', 1], ['Documentos', 2], ['Vídeos', 2]], (nome) => ehSom(nome) && naoEhNosso(nome));
    return doMaisNovo([...await doMaisNovo(videos, NO_MENU), ...await doMaisNovo(sons, NO_MENU)], 2 * NO_MENU);
  }

  /** O que já foi ouvido continua valendo só para o que ele ainda pode abrir. */
  async pode(caminho: string, acesso: Acesso): Promise<boolean> { return this.lugares.conferir(caminho, acesso).then((r) => r.existe, () => false); }

  /** Os mais novos, na ordem em que foram gravados. O que já saiu de uma junção fica de fora: pedir de novo juntaria tudo em dobro. */
  async ultimos(quantos: number, som: boolean, acesso: Acesso): Promise<string[]> {
    return (await this.listar(acesso)).map((a) => a.caminho).filter((c) => ehSom(c) === som && !jaDiminuido(c) && !jaJunto(c)).slice(0, quantos).reverse();
  }

  /** `som`: também serve um arquivo que só tem som. */
  async achar(dito: string, acesso: Acesso, som = false): Promise<string> {
    const caminho = await acharMidia(this.lugares, dito, acesso, { serve: (nome) => naoEhCorte(nome) && naoEhNosso(nome) && !jaDiminuido(nome), som });
    if (!som && !ehVideo(caminho)) throw new ErroFerramenta('Esse arquivo só tem som, e isto eu faço com um vídeo.');
    return caminho;
  }
}
