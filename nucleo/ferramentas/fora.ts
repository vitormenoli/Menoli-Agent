import { POR_DIA } from '../adiantar';
import type { CuidarDaLista } from '../cuidarDaLista';
import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { contarNovidades, desdeQuando, GRUPOS_DE_NOVIDADE, novidades, periodoDe, type FontesDasNovidades } from '../fora';
import { parecido } from './dia';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

/** O que ele conta de quando a pessoa não estava. */
export function ferramentaDoQueAconteceu(d: { deposito: Deposito; fontes(): FontesDasNovidades; mostrar(): void }): Ferramenta {
  return {
    nome: 'o_que_aconteceu', titulo: 'Contar o que aconteceu', grupo: 'dia', nivel: 'livre', soLeitura: true,
    descricao: 'O que aconteceu enquanto a pessoa estava fora.',
    parametros: esquema(),
    executar: (_a, ctx): Resultado => {
      const agora = ctx.agora(), p = d.deposito.ler().presenca;
      const { desde, ate } = periodoDe(p, agora), l = novidades(d.fontes(), desde, ate), quando = desdeQuando(desde, agora);
      if (!l.length) return { texto: `Nada novo desde ${quando.replace(/^às /, 'as ')}.` };
      if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
      const linhas = GRUPOS_DE_NOVIDADE.flatMap(({ grupo, nome }) => { const daqui = l.filter((x) => x.grupo === grupo); return daqui.length ? [`**${nome}**`, ...daqui.slice(0, 10).map((x) => `- ${x.titulo}${x.texto ? `: ${x.texto}` : ''}`), ...(daqui.length > 10 ? [`- E mais ${daqui.length - 10}.`] : [])] : []; });
      const primeiras = l.filter((x) => x.grupo === 'precisa').slice(0, 2).map((x) => x.titulo);
      return {
        texto: [`Desde ${quando.replace(/^às /, 'as ')}: ${contarNovidades(l)}.`, ...linhas].join('\n'), resumo: contarNovidades(l),
        fala: `${contarNovidades(l).replace(/^./, (c) => c.toUpperCase())}.${primeiras.length ? ` ${primeiras.join('. ')}.` : ''} O resto está na tela.`,
        ...(l.some((x) => x.deFora) ? { externo: true } : {}),
      };
    },
  };
}

/** Uma linha para o "bom dia". */
export function avisoDeFora(d: { deposito: Deposito; fontes(): FontesDasNovidades }, agora: Date): string {
  const p = d.deposito.ler().presenca;
  if (!p.desde || p.visto) return '';
  const { desde, ate } = periodoDe(p, agora), quantas = contarNovidades(novidades(d.fontes(), desde, ate));
  return quantas ? `Enquanto você estava fora: ${quantas}. Diga "o que aconteceu enquanto eu estava fora".` : '';
}

const FAZER = ['uma', 'todas', 'ver', 'parar', 'ligar', 'desligar', 'tirar'] as const;
const COMO_E = `Quando você ficar meia hora sem mexer aqui, eu pego uma tarefa da sua lista por vez e deixo pronta a parte que dá para fazer daqui: pesquisa, texto, comparação. São até ${POR_DIA} por dia. Eu não mando, não compro e não concluo nada, e cada tarefa gasta um pouco do uso da sua IA.`;

