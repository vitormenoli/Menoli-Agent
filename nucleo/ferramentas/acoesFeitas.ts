import { comoFoi, contarAcoes, diaPedido, type GuardaDeAcoes } from '../acoesFeitas';
import { esquema } from '../esquema';
import { ErroFerramenta, type Ferramenta } from './registro';

const MAX_PARA_LER = 40;
const MAX_PARA_CONTAR = 2000;
const hora = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function ferramentasDeAcoesFeitas(o: { guarda: GuardaDeAcoes; ligado(): boolean; mostrar(busca: string): void }): Ferramenta[] {
  return [{
    nome: 'ver_acoes', titulo: 'Ver o que eu já fiz', grupo: 'memoria', nivel: 'livre', soLeitura: true, quieta: true,
    descricao: 'Lista as ações que você, o assistente, já fez em um dia, ou por palavra.',
    parametros: esquema({
      dia: { type: 'string', description: '"hoje", "ontem", dia da semana ou dd/mm', maxLength: 40 },
      busca: { type: 'string', description: 'Nome de arquivo, pasta ou ação', maxLength: 100 },
      abrir: { type: 'string', description: 'Abre a lista na tela', enum: ['sim'] },
    }),
    executar: async (a, { agora }) => {
      const busca = String(a.busca ?? '').trim();
      if (a.abrir) { o.mostrar(busca); return { texto: 'Aqui está tudo que eu fiz.' }; }
      const d = a.dia || !busca ? diaPedido(String(a.dia ?? ''), agora()) : null;
      if (a.dia && !d) throw new ErroFerramenta('Não entendi o dia. Diga "hoje", "ontem", "segunda" ou "28/12".');
      const { itens, mais } = await o.guarda.procurar({ busca, filtro: 'tudo', ...(d ? { de: d.dia, ate: d.dia } : {}) }, MAX_PARA_CONTAR);
      if (!itens.length && !o.ligado()) return { texto: 'O histórico do que eu faço está desligado. Para ligar, clique em "Ver tudo", no quadro "O que eu fiz".' };
      const conta = contarAcoes(itens, mais, d ? d.falado : `com "${busca}"`);
      if (!itens.length) return { texto: conta };
      const lista = itens.slice(0, MAX_PARA_LER).map((x) => `${d ? hora(x.quando) : `${new Date(x.quando).toLocaleDateString('pt-BR')} ${hora(x.quando)}`} ${x.titulo}${x.resumo && x.resumo !== x.titulo ? `: ${x.resumo}` : ''}${x.resultado === 'ok' && !x.voltou ? '' : ` (${comoFoi(x).toLowerCase()})`}`);
      return { texto: `${conta}\n${lista.slice(0, 12).map((l) => `- ${l}`).join('\n')}${lista.length > 12 ? '\n\nO resto está em "Ver tudo", no quadro "O que eu fiz".' : ''}`, fala: conta, paraIa: `${conta}\n${lista.join('\n')}` };
    },
  }];
}
