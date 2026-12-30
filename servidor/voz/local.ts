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

export async function falar(c: Readonly<Config>, cofre: Cofre, texto: string, voz = c.voz.vozLocal): Promise<{ tipo: string; audio: Buffer }> {
  const r = await chamar(c, cofre, '/audio/speech', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.voz.modeloFalar, voice: voz, input: texto, response_format: 'mp3', speed: c.voz.velocidade }),
  });
  const tipo = r.headers.get('content-type')?.split(';')[0] ?? '';
  const audio = Buffer.from(await r.arrayBuffer());
  if (!audio.length || audio.length > 30_000_000) throw new ErroVoz('O servidor de voz devolveu um áudio inválido.');
  return { tipo: tipo.startsWith('audio/') ? tipo : 'audio/mpeg', audio };
}

/** Vozes que o servidor oferece. Não é do padrão da OpenAI, então a lista pode vir vazia. */
export async function listarVozes(c: Readonly<Config>, cofre: Cofre): Promise<Array<{ id: string; nome: string }>> {
  let j: { voices?: unknown };
  try { j = (await (await chamar(c, cofre, '/audio/voices', {})).json()) as { voices?: unknown }; } catch { return []; }
  if (!Array.isArray(j.voices)) return [];
  return (j.voices as unknown[]).slice(0, 300).flatMap((v) => {
    if (typeof v === 'string') return [{ id: v.slice(0, 120), nome: v.slice(0, 120) }];
    const o = (v ?? {}) as Record<string, unknown>;
    const id = o.voice_id ?? o.id ?? o.name;
    return typeof id === 'string' && id ? [{ id: id.slice(0, 120), nome: (typeof o.name === 'string' && o.name ? o.name : id).slice(0, 120) }] : [];
  });
}
