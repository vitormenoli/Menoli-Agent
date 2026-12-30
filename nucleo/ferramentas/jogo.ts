import { esquema } from '../esquema';
import type { ModoJogo } from '../jogo';
import { outroModo } from '../rotinas';
import { ErroFerramenta, type Ferramenta } from './registro';

export function ferramentasDeJogo(jogo: ModoJogo): Ferramenta[] {
  return [{
    nome: 'modo_jogo', titulo: 'Modo jogo', grupo: 'ajustes', nivel: 'livre', semExterno: true,
    descricao: 'Liga ou desliga o modo jogo, só quando a pessoa disser que vai jogar ou que parou. Ligado, a animação para, a voz pesada sai da placa de vídeo, você só atende pelo nome e os avisos esperam o fim. Lembretes continuam. Não abre nem fecha jogo.',
    parametros: esquema({ ligar: { type: 'boolean', description: 'true vai jogar, false parou' } }, ['ligar']),
    executar: (a, { agora, origem, pedido }) => {
      const outro = origem === 'ia' && outroModo(pedido, /^(?:jog|gam)/);
      if (outro) throw new ErroFerramenta(outro);
      const { ligado, porque } = jogo.estado();
      if (a.ligar) {
        if (ligado && porque === 'pedido') return { texto: 'O modo jogo já está ligado.' };
        jogo.mudar(true, agora().getTime());
        return { texto: 'Modo jogo ligado. Parei a animação e deixei a placa de vídeo para o jogo. Me chame pelo nome quando precisar. Lembretes eu aviso, o resto fica para o fim.', fala: 'Modo jogo ligado. Bom jogo!' };
      }
      if (!ligado) return { texto: 'O modo jogo já está desligado.' };
      const avisos = jogo.mudar(false, agora().getTime());
      if (!avisos.length) return { texto: 'Modo jogo desligado.' };
      return { texto: `Modo jogo desligado. Enquanto você jogava:\n${avisos.map((t) => `- ${t}`).join('\n')}`, resumo: 'Modo jogo desligado', fala: `Modo jogo desligado. ${avisos.length === 1 ? 'Um aviso ficou' : `${avisos.length} avisos ficaram`} na tela.` };
    },
  }];
}
