import { esquema } from '../esquema';
import { andamento, lerEtapas, MARCAR_ETAPAS, MAX_ETAPAS } from '../etapas';
import { ErroFerramenta, type Ferramenta } from './registro';

export const ferramentaDeEtapas = (): Ferramenta => ({
  nome: MARCAR_ETAPAS, titulo: 'Lista de etapas', grupo: 'ajustes', nivel: 'livre', soLeitura: true, quieta: true,
  descricao: 'Mostra à pessoa as etapas de um pedido comprido e risca as que terminaram. Use só quando o trabalho tem três ou mais partes, como mexer em vários arquivos: mande a lista antes de começar, e de novo, inteira, cada vez que uma etapa termina. Só marque como feita a que você conferiu. Não use para pergunta, conversa ou pedido de uma ação só.',
  parametros: esquema({ etapas: { type: 'string', maxLength: 4000, description: 'A lista inteira, uma etapa curta por linha. No começo da linha: [x] terminou, [>] fazendo agora, [ ] falta' } }, ['etapas']),
  executar: ({ etapas }) => {
    const lista = lerEtapas(String(etapas));
    if (!lista.length) throw new ErroFerramenta('A lista veio vazia. Mande uma etapa por linha, como "[ ] Criar a página".');
    const cheia = lista.length === MAX_ETAPAS ? ` Cabem ${MAX_ETAPAS} etapas.` : '';
    return { texto: `A pessoa está vendo a lista: ${andamento(lista)} prontas.${cheia}`, etapas: lista };
  },
});
