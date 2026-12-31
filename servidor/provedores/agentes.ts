import { doEventoDoClaude, type Limite } from '../../nucleo/limites';
import { APELIDOS_DO_CLAUDE } from '../../nucleo/modelos';
import { comEsforco } from '../../nucleo/pensar';
import { esconderChaves } from '../../nucleo/provedores/compativel';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { explicarFerramentas, montarConversa, SeparadorDeAcoes } from '../../nucleo/provedores/porTexto';
import { ErroProvedor, naoCoube, type Imagem, type Passo, type PedidoPasso, type Provedor, type Uso } from '../../nucleo/provedores/tipos';
import type { CerebroAgente, ModoAgente } from '../../nucleo/tipos';
import { PASTA_VAZIA } from '../caminhos';
import { acharNoPath, encerrar, iniciar, linhas, powershell, rodar } from '../processos';

const PROGRAMAS: Record<CerebroAgente, string> = { 'claude-code': 'claude', opencode: 'opencode', codex: 'codex' };
export const NOMES_AGENTES: Record<CerebroAgente, string> = { 'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex' };

const permissoes = (...liberadas: string[]) => ['*', 'external_directory'].map((action) => ({ action, resource: '*', effect: 'deny' }))
  .concat(liberadas.map((action) => ({ action, resource: '*', effect: 'allow' })));

/**
 * Travas do OpenCode 2. Dois detalhes que só apareceram testando: sem `--standalone` ele usa um servidor
 * que já está aberto e ignora estas variáveis, e a configuração de um projeto consegue afrouxar a nossa.
 */
export function travarOpenCode(modo: 'conversar' | ModoAgente): { args: string[]; env: Record<string, string> } {
  const regras = modo === 'conversar' ? permissoes() : modo === 'analisar' ? permissoes('read', 'glob', 'grep') : permissoes('read', 'glob', 'grep', 'edit');
  return { args: ['--standalone'], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permissions: regras }), OPENCODE_DISABLE_PROJECT_CONFIG: '1' } };
}

/** O app do ChatGPT para Windows traz o Codex dentro dele, fora do PATH. */
let codexDoApp: string | null = null;
export async function procurarCodexDoApp(): Promise<void> {
  if (process.platform !== 'win32' || acharNoPath('codex')) return;
  try {
    const pasta = (await powershell("(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation")).trim();
    const exe = pasta && join(pasta, 'app', 'resources', 'codex.exe');
    // Só conta se o Windows deixar abrir: a pasta da loja é protegida.
    if (exe && /^codex/i.test(await rodar(exe, ['--version'], { prazoMs: 15_000 }))) codexDoApp = exe;
  } catch { /* sem o app, ou o Windows não deixou */ }
}

export function acharAgente(id: CerebroAgente): string | null {
  const noPath = acharNoPath(PROGRAMAS[id]);
  if (noPath || id !== 'codex') return noPath;
  // A loja troca a pasta a cada atualização do app.
  if (codexDoApp && !existsSync(codexDoApp)) { codexDoApp = null; void procurarCodexDoApp(); }
  return codexDoApp;
}

/** Tudo que deixaria o Codex agir sozinho. Aqui ele só escreve texto: quem age é o app, com as permissões da pessoa. */
const MAOS_DO_CODEX = /^(?:shell_tool|unified_exec|apps|browser_use\w*|computer_use|image_generation|in_app_browser|multi_agent\w*|goals|hooks|plugins|remote_plugin|view_image|tool_suggest|code_mode_host|skill_mcp_dependency_install|sleep_tool|js_repl\w*)$/;
const EXTRAS_DO_CODEX = ['approval_policy=never', 'model_instructions_file=papel.txt', 'include_permissions_instructions=false', 'include_environment_context=false', 'include_apps_instructions=false', 'skills.include_instructions=false', 'project_doc_max_bytes=0'];

/** Opções novas do Codex, usadas só quando a ajuda da versão instalada mostra que existem. */
const OPCOES_DO_CODEX = [['--web-search', 'disabled'], ['--no-subagents'], ['--no-read-memories']];

