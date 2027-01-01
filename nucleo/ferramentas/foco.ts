import { esquema } from '../esquema';
import { contarComeco, contarFim, falarHora, falarMinutos, faltam, FOCO_DE_COSTUME, minutosDeFoco, type CuidarDoFoco } from '../foco';
import type { Deposito } from '../deposito';
import { ErroFerramenta, type Ferramenta } from './registro';

const MAIOR = 480;
export function ferramentasDeFoco(d: { deposito: Deposito; foco: CuidarDoFoco }): Ferramenta[] {
  return [{
    nome: 'foco', titulo: 'Modo foco', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
    descricao: 'Modo foco: um tempo para a pessoa se concentrar, com os avisos guardados até o fim.',
    parametros: esquema({
      fazer: { type: 'string', description: 'mais: aumenta o que está valendo; ver: quanto falta', enum: ['comecar', 'mais', 'ver', 'parar'] },
      minutos: { type: 'number', description: `Vazio em comecar: ${FOCO_DE_COSTUME}` },
      assunto: { type: 'string', description: 'No que ela vai trabalhar', maxLength: 80 },
      longe_de: { type: 'string', description: 'Programas e sites que ela quer evitar, com vírgula', maxLength: 200 },
    }, ['fazer']),
    detalhe: (a) => (a.fazer === 'comecar' ? [String(a.assunto ?? ''), falarMinutos(Number(a.minutos) || FOCO_DE_COSTUME)].filter(Boolean).join(', ') : ''),
    executar: (a, ctx) => {
      const agora = ctx.agora(), atual = d.foco.atual, minutos = Math.round(Number(a.minutos) || 0);
      if (minutos < 0 || minutos > MAIOR) throw new ErroFerramenta('O foco vai de 1 minuto a 8 horas.');
      if (a.fazer === 'parar') {
        const fim = d.foco.acabar();
        if (!fim) return { texto: 'Você não está em foco agora.' };
        const texto = contarFim(fim);
        if (!fim.guardados.length) return { texto };
        return { texto: `${texto}\n\nEnquanto isso:\n${fim.guardados.map((x) => `- ${x}`).join('\n')}`, fala: fim.guardados.length < 3 ? `${texto} Enquanto isso: ${fim.guardados.join('. ')}` : `${texto} ${fim.guardados.length} avisos esperaram, e estão na tela.` };
      }
      if (a.fazer === 'comecar') {
        const evitar = String(a.longe_de ?? '').split(',').map((x) => x.trim()).filter(Boolean);
        return contarComeco(d.foco.comecar({ ate: new Date(+agora + (minutos || FOCO_DE_COSTUME) * 60_000), assunto: String(a.assunto ?? ''), evitar }), atual !== null, d.foco.veJanelas);
      }
      if (!atual) { const { minutos: hoje, vezes } = minutosDeFoco(d.deposito.ler().cadernos, 'hoje', agora); return { texto: `Você não está em foco agora.${vezes ? ` Hoje foram ${falarMinutos(hoje)}.` : ' Diga "foco por 50 minutos" para começar.'}` }; }
      if (a.fazer === 'mais') {
        const ate = Math.max(+agora, Date.parse(atual.ate)) + (minutos || 10) * 60_000;
        if (ate - +agora > MAIOR * 60_000) throw new ErroFerramenta('O foco vai até 8 horas.');
        return { texto: `Foco até ${falarHora(d.foco.mudarHora(new Date(ate))!.ate)}.` };
      }
      const f = faltam(atual, agora), n = atual.guardados.length;
      return { texto: `${f === 1 ? 'Falta 1 minuto' : `Faltam ${falarMinutos(f)}`}, até ${falarHora(atual.ate)}${atual.assunto ? `: ${atual.assunto}` : ''}.${n ? ` ${n === 1 ? 'Um aviso está guardado' : `${n} avisos estão guardados`}.` : ''}` };
    },
  }];
}
