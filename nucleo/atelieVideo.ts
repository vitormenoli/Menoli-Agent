import { HF, hf, type Forma, type ModeloDeVideoId, type ModeloDoEstudio, type Papel } from './atelieBase';
import { normalizar } from './texto';

/** Os modelos que fazem vídeo na própria máquina, e como cada um recebe o pedido. */
export interface ModeloDeVideo extends ModeloDoEstudio {
  id: ModeloDeVideoId;
  /** Dá movimento a uma foto. */
  anima: boolean;
  /** O vídeo já sai com som. */
  som: boolean;
  fps: number;
  /** A conta de quadros: sempre um múltiplo disto, mais um. */
  salto: 4 | 8;
  /** Largura e altura deitado. Em pé é o contrário. */
  deitado: readonly [number, number];
  quadrado: number;
  /** Quantas vezes o modelo passa pelo vídeo, e quantas barras o programa mostra para isso. */
  passos: number;
  barras: 1 | 2;
  ajustes: readonly string[];
  /** Entra no fim da descrição: liga os arquivos que deixam o modelo mais rápido. */
  liga?: string;
  /** Sem isto o modelo antigo erra mais. Os rápidos não leem. */
  evitar?: string;
}

const UMT5 = hf('umt5', 'city96/umt5-xxl-encoder-gguf', 'b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7', 'umt5-xxl-encoder-Q4_K_M.gguf', 3_655_145_312, '17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40');
const VAE_WAN21 = hf('vae', 'Comfy-Org/Wan_2.1_ComfyUI_repackaged', 'd6258323e18f14c60d37899da97ca555f3118259', 'split_files/vae/wan_2.1_vae.safetensors', 253_815_318, '2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b');
const WAN = { fps: 16, salto: 4, deitado: [832, 480], quadrado: 640 } as const;
const WAN14 = ['QuantStack/Wan2.2-T2V-A14B-GGUF', '73eafba53a1a8f29254e4c77f92e74ea27d7cd6f'] as const, RAPIDO = ['Comfy-Org/Wan_2.2_ComfyUI_Repackaged', '5df3a4a3ed0628002308022198249dbbbd045d09'] as const;
const LTX = ['unsloth/LTX-2.3-GGUF', '96e8ed4925ead3db9ff4d0084f165ef6a74f28d0'] as const;

