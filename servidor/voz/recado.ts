import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import { MAX_SEGUNDOS_DE_AUDIO } from '../../nucleo/celular';
import { encerrar, iniciar } from '../processos';
import { acharFfmpeg } from '../silencios';
import type { Transcricao } from './motor';

const TAXA = 16_000;
/** O trabalhador recebe no máximo isto por vez. */
const PEDACO = TAXA * 2 * 30;
const PRAZO_MS = 60_000;
export const SEM_AUDIO = 'Para ouvir áudios do celular eu uso o ffmpeg, um programa gratuito, e a escuta deste aplicativo, e falta um dos dois no PC. Por enquanto, escreva.';

/** O áudio do Telegram vem comprimido. O ffmpeg abre, lendo só o que entra por aqui: nenhum arquivo, nenhum endereço. */
export async function abrirRecado(ogg: Buffer, sinal: AbortSignal, ffmpeg = acharFfmpeg()): Promise<Buffer> {
  if (!ffmpeg) throw new ErroFerramenta(SEM_AUDIO);
  const p = iniciar(ffmpeg, ['-hide_banner', '-v', 'error', '-protocol_whitelist', 'pipe', '-f', 'ogg', '-i', 'pipe:0', '-map', '0:a:0', '-vn', '-t', String(MAX_SEGUNDOS_DE_AUDIO), '-ac', '1', '-ar', String(TAXA), '-f', 's16le', 'pipe:1'], process.cwd());
  const parar = () => encerrar(p);
  const corte = AbortSignal.any([sinal, AbortSignal.timeout(PRAZO_MS)]);
  corte.addEventListener('abort', parar, { once: true });
  try {
    const partes: Buffer[] = [];
    p.stderr!.resume();
    p.stdin!.on('error', () => undefined);
    p.stdout!.on('data', (b: Buffer) => partes.push(b));
    const saiu = new Promise<number>((ok) => { p.once('error', () => ok(-1)); p.once('close', (c) => ok(c ?? -1)); });
    p.stdin!.end(ogg);
    const codigo = await saiu;
    if (corte.aborted || codigo !== 0) throw new ErroFerramenta('Não consegui abrir esse áudio.');
    return Buffer.concat(partes);
  } finally { corte.removeEventListener('abort', parar); }
}

export async function ouvirRecado(ogg: Buffer, transcrever: () => Transcricao, sinal: AbortSignal): Promise<string> {
  const som = await abrirRecado(ogg, sinal);
  const escuta = transcrever();
  try {
    const falas: string[] = [];
    for (let i = 0; i < som.length || i === 0; i += PEDACO) {
      if (sinal.aborted) return '';
      const pedaco = som.subarray(i, i + PEDACO);
      for (const f of await escuta.ouvir(new Uint8Array(pedaco).buffer, i + PEDACO >= som.length)) falas.push(f.texto);
    }
    return falas.join(' ').replace(/\s+/g, ' ').trim();
  } finally { escuta.fechar(); }
}
