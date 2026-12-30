import { APELIDOS_DO_CLAUDE } from '../../nucleo/modelos';
import { esconderChaves } from '../../nucleo/provedores/compativel';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { explicarFerramentas, montarConversa, SeparadorDeAcoes } from '../../nucleo/provedores/porTexto';
import { ErroProvedor, type Passo, type PedidoPasso, type Provedor, type Uso } from '../../nucleo/provedores/tipos';
import type { AgenteId, ModoAgente } from '../../nucleo/tipos';
import { PASTA_VAZIA } from '../caminhos';
import { acharNoPath, encerrar, iniciar, linhas } from '../processos';

const PROGRAMAS: Record<AgenteId, string> = { 'claude-code': 'claude', opencode: 'opencode' };
export const NOMES_AGENTES: Record<AgenteId, string> = { 'claude-code': 'Claude Code', opencode: 'OpenCode' };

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

export function acharAgente(id: AgenteId): string | null { return acharNoPath(PROGRAMAS[id]); }

export interface EventoAgente { texto?: string; ferramenta?: string; final?: { texto: string; erro: boolean; negadas: number }; uso?: Uso }

/** Traduz uma linha JSON do Claude Code ou do OpenCode. Formato conferido com as versões 2.1 e 2.6. */
export function lerEvento(id: AgenteId, linha: string): EventoAgente | null {
  let e: Record<string, any>;
  try { e = JSON.parse(linha) as Record<string, any>; } catch { return null; }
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
  if (e.type === 'result') return {
    final: { texto: String(e.result ?? e.errors?.[0] ?? ''), erro: Boolean(e.is_error), negadas: Array.isArray(e.permission_denials) ? e.permission_denials.length : 0 },
    uso: { entrada: (e.usage?.input_tokens ?? 0) + (e.usage?.cache_read_input_tokens ?? 0) + (e.usage?.cache_creation_input_tokens ?? 0), saida: e.usage?.output_tokens ?? 0 },
  };
  return null;
}

export interface FimAgente { texto: string; erro: boolean; negadas: number; uso?: Uso }

/** Manda o texto pela entrada padrão e acompanha até o fim. */
export async function conversarComAgente(id: AgenteId, p: ChildProcess, entrada: string, sinal: AbortSignal, aoEvento: (e: EventoAgente) => void): Promise<FimAgente> {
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

/** Claude Code ou OpenCode como cérebro da conversa. As ações continuam passando pelas permissões do app. */
export class ProvedorAgente implements Provedor {
  constructor(readonly id: AgenteId, private readonly modelo: string) {}

  async listarModelos(sinal: AbortSignal): Promise<string[]> {
    const programa = this.programa();
    if (this.id === 'claude-code') return Object.keys(APELIDOS_DO_CLAUDE);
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
    const trava = travarOpenCode('conversar');
    // Sem ferramentas próprias, sem MCP e sem configurações da pessoa: aqui ele só escreve texto.
    const args = this.id === 'claude-code'
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools=', '--strict-mcp-config', '--setting-sources=', '--no-session-persistence', '--system-prompt-file', PAPEL, ...(this.modelo ? ['--model', this.modelo] : [])]
      : ['run', ...trava.args, '--format', 'json', ...(this.modelo ? ['-m', this.modelo] : [])];
    if (this.id === 'claude-code') await writeFile(join(PASTA_VAZIA, PAPEL), TEXTO_DO_PAPEL);
    const proc = iniciar(programa, args, PASTA_VAZIA, this.id === 'opencode' ? trava.env : {});
    const separador = new SeparadorDeAcoes((t) => p.aoTexto(t));
    let recebeu = false;
    const fim = await conversarComAgente(this.id, proc, `<instrucoes>\n${sistema}\n</instrucoes>\n\n${conversa}`, p.sinal, (e) => {
      if (!e.texto) return;
      recebeu = true;
      separador.receber(e.texto);
    });
    if (fim.erro) throw new ErroProvedor(/login|auth|credential/i.test(fim.texto) ? 'chave' : /limit/i.test(fim.texto) ? 'limite' : 'servidor', esconderChaves(fim.texto) || 'O programa falhou.');
    if (!recebeu) separador.receber(fim.texto);
    return { ...separador.terminar(), ...(fim.uso ? { uso: fim.uso } : {}) };
  }

  private programa(): string {
    const programa = acharAgente(this.id);
    if (!programa) throw new ErroProvedor('config', `Não achei o ${NOMES_AGENTES[this.id]} neste PC.`);
    return programa;
  }
}
