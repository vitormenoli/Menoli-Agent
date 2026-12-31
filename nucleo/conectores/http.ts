import { lerSse } from '../provedores/sse';
import { ErroDoConector, valorDeCabecalho, VERSAO_NOVA, type Aviso, type Canal, type Epoca, type Pedido, type Resposta } from './cliente';

const MAX_RESPOSTA = 16 * 1024 * 1024;
const PORQUE: Record<number, [ErroDoConector['motivo'], string]> = {
  401: ['entrar', 'O conector pede que você se identifique.'],
  403: ['negado', 'O conector recusou o seu acesso. Confira a chave e as permissões dela.'],
};

/** Um conector que mora em um endereço. Cada mensagem é um pedido, e a resposta vem nele mesmo. */
export class CanalHttp implements Canal {
  versao = VERSAO_NOVA;
  epoca: Epoca = 'nova';
  readonly repete = true;
  aoAvisar?: (a: Aviso) => void;
  private sessao = '';
  private fechado = false;

  /** `cabecalhos` pergunta de novo a cada pedido, porque o acesso de quem entrou com a conta vence e é renovado. */
  constructor(private readonly o: { url: string; cabecalhos: () => Promise<Record<string, string>>; buscar?: typeof fetch; /** O servidor recusou o acesso, e aqui vai o que ele disse sobre como entrar. Verdadeiro: o acesso foi renovado, e vale tentar de novo. */ aoRecusar?: (cabecalho: string, status: number) => Promise<boolean> }) {}

  private async mandar(m: Pedido | Aviso | { jsonrpc: '2.0'; id: unknown; result?: object; error?: object }, sinal: AbortSignal, extras: Record<string, string> = {}): Promise<Response> {
    const metodo = 'method' in m ? m.method : '';
    const params = 'params' in m ? m.params : undefined;
    const nova = this.epoca === 'nova' && metodo !== 'initialize';
    const cab: Record<string, string> = {
      ...await this.o.cabecalhos(), 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      ...(metodo === 'initialize' ? {} : { 'mcp-protocol-version': this.versao }),
      ...(nova && metodo ? { 'mcp-method': metodo } : {}),
      ...(nova && ['tools/call', 'prompts/get', 'resources/read'].includes(metodo) ? { 'mcp-name': valorDeCabecalho(String(params?.name ?? params?.uri ?? '')) } : {}),
      ...(!nova && this.sessao ? { 'mcp-session-id': this.sessao } : {}),
      ...extras,
    };
    let url = this.o.url;
    for (let volta = 0; ; volta++) {
      let r: Response;
      try { r = await (this.o.buscar ?? fetch)(url, { method: 'POST', headers: cab, body: JSON.stringify(m), redirect: 'manual', signal: sinal }); } catch (e) {
        if (sinal.aborted) throw e;
        throw new ErroDoConector('caiu', 'Não consegui chegar ao endereço do conector. Confira a internet e o endereço.');
      }
      // A chave só vai para o endereço que a pessoa aprovou, então um desvio para outro lugar não é seguido.
      if (r.status !== 307 && r.status !== 308) return r;
      const para = new URL(r.headers.get('location') ?? '', url);
      await r.body?.cancel().catch(() => undefined);
      if (para.origin !== new URL(url).origin || volta > 2) throw new ErroDoConector('endereco', `O conector mudou para ${para.origin}. Confira na documentação dele e troque o endereço.`);
      url = para.href;
    }
  }

