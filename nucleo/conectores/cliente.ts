import type { EsquemaDeFora } from '../esquema';
import { limparEsquema, semControle } from './esquema';
import type { ComandoPronto } from './prontos';
import { nomeParaCitar, semNomeRepetido, type RecursoDoConector } from './recursos';

/**
 * A conversa com um servidor MCP, sem saber se do outro lado há um programa ou um site.
 * Fala a versão de julho de 2026, em que cada pedido anda sozinho, e a de antes, que começa com uma apresentação.
 */
export const VERSAO_NOVA = '2026-07-28';
/** Da mais nova para a mais antiga. A primeira é a que ele propõe. */
export const VERSOES_ANTIGAS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export type Epoca = 'nova' | 'antiga';

type Obj = Record<string, unknown>;
export interface Pedido { jsonrpc: '2.0'; id: number; method: string; params: Obj }
export interface Aviso { jsonrpc: '2.0'; method: string; params?: Obj }
export interface ErroRpc { code: number; message: string; data?: unknown }
export type Resposta = { result: Obj } | { error: ErroRpc };

/** Como a mensagem viaja: pela entrada de um programa ou pela internet. */
export interface Canal {
  /** Com que versão os pedidos saem. Quem muda é o cliente, quando os dois se entendem. */
  versao: string;
  epoca: Epoca;
  pedir(p: Pedido, sinal: AbortSignal, cabecalhos?: Record<string, string>): Promise<Resposta>;
  avisar(a: Aviso): Promise<void>;
  /** O que chega sem ninguém ter pedido. */
  aoAvisar?: (a: Aviso) => void;
  /** Alguns programas antigos caem com uma pergunta que não conhecem. Abre de novo para tentar do jeito antigo. */
  reabrir?(): Promise<void>;
  /** Este canal repete valores no cabeçalho, para quem está no meio do caminho ler. */
  repete?: boolean;
  fechar(): void;
}

/** Por que o conector não respondeu. `entrar`: quer que a pessoa se identifique. `sessao`: esqueceu a conversa. */
export type MotivoDoConector = 'caiu' | 'demorou' | 'entrar' | 'negado' | 'sessao' | 'versao' | 'pede' | 'recusou' | 'resposta' | 'endereco' | 'cancelado';
export class ErroDoConector extends Error {
  constructor(readonly motivo: MotivoDoConector, mensagem: string, readonly codigo?: number) { super(mensagem); this.name = 'ErroDoConector'; }
}

export interface AcaoDoConector {
  nome: string;
  titulo: string;
  descricao: string;
  esquema: EsquemaDeFora;
  /** O próprio conector diz que só consulta. É a palavra dele. */
  soLe: boolean;
  /** O próprio conector avisa que apaga ou muda algo que já existe. */
  apaga: boolean;
  /** Campos que também vão no cabeçalho do pedido: o caminho até o campo e o nome. */
  repetir?: Array<{ caminho: string[]; nome: string }>;
  /** Não é uma ação dele: é o jeito de a IA ver os arquivos e dados que ele oferece. */
  recurso?: 'listar' | 'ler';
}
export interface RespostaDaAcao { texto: string; imagens: Array<{ tipo: string; dados: string }>; erro: boolean }

const P = 'io.modelcontextprotocol/';
/** Quanto ele espera a primeira resposta antes de tentar também do jeito antigo. */
const CALADO_MS = 5000;
const MAX_ACOES = 128;
const MAX_FOLHAS = 20;
const MAX_IMAGENS = 4;
const MAX_PRONTOS = 60;
const MAX_CAMPOS = 12;
const MAX_RECURSOS = 300;
const obj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

export class ClienteMcp {
  private numero = 0;
  private capacidades: Obj = {};
  servidor = { nome: '', versao: '' };
  /** O conector avisou que as ações dele mudaram. */
  aoMudar?: () => void;

  constructor(private readonly canal: Canal, private readonly quem: { name: string; version: string }) {
    canal.aoAvisar = (a) => { if (/^notifications\/(?:tools|prompts|resources)\/list_changed$/.test(a.method)) this.aoMudar?.(); };
  }

  get epoca(): Epoca { return this.canal.epoca; }

