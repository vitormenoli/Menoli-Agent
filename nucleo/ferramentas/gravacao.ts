import { esquema, type Args } from '../esquema';
import { gravando, listaDeMarcas, MAX_MARCAS, MAX_NOTA_DA_MARCA, nomeDoArquivo, tempoDaMarca, textoDoArquivo } from '../gravacao';
import type { Dados } from '../tipos';
import { outroModo } from '../rotinas';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

const quantas = (n: number): string => (n === 0 ? 'sem marcas' : n === 1 ? 'com 1 marca' : `com ${n} marcas`);

/** `criar` é a ferramenta que cria arquivos. Salvar passa por ela, com as mesmas pastas e a mesma aprovação. */
export function ferramentasDeGravacao(criar?: Ferramenta, ler?: () => Readonly<Dados>, /** Para o vídeo da tela, se houver um saindo. */ pararATela?: () => Promise<Resultado | null>): Ferramenta[] {
  const comMarcas = (d: Readonly<Dados>) => {
    if (!d.gravacao?.marcas.length) throw new ErroFerramenta('Ainda não tenho nenhuma marca. Durante a gravação, diga "marca aí".');
    return d.gravacao;
  };
  const paraCriar = (a: Args): Args => {
    const g = comMarcas(ler!());
    const pasta = String(a.pasta ?? '').trim().replace(/[\\/]+$/, '');
    return { caminho: `${pasta ? `${pasta}/` : ''}${nomeDoArquivo(g)}`, conteudo: textoDoArquivo(g) };
  };
  const base = { grupo: 'ajustes' as const, nivel: 'livre' as const, semExterno: true };
  return [
    {
      ...base, nome: 'modo_gravacao', titulo: 'Modo gravação',
      descricao: 'Liga ou desliga o modo gravação, só quando a pessoa disser que começou ou terminou de gravar. Ligado, você fica mudo, guarda os avisos para o fim, segura rotinas e lembretes e solta a placa de vídeo. Não grava nada nem mexe no OBS.',
      parametros: esquema({ ligar: { type: 'boolean', description: 'true começou, false terminou' } }, ['ligar']),
      executar: async (a, { deposito, agora, origem, pedido }) => {
        const outro = origem === 'ia' && outroModo(pedido, /^grava/);
        if (outro) throw new ErroFerramenta(outro);
        const d = deposito.ler();
        if (a.ligar) {
          if (gravando(d)) return { texto: `O modo gravação já está ligado, há ${tempoDaMarca(agora().getTime() - new Date(d.gravacao!.inicio).getTime())}.` };
          deposito.mudar((x) => { x.gravacao = { inicio: agora().toISOString(), marcas: [], avisos: [] }; });
          return { texto: 'Modo gravação ligado. Fico mudo e guardo os avisos para o fim. Diga "marca aí" para marcar um ponto e "terminei de gravar" quando acabar. Eu não começo a gravação no OBS.' };
        }
        // "Terminei de gravar" também vale para o vídeo da tela.
        const video = await pararATela?.() ?? null;
        if (!gravando(d)) return video ?? { texto: 'O modo gravação já está desligado.' };
        deposito.mudar((x) => { x.gravacao!.fim = agora().toISOString(); });
        const g = deposito.ler().gravacao!;
        const inicio = `Gravação encerrada: ${tempoDaMarca(new Date(g.fim!).getTime() - new Date(g.inicio).getTime())}, ${quantas(g.marcas.length)}.`;
        const avisos = g.avisos.length ? `Enquanto você gravava:\n${g.avisos.map((t) => `- ${t}`).join('\n')}` : '';
        const guardar = g.marcas.length && criar ? 'Quer guardar em um arquivo? Diga "salva as marcas".' : '';
        return {
          ...(video?.rastro ? { rastro: video.rastro } : {}), ...(video?.fotos ? { fotos: video.fotos } : {}),
          texto: [video?.texto ?? '', inicio, listaDeMarcas(g), guardar, avisos].filter(Boolean).join('\n\n'), resumo: inicio,
          fala: [`Gravação encerrada, ${quantas(g.marcas.length)}.`, guardar, g.avisos.length ? `${g.avisos.length === 1 ? 'Um aviso ficou' : `${g.avisos.length} avisos ficaram`} na tela.` : ''].filter(Boolean).join(' '),
        };
      },
    },
    {
      ...base, nome: 'marcar_gravacao', titulo: 'Marcar um ponto da gravação',
      descricao: 'Marca o tempo atual da gravação, com uma nota curta se a pessoa disser uma. Só com o modo gravação ligado.',
      parametros: esquema({ nota: { type: 'string', description: 'Nas palavras da pessoa', maxLength: MAX_NOTA_DA_MARCA } }),
      executar: (a, { deposito, agora }) => {
        const d = deposito.ler();
        if (!gravando(d)) throw new ErroFerramenta('O modo gravação está desligado. Diga "modo gravação" quando começar.');
        if (d.gravacao!.marcas.length >= MAX_MARCAS) throw new ErroFerramenta(`Cheguei a ${MAX_MARCAS} marcas nesta gravação.`);
        const nota = String(a.nota ?? '').replace(/\s+/g, ' ').trim();
        const { inicio } = d.gravacao!;
        const marca = { em: Math.max(0, agora().getTime() - new Date(inicio).getTime()), nota };
        deposito.mudar((x) => { x.gravacao!.marcas.push(marca); });
        return {
          texto: `Marquei ${tempoDaMarca(marca.em)}${nota ? `: ${nota}` : ''}.`,
          desfazer: () => {
            const i = deposito.ler().gravacao?.inicio === inicio ? deposito.ler().gravacao!.marcas.findIndex((m) => m.em === marca.em && m.nota === marca.nota) : -1;
            if (i < 0) return 'Essa marca já não existe.';
            deposito.mudar((x) => { x.gravacao!.marcas.splice(i, 1); });
            return 'Tirei a marca.';
          },
        };
      },
    },
    {
      ...base, nome: 'ver_marcas', titulo: 'Ver as marcas da gravação', soLeitura: true, semExterno: false,
      descricao: 'Mostra as marcas da gravação atual ou da última.', parametros: esquema(),
      executar: (_a, { deposito }) => { const g = comMarcas(deposito.ler()); return { texto: listaDeMarcas(g), fala: `${g.marcas.length === 1 ? 'Uma marca' : `${g.marcas.length} marcas`}. Está na tela.` }; },
    },
    ...(criar && ler ? [{
      nome: 'salvar_marcas', titulo: 'Salvar as marcas da gravação', grupo: 'arquivos' as const, nivel: criar.nivel, ...(criar.autonoma ? { autonoma: criar.autonoma } : {}),
      descricao: 'Salva as marcas da última gravação em um arquivo de texto novo, em uma pasta liberada.',
      parametros: esquema({ pasta: { type: 'string', description: 'Pasta, se a pessoa disser. Vazio usa a de costume', maxLength: 500 } }),
      detalhe: (a: Args, c: Parameters<NonNullable<Ferramenta['detalhe']>>[1]) => criar.detalhe!(paraCriar(a), c),
      executar: (a: Args, ctx: Parameters<Ferramenta['executar']>[1]) => criar.executar(paraCriar(a), ctx),
    } satisfies Ferramenta] : []),
  ];
}
