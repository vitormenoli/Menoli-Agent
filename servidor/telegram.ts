import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';

/** O Telegram segura a pergunta por este tempo até chegar algo. */
const ESPERA_S = 50;
const PRAZO_MS = 20_000;
const PRAZO_ARQUIVO_MS = 10 * 60_000;
export const ENDERECO_DO_TELEGRAM = 'https://api.telegram.org';

export interface BotaoDoTelegram { text: string; callback_data: string }
export interface DeQuem { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
export interface MensagemDoTelegram {
  message_id: number; date: number; from?: DeQuem; chat: { id: number; type: string };
  text?: string; caption?: string; forward_origin?: unknown;
  voice?: { file_id: string; duration: number; file_size?: number };
  photo?: Array<{ file_id: string; width: number; height: number; file_size?: number }>;
}
export interface Novidade { update_id: number; message?: MensagemDoTelegram; callback_query?: { id: string; from: DeQuem; message?: { message_id: number; chat: { id: number; type: string } }; data?: string } }

/** `codigo` 0: não deu para falar com o Telegram. O endereço do pedido leva a chave do bot, então nenhum erro de rede sai daqui inteiro. */
export class ErroTelegram extends Error {
  constructor(readonly codigo: number, readonly esperar = 0) { super(codigo ? `o Telegram respondeu ${codigo}` : 'sem resposta do Telegram'); }
}

/** Só o que o Menoli usa da API de bots, sempre em conversa particular. */
export class Telegram {
  constructor(private readonly token: string, private readonly base = ENDERECO_DO_TELEGRAM) {}

  private async pedir<T>(metodo: string, corpo: object | FormData, sinal: AbortSignal, prazoMs = PRAZO_MS): Promise<T> {
    let r: Response;
    let j: { ok?: unknown; result?: unknown; error_code?: unknown; parameters?: { retry_after?: unknown } };
    try {
      r = await fetch(`${this.base}/bot${this.token}/${metodo}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([sinal, AbortSignal.timeout(prazoMs)]),
        ...(corpo instanceof FormData ? { body: corpo } : { body: JSON.stringify(corpo), headers: { 'content-type': 'application/json' } }),
      });
      j = (await r.json()) as typeof j;
    } catch { throw new ErroTelegram(0); }
    if (j?.ok !== true) throw new ErroTelegram(Number(j?.error_code) || r.status, Math.min(120, Math.max(0, Number(j?.parameters?.retry_after) || 0)));
    return j.result as T;
  }

  eu(sinal: AbortSignal): Promise<{ username?: string }> { return this.pedir('getMe', {}, sinal); }

  novidades(desde: number, sinal: AbortSignal): Promise<Novidade[]> {
    return this.pedir('getUpdates', { offset: desde, timeout: ESPERA_S, allowed_updates: ['message', 'callback_query'] }, sinal, (ESPERA_S + 15) * 1000);
  }

  /** Sem formatação e sem prévia de link: a prévia faria o Telegram visitar um endereço que a IA escreveu. */
  mandar(chat: number, texto: string, sinal: AbortSignal, botoes?: BotaoDoTelegram[]): Promise<{ message_id: number }> {
    return this.pedir('sendMessage', { chat_id: chat, text: texto, link_preview_options: { is_disabled: true }, ...(botoes ? { reply_markup: { inline_keyboard: botoes.length > 2 ? botoes.map((b) => [b]) : [botoes] } } : {}) }, sinal);
  }

  /** Troca o texto e tira os botões. */
  trocar(chat: number, mensagem: number, texto: string, sinal: AbortSignal): Promise<unknown> {
    return this.pedir('editMessageText', { chat_id: chat, message_id: mensagem, text: texto, link_preview_options: { is_disabled: true } }, sinal);
  }

  digitando(chat: number, sinal: AbortSignal): Promise<unknown> { return this.pedir('sendChatAction', { chat_id: chat, action: 'typing' }, sinal); }

  ouviClique(id: string, texto: string, sinal: AbortSignal): Promise<unknown> { return this.pedir('answerCallbackQuery', { callback_query_id: id, ...(texto ? { text: texto } : {}) }, sinal); }

  async arquivo(chat: number, caminho: string, sinal: AbortSignal): Promise<unknown> {
    const f = new FormData();
    f.set('chat_id', String(chat));
    f.set('document', await openAsBlob(caminho), basename(caminho));
    return this.pedir('sendDocument', f, sinal, PRAZO_ARQUIVO_MS);
  }

  /** Baixa uma foto ou um áudio que a pessoa mandou. Nulo quando passa do limite. */
  async baixar(id: string, maximo: number, sinal: AbortSignal): Promise<Buffer | null> {
    const { file_path: onde, file_size: tamanho } = await this.pedir<{ file_path?: string; file_size?: number }>('getFile', { file_id: id }, sinal);
    if (!onde || !/^[\w./-]{1,200}$/.test(onde) || onde.includes('..')) throw new ErroTelegram(0);
    if ((tamanho ?? 0) > maximo) return null;
    try {
      const r = await fetch(`${this.base}/file/bot${this.token}/${onde}`, { redirect: 'error', signal: AbortSignal.any([sinal, AbortSignal.timeout(60_000)]) });
      if (!r.ok || !r.body) throw new ErroTelegram(r.status);
      const partes: Uint8Array[] = [];
      let total = 0;
      for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
        total += p.length;
        if (total > maximo) return null;
        partes.push(p);
      }
      return Buffer.concat(partes);
    } catch (e) { throw e instanceof ErroTelegram ? e : new ErroTelegram(0); }
  }
}
