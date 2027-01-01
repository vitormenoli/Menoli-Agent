import { acharAgente, falouDoAgente, GRUPOS_DO_AGENTE, guardarAgente, lerAgente, type Agente, type Agentes, type AgenteNovo, type CopiaDoProjeto, type GrupoDoAgente } from '../agentes';
import { acessoTotal } from '../autonomo';
import type { Deposito } from '../deposito';
import { esquema, type Args } from '../esquema';
import type { DoCliente, DoServidor } from '../protocolo';
import { normalizar } from '../texto';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

const ESTADOS = { rodando: 'trabalhando', esperando: 'esperando a sua permissão', pronto: 'terminou', erro: 'parou com erro', parado: 'foi parado' };
const GRUPOS = Object.keys(GRUPOS_DO_AGENTE) as GrupoDoAgente[];

export const fichaDoAgente = (a: AgenteNovo): string => [
  a.nome, a.faz, '', `Pode usar: ${a.grupos.length ? a.grupos.map((g) => GRUPOS_DO_AGENTE[g].toLowerCase()).join(', ') : 'nada, só conversa'}`,
  `IA: ${a.cerebro || 'a mesma que eu uso'}${a.modelo ? `, ${a.modelo}` : ''}`, `Pasta: ${a.pasta || 'a que você disser no pedido'}`, ...(a.instrucoes ? ['', a.instrucoes] : []),
].join('\n');

const DE_ARQUIVO = /\b(?:arquivos?|pastas?)\b|\w\.(?:txt|md|csv|docx?|pdf|xlsx?|json|html?|css|jsx?|tsx?|py|srt)\b/;

/** A pessoa disse que a pasta dela não deve mudar. Se a IA esquecer disso, o agente mexe no projeto de verdade. */
export const pediuCopia = (pedido: string): boolean => { const n = normalizar(pedido); return /\bcopias? (?:separad|propria|so (?:dele|dela|para|pra)\b)|\bem (?:uma |outra |duas )?copias? (?:do projeto|dele|dela)\b|\b(?:em|numa|noutra) (?:uma |cada |sua )?(?:outra |nova |propria )?branch(?:es)? (?:separad|propria|nova)|\b(?:em|num) (?:um |cada |seu )?(?:outro |novo )?worktrees?\b|\b(?:em outra|noutra|em uma nova|numa nova) branch\b/.test(n) && !/\bsem (?:fazer |criar |usar |uma |nenhuma )*(?:copia|worktree)\b/.test(n); };

/** Até aqui, e aí a IA conta como estão e decide se espera mais. */
const PRAZO_DA_ESPERA_MS = 15 * 60_000;
const e = (nomes: readonly string[]): string => (nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0] ?? '');

async function esperar(agentes: Agentes, quais: readonly Agente[], ctx: Pick<Contexto, 'sinal' | 'contar'>): Promise<void> {
  const ativos = () => agentes.trabalhos.filter((t) => (t.estado === 'rodando' || t.estado === 'esperando') && quais.some((x) => x.id === t.agente));
  const juntos = ativos();
  if (!juntos.length) return;
  let dito = '';
  const contar = (): void => {
    const agora = ativos(), travados = agora.filter((t) => t.estado === 'esperando');
    const t = !agora.length ? dito : `Esperando ${e(agora.map((x) => x.nome))}${travados.length ? `. ${e(travados.map((x) => x.nome))}: falta a sua permissão, na janela do Menoli` : ''}`;
    if (t !== dito) ctx.contar?.(dito = t);
  };
  contar();
  const relogio = setInterval(contar, 1500);
  try { await agentes.esperar(juntos, ctx.sinal, PRAZO_DA_ESPERA_MS); } finally { clearInterval(relogio); }
}