  /** Descobre que versão os dois falam. `lembrada` é a da última vez, para não perguntar à toa. */
  async ligar(sinal: AbortSignal, lembrada?: Epoca): Promise<void> {
    if (lembrada === 'antiga') {
      try { return await this.apresentar(sinal); } catch (e) { if (!(e instanceof ErroDoConector) || e.motivo !== 'recusou') throw e; }
    }
    this.canal.epoca = 'nova';
    this.canal.versao = VERSAO_NOVA;
    const nova = this.descobrir(sinal);
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const calado = new Promise<'calado'>((ok) => { relogio = setTimeout(() => ok('calado'), CALADO_MS); });
    try {
      if (await Promise.race([nova, calado]) !== 'calado') return;
    } catch (e) {
      const antiga = this.jeitoAntigo(e);
      if (!antiga) throw e;
      if (e instanceof ErroDoConector && e.motivo === 'caiu') { if (!this.canal.reabrir) throw e; await this.canal.reabrir(); }
      return await this.apresentar(sinal, antiga);
    } finally { clearTimeout(relogio); }
    // Pode ser um programa ainda baixando ou um antigo que ignora o que não conhece. Quem responder primeiro decide.
    try {
      const antiga = await Promise.any([nova.then(() => null), this.propor(sinal, VERSOES_ANTIGAS[0]!)]);
      if (antiga) await this.combinar(antiga);
    } catch (e) { throw e instanceof AggregateError ? e.errors.at(-1) as Error : e; }
  }

  private async descobrir(sinal: AbortSignal): Promise<void> {
    const r = await this.perguntar('server/discover', {}, sinal, 'nova');
    const versoes = Array.isArray(r.supportedVersions) ? r.supportedVersions : [];
    if (!versoes.includes(VERSAO_NOVA)) throw new ErroDoConector('versao', JSON.stringify(versoes.filter((v) => typeof v === 'string').slice(0, 20)), -32022);
    this.capacidades = obj(r.capabilities) ? r.capabilities : {};
    this.anotarServidor(obj(r._meta) ? r._meta[`${P}serverInfo`] : undefined);
  }

  /** A versão antiga para propor, ou nulo quando não adianta tentar do jeito antigo. */
  private jeitoAntigo(e: unknown): string | null {
    if (!(e instanceof ErroDoConector)) return null;
    if (e.motivo === 'versao') return VERSOES_ANTIGAS.find((v) => e.message.includes(v)) ?? null;
    return e.motivo === 'recusou' || e.motivo === 'resposta' || e.motivo === 'caiu' || e.motivo === 'sessao' ? VERSOES_ANTIGAS[0]! : null;
  }

