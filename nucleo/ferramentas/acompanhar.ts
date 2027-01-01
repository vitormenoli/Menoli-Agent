import { ESTADOS_DO_QUADRO, resumoDoQuadro, type Tarefa } from '../andamento';
import { esquema } from '../esquema';
import type { Ferramenta } from './registro';

export interface FontesDeAcompanhar {
  /** Tudo que está no quadro, menos este próprio pedido. */
  tarefas(pedido: string): Tarefa[];
  mostrar(ver: 'tarefas' | 'navegador'): void;
  /** O navegador dele existe aqui? */
  navegador(): boolean;
}

const linha = (t: Tarefa): string => `- ${ESTADOS_DO_QUADRO.find((e) => e.estado === t.estado)!.nome}: ${t.quem ? `${t.quem}, ` : ''}${t.titulo}${t.tipo === 'pedido' && t.agora ? ` (agora: ${t.agora})` : ''}`;

export function ferramentaDeAcompanhar(f: FontesDeAcompanhar): Ferramenta {
  return {
    nome: 'acompanhar', titulo: 'Mostrar o que estou fazendo', grupo: 'ajustes', nivel: 'livre', soLeitura: true, quieta: true,
    descricao: 'Abre a tela com as suas tarefas (em andamento, esperando a pessoa, concluídas) ou com o seu navegador ao vivo, e diz em que pé estão.',
    parametros: esquema({ ver: { type: 'string', description: 'O que abrir', enum: ['tarefas', 'navegador'] } }, ['ver']),
    executar: async (a, ctx) => {
      const ver = a.ver === 'navegador' && f.navegador() ? 'navegador' : 'tarefas';
      f.mostrar(ver);
      if (ver === 'navegador') return { texto: 'Está na tela. Se quiser mexer no meio do que eu estiver fazendo, clique em Assumir.' };
      const todas = f.tarefas(ctx.pedido), vivas = todas.filter((t) => t.fim === undefined);
      const resumo = resumoDoQuadro(todas), lista = todas.slice(0, 20).map(linha).join('\n');
      if (!resumo) return { texto: todas.length ? 'Não estou fazendo nada agora. O que eu já terminei está na tela.' : 'Não estou fazendo nada agora.', ...(todas.length ? { paraIa: `Nada andando agora.\n${lista}` } : {}) };
      const principal = vivas.find((t) => t.estado === 'esperando') ?? vivas[0];
      return { texto: `${resumo[0]!.toUpperCase()}${resumo.slice(1)}.${principal ? ` ${principal.titulo}${principal.agora ? `: ${principal.agora}` : ''}.` : ''}`, paraIa: lista };
    },
  };
}