export function ferramentasDosAgentes(d: { deposito: Deposito; agentes: () => Agentes; pasta(dita: string): Promise<string>; copiar?(pasta: string, nome: string): Promise<CopiaDoProjeto>; cerebros(): Array<{ id: string; nome: string; pronto: boolean }>; mostrar(): void }): Ferramenta[] {
  const { deposito } = d;
  const todos = () => deposito.ler().agentes;
  const achar = (nome: unknown): Agente => {
    const a = acharAgente(todos(), String(nome));
    if (a) return a;
    throw new ErroFerramenta(todos().length ? `Não tenho um agente chamado "${String(nome).slice(0, 40)}". Os seus são: ${todos().map((x) => x.nome).join(', ')}.` : 'Você ainda não criou nenhum agente. Diga, por exemplo, "cria um agente que revisa código".');
  };
  const montar = async (a: Args): Promise<{ novo: AgenteNovo; velho: Agente | null }> => {
    const velho = todos().find((x) => normalizar(x.nome) === normalizar(String(a.nome)).trim()) ?? null;
    const ditos = a.pode_usar === undefined ? null : GRUPOS.filter((g) => normalizar(String(a.pode_usar)).includes(g));
    const cerebro = a.ia === undefined ? velho?.cerebro ?? '' : d.cerebros().find((c) => [c.id, c.nome].some((x) => normalizar(x) === normalizar(String(a.ia)).trim()))?.id;
    if (cerebro === undefined) throw new ErroFerramenta(`Não conheço a IA "${String(a.ia).slice(0, 40)}". As prontas são: ${d.cerebros().filter((c) => c.pronto).map((c) => c.nome).join(', ')}.`);
    const lido = lerAgente({ ...velho, nome: velho?.nome ?? a.nome, faz: a.faz, instrucoes: a.instrucoes ?? velho?.instrucoes, cerebro, modelo: a.ia === undefined ? velho?.modelo : '', grupos: ditos ?? velho?.grupos ?? ['arquivos', 'internet'], pasta: a.pasta ? await d.pasta(String(a.pasta)) : velho?.pasta });
    if (!lido.ok) throw new ErroFerramenta(lido.porque);
    return { novo: lido.agente, velho };
  };
  const agente = { type: 'string' as const, description: 'Nome do agente', maxLength: 60 };
  const mexeEmArquivos = (x: Agente): boolean => x.grupos.some((g) => g === 'arquivos' || g === 'terminal');
  /** Uma IA pequena esquece de dizer `copia`, e a pessoa pediu para a pasta dela ficar como está. */
  const querCopia = (a: Args, x: Agente, pedido: string): boolean => d.copiar !== undefined && (a.copia === true || (mexeEmArquivos(x) && pediuCopia(pedido)));
  return [
    {
      nome: 'criar_agente', titulo: 'Criar um agente', grupo: 'agentes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Cria um agente que trabalha em segundo plano com instruções próprias, ou muda o que já tem esse nome.',
      parametros: esquema({
        nome: { type: 'string', description: 'Nome curto e fácil de falar, como "Revisor"', maxLength: 40 },
        faz: { type: 'string', description: 'O que ele faz, em uma frase', maxLength: 200 },
        instrucoes: { type: 'string', description: 'Como ele deve trabalhar, escrito por você a partir do pedido', maxLength: 6000 },
        pode_usar: { type: 'string', description: `O que ele precisa, separado por vírgula: ${GRUPOS.join(', ')}. Para ler ou revisar textos, arquivos`, maxLength: 120 },
        pasta: { type: 'string', description: 'Só se a pessoa disser', maxLength: 500 },
        ia: { type: 'string', description: 'Só se a pessoa disser qual IA', maxLength: 60 },
      }, ['nome', 'faz']),
      botao: () => 'Salvar agente',
      detalhe: async (a) => { const { novo, velho } = await montar(a); return `${velho ? 'No lugar do que ele é hoje.\n\n' : ''}${fichaDoAgente(novo)}`; },
      executar: async (a, { agora }) => {
        const { novo, velho } = await montar(a);
        const { agente: feito, antes } = guardarAgente(deposito, novo, velho?.id, agora());
        return {
          texto: antes ? `Mudei o agente ${feito.nome}.` : `Criei o agente ${feito.nome}. Para usar, diga "manda o ${feito.nome}" e o que ele deve fazer.`, resumo: feito.nome,
          desfazer: () => {
            if (antes) { guardarAgente(deposito, antes, antes.id, agora()); return `O agente ${antes.nome} voltou como era.`; }
            d.agentes().esquecer(feito.id);
            deposito.mudar((x) => { x.agentes = x.agentes.filter((y) => y.id !== feito.id); });
            return `Tirei o agente ${feito.nome}.`;
          },
        };
      },
    },
    {
      nome: 'chamar_agente', titulo: 'Mandar trabalho para um agente seu', grupo: 'agentes', nivel: 'confirmar', autonoma: 'sem-externo', sigilosa: true,
      descricao: 'Manda um trabalho para um agente que a pessoa criou. O app avisa no fim. Não é o Claude Code nem o escritório.',
      parametros: esquema({ agente, pedido: { type: 'string', description: 'O trabalho, completo: ele não vê esta conversa', maxLength: 8000 }, pasta: { type: 'string', description: 'Só se a pessoa disser outra pasta', maxLength: 500 }, ...(d.copiar ? { copia: { type: 'boolean' as const, description: 'Ele trabalha em uma cópia do projeto, em outra branch do Git. Use com mais de um no mesmo projeto' } } : {}) }, ['agente', 'pedido']),
      liberada: (a, _c, { pedido }) => falouDoAgente(acharAgente(todos(), String(a.agente)), pedido),
      detalhe: async (a, _c, quando) => { const x = achar(a.agente); return `${x.nome}: ${x.faz}\nPasta: ${a.pasta ? await d.pasta(String(a.pasta)) : x.pasta || 'nenhuma'}${querCopia(a, x, quando?.pedido ?? '') ? ', em uma cópia separada, com outra branch' : ''}\n\n${String(a.pedido)}`; },
      executar: async (a, ctx) => {
        const x = achar(a.agente);
        // Sem isso ele tentaria de tudo por vários minutos, sem nunca conseguir abrir o arquivo.
        if (!mexeEmArquivos(x) && DE_ARQUIVO.test(normalizar(`${a.pedido} ${ctx.pedido}`))) throw new ErroFerramenta(`O agente ${x.nome} não pode mexer em arquivos. Na janela Agentes, edite o ${x.nome} e marque "${GRUPOS_DO_AGENTE.arquivos}".`);
        const pasta = a.pasta ? await d.pasta(String(a.pasta)) : ctx.pasta ?? '';
        d.agentes().conferir(x.id);
        let copia: CopiaDoProjeto | undefined;
        if (d.copiar && querCopia(a, x, ctx.pedido)) {
          if (!mexeEmArquivos(x)) throw new ErroFerramenta(`O agente ${x.nome} não mexe em arquivos, então não precisa de cópia.`);
          if (!pasta && !x.pasta) throw new ErroFerramenta('Diga a pasta do projeto, para eu fazer a cópia.');
          copia = await d.copiar(pasta || await d.pasta(x.pasta), x.nome);
        }
        const t = d.agentes().mandar(x.id, String(a.pedido), { pessoa: ctx.pedido, ...(pasta ? { pasta } : {}), externo: ctx.externo === true, semTotal: acessoTotal(deposito.ler().config) && !ctx.total, ...(ctx.relatar ? { relatar: ctx.relatar } : {}), ...(copia ? { copia } : {}) });
        return { texto: `Mandei para o agente ${x.nome}. Ele trabalha em segundo plano, e eu aviso quando terminar.`, paraIa: `Mandei para o agente ${x.nome}${copia ? `, em uma cópia do projeto, na branch ${copia.branch}${copia.semCommit ? `. ${copia.semCommit} arquivos da pessoa ainda sem commit não foram junto: conte isso a ela` : ''}` : ''}. O relatório chega nesta conversa quando ele terminar. Se este pedido precisa do resultado dele, chame ver_agentes com esperar.`, fala: `Mandei para o ${x.nome}. Te aviso quando terminar.`, resumo: `${x.nome}: ${t.pedido}`, desfazer: () => (d.agentes().parar(x.id).length ? `Parei o ${x.nome}. ${copia ? `O que ele já tinha mudado fica na branch ${copia.branch}.` : 'O que ele já tinha mudado continua: desfaça em "O que eu fiz".'}` : `O ${x.nome} já tinha terminado.${copia ? ` O que ele fez está na branch ${copia.branch}, fora da sua pasta.` : ''}`) };
      },
    },
    {
      nome: 'ver_agentes', titulo: 'Ver os seus agentes', grupo: 'agentes', nivel: 'livre', soLeitura: true,
      descricao: 'Diz quais agentes a pessoa criou, o que cada um está fazendo e o último resultado.',
      parametros: esquema({ agente: { ...agente, description: 'Só para ver um' }, esperar: { type: 'boolean', description: 'Espera terminarem, quando este pedido precisa do resultado' } }),
      executar: async (a, ctx) => {
        const quais = a.agente ? [achar(a.agente)] : todos();
        if (a.esperar === true) await esperar(d.agentes(), quais, ctx);
        if (!quais.length) return { texto: 'Você ainda não criou nenhum agente. Diga, por exemplo, "cria um agente que revisa código".' };
        const linhas = quais.map((x) => {
          const t = d.agentes().trabalhos.find((y) => y.agente === x.id);
          return { x, t, texto: `${x.nome}: ${t ? `${ESTADOS[t.estado]}${t.andamento ? ` (${t.andamento.toLowerCase()}, passo ${t.passos})` : ''}, no pedido "${t.pedido.slice(0, 100)}"` : `parado. ${x.faz}`}` };
        });
        const agindo = linhas.filter((l) => l.t && ['rodando', 'esperando'].includes(l.t.estado));
        const resultados = linhas.flatMap((l) => (l.t?.resultado ? [`${l.x.nome} respondeu:\n${l.t.resultado}`] : l.t?.onde ? [`${l.x.nome}: ${l.t.onde}`] : []));
        if (ctx.origem !== 'ia' && !a.agente) d.mostrar();
        return {
          texto: linhas.map((l) => l.texto).join('\n'), externo: resultados.length > 0, paraIa: [...linhas.map((l) => l.texto), ...resultados].join('\n'),
          fala: agindo.length ? agindo.map((l) => `${l.x.nome} está ${l.t!.estado === 'esperando' ? 'esperando a sua permissão' : 'trabalhando'}.`).join(' ') : quais.length === 1 ? `${quais[0]!.nome} não está trabalhando agora.` : 'Nenhum agente está trabalhando agora.',
        };
      },
    },
    {
      nome: 'parar_agente', titulo: 'Parar um agente', grupo: 'agentes', nivel: 'livre',
      descricao: 'Para um agente que a pessoa criou, ou "todos".', parametros: esquema({ agente }, ['agente']),
      executar: (a) => {
        const nome = normalizar(String(a.agente));
        const parados = d.agentes().parar(/^(?:todos|todas)$/.test(nome) ? undefined : achar(a.agente).id);
        return { texto: parados.length ? `Parei: ${parados.join(', ')}.` : 'Ele não estava trabalhando.' };
      },
    },
    {
      nome: 'apagar_agente', titulo: 'Apagar um agente', grupo: 'agentes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Apaga um agente que a pessoa criou.', parametros: esquema({ agente }, ['agente']),
      detalhe: (a) => fichaDoAgente(achar(a.agente)),
      executar: (a) => {
        const x = achar(a.agente);
        d.agentes().esquecer(x.id);
        deposito.mudar((y) => { y.agentes = y.agentes.filter((z) => z.id !== x.id); });
        return { texto: `Apaguei o agente ${x.nome}.`, resumo: x.nome, desfazer: () => { if (!todos().some((y) => y.id === x.id)) deposito.mudar((y) => { y.agentes = [...y.agentes, x]; }); return `O agente ${x.nome} voltou.`; } };
      },
    },
  ];
}

