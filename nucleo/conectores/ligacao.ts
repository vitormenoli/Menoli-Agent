import { esconderChaves } from '../provedores/compativel';
import { semControle } from './esquema';

/** Como chegar a um conector. Tem chave e senha dentro, então fica só no cofre e nunca volta para a tela. */
export type Ligacao =
  | { tipo: 'programa'; comando: string; args: string[]; ambiente: Record<string, string> }
  | { tipo: 'endereco'; url: string; cabecalhos: Record<string, string> };

/** O que a pessoa colou, antes de ela conferir e clicar. */
export interface ConectorNovo { nome: string; ligacao: Ligacao }

/** O que fica nas configurações: nada aqui serve para entrar em lugar nenhum. */
export interface Conector {
  id: string;
  nome: string;
  tipo: Ligacao['tipo'];
  /** O comando ou o endereço, sem chaves, só para a pessoa reconhecer. */
  resumo: string;
  ligado: boolean;
  /** O que ele diz que só consulta não pergunta antes. */
  consultas: boolean;
}

export class ErroDeLigacao extends Error {}

export const MAX_CONECTORES = 20;
const MAX_TEXTO = 40_000;
type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Separa uma linha de comando como um terminal faria. */
export function separarComando(linha: string): string[] {
  const partes: string[] = [];
  let atual = '';
  let aspas = '';
  let tem = false;
  for (const c of linha.replace(/[\\^`]\r?\n/g, ' ').trim()) {
    if (aspas) { if (c === aspas) aspas = ''; else atual += c; } else if (c === '"' || c === "'") { aspas = c; tem = true; } else if (/\s/.test(c)) { if (atual || tem) partes.push(atual); atual = ''; tem = false; } else atual += c;
  }
  if (aspas) throw new ErroDeLigacao('Faltou fechar as aspas do comando.');
  if (atual || tem) partes.push(atual);
  return partes;
}

/** Aceita http só neste PC ou na rede de casa: fora disso, a chave viajaria aberta. */
export function enderecoDoConector(valor: string): string {
  let u: URL;
  try { u = new URL(valor.trim()); } catch { throw new ErroDeLigacao('Esse endereço não é válido. Ele começa com https://'); }
  if (u.username || u.password) throw new ErroDeLigacao('Tire o usuário e a senha do endereço. A chave vai no campo dela.');
  const h = u.hostname;
  const ip = /^\d+\.\d+\.\d+\.\d+$/.test(h);
  const daqui = h === 'localhost' || h === '[::1]' || (ip && /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(h));
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && daqui)) throw new ErroDeLigacao('Fora deste PC, o endereço precisa começar com https://');
  u.hash = '';
  return u.href;
}

const texto = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const variaveis = (v: unknown, nome: RegExp): Record<string, string> => Object.fromEntries(Object.entries(obj(v) ? v : {}).flatMap(([k, x]) => (nome.test(k) && (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') ? [[k, String(x)] as const] : [])).slice(0, 40));
const NOME_DE_VARIAVEL = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
/** O que não pode vir de fora: estes quem escreve é o próprio pedido. */
const NOME_DE_CABECALHO = /^(?!(?:host|content-length|content-type|accept|connection|transfer-encoding|cookie|mcp-.*)$)[A-Za-z0-9-]{1,100}$/i;

/** O que muita documentação põe antes do programa só por causa do Windows. */
function semCmd(partes: string[]): string[] {
  return /^(?:.*[\\/])?cmd(?:\.exe)?$/i.test(partes[0] ?? '') && /^\/[cs]$/i.test(partes[1] ?? '') ? partes.slice(2) : partes;
}

function programa(partes: string[], ambiente: Record<string, string>): Ligacao {
  const [comando, ...args] = semCmd(partes);
  if (!comando) throw new ErroDeLigacao('Faltou o comando que abre o conector.');
  if ([comando, ...args].some((x) => /[\u0000-\u001f]/.test(x) || x.length > 4000) || args.length > 100) throw new ErroDeLigacao('Esse comando tem algo que eu não aceito.');
  // Uma ponte até um endereço: eu falo com o endereço direto, sem abrir programa.
  const i = args.findIndex((a) => /^mcp-remote(?:@[\w.-]+)?$/.test(a));
  const url = i >= 0 ? args.slice(i + 1).find((a) => /^https?:\/\//.test(a)) : undefined;
  if (url) {
    const cabecalhos: Record<string, string> = {};
    args.forEach((a, n) => {
      const m = a === '--header' ? /^([^:]+):\s*(.*)$/.exec(args[n + 1] ?? '') : null;
      if (m && NOME_DE_CABECALHO.test(m[1]!.trim())) cabecalhos[m[1]!.trim()] = m[2]!.replace(/\$\{(\w+)\}/g, (_, v: string) => ambiente[v] ?? '');
    });
    return { tipo: 'endereco', url: enderecoDoConector(url), cabecalhos };
  }
  return { tipo: 'programa', comando, args, ambiente };
}

function umDoJson(v: Obj): Ligacao {
  const url = texto(v.url) ?? texto(v.serverUrl) ?? texto(v.httpUrl);
  if (url) {
    if (v.type === 'sse') throw new ErroDeLigacao('Esse conector usa o jeito antigo (SSE), que o padrão MCP aposentou. Veja na documentação dele o endereço novo, que costuma terminar em /mcp.');
    return { tipo: 'endereco', url: enderecoDoConector(url), cabecalhos: variaveis(v.headers, NOME_DE_CABECALHO) };
  }
  const args = Array.isArray(v.args) ? v.args.filter((a): a is string | number => typeof a === 'string' || typeof a === 'number').map(String) : [];
  const partes = Array.isArray(v.command) ? v.command.filter((a): a is string => typeof a === 'string') : args.length || !/\s/.test(texto(v.command) ?? '') || /^(?:[a-z]:[\\/]|\/)/i.test(texto(v.command) ?? '') ? [texto(v.command) ?? ''] : separarComando(texto(v.command)!);
  return programa([...partes, ...args], variaveis(v.env ?? v.environment, NOME_DE_VARIAVEL));
}

function lerJson(t: string): unknown {
  const jeitos = [t, `{${t}}`].flatMap((x) => [x, x.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')]);
  for (const x of jeitos) try { return JSON.parse(x) as unknown; } catch { /* tenta o próximo jeito */ }
  throw new ErroDeLigacao('Esse JSON está incompleto. Copie o bloco inteiro, da primeira à última chave.');
}

const deUmaLinha = (n: string): string => semControle(n, 40);
/** "https://mcp.context7.com/mcp" vira "Context7"; "npx -y @playwright/mcp@latest", "Playwright". */
export function nomeSugerido(l: Ligacao): string {
  let n: string;
  if (l.tipo === 'endereco') {
    const h = new URL(l.url).hostname.split('.');
    n = h.length > 1 && !/^\d+$/.test(h.at(-1)!) ? h.at(-2)! : l.url.includes('localhost') ? 'local' : 'conector';
  } else {
    const pacote = l.args.find((a) => !a.startsWith('-') && !/^(?:run|dlx|exec|x|tool)$/.test(a) && /[a-z]/i.test(a)) ?? l.comando;
    const partes = pacote.replace(/^(@?[^@]+)@.*$/, '$1').split(/[\\/]/).filter(Boolean);
    const fim = partes.at(-1)!.replace(/\.[a-z]{1,4}$/i, '');
    n = /^(?:mcp|server|index|main|mcp-server|dist|cli)$/i.test(fim) && partes.length > 1 ? partes.at(-2)! : fim;
  }
  n = n.replace(/^@/, '').replace(/^(?:mcp[-_])?(?:server[-_])?|[-_](?:mcp|server|mcp[-_]server|server[-_]mcp)$/gi, '').replace(/[-_]+/g, ' ').trim() || 'conector';
  return deUmaLinha(n.charAt(0).toUpperCase() + n.slice(1));
}

/** `claude mcp add --transport http nome https://...`, que é como muita documentação ensina. */
function doClaude(partes: string[]): ConectorNovo {
  const soltas: string[] = [];
  const cabecalhos: Record<string, string> = {};
  const ambiente: Record<string, string> = {};
  let i = 3;
  for (; i < partes.length; i++) {
    const p = partes[i]!;
    if (p === '--') { soltas.push(...partes.slice(i + 1)); break; }
    const v = partes[i + 1] ?? '';
    if (/^(?:-t|--transport|-s|--scope)$/.test(p)) i++;
    else if (/^(?:-H|--header)$/.test(p)) { const m = /^([^:]+):\s*(.*)$/.exec(v); if (m && NOME_DE_CABECALHO.test(m[1]!.trim())) cabecalhos[m[1]!.trim()] = m[2]!; i++; } else if (/^(?:-e|--env)$/.test(p)) { const m = /^(\w+)=(.*)$/.exec(v); if (m && NOME_DE_VARIAVEL.test(m[1]!)) ambiente[m[1]!] = m[2]!; i++; } else { soltas.push(p); if (soltas.length > 1 && !/^https?:/.test(soltas[1]!)) { soltas.push(...partes.slice(i + 1).filter((x, n, l) => !(x === '--' && l.indexOf('--') === n))); break; } }
  }
  const [nome, ...resto] = soltas;
  if (!nome || !resto.length) throw new ErroDeLigacao('Não entendi esse comando. Cole só o endereço ou o comando que abre o conector.');
  const ligacao: Ligacao = /^https?:\/\//.test(resto[0]!) ? { tipo: 'endereco', url: enderecoDoConector(resto[0]!), cabecalhos } : programa(resto, ambiente);
  return { nome: deUmaLinha(nome), ligacao };
}

/** Entende o que as documentações mostram: um endereço, uma linha de comando ou o JSON do Claude, do Cursor e do VS Code. */
export function lerConectores(colado: string): ConectorNovo[] {
  const t = colado.trim().replace(/^```\w*\s*\n?|\n?```$/g, '').trim();
  if (!t) throw new ErroDeLigacao('Cole o endereço, o comando ou o JSON do conector.');
  if (t.length > MAX_TEXTO) throw new ErroDeLigacao('É texto demais. Cole só a parte do conector.');
  if (/^[{"]/.test(t)) {
    const j: unknown = lerJson(t);
    if (!obj(j)) throw new ErroDeLigacao('Não achei um conector nesse JSON.');
    const ehUm = (v: unknown): boolean => obj(v) && [v.command, v.url, v.serverUrl, v.httpUrl].some((x) => x !== undefined);
    if (ehUm(j)) { const ligacao = umDoJson(j); return [{ nome: deUmaLinha(texto(j.name) ?? '') || nomeSugerido(ligacao), ligacao }]; }
    const grupo = [j.mcpServers, obj(j.mcp) ? j.mcp.servers ?? j.mcp : undefined, j.servers, j.context_servers, j].find((g): g is Obj => obj(g) && Object.values(g).some(ehUm));
    const achados = grupo ? Object.entries(grupo).flatMap(([n, v]) => (obj(v) && ehUm(v) ? [[n, v] as const] : [])) : [];
    if (!achados.length) throw new ErroDeLigacao('Não achei um conector nesse JSON. Ele precisa ter "command" ou "url".');
    return achados.slice(0, MAX_CONECTORES).map(([nome, v]) => { const ligacao = umDoJson(v); return { nome: deUmaLinha(nome) || nomeSugerido(ligacao), ligacao }; });
  }
  if (/^https?:\/\//i.test(t)) {
    const ligacao: Ligacao = { tipo: 'endereco', url: enderecoDoConector(t.split(/\s/)[0]!), cabecalhos: {} };
    return [{ nome: nomeSugerido(ligacao), ligacao }];
  }
  const partes = separarComando(t.replace(/^\$\s+/, ''));
  if (partes[0] === 'claude' && partes[1] === 'mcp' && partes[2] === 'add') return [doClaude(partes)];
  const ambiente: Record<string, string> = {};
  while (partes.length && /^[A-Za-z_]\w*=/.test(partes[0]!)) { const [k, ...v] = partes.shift()!.split('='); ambiente[k!] = v.join('='); }
  if (!/^(?:(?:.*[\\/])?(?:npx|node|bunx?|deno|pnpm|yarn|uvx?|pipx|python[\d.]*|py|docker|podman|dotnet|java|go|cmd)(?:\.exe|\.cmd)?|(?:[a-z]:[\\/]|\/).+)$/i.test(partes[0] ?? '')) throw new ErroDeLigacao('Não reconheci isso. Cole o endereço que começa com https://, o comando que começa com npx ou uvx, ou o JSON da documentação.');
  const ligacao = programa(partes, ambiente);
  return [{ nome: nomeSugerido(ligacao), ligacao }];
}

/** Um valor que a documentação deixou para a pessoa trocar: "YOUR_API_KEY", "<token>", "${input:chave}", "sk-...". */
export const faltaPreencher = (v: string): boolean => v.trim() === '' || /^(?:Bearer\s+)?(?:<[^>]*>|\$\{[^}]*\}|\[[^\]]*\]|x{3,}|\.{3}|(?:your|my|seu|sua|insira|cole|enter|paste)[\w\s-]*|[\w-]*(?:_HERE|-here|\.{3}|…)|(?:api[-_ ]?key|token|senha|password))$/i.test(v.trim());

const SECRETO = /key|token|secret|senha|pass|auth|credential|chave/i;
/** O que aparece na tela e fica nas configurações. Na dúvida, esconde. */
export function resumir(l: Ligacao): string {
  if (l.tipo === 'endereco') {
    const u = new URL(l.url);
    const caminho = u.pathname.split('/').map((p) => (/^[\w~-]{20,}$/.test(p) && /\d/.test(p) ? '…' : p)).join('/').replace(/\/+$/, '');
    return `${u.protocol === 'http:' ? 'http://' : ''}${u.host}${caminho}${u.search ? '?…' : ''}`.slice(0, 200);
  }
  let esconder = false;
  const args = l.args.map((a) => {
    if (esconder) { esconder = false; return '…'; }
    const m = /^(--?[\w-]+)=(.*)$/s.exec(a);
    if (m) return SECRETO.test(m[1]!) ? `${m[1]}=…` : a;
    if (/^--?[\w-]+$/.test(a)) { esconder = SECRETO.test(a); return a; }
    return /^[\w+/=_-]{28,}$/.test(a) && /\d/.test(a) && /[a-z]/i.test(a) || /:\/\/[^/\s]*:[^/\s]*@/.test(a) ? '…' : a;
  });
  return esconderChaves([l.comando.split(/[\\/]/).at(-1)!, ...args].join(' ')).slice(0, 200);
}

/** O nome curto que entra no nome das ações. Um conector novo nunca pega o de outro. */
export function idDoConector(nome: string, usados: readonly string[]): string {
  const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20).replace(/_+$/, '') || 'conector';
  let id = base;
  for (let i = 2; usados.includes(id); i++) id = `${base}_${i}`;
  return id;
}

/** Confere uma ligação que veio da tela ou do cofre. */
export function lerLigacao(v: unknown): Ligacao | null {
  if (!obj(v)) return null;
  try {
    if (v.tipo === 'endereco') return { tipo: 'endereco', url: enderecoDoConector(texto(v.url) ?? ''), cabecalhos: variaveis(v.cabecalhos, NOME_DE_CABECALHO) };
    if (v.tipo !== 'programa' || !Array.isArray(v.args) || !v.args.every((a) => typeof a === 'string')) return null;
    return programa([texto(v.comando) ?? '', ...v.args as string[]], variaveis(v.ambiente, NOME_DE_VARIAVEL));
  } catch { return null; }
}

/** A lista das configurações. Quem não tem a forma certa fica de fora. */
export function lerListaDeConectores(v: unknown, atual: Conector[]): Conector[] {
  if (!Array.isArray(v)) return atual;
  const vistos = new Set<string>();
  return v.flatMap((x): Conector[] => {
    if (!obj(x) || typeof x.id !== 'string' || !/^[a-z0-9][a-z0-9_]{0,29}$/.test(x.id) || vistos.has(x.id) || (x.tipo !== 'programa' && x.tipo !== 'endereco')) return [];
    vistos.add(x.id);
    return [{ id: x.id, nome: deUmaLinha(texto(x.nome) ?? '') || x.id, tipo: x.tipo, resumo: semControle(texto(x.resumo) ?? '', 200), ligado: x.ligado === true, consultas: x.consultas === true }];
  }).slice(0, MAX_CONECTORES);
}

/** Um valor que falta a pessoa pôr. `onde` diz o lugar dele na ligação. */
export interface CampoQueFalta { onde: string; nome: string; secreto: boolean }

/** O que a documentação deixou em branco para a pessoa: variáveis, cabeçalhos e a opção que vem depois de `--api-key`. */
export function camposQueFaltam(l: Ligacao): CampoQueFalta[] {
  const campos = l.tipo === 'programa' ? l.ambiente : l.cabecalhos;
  const r = Object.entries(campos).flatMap(([n, v]): CampoQueFalta[] => (faltaPreencher(v) ? [{ onde: `v:${n}`, nome: n, secreto: SECRETO.test(n) }] : []));
  if (l.tipo === 'programa') {
    l.args.forEach((a, i) => {
      const m = /^(--?[\w-]+)=(.*)$/s.exec(a);
      const nome = m?.[1] ?? (/^--?[\w-]+$/.test(l.args[i - 1] ?? '') && !a.startsWith('-') ? l.args[i - 1]! : '');
      if (nome && faltaPreencher(m ? m[2]! : a)) r.push({ onde: `a:${i}`, nome: nome.replace(/^-+/, ''), secreto: SECRETO.test(nome) });
    });
  }
  return r;
}

export function preencher(l: Ligacao, valores: Readonly<Record<string, string>>): Ligacao {
  const novo = structuredClone(l);
  for (const { onde } of camposQueFaltam(l)) {
    const v = valores[onde]?.trim();
    if (!v) continue;
    const chave = onde.slice(2);
    if (onde.startsWith('a:') && novo.tipo === 'programa') { const i = Number(chave); const m = /^(--?[\w-]+=)/.exec(novo.args[i]!); novo.args[i] = (m?.[1] ?? '') + v; continue; }
    const campos = novo.tipo === 'programa' ? novo.ambiente : novo.cabecalhos;
    // Quem copia só a chave não precisa saber que "Bearer" vem antes.
    campos[chave] = /^Bearer\s/i.test(campos[chave]!) && !/^\w+\s/.test(v) ? `Bearer ${v}` : v;
  }
  return novo;
}

/** Conhecidos, mantidos por quem fez o serviço ou bem usados. Escolher um só preenche a tela: a pessoa ainda confere e clica. */
export const SUGESTOES: ReadonlyArray<{ nome: string; faz: string; colar: string; precisa?: string }> = [
  { nome: 'Playwright', faz: 'Abre um navegador só dele, entra em sites, clica e preenche.', colar: 'npx -y @playwright/mcp@latest', precisa: 'Node.js' },
  { nome: 'Context7', faz: 'Documentação atualizada de bibliotecas, para programar sem errar a versão.', colar: 'https://mcp.context7.com/mcp' },
  { nome: 'DeepWiki', faz: 'Responde perguntas sobre qualquer repositório público do GitHub.', colar: 'https://mcp.deepwiki.com/mcp' },
  { nome: 'GitHub', faz: 'Vê e mexe nos seus repositórios, issues e pull requests.', colar: '{"url":"https://api.githubcopilot.com/mcp/","headers":{"Authorization":"Bearer <token>"}}', precisa: 'um token do GitHub' },
  { nome: 'Hugging Face', faz: 'Procura modelos, dados e aplicativos do Hugging Face.', colar: 'https://huggingface.co/mcp' },
  { nome: 'Notion', faz: 'Lê, cria e muda páginas e bases do seu Notion.', colar: 'https://mcp.notion.com/mcp', precisa: 'login na sua conta' },
  { nome: 'Linear', faz: 'Vê, cria e atualiza tarefas e projetos do Linear.', colar: 'https://mcp.linear.app/mcp', precisa: 'login na sua conta' },
  { nome: 'Canva', faz: 'Cria, procura e exporta os seus designs.', colar: 'https://mcp.canva.com/mcp', precisa: 'login na sua conta' },
  { nome: 'Supabase', faz: 'Vê as tabelas, roda consultas e cuida dos seus projetos.', colar: 'https://mcp.supabase.com/mcp', precisa: 'login na sua conta' },
  { nome: 'Sentry', faz: 'Procura os erros dos seus aplicativos e ajuda a entender a causa.', colar: 'https://mcp.sentry.dev/mcp', precisa: 'login na sua conta' },
  { nome: 'Blender', faz: 'Cria e muda cenas no Blender aberto.', colar: 'uvx mcp-for-blender', precisa: 'o uv e o complemento dele no Blender' },
];
