import { ErroDoConector } from './cliente';

/**
 * Entrar em um conector com a conta da pessoa, pelo navegador (OAuth 2.1, como o MCP de julho de 2026 pede).
 * Só fala o protocolo: quem abre o navegador, recebe a volta e guarda o acesso é o servidor.
 * Tudo que chega do conector é de fora: cada endereço é conferido antes de usar.
 */

/** Quem é o Menoli para o serviço. O arquivo mora no site do projeto e diz para onde a volta pode ir. */
export const DOCUMENTO = 'https://vitormenoli.github.io/Menoli-Agent/conector.json';
/** As portas que o documento lista. Muitos serviços só aceitam uma volta igual, letra por letra. */
export const PORTAS_DO_DOCUMENTO = Array.from({ length: 11 }, (_, i) => 4720 + i);
export const CAMINHO_DA_VOLTA = '/conector/volta';
export const enderecoDaVolta = (porta: number): string => `http://127.0.0.1:${porta}${CAMINHO_DA_VOLTA}`;

type Jeito = 'none' | 'client_secret_post' | 'client_secret_basic';
/** Como o serviço conhece este Menoli. Vale só para quem fez o cadastro. */
export interface Cadastro { id: string; segredo?: string; jeito: Jeito; volta: string; /** Até quando vale, em ms. */ ate?: number }
export interface Acesso { token: string; vence?: number; renovar?: string }
/** O que fica no cofre. */
export interface Conta { emissor: string; recurso: string; troca: string; sair?: string; cadastro: Cadastro; escopo?: string; acesso?: Acesso }

/** O que o conector contou sobre onde e como entrar. */
export interface Servico { emissor: string; recurso: string; autorizar: string; troca: string; cadastrar?: string; sair?: string; /** Aceita o nosso documento no lugar de um cadastro. */ documento: boolean; emissorNaVolta: boolean; jeitos: Jeito[]; escopo?: string; renova: boolean }

type Buscar = typeof fetch;
type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const texto = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const MAX_JSON = 256 * 1024;
const JEITOS: Jeito[] = ['none', 'client_secret_post', 'client_secret_basic'];

/** O que o "não autorizado" do conector diz: onde perguntar, e com que permissões. */
export function lerDesafio(cabecalho: string): { metadados?: string; escopo?: string; erro?: string } {
  const r: Record<string, string> = {};
  const i = cabecalho.search(/\bBearer\b/i);
  if (i < 0 || cabecalho.length > 8000) return {};
  for (const m of cabecalho.slice(i + 6).matchAll(/([a-z_]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]+))/gi)) r[m[1]!.toLowerCase()] ??= m[2]?.replace(/\\(.)/g, '$1') ?? m[3]!;
  return { ...(r.resource_metadata ? { metadados: r.resource_metadata } : {}), ...(r.scope ? { escopo: r.scope } : {}), ...(r.error ? { erro: r.error } : {}) };
}

const DE_CASA = /^(?:[^.]+|.*\.(?:local|localhost|internal|lan|home|arpa)|\[.*\]|\d+\.\d+\.\d+\.\d+)\.?$/;
/** Um conector da internet não pode mandar o Menoli visitar a rede da casa. Um conector da própria casa pode apontar para a mesma máquina. */
function conferido(v: unknown, conector: URL): string {
  let u: URL;
  try { u = new URL(String(v)); } catch { throw new ErroDoConector('recusou', 'O conector mandou um endereço de login que não existe.'); }
  const mesma = u.hostname === conector.hostname;
  if (u.username || u.password || !(u.protocol === 'https:' || (u.protocol === 'http:' && conector.protocol === 'http:' && mesma)) || (DE_CASA.test(u.hostname) && !mesma)) throw new ErroDoConector('recusou', `O conector mandou entrar por um endereço que não é seguro (${u.host}), então parei.`);
  u.hash = '';
  return u.href;
}

async function lerCorpo(r: Response): Promise<unknown> {
  if (Number(r.headers.get('content-length') ?? 0) > MAX_JSON) { await r.body?.cancel().catch(() => undefined); return null; }
  const t = await r.text();
  try { return t.length > MAX_JSON ? null : JSON.parse(t) as unknown; } catch { return null; }
}