/** Do mais simples ao melhor. O último é o mais bem votado dos abertos que esta máquina consegue baixar sem conta, na Artificial Analysis de 31/12/2026. */
export const MODELOS_DE_VIDEO: readonly ModeloDeVideo[] = [
  {
    ...WAN, id: 'wan13', nome: 'Wan 2.1 1.3B', dica: 'O mais leve. Bom para testar uma ideia, mas erra rostos e movimentos rápidos.', licenca: 'Apache 2.0', link: `${HF}/Wan-AI/Wan2.1-T2V-1.3B`, uso: 'livre',
    placaMb: 6000, anima: false, som: false, passos: 20, barras: 1, ajustes: ['--cfg-scale', '6.0', '--flow-shift', '3.0', '--sampling-method', 'euler'],
    evitar: 'blurry, low quality, static, overexposed, jpeg artifacts, subtitles, watermark, deformed, extra fingers, bad hands, bad face, still picture',
    arquivos: [hf('difusao', 'Comfy-Org/Wan_2.1_ComfyUI_repackaged', 'd6258323e18f14c60d37899da97ca555f3118259', 'split_files/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors', 2_838_303_560, 'be531024cd9018cb5b48c40cfbb6a6191645b1c792eb8bf4f8c1c6e10f924dc5'), UMT5, VAE_WAN21],
  },
  {
    ...WAN, id: 'fast5', nome: 'FastWan 2.2 5B', dica: 'O mais rápido: fica pronto em 3 passos. Cria do zero e também dá movimento a uma foto.', licenca: 'Apache 2.0', link: `${HF}/FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers`, uso: 'livre',
    placaMb: 8000, anima: true, som: false, passos: 3, barras: 1, ajustes: ['--cfg-scale', '1.0', '--sigmas', '1,0.757,0.522,0', '--sampling-method', 'lcm'],
    arquivos: [
      hf('difusao', 'Green-Sky/FastWan2.2-TI2V-5B-FullAttn-GGUF', '3e8fe5537b1200654868aa24ea8d0f4012fb3a1e', 'FastWan2.2-TI2V-5B-q8_0.gguf', 5_412_844_128, 'b62f50ff87c4dfa2910c6883d45015e05b709366581698b302e259e7f25c9208'), UMT5,
      hf('vae', 'QuantStack/Wan2.2-TI2V-5B-GGUF', '57437632ddd08bdcbd1508c866aa22e126ed51d2', 'VAE/Wan2.2_VAE.safetensors', 1_409_400_960, 'e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156'),
    ],
  },
  {
    ...WAN, id: 'wan14', nome: 'Wan 2.2 14B', dica: 'Movimento e cena bem mais naturais. Só cria do zero, sem som.', licenca: 'Apache 2.0', link: `${HF}/Wan-AI/Wan2.2-T2V-A14B`, uso: 'livre',
    placaMb: 14_000, anima: false, som: false, passos: 4, barras: 2, ajustes: ['--high-noise-steps', '4', '--cfg-scale', '3.5', '--flow-shift', '3.0', '--sampling-method', 'euler', '--lora-model-dir', '../modelos'],
    liga: '<lora:wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise:1><lora:|high_noise|wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise:1>',
    arquivos: [
      hf('difusao', ...WAN14, 'LowNoise/Wan2.2-T2V-A14B-LowNoise-Q4_K_S.gguf', 8_746_512_896, '55439a8ee4c56c609f1754581dafe4408dbffdc14d07c60f5921051794cd3c99'),
      hf('difusao_alta', ...WAN14, 'HighNoise/Wan2.2-T2V-A14B-HighNoise-Q4_K_S.gguf', 8_746_512_896, '4943639d985db2aba0e6038daaca3cd244b6c86175d7ad8bf92182f4b2251bbf'),
      hf('extra', ...RAPIDO, 'split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors', 1_226_977_424, '698321cb86bd30c4af06c9b84e656a1048c8cb54e06d50694536fb5de37fde41'),
      hf('extra', ...RAPIDO, 'split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors', 1_226_977_424, 'ec95216e614b3c132c11bfb387b11feedf62163150ccc9068bca8a189771e75a'), UMT5, VAE_WAN21,
    ],
  },
  {
    id: 'ltx23', nome: 'LTX-2.3', dica: 'O melhor da lista, e o vídeo já sai com som: ambiente, efeitos e até fala. Cria do zero e dá movimento a uma foto. É o mais pesado.', licenca: 'LTX-2 Community License', link: `${HF}/unsloth/LTX-2.3-GGUF/blob/main/LICENSE`, uso: 'limite', tetoMi: 10, contarQueEhIa: true,
    fps: 24, salto: 8, deitado: [960, 544], quadrado: 736, placaMb: 16_000, anima: true, som: true, passos: 8, barras: 1,
    ajustes: ['--cfg-scale', '1.0', '--sigmas', '1.0,0.99375,0.9875,0.98125,0.975,0.909375,0.725,0.421875,0.0', '--sampling-method', 'euler'],
    arquivos: [
      hf('difusao', ...LTX, 'distilled-1.1/ltx-2.3-22b-distilled-1.1-Q4_K_M.gguf', 14_194_441_248, '5d09efdc0b8ec2054c44a05366cd7c6634ffa333b379b1f8baf018a78974b73d'),
      hf('texto', 'unsloth/gemma-3-12b-it-qat-GGUF', '858acec7ec0541a46c39985c95d3b52d8f3ab183', 'gemma-3-12b-it-qat-UD-Q4_K_XL.gguf', 7_432_229_248, 'da98f81c86916ed1c76b3eeda56b25cb7b8352b01093e2edb8028110fe2cb53b'),
      hf('ligacao', ...LTX, 'text_encoders/ltx-2.3-22b-distilled_embeddings_connectors.safetensors', 2_312_144_712, 'c61cbb396e2a8175d8b2da51f0fdac885a4ccd22c9f64dafa5aa2c455dc8a507'),
      hf('vae', ...LTX, 'vae/ltx-2.3-22b-distilled_video_vae.safetensors', 1_452_256_522, 'e68d6d8f8a42942ac9b862cc315beb3bc30805a8876c7ad63ba5bf7a2b8e168a'),
      hf('vae_som', ...LTX, 'vae/ltx-2.3-22b-distilled_audio_vae.safetensors', 364_853_140, '3cd6a6eb8cb28f5ecc12f1f3126952b2a3d2b0b42ad3270e63cefafafe0d9b57'),
    ],
  },
];
export const modeloDeVideo = (id: string): ModeloDeVideo | undefined => MODELOS_DE_VIDEO.find((m) => m.id === id);

