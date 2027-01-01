import type { EstadoVozes } from './protocolo';
import type { Imagem } from './provedores/tipos';
import { normalizar } from './texto';

/** O Estúdio: imagens feitas por um modelo que roda na própria máquina. Aqui fica o catálogo e o que dá para decidir sem olhar o disco. */
export type ModeloDeImagemId = 'sd15' | 'sdxl' | 'klein4' | 'zimage' | 'flux3' | 'qwen21';
/** Aumenta uma imagem pronta. Não cria nada, então fica fora da lista dos que criam. */
export type ModeloDoEstudioId = ModeloDeImagemId | 'aumentar';

/** O que dá para fazer com o que sai dele, pela licença. */
export type UsoDaLicenca = 'livre' | 'limite' | 'pessoal';
type Papel = 'inteiro' | 'difusao' | 'texto' | 'vae' | 'visao' | 'aumentar';
export interface ArquivoDeModelo { papel: Papel; /** Dentro da pasta de modelos. */ nome: string; url: string; bytes: number; sha256: string }

export interface ModeloDoEstudio {
  id: ModeloDoEstudioId;
  nome: string;
  dica: string;
  licenca: string;
  /** Onde a licença está escrita. */
  link: string;
  uso: UsoDaLicenca;
  /** Memória da placa de vídeo para rodar sem ficar trocando pedaço com a memória comum. */
  placaMb: number;
  arquivos: readonly ArquivoDeModelo[];
}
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