/** Um documento público do serviço, ou nulo se não está lá. Cada desvio é conferido como o primeiro endereço. */
async function pegar(url: string, conector: URL, buscar: Buscar, sinal: AbortSignal): Promise<Obj | null> {
  let onde = conferido(url, conector);
  for (let volta = 0; volta < 3; volta++) {
    let r: Response;
    try { r = await buscar(onde, { headers: { accept: 'application/json' }, redirect: 'manual', signal: sinal }); } catch (e) {
      if (sinal.aborted) throw e;
      return null;
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      await r.body?.cancel().catch(() => undefined);
      onde = conferido(new URL(r.headers.get('location')!, onde).href, conector);
      continue;
    }
    if (!r.ok) { await r.body?.cancel().catch(() => undefined); return null; }
    const v = await lerCorpo(r);
    return obj(v) ? v : null;
  }
  return null;
}

const semBarra = (u: string): string => u.replace(/\/$/, '');
/** O serviço diz de quem é o acesso. Tem que ser deste conector, ou de uma parte acima dele no mesmo lugar. */
function ehDele(recurso: string, conector: URL): boolean {
  try {
    const r = new URL(recurso);
    const pai = semBarra(r.pathname);
    return r.origin === conector.origin && (pai === '' || conector.pathname === pai || conector.pathname.startsWith(`${pai}/`));
  } catch { return false; }
}

/** Pergunta ao conector quem cuida do login dele, e a esse serviço como se entra. */
export async function descobrir(o: { url: string; desafio?: string; buscar?: Buscar; sinal: AbortSignal }): Promise<Servico> {
  const conector = new URL(o.url);
  const buscar = o.buscar ?? fetch;
  const d = lerDesafio(o.desafio ?? '');
  const caminho = semBarra(conector.pathname);
  const lugares = [...(d.metadados ? [d.metadados] : []), ...(caminho ? [`${conector.origin}/.well-known/oauth-protected-resource${caminho}`] : []), `${conector.origin}/.well-known/oauth-protected-resource`];
  let dele: Obj | null = null;
  for (const l of [...new Set(lugares)]) { dele = await pegar(l, conector, buscar, o.sinal); if (dele && textos(dele.authorization_servers).length) break; dele = null; }
  if (dele?.resource !== undefined && !ehDele(String(dele.resource), conector)) throw new ErroDoConector('recusou', 'O login deste conector é de outro endereço, então parei.');
  // Os conectores de antes de 2025 não diziam: o login fica no mesmo lugar.
  const emissor = textos(dele?.authorization_servers)[0] ?? conector.origin;
  const e = new URL(conferido(emissor, conector));
  const p = semBarra(e.pathname);
  const candidatos = p
    ? [`${e.origin}/.well-known/oauth-authorization-server${p}`, `${e.origin}/.well-known/openid-configuration${p}`, `${e.origin}${p}/.well-known/openid-configuration`]
    : [`${e.origin}/.well-known/oauth-authorization-server`, `${e.origin}/.well-known/openid-configuration`];
  let m: Obj | null = null;
  // O documento tem que ser de quem foi perguntado. Só a barra no fim, que muitos esquecem, não conta.
  for (const c of candidatos) { m = await pegar(c, conector, buscar, o.sinal); if (m && semBarra(String(m.issuer)) === semBarra(emissor)) break; m = null; }
  if (!m || !texto(m.authorization_endpoint) || !texto(m.token_endpoint)) throw new ErroDoConector('recusou', 'Este conector não aceita entrar com a conta por aqui. Crie uma chave no site dele e use "Usar uma chave".');
  if (!textos(m.code_challenge_methods_supported).includes('S256')) throw new ErroDoConector('recusou', 'O login deste conector não tem a proteção que eu exijo (PKCE), então parei. Dá para usar uma chave.');
  const escopos = textos(m.scopes_supported);
  const pedir = d.escopo ?? (Array.isArray(dele?.scopes_supported) ? textos(dele.scopes_supported).join(' ') : '');
  const jeitos = textos(m.token_endpoint_auth_methods_supported).filter((x): x is Jeito => (JEITOS as string[]).includes(x));
  return {
    emissor: String(m.issuer), recurso: texto(dele?.resource) ?? semBarra(conector.origin + conector.pathname),
    autorizar: conferido(m.authorization_endpoint, conector), troca: conferido(m.token_endpoint, conector),
    ...(texto(m.registration_endpoint) ? { cadastrar: conferido(m.registration_endpoint, conector) } : {}), ...(texto(m.revocation_endpoint) ? { sair: conferido(m.revocation_endpoint, conector) } : {}),
    documento: m.client_id_metadata_document_supported === true, emissorNaVolta: m.authorization_response_iss_parameter_supported === true, jeitos,
    ...(pedir ? { escopo: pedir } : {}), renova: escopos.includes('offline_access'),
  };
}

