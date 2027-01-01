import { esquema } from '../esquema';
import type { VersaoNova, Versoes } from '../versao';
import { ErroFerramenta, type Ferramenta } from './registro';

export function ferramentasDeVersao(versoes: Pick<Versoes, 'perguntar'>, abrir: (url: string) => Promise<void> | void, baixar?: (v: VersaoNova) => boolean): Ferramenta[] {
  return [{
    nome: 'ver_versao', titulo: 'Ver a minha versão', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
    descricao: 'Diz em que versão você está e olha se saiu uma versão nova sua (do aplicativo Menoli, não de outros programas). Com baixar, baixa a versão nova, só se a pessoa pedir.',
    parametros: esquema({ baixar: { type: 'string', enum: ['sim', 'não'], description: '"sim" só se a pessoa pediu para baixar' } }),
    executar: async (a) => {
      const { atual, nova, olhou } = await versoes.perguntar();
      if (!nova) {
        if (!olhou) throw new ErroFerramenta(`Estou na versão ${atual}. Não consegui olhar se saiu outra: confira a sua internet, ou tente daqui a uma hora se o GitHub estiver pedindo para esperar.`);
        return { texto: `Estou na versão ${atual}, a mais nova que saiu.` };
      }
      const traz = nova.novidades.length ? ` O que mudou: ${nova.novidades.slice(0, 3).join('; ')}.` : '';
      if (a.baixar !== 'sim') return { texto: `Estou na ${atual}, e já saiu a ${nova.versao}.${traz} O botão está no alto da tela.` };
      if (baixar?.(nova)) return { texto: `Estou baixando a ${nova.versao}, com você na ${atual}. Quando terminar, aparece um botão no alto da tela: o último clique é seu.`, fala: `Estou baixando a ${nova.versao}. Aviso quando estiver pronta.` };
      await abrir(nova.baixar ?? nova.pagina);
      return { texto: `Abri no seu navegador ${nova.baixar ? 'o arquivo da' : 'a página da'} versão ${nova.versao}. Quando terminar de baixar, feche o Menoli e abra o arquivo. O que você tem aqui continua.` };
    },
  }];
}
