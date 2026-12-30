import { SEM_CENSURA, soDestePc, type ModeloSemCensura } from '../nucleo/semCensura';
import { ErroProvedor, erroPorStatus, type Mensagem, type Passo, type PedidoPasso, type Provedor, type Uso } from '../nucleo/provedores/tipos';

/** Cabe a conversa com as ferramentas sem ocupar a placa à toa. Alguns modelos pedem 64 mil por conta própria. */
const CONTEXTO = 16_384;
const FICA = '20m';
const TIRADOS = /ablit|heretic/i;

interface Ficha { details?: { parent_model?: string }; model_info?: Record<string, unknown>; capabilities?: string[]; remote_host?: string; remote_model?: string }
interface Trecho { message?: { content?: string; tool_calls?: Array<{ function?: { name?: string; arguments?: unknown } }> }; done?: boolean; done_reason?: string; prompt_eval_count?: number; eval_count?: number; error?: string }

/** Conversa com o Ollama deste PC. Só enxerga modelos já publicados sem recusas; não baixa, não cria e não altera nenhum. */
export class OllamaSemCensura {
  constructor(private readonly url: () => string, private readonly buscar: typeof fetch = (...a) => fetch(...a)) {}

  private async pedir(caminho: string, corpo: unknown, sinal: AbortSignal): Promise<Response> {
    const base = this.url();
    if (!soDestePc(base)) throw new ErroProvedor('config', 'Este modo só funciona com o Ollama deste PC. O endereço em Cérebro aponta para outro lugar.');
    let r: Response;
    try {
      r = await this.buscar(`${new URL(base).origin}${caminho}`, { method: corpo === undefined ? 'GET' : 'POST', redirect: 'error', signal: sinal, headers: { 'content-type': 'application/json' }, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) });
    } catch (e) {
      if (sinal.aborted) throw e;
      throw new ErroProvedor('rede', 'Não achei o Ollama ligado neste PC. Diga "abre o Ollama" e procure de novo.');
    }
    if (!r.ok) throw erroPorStatus(r.status, String(((await r.json().catch(() => null)) as { error?: unknown } | null)?.error ?? ''));
    return r;
  }

  private async ficha(nome: string, sinal: AbortSignal): Promise<{ serve: boolean; ferramentas: boolean }> {
    const f = (await (await this.pedir('/api/show', { model: nome }, sinal)).json()) as Ficha;
    const i = f.model_info ?? {};
    const pistas = [nome, f.details?.parent_model, i['general.name'], i['general.finetune'], i['general.tags']].flat().filter((x) => typeof x === 'string').join(' ');
    // Modelo da nuvem do Ollama aparece na lista local, mas a conversa iria para fora.
    return { serve: TIRADOS.test(pistas) && !f.remote_host && !f.remote_model && !/[:-]cloud$/.test(nome), ferramentas: f.capabilities?.includes('tools') ?? false };
  }

  async listar(sinal: AbortSignal): Promise<ModeloSemCensura[]> {
    const { models } = (await (await this.pedir('/api/tags', undefined, sinal)).json()) as { models?: Array<{ name?: unknown; size?: unknown }> };
    const todos = (models ?? []).filter((m): m is { name: string; size: number } => typeof m.name === 'string').slice(0, 100);
    const fichas = await Promise.all(todos.map((m) => this.ficha(m.name, sinal).catch(() => null)));
    return todos.flatMap((m, i) => (fichas[i]?.serve ? [{ nome: m.name, bytes: Number(m.size) || 0, ferramentas: fichas[i]!.ferramentas }] : []))
      .sort((a, b) => Number(b.ferramentas) - Number(a.ferramentas) || b.bytes - a.bytes);
  }

  /** Confere de novo na hora de ligar e deixa o modelo carregado. */
  async carregar(nome: string, sinal: AbortSignal): Promise<ModeloSemCensura> {
    const m = (await this.listar(sinal)).find((x) => x.nome === nome);
    if (!m) throw new ErroProvedor('modelo', 'Esse modelo não está mais no Ollama ou não é deste tipo.');
    await (await this.pedir('/api/chat', { model: nome, messages: [], stream: false, keep_alive: FICA, options: { num_ctx: CONTEXTO } }, sinal)).text();
    return m;
  }

  /** Devolve a memória da placa. */
  async soltar(nome: string): Promise<void> {
    await this.pedir('/api/chat', { model: nome, messages: [], stream: false, keep_alive: 0 }, AbortSignal.timeout(5000)).then((r) => r.text()).catch(() => undefined);
  }

  provedor(modelo: string, ferramentas: boolean): Provedor {
    return { id: SEM_CENSURA, listarModelos: async () => [modelo], passo: (p) => this.passo(modelo, ferramentas, p) };
  }

  private async passo(modelo: string, comFerramentas: boolean, p: PedidoPasso): Promise<Passo> {
    const r = await this.pedir('/api/chat', {
      model: modelo, stream: true, think: false, keep_alive: FICA, options: { num_ctx: CONTEXTO },
      messages: [{ role: 'system', content: p.sistema }, ...p.mensagens.flatMap(converter)],
      ...(comFerramentas && p.ferramentas.length ? { tools: p.ferramentas.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: f.parametros } })) } : {}),
    }, p.sinal);
    if (!r.body) throw new ErroProvedor('resposta', 'O modelo respondeu sem conteúdo.');
    let texto = '';
    let uso: Uso | undefined;
    let acabou = false;
    const chamadas: Passo['chamadas'] = [];
    for await (const t of linhas(r.body)) {
      if (t.error) throw new ErroProvedor('servidor', `O Ollama parou: ${t.error.slice(0, 200)}`);
      const parte = t.message?.content;
      if (parte) { texto += parte; p.aoTexto(parte); }
      for (const c of t.message?.tool_calls ?? []) if (c.function?.name) chamadas.push({ id: `chamada_${p.mensagens.length}_${chamadas.length}`, nome: c.function.name, args: c.function.arguments ?? {} });
      if (t.done) { acabou = true; uso = { entrada: t.prompt_eval_count ?? 0, saida: t.eval_count ?? 0 }; }
    }
    if (!acabou) throw new ErroProvedor('rede', 'A resposta foi cortada no meio.');
    return { texto, chamadas, ...(uso ? { uso } : {}) };
  }
}

function converter(m: Mensagem): object[] {
  if (m.papel === 'usuario') return [{ role: 'user', content: m.texto }];
  if (m.papel === 'ferramentas') return m.resultados.map((r) => ({ role: 'tool', tool_name: r.nome, content: r.erro ? `ERRO: ${r.texto}` : r.texto }));
  return [{ role: 'assistant', content: m.texto, ...(m.chamadas.length ? { tool_calls: m.chamadas.map((c) => ({ function: { name: c.nome, arguments: c.args ?? {} } })) } : {}) }];
}

async function* linhas(corpo: ReadableStream<Uint8Array>): AsyncGenerator<Trecho> {
  const ler = new TextDecoder();
  let resto = '';
  for await (const b of corpo as unknown as AsyncIterable<Uint8Array>) {
    resto += ler.decode(b, { stream: true });
    const partes = resto.split('\n');
    resto = partes.pop()!;
    for (const x of partes) if (x.trim()) yield JSON.parse(x) as Trecho;
  }
  if (resto.trim()) yield JSON.parse(resto) as Trecho;
}