export function ferramentaDeAdiantar(d: { deposito: Deposito; lista(): Pick<CuidarDaLista, 'fazer' | 'parar'>; mostrar(): void }): Ferramenta {
  const { deposito } = d;
  const abertas = () => deposito.ler().tarefas.filter((t) => !t.feita);
  const achar = (texto: unknown) => parecido(abertas(), (t) => t.texto, String(texto ?? ''), 'tarefa pendente');
  const ligado = (sim: boolean): (() => string) => { const antes = deposito.ler().adiantar; deposito.mudar((x) => { x.adiantar = { ...x.adiantar, ligado: sim }; }); return () => { deposito.mudar((x) => { x.adiantar = { ...x.adiantar, ligado: antes.ligado }; }); return 'Voltou como estava.'; }; };
  return {
    nome: 'adiantar_tarefa', titulo: 'Adiantar uma tarefa', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
    descricao: 'Trabalha em uma tarefa da lista em segundo plano e deixa o resultado nela, sem concluir.',
    parametros: esquema({
      fazer: { type: 'string', description: 'ver: lê o que já adiantou; tirar: joga esse texto fora; ligar: sempre que a pessoa estiver longe', enum: [...FAZER] },
      tarefa: { type: 'string', description: 'Texto ou parte do texto da tarefa', maxLength: 300 },
    }, ['fazer']),
    botao: () => 'Pode adiantar sempre', detalhe: () => COMO_E,
    exige: (a) => (a.fazer === 'ligar' && !deposito.ler().adiantar.ligado ? 'É a primeira vez que eu vou trabalhar na sua lista sem você pedir.' : null),
    exigeSempre: (a, _c, q) => (q.externo && a.fazer === 'ligar' ? 'Esta conversa tem conteúdo de fora. Foi você que pediu isto?' : null),
    executar: (a, ctx): Resultado => {
      switch (a.fazer as (typeof FAZER)[number]) {
        case 'uma': {
          const t = achar(a.tarefa), como = d.lista().fazer(t);
          return { texto: como === 'na fila' ? `"${t.texto}" está na fila. Começo quando acabar a de agora.` : `Estou adiantando "${t.texto}". Aviso quando acabar.`, resumo: t.texto };
        }
        case 'todas': {
          const quais = abertas().filter((t) => !t.adianto && !t.deFora).slice(0, POR_DIA);
          if (!quais.length) throw new ErroFerramenta(abertas().length ? 'Já olhei todas as tarefas da sua lista. Para fazer uma de novo, diga qual.' : 'A sua lista está vazia.');
          let foram = 0;
          for (const t of quais) try { d.lista().fazer(t); foram++; } catch (e) { if (!foram) throw e; break; }
          return { texto: foram === 1 ? `Estou adiantando "${quais[0]!.texto}". Aviso quando acabar.` : `Vou adiantar ${foram} tarefas, uma por vez, e aviso a cada uma.`, resumo: `${foram} ${foram === 1 ? 'tarefa' : 'tarefas'}` };
        }
        case 'ver': {
          const t = achar(a.tarefa), x = t.adianto;
          if (!x) throw new ErroFerramenta(`Ainda não adiantei "${t.texto}". Quer que eu comece?`);
          if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
          return { texto: x.estado === 'pronto' ? `**${t.texto}**\n\n${x.texto}` : x.estado === 'nao' ? `Em "${t.texto}" eu não consigo ajudar daqui. ${x.texto}`.trim() : `Não consegui adiantar "${t.texto}". ${x.texto}`.trim(), resumo: t.texto, ...(x.estado === 'pronto' ? { fala: `O que eu adiantei de "${t.texto}" está na tela.` } : {}), ...(x.deFora ? { externo: true } : {}) };
        }
        case 'tirar': {
          const t = achar(a.tarefa), antes = t.adianto;
          if (!antes) throw new ErroFerramenta(`Não tem nada adiantado em "${t.texto}".`);
          deposito.mudar((x) => { const y = x.tarefas.find((z) => z.id === t.id); if (y) delete y.adianto; });
          return { texto: `Tirei o que eu tinha deixado em "${t.texto}".`, desfazer: () => { deposito.mudar((x) => { const y = x.tarefas.find((z) => z.id === t.id); if (y) y.adianto = antes; }); return 'O texto voltou para a tarefa.'; } };
        }
        case 'parar': if (a.tarefa) { const t = achar(a.tarefa); return { texto: d.lista().parar(t.id) ? `Parei de adiantar "${t.texto}".` : `Eu não estava adiantando "${t.texto}".` }; } return { texto: d.lista().parar() ? 'Parei de adiantar a sua lista.' : 'Eu não estava adiantando nenhuma tarefa agora.' };
        case 'ligar': return { texto: `Certo. ${COMO_E}`, resumo: 'Adiantar sozinho: ligado', desfazer: ligado(true) };
        case 'desligar': { d.lista().parar(); return { texto: 'Certo, só adianto uma tarefa quando você pedir.', desfazer: ligado(false) }; }
      }
    },
  };
}
