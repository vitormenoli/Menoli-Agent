import { esconderChaves, ProvedorCompativel } from './compativel';
import { ErroProvedor, erroPorStatus, type Mensagem, type Passo, type PedidoPasso, type Provedor, type Uso } from './tipos';

/**
 * Cabe a conversa com as ferramentas sem ocupar a placa à toa. Alguns modelos pedem 64 mil por conta própria.
 * Sem dizer isto, vale a configuração do Ollama, que de fábrica é 4 mil em placa com menos de 24 GB e corta o começo do pedido sem avisar: https://docs.ollama.com/context-length
 */
export const CONTEXTO = 16_384;

interface Fala { content?: string; thinking?: string; tool_calls?: Array<{ function?: { name?: string; arguments?: unknown } }> }
interface Trecho { message?: Fala; done?: boolean; done_reason?: string; prompt_eval_count?: number; eval_count?: number; error?: string }
interface Aberto { name?: string; size?: number; size_vram?: number }
type Pedir = (caminho: string, corpo: unknown, sinal: AbortSignal) => Promise<Response>;

/** Um passo pela API do próprio Ollama. A que imita a OpenAI não aceita o tamanho do contexto. */
export async function passoNoOllama(pedir: Pedir, opcoes: { think?: boolean | string; keep_alive?: string }, modelo: string, comFerramentas: boolean, p: PedidoPasso, palavras?: number): Promise<Passo> {
  const r = await pedir('/api/chat', {
    model: modelo, stream: true, ...(p.semPensar ? { think: false } : {}), ...opcoes, options: { num_ctx: CONTEXTO, ...(palavras ? { num_predict: palavras } : {}) },
    messages: [{ role: 'system', content: p.sistema }, ...p.mensagens.flatMap(converter)],
    ...(comFerramentas && p.ferramentas.length ? { tools: p.ferramentas.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: f.parametros } })) } : {}),
  }, p.sinal);
  if (!r.body) throw new ErroProvedor('resposta', 'O modelo respondeu sem conteúdo.');
  let texto = '';
  let pensou = '';
  let uso: Uso | undefined;
  let acabou = false;
  let cortado = false;
  const cruas: NonNullable<Fala['tool_calls']> = [];
  for await (const t of linhas(r.body)) {
    if (t.error) throw new ErroProvedor('servidor', `O Ollama parou: ${t.error.slice(0, 200)}`);
    const parte = t.message?.content;
    if (parte) { texto += parte; p.aoTexto(parte); }
    pensou += t.message?.thinking ?? '';
    for (const c of t.message?.tool_calls ?? []) if (c.function?.name) cruas.push(c);
    if (t.done) { acabou = true; cortado = t.done_reason === 'length'; uso = { entrada: t.prompt_eval_count ?? 0, saida: t.eval_count ?? 0 }; }
  }
  if (!acabou) throw new ErroProvedor('rede', 'A resposta foi cortada no meio.');
  return {
    texto,
    chamadas: cruas.map((c, i) => ({ id: `chamada_${p.mensagens.length}_${i}`, nome: c.function!.name!, args: c.function!.arguments ?? {} })),
    // Quem raciocina precisa receber de volta o que pensou para continuar o mesmo pedido.
    nativo: { role: 'assistant', content: texto, ...(pensou ? { thinking: pensou } : {}), ...(cruas.length ? { tool_calls: cruas } : {}) },
    ...(uso ? { uso } : {}),
    ...(cortado ? { cortado } : {}),
  };
}

/** O Ollama como cérebro comum. Se no endereço houver outro servidor no padrão da OpenAI, usa esse padrão. */
export class ProvedorOllama implements Provedor {
  readonly id = 'ollama';
  private readonly padrao: ProvedorCompativel;
  private readonly buscar: typeof fetch;

  constructor(private readonly o: { url: string; modelo: string; chave?: string; buscar?: typeof fetch }) {
    this.padrao = new ProvedorCompativel({ id: 'ollama', ...o });
    this.buscar = o.buscar ?? ((...a) => fetch(...a));
  }

  listarModelos(sinal: AbortSignal): Promise<string[]> { return this.padrao.listarModelos(sinal); }

  async passo(p: PedidoPasso): Promise<Passo> {
    const { modelo } = this.o;
    if (!modelo) throw new ErroProvedor('config', 'Escolha um modelo para esse provedor nas configurações.');
    const think = p.pensar && !p.semPensar ? await this.quanto(p.pensar, modelo, p.sinal) : undefined;
    const tentar = (comFerramentas: boolean) => passoNoOllama((c, corpo, sinal) => this.pedir(c, corpo, sinal), think === undefined ? {} : { think }, modelo, comFerramentas, p);
    try {
      return await tentar(true);
    } catch (e) {
      if (e instanceof SemOllama) return this.padrao.passo(p);
      if (e instanceof ErroProvedor && e.codigo === 'config') {
        // Sem ferramentas ele ainda conversa, que é melhor do que não responder.
        if (/does not support tools/i.test(e.message)) return tentar(false);
        if (p.mensagens.some((m) => m.papel === 'usuario' && m.imagens?.length)) throw new ErroProvedor(e.codigo, `${e.message.replace(/\.$/, '')}. Pode ser que o modelo ${modelo} não entenda imagens: escolha outro em Configurações, na aba Cérebro.`);
      }
      throw e;
    }
  }

  /** O Ollama guarda o que já leu. Se o pedido chega com o mesmo começo, ele só lê o que falta. */
  async adiantar(p: PedidoPasso): Promise<void> {
    const { modelo } = this.o;
    const think = p.pensar ? await this.quanto(p.pensar, modelo, p.sinal) : undefined;
    await passoNoOllama((c, corpo, sinal) => this.pedir(c, corpo, sinal), think === undefined ? {} : { think }, modelo, true, p, 1);
  }