const doDocumento = (volta: string): Cadastro => ({ id: DOCUMENTO, jeito: 'none', volta });
/** Faz o serviço conhecer este Menoli. `semDocumento`: da outra vez ele não aceitou o nosso documento. */
export async function cadastrar(s: Servico, volta: string, o: { buscar?: Buscar; sinal: AbortSignal; semDocumento?: boolean }): Promise<Cadastro> {
  const serve = s.documento && PORTAS_DO_DOCUMENTO.some((p) => enderecoDaVolta(p) === volta);
  if (serve && !(o.semDocumento && s.cadastrar)) return doDocumento(volta);
  if (!s.cadastrar) throw new ErroDoConector('recusou', 'Este conector só deixa entrar aplicativos que ele já conhece. Crie uma chave no site dele e use "Usar uma chave".');
  const jeito: Jeito = !s.jeitos.length || s.jeitos.includes('none') ? 'none' : s.jeitos[0]!;
  const r = await mandar(s.cadastrar, { 'content-type': 'application/json' }, JSON.stringify({
    client_name: 'Menoli', client_uri: 'https://vitormenoli.github.io/Menoli-Agent/', redirect_uris: [volta], application_type: 'native',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: jeito, ...(s.escopo ? { scope: s.escopo } : {}),
  }), o);
  const id = texto(r.corpo.client_id);
  if (!r.ok || !id) throw new ErroDoConector('recusou', 'O serviço não aceitou cadastrar o Menoli. Dá para usar uma chave.');
  const segredo = texto(r.corpo.client_secret);
  const dito = JEITOS.find((j) => j === r.corpo.token_endpoint_auth_method) ?? (segredo && jeito === 'none' ? 'client_secret_post' : jeito);
  const ate = Number(r.corpo.client_secret_expires_at);
  return { id, ...(segredo ? { segredo } : {}), jeito: segredo ? dito : 'none', volta, ...(segredo && ate > 0 ? { ate: ate * 1000 } : {}) };
}

/** O cadastro antigo serve se foi este serviço que fez, para esta mesma volta. */
export const cadastroServe = (c: Conta | null, s: Servico, volta: string, agora: number): boolean => Boolean(c && c.emissor === s.emissor && c.cadastro.volta === volta && !(c.cadastro.ate && c.cadastro.ate < agora) && (c.cadastro.id !== DOCUMENTO || s.documento));

const base64url = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const sorteio = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** O que precisa ficar guardado entre abrir o navegador e a volta. */
export interface Ida { endereco: string; estado: string; prova: string; escopo?: string }
export async function montarIda(s: Servico, c: Cadastro, escopoDeAntes?: string): Promise<Ida> {
  const prova = sorteio();
  const estado = sorteio();
  // As permissões de antes voltam junto, para a pessoa não perder o que já tinha liberado.
  const escopo = [...new Set([...(escopoDeAntes ?? '').split(/\s+/), ...(s.escopo ?? '').split(/\s+/), ...(s.renova && (s.escopo || escopoDeAntes) ? ['offline_access'] : [])].filter(Boolean))].join(' ');
  const u = new URL(s.autorizar);
  const resumo = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(prova)));
  const campos: Record<string, string> = { response_type: 'code', client_id: c.id, redirect_uri: c.volta, code_challenge: base64url(resumo), code_challenge_method: 'S256', state: estado, resource: s.recurso, ...(escopo ? { scope: escopo } : {}), ...(escopo.split(' ').includes('offline_access') ? { prompt: 'consent' } : {}) };
  for (const [k, v] of Object.entries(campos)) u.searchParams.set(k, v);
  return { endereco: u.href, estado, prova, ...(escopo ? { escopo } : {}) };
}

/** Confere quem respondeu antes de olhar qualquer outra coisa, e devolve o código. */
export function lerVolta(q: URLSearchParams, s: Pick<Servico, 'emissor' | 'emissorNaVolta'>): string {
  const iss = q.get('iss');
  if (iss === null ? s.emissorNaVolta : iss !== s.emissor) throw new ErroDoConector('recusou', 'A resposta do login veio de outro serviço, então joguei fora. Tente entrar de novo.');
  const erro = q.get('error');
  if (erro === 'access_denied') throw new ErroDoConector('entrar', 'Você não autorizou, então nada mudou.');
  const codigo = q.get('code');
  if (erro !== null || !codigo) throw new ErroDoConector('entrar', `O serviço não deixou entrar${erro && /^[\w.-]{1,60}$/.test(erro) ? ` (${erro})` : ''}. Tente de novo.`);
  return codigo;
}