/** Cada versão do Codex tem a sua lista de recursos e recusa nome que não conhece, então a trava sai da lista dela. */
export function travarCodex(recursos: string, ajuda: string, semEstes: readonly string[] = [], esforco: 'low' | 'high' = 'low'): string[] {
  const nomes = recursos.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((c) => /^[a-z0-9_]+$/.test(c[0]!) && c.at(-1) !== undefined && c[1] !== 'removed').map((c) => c[0]!);
  if (!nomes.includes('shell_tool')) throw new ErroProvedor('config', 'Esta versão do Codex não deixa desligar os comandos dela. Atualize o Codex.');
  const tem = (o: string) => new RegExp(`(?:^|\\s)${o}(?:\\s|$)`, 'm').test(ajuda);
  const extras = [...(tem('--web-search') ? [] : ['web_search=disabled']), ...EXTRAS_DO_CODEX];
  return ['--sandbox', 'read-only', ...[...OPCOES_DO_CODEX, ['--effort', esforco]].filter((o) => tem(o[0]!)).flat(), ...[...nomes.filter((n) => MAOS_DO_CODEX.test(n)).map((n) => `features.${n}=false`), ...extras.filter((x) => !semEstes.includes(x.split('=')[0]!))].flatMap((x) => ['-c', x])];
}

export interface EventoAgente { texto?: string; ferramenta?: string; final?: { texto: string; erro: boolean; negadas: number }; uso?: Uso; limites?: Limite[] }

/** Traduz uma linha JSON do Claude Code ou do OpenCode. Formato conferido com as versões 2.1 e 2.6. */
export function lerEvento(id: CerebroAgente, linha: string): EventoAgente | null {
  let e: Record<string, any>;
  try { e = JSON.parse(linha) as Record<string, any>; } catch { return null; }
  if (id === 'codex') {
    if (e.type === 'item.completed' && e.item?.type === 'agent_message') return { texto: String(e.item.text ?? '') };
    if (e.type === 'item.started' && e.item?.type !== 'reasoning') return { ferramenta: String(e.item?.type ?? 'ferramenta') };
    if (e.type === 'turn.completed') return { uso: { entrada: e.usage?.input_tokens ?? 0, saida: e.usage?.output_tokens ?? 0 } };
    if (e.type === 'turn.failed') return { final: { texto: String(e.error?.message ?? 'erro'), erro: true, negadas: 0 } };
    return null;
  }
  if (id === 'opencode') {
    if (e.type === 'text') return { texto: String(e.part?.text ?? '') };
    if (e.type === 'tool_use') return { ferramenta: String(e.part?.tool ?? 'ferramenta') };
    if (e.type === 'step_finish') return { uso: { entrada: e.part?.tokens?.input ?? 0, saida: e.part?.tokens?.output ?? 0, ...(typeof e.part?.cost === 'number' ? { custoUsd: e.part.cost } : {}) } };
    if (e.type === 'error') return { final: { texto: String(e.error?.data?.message ?? e.error?.message ?? e.error?.name ?? 'erro'), erro: true, negadas: 0 } };
    return null;
  }
  if (e.parent_tool_use_id) return null;
  if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') return { texto: String(e.event.delta.text) };
  if (e.type === 'assistant') {
    const uso = (e.message?.content as Array<{ type: string; name?: string }> | undefined)?.find((b) => b.type === 'tool_use');
    return uso ? { ferramenta: uso.name ?? 'ferramenta' } : null;
  }
  if (e.type === 'rate_limit_event') { const limites = doEventoDoClaude(e, Date.now()); return limites.length ? { limites } : null; }
  if (e.type === 'result') return {
    final: { texto: String(e.result ?? e.errors?.[0] ?? ''), erro: Boolean(e.is_error), negadas: Array.isArray(e.permission_denials) ? e.permission_denials.length : 0 },
    uso: { entrada: (e.usage?.input_tokens ?? 0) + (e.usage?.cache_read_input_tokens ?? 0) + (e.usage?.cache_creation_input_tokens ?? 0), saida: e.usage?.output_tokens ?? 0 },
  };
  return null;
}