/** Os cliques da aba Seus agentes. O app e a demonstração usam o mesmo caminho. */
export async function mexerNosAgentes(d: { deposito: Deposito; agentes: Agentes; pasta(dita: string): Promise<string> }, m: Extract<DoCliente, { tipo: 'agente' }>, agora: Date): Promise<DoServidor | null> {
  const aviso = (texto: string, tom: 'ok' | 'erro' = 'ok'): DoServidor => ({ tipo: 'aviso', titulo: 'Seus agentes', texto, falar: false, tom });
  try {
    if (m.fazer === 'salvar') {
      const lido = lerAgente(m.agente);
      if (!lido.ok) return aviso(lido.porque, 'erro');
      const pasta = lido.agente.pasta ? await d.pasta(lido.agente.pasta) : '';
      const { agente, antes } = guardarAgente(d.deposito, { ...lido.agente, pasta }, typeof m.id === 'string' ? m.id : undefined, agora);
      return aviso(antes ? `Mudei o agente ${agente.nome}.` : `Criei o agente ${agente.nome}. Diga "manda o ${agente.nome}" e o que ele deve fazer.`);
    }
    if (typeof m.id !== 'string') return null;
    if (m.fazer === 'parar') { d.agentes.parar(m.id); return null; }
    if (m.fazer === 'mandar') { const t = d.agentes.mandar(m.id, String(m.pedido ?? ''), { pessoa: String(m.pedido ?? '') }); return aviso(`Mandei para o ${t.nome}.`); }
    d.agentes.esquecer(m.id);
    d.deposito.mudar((x) => { x.agentes = x.agentes.filter((y) => y.id !== m.id); });
    return null;
  } catch (e) {
    if (e instanceof ErroFerramenta) return aviso(e.message, 'erro');
    throw e;
  }
}
