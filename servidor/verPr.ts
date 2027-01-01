import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { semComandos } from '../nucleo/linhaDeComando';
import type { GitHub } from './github';
import { Remoto } from './pr';

const CABE = 14_000;
const CABE_CADA = 1200;
const MAX_LINHAS = 160;
const CABE_REGISTRO = 12_000;
const RUIM = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'error']);

interface Conferencia { id: number; name: string; status: string; conclusion: string | null; app?: { slug?: string } | null; output?: { title?: string | null; summary?: string | null } }
interface Situacao { context: string; state: string; description: string | null }
interface Dito { user: { login: string } | null; body: string | null; created_at?: string; submitted_at?: string; state?: string; path?: string; line?: number | null; original_line?: number | null }
interface Aberto { number: number; html_url: string; title: string; state: string; draft: boolean; merged: boolean; merged_at: string | null; mergeable: boolean | null; base: { ref: string; repo: { full_name: string } }; head: { ref: string; sha: string }; commits: number; additions: number; deletions: number; changed_files: number }

/** O que o teste escreveu perto do erro, sem as horas e as cores. */
export function pertoDoErro(registro: string): string {
  const linhas = semComandos(registro).split('\n').map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').slice(0, 400));
  const acabou = linhas.findIndex((l) => l.startsWith('##[error]Process completed'));
  const ate = acabou < 0 ? linhas.length : acabou + 1;
  // O passo que falhou começa aqui; os de antes, como baixar o projeto, não interessam.
  const passo = linhas.slice(0, ate).findLastIndex((l) => l.startsWith('##[group]Run '));
  const de = Math.max(0, ate - MAX_LINHAS, acabou < 0 ? 0 : passo);
  // Em um teste comprido, o que falhou pode ter aparecido bem antes do fim.
  const antes = linhas.slice(Math.max(0, passo), de).filter((l) => /^\s*(?:FAIL\b|✗|×|✖|not ok\b|##\[error\]|Error:|E {3})|\berror(?: TS\d+)?: /.test(l)).slice(-30);
  const fim = linhas.slice(de, ate).join('\n');
  return `${antes.length ? `${antes.join('\n').slice(0, 3000)}\n(...)\n` : ''}${fim.length > CABE_REGISTRO ? `(...)\n${fim.slice(-CABE_REGISTRO)}` : fim}`;
}

export interface VistaDoPr { texto: string; fala: string; resumo: string }

/** Como está um pull request: os testes, as revisões e os comentários. Só lê. */
export async function verPr(pasta: string, pedido: { numero?: number; teste?: string }, gh: GitHub, sinal: AbortSignal): Promise<VistaDoPr> {
  const r = await Remoto.abrir(pasta, gh, sinal);
  const meu = await r.repositorio();
  const onde = [meu.full_name, ...(meu.fork && meu.parent ? [meu.parent.full_name] : [])];
  let repo = onde[0]!;
  let numero = pedido.numero;
  if (numero === undefined) {
    if (!r.branch) throw new ErroFerramenta('Diga o número do pull request, porque esse projeto está fora de qualquer branch.');
    for (const x of onde) {
      const achados = await gh.api<Aberto[]>(`repos/${x}/pulls?state=all&sort=created&direction=desc&per_page=10&head=${encodeURIComponent(`${meu.owner.login}:${r.branch}`)}`, sinal);
      const melhor = achados.find((p) => p.state === 'open') ?? achados[0];
      if (melhor) { repo = x; numero = melhor.number; break; }
    }
    if (numero === undefined) throw new ErroFerramenta(`A branch ${r.branch} ainda não tem pull request.`);
  }
  const caminho = `repos/${repo}/pulls/${numero}`;
  const p = await gh.api<Aberto>(caminho, sinal);
  const [{ check_runs: rodadas }, { statuses }] = await Promise.all([gh.api<{ check_runs: Conferencia[] }>(`repos/${repo}/commits/${p.head.sha}/check-runs?per_page=100`, sinal), gh.api<{ statuses: Situacao[] }>(`repos/${repo}/commits/${p.head.sha}/status?per_page=100`, sinal)]);
  const testes = [
    ...rodadas.map((x) => ({ nome: x.name, estado: x.status !== 'completed' ? 'rodando' : RUIM.has(x.conclusion ?? '') ? 'falhou' : 'passou', id: x.app?.slug === 'github-actions' ? x.id : 0, nota: [x.output?.title, x.output?.summary].filter(Boolean).join(': ') })),
    ...statuses.map((x) => ({ nome: x.context, estado: x.state === 'pending' ? 'rodando' : RUIM.has(x.state) ? 'falhou' : 'passou', id: 0, nota: x.description ?? '' })),
  ];
  const quantos = (e: string) => testes.filter((x) => x.estado === e);

  const procurado = pedido.teste?.trim().toLowerCase();
  if (procurado) {
    const t = testes.find((x) => x.nome.toLowerCase() === procurado) ?? testes.find((x) => x.estado === 'falhou' && x.nome.toLowerCase().includes(procurado)) ?? testes.find((x) => x.nome.toLowerCase().includes(procurado));
    if (!t) throw new ErroFerramenta(testes.length ? `Não achei esse teste. Os deste pull request são: ${testes.slice(0, 60).map((x) => x.nome).join(', ')}.` : 'Este pull request não tem nenhum teste no GitHub.');
    const escrito = t.id && t.estado !== 'rodando' ? pertoDoErro(await gh.registro(`repos/${repo}/actions/jobs/${t.id}/logs`, sinal)) : '';
    return { resumo: `${t.nome}: ${t.estado}`, fala: `O teste ${t.nome} ${t.estado === 'rodando' ? 'ainda está rodando' : t.estado}.`, texto: `Teste ${t.nome} do pull request #${p.number}: ${t.estado}.${t.nota ? `\n${semComandos(t.nota).slice(0, 2000)}` : ''}${escrito ? `\n${t.estado === 'falhou' ? 'O que ele escreveu, até o erro' : 'O fim do que ele escreveu'}:\n${escrito}` : t.estado === 'rodando' ? '' : '\nO registro dele não fica no GitHub.'}` };
  }

  const [revisoes, noCodigo, soltos] = await Promise.all([gh.api<Dito[]>(`${caminho}/reviews?per_page=100`, sinal), gh.api<Dito[]>(`${caminho}/comments?per_page=100&sort=created&direction=desc`, sinal), gh.api<Dito[]>(`repos/${repo}/issues/${numero}/comments?per_page=100`, sinal)]);
  const VOTO: Record<string, string> = { APPROVED: 'aprovou', CHANGES_REQUESTED: 'pediu mudanças', COMMENTED: 'comentou', DISMISSED: 'teve a revisão dispensada' };
  const ditos = [
    ...revisoes.filter((x) => x.body?.trim() || x.state !== 'COMMENTED').map((x) => ({ quando: x.submitted_at ?? '', quem: x.user?.login, como: VOTO[x.state ?? ''] ?? 'comentou', corpo: x.body })),
    ...noCodigo.map((x) => ({ quando: x.created_at ?? '', quem: x.user?.login, como: `comentou em ${x.path}${x.line ?? x.original_line ? `:${x.line ?? x.original_line}` : ''}${x.line === null ? ' (essa linha já mudou)' : ''}`, corpo: x.body })),
    ...soltos.map((x) => ({ quando: x.created_at ?? '', quem: x.user?.login, como: 'comentou', corpo: x.body })),
  ].sort((a, b) => b.quando.localeCompare(a.quando));
  const partes: string[] = [];
  let sobra = CABE;
  for (const d of ditos) {
    const corpo = semComandos(d.corpo ?? '').trim();
    const t = `${d.quem ?? 'alguém'} ${d.como}${corpo ? `: ${corpo.length > CABE_CADA ? `${corpo.slice(0, CABE_CADA)} (continua)` : corpo}` : '.'}`;
    if (t.length > sobra) { partes.push(`(e mais ${ditos.length - partes.length}, mais antigos)`); break; }
    partes.push(t); sobra -= t.length;
  }

  const falhou = quantos('falhou'); const rodando = quantos('rodando');
  const estado = p.merged || p.merged_at ? 'já foi juntado' : p.state !== 'open' ? 'foi fechado sem juntar' : p.draft ? 'está aberto, como rascunho' : 'está aberto';
  const sobreTestes = !testes.length ? 'Sem testes no GitHub' : falhou.length ? `${falhou.length === 1 ? '1 teste falhou' : `${falhou.length} testes falharam`}` : rodando.length ? 'Nenhum teste falhou até agora' : testes.length === 1 ? 'O teste passou' : `Os ${testes.length} testes passaram`;
  const faltam = rodando.length ? `, e ${rodando.length === 1 ? 'falta 1' : `faltam ${rodando.length}`}` : '';
  return {
    resumo: `#${p.number}: ${sobreTestes.toLowerCase()}${faltam}`, fala: `O pull request ${p.number} ${estado}. ${sobreTestes}${faltam}.`,
    texto: [
      `Pull request #${p.number}, ${p.title}, ${estado}. ${p.head.ref} para ${p.base.ref}, em ${p.base.repo.full_name}.\n${p.html_url}`,
      `${p.commits === 1 ? '1 commit' : `${p.commits} commits`}, ${p.changed_files === 1 ? '1 arquivo' : `${p.changed_files} arquivos`}, +${p.additions} -${p.deletions}.${p.state === 'open' && p.mergeable === false ? ` Tem conflito com a ${p.base.ref}.` : ''}${p.state === 'open' && p.head.ref === r.branch && repo === meu.full_name ? await aindaAqui(r, p.head.sha) : ''}`,
      `${sobreTestes}${faltam}.${falhou.length ? ` Falhou: ${falhou.slice(0, 40).map((x) => x.nome).join(', ')}. Para ler o erro, peça de novo com teste.` : ''}${rodando.length ? ` Rodando: ${rodando.slice(0, 40).map((x) => x.nome).join(', ')}.` : ''}`,
      partes.length ? `O que disseram, do mais novo para o mais antigo:\n${partes.join('\n\n')}` : 'Ninguém comentou.',
    ].join('\n\n'),
  };
}

/** O que está neste PC e ainda não foi para o pull request. */
async function aindaAqui(r: Remoto, la: string): Promise<string> {
  if (!await r.git.existe(la)) return '';
  const n = Number((await r.git.chamar(['rev-list', '--count', `${la}..HEAD`]).catch(() => '0')).trim());
  return n ? ` Neste PC, ${n === 1 ? 'tem 1 commit que ainda não foi enviado' : `tem ${n} commits que ainda não foram enviados`}.` : '';
}
