import { contarEscolha, lerOpcoes, PARAMETROS_DA_PERGUNTA, PERGUNTAR } from '../perguntas';
import { ErroFerramenta, type Ferramenta } from './registro';

export const ferramentaDePerguntas = (): Ferramenta => ({
  nome: PERGUNTAR, titulo: 'Perguntar com opções', grupo: 'ajustes', nivel: 'livre', soLeitura: true, quieta: true,
  descricao: 'Para no meio do pedido e pergunta à pessoa, com opções para ela clicar ou falar. Use quando a resposta muda o que você vai fazer e não dá para descobrir sozinho: gosto, um de dois caminhos, o que fica de fora. Não use para pedir permissão, que o app já pede, nem para o que é fácil mudar depois.',
  parametros: PARAMETROS_DA_PERGUNTA,
  executar: async ({ pergunta, opcoes, varias }, ctx) => {
    if (!ctx.escolher) throw new ErroFerramenta('Aqui não há ninguém para responder. Siga pela opção mais fácil de desfazer e diga, no fim, qual foi.');
    const lista = lerOpcoes(String(opcoes));
    if (lista.length < 2) throw new ErroFerramenta('Faltam opções. Mande de 2 a 6, uma por linha, como "Azul: combina com o site".');
    const r = await ctx.escolher({ pergunta: String(pergunta), opcoes: lista, ...(varias === true ? { varias: true as const } : {}) });
    return { texto: contarEscolha(r.escolha, r.motivo) };
  },
});
