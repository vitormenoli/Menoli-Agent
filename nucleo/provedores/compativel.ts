import { comEsforco } from '../pensar';
import { conversaPorTexto } from '../vozGoogle';
import { lerSse } from './sse';
import { erroPorStatus, ErroProvedor, type Mensagem, type Passo, type PedidoPasso, type Provedor, type Uso } from './tipos';

export interface OpcoesCompativel {
  id: string;
  url: string;
  chave?: string;
  modelo: string;
  buscar?: typeof fetch;
  /** Os cabeçalhos de cada resposta, certa ou errada: alguns contam o limite de uso. */
  aoResponder?: (ler: (nome: string) => string | null) => void;
}

interface ChamadaCrua { id?: string; type?: string; index?: number; function?: { name?: string; arguments?: string }; [extra: string]: unknown }
interface Delta { content?: string | null; tool_calls?: ChamadaCrua[]; [extra: string]: unknown }

/** Campos de raciocínio que alguns provedores exigem de volta no meio de um turno com ferramentas. */
const RACIOCINIO = ['reasoning_content', 'reasoning', 'reasoning_details'] as const;

/** O catálogo da NVIDIA mistura modelos que não conversam: busca, filtro de segurança, voz e imagem. */
const SEM_CONVERSA = /embed|rerank|retriever|guard|safety|topic-control|reward|clip|gliner|bge-|arctic|parakeet|canary|tts|asr|flux|diffusion|parse|deplot|detector/i;
const conversa = (provedor: string, id: string): boolean => (provedor === 'gemini' ? conversaPorTexto(id) : provedor === 'nvidia' ? !SEM_CONVERSA.test(id) : true);

/** Adaptador para qualquer API no padrão /chat/completions: nuvem, roteadores e modelos locais. */
export class ProvedorCompativel implements Provedor {
  readonly id: string;
  private readonly buscar: typeof fetch;

  constructor(private readonly o: OpcoesCompativel) {
    this.id = o.id;
    this.buscar = o.buscar ?? ((...a) => fetch(...a));
  }

  async listarModelos(sinal: AbortSignal): Promise<string[]> {
    const r = await this.chamar('/models', { signal: sinal });
    const corpo = (await r.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null;
    if (!Array.isArray(corpo?.data)) throw new ErroProvedor('resposta', 'A lista de modelos veio em um formato desconhecido.');
    return corpo.data.map((m) => m.id).filter((id): id is string => typeof id === 'string').map((id) => id.replace(/^models\//, '')).filter((id) => conversa(this.id, id)).sort();
  }

  async passo(p: PedidoPasso): Promise<Passo> {
    const { id, url, modelo } = this.o;
    if (!modelo) throw new ErroProvedor('config', 'Escolha um modelo para esse provedor nas configurações.');
    if (!p.pensar) return this.pedir(p, {});
    const effort = p.pensar === 'muito' ? 'high' : 'low';
    return comEsforco(`${id}|${url}|${modelo}|${effort}`, [id === 'openrouter' ? { reasoning: { effort } } : { reasoning_effort: effort }, {}], (extra) => this.pedir(p, extra), (e) => e instanceof ErroProvedor && e.codigo === 'config');
  }

  private async pedir(p: PedidoPasso, extra: object): Promise<Passo> {
    const temImagem = p.mensagens.some((m) => m.papel === 'usuario' && m.imagens?.length);
    const r = await this.chamar('/chat/completions', {
      method: 'POST',
      signal: p.sinal,
      body: JSON.stringify({
        model: this.o.modelo,
        stream: true,
        stream_options: { include_usage: true },
        ...extra,
        messages: [{ role: 'system', content: p.sistema }, ...p.mensagens.flatMap((m) => this.converter(m))],
        ...(p.ferramentas.length
          ? { tools: p.ferramentas.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: f.parametros } })) }
          : {}),
      }),
    }).catch((e: unknown) => {
      // Cada serviço recusa imagem com um erro diferente, e nenhum deles diz à pessoa o que fazer.
      if (temImagem && e instanceof ErroProvedor && (e.codigo === 'config' || e.codigo === 'modelo')) throw new ErroProvedor(e.codigo, `${e.message.replace(/\.$/, '')}. Pode ser que o modelo ${this.o.modelo} não entenda imagens: escolha outro em Configurações, na aba Cérebro.`);
      throw e;
    });
    if (!r.body) throw new ErroProvedor('resposta', 'O provedor respondeu sem conteúdo.');

