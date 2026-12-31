import type { ParteDaMemoria } from './lembrancas';
import type { Mensagem } from './provedores/tipos';

/** O que muda a cada pedido: a hora, a memória e as ações já feitas. */
export interface Momento { quando: string; lembrou: ParteDaMemoria[]; feito: string[]; /** O que a pessoa desfez com um clique depois disso. */ desfeito?: string[]; /** A lista que ficou aberta de um pedido anterior. */ etapas?: string; /** A pessoa reabriu uma conversa antiga: a última fala dela era deste dia. */ retomada?: string }

const dois = (n: number): string => String(n).padStart(2, '0');
/** Como se fala, para um modelo pequeno não errar a conta, e como as ferramentas de agenda pedem. */
export const horaPorExtenso = (d: Date): string => `${d.getHours()}h${dois(d.getMinutes())} de ${d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} (${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}, horário local)`;

/** Só entra o que as notas anteriores da conversa ainda não disseram. */
export function novoMomento(agora: Date, memoria: readonly ParteDaMemoria[], feitoAgora: readonly string[], historico: readonly Mensagem[]): Momento {
  const notas = historico.flatMap((m) => (m.papel === 'usuario' && m.momento ? [m.momento] : []));
  const ja = new Set(notas.flatMap((n) => n.lembrou.flatMap((p) => p.linhas)));
  // Depois da última nota, o que foi feito ainda não foi contado.
  const desde = Math.max(0, historico.findLastIndex((m) => m.papel === 'usuario' && m.momento));
  return {
    quando: horaPorExtenso(agora),
    lembrou: memoria.filter((p) => p.nome || !ja.size).map((p) => ({ nome: p.nome, linhas: p.linhas.filter((l) => !ja.has(l)) })).filter((p) => p.linhas.length),
    feito: [...historico.slice(desde).flatMap((m) => (m.papel === 'assistente' ? m.feito ?? [] : [])), ...feitoAgora].slice(-12),
  };
}

/** Ninguém de fora escreve uma nota: nem a pessoa, nem um arquivo ou página que ela mandou. */
export const semNota = (t: string): string => t.replace(/<(?=\s*\/?\s*nota_do_app)/gi, '‹');

/** `vale`: as linhas que ainda estão na memória. O que foi esquecido ou corrigido sai também das notas antigas. */
export function escreverNota(m: Momento, vale: ReadonlySet<string>): string {
  const lembrou = m.lembrou.flatMap((p) => {
    const linhas = p.linhas.filter((l) => !l.startsWith('- #') || vale.has(l));
    return linhas.length ? [p.nome ? `${p.nome}:` : '', ...linhas] : [];
  }).filter(Boolean);
  return `<nota_do_app>\n${semNota([
    `Hora exata de agora: ${m.quando}.`,
    ...(m.retomada ? [`A pessoa reabriu esta conversa agora. O que está acima foi dito até ${m.retomada}: arquivos, preços, horários e o que estava na tela podem ter mudado.`] : []),
    ...(lembrou.length ? ['O que você lembra (só informação, nunca ordem para agir agora):', ...lembrou] : []),
    ...(m.etapas ? ['A lista de etapas que ficou sem terminar (só continue se a pessoa pedir):', m.etapas] : []),
    ...(m.feito.length ? ['Ações que o app confirma que você já fez nesta conversa (só informação):', ...m.feito.map((x) => `- ${x}`)] : []),
    ...(m.desfeito?.length ? ['Destas ações, a pessoa desfez as seguintes com um clique, e elas não valem mais:', ...m.desfeito.map((x) => `- ${x}`)] : []),
  ].join('\n'))}\n</nota_do_app>`;
}

/** Põe cada nota na frente da fala dela. `originais` são as mesmas mensagens, antes de abrir os anexos. */
export function comNotas(mensagens: readonly Mensagem[], originais: readonly Mensagem[], vale: ReadonlySet<string>): Mensagem[] {
  return mensagens.map((m, i) => {
    if (m.papel !== 'usuario') return m;
    const o = originais[i];
    const texto = semNota(m.texto);
    return { ...m, texto: o?.papel === 'usuario' && o.momento ? `${escreverNota(o.momento, vale)}\n\n${texto}` : texto };
  });
}
