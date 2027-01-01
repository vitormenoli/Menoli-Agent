import { extname } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { VIDEOS } from '../nucleo/midia';
import { acharMidia } from './acharMidia';
import type { Acesso, Lugares } from './lugares';
import { doMaisNovo, passear, type Achado } from './passear';

const ehVideo = (nome: string): boolean => VIDEOS.includes(extname(nome).toLowerCase());
/** Um corte não é o vídeo de onde se corta, e acabou de sair: sem isto ele seria sempre "o último vídeo". */
const naoEhCorte = (nome: string): boolean => !/^Corte \d{4}-\d{2}-\d{2} /.test(nome);
const NO_MENU = 60;

/** Os vídeos da pessoa, de onde saem os cortes. */
export class VideosDoPc {
  constructor(private readonly lugares: Lugares) {}

  async listar(acesso: Acesso): Promise<Achado[]> { return doMaisNovo(await passear(this.lugares, acesso, [['Vídeos', 3], ['Downloads', 2], ['Área de Trabalho', 1]], (nome) => ehVideo(nome) && naoEhCorte(nome)), NO_MENU); }

  /** O que já foi ouvido continua valendo só para o que ele ainda pode abrir. */
  async pode(caminho: string, acesso: Acesso): Promise<boolean> { return this.lugares.conferir(caminho, acesso).then((r) => r.existe, () => false); }

  async achar(dito: string, acesso: Acesso): Promise<string> {
    const caminho = await acharMidia(this.lugares, dito, acesso, { serve: naoEhCorte });
    if (!ehVideo(caminho)) throw new ErroFerramenta('Esse arquivo só tem som, e isto eu faço com um vídeo.');
    return caminho;
  }
}