    let texto = '';
    let fim: string | null = null;
    let uso: Uso | undefined;
    const chamadas: ChamadaCrua[] = [];
    const raciocinio: Record<string, unknown> = {};
    for await (const dado of lerSse(r.body)) {
      if (dado === '[DONE]') break;
      let ev: { error?: { message?: string; code?: number | string }; choices?: Array<{ delta?: Delta; finish_reason?: string | null }>; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_tokens_details?: { cached_tokens?: number } | null; prompt_cache_hit_tokens?: number } | null };
      try { ev = JSON.parse(dado); } catch { continue; }
      if (ev.error) throw erroPorStatus(Number(ev.error.code) || 500, esconderChaves(ev.error.message ?? '', this.o.chave));
      const lido = ev.usage?.prompt_tokens_details?.cached_tokens ?? ev.usage?.prompt_cache_hit_tokens;
      if (ev.usage) uso = { entrada: ev.usage.prompt_tokens ?? 0, saida: ev.usage.completion_tokens ?? 0, ...(typeof ev.usage.cost === 'number' ? { custoUsd: ev.usage.cost } : {}), ...(typeof lido === 'number' && lido > 0 ? { lido } : {}) };
      const escolha = ev.choices?.[0];
      if (!escolha) continue;
      if (escolha.finish_reason) fim = escolha.finish_reason;
      const d = escolha.delta;
      if (!d) continue;
      if (typeof d.content === 'string' && d.content) {
        texto += d.content;
        p.aoTexto(d.content);
      }
      for (const campo of RACIOCINIO) {
        const v = d[campo];
        if (typeof v === 'string') raciocinio[campo] = ((raciocinio[campo] as string | undefined) ?? '') + v;
        else if (Array.isArray(v)) raciocinio[campo] = [...((raciocinio[campo] as unknown[] | undefined) ?? []), ...v];
      }
      for (const t of d.tool_calls ?? []) juntarChamada(chamadas, t);
    }
    if (fim === 'content_filter') throw new ErroProvedor('recusa', 'O provedor recusou responder a esse pedido.');
    if (!fim) throw new ErroProvedor('rede', 'A resposta foi cortada no meio.');
    if (fim === 'length' && chamadas.length) throw new ErroProvedor('resposta', 'A resposta foi cortada antes de terminar o pedido de ação.');

    const prontas = chamadas.filter((c) => c.function?.name);
    prontas.forEach((c, i) => { c.id ||= `chamada_${i}`; c.type ||= 'function'; delete c.index; });
    return {
      texto,
      chamadas: prontas.map((c) => ({ id: c.id!, nome: c.function!.name!, args: lerArgs(c.function!.arguments) })),
      nativo: { role: 'assistant', content: texto || null, ...raciocinio, ...(prontas.length ? { tool_calls: prontas } : {}) },
      ...(uso ? { uso } : {}),
    };
  }

  private converter(m: Mensagem): object[] {
    if (m.papel === 'usuario') return [{ role: 'user', content: m.imagens?.length ? [{ type: 'text', text: m.texto }, ...m.imagens.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.tipo};base64,${i.dados}` } }))] : m.texto }];
    if (m.papel === 'ferramentas') return m.resultados.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.erro ? `ERRO: ${r.texto}` : r.texto }));
    if (m.nativo?.provedor === this.id) return [m.nativo.dados as object];
    return [{
      role: 'assistant',
      content: m.texto || null,
      ...(m.chamadas.length ? { tool_calls: m.chamadas.map((c) => ({ id: c.id, type: 'function', function: { name: c.nome, arguments: JSON.stringify(c.args ?? {}) } })) } : {}),
    }];
  }

  private async chamar(caminho: string, init: RequestInit): Promise<Response> {
    let r: Response;
    try {
      r = await this.buscar(`${this.o.url}${caminho}`, {
        ...init,
        redirect: 'error',
        headers: { 'content-type': 'application/json', ...(this.o.chave ? { authorization: `Bearer ${this.o.chave}` } : {}) },
      });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw new ErroProvedor('rede', `Não consegui falar com ${new URL(this.o.url).host}. O serviço está ligado?`);
    }
    this.o.aoResponder?.((nome) => r.headers.get(nome));
    if (!r.ok) throw erroPorStatus(r.status, await mensagemDeErro(r, this.o.chave));
    return r;
  }
}

function juntarChamada(lista: ChamadaCrua[], t: ChamadaCrua): void {
  // Alguns servidores não mandam index: um id novo começa outra chamada.
  const pos = t.index ?? (t.id && !lista.some((c) => c.id === t.id) ? lista.length : Math.max(0, lista.length - 1));
  const atual = (lista[pos] ??= { function: { name: '', arguments: '' } });
  const { function: f, ...extras } = t;
  for (const [k, v] of Object.entries(extras)) if (v !== null && v !== undefined && v !== '') atual[k] = v;
  atual.function!.name = (atual.function!.name ?? '') + (f?.name ?? '');
  atual.function!.arguments = (atual.function!.arguments ?? '') + (f?.arguments ?? '');
}

function lerArgs(cru: string | undefined): unknown {
  if (!cru?.trim()) return {};
  try { return JSON.parse(cru); } catch { return null; }
}

async function mensagemDeErro(r: Response, chave?: string): Promise<string> {
  const cru = (await r.text().catch(() => '')).slice(0, 4000);
  let msg = cru;
  try {
    const j = JSON.parse(cru) as { error?: { message?: string } | string; detail?: unknown; message?: string } | Array<{ error?: { message?: string } }>;
    const o = Array.isArray(j) ? j[0] : j;
    const e = o?.error;
    msg = typeof e === 'string' ? e : e?.message ?? (o && 'message' in o ? o.message : undefined) ?? '';
  } catch { if (/<html/i.test(cru)) msg = ''; }
  return esconderChaves(msg, chave);
}

/** Troca o que tem cara de chave de API, sem mexer no resto do texto. Exige um número no meio: "skateboarding" não é chave. */
export const tirarChaves = (texto: string): string => texto.replace(/\b(?:sk|gsk|nvapi|xai|AIza|gh[opsu]|github_pat|glpat|xox[abps]|pk)[-_]?[A-Za-z0-9_-]{16,}/g, (t) => (/\d/.test(t) ? '[chave]' : t));

/** Alguns provedores repetem parte da chave no erro. Ela não pode chegar à tela nem ao registro. */
export function esconderChaves(texto: string, chave?: string): string {
  const semChave = chave && chave.length > 5 ? texto.replaceAll(chave, '[chave]') : texto;
  return semChave.replace(/\b(?:sk|gsk|nvapi|xai|key|AIza|ghp|pk)[-_]?[A-Za-z0-9*_-]{8,}/g, '[chave]').replace(/\s+/g, ' ').trim();
}