export interface FimAgente { texto: string; erro: boolean; negadas: number; uso?: Uso }

/** Manda o texto pela entrada padrão e acompanha até o fim. */
export async function conversarComAgente(id: CerebroAgente, p: ChildProcess, entrada: string, sinal: AbortSignal, aoEvento: (e: EventoAgente) => void): Promise<FimAgente> {
  const parar = () => encerrar(p);
  sinal.addEventListener('abort', parar);
  if (sinal.aborted) parar();
  let erros = '';
  let fala = '';
  let final: EventoAgente['final'];
  let uso: Uso | undefined;
  const saiu = new Promise<number | null>((ok) => { p.once('close', ok); p.once('error', () => ok(-1)); });
  p.stderr!.setEncoding('utf8').on('data', (t: string) => { erros = (erros + t).slice(-2000); });
  p.stdin!.on('error', () => undefined);
  p.stdin!.end(entrada);
  try {
    for await (const l of linhas(p)) {
      const e = lerEvento(id, l);
      if (!e) continue;
      if (e.texto) fala += e.texto;
      if (e.final) final = e.final;
      if (e.uso) uso = { entrada: (uso?.entrada ?? 0) + e.uso.entrada, saida: (uso?.saida ?? 0) + e.uso.saida, ...(e.uso.custoUsd !== undefined ? { custoUsd: (uso?.custoUsd ?? 0) + e.uso.custoUsd } : {}) };
      aoEvento(e);
    }
    const codigo = await saiu;
    if (sinal.aborted) throw new Error('cancelado');
    if (!final && codigo !== 0) return { texto: erros.trim().split('\n').at(-1)?.slice(0, 300) || 'O programa fechou com erro.', erro: true, negadas: 0 };
    return { texto: final?.texto || fala, erro: final?.erro ?? false, negadas: final?.negadas ?? 0, ...(uso ? { uso } : {}) };
  } finally {
    sinal.removeEventListener('abort', parar);
    encerrar(p);
  }
}

/**
 * O texto padrão do Claude Code fala de ferramentas de programação, que aqui estão desligadas, e a IA concluía que não podia agir.
 * É fixo e sem dados da pessoa: o que é dela vai pela entrada do programa.
 */
const PAPEL = 'papel.txt';
const TEXTO_DO_PAPEL = `Você é a inteligência de um assistente pessoal de computador. A mensagem traz as instruções do app em <instrucoes>, a lista de ferramentas e a conversa.
As ferramentas funcionam de verdade: para usar uma, escreva o bloco \`\`\`acao descrito nas instruções, e o app executa e devolve o resultado. Nunca diga que não tem acesso a arquivos ou comandos se existe uma ferramenta na lista para o pedido.`;

/** Com imagem, o Claude Code pede a entrada em JSON, em uma linha. */
const comImagens = (texto: string, imagens: Imagem[]): string => (!imagens.length ? texto
  : `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...imagens.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.tipo, data: i.dados } })), { type: 'text', text: texto }] } })}\n`);

/** Claude Code, OpenCode ou Codex como cérebro da conversa. As ações continuam passando pelas permissões do app. */
const codexPronto = new Map<string, { recursos: string; ajuda: string; sem: string[] }>();
/** Com uma chave no ambiente, ele cobraria por uso em vez de usar o plano da pessoa. */
const SEM_CHAVE_PAGA = { OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined };

