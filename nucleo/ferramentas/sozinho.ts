import { falarQuando } from '../datas';
import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { emFolga, lerPausa, oQueVem, TETOS, type Espera, type FontesDoSozinho, type Sozinho } from '../sozinho';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

const FAZER = ['ver', 'pausar', 'voltar', 'limite'] as const;
const DO_QUE: Record<string, string> = { rotina: 'Rotina', ronda: '', objetivo: 'Objetivo', painel: 'Painel', pagina: 'Página vigiada', lista: '' };

/** Ver e parar, em um lugar só, tudo que ele começa sem ninguém pedir. */
export function ferramentaDoSozinho(d: { deposito: Deposito; fontes(): FontesDoSozinho; espera(): Espera | null; mostrar(): void }): Ferramenta {
  const mudar = (fn: (s: Sozinho) => Sozinho): (() => string) => { const antes = structuredClone(d.deposito.ler().sozinho); d.deposito.mudar((x) => { x.sozinho = fn(x.sozinho); }); return () => { d.deposito.mudar((x) => { x.sozinho = antes; }); return 'Voltou como estava.'; }; };
  return {
    nome: 'trabalho_sozinho', titulo: 'O que eu faço sozinho', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
    descricao: 'Mostra, pausa e retoma tudo que você começa sem ninguém pedir: rotinas, ronda, objetivos, páginas vigiadas.',
    parametros: esquema({
      fazer: { type: 'string', description: 'limite: quanto da IA ele pode usar sozinho', enum: [...FAZER] },
      ate: { type: 'string', description: 'Da pausa: "até as 18h", "por 2 horas". Vazio: até mandar voltar', maxLength: 60 },
      limite: { type: 'number', description: 'De 50 a 100, em %' },
    }, ['fazer']),
    // Parar qualquer um pode pedir. Soltar, com texto de fora na conversa, é da pessoa.
    exigeSempre: (a, _c, q) => (q.externo && (a.fazer === 'voltar' || (a.fazer === 'limite' && Number(a.limite) / 100 > d.deposito.ler().sozinho.teto)) ? 'Esta conversa tem conteúdo de fora. Foi você que pediu isto?' : null),
    executar: (a, ctx): Resultado => {
      const agora = ctx.agora();
      switch (a.fazer as (typeof FAZER)[number]) {
        case 'pausar': {
          const ate = lerPausa(String(a.ate ?? ''), agora);
          if (ate === null) throw new ErroFerramenta(`Não entendi até quando: "${String(a.ate)}". Diga "até as 18h", "por 2 horas" ou "até amanhã".`);
          const desfazer = mudar((s) => ({ ...s, folga: ate ? { ate: ate.toISOString() } : {} }));
          return { texto: `Certo. Não começo nada sozinho ${ate ? `até ${falarQuando(ate, agora).replace(/^hoje às /, 'as ')}` : 'até você mandar voltar'}. O que já está em andamento termina, e os seus lembretes e compromissos continuam avisando.`, fala: `Certo, não começo nada sozinho ${ate ? `até ${falarQuando(ate, agora).replace(/^hoje às /, 'as ')}` : 'até você mandar voltar'}.`, desfazer };
        }
        case 'voltar': {
          if (!emFolga(d.deposito.ler().sozinho, agora)) return { texto: d.espera()?.texto ?? 'Eu não estava parado.' };
          const desfazer = mudar(({ folga: _, ...s }) => s), espera = d.espera();
          return { texto: `Voltei a trabalhar sozinho.${espera ? ` ${espera.texto}` : ''}`, desfazer };
        }
        case 'limite': {
          const pedido = Number(a.limite) / 100;
          if (!(pedido >= 0.5 && pedido <= 1)) throw new ErroFerramenta('Diga um número de 50 a 100.');
          const teto = TETOS.findLast((t) => t <= pedido + 0.001)!, desfazer = mudar((s) => ({ ...s, teto }));
          return { texto: teto === 1 ? 'Certo. Trabalho sozinho mesmo com o limite da sua IA no fim.' : `Certo. Quando o limite da sua IA passar de ${Math.round(teto * 100)}%, eu paro de começar coisas sozinho e deixo o resto para você.`, desfazer };
        }
        case 'ver': {
          const l = oQueVem(d.fontes(), agora), espera = d.espera();
          if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
          if (!l.length) return { texto: 'Nada. Eu só faço o que você pede. Se quiser, ligue a ronda, crie uma rotina ou me dê um objetivo.' };
          const linha = (x: (typeof l)[number]): string => `- ${DO_QUE[x.de] ? `${DO_QUE[x.de]}: ` : ''}${x.titulo}, ${x.quando ? `${falarQuando(new Date(x.quando), agora)} (${x.dito})` : x.dito}`;
          const primeiro = l.find((x) => x.quando);
          return {
            texto: [espera?.texto ?? '', `Faço ${l.length === 1 ? '1 coisa sozinho' : `${l.length} coisas sozinho`}:`, ...l.slice(0, 20).map(linha), ...(l.length > 20 ? [`- E mais ${l.length - 20}.`] : [])].filter(Boolean).join('\n'),
            resumo: `${l.length} ${l.length === 1 ? 'coisa' : 'coisas'}`,
            fala: `${espera ? `${espera.texto} ` : ''}${l.length === 1 ? 'É uma coisa' : `São ${l.length} coisas`}.${primeiro ? ` A próxima é ${primeiro.titulo}, ${falarQuando(new Date(primeiro.quando), agora)}.` : ''}`,
          };
        }
      }
    },
  };
}