async function mandar(url: string, cab: Record<string, string>, corpo: string, o: { buscar?: Buscar; sinal: AbortSignal }): Promise<{ ok: boolean; status: number; corpo: Obj }> {
  let r: Response;
  try { r = await (o.buscar ?? fetch)(url, { method: 'POST', headers: { accept: 'application/json', ...cab }, body: corpo, redirect: 'manual', signal: o.sinal }); } catch (e) {
    if (o.sinal.aborted) throw e;
    throw new ErroDoConector('caiu', 'Não consegui chegar ao serviço de login deste conector. Confira a internet.');
  }
  const v = await lerCorpo(r);
  return { ok: r.ok, status: r.status, corpo: obj(v) ? v : {} };
}

function comCadastro(c: Cadastro, campos: Record<string, string>): [Record<string, string>, string] {
  const cab: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  const f = new URLSearchParams(campos);
  if (c.jeito === 'client_secret_basic' && c.segredo) cab.authorization = `Basic ${btoa(`${encodeURIComponent(c.id)}:${encodeURIComponent(c.segredo)}`)}`;
  else { f.set('client_id', c.id); if (c.segredo && c.jeito === 'client_secret_post') f.set('client_secret', c.segredo); }
  return [cab, f.toString()];
}

async function pedirAcesso(conta: Pick<Conta, 'troca' | 'cadastro'>, campos: Record<string, string>, o: { buscar?: Buscar; sinal: AbortSignal; agora: number; antes?: Acesso }): Promise<{ acesso: Acesso; escopo?: string }> {
  const r = await mandar(conta.troca, ...comCadastro(conta.cadastro, campos), o);
  const token = texto(r.corpo.access_token);
  if (r.ok && token && /^[\x21-\x7e]{1,16000}$/.test(token) && /^bearer$/i.test(texto(r.corpo.token_type) ?? 'bearer')) {
    const dura = Number(r.corpo.expires_in);
    // Quem não manda outro continua valendo o de antes.
    const renovar = texto(r.corpo.refresh_token) ?? o.antes?.renovar;
    return { acesso: { token, ...(dura > 0 ? { vence: o.agora + dura * 1000 } : {}), ...(renovar ? { renovar } : {}) }, ...(texto(r.corpo.scope) ? { escopo: texto(r.corpo.scope)! } : {}) };
  }
  if (r.status >= 500 || r.status === 429) throw new ErroDoConector('caiu', 'O serviço de login deste conector está com problema. Tente daqui a pouco.');
  throw new ErroDoConector('entrar', 'O acesso não vale mais. Entre de novo com a sua conta.');
}

export const trocarCodigo = (conta: Pick<Conta, 'troca' | 'cadastro' | 'recurso'>, codigo: string, prova: string, o: { buscar?: Buscar; sinal: AbortSignal; agora: number }): Promise<{ acesso: Acesso; escopo?: string }> =>
  pedirAcesso(conta, { grant_type: 'authorization_code', code: codigo, redirect_uri: conta.cadastro.volta, code_verifier: prova, resource: conta.recurso }, o);

export const renovarAcesso = (conta: Conta & { acesso: Acesso }, o: { buscar?: Buscar; sinal: AbortSignal; agora: number }): Promise<{ acesso: Acesso; escopo?: string }> =>
  pedirAcesso(conta, { grant_type: 'refresh_token', refresh_token: conta.acesso.renovar!, resource: conta.recurso }, { ...o, antes: conta.acesso });

/** Avisa o serviço que este acesso acabou. Quem não tem como avisar só deixa vencer. */
export async function encerrarAcesso(conta: Conta, o: { buscar?: Buscar; sinal: AbortSignal }): Promise<void> {
  if (!conta.sair || !conta.acesso) return;
  for (const [token, tipo] of [[conta.acesso.renovar, 'refresh_token'], [conta.acesso.token, 'access_token']] as const) if (token) await mandar(conta.sair, ...comCadastro(conta.cadastro, { token, token_type_hint: tipo }), o).catch(() => undefined);
}

/** O que saiu do cofre, conferido: um pedaço estranho vale como nada guardado. */
export function lerConta(v: unknown): Conta | null {
  if (!obj(v) || !obj(v.cadastro) || !texto(v.emissor) || !texto(v.recurso) || !texto(v.troca) || !texto(v.cadastro.id) || !texto(v.cadastro.volta)) return null;
  return v as unknown as Conta;
}