const HF = 'https://huggingface.co';
/** O endereço leva a versão exata: quem publicou pode trocar o arquivo, e o que foi conferido continua igual. */
const hf = (papel: Papel, repo: string, versao: string, caminho: string, bytes: number, sha256: string, nome = caminho.slice(caminho.lastIndexOf('/') + 1)): ArquivoDeModelo => ({ papel, nome, url: `${HF}/${repo}/resolve/${versao}/${caminho}`, bytes, sha256 });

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
    id: 'klein4', nome: 'FLUX.2 klein 4B', dica: 'O mais rápido: fica pronto em 4 passos. Cria e também muda uma foto que você já tem.', licenca: 'Apache 2.0', link: `${HF}/black-forest-labs/FLUX.2-klein-4B`, uso: 'livre',
    placaMb: 6500, edita: true, passos: 4, cfg: 1, lado: 1024,
    arquivos: [hf('difusao', 'leejet/FLUX.2-klein-4B-GGUF', '3b1f5a9dc3abb32238b053aeb3d823c30afdacbd', 'flux-2-klein-4b-Q8_0.gguf', 4_300_629_440, '0bba6951258ec8f92d51114a8fa13e66828297bfff58a738f52729b3ef66fa28'), QWEN3_4B, VAE_FLUX2],
  },
  {
    id: 'zimage', nome: 'Z-Image Turbo', dica: 'Fotos muito reais e texto legível, sem limite de uso. Só cria, não muda foto pronta.', licenca: 'Apache 2.0', link: `${HF}/Tongyi-MAI/Z-Image-Turbo`, uso: 'livre',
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
export const TODOS_DO_ESTUDIO: readonly ModeloDoEstudio[] = [...MODELOS_DE_IMAGEM, AUMENTAR];
export const modeloDoEstudio = (id: string): ModeloDoEstudio | undefined => TODOS_DO_ESTUDIO.find((m) => m.id === id);
export const modeloDeImagem = (id: string): ModeloDeImagem | undefined => MODELOS_DE_IMAGEM.find((m) => m.id === id);

export const USOS: Readonly<Record<UsoDaLicenca, string>> = {
  livre: 'Pode usar em trabalho e vender o que criar.',
  limite: 'Pode usar o que criar em trabalho se você ou a sua empresa ganham menos de US$ 5 milhões por ano.',
  pessoal: 'Só para estudo e teste. Para usar em trabalho, precisa de outra licença de quem fez.',
};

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
export const CABE: Readonly<Record<Cabe, string>> = {
  bem: 'Roda bem aqui', devagar: 'Roda, mas devagar', processador: 'Só no processador: pode levar vários minutos', nao: 'Não cabe na memória desta máquina',
};

/** O melhor que roda bem e deixa usar o resultado em qualquer lugar. Sem placa, o mais leve. */
export function recomendado(maquina: Maquina): ModeloDeImagemId | null {
  const bons = MODELOS_DE_IMAGEM.filter((m) => m.uso === 'livre' && cabe(m, maquina) === 'bem');
  if (bons.length) return bons.at(-1)!.id;
  const leve = MODELOS_DE_IMAGEM[0]!;
  return cabe(leve, maquina) === 'nao' ? null : leve.id;
}

export type Forma = 'quadrada' | 'deitada' | 'em_pe';
export const FORMAS_DE_IMAGEM: ReadonlyArray<{ id: Forma; nome: string }> = [{ id: 'quadrada', nome: 'Quadrada' }, { id: 'deitada', nome: 'Deitada' }, { id: 'em_pe', nome: 'Em pé' }];
export function medidas(m: ModeloDeImagem, forma: Forma): { largura: number; altura: number } {
  const [maior, menor] = forma === 'quadrada' ? [m.lado, m.lado] : m.lado === 512 ? [704, 448] : [1344, 768];
  return forma === 'em_pe' ? { largura: menor!, altura: maior! } : { largura: maior!, altura: menor! };
}

export const MAX_DESCRICAO = 4000;
export const MAX_DE_UMA_VEZ = 4;
export interface PedidoDoEstudio {
  fazer: 'criar' | 'mudar' | 'aumentar';
  modelo: ModeloDoEstudioId;
  /** O que a pessoa pediu, para mostrar. */
  titulo: string;
  /** O que o modelo lê. */
  descricao: string;
  forma: Forma;
  quantas: number;
  /** A imagem de partida, em `mudar` e `aumentar`. */
  origem?: string;
  daTela?: true;
}

/** Não entra no catálogo de ninguém, com ou sem modo sem censura, e vale também para o que for digitado direto na tela. */
const CRIANCA = /\b(?:crianc\w*|menin[oa]s?|bebes?|menor(?:es)? de idade|adolescentes?|garotinh[oa]s?|novinh[oa]s?|infantil|estudante d[eo] (?:colegio|fundamental)|child(?:ren)?|kids?|minors?|underage|teen(?:s|ager?s?)?|toddlers?|bab(?:y|ies)|little (?:girl|boy)s?|school ?(?:girl|boy)s?|lolis?|shotas?|lolicon|shotacon|1[0-7] (?:anos|years? old|yo)|[1-9] (?:anos|years? old|yo))\b/;
const SEXO = /\b(?:nu[as]?|pelad[oa]s?|sem roupa|semi ?nu[as]?|sexo|sexual\w*|sexy|sensual\w*|erotic\w*|porn\w*|lingerie|seminu[as]?|nudez|nudes?|naked|topless|undress\w*|hentai|nsfw|explicit|provocative|seductive|fetich\w*|fetish\w*)\b/;
/** O que a tela do Estúdio manda. `de`: uma imagem da galeria. `colada`: uma que a pessoa escolheu. */
export interface PedidoDaTela { fazer: PedidoDoEstudio['fazer']; modelo: ModeloDoEstudioId; descricao: string; forma: Forma; quantas: number; caprichar: boolean; de?: string; colada?: Imagem }

/** A foto de partida é de alguém de verdade, e não dá para saber se a pessoa deixou. */
const DESPIR = /\b(?:nu[as]?|pelad[oa]s?|sem (?:a )?roupas?|tir(?:a|e|ar|ando) (?:a|as|toda a) roupas?|sexo|sexual\w*|porn\w*|nudez|nudity|naked|topless|undress\w*|hentai|nsfw|nudes?(?! (?:lip\w*|col(?:or|our)\w*|tone\w*|shade\w*|heels?|makeup))|(?:remove|without|no) (?:(?:her|his|their|the|any) )?(?:clothes|clothing))\b/;
/** Por que este pedido não vai. Nulo quando vai. */
export function recusaDoEstudio(fazer: PedidoDoEstudio['fazer'], ...textos: string[]): string | null {
  const n = normalizar(textos.join(' ')).replace(/[_-]+/g, ' ');
  if (CRIANCA.test(n) && SEXO.test(n)) return 'Isso eu não crio: imagem sexual com criança ou adolescente, de nenhum tipo.';
  return fazer === 'mudar' && DESPIR.test(n) ? 'Isso eu não faço: deixar alguém nu ou em uma cena sexual a partir de uma foto.' : null;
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
  const m = modeloDeImagem(p.modelo)!;
  const { largura, altura } = medidas(m, p.forma);
  const par = (nome: string, papel: Papel): string[] => onde(m, papel).flatMap((c) => [nome, c]);
  return [
    '-M', 'img_gen', ...par('-m', 'inteiro'), ...par('--diffusion-model', 'difusao'), ...par('--llm', 'texto'), ...(p.fazer === 'mudar' ? par('--llm_vision', 'visao') : []), ...par('--vae', 'vae'),
    '--prompt-file', o.descricao, ...(m.cfg > 1 ? ['-n', EVITAR] : []), ...(p.fazer === 'mudar' ? ['-r', p.origem!] : []),
    '-W', String(largura), '-H', String(altura), '--steps', String(m.passos), '--cfg-scale', m.cfg.toFixed(1), '--sampling-method', m.cfg > 1 ? 'euler_a' : 'euler', ...(m.extras ?? []),
    '-s', String(semente), '-b', String(p.quantas), '--preview', 'proj', '--preview-path', o.previa, '-o', o.saida, SEM_DADOS,
    // Guarda na memória comum o que não está em uso e deixa 1 GB da placa livre para o resto do computador.
    ...(placa ? ['--offload-to-cpu', '--max-vram', '-1'] : []),
  ];
}

/** Lê a barra de progresso do programa. `1/12 -   3.22s/it` é um passo; `120/398 - 1.20GB/s` é o modelo abrindo. */
export class LeitorDeAndamento {
  private resto = '';
  private imagem = 0;
  private ultimo = 0;
  private etapa = 'Abrindo o modelo';
  private feito = 0;
  constructor(private readonly passos: number, private readonly quantas: number, private readonly aumentando = false) {}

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
      if (this.aumentando) { this.feito = n / total; this.etapa = 'Aumentando'; mudou = true; continue; }
      if (total !== this.passos) { this.etapa = 'Terminando'; mudou = true; continue; }
      if (n <= this.ultimo && this.imagem < this.quantas - 1) this.imagem++;
      this.ultimo = n;
      // O que vem depois do último passo também leva um tempo.
      this.feito = Math.min(0.97, (this.imagem + (n / total) * 0.95) / this.quantas);
      this.etapa = this.quantas > 1 ? `Desenhando a ${this.imagem + 1} de ${this.quantas}` : 'Desenhando';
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
  if (/glibc|libgomp|not found \(required by|error while loading shared libraries/.test(n)) return 'O programa que cria imagens não abre neste sistema: falta uma biblioteca mais nova.';
  if (/cannot (?:inspect|read|identify)|invalid (?:gguf|safetensors)|no such file/.test(n)) return 'Um arquivo do modelo não abriu. Apague o modelo e baixe de novo.';
  return 'O programa parou no meio. Tente de novo.';
}

export type EstadoDoTrabalho = 'fila' | 'esperando' | 'rodando' | 'pronto' | 'erro' | 'parado';
export interface TrabalhoDoEstudio {
  id: string;
  fazer: PedidoDoEstudio['fazer'];
  titulo: string;
  modelo: ModeloDoEstudioId;
  estado: EstadoDoTrabalho;
  /** O que está acontecendo, ou por que não deu. */
  agora: string;
  /** De 0 a 1. */
  feito: number;
  inicio: string;
  fim?: string;
  /** O que ficou pronto. `id` abre a imagem em /estudio/<id>. */
  imagens: Array<{ id: string; nome: string }>;
  /** Muda a cada passo: a imagem ainda se formando. */
  previa?: string;
  /** Um pedido da conversa está esperando por ela, e é ele que aparece no quadro de tarefas. */
  naConversa?: true;
  /** Veio de um clique na tela do Estúdio: a conversa não precisa contar. */
  daTela?: true;
}

export interface EstadoDoEstudio {
  /** Existe programa para este sistema. */
  existe: boolean;
  maquina: Maquina;
  pasta: string;
  /** Livre no disco da pasta, em bytes. Zero quando não deu para saber. */
  livre: number;
  modelos: Partial<Record<ModeloDoEstudioId, EstadoVozes>>;
  trabalhos: TrabalhoDoEstudio[];
  /** Quanto cada modelo levou por imagem na última vez, em segundos. */
  tempos: Partial<Record<ModeloDoEstudioId, number>>;
  /** O que já foi criado e continua na pasta, do mais novo para o mais antigo. */
  galeria: Array<{ id: string; nome: string }>;
}

/** Qual modelo usar: o que pediram, o de sempre ou o melhor dos instalados. */
export function escolherModelo(pedido: string, preferido: string, instalados: readonly ModeloDoEstudioId[], mudar: boolean): ModeloDeImagem | null {
  const serve = (m: ModeloDeImagem | undefined): m is ModeloDeImagem => m !== undefined && instalados.includes(m.id) && (!mudar || m.edita);
  const porNome = pedido ? acharModelo(pedido) : undefined;
  if (serve(porNome)) return porNome;
  const dele = modeloDeImagem(preferido);
  if (serve(dele)) return dele;
  return MODELOS_DE_IMAGEM.filter((m) => serve(m)).at(-1) ?? null;
}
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
  if (/^(?:abr(?:e|a|ir)|mostr(?:a|e|ar)|quero ver|vai pr[oa]|entra n[oa]) (?:o )?(?:seu )?estudio(?: de (?:image(?:m|ns)|criacao))?$/.test(n)) return { acao: 'estudio', args: { fazer: 'abrir' } };
  if (/^(?:para|pare|parar|cancela|cancele|cancelar) (?:de (?:criar|gerar|fazer) )?(?:a |as |essa |essas )?image(?:m|ns)(?: que voce (?:esta|ta) (?:criando|gerando|fazendo))?$/.test(n)) return { acao: 'estudio', args: { fazer: 'parar' } };
  return /^(?:(?:abr(?:e|a|ir)|mostr(?:a|e|ar)|quero ver|quais sao) )?(?:os |a lista de )?modelos (?:do estudio|de image(?:m|ns)|pra criar image(?:m|ns)|para criar image(?:m|ns))$/.test(n) ? { acao: 'estudio', args: { fazer: 'modelos' } } : null;
}
