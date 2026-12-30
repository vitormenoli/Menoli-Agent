import { falouDoCopiado, type Copiado, type Copiados } from '../copiados';
import { esquema, type Args } from '../esquema';
import type { Config } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

const COMO_LIGAR = 'O histórico do copiar está desligado. Para ligar, diga "liga o histórico do copiar" ou use Configurações, na aba Memória.';

export function ferramentasDeCopiados(o: { copiados: Copiados; existe: boolean; mostrar(): void; copiar(texto: string): Promise<void> }): Ferramenta[] {
  const { copiados } = o;
  /** Um item por pedido: sem isto a IA poderia puxar a lista inteira, um de cada vez. */
  let entregue = { chave: '', id: '', em: 0 };
  const ligado = (c: Readonly<Config>) => {
    if (!o.existe) throw new ErroFerramenta('O histórico do copiar só existe no Windows por enquanto.');
    if (!c.guardarCopiados) throw new ErroFerramenta(COMO_LIGAR);
  };
  const achar = (a: Args): Copiado => {
    const i = a.id ? copiados.porId(String(a.id)) : copiados.pegar(Number(a.numero ?? 1) || 1);
    if (!i) throw new ErroFerramenta(copiados.quantos ? `Não tenho esse item. O histórico tem ${copiados.quantos}.` : 'O histórico está vazio. Só entra o que você copiar daqui para a frente.');
    return i;
  };
  const numero = { type: 'number', description: '1 é o mais novo. Vazio usa o mais novo' } as const;
  const base = { grupo: 'memoria' as const, nivel: 'livre' as const };
  return [
    {
      ...base, nome: 'ver_copiados', titulo: 'Mostrar o histórico do copiar', soLeitura: true,
      descricao: 'Abre na tela a lista do que a pessoa copiou. Você não recebe a lista.', parametros: esquema(),
      executar: (_a, { deposito }) => {
        ligado(deposito.ler().config);
        if (!copiados.quantos) return { texto: 'O histórico está vazio. Só entra o que você copiar daqui para a frente, e o que parece senha, chave, código ou cartão fica de fora.' };
        o.mostrar();
        return { texto: `Mostrei na tela, com ${copiados.quantos === 1 ? '1 item' : `${copiados.quantos} itens`}.` };
      },
    },
    {
      ...base, nome: 'pegar_copiado', titulo: 'Ler um texto que você copiou', soLeitura: true,
      descricao: 'Lê um único texto que a pessoa copiou, só quando ela pedir para usar o que copiou ("resume o que eu copiei"). Um por pedido.',
      parametros: esquema({ numero }),
      executar: (a, { deposito, origem, pedido, conversa, agora }) => {
        ligado(deposito.ler().config);
        if (origem === 'ia' && !falouDoCopiado(pedido)) throw new ErroFerramenta('A pessoa não pediu para usar o que ela copiou.');
        const i = achar(a);
        const chave = `${conversa}:${pedido}`;
        const em = agora().getTime();
        if (origem === 'ia' && entregue.chave === chave && entregue.id !== i.id && em - entregue.em < 120_000) throw new ErroFerramenta('Só um item por pedido. Peça para a pessoa dizer qual ela quer.');
        entregue = { chave, id: i.id, em };
        // O resumo vai para "O que eu fiz", que fica no disco. O texto copiado não pode ir junto.
        return { externo: true, resumo: 'Um item do histórico do copiar', fala: 'Está na tela.', texto: i.texto };
      },
    },
    {
      ...base, nome: 'copiar_de_novo', titulo: 'Copiar de novo', semExterno: true,
      descricao: 'Põe de volta na área de transferência um item do histórico, quando a pessoa pedir.',
      parametros: esquema({ numero, id: { type: 'string', description: 'Só a tela usa', maxLength: 12 } }),
      executar: async (a, { deposito }) => {
        ligado(deposito.ler().config);
        await o.copiar(achar(a).texto);
        return { texto: 'Copiei de novo. É só colar.' };
      },
    },
    {
      ...base, nome: 'limpar_copiados', titulo: 'Limpar o histórico do copiar',
      descricao: 'Esquece tudo que está no histórico do copiar. Não mexe no que está copiado agora.', parametros: esquema(),
      executar: () => ({ texto: copiados.limpar() ? 'Pronto, esqueci tudo que você copiou.' : 'O histórico do copiar já está vazio.' }),
    },
  ];
}
