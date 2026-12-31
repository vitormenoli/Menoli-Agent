import { esquema } from '../esquema';
import { falouDaMao, type Mao } from '../mao';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface FontesDaMao {
  mao: Mao;
  /** Por que não dá para ligar aqui. Vazio quando dá. */
  semPoder(): string;
  /** Falso quando já estava desligada. */
  parar(): boolean;
}

export function ferramentasDaMao(f: FontesDaMao): Ferramenta[] {
  return [{
    nome: 'mao', titulo: 'Controlar com a mão', grupo: 'tela', nivel: 'livre', semExterno: true,
    descricao: 'Mostra o cartão para controlar o PC com a mão pela webcam: fechar a mão em cima de uma janela pega, andar leva, abrir solta, e as duas mãos fechadas mudam o tamanho. Em cima do núcleo, a mão gira ele. Só a pessoa liga a câmera, com um clique. A imagem não sai do PC, não é gravada e você não vê ela. Não clica nem confirma nada.',
    parametros: esquema({ fazer: { type: 'string', description: 'O que fazer', enum: ['ligar', 'desligar'] } }, ['fazer']),
    executar: (a, ctx) => {
      if (ctx.origem === 'ia' && !falouDaMao(ctx.pedido)) throw new ErroFerramenta('A pessoa não falou da mão nem da câmera.');
      if (a.fazer === 'desligar') return { texto: f.parar() ? 'Câmera desligada.' : 'A câmera já está desligada.' };
      const nao = f.semPoder();
      if (nao) throw new ErroFerramenta(nao);
      f.mao.pedir();
      return { texto: 'Confira o cartão na tela e clique em Ligar a câmera.', resumo: 'Cartão aberto' };
    },
  }];
}
