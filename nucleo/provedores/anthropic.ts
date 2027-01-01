import Anthropic from '@anthropic-ai/sdk';
import { comEsforco } from '../pensar';
import { esconderChaves } from './compativel';
import { erroPorStatus, ErroProvedor, type Mensagem, type Passo, type PedidoPasso, type Provedor } from './tipos';

type Bloco = Anthropic.ContentBlockParam;
/** O que o Claude respondeu, e a marca de tudo que ele tinha lido até ali. */
interface Nativo { conteudo: Bloco[]; marca: string }
type Jeito = Pick<Anthropic.MessageStreamParams, 'thinking' | 'output_config'>;

/** O padrão muda por modelo, "médio" ou "alto", então "muito" pede o degrau acima dos dois. Os antigos não conhecem um, ou nenhum. */
const JEITOS: Record<'rapido' | 'muito', Jeito[]> = {
  rapido: [{ output_config: { effort: 'low' } }, {}],
  muito: [{ thinking: { type: 'adaptive' }, output_config: { effort: 'xhigh' } }, { thinking: { type: 'adaptive' }, output_config: { effort: 'high' } }, {}],
};
const pensamento = (b: Bloco): boolean => b.type === 'thinking' || b.type === 'redacted_thinking';

/** Um número para um texto. Não protege nada: só diz se é o mesmo de antes. */
function resumir(texto: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** Claude pela API oficial, com o SDK da Anthropic. */
export class ProvedorAnthropic implements Provedor {
  readonly id = 'anthropic';
  private readonly cliente: Anthropic;

  constructor(private readonly chave: string, private readonly modelo: string, baseURL = 'https://api.anthropic.com', private readonly aoResponder?: (ler: (nome: string) => string | null) => void, buscar?: typeof fetch) {
    // authToken nulo impede o SDK de pegar outro login do ambiente sem a pessoa saber.
    this.cliente = new Anthropic({ apiKey: chave, authToken: null, baseURL, maxRetries: 1, ...(buscar ? { fetch: buscar, dangerouslyAllowBrowser: true } : {}) });
  }

  async listarModelos(sinal: AbortSignal): Promise<string[]> {
    try {
      const ids: string[] = [];
      for await (const m of this.cliente.models.list({ limit: 100 }, { signal: sinal })) ids.push(m.id);
      return ids;
    } catch (e) {
      throw this.traduzir(e);
    }
  }

  async passo(p: PedidoPasso): Promise<Passo> {
    if (!this.modelo) throw new ErroProvedor('config', 'Escolha um modelo do Claude nas configurações.');
    if (!p.pensar) return this.pedir(p, {});
    return comEsforco(`anthropic|${this.modelo}|${p.pensar}`, JEITOS[p.pensar], (jeito) => this.pedir(p, jeito), (e) => e instanceof ErroProvedor && e.codigo === 'config');
  }

  private async pedir(p: PedidoPasso, jeito: Jeito): Promise<Passo> {
    let m: Anthropic.Message;
    const { mensagens, marca } = this.montar(p);
    try {
      const fluxo = this.cliente.messages.stream({
        model: this.modelo,
        // O raciocínio conta aqui. Só o que ele escreve é cobrado.
        max_tokens: jeito.thinking ? 64_000 : 32_000,
        ...jeito,
        // O começo igual ao do pedido anterior sai mais rápido e bem mais barato.
        cache_control: { type: 'ephemeral' },
        system: p.sistema,
        messages: mensagens,
        ...(p.ferramentas.length ? { tools: p.ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: { ...f.parametros } })) } : {}),
      }, { signal: p.sinal });
      fluxo.on('text', (t) => p.aoTexto(t));
      m = await fluxo.finalMessage();
      const { response } = fluxo;
      if (response) this.aoResponder?.((nome) => response.headers.get(nome));
    } catch (e) {
      if (p.sinal.aborted) throw e;
      throw this.traduzir(e);
    }
    if (m.stop_reason === 'refusal') throw new ErroProvedor('recusa', 'O Claude preferiu não responder a esse pedido.');
    const texto = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const usos = m.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (usos.length && m.stop_reason !== 'tool_use') throw new ErroProvedor('resposta', 'A resposta foi cortada antes de terminar o pedido de ação.');
    return {
      texto,
      chamadas: usos.map((u) => ({ id: u.id, nome: u.name, args: u.input })),
      nativo: { conteudo: m.content as Bloco[], marca } satisfies Nativo,
      uso: { entrada: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0), saida: m.usage.output_tokens, ...(m.usage.cache_read_input_tokens ? { lido: m.usage.cache_read_input_tokens } : {}), ...(m.usage.cache_creation_input_tokens ? { guardado: m.usage.cache_creation_input_tokens } : {}) },
    };
  }

  /**
   * O raciocínio só vale na conversa em que nasceu: com outra ferramenta aberta ou um pedaço antigo encolhido, a API recusa o pedido inteiro.
   * Por isso cada resposta guarda a marca do que veio antes dela, e o raciocínio só volta se tudo estiver igual.
   */
  private montar(p: PedidoPasso): { mensagens: Anthropic.MessageParam[]; marca: string } {
    let marca = resumir(JSON.stringify([this.modelo, p.sistema, p.ferramentas.map((f) => JSON.stringify([f.nome, f.descricao, f.parametros])).sort()]));
    const mensagens = p.mensagens.map((x) => {
      const m = this.converter(x);
      if (x.papel === 'assistente' && x.nativo?.provedor === this.id && Array.isArray(m.content)) {
        const vale = (x.nativo.dados as Nativo).marca === marca;
        const semPensar = m.content.filter((b) => !pensamento(b));
        marca = resumir(marca + JSON.stringify(semPensar));
        return vale ? m : { role: 'assistant' as const, content: semPensar.length ? semPensar : [{ type: 'text' as const, text: '(sem texto)' }] };
      }
      marca = resumir(marca + JSON.stringify(m));
      return m;
    });
    return { mensagens, marca };
  }

  private converter(m: Mensagem): Anthropic.MessageParam {
    if (m.papel === 'usuario') return { role: 'user', content: m.imagens?.length ? [...m.imagens.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.tipo, data: i.dados } })), { type: 'text' as const, text: m.texto }] : m.texto };
    if (m.papel === 'ferramentas') return { role: 'user', content: m.resultados.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.texto, is_error: r.erro })) };
    // Dentro do mesmo turno, o conteúdo volta intacto, com os blocos de raciocínio.
    if (m.nativo?.provedor === this.id) return { role: 'assistant', content: (m.nativo.dados as Nativo).conteudo };
    return { role: 'assistant', content: [...(m.texto ? [{ type: 'text' as const, text: m.texto }] : []), ...m.chamadas.map((c) => ({ type: 'tool_use' as const, id: c.id.replace(/[^\w-]/g, '_'), name: c.nome, input: c.args ?? {} }))] };
  }

  private traduzir(e: unknown): Error {
    if (e instanceof Anthropic.APIConnectionError) return new ErroProvedor('rede', 'Não consegui falar com a API do Claude. A internet está funcionando?');
    if (e instanceof Anthropic.APIError && e.headers) { const { headers } = e; this.aoResponder?.((nome) => headers.get(nome)); }
    if (e instanceof Anthropic.APIError && e.status) return erroPorStatus(e.status, esconderChaves(e.message, this.chave));
    return new ErroProvedor('servidor', 'A API do Claude respondeu de um jeito inesperado.');
  }
}
