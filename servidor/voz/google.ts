import { ehModeloDeVoz, porqueNaoFalou } from '../../nucleo/vozGoogle';
import { ErroVoz } from './local';

export const ENDERECO_GOOGLE = 'https://generativelanguage.googleapis.com/v1beta';
export const TAXA_GOOGLE = 24_000;
const MAXIMO = 60_000_000;

async function pedir(url: string, chave: string, init: RequestInit): Promise<Response> {
  let r: Response;
  try { r = await fetch(url, { ...init, redirect: 'error', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave } }); }
  catch (e) { if (init.signal?.aborted) throw e; throw new ErroVoz(porqueNaoFalou(0)); }
  if (!r.ok) throw new ErroVoz(porqueNaoFalou(r.status, (await r.text().catch(() => '')).slice(0, 2000)));
  return r;
}

/** Só os modelos de voz da conta. Os de texto nunca entram nesta lista. */
export async function modelosDeVozGoogle(base: string, chave: string, sinal: AbortSignal): Promise<string[]> {
  const nomes: string[] = [];
  let pagina = '';
  for (let i = 0; i < 5; i++) {
    const j = (await (await pedir(`${base}/models?pageSize=1000${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ''}`, chave, { signal: sinal })).json().catch(() => null)) as { models?: Array<{ name?: unknown }>; nextPageToken?: unknown } | null;
    if (!Array.isArray(j?.models)) break;
    nomes.push(...j.models.map((m) => (typeof m?.name === 'string' ? m.name.replace(/^models\//, '') : '')).filter(ehModeloDeVoz));
    if (typeof j.nextPageToken !== 'string' || !j.nextPageToken) break;
    pagina = j.nextPageToken;
  }
  return [...new Set(nomes)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

/** Tira o cabeçalho quando o áudio vem como arquivo WAV. O resto já é o som cru de 16 bits. */
export function semCabecalho(b: Buffer): Buffer {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return b;
  const i = b.indexOf('data', 12, 'latin1');
  return i < 0 ? b : b.subarray(i + 8);
}

interface Parte { type?: string; data?: unknown }
interface Evento { event_type?: string; delta?: Parte; steps?: Array<{ type?: string; content?: Parte[] }>; error?: unknown }

function sonsDo(e: Evento): string[] {
  const partes = e.event_type === 'step.delta' ? [e.delta] : e.event_type ? [] : (e.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []);
  return partes.flatMap((p) => (p?.type === 'audio' && typeof p.data === 'string' ? [p.data] : []));
}

/**
 * Gera uma fala e entrega o som conforme chega: 16 bits, um canal, 24 kHz.
 * A página do Google mostra os eventos, mas não como eles viajam: aceita "data: {...}", um JSON por linha e a resposta inteira.
 */
export async function* falarGoogle(o: { base: string; chave: string; modelo: string; voz: string; texto: string; sinal: AbortSignal }): AsyncGenerator<Buffer> {
  const r = await pedir(`${o.base}/interactions`, o.chave, { method: 'POST', signal: o.sinal, body: JSON.stringify({
    model: o.modelo, store: false, stream: true,
    input: [{ type: 'user_input', content: [{ type: 'text', text: o.texto }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: o.voz }] },
  }) });
  if (!r.body) throw new ErroVoz(porqueNaoFalou(500));
  const letras = new TextDecoder();
  let resto = '';
  let solto = '';
  let total = 0;
  const abrir = (cru: string): Evento | null => { try { const v = JSON.parse(cru) as unknown; return v && typeof v === 'object' ? v as Evento : null; } catch { return null; } };
  const sons = (e: Evento): Buffer[] => {
    if (e.event_type === 'error' || e.error) throw new ErroVoz(porqueNaoFalou(500));
    return sonsDo(e).map((d) => semCabecalho(Buffer.from(d, 'base64'))).filter((b) => b.length > 0);
  };
  const conferir = (b: Buffer): Buffer => { total += b.length; if (total > MAXIMO) throw new ErroVoz(porqueNaoFalou(500)); return b; };
  for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
    resto += letras.decode(p, { stream: true });
    if (resto.length + solto.length > MAXIMO * 2) throw new ErroVoz(porqueNaoFalou(500));
    const linhas = resto.split(/\r?\n/);
    resto = linhas.pop()!;
    for (const l of linhas) {
      const e = abrir(l.replace(/^data:\s*/, ''));
      if (e) { for (const b of sons(e)) yield conferir(b); } else if (!/^(?:event|id|retry|:)/.test(l)) solto += `${l}\n`;
    }
  }
  const fim = abrir(resto.replace(/^data:\s*/, '')) ?? abrir(solto + resto);
  if (fim) for (const b of sons(fim)) yield conferir(b);
  if (!total) throw new ErroVoz(porqueNaoFalou(500));
}