  async carregar(sinal: AbortSignal): Promise<boolean> {
    const { modelo } = this.o;
    if (!modelo) return false;
    const prontos = await this.abertos(sinal);
    if (!prontos || this.este(prontos)) return false;
    await (await this.pedir('/api/chat', { model: modelo, messages: [], stream: false, options: { num_ctx: CONTEXTO } }, sinal)).text();
    return true;
  }

  async naPlaca(sinal: AbortSignal): Promise<number | null> {
    const m = this.este((await this.abertos(sinal)) ?? []);
    return m?.size && typeof m.size_vram === 'number' ? Math.min(1, m.size_vram / m.size) : null;
  }

  private este(abertos: readonly Aberto[]): Aberto | undefined { return abertos.find((m) => m.name === this.o.modelo || m.name === `${this.o.modelo}:latest`); }
  private async abertos(sinal: AbortSignal): Promise<Aberto[] | null> {
    const r = await this.buscar(`${this.base()}/api/ps`, { redirect: 'error', signal: sinal, headers: this.cabecalhos() });
    const lista = r.ok ? ((await r.json()) as { models?: Aberto[] }).models : undefined;
    return Array.isArray(lista) ? lista : null;
  }

  /** Cada modelo diz o que aceita: ligar e desligar, ou níveis. Os que não raciocinam só aceitam desligado. https://docs.ollama.com/capabilities/thinking */
  private async quanto(pensar: 'rapido' | 'muito', modelo: string, sinal: AbortSignal): Promise<boolean | string | undefined> {
    const chave = `${this.base()}|${modelo}`;
    let valores = VALORES.get(chave);
    if (!valores) {
      const r = await this.buscar(`${this.base()}/api/show`, { method: 'POST', redirect: 'error', signal: sinal, headers: this.cabecalhos(), body: JSON.stringify({ model: modelo }) }).catch(() => null);
      const lista = r?.ok ? ((await r.json().catch(() => null)) as { thinking?: { values?: unknown } } | null)?.thinking?.values : null;
      if (r && !r.ok) await r.body?.cancel();
      // As versões antigas não dizem nada: ali só o gpt-oss tem níveis.
      valores = Array.isArray(lista) ? lista : /gpt-oss/i.test(modelo) ? ['low', 'medium', 'high'] : [false];
      if (r) VALORES.set(chave, valores);
    }
    return (pensar === 'muito' ? ['high', true] : [false, 'low']).find((x) => valores.includes(x)) as boolean | string | undefined;
  }

  private base(): string { return this.o.url.replace(/\/+$/, '').replace(/\/v1$/, ''); }
  private cabecalhos(): Record<string, string> { return { 'content-type': 'application/json', ...(this.o.chave ? { authorization: `Bearer ${this.o.chave}` } : {}) }; }

  private async pedir(caminho: string, corpo: unknown, sinal: AbortSignal): Promise<Response> {
    let r: Response;
    try {
      r = await this.buscar(`${this.base()}${caminho}`, { method: 'POST', redirect: 'error', signal: sinal, headers: this.cabecalhos(), body: JSON.stringify(corpo) });
    } catch (e) {
      if (sinal.aborted) throw e;
      throw new ErroProvedor('rede', `Não consegui falar com ${new URL(this.o.url).host}. O Ollama está ligado?`);
    }
    if (r.ok) {
      // O Ollama responde uma linha por trecho (x-ndjson). Alguns programas dizem 200 até para o endereço que não conhecem.
      if (/event-stream|^application\/json\b/i.test(r.headers.get('content-type') ?? '')) { await r.body?.cancel(); throw new SemOllama(); }
      return r;
    }
    const erro = ((await r.json().catch(() => null)) as { error?: unknown } | null)?.error;
    // O Ollama sempre explica em um texto. Um 404 sem ele quer dizer que quem atende ali é outro programa.
    if ((r.status === 404 || r.status === 405) && typeof erro !== 'string') throw new SemOllama();
    throw erroPorStatus(r.status, esconderChaves(typeof erro === 'string' ? erro : '', this.o.chave));
  }
}

class SemOllama extends Error {}
/** O que cada modelo aceita no campo `think`. */
const VALORES = new Map<string, readonly unknown[]>();

function converter(m: Mensagem): object[] {
  if (m.papel === 'usuario') return [{ role: 'user', content: m.texto, ...(m.imagens?.length ? { images: m.imagens.map((i) => i.dados) } : {}) }];
  if (m.papel === 'ferramentas') return m.resultados.map((r) => ({ role: 'tool', tool_name: r.nome, content: r.erro ? `ERRO: ${r.texto}` : r.texto }));
  if (m.nativo?.provedor === 'ollama' || m.nativo?.provedor === 'sem-censura') return [m.nativo.dados as object];
  return [{ role: 'assistant', content: m.texto, ...(m.chamadas.length ? { tool_calls: m.chamadas.map((c) => ({ function: { name: c.nome, arguments: c.args ?? {} } })) } : {}) }];
}

async function* linhas(corpo: ReadableStream<Uint8Array>): AsyncGenerator<Trecho> {
  const leitor = corpo.getReader();
  const ler = new TextDecoder();
  let resto = '';
  try {
    // Sem "for await": o navegador do iPhone não percorre um corpo assim.
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      resto += ler.decode(value, { stream: true });
      const partes = resto.split('\n');
      resto = partes.pop()!;
      for (const x of partes) if (x.trim()) yield JSON.parse(x) as Trecho;
    }
  } finally { await leitor.cancel().catch(() => undefined); }
  if (resto.trim()) yield JSON.parse(resto) as Trecho;
}
