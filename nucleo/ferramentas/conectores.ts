import type { EstadoDoConector } from '../protocolo';
import { esquema } from '../esquema';
import { normalizar } from '../texto';
import type { Config } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

/** Por conversa, só dá para ver e para ligar ou desligar o que já está na lista. Adicionar, apagar e mudar chave é na aba dele. */
export function ferramentasDosConectores(d: { estado(): Record<string, EstadoDoConector>; ligar(id: string, sim: boolean): void }): Ferramenta[] {
  const qual = (nome: unknown, c: Readonly<Config>) => {
    const n = normalizar(String(nome ?? ''));
    const achados = c.conectores.filter((x) => normalizar(x.nome) === n);
    const um = achados[0] ?? (n ? c.conectores.filter((x) => normalizar(x.nome).includes(n)) : []).at(0);
    if (!um) throw new ErroFerramenta(c.conectores.length ? `Não achei esse conector. Os que você tem: ${c.conectores.map((x) => x.nome).join(', ')}.` : 'Você ainda não tem conectores. Adicione um em Configurações, na aba Conectores.');
    return um;
  };
  return [
    {
      nome: 'ver_conectores', titulo: 'Ver os conectores', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Lista os conectores (MCP) da pessoa, se estão ligados e quantas ações cada um tem. Adicionar um é só por clique, em Configurações, na aba Conectores.',
      parametros: esquema({}),
      executar: async (_a, { deposito }) => {
        const { conectores } = deposito.ler().config;
        if (!conectores.length) return { texto: 'Você ainda não tem conectores. Adicione um em Configurações, na aba Conectores.' };
        const e = d.estado();
        return { texto: conectores.map((c) => { const x = e[c.id]; return `${c.nome}: ${!c.ligado ? 'desligado' : x?.situacao === 'entrar' ? 'ligado, mas falta entrar com a conta em Configurações, na aba Conectores' : x?.erro ? 'ligado, com erro' : `ligado, ${x?.acoes.length === 1 ? '1 ação' : `${x?.acoes.length ?? 0} ações`}`}`; }).join('\n') };
      },
    },
    {
      nome: 'mudar_conector', titulo: 'Ligar ou desligar um conector', grupo: 'ajustes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Liga ou desliga um conector que a pessoa já adicionou, só quando ela pedir. A pessoa sempre confirma.',
      parametros: esquema({ nome: { type: 'string', description: 'O nome do conector' }, ligar: { type: 'boolean', description: 'true liga, false desliga' } }, ['nome', 'ligar']),
      detalhe: (a, c) => {
        const x = qual(a.nome, c);
        if (x.ligado === a.ligar) throw new ErroFerramenta(`O conector ${x.nome} já está ${x.ligado ? 'ligado' : 'desligado'}.`);
        return `${a.ligar ? 'Ligar' : 'Desligar'} o conector ${x.nome}\n${x.resumo}`;
      },
      executar: async (a, { deposito }) => {
        const x = qual(a.nome, deposito.ler().config);
        d.ligar(x.id, a.ligar === true);
        return { texto: `Pronto, ${a.ligar ? 'liguei' : 'desliguei'} o conector ${x.nome}.`, desfazer: async () => { d.ligar(x.id, x.ligado); return 'Pronto, voltou como estava.'; } };
      },
    },
  ];
}
