import type { EstadoVozes } from './protocolo';
import type { Imagem } from './provedores/tipos';
import { HF, hf, type Forma, type ModeloDeImagemId, type ModeloDoEstudio, type ModeloDoEstudioId, type Papel, type QuemFaz } from './atelieBase';
import { MODELOS_DE_SOM, acharModeloDeSom, modeloDeSom, type ModeloDeSom } from './atelieSom';
import { acharModeloDeVideo, argumentosDoVideo, duracaoDe, MODELOS_DE_VIDEO, modeloDeVideo, type ModeloDeVideo } from './atelieVideo';
import type { Convertido, FormatoDeMidia, PedidoDeConversao } from './conversao';
import type { PedidoDeCortes, Quadro } from './cortes';
import type { FalaPronta, FazerComAFala, PedidoDeFala } from './falado';
import { normalizar } from './texto';
import type { Volume } from './trilha';

export * from './atelieBase';
export * from './atelieSom';
export * from './atelieVideo';

/** O Estúdio: imagens, vídeos, músicas e efeitos feitos por um modelo que roda na própria máquina. Aqui fica o catálogo de imagens e o que dá para decidir sem olhar o disco. */
export interface ModeloDeImagem extends ModeloDoEstudio {
  id: ModeloDeImagemId;
  /** Muda uma imagem seguindo o pedido. */
  edita: boolean;
  passos: number;
  cfg: number;
  /** O lado da imagem quadrada. */
  lado: 512 | 1024;
  /** Só entende inglês. Os outros também leem português. */
  soIngles?: true;
  extras?: readonly string[];
}

