/** O que os catálogos do Estúdio dividem: como um modelo é descrito e de onde ele vem. */
export type ModeloDeImagemId = 'sd15' | 'sdxl' | 'klein4' | 'zimage' | 'flux3' | 'qwen21';
export type ModeloDeVideoId = 'wan13' | 'fast5' | 'wan14' | 'ltx23';
export type ModeloDeSomId = 'sfx3' | 'moss2' | 'musica3p' | 'musica3m' | 'acestep' | 'acemusic';
/** O último aumenta uma imagem pronta. Não cria nada, então fica fora da lista dos que criam. */
export type ModeloDoEstudioId = ModeloDeImagemId | ModeloDeVideoId | ModeloDeSomId | 'aumentar';
/** Nem tudo tem modelo próprio: quem narra são as vozes do aplicativo, e os cortes de um vídeo começam pela escuta dele. */
export type QuemFaz = ModeloDoEstudioId | 'vozes' | 'escuta' | 'conversor';

/** O que dá para fazer com o que sai dele, pela licença. */
export type UsoDaLicenca = 'livre' | 'limite' | 'pessoal';
export type Papel = 'inteiro' | 'difusao' | 'difusao_alta' | 'texto' | 'umt5' | 'ligacao' | 'vae' | 'vae_som' | 'visao' | 'extra' | 'aumentar';
export interface ArquivoDeModelo { papel: Papel; /** Dentro da pasta de modelos. */ nome: string; url: string; bytes: number; sha256: string }

export interface ModeloDoEstudio {
  id: ModeloDoEstudioId;
  nome: string;
  dica: string;
  licenca: string;
  /** Onde a licença está escrita. */
  link: string;
  uso: UsoDaLicenca;
  /** Quanto a pessoa ou a empresa pode ganhar por ano, em milhões de dólares, quando o uso tem limite. */
  tetoMi?: number;
  /** A licença pede para contar, ao publicar, que foi feito por IA. */
  contarQueEhIa?: true;
  /** A licença pede para mostrar este nome onde o modelo é usado. */
  credito?: { texto: string; link: string };
  /** Memória da placa de vídeo para rodar sem ficar trocando pedaço com a memória comum. */
  placaMb: number;
  arquivos: readonly ArquivoDeModelo[];
}

export const HF = 'https://huggingface.co';
/** O endereço leva a versão exata: quem publicou pode trocar o arquivo, e o que foi conferido continua igual. */
export const hf = (papel: Papel, repo: string, versao: string, caminho: string, bytes: number, sha256: string, nome = caminho.slice(caminho.lastIndexOf('/') + 1)): ArquivoDeModelo => ({ papel, nome, url: `${HF}/${repo}/resolve/${versao}/${caminho}`, bytes, sha256 });

export type Forma = 'quadrada' | 'deitada' | 'em_pe';

const tetoDito = (mi: number): string => (mi < 1 ? `${mi * 1000} mil` : mi === 1 ? '1 milhão' : `${mi} milhões`);
/** O que a licença deixa fazer. */
export const usoDito = (m: ModeloDoEstudio): string => ({
  livre: 'Pode usar em trabalho e vender o que criar.',
  limite: `Pode usar o que criar em trabalho se você ou a sua empresa ganham menos de US$ ${tetoDito(m.tetoMi ?? 5)} por ano.`,
  pessoal: 'Só para estudo e teste. Para usar em trabalho, precisa de outra licença de quem fez.',
})[m.uso] + (m.contarQueEhIa ? ' Ao publicar, avise que foi feito por IA: a licença pede.' : '');
