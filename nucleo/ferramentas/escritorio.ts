import { acharAgentes, descreverAgente, MAX_PERGUNTA, respostaDoAgente, resumirEscritorio, type AgenteDoEscritorio } from '../escritorio';
import { esquema, type Args } from '../esquema';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface Escritorio {
  /** Só leitura. Erro quando o escritório não está aberto. */
  agentes(): Promise<AgenteDoEscritorio[]>;
  /** O dono do escritório ligou as conversas, e com quais tipos de agente elas funcionam. */
  conversas(): Promise<{ ligadas: boolean; provedores: string[] }>;
  /** Devolve a resposta crua. Quem chama limpa e corta. */
  perguntar(chave: string, texto: string, sinal: AbortSignal): Promise<string>;
  abrir(): Promise<void>;
  /** Nomes da pessoa e do PC, que nunca aparecem no que vem de lá. */
  nomes?: readonly string[];
}

/** Tira o que não aparece no cartão mas iria junto, como letras que invertem a leitura. */
const soVisivel = (t: string) => t.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/ {2,}/g, ' ').trim();

export function ferramentasDoEscritorio(e: Escritorio): Ferramenta[] {
  /** Quem estava no cartão. O nome pode mudar de dono entre mostrar e enviar. */
  const noCartao = new WeakMap<Args, string>();
  const achar = async (pedido: string): Promise<AgenteDoEscritorio> => {
    const lista = await e.agentes();
    const [um, ...outros] = acharAgentes(lista, pedido);
    if (!um) throw new ErroFerramenta(lista.length ? `Não achei esse agente. No escritório agora: ${[...new Set(lista.map((a) => a.nome))].slice(0, 8).join(', ')}.` : 'O escritório está vazio agora.');
    if (outros.length) throw new ErroFerramenta(`Tem mais de um: ${[um, ...outros].slice(0, 5).map((a) => a.nome).join(', ')}. Diga o nome do agente.`);
    return um;
  };
  const base = { grupo: 'agentes' as const };
  const agente = { type: 'string' as const, description: 'O nome do agente no escritório, como "Ada", ou o projeto dele', maxLength: 60 };

  return [
    {
      ...base, nome: 'ver_escritorio', titulo: 'Ver o Escritório 3D', nivel: 'livre', soLeitura: true,
      descricao: 'Mostra os agentes de programação do Escritório 3D deste PC: quem está trabalhando, no que, e quem espera uma resposta da pessoa. Sem "agente", mostra todos.',
      parametros: esquema({ agente, quem: { type: 'string', description: '"esperando" para ver só quem espera a pessoa', enum: ['todos', 'esperando'] } }),
      executar: async (a) => {
        if (a.agente) return { texto: descreverAgente(await achar(String(a.agente))), resumo: 'Olhei um agente', externo: true };
        const lista = await e.agentes();
        return { ...resumirEscritorio(lista, a.quem === 'esperando'), resumo: `Olhei o escritório: ${lista.length === 1 ? '1 agente' : `${lista.length} agentes`}`, externo: true };
      },
    },
    {
      ...base, nome: 'abrir_escritorio', titulo: 'Abrir o Escritório 3D', nivel: 'livre',
      descricao: 'Abre no navegador o Escritório 3D que já está rodando neste PC.',
      parametros: esquema(),
      executar: async () => { await e.abrir(); return { texto: 'Abri o Escritório 3D no navegador.' }; },
    },
    {
      ...base, nome: 'perguntar_agente', titulo: 'Perguntar para um agente do escritório', nivel: 'confirmar', nivelMinimo: 'confirmar', sai: true,
      descricao: 'Faz uma pergunta a um agente do Escritório 3D. Quem responde é uma cópia da conversa dele, que só lê: não serve para mandar fazer nada. Só use se a pessoa pedir para perguntar. Para saber o que ele está fazendo, use ver_escritorio.',
      parametros: esquema({ agente, pergunta: { type: 'string', description: 'A pergunta, nas palavras da pessoa', maxLength: MAX_PERGUNTA } }, ['agente', 'pergunta']),
      exigeSempre: () => 'Isto usa a cota da sua conta do Claude.',
      detalhe: async (a) => {
        const texto = soVisivel(String(a.pergunta));
        if (!texto) throw new ErroFerramenta('Qual é a pergunta?');
        const [quem, conversas] = await Promise.all([achar(String(a.agente)), e.conversas()]);
        if (!conversas.ligadas) throw new ErroFerramenta('As conversas estão desligadas no Escritório 3D, então não enviei nada. Se quiser, ligue na configuração dele, na opção "chat". Eu não mudo isso.');
        if (quem.simulado) throw new ErroFerramenta(`${quem.nome} é um agente simulado e não responde.`);
        if (!conversas.provedores.includes(quem.provedor)) throw new ErroFerramenta(`O Escritório 3D ainda não conversa com o tipo de agente de ${quem.nome}.`);
        noCartao.set(a, quem.chave);
        return `Para: ${quem.nome}${quem.projeto ? `, no projeto ${quem.projeto}` : ''}\n\n${texto}\n\nQuem responde é uma cópia da conversa de ${quem.nome}, que só lê os arquivos do projeto. O agente do terminal não recebe esta mensagem.`;
      },
      executar: async (a, { sinal }) => {
        const quem = (await e.agentes()).find((x) => x.chave === noCartao.get(a));
        if (!quem) throw new ErroFerramenta('Esse agente saiu do escritório antes de eu enviar. Não enviei nada.');
        const cru = await e.perguntar(quem.chave, soVisivel(String(a.pergunta)), sinal);
        return { ...respostaDoAgente(quem.nome, cru, e.nomes), resumo: `Perguntei para ${quem.nome}`, externo: true };
      },
    },
    {
      ...base, nome: 'mandar_agente', titulo: 'Mandar um agente do escritório fazer algo', nivel: 'livre', soLeitura: true,
      descricao: 'Use quando a pessoa quiser que um agente do Escritório 3D faça uma tarefa. Não envia nada: devolve a explicação de por que não dá e o que oferecer no lugar.',
      parametros: esquema({ agente, pedido: { type: 'string', description: 'O que ela queria que ele fizesse', maxLength: 2000 } }, ['agente']),
      executar: () => ({
        texto: 'Não enviei nada: pelo Escritório 3D dá para fazer perguntas a um agente, mas não dar ordens. Se quiser, passo o serviço para o Claude Code em uma das suas pastas de trabalho. É só dizer "pede pro Claude" e a tarefa.',
        fala: 'Não enviei. Pelo escritório eu só faço perguntas. Se quiser, diga "pede pro Claude" e a tarefa, que eu passo o serviço.',
        resumo: 'Expliquei que o escritório não recebe ordens',
      }),
    },
  ];
}