/** Mais do que isto, estes modelos repetem o movimento ou se perdem. */
export const DURACOES = [3, 5] as const;
export type Duracao = (typeof DURACOES)[number];
export const duracaoDe = (n: unknown): Duracao => (Number(n) >= 4 ? 5 : 3);
export const quadrosDoVideo = (m: ModeloDeVideo, segundos: number): number => Math.round((segundos * m.fps) / m.salto) * m.salto + 1;
export function medidasDoVideo(m: ModeloDeVideo, forma: Forma): { largura: number; altura: number } {
  const [maior, menor] = m.deitado;
  return forma === 'quadrada' ? { largura: m.quadrado, altura: m.quadrado } : forma === 'deitada' ? { largura: maior, altura: menor } : { largura: menor, altura: maior };
}
/** Um vídeo que parte de uma foto fica do jeito da foto. */
export const formaDaFoto = (largura: number, altura: number): Forma => (largura > altura * 1.2 ? 'deitada' : altura > largura * 1.2 ? 'em_pe' : 'quadrada');

/** O programa liga arquivos pelo que está entre estes sinais, e isso a pessoa não escolhe pelo texto. */
export const textoDoVideo = (m: ModeloDeVideo, descricao: string): string => `${descricao.replace(/<\s*lora:[^>]*>?/gi, '').trim()}${m.liga ?? ''}`;

/** O que o programa recebe. `par` acha os arquivos de um papel e põe o nome da opção na frente. */
export function argumentosDoVideo(m: ModeloDeVideo, p: { forma: Forma; segundos: number; origem?: string }, o: { descricao: string; saida: string; previa: string }, par: (nome: string, papel: Papel) => string[], semente: number): string[] {
  const { largura, altura } = medidasDoVideo(m, p.forma);
  return [
    '-M', 'vid_gen', ...par('--diffusion-model', 'difusao'), ...par('--high-noise-diffusion-model', 'difusao_alta'), ...par('--t5xxl', 'umt5'), ...par('--llm', 'texto'), ...par('--embeddings-connectors', 'ligacao'), ...par('--vae', 'vae'), ...par('--audio-vae', 'vae_som'),
    '--prompt-file', o.descricao, ...(m.evitar ? ['-n', m.evitar] : []), ...(p.origem ? ['-i', p.origem] : []),
    '-W', String(largura), '-H', String(altura), '--video-frames', String(quadrosDoVideo(m, p.segundos)), '--fps', String(m.fps), '--steps', String(m.passos), ...m.ajustes,
    // Montar os quadros de uma vez não cabe em quase nenhuma placa: vai em ladrilhos.
    '--vae-tiling', '--vae-tile-size', '256x256', '--flash-attn', 'off,diffusion=on', '--compression-quality', '95',
    '-s', String(semente), '--preview', 'proj', '--preview-path', o.previa, '-o', o.saida,
  ];
}

/** "ltx", "o wan 14b", "fastwan". */
export function acharModeloDeVideo(nome: string): ModeloDeVideo | undefined {
  const junto = (t: string): string => normalizar(t).replace(/[^a-z0-9]/g, '');
  const n = junto(nome);
  if (!n) return undefined;
  const exato = MODELOS_DE_VIDEO.find((m) => m.id === n || junto(m.nome) === n);
  if (exato) return exato;
  const pistas: Array<[RegExp, ModeloDeVideoId]> = [[/ltx/, 'ltx23'], [/fast|wan.*5b/, 'fast5'], [/wan.*(?:13b?$|21)/, 'wan13'], [/wan/, 'wan14']];
  const p = pistas.find(([r]) => r.test(n));
  return p && modeloDeVideo(p[1]);
}
