import type { Edicao } from '../nucleo/edicao';
import { editarImagem } from './editar';
import { ErroMidia, prepararImagem } from './imagem';

/** Roda fora da página. `imagens`: a que a IA pode conferir e a miniatura da conversa. */
export type DaOficina = { /** Só depois de editar. */ pronta?: Blob; largura: number; altura: number; imagens: string[] } | { erro: string };

const responder = (m: DaOficina): void => { (self as unknown as { postMessage(m: DaOficina): void }).postMessage(m); };
self.onmessage = async ({ data }: MessageEvent<{ arquivo: Blob; edicao?: Edicao; regua?: boolean }>) => {
  try {
    const pronta = data.edicao && await editarImagem(data.arquivo, data.edicao);
    const p = await prepararImagem(pronta ?? data.arquivo, 480, data.regua);
    responder({ ...(pronta ? { pronta } : {}), largura: p.largura, altura: p.altura, imagens: [p.dados, p.mini.slice(p.mini.indexOf(',') + 1)] });
  } catch (e) { responder({ erro: e instanceof ErroMidia ? e.message : 'Não consegui abrir essa imagem. Ela pode ser grande demais.' }); }
};
