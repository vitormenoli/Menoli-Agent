import type { Aprendiz } from '../aprender';
import type { Deposito } from '../deposito';
import { esquema, type Args } from '../esquema';
import { acharRotinas } from '../rotinas';
import { normalizar } from '../texto';
import { ErroFerramenta, type Ferramenta } from './registro';

/** `salvar` é a ferramenta das rotinas: o que ele aprende passa pela mesma conferência e pela mesma aprovação. */
export function ferramentasDeAprender(d: { aprendiz: Aprendiz; salvar: Ferramenta; deposito: Deposito; /** Por que não dá aqui, ou nada. */ semOlhar(): string }): Ferramenta[] {
  const { aprendiz, salvar } = d;
  const paraSalvar = (a: Args): Args => {
    const e = aprendiz.estado();
    if (e.etapa !== 'revisar') throw new ErroFerramenta('Não tenho nenhuma tarefa nova para salvar. Diga "aprende o que eu vou fazer".');
    const nome = String(a.nome).trim();
    // Aqui a pessoa está criando uma rotina: trocar outra sem querer apagaria os passos dela.
    if (acharRotinas(d.deposito.ler().rotinas, nome).some((r) => normalizar(r.nome) === normalizar(nome))) throw new ErroFerramenta(`Você já tem a rotina "${nome}". Escolha outro nome.`);
    return { nome, passos: e.passos.join('\n') };
  };
  return [
    {
      nome: 'aprender_olhando', titulo: 'Aprender uma tarefa olhando', grupo: 'dia', nivel: 'livre', semExterno: true,
      descricao: 'Aprende uma sequência de programas, sites e arquivos enquanto a pessoa faz, para virar rotina. "comecar" só mostra um cartão: a pessoa clica para valer. "terminar" quando ela disser que acabou, "descartar" se ela desistir.',
      parametros: esquema({ fazer: { type: 'string', description: 'O que fazer', enum: ['comecar', 'terminar', 'descartar'] } }, ['fazer']),
      executar: (a) => {
        if (a.fazer === 'comecar') {
          const motivo = d.semOlhar();
          if (motivo) throw new ErroFerramenta(motivo);
          aprendiz.pedir();
          return { texto: 'Clique em Começar na tela, faça a tarefa e depois diga "pronto".', resumo: 'Cartão aberto' };
        }
        if (a.fazer === 'descartar') {
          if (aprendiz.estado().etapa === 'parado') throw new ErroFerramenta('Não tem nenhuma tarefa para descartar.');
          aprendiz.descartar();
          return { texto: 'Descartei. Não guardei nada.' };
        }
        aprendiz.terminar();
        const n = aprendiz.estado().passos.length;
        // Os passos ficam na tela: eles têm títulos de janelas, que a IA não precisa ler.
        return { texto: n ? `Anotei ${n === 1 ? '1 passo' : `${n} passos`}. Confira na tela, corrija o que quiser e dê um nome.` : 'Não vi nenhum programa, site ou arquivo mudar, então não anotei nada.' };
      },
    },
    {
      nome: 'salvar_aprendido', titulo: 'Salvar a tarefa aprendida', grupo: 'dia', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Salva como rotina os passos que estão na tela para conferir, com o nome que a pessoa disser.',
      parametros: esquema({ nome: { type: 'string', description: 'Nome curto, que também serve para chamar', maxLength: 40 } }, ['nome']),
      detalhe: (a, c) => salvar.detalhe!(paraSalvar(a), c),
      executar: async (a, ctx) => {
        const r = await salvar.executar(paraSalvar(a), ctx);
        aprendiz.descartar();
        return r;
      },
    },
  ];
}
