import { falarContagem, type Contagem, type ModoDeVolta } from '../copia';
import { esquema } from '../esquema';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface ResumoCopia { nome: string; criadoEm: string; bytes: number; tipo: 'pedida' | 'automatica' | 'antes'; contagem: Contagem }

/** Onde os backups moram. No app é uma pasta; na demonstração não existe. */
export interface CofreDeCopias {
  fazer(): Promise<{ copia: ResumoCopia; onde: string; aviso?: string }>;
  listar(): Promise<ResumoCopia[]>;
  /** Guarda um backup do que tem agora e só depois põe o antigo no lugar. */
  voltar(nome: string, modo: ModoDeVolta): Promise<string>;
  /** Confere e devolve o caminho de verdade. */
  conferirPasta(caminho: string): Promise<string>;
  mudarPasta(caminho: string): Promise<void>;
}

export const quandoFoi = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');

export function ferramentasDeCopia(cofre: CofreDeCopias): Ferramenta[] {
  const ultima = async (): Promise<ResumoCopia> => {
    const l = (await cofre.listar()).filter((c) => c.tipo !== 'antes');
    if (!l.length) throw new ErroFerramenta('Ainda não tenho nenhum backup. Diga "faz um backup".');
    return l[0]!;
  };
  return [
    {
      nome: 'fazer_backup', titulo: 'Fazer backup da memória', grupo: 'memoria', nivel: 'livre',
      descricao: 'Guarda um backup do que você sabe: memória, arquivos criados, notas, tarefas, agenda, rotinas, formas e jeito. Não é backup dos arquivos da pessoa.',
      parametros: esquema(),
      executar: async () => {
        const { copia, onde, aviso } = await cofre.fazer();
        return { fala: `Backup feito, com ${falarContagem(copia.contagem)}.${aviso ? ` ${aviso}` : ''}`, resumo: copia.nome, texto: `Backup feito, com ${falarContagem(copia.contagem)}.\n${onde}${aviso ? `\n${aviso}` : ''}` };
      },
    },
    {
      nome: 'restaurar_backup', titulo: 'Restaurar o backup', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Traz de volta o último backup, juntando com o que tem agora. Só quando a pessoa pedir. Para escolher outro dia ou trocar tudo, ela usa Configurações, na aba Memória.',
      parametros: esquema(),
      detalhe: async () => { const c = await ultima(); return `Backup de ${quandoFoi(c.criadoEm)}\n${falarContagem(c.contagem)}\n\nVolta só o que falta. Nada do que você tem agora sai.`; },
      executar: async () => ({ texto: await cofre.voltar((await ultima()).nome, 'juntar') }),
    },
    {
      nome: 'pasta_do_backup', titulo: 'Escolher a pasta do backup', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Escolhe onde deixar uma segunda cópia de cada backup, como outro disco ou uma pasta do OneDrive ou Google Drive.',
      parametros: esquema({ caminho: { type: 'string', description: 'Caminho completo da pasta', maxLength: 300 } }, ['caminho']),
      detalhe: (a) => cofre.conferirPasta(String(a.caminho)),
      executar: async (a) => { const p = await cofre.conferirPasta(String(a.caminho)); await cofre.mudarPasta(p); return { texto: `Pronto, cada backup também vai para ${p}.` }; },
    },
  ];
}