  async pedir(p: Pedido, sinal: AbortSignal, extras?: Record<string, string>, deNovo = false): Promise<Resposta> {
    const r = await this.mandar(p, sinal, extras);
    const tipo = r.headers.get('content-type') ?? '';
    if (r.ok) {
      if (p.method === 'initialize') this.sessao = r.headers.get('mcp-session-id') ?? '';
      if (/^text\/event-stream\b/i.test(tipo) && r.body) return this.ateAResposta(r.body, p.id);
      const v = await corpo(r);
      const achada = (Array.isArray(v) ? v : [v]).map((x) => resposta(x, p.id)).find(Boolean);
      if (!achada) throw new ErroDoConector('resposta', 'O endereço respondeu, mas não como um conector MCP.');
      return achada;
    }
    if (PORQUE[r.status]) {
      const desafio = r.headers.get('www-authenticate') ?? '';
      const maisPermissao = r.status === 403 && /\binsufficient_scope\b/.test(desafio);
      await r.body?.cancel().catch(() => undefined);
      // Recusado é o mesmo que não ter feito, então repetir com o acesso novo não faz duas vezes.
      if ((r.status === 401 || maisPermissao) && await this.o.aoRecusar?.(desafio, r.status) && !deNovo) return this.pedir(p, sinal, extras, true);
      if (maisPermissao) throw new ErroDoConector('entrar', 'O conector precisa de mais uma permissão sua para fazer isso. Entre de novo para autorizar.', 403);
      throw new ErroDoConector(PORQUE[r.status]![0], PORQUE[r.status]![1], r.status);
    }
    const v = /json/i.test(tipo) ? await corpo(r).catch(() => null) : (await r.body?.cancel().catch(() => undefined), null);
    if (r.status === 404 && this.sessao && this.epoca === 'antiga') { this.sessao = ''; throw new ErroDoConector('sessao', 'O conector esqueceu a conversa.'); }
    const erro = resposta(v, p.id) ?? (v && typeof v === 'object' && 'error' in v ? resposta({ ...v, id: p.id }, p.id) : null);
    if (erro) return erro;
    if (r.status >= 500 || r.status === 429) throw new ErroDoConector('caiu', r.status === 429 ? 'O conector pediu para esperar: foram pedidos demais.' : `O conector está com problema (erro ${r.status}).`, r.status);
    throw new ErroDoConector('recusou', r.status === 404 ? 'Não há um conector nesse endereço.' : `O endereço recusou o pedido (erro ${r.status}).`, r.status);
  }

  /** Lê o fluxo até a resposta deste pedido. O que o servidor manda no caminho é aviso ou pergunta. */
  private async ateAResposta(fluxo: ReadableStream<Uint8Array>, id: number): Promise<Resposta> {
    let lido = 0;
    for await (const dado of lerSse(fluxo)) {
      if ((lido += dado.length) > MAX_RESPOSTA) throw new ErroDoConector('resposta', 'A resposta do conector é grande demais.');
      let v: unknown;
      try { v = JSON.parse(dado); } catch { continue; }
      for (const x of Array.isArray(v) ? v : [v]) {
        const r = resposta(x, id);
        if (r) return r;
        this.receber(x);
      }
    }
    throw new ErroDoConector('caiu', 'O conector parou de responder no meio.');
  }

  private receber(x: unknown): void {
    if (!x || typeof x !== 'object' || typeof (x as Aviso).method !== 'string') return;
    const m = x as Aviso & { id?: unknown };
    if (m.id === undefined) return this.aoAvisar?.(m);
    void this.mandar(responderAo(m), AbortSignal.timeout(10_000)).then((r) => r.body?.cancel(), () => undefined);
  }

  async avisar(a: Aviso): Promise<void> {
    const r = await this.mandar(a, AbortSignal.timeout(15_000));
    await r.body?.cancel().catch(() => undefined);
  }

  fechar(): void {
    if (this.fechado) return;
    this.fechado = true;
    if (!this.sessao) return;
    const s = this.sessao;
    void this.o.cabecalhos().then((c) => (this.o.buscar ?? fetch)(this.o.url, { method: 'DELETE', redirect: 'manual', headers: { ...c, 'mcp-session-id': s, 'mcp-protocol-version': this.versao }, signal: AbortSignal.timeout(3000) })).then((r) => r.body?.cancel(), () => undefined);
  }
}

async function corpo(r: Response): Promise<unknown> {
  const t = await r.text();
  if (t.length > MAX_RESPOSTA) throw new ErroDoConector('resposta', 'A resposta do conector é grande demais.');
  try { return JSON.parse(t); } catch { throw new ErroDoConector('resposta', 'O endereço respondeu, mas não como um conector MCP.'); }
}

/** A resposta do pedido `id`, ou nulo se isto é outra coisa. */
export function resposta(x: unknown, id: number): Resposta | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const m = x as { id?: unknown; method?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown; data?: unknown } };
  if (m.method !== undefined || m.id !== id) return null;
  if (m.error && typeof m.error === 'object') return { error: { code: Number(m.error.code) || 0, message: String(m.error.message ?? ''), data: m.error.data } };
  return m.result && typeof m.result === 'object' ? { result: m.result as Record<string, unknown> } : null;
}

/** O que um conector antigo pode perguntar para nós. Só o "você está aí?" tem resposta. */
export const responderAo = (m: { id?: unknown; method: string }): { jsonrpc: '2.0'; id: unknown; result?: object; error?: object } =>
  (m.method === 'ping' ? { jsonrpc: '2.0', id: m.id, result: {} } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