/** Roda um comando curto do programa, que pode ser um .cmd, e devolve o que ele escreveu e se deu certo. */
async function correr(programa: string, args: string[], sinal: AbortSignal): Promise<{ texto: string; certo: boolean }> {
  const p = iniciar(programa, args, PASTA_VAZIA);
  p.stdin!.on('error', () => undefined);
  p.stdin!.end();
  p.stderr!.resume();
  const saiu = new Promise<number | null>((ok) => { p.once('close', ok); p.once('error', () => ok(-1)); });
  const parar = () => encerrar(p);
  sinal.addEventListener('abort', parar);
  const tudo: string[] = [];
  try { for await (const l of linhas(p)) tudo.push(l); return { texto: tudo.join('\n'), certo: (await saiu) === 0 }; } finally { sinal.removeEventListener('abort', parar); sinal.throwIfAborted(); }
}

export class ProvedorAgente implements Provedor {
  constructor(readonly id: CerebroAgente, private readonly modelo: string, private readonly aoLimite?: (l: Limite[]) => void) {}

  async listarModelos(sinal: AbortSignal): Promise<string[]> {
    const programa = this.programa();
    if (this.id === 'claude-code') return Object.keys(APELIDOS_DO_CLAUDE);
    if (this.id === 'codex') {
      const l = JSON.parse((await correr(programa, ['debug', 'models'], sinal)).texto) as { models?: Array<{ slug?: string; visibility?: string }> };
      return (l.models ?? []).filter((m) => m.slug && m.visibility !== 'hide').map((m) => m.slug!);
    }
    const p = iniciar(programa, ['models'], PASTA_VAZIA);
    p.stdin!.end();
    const parar = () => encerrar(p);
    sinal.addEventListener('abort', parar);
    const ids: string[] = [];
    try { for await (const l of linhas(p)) if (/^[\w.-]+\/\S+$/.test(l.trim())) ids.push(l.trim()); } finally { sinal.removeEventListener('abort', parar); }
    return ids;
  }

