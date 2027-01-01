import { SEM_CENSURA, soDestePc, type ModeloSemCensura } from '../nucleo/semCensura';
import { ErroProvedor, erroPorStatus, type Provedor } from '../nucleo/provedores/tipos';
import { CONTEXTO, passoNoOllama } from '../nucleo/provedores/ollama';

const FICA = '20m';
const TIRADOS = /ablit|heretic/i;

interface Ficha { details?: { parent_model?: string }; model_info?: Record<string, unknown>; capabilities?: string[]; remote_host?: string; remote_model?: string }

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

  /** O que estiver carregado e parado sai. Quem está no meio de uma resposta, o próprio Ollama só tira no fim. */
  async soltarTodos(): Promise<void> {
    const { models } = await this.pedir('/api/ps', undefined, AbortSignal.timeout(3000)).then((r) => r.json() as Promise<{ models?: Array<{ name?: unknown; size_vram?: unknown }> }>, () => ({ models: [] }));
    await Promise.all((models ?? []).slice(0, 10).flatMap((m) => (typeof m.name === 'string' && Number(m.size_vram) > 0 ? [this.soltar(m.name)] : [])));
  }

  provedor(modelo: string, ferramentas: boolean): Provedor {
    return { id: SEM_CENSURA, listarModelos: async () => [modelo], passo: (p) => passoNoOllama((c, corpo, sinal) => this.pedir(c, corpo, sinal), { think: false, keep_alive: FICA }, modelo, ferramentas, p) };
  }
}