  private propor(sinal: AbortSignal, versao: string): Promise<Obj> {
    return this.perguntar('initialize', { protocolVersion: versao, capabilities: {}, clientInfo: this.quem }, sinal, 'antiga');
  }
  private async apresentar(sinal: AbortSignal, versao = VERSOES_ANTIGAS[0]!): Promise<void> {
    this.canal.epoca = 'antiga';
    this.canal.versao = versao;
    await this.combinar(await this.propor(sinal, versao));
  }
  private async combinar(r: Obj): Promise<void> {
    const combinada = texto(r.protocolVersion);
    if (!VERSOES_ANTIGAS.includes(combinada)) throw new ErroDoConector('versao', combinada.slice(0, 40));
    this.canal.epoca = 'antiga';
    this.canal.versao = combinada;
    this.capacidades = obj(r.capabilities) ? r.capabilities : {};
    this.anotarServidor(r.serverInfo);
    await this.canal.avisar({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  private anotarServidor(v: unknown): void {
    if (obj(v)) this.servidor = { nome: semControle(texto(v.title) || texto(v.name), 60), versao: semControle(texto(v.version), 40) };
  }

  private async perguntar(method: string, params: Obj, sinal: AbortSignal, epoca: Epoca = this.canal.epoca, cabecalhos?: Record<string, string>): Promise<Obj> {
    const id = ++this.numero;
    const meta = epoca === 'nova' ? { _meta: { [`${P}protocolVersion`]: VERSAO_NOVA, [`${P}clientInfo`]: this.quem, [`${P}clientCapabilities`]: {} } } : {};
    let r: Resposta;
    try { r = await this.canal.pedir({ jsonrpc: '2.0', id, method, params: { ...params, ...meta } }, sinal, cabecalhos); } catch (e) {
      // Na internet, a versão nova cancela só de fechar o pedido. Nos outros casos, é preciso avisar.
      if (sinal.aborted && method !== 'initialize' && !(this.canal.repete && epoca === 'nova')) void this.canal.avisar({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'cancelado' } }).catch(() => undefined);
      throw e;
    }
    if ('error' in r) {
      const { code, message, data } = r.error;
      if (code === -32022) throw new ErroDoConector('versao', JSON.stringify(obj(data) ? data.supported ?? [] : []).slice(0, 400), code);
      if (code === -32021) throw new ErroDoConector('pede', 'O conector precisa de uma função do MCP que eu ainda não tenho.', code);
      throw new ErroDoConector('recusou', semControle(texto(message), 600) || 'sem explicação', code);
    }
    const tipo = r.result.resultType;
    if (tipo === 'input_required') {
      const pedidos = obj(r.result.inputRequests) ? Object.values(r.result.inputRequests) : [];
      const frase = pedidos.map((x) => (obj(x) && obj(x.params) ? texto(x.params.message) : '')).find(Boolean);
      throw new ErroDoConector('pede', frase ? `O conector pediu: ${semControle(frase, 300)}` : 'O conector pediu uma informação no meio da ação.');
    }
    if (tipo !== undefined && tipo !== 'complete') throw new ErroDoConector('resposta', 'O conector respondeu de um jeito que eu não conheço.');
    return r.result;
  }

  /** Folheia uma lista dele até o fim, ou até `cabe` dizer que chega. */
  private async folhear(method: string, chave: string, sinal: AbortSignal, cabe: (cru: unknown) => boolean): Promise<void> {
    let cursor: string | undefined;
    for (let n = 0; n < MAX_FOLHAS; n++) {
      let r: Obj;
      try { r = await this.perguntar(method, cursor === undefined ? {} : { cursor }, sinal); } catch (e) {
        if (e instanceof ErroDoConector && e.codigo === -32601) return;
        throw e;
      }
      for (const cru of Array.isArray(r[chave]) ? r[chave] : []) if (!cabe(cru)) return;
      if (typeof r.nextCursor !== 'string' || r.nextCursor === cursor) return;
      cursor = r.nextCursor;
    }
  }

  async acoes(sinal: AbortSignal): Promise<AcaoDoConector[]> {
    const lista: AcaoDoConector[] = [];
    const vistas = new Set<string>();
    const por = (a: AcaoDoConector | null): boolean => { if (a && !vistas.has(a.nome) && lista.length < MAX_ACOES) { vistas.add(a.nome); lista.push(a); } return lista.length < MAX_ACOES; };
    if (obj(this.capacidades.tools) || this.canal.epoca === 'antiga') await this.folhear('tools/list', 'tools', sinal, (cru) => por(lerAcao(cru, this.canal.repete === true)));
    // Muitos dizem que têm recursos e não têm nenhum: duas ações que não servem só pesariam em todo pedido.
    if (obj(this.capacidades.resources) && (await this.recursos(sinal, 1).catch(() => [])).length) for (const a of DOS_RECURSOS) por(a);
    return lista;
  }

  /** Os pedidos que ele já traz escritos. */
  async prontos(sinal: AbortSignal): Promise<ComandoPronto[]> {
    const lista: ComandoPronto[] = [];
    if (obj(this.capacidades.prompts)) await this.folhear('prompts/list', 'prompts', sinal, (cru) => {
      const p = lerPronto(cru);
      if (p && !lista.some((x) => x.nome === p.nome)) lista.push(p);
      return lista.length < MAX_PRONTOS;
    });
    return lista;
  }
  async pronto(nome: string, valores: Record<string, string>, sinal: AbortSignal): Promise<string> {
    const r = await this.perguntar('prompts/get', { name: nome, arguments: valores }, sinal);
    const falas = (Array.isArray(r.messages) ? r.messages : []).filter(obj).map((m) => {
      const { texto: t, imagens } = lerResposta({ content: Array.isArray(m.content) ? m.content : [m.content] });
      return { dela: m.role !== 'assistant', texto: [t, imagens.length ? '[Uma imagem, que não veio junto.]' : ''].filter(Boolean).join('\n') };
    }).filter((m) => m.texto);
    if (!falas.length) throw new ErroDoConector('resposta', 'O conector mandou este comando vazio.');
    return falas.length === 1 ? falas[0]!.texto : falas.map((m) => `${m.dela ? 'Pessoa' : 'Assistente'}: ${m.texto}`).join('\n\n');
  }

  /** Os recursos, um por linha, com o endereço que serve para ler. */
  private async recursos(sinal: AbortSignal, maximo: number): Promise<string[]> {
    const lista: string[] = [];
    for (const [metodo, chave, uri] of [['resources/list', 'resources', 'uri'], ['resources/templates/list', 'resourceTemplates', 'uriTemplate']] as const) {
      if (lista.length < maximo) await this.folhear(metodo, chave, sinal, (cru) => {
        const onde = obj(cru) ? semControle(texto(cru[uri]), 500) : '';
        if (obj(cru) && onde) lista.push(`${uri === 'uri' ? '' : '(preencha o que está entre chaves) '}${onde}: ${semControle(texto(cru.title) || texto(cru.name), 100)}${cru.description ? `. ${semControle(texto(cru.description), 200)}` : ''}`);
        return lista.length < maximo;
      });
    }
    return lista;
  }

  /** O que dá para citar com @: só o que já tem um endereço pronto. */
  async paraCitar(sinal: AbortSignal): Promise<RecursoDoConector[]> {
    const lista = new Map<string, RecursoDoConector>();
    if (obj(this.capacidades.resources)) await this.folhear('resources/list', 'resources', sinal, (cru) => {
      const uri = obj(cru) ? texto(cru.uri) : '';
      // Um endereço comprido demais não caberia no pedido, e um com letra invisível enganaria quem lê.
      if (obj(cru) && uri && uri.length <= 500 && semControle(uri, 600) === uri && !lista.has(uri)) lista.set(uri, { uri, nome: nomeParaCitar(semControle(texto(cru.title) || texto(cru.name), 100)) || nomeParaCitar(uri), descricao: semControle(texto(cru.description), 160) });
      return lista.size < MAX_RECURSOS;
    });
    return semNomeRepetido([...lista.values()]);
  }

  async usar(a: Pick<AcaoDoConector, 'nome' | 'repetir' | 'recurso'>, args: Obj, sinal: AbortSignal): Promise<RespostaDaAcao> {
    if (a.recurso === 'listar') return { texto: (await this.recursos(sinal, MAX_RECURSOS)).join('\n') || 'Nenhum recurso agora.', imagens: [], erro: false };
    if (a.recurso === 'ler') {
      const { contents } = await this.perguntar('resources/read', { uri: texto(args.uri) }, sinal);
      return lerResposta({ content: (Array.isArray(contents) ? contents : []).map((resource) => ({ type: 'resource', resource })) });
    }
    const cabecalhos = this.canal.repete && this.canal.epoca === 'nova' ? repetidos(a.repetir ?? [], args) : undefined;
    return lerResposta(await this.perguntar('tools/call', { name: a.nome, arguments: args }, sinal, this.canal.epoca, cabecalhos));
  }

  fechar(): void { this.canal.fechar(); }
}

const DOS_RECURSOS: AcaoDoConector[] = [
  { nome: 'listar_recursos', titulo: 'Listar os recursos', descricao: 'Mostra os recursos deste conector (arquivos, páginas, dados), cada um com o endereço para ler.', esquema: limparEsquema({ type: 'object', properties: {} }), soLe: true, apaga: false, recurso: 'listar' },
  { nome: 'ler_recurso', titulo: 'Ler um recurso', descricao: 'Lê um recurso deste conector pelo endereço que veio na lista.', esquema: limparEsquema({ type: 'object', properties: { uri: { type: 'string', description: 'O endereço, como veio na lista' } }, required: ['uri'] }), soLe: true, apaga: false, recurso: 'ler' },
];

function lerPronto(v: unknown): ComandoPronto | null {
  if (!obj(v)) return null;
  const serve = (n: string): boolean => n !== '' && n.length <= 128 && semControle(n, 200) === n;
  const nome = texto(v.name);
  const campos = (Array.isArray(v.arguments) ? v.arguments : []).filter(obj).map((c) => ({ nome: texto(c.name), titulo: semControle(texto(c.title), 60) || texto(c.name), descricao: semControle(texto(c.description), 200), precisa: c.required === true }));
  // Um campo que ele exige e eu não consigo mostrar deixaria o comando sem jeito de rodar.
  if (!serve(nome) || campos.length > MAX_CAMPOS || !campos.every((c) => serve(c.nome))) return null;
  return { nome, titulo: semControle(texto(v.title), 80) || nome, descricao: semControle(texto(v.description), 200), campos };
}

function lerAcao(v: unknown, repete: boolean): AcaoDoConector | null {
  if (!obj(v)) return null;
  const nome = texto(v.name);
  if (!nome || nome.length > 128 || semControle(nome, 200) !== nome || !obj(v.inputSchema)) return null;
  const notas = obj(v.annotations) ? v.annotations : {};
  const repetir = repete ? paraRepetir(v.inputSchema) : [];
  // A regra do padrão: uma anotação errada tira só esta ação da lista.
  if (repetir === null) return null;
  const titulo = semControle(texto(v.title) || texto(notas.title), 80) || nome;
  return {
    nome, titulo, descricao: semControle(texto(v.description), 700), esquema: limparEsquema(v.inputSchema),
    soLe: notas.readOnlyHint === true, apaga: notas.readOnlyHint !== true && notas.destructiveHint === true,
    ...(repetir.length ? { repetir } : {}),
  };
}

/** Os campos marcados com `x-mcp-header`. Nulo quando alguma marca não segue a regra. */
function paraRepetir(esquema: Obj): NonNullable<AcaoDoConector['repetir']> | null {
  const achados: Array<{ caminho: string[]; nome: string }> = [];
  let ruim = false;
  const andar = (e: unknown, caminho: string[], nivel: number): void => {
    if (!obj(e) || !obj(e.properties) || nivel > 6) return;
    for (const [n, c] of Object.entries(e.properties)) {
      if (!obj(c)) continue;
      const marca = c['x-mcp-header'];
      if (marca !== undefined) {
        const serve = typeof marca === 'string' && /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/.test(marca) && ['string', 'integer', 'boolean'].includes(texto(c.type)) && !achados.some((x) => x.nome.toLowerCase() === marca.toLowerCase());
        if (serve) achados.push({ caminho: [...caminho, n], nome: marca as string }); else ruim = true;
      }
      andar(c, [...caminho, n], nivel + 1);
    }
  };
  andar(esquema, [], 0);
  return ruim ? null : achados;
}

function repetidos(marcas: NonNullable<AcaoDoConector['repetir']>, args: Obj): Record<string, string> {
  const r: Record<string, string> = {};
  for (const { caminho, nome } of marcas) {
    const v = caminho.reduce<unknown>((o, k) => (obj(o) && Object.hasOwn(o, k) ? o[k] : undefined), args);
    if (typeof v === 'string' || typeof v === 'boolean' || Number.isSafeInteger(v)) r[`Mcp-Param-${nome}`] = valorDeCabecalho(String(v));
  }
  return r;
}

/** Fora do ASCII visível, ou com espaço na ponta, o valor vai em base64, com a marca que o padrão manda. */
export function valorDeCabecalho(v: string): string {
  if (/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(v) && !/^=\?base64\?.*\?=$/.test(v)) return v;
  let b = '';
  for (const x of new TextEncoder().encode(v)) b += String.fromCharCode(x);
  return `=?base64?${btoa(b)}?=`;
}

function lerResposta(r: Obj): RespostaDaAcao {
  const partes: string[] = [];
  const imagens: RespostaDaAcao['imagens'] = [];
  for (const c of Array.isArray(r.content) ? r.content : []) {
    if (!obj(c)) continue;
    if (c.type === 'text') partes.push(texto(c.text));
    else if (c.type === 'image' && texto(c.data)) { if (imagens.length < MAX_IMAGENS) imagens.push({ tipo: texto(c.mimeType), dados: texto(c.data) }); } else if (c.type === 'audio') partes.push('[Um áudio, que eu não ouço por aqui.]');
    else if (c.type === 'resource_link') partes.push(`${texto(c.title) || texto(c.name)}: ${texto(c.uri)}${c.description ? ` (${texto(c.description).slice(0, 200)})` : ''}`);
    else if (c.type === 'resource' && obj(c.resource) && texto(c.resource.blob) && /^image\//.test(texto(c.resource.mimeType)) && imagens.length < MAX_IMAGENS) imagens.push({ tipo: texto(c.resource.mimeType), dados: texto(c.resource.blob) });
    else if (c.type === 'resource' && obj(c.resource)) partes.push(typeof c.resource.text === 'string' ? `${texto(c.resource.uri)}\n${c.resource.text}` : `[Um arquivo: ${texto(c.resource.uri)}]`);
  }
  if (!partes.some((p) => p.trim()) && r.structuredContent !== undefined) partes.push(JSON.stringify(r.structuredContent));
  // Os códigos de cor e de tela de um terminal não têm o que fazer aqui.
  return { texto: partes.join('\n').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim(), imagens, erro: r.isError === true };
}
