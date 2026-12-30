import type { Config } from '../../nucleo/tipos';
import type { Cofre } from '../cofre';

export class ErroVoz extends Error {}

async function chamar(c: Readonly<Config>, cofre: Cofre, caminho: string, init: RequestInit): Promise<Response> {
  const chave = cofre.obter('voz', c.voz.urlLocal);
  let r: Response;
  try {
    r = await fetch(`${c.voz.urlLocal}${caminho}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { ...(init.headers as Record<string, string>), ...(chave ? { authorization: `Bearer ${chave}` } : {}) } });
  } catch { throw new ErroVoz('Não consegui falar com o servidor de voz local. Ele está ligado?'); }
  if (!r.ok) throw new ErroVoz(`O servidor de voz respondeu com erro ${r.status}.`);
  return r;
}

/** Voz pelo padrão da OpenAI: serve para whisper.cpp, Kokoro-FastAPI, LocalAI e parecidos. */
export async function transcrever(c: Readonly<Config>, cofre: Cofre, wav: Buffer): Promise<string> {
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'fala.wav');
  f.append('model', c.voz.modeloOuvir);
  f.append('language', 'pt');
  f.append('response_format', 'json');
  const j = (await (await chamar(c, cofre, '/audio/transcriptions', { method: 'POST', body: f })).json()) as { text?: unknown };
  return typeof j.text === 'string' ? j.text.trim() : '';
}

export async function falar(c: Readonly<Config>, cofre: Cofre, texto: string): Promise<{ tipo: string; audio: Buffer }> {
  const r = await chamar(c, cofre, '/audio/speech', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.voz.modeloFalar, voice: c.voz.vozLocal, input: texto, response_format: 'mp3', speed: c.voz.velocidade }),
  });
  const tipo = r.headers.get('content-type')?.split(';')[0] ?? '';
  const audio = Buffer.from(await r.arrayBuffer());
  if (!audio.length || audio.length > 30_000_000) throw new ErroVoz('O servidor de voz devolveu um áudio inválido.');
  return { tipo: tipo.startsWith('audio/') ? tipo : 'audio/mpeg', audio };
}