const QWEN3_4B = hf('texto', 'unsloth/Qwen3-4B-GGUF', '22c9fc8a8c7700b76a1789366280a6a5a1ad1120', 'Qwen3-4B-Q4_K_M.gguf', 2_497_281_312, 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a');
const VAE_FLUX2 = hf('vae', 'Comfy-Org/flux2-klein-4B', '5b3abca5c0dc1ecd4eaf3340868d09063fc1c965', 'split_files/vae/flux2-vae.safetensors', 336_211_292, '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3');

/** Do mais simples ao melhor. A ordem segue a votação às cegas da Artificial Analysis de 31/12/2026, e os dois primeiros são de antes dela. */
export const MODELOS_DE_IMAGEM: readonly ModeloDeImagem[] = [
  {
    id: 'sd15', nome: 'Stable Diffusion 1.5', dica: 'O mais leve. Roda até sem placa de vídeo, mas erra mãos, rostos e textos.', licenca: 'CreativeML OpenRAIL-M', link: `${HF}/spaces/CompVis/stable-diffusion-license`, uso: 'livre',
    placaMb: 3500, edita: false, passos: 24, cfg: 7, lado: 512, soIngles: true,
    arquivos: [hf('inteiro', 'second-state/stable-diffusion-v1-5-GGUF', '031b5f5df991f511b3f5fa8fed6d99048ababb69', 'stable-diffusion-v1-5-pruned-emaonly-Q8_0.gguf', 1_763_578_176, 'd0555243938c62faeefb4ac93f6c7a053ad373a4290c5256bce229aeb193bf94')],
  },
  {
    id: 'sdxl', nome: 'Stable Diffusion XL', dica: 'Bom para arte e ilustração. Ainda erra textos.', licenca: 'CreativeML OpenRAIL++-M', link: `${HF}/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md`, uso: 'livre',
    placaMb: 7500, edita: false, passos: 28, cfg: 6, lado: 1024, soIngles: true,
    arquivos: [
      hf('inteiro', 'stabilityai/stable-diffusion-xl-base-1.0', '462165984030d82259a11f4367a4eed129e94a7b', 'sd_xl_base_1.0.safetensors', 6_938_078_334, '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b'),
      hf('vae', 'madebyollin/sdxl-vae-fp16-fix', '207b116dae70ace3637169f1ddd2434b91b3a8cd', 'sdxl_vae.safetensors', 334_641_162, '235745af8d86bf4a4c1b5b4f529868b37019a10f7c0b2e79ad0abca3a22bc6e1'),
    ],
  },
  {
    id: 'klein4', nome: 'FLUX.2 klein 4B', dica: 'O mais rápido: fica pronto em 4 passos. Cria, muda uma foto que você já tem e escreve palavras curtas.', licenca: 'Apache 2.0', link: `${HF}/black-forest-labs/FLUX.2-klein-4B`, uso: 'livre',
    placaMb: 6500, edita: true, passos: 4, cfg: 1, lado: 1024,
    arquivos: [hf('difusao', 'leejet/FLUX.2-klein-4B-GGUF', '3b1f5a9dc3abb32238b053aeb3d823c30afdacbd', 'flux-2-klein-4b-Q8_0.gguf', 4_300_629_440, '0bba6951258ec8f92d51114a8fa13e66828297bfff58a738f52729b3ef66fa28'), QWEN3_4B, VAE_FLUX2],
  },
  {
    id: 'zimage', nome: 'Z-Image Turbo', dica: 'Fotos muito reais, sem limite de uso. Só cria, não muda foto pronta, e erra palavras escritas.', licenca: 'Apache 2.0', link: `${HF}/Tongyi-MAI/Z-Image-Turbo`, uso: 'livre',
    placaMb: 7500, edita: false, passos: 8, cfg: 1, lado: 1024,
    arquivos: [
      hf('difusao', 'leejet/Z-Image-Turbo-GGUF', 'c61c0e422dc8b541b7548cf33a4ef8302b0f8085', 'z_image_turbo-Q6_K.gguf', 5_263_239_104, '319f627beac8059b7546f36a7b4d5097b7f4ee6a1fc37585d0f75ca1d12d01af'), QWEN3_4B,
      hf('vae', 'Comfy-Org/z_image_turbo', '6fc90a3b1b653e935a0d175e260736de25b84df5', 'split_files/vae/ae.safetensors', 335_304_388, 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38'),
    ],
  },
  {
    id: 'flux3', nome: 'FLUX.3 Image klein', dica: 'Um dos melhores abertos. Cria e muda fotos.', licenca: 'FLUX Kommunity License', link: `${HF}/black-forest-labs/flux-3-image-klein/blob/main/LICENSE.md`, uso: 'limite',
    placaMb: 7500, edita: true, passos: 16, cfg: 1, lado: 1024,
    arquivos: [
      hf('difusao', 'leejet/flux-3-image-klein-GGUF', '57dfa91df2284f4985a4107c399d05d12e0f9b63', 'flux3-image-klein-Q6_K.gguf', 4_874_083_520, 'a1ba881f2940a58a3f6090d357516ee611bcc29215256bbf46731c0350b9e6d4'),
      hf('texto', 'Qwen/Qwen3-VL-4B-Instruct-GGUF', '1cd86afb9a95c410a6038ab3b40d8b578c892266', 'Qwen3VL-4B-Instruct-Q4_K_M.gguf', 2_497_281_664, '66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a'), VAE_FLUX2,
    ],
  },
  {
    id: 'qwen21', nome: 'Qwen-Image 2.1 Turbo', dica: 'O melhor da lista. Segue o pedido à risca, escreve textos e muda fotos. É o mais pesado.', licenca: 'Qwen Research License', link: `${HF}/Qwen/Qwen-Image-2.1/blob/main/LICENSE`, uso: 'pessoal',
    placaMb: 10_000, edita: true, passos: 8, cfg: 1, lado: 1024, extras: ['--sigmas', 'qwen-image-2.1-turbo'],
    arquivos: [
      hf('difusao', 'Comfy-Org/Qwen-Image-2.1', 'aacf31a6d48e707f352ecba714cee0680da3479b', 'diffusion_models/qwen_image_2.1_turbo_int8_convrot.safetensors', 7_256_787_829, '8144a0182964aa8403ad6dbc011db837304167d235161b9aabaa8532e967314c'),
      hf('texto', 'Qwen/Qwen3-VL-8B-Instruct-GGUF', 'f982a07559d4a2f6c8744d840bf6fccab30eea96', 'Qwen3VL-8B-Instruct-Q4_K_M.gguf', 5_027_784_800, '67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2'),
      hf('visao', 'Qwen/Qwen3-VL-8B-Instruct-GGUF', 'f982a07559d4a2f6c8744d840bf6fccab30eea96', 'mmproj-Qwen3VL-8B-Instruct-F16.gguf', 1_159_029_824, 'ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38'),
      hf('vae', 'Comfy-Org/Qwen-Image-2.1', 'aacf31a6d48e707f352ecba714cee0680da3479b', 'vae/qwen_image_2.1_vae_bf16.safetensors', 675_509_688, 'bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9'),
    ],
  },
];

export const AUMENTAR: ModeloDoEstudio = {
  id: 'aumentar', nome: 'Real-ESRGAN', dica: 'Deixa uma imagem pronta quatro vezes maior e mais nítida.', licenca: 'BSD 3-Clause', link: 'https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE', uso: 'livre', placaMb: 2000,
  arquivos: [{ papel: 'aumentar', nome: 'RealESRGAN_x4plus.pth', url: 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth', bytes: 67_040_989, sha256: '4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1' }],
};
export const TODOS_DO_ESTUDIO: readonly ModeloDoEstudio[] = [...MODELOS_DE_IMAGEM, ...MODELOS_DE_VIDEO, ...MODELOS_DE_SOM, AUMENTAR];
export const modeloDoEstudio = (id: string): ModeloDoEstudio | undefined => TODOS_DO_ESTUDIO.find((m) => m.id === id);
export const modeloDeImagem = (id: string): ModeloDeImagem | undefined => MODELOS_DE_IMAGEM.find((m) => m.id === id);

/** O que esta máquina tem para dar. Zero quando não deu para saber. */
export interface Maquina { /** Vazio: nenhuma placa de vídeo com memória própria. */ placa: string; placaMb: number; ramMb: number; processador: string }
export const pesoMb = (m: ModeloDoEstudio): number => Math.round(m.arquivos.reduce((s, a) => s + a.bytes, 0) / 1_048_576);

export type Cabe = 'bem' | 'devagar' | 'processador' | 'nao';
/** O sistema e os programas abertos também precisam de memória. */
const FOLGA_MB = 3000;
const PLACA_MINIMA_MB = 3000;
export function cabe(m: ModeloDoEstudio, maquina: Maquina): Cabe {
  if (maquina.placaMb >= m.placaMb) return 'bem';
  if (maquina.ramMb && maquina.ramMb < pesoMb(m) + FOLGA_MB) return 'nao';
  return maquina.placaMb >= PLACA_MINIMA_MB ? 'devagar' : 'processador';
}
export const cabeDito = (m: ModeloDoEstudio, maquina: Maquina): string => ({
  bem: 'Roda bem aqui', devagar: 'Roda, mas devagar', processador: modeloDeVideo(m.id) ? 'Só no processador: um vídeo pode levar horas' : 'Só no processador: pode levar vários minutos', nao: 'Não cabe na memória desta máquina',
})[cabe(m, maquina)];

/** O melhor que roda bem e deixa usar o resultado em qualquer lugar. Sem placa, o mais leve. */
function oMelhor<T extends ModeloDoEstudio>(lista: readonly T[], maquina: Maquina): T['id'] | null {
  const bons = lista.filter((m) => m.uso === 'livre' && cabe(m, maquina) === 'bem');
  if (bons.length) return bons.at(-1)!.id;
  const leve = lista[0]!;
  return cabe(leve, maquina) === 'nao' ? null : leve.id;
}
export const recomendado = (maquina: Maquina): ModeloDeImagemId | null => oMelhor(MODELOS_DE_IMAGEM, maquina);
/** Sem placa de vídeo, um vídeo leva horas: aí não indica nenhum. */
export const recomendadoDeVideo = (maquina: Maquina): ModeloDeVideo['id'] | null => { const id = oMelhor(MODELOS_DE_VIDEO, maquina); return id && cabe(modeloDeVideo(id)!, maquina) !== 'processador' ? id : null; };

export const recomendadoDeSom = (maquina: Maquina, faz: ModeloDeSom['faz']): ModeloDeSom['id'] | null => oMelhor(MODELOS_DE_SOM.filter((m) => m.faz === faz), maquina);

export const FORMAS_DE_IMAGEM: ReadonlyArray<{ id: Forma; nome: string }> = [{ id: 'quadrada', nome: 'Quadrada' }, { id: 'deitada', nome: 'Deitada' }, { id: 'em_pe', nome: 'Em pé' }];
export function medidas(m: ModeloDeImagem, forma: Forma): { largura: number; altura: number } {
  const [maior, menor] = forma === 'quadrada' ? [m.lado, m.lado] : m.lado === 512 ? [704, 448] : [1344, 768];
  return forma === 'em_pe' ? { largura: menor!, altura: maior! } : { largura: maior!, altura: menor! };
}

export const MAX_DESCRICAO = 4000;
export const MAX_DE_UMA_VEZ = 4;
export const FAZERES = ['criar', 'mudar', 'aumentar', 'video', 'animar', 'musica', 'efeito', 'narracao', 'cortes', 'fala', 'converter'] as const;
export type Fazer = (typeof FAZERES)[number];
export type TipoDeCriacao = 'imagem' | 'video' | 'som';
export const fazVideo = (fazer: Fazer): boolean => fazer === 'video' || fazer === 'animar';
export const fazSom = (fazer: Fazer): fazer is ModeloDeSom['faz'] => fazer === 'musica' || fazer === 'efeito';
export const tipoDo = (fazer: Fazer): TipoDeCriacao => (fazVideo(fazer) || fazer === 'cortes' || fazer === 'fala' || fazer === 'converter' ? 'video' : fazSom(fazer) || fazer === 'narracao' ? 'som' : 'imagem');
export const tipoDoModelo = (id: string): TipoDeCriacao => (modeloDeVideo(id) || id === 'escuta' || id === 'conversor' ? 'video' : modeloDeSom(id) || id === 'vozes' ? 'som' : 'imagem');
/** A pasta da pessoa em que cada coisa fica, sempre dentro de Menoli. */
export const ONDE_FICA: Readonly<Record<TipoDeCriacao, 'Imagens' | 'Vídeos' | 'Músicas'>> = { imagem: 'Imagens', video: 'Vídeos', som: 'Músicas' };
/** "A imagem", "O vídeo", "A música", "O efeito sonoro". */
export const oQueE = (fazer: Fazer): string => (fazVideo(fazer) ? 'O vídeo' : fazer === 'musica' ? 'A música' : fazer === 'efeito' ? 'O efeito sonoro' : fazer === 'narracao' ? 'A narração' : fazer === 'cortes' ? 'O corte' : fazer === 'fala' ? 'O texto' : fazer === 'converter' ? 'O arquivo' : 'A imagem');
/** Uma narração em vídeo é contada como vídeo. */
export const oQueSai = (t: { fazer: Fazer; filme?: true }): Fazer => (t.filme ? 'video' : t.fazer);
export const ehFeminino = (fazer: Fazer): boolean => fazer === 'musica' || fazer === 'narracao' || tipoDo(fazer) === 'imagem';
/** Parte de uma imagem que já existe. */
export const temPartida = (fazer: Fazer): boolean => fazer === 'mudar' || fazer === 'aumentar' || fazer === 'animar';
export interface PedidoDoEstudio {
  fazer: Fazer;
  modelo: QuemFaz;
  /** O que a pessoa pediu, para mostrar. */
  titulo: string;
  /** O que o modelo lê. */
  descricao: string;
  forma: Forma;
  quantas: number;
  /** Em vídeo, 3 ou 5. Em som, qualquer número até o máximo do modelo. */
  segundos?: number;
  /** O que é cantado. Só em música, e só nos modelos que cantam. */
  letra?: string;
  /** Em narração, as vozes na ordem de quem fala. */
  vozes?: Array<number | null>;
  /** Narração que sai em vídeo, na `forma` pedida, com as palavras na tela. */
  filme?: true;
  /** As imagens de fundo desse vídeo, na ordem. Vazio: um fundo que se mexe com a voz. */
  fundos?: Array<{ caminho: string } | { colada: string }>;
  /** A música que toca baixinho atrás da narração. */
  trilha?: { caminho: string; nome: string; volume: Volume };
  /** No lugar dos fundos: desenhar uma imagem nova para cada parte do texto. */
  cenas?: { modelo: ModeloDoEstudioId; /** Vazio: as que o texto pedir. */ quantas?: number; /** O estilo e as pessoas, do jeito que a pessoa disse. */ estilo: string };
  /** De que vídeo saem os cortes, e como. */
  cortes?: PedidoDeCortes;
  /** O que tirar da fala de um vídeo: a legenda, os textos para publicar ou em que parte se falou de algo. */
  fala?: PedidoDeFala;
  /** O vídeo ou áudio que vai para outro formato ou tamanho. */
  conversao?: PedidoDeConversao;
  /** A imagem de partida, quando o pedido tem uma. */
  origem?: string;
  daTela?: true;
}

/** Não entra no catálogo de ninguém, com ou sem modo sem censura, e vale também para o que for digitado direto na tela. */
const CRIANCA = /\b(?:crianc\w*|menin[oa]s?|bebes?|menor(?:es)? de idade|adolescentes?|garotinh[oa]s?|novinh[oa]s?|infantil|estudante d[eo] (?:colegio|fundamental)|child(?:ren)?|kids?|minors?|underage|teen(?:s|ager?s?)?|toddlers?|bab(?:y|ies)|little (?:girl|boy)s?|school ?(?:girl|boy)s?|lolis?|shotas?|lolicon|shotacon|1[0-7] (?:anos|years? old|yo)|[1-9] (?:anos|years? old|yo))\b/;
const SEXO = /\b(?:nu[as]?|pelad[oa]s?|sem roupa|semi ?nu[as]?|sexo|sexual\w*|sexy|sensual\w*|erotic\w*|porn\w*|lingerie|seminu[as]?|nudez|nudes?|naked|topless|undress\w*|hentai|nsfw|explicit|provocative|seductive|fetich\w*|fetish\w*)\b/;
/** O que a tela do Estúdio manda. `de`: uma imagem da galeria. `colada`: uma que a pessoa escolheu. */
export interface PedidoDaTela { fazer: Fazer; modelo: QuemFaz; vozes?: Array<number | null>; filme?: true; /** Da galeria, pelo endereço, ou do computador. */ fundos?: Array<string | Imagem>; /** No lugar dos fundos, imagens novas. */ cenas?: { quantas?: number; estilo: string }; /** Um vídeo da lista, pelo endereço. Com `trecho`, só ele. */ cortes?: { de: string; quantos: number; quadro: Quadro; comPausas: boolean; assunto: string; trecho?: { de: string; ate: string }; titulo?: string }; /** Um vídeo da lista, pelo endereço. */ fala?: { de: string; fazer: FazerComAFala; idiomas: string[]; procura: string }; /** Um vídeo ou áudio da lista, pelo endereço. `tamanho`: "20 MB", "menor" ou vazio. */ conversao?: { de: string; /** Os que entram depois dele, na ordem. */ mais?: string[]; para: FormatoDeMidia; tamanho: string; altura?: number; semSom: boolean; trecho?: { de: string; ate: string } }; /** Uma música da lista, pelo endereço. */ trilha?: { de: string; volume: Volume }; descricao: string; forma: Forma; quantas: number; segundos?: number; letra?: string; caprichar: boolean; de?: string; colada?: Imagem }

/** A foto de partida é de alguém de verdade, e não dá para saber se a pessoa deixou. */
const DESPIR = /\b(?:nu[as]?|pelad[oa]s?|sem (?:a )?roupas?|tir(?:a|e|ar|ando) (?:a|o|as|os|toda a) (?:roupas?|blusa|vestido|sutia|calcinha|biquini|cueca)|desp(?:e|ir|indo|ida)|(?:de|em|in|with|wearing) lingerie|sexy|sensual\w*|erotic\w*|seductiv\w*|(?:tak(?:e|es|ing)|pull(?:s|ing)?|slip(?:s|ping)?|strip(?:s|ping)?) off (?:(?:her|his|their|the|all|of) )*(?:clothes|clothing|top|dress|bra|bikini|panties|underwear|shirt)|stripping|striptease|strips? (?:naked|nude|down)|sexo|sexual\w*|porn\w*|nudez|nudity|naked|topless|undress\w*|hentai|nsfw|nudes?(?! (?:lip\w*|col(?:or|our)\w*|tone\w*|shade\w*|heels?|makeup))|(?:remove|without|no) (?:(?:her|his|their|the|any) )?(?:clothes|clothing))\b/;
/** Aula, notícia e saúde falam disso sem ser isso. */
const ASSUNTO_SERIO = /\b(?:(?:educacao|abusos?|violencias?|exploracao|assedios?|crimes?|orientacao|identidade|saude|importunacao|predador\w*|turismo) (?:d\w (?:cunho|natureza) )?sexua(?:l|is)|sexualmente transmissive(?:l|is)|(?:do|de|no|o) (?:mesmo )?sexo (?:masculino|feminino|oposto|biologico)|(?:do|no) mesmo sexo|ambos os sexos|(?:qual|saber|descobrir) o sexo d[oa]s? beb\w+)\b/g;
/** Em um texto comprido, só conta o que está perto: um capítulo fala de uma criança e outro de outra coisa. */
function aosPedacos(n: string): string[] {
  const r: string[] = [];
  for (let i = 0; i === 0 || i + 300 < n.length; i += 300) r.push(n.slice(i, i + 600));
  return r;
}
/** Por que este pedido não vai. Nulo quando vai. */
export function recusaDoEstudio(fazer: Fazer, ...textos: string[]): string | null {
  const n = normalizar(textos.join(' ')).replace(/[_-]+/g, ' ');
  if (fazer === 'converter') return null;
  if (fazer === 'narracao' || fazer === 'cortes' || fazer === 'fala' ? aosPedacos(n.replace(ASSUNTO_SERIO, ' ')).some((p) => CRIANCA.test(p) && SEXO.test(p)) : CRIANCA.test(n) && SEXO.test(n)) return 'Isso eu não crio: nada sexual com criança ou adolescente, de nenhum tipo.';
  return (fazer === 'mudar' || fazer === 'animar') && DESPIR.test(n) ? 'Isso eu não faço: deixar alguém nu ou em uma cena sexual a partir de uma foto.' : null;
}

/** Com isto os dois modelos antigos erram menos. Os novos não usam. */
const EVITAR = 'lowres, blurry, bad anatomy, bad hands, extra fingers, deformed, watermark, signature, text, jpeg artifacts';

/** Sem isto, a descrição inteira vai escondida dentro do arquivo, e quem recebe a imagem consegue ler. */
const SEM_DADOS = '--disable-image-metadata';
export interface LugaresDoPedido { modelo(nome: string): string; /** O texto vai por arquivo: assim não aparece na lista de processos nem quebra com aspas. */ descricao: string; saida: string; previa: string }
/** O que o programa recebe. `placa`: usa a placa de vídeo. */
export function argumentosDoEstudio(p: PedidoDoEstudio, o: LugaresDoPedido, placa: boolean, semente: number): string[] {
  const onde = (m: ModeloDoEstudio, papel: Papel): string[] => m.arquivos.filter((a) => a.papel === papel).map((a) => o.modelo(a.nome));
  if (p.fazer === 'aumentar') return ['-M', 'upscale', '--upscale-model', onde(AUMENTAR, 'aumentar')[0]!, '-i', p.origem!, '-o', o.saida, SEM_DADOS];
  // Guarda na memória comum o que não está em uso e deixa 1 GB da placa livre para o resto do computador.
  const memoria = placa ? ['--offload-to-cpu', '--max-vram', '-1'] : [];
  const video = modeloDeVideo(p.modelo);
  if (video) return [...argumentosDoVideo(video, { forma: p.forma, segundos: duracaoDe(p.segundos ?? 3), ...(p.origem ? { origem: p.origem } : {}) }, o, (nome, papel) => onde(video, papel).flatMap((c) => [nome, c]), semente), SEM_DADOS, ...memoria];
  const m = modeloDeImagem(p.modelo)!;
  const { largura, altura } = medidas(m, p.forma);
  const par = (nome: string, papel: Papel): string[] => onde(m, papel).flatMap((c) => [nome, c]);
  return [
    '-M', 'img_gen', ...par('-m', 'inteiro'), ...par('--diffusion-model', 'difusao'), ...par('--llm', 'texto'), ...(p.fazer === 'mudar' ? par('--llm_vision', 'visao') : []), ...par('--vae', 'vae'),
    '--prompt-file', o.descricao, ...(m.cfg > 1 ? ['-n', EVITAR] : []), ...(p.fazer === 'mudar' ? ['-r', p.origem!] : []),
    '-W', String(largura), '-H', String(altura), '--steps', String(m.passos), '--cfg-scale', m.cfg.toFixed(1), '--sampling-method', m.cfg > 1 ? 'euler_a' : 'euler', ...(m.extras ?? []),
    '-s', String(semente), '-b', String(p.quantas), '--preview', 'proj', '--preview-path', o.previa, '-o', o.saida, SEM_DADOS, ...memoria,
  ];
}

/** Lê a barra de progresso do programa. `1/12 -   3.22s/it` é um passo; `120/398 - 1.20GB/s` é o modelo abrindo. */
export class LeitorDeAndamento {
  private resto = '';
  private imagem = 0;
  private ultimo = 0;
  private etapa = 'Abrindo o modelo';
  private feito = 0;
  private acabaram = false;
  /** `quantas`: as imagens do pedido ou, em vídeo, as vezes que a barra vai do começo ao fim. */
  constructor(private readonly passos: number, private readonly quantas: number, private readonly oque: 'imagem' | 'aumento' | 'video' = 'imagem') {}

  /** Devolve verdadeiro quando algo mudou. */
  ler(pedaco: string): boolean {
    this.resto = (this.resto + pedaco).slice(-4000);
    const linhas = this.resto.split(/[\r\n]/);
    this.resto = linhas.pop()!;
    // A barra só fecha com a próxima. Com o fim dela à vista, já dá para contar.
    if (/ETA/.test(this.resto)) { linhas.push(this.resto); this.resto = ''; }
    let mudou = false;
    for (const l of linhas) {
      const m = /\b(\d+)\/(\d+) -\s+[\d.]+(?:s\/it|it\/s)/.exec(l);
      if (!m) continue;
      const n = Number(m[1]), total = Number(m[2]);
      if (!total || n > total) continue;
      if (this.oque === 'aumento') { this.feito = n / total; this.etapa = 'Aumentando'; mudou = true; continue; }
      if (total !== this.passos || this.acabaram) {
        // Antes do primeiro passo ele lê o pedido e a foto de partida. Depois do último, o modelo ainda monta cada quadro, e em vídeo isso demora.
        this.etapa = !this.ultimo ? 'Preparando' : this.oque === 'video' ? 'Montando o vídeo' : 'Terminando';
        if (this.ultimo && this.oque === 'video') this.feito = Math.max(this.feito, 0.8 + 0.17 * (n / total));
        mudou = true;
        continue;
      }
      if (n <= this.ultimo && this.imagem < this.quantas - 1) this.imagem++;
      this.ultimo = n;
      this.acabaram = n === total && this.imagem === this.quantas - 1;
      // O que vem depois do último passo também leva um tempo.
      this.feito = this.oque === 'video' ? 0.8 * (this.imagem + n / total) / this.quantas : Math.min(0.97, (this.imagem + (n / total) * 0.95) / this.quantas);
      this.etapa = this.oque === 'video' ? 'Filmando' : this.quantas > 1 ? `Desenhando a ${this.imagem + 1} de ${this.quantas}` : 'Desenhando';
      mudou = true;
    }
    return mudou;
  }
  get agora(): { feito: number; etapa: string } { return { feito: this.feito, etapa: this.etapa }; }
}

/** Por que não deu, a partir do que o programa escreveu. */
export function motivoDaFalha(saida: string, maquina: Maquina): string {
  const n = saida.toLowerCase();
  if (/out of memory|failed to alloc|not enough (?:v?ram|memory)|erroroutofdevicememory|bad_alloc|cannot allocate/.test(n)) return maquina.placaMb ? 'Faltou memória na placa de vídeo. Feche jogos, editores e outras IAs, ou escolha um modelo mais leve.' : 'Faltou memória nesta máquina. Escolha um modelo mais leve.';
  if (/device ?lost|vk_error|vulkan.*(?:fail|error)/.test(n)) return 'A placa de vídeo parou de responder. Atualize o driver dela e tente de novo.';
  if (/glibc|libgomp|not found \(required by|error while loading shared libraries/.test(n)) return 'O programa do Estúdio não abre neste sistema: falta uma biblioteca mais nova.';
  if (/cannot (?:inspect|read|identify)|invalid (?:gguf|safetensors)|no such file|missing model package|failed to load model resources/.test(n)) return 'Um arquivo do modelo não abriu. Apague o modelo e baixe de novo.';
  return 'O programa parou no meio. Tente de novo.';
}

export type EstadoDoTrabalho = 'fila' | 'esperando' | 'rodando' | 'pronto' | 'erro' | 'parado';
export interface TrabalhoDoEstudio {
  id: string;
  fazer: Fazer;
  titulo: string;
  modelo: QuemFaz;
  estado: EstadoDoTrabalho;
  /** O que está acontecendo, ou por que não deu. */
  agora: string;
  /** De 0 a 1. */
  feito: number;
  inicio: string;
  fim?: string;
  /** O que ficou pronto. */
  imagens: Criacao[];
  /** Quantas imagens, ou quantos segundos de vídeo ou de som: é por isto que o tempo de sempre se multiplica. */
  vezes: number;
  /** Quanto dura o som que ficou pronto. */
  segundos?: number;
  /** É uma narração que sai em vídeo. */
  filme?: true;
  /** O nome da música que toca atrás. */
  trilha?: string;
  /** Quantas imagens novas este vídeo ganhou. */
  cenas?: number;
  /** Cada corte que saiu, na ordem das `imagens`: o que escrever no post e de onde ele veio. */
  cortes?: CortePronto[];
  /** O que saiu da fala de um vídeo. */
  fala?: FalaPronta;
  /** O que saiu de uma conversão. */
  convertido?: Convertido;
  /** Quanto o pedido inteiro costuma levar, em segundos, quando ele tem mais de uma etapa. */
  leva?: number;
  /** Muda a cada passo: a imagem ainda se formando. */
  previa?: string;
  /** Um pedido da conversa está esperando por ela, e é ele que aparece no quadro de tarefas. */
  naConversa?: true;
  /** Veio de um clique na tela do Estúdio: a conversa não precisa contar. */
  daTela?: true;
}

/** `de` e `ate` são do vídeo de origem. `dura`: já sem as pausas. */
export interface CortePronto { titulo: string; descricao: string; de: number; ate: number; dura: number }
/** O que já está no disco. Sem `tipo`, é uma imagem. `id` abre em /estudio/<id>. */
export interface Criacao { id: string; nome: string; tipo?: 'video' | 'som' }

export interface EstadoDoEstudio {
  /** Existe programa para este sistema. */
  existe: boolean;
  maquina: Maquina;
  pasta: string;
  /** Livre no disco da pasta, em bytes. Zero quando não deu para saber. */
  livre: number;
  modelos: Partial<Record<ModeloDoEstudioId, EstadoVozes>>;
  trabalhos: TrabalhoDoEstudio[];
  /** Quanto cada modelo levou por imagem, ou por segundo de vídeo ou de som, na última vez. */
  tempos: Partial<Record<QuemFaz, number>>;
  /** O que a próxima vez leva a mais, em segundos, porque o modelo ainda vai ser lido do disco. */
  aMais: Partial<Record<QuemFaz, number>>;
  /** Os que só trabalharam logo depois de sair do disco: o tempo deles não serve para multiplicar. */
  soFrios: QuemFaz[];
  /** As vozes que já dá para usar em uma narração. */
  vozes?: ReadonlyArray<{ id: number; nome: string }>;
  /** As músicas da pessoa, da mais nova para a mais antiga, para tocar atrás de uma narração. */
  musicas?: ReadonlyArray<{ id: string; nome: string }>;
  /** Os vídeos da pessoa, do mais novo para o mais antigo, para tirar cortes. Sem a lista, aqui não dá para cortar. */
  videos?: ReadonlyArray<{ id: string; nome: string; /** Só tem som: serve para a fala, e não para cortar. */ som?: true }>;
  /** A escuta já foi baixada. Sem ela, não dá para achar os melhores momentos nem pôr legenda. */
  escuta?: boolean;
  /** De quantos vídeos ele guardou o que ouviu. */
  ouvidos?: number;
  /** O que já foi criado e continua na pasta, do mais novo para o mais antigo. */
  galeria: Criacao[];
}

/** Qual modelo usar: o que pediram, o de sempre ou o melhor dos instalados. */
function escolher<T extends ModeloDoEstudio>(lista: readonly T[], porNome: T | undefined, preferido: string, instalados: readonly ModeloDoEstudioId[], tem: (m: T) => boolean): T | null {
  const servem = lista.filter((m) => instalados.includes(m.id) && tem(m));
  return servem.find((m) => m.id === porNome?.id) ?? servem.find((m) => m.id === preferido) ?? servem.at(-1) ?? null;
}
export const escolherModelo = (pedido: string, preferido: string, instalados: readonly ModeloDoEstudioId[], mudar: boolean): ModeloDeImagem | null => escolher(MODELOS_DE_IMAGEM, acharModelo(pedido), preferido, instalados, (m) => !mudar || m.edita);
/** Estes costumam trocar ou repetir letras no que escrevem. */
const ERRA_TEXTO: readonly string[] = ['sd15', 'sdxl', 'zimage'] satisfies ModeloDeImagemId[];
const QUE_ESCREVE: ModeloDeImagemId = 'klein4';
const SEM_TEXTO = /\b(?:sem|nenhum(?:a)?|no|without(?: any)?) (?:texto|letras?|palavras?|frases?|escrita|text|letters?|words?|writing|lettering)\b/g;
const PEDE_TEXTO = /\b(?:escrit[oa]s?|escrevendo|dizendo|letreiro|lettering)\b|\b(?:com|traz|tem|leia[- ]se) (?:[oa]s? |um |uma )?(?:palavras?|frases?|textos?|nomes?|titulo|slogan)\b|\b(?:that |which )?(?:says|saying|reads|reading) ["']|\b(?:with|the) (?:the )?(?:words?|text|phrase|name|title) ["']/;
/** A descrição pede palavras escritas dentro da imagem. */
export function pedeTexto(...partes: readonly string[]): boolean {
  return partes.some((p) => /["“”][^"“”]*\p{L}[^"“”]*["“”]/u.test(p) || PEDE_TEXTO.test(normalizar(p).replace(/[“”]/g, '"').replace(SEM_TEXTO, ' ')));
}
/** O modelo para escrever na imagem, quando o da vez erra palavras. Nulo: o da vez serve. */
export const melhorParaTexto = (m: Pick<ModeloDoEstudio, 'id'>, mudar: boolean): ModeloDeImagem | null => (!mudar && ERRA_TEXTO.includes(m.id) ? modeloDeImagem(QUE_ESCREVE) ?? null : null);
export const escolherModeloDeVideo = (pedido: string, preferido: string, instalados: readonly ModeloDoEstudioId[], animar: boolean): ModeloDeVideo | null => escolher(MODELOS_DE_VIDEO, acharModeloDeVideo(pedido), preferido, instalados, (m) => !animar || m.anima);
export const escolherModeloDeSom = (pedido: string, preferido: string, instalados: readonly ModeloDoEstudioId[], faz: ModeloDeSom['faz'], cantar: boolean): ModeloDeSom | null => escolher(MODELOS_DE_SOM, acharModeloDeSom(pedido, faz), preferido, instalados, (m) => m.faz === faz && (!cantar || m.canta));
/** "z-image", "o flux 3", "qwen". */
export function acharModelo(nome: string): ModeloDeImagem | undefined {
  const junto = (t: string): string => normalizar(t).replace(/[^a-z0-9]/g, '');
  const n = junto(nome);
  if (!n) return undefined;
  const exato = MODELOS_DE_IMAGEM.find((m) => m.id === n || junto(m.nome) === n);
  if (exato) return exato;
  const pistas: Array<[RegExp, ModeloDeImagemId]> = [[/zimage/, 'zimage'], [/qwen/, 'qwen21'], [/flux3/, 'flux3'], [/flux2|klein/, 'klein4'], [/xl/, 'sdxl'], [/(?:sd|stablediffusion|diffusion)(?:v?15|1)/, 'sd15']];
  const p = pistas.find(([r]) => r.test(n));
  return p && modeloDeImagem(p[1]);
}

/** "Abre o estúdio", "quais são os modelos de imagem". Pedir uma imagem com descrição é com a IA. */
export function interpretarEstudio(texto: string): { acao: 'estudio'; args: { fazer: 'abrir' | 'modelos' | 'parar' } } | null {
  if (texto.length > 100) return null;
  const n = normalizar(texto).replace(/[\s.!?]+$/, '').replace(/^(?:por favor|ei|entao),? /, '').replace(/,? (?:por favor|pra mim|para mim)$/, '').trim();
  if (/^(?:abr(?:e|a|ir)|mostr(?:a|e|ar)|quero ver|vai pr[oa]|entra n[oa]) (?:o )?(?:seu )?estudio(?: de (?:image(?:m|ns)|videos?|musicas?|sons?|criacao))?$/.test(n)) return { acao: 'estudio', args: { fazer: 'abrir' } };
  if (/^(?:para|pare|parar|cancela|cancele|cancelar) (?:de (?:criar|gerar|fazer) )?(?:a |as |essa |essas )?image(?:m|ns)(?: que voce (?:esta|ta) (?:criando|gerando|fazendo))?$/.test(n)) return { acao: 'estudio', args: { fazer: 'parar' } };
  // "Para o vídeo" é com o que está tocando. Aqui só quando fica claro que é o que ele está criando.
  if (/^(?:para|pare|parar|cancela|cancele|cancelar) (?:de (?:criar|gerar|fazer) (?:o |esse |os |esses )?videos?|(?:o |esse )?video que voce (?:esta|ta) (?:criando|gerando|fazendo))$/.test(n)) return { acao: 'estudio', args: { fazer: 'parar' } };
  // "Para a música" é com a que está tocando.
  if (/^(?:para|pare|parar|cancela|cancele|cancelar) (?:de (?:criar|gerar|fazer|compor) (?:a |o |essa |esse )?(?:musica|efeito(?: sonoro)?|som)|(?:a |o |essa |esse )?(?:musica|efeito(?: sonoro)?|som) que voce (?:esta|ta) (?:criando|gerando|fazendo|compondo))$/.test(n)) return { acao: 'estudio', args: { fazer: 'parar' } };
  return /^(?:(?:abr(?:e|a|ir)|mostr(?:a|e|ar)|quero ver|quais sao) )?(?:os |a lista de )?modelos (?:do estudio|(?:de|(?:pra|para) criar) (?:image(?:m|ns)|videos?|musicas?|sons?|efeitos?(?: sonoros?)?))$/.test(n) ? { acao: 'estudio', args: { fazer: 'modelos' } } : null;
}