  async passo(p: PedidoPasso): Promise<Passo> {
    const programa = this.programa();
    if (this.modelo && !/^[\w.:/@#-]+$/.test(this.modelo)) throw new ErroProvedor('config', 'Esse nome de modelo não parece válido.');
    const sistema = `${p.sistema}${explicarFerramentas(p.ferramentas)}`;
    const conversa = montarConversa(p.mensagens);
    const entrada = `<instrucoes>\n${sistema}\n</instrucoes>\n\n${conversa}`;
    const imagens = p.mensagens.flatMap((m) => (m.papel === 'usuario' ? m.imagens ?? [] : []));
    if (imagens.length && this.id === 'opencode') throw new ErroProvedor('config', `O ${NOMES_AGENTES[this.id]} não recebe imagens por aqui. Escolha outra IA em Configurações, na aba Cérebro.`);
    if (this.id !== 'opencode') await writeFile(join(PASTA_VAZIA, PAPEL), TEXTO_DO_PAPEL);
    if (this.id === 'codex') return this.passoCodex(programa, entrada, p, imagens);
    const trava = travarOpenCode('conversar');
    // Sem ferramentas próprias, sem MCP e sem configurações da pessoa: aqui ele só escreve texto.
    const args = this.id === 'claude-code'
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools=', '--strict-mcp-config', '--setting-sources=', '--no-session-persistence', '--system-prompt-file', PAPEL, ...(this.modelo ? ['--model', this.modelo] : [])]
      : ['run', ...trava.args, '--format', 'json', ...(this.modelo ? ['-m', this.modelo] : [])];
    if (imagens.length) args.push('--input-format', 'stream-json');
    const tentar = (extra: string[]) => this.ouvir(iniciar(programa, [...args, ...extra], PASTA_VAZIA, this.id === 'opencode' ? trava.env : {}), comImagens(entrada, imagens), p);
    if (!p.pensar || this.id === 'opencode') return tentar([]);
    // Uma versão antiga do Claude Code não conhece a opção e fecha antes de ler o pedido.
    return comEsforco(`claude-code|${p.pensar}`, [['--effort', p.pensar === 'muito' ? 'xhigh' : 'low'], []], tentar, (e) => e instanceof ErroProvedor && /unknown option|--effort/i.test(e.message));
  }

  /** As travas saem da lista de recursos da versão instalada. Uma opção que ela não conhece sai, menos as que travam. */
  private async passoCodex(programa: string, entrada: string, p: PedidoPasso, imagens: Imagem[]): Promise<Passo> {
    const pronto = codexPronto.get(programa) ?? { recursos: '', ajuda: '', sem: [] };
    if (!pronto.recursos) {
      // Sem login ele fica tentando por minutos: melhor avisar já.
      if (!(await correr(programa, ['login', 'status'], p.sinal)).certo) throw new ErroProvedor('chave', 'O Codex ainda não está na sua conta do ChatGPT. Abra um terminal, rode "codex login" e entre pelo navegador.');
      const [recursos, ajuda] = await Promise.all([correr(programa, ['features', 'list'], p.sinal), correr(programa, ['exec', '--help'], p.sinal)]);
      pronto.recursos = recursos.texto;
      pronto.ajuda = ajuda.texto;
    }
    if (imagens.length && !pronto.ajuda.includes('--image')) throw new ErroProvedor('config', 'Este Codex é antigo e não recebe imagens. Atualize o ChatGPT ou escolha outra IA.');
    // O Codex só aceita imagem por arquivo. Ela fica na pasta dele o tempo da resposta e sai em seguida.
    const fotos = imagens.map(() => `imagem-${randomUUID()}.jpg`);
    try {
      await Promise.all(imagens.map((i, n) => writeFile(join(PASTA_VAZIA, fotos[n]!), Buffer.from(i.dados, 'base64'), { mode: 0o600 })));
      return await this.tentarCodex(programa, entrada, p, pronto, fotos.map((f) => `--image=${f}`));
    } finally { await Promise.all(fotos.map((f) => rm(join(PASTA_VAZIA, f), { force: true }).catch(() => undefined))); }
  }

  private async tentarCodex(programa: string, entrada: string, p: PedidoPasso, pronto: { recursos: string; ajuda: string; sem: string[] }, fotos: string[]): Promise<Passo> {
    for (;;) {
      const args = ['exec', ...fotos, '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', ...travarCodex(pronto.recursos, pronto.ajuda, pronto.sem, p.pensar === 'muito' ? 'high' : 'low'), ...(this.modelo ? ['--model', this.modelo] : []), '-'];
      try {
        const passo = await this.ouvir(iniciar(programa, args, PASTA_VAZIA, SEM_CHAVE_PAGA), entrada, p);
        codexPronto.set(programa, pronto);
        return passo;
      } catch (e) {
        const nova = /unknown configuration field `([\w.]+)`/.exec(e instanceof Error ? e.message : '')?.[1];
        if (!nova || nova.startsWith('features.') || ['web_search', 'approval_policy'].includes(nova) || pronto.sem.includes(nova)) throw e;
        pronto.sem.push(nova);
      }
    }
  }

  private async ouvir(proc: ChildProcess, entrada: string, p: PedidoPasso): Promise<Passo> {
    const separador = new SeparadorDeAcoes((t) => p.aoTexto(t), p.ferramentas.map((f) => f.nome));
    let recebeu = false;
    const fim = await conversarComAgente(this.id, proc, entrada, p.sinal, (e) => {
      if (e.limites) this.aoLimite?.(e.limites);
      if (!e.texto) return;
      recebeu = true;
      separador.receber(e.texto);
    });
    if (fim.erro) throw new ErroProvedor(naoCoube(fim.texto) ? 'grande' : /login|auth|credential/i.test(fim.texto) ? 'chave' : /limit/i.test(fim.texto) ? 'limite' : 'servidor', esconderChaves(fim.texto) || 'O programa falhou.');
    if (!recebeu) separador.receber(fim.texto);
    return { ...separador.terminar(), ...(fim.uso ? { uso: fim.uso } : {}) };
  }

  private programa(): string {
    const programa = acharAgente(this.id);
    if (!programa) throw new ErroProvedor('config', `Não achei o ${NOMES_AGENTES[this.id]} neste PC.`);
    return programa;
  }
}
