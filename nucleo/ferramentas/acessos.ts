import { esquema, type Args } from '../esquema';
import { normalizar } from '../texto';
import type { AgenteId, Config, ModoAgente } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

type Lista = 'arquivos' | 'agentes';
export interface Lugar { nome: string; caminho: string }

/** O que esta parte precisa do programa em volta. A demonstração tem a versão dela. */
export interface Acessos {
  mudar(m: Record<string, unknown>): Promise<void>;
  /** Caminho real de uma pasta que existe e pode ser liberada. Recusa com ErroFerramenta. */
  conferir(pasta: string, para: Lista): Promise<string>;
  /** Uma pasta está dentro da outra, ou é a mesma. */
  dentro(pai: string, filho: string): boolean;
  /** Onde está o programa de cada agente. Nulo quando não está instalado. */
  agentes(): Array<{ id: AgenteId; nome: string; caminho: string | null }>;
  /** Onde ficam as coisas do próprio assistente e as pastas de costume do computador. */
  lugares(): Promise<{ meus: Lugar[]; doPc: Lugar[] }>;
}

const MODOS: Record<ModoAgente, string> = { analisar: 'só analisar', editar: 'criar e editar arquivos' };
const MAXIMO = 20;
const daLista = (c: Readonly<Config>, lista: Lista): string[] => (lista === 'arquivos' ? c.pastasBusca : c.trabalhador.pastas);
const comLista = (lista: Lista, pastas: string[]) => (lista === 'arquivos' ? { pastasBusca: pastas } : { trabalhador: { pastas } });
const nomeDa = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
const plano = (p: string) => normalizar(p.replace(/[\\/]+/g, '/').replace(/\/$/, ''));

/** Acha na lista pelo caminho ou pelo nome da pasta. */
function acharNaLista(pastas: string[], pedido: string): string {
  const quer = plano(pedido.trim());
  const pelo = (f: (p: string) => boolean) => pastas.filter(f);
  const exatas = pelo((p) => plano(p) === quer);
  const achadas = exatas.length ? exatas : pelo((p) => normalizar(nomeDa(p)) === quer);
  if (!achadas.length) throw new ErroFerramenta(`"${pedido}" não está nessa lista.`);
  if (achadas.length > 1) throw new ErroFerramenta(`Tenho mais de uma pasta "${pedido}": ${achadas.join(' e ')}. Diga o caminho completo.`);
  return achadas[0]!;
}

export function ferramentasDeAcesso(d: Acessos): Ferramenta[] {
  // O que foi mostrado na pergunta é o que muda, mesmo que a pasta vire outra coisa enquanto a pessoa decide.
  const mostradas = new WeakMap<Args, string>();
  const resolver = async (a: Args, c: Readonly<Config>): Promise<string> => {
    const lista = a.lista as Lista;
    const pastas = daLista(c, lista);
    if (lista === 'arquivos' && c.acessoArquivos === 'pc') throw new ErroFerramenta('Hoje eu mexo no PC inteiro, menos sistema e senhas, então a lista de pastas não vale. Para usar só as pastas escolhidas, diga "mexe só nas pastas escolhidas".');
    if (a.acao !== 'liberar') {
      if (a.acao === 'padrao' && lista === 'arquivos') throw new ErroFerramenta('Pasta padrão só existe para os agentes.');
      return acharNaLista(pastas, String(a.pasta));
    }
    const real = await d.conferir(String(a.pasta), lista);
    const ja = pastas.find((p) => (lista === 'arquivos' ? d.dentro(p, real) : d.dentro(p, real) && d.dentro(real, p)));
    if (ja) throw new ErroFerramenta(`Essa pasta já está liberada${plano(ja) === plano(real) ? '' : `, porque fica dentro de ${ja}`}.`);
    if (pastas.length >= MAXIMO) throw new ErroFerramenta(`Já são ${MAXIMO} pastas nessa lista. Tire uma antes.`);
    return real;
  };

  return [
    {
      nome: 'ver_acessos', titulo: 'Ver pastas e agentes', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Diz os caminhos completos das pastas liberadas para arquivos, das pastas de trabalho dos agentes, dos programas dos agentes (Claude Code e OpenCode), de Downloads, Documentos e parecidas, e das pastas do próprio assistente. Use quando precisar saber onde algo fica ou o que você pode acessar.',
      parametros: esquema(),
      executar: async (_a, { deposito }) => {
        const c = deposito.ler().config;
        const { meus, doPc } = await d.lugares();
        const t = c.trabalhador;
        const lista = (p: string[]) => (p.length ? p.map((x) => `\n- ${x}`).join('') : ' nenhuma ainda');
        const n = (q: number) => `${q} ${q === 1 ? 'pasta' : 'pastas'}`;
        return {
          texto: [
            c.acessoArquivos === 'pc' ? 'Arquivos: PC inteiro, menos sistema, senhas e perfis.' : `Pastas liberadas para arquivos:${lista(c.pastasBusca)}`,
            `Pastas de trabalho dos agentes, a primeira é a padrão:${lista(t.pastas)}`,
            `Agente padrão: ${d.agentes().find((x) => x.id === t.agente)?.nome ?? t.agente}, pode ${MODOS[t.modo]}`,
            `Programas dos agentes:${lista(d.agentes().map((x) => `${x.nome}: ${x.caminho ?? 'não instalado'}`))}`,
            ...([['Pastas do computador', doPc], ['Onde guardo as minhas coisas', meus]] as const).filter(([, l]) => l.length).map(([t, l]) => `${t}:${lista(l.map((x) => `${x.nome}: ${x.caminho}`))}`),
          ].join('\n'),
          fala: `${c.acessoArquivos === 'pc' ? 'Mexo em arquivos no PC inteiro, menos sistema e senhas' : `Mexo em arquivos em ${n(c.pastasBusca.length)}`}, e os agentes trabalham em ${n(t.pastas.length)}. Os caminhos estão na tela.`,
          resumo: 'Mostrei os caminhos',
        };
      },
    },
    {
      nome: 'mudar_pastas', titulo: 'Mudar as pastas que eu acesso', grupo: 'ajustes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Libera ou tira uma pasta da lista, só quando a pessoa pedir. Não apaga nem move a pasta. Lista "arquivos" é onde você mexe em arquivos; "agentes" é onde o Claude Code e o OpenCode trabalham. Acao "padrao" escolhe a pasta padrão dos agentes. A pessoa sempre confirma.',
      parametros: esquema({
        acao: { type: 'string', description: 'O que fazer', enum: ['liberar', 'tirar', 'padrao'] },
        lista: { type: 'string', description: 'Qual lista', enum: ['arquivos', 'agentes'] },
        pasta: { type: 'string', description: 'O caminho que a pessoa disse, completo ou como "Downloads"', maxLength: 500 },
      }, ['acao', 'lista', 'pasta']),
      detalhe: async (a, c) => {
        const pasta = await resolver(a, c);
        mostradas.set(a, pasta);
        if (a.acao === 'liberar') return a.lista === 'arquivos'
          ? `Liberar para arquivos:\n${pasta}\nPasso a procurar, criar, mover e abrir arquivos aí.`
          : `Liberar para os agentes:\n${pasta}\nEles podem ${MODOS[c.trabalhador.modo]} aí.`;
        return a.acao === 'tirar' ? `Tirar o acesso ${a.lista === 'arquivos' ? 'aos arquivos' : 'dos agentes'}:\n${pasta}\nA pasta continua no PC.` : `Pasta padrão dos agentes:\n${pasta}`;
      },
      executar: async (a, { deposito }) => {
        const lista = a.lista as Lista;
        const agora = () => daLista(deposito.ler().config, lista);
        const pasta = await resolver(a, deposito.ler().config);
        if (mostradas.has(a) && mostradas.get(a) !== pasta) throw new ErroFerramenta('A pasta mudou enquanto eu perguntava, então não mexi em nada.');
        const antes = agora();
        const sem = (l: string[]) => l.filter((p) => p !== pasta);
        await d.mudar(comLista(lista, a.acao === 'liberar' ? [...antes, pasta] : a.acao === 'tirar' ? sem(antes) : [pasta, ...sem(antes)]));
        if (a.acao === 'liberar') return { texto: `Pronto, liberei ${pasta}${lista === 'agentes' ? ' para os agentes' : ''}.`, desfazer: async () => { await d.mudar(comLista(lista, sem(agora()))); return 'Pronto, tirei o acesso.'; } };
        // Só a pessoa desfaz, nunca a IA, e volta para uma lista que ela mesma já tinha liberado.
        const desfazer = async () => { const outras = agora().filter((p) => !antes.includes(p)); await d.mudar(comLista(lista, [...antes, ...outras])); return 'Pronto, a lista voltou como estava.'; };
        if (a.acao === 'tirar') return { texto: `Pronto, tirei o acesso a ${pasta}. A pasta continua no PC.`, desfazer };
        return { texto: `Pronto, a pasta padrão dos agentes agora é ${pasta}.`, desfazer };
      },
    },
    {
      nome: 'mudar_agente', titulo: 'Mudar o agente padrão', grupo: 'ajustes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Troca o agente padrão ou o que os agentes podem fazer nas pastas de trabalho, só quando a pessoa pedir. A pessoa sempre confirma.',
      parametros: esquema({
        agente: { type: 'string', description: 'O novo agente padrão', enum: ['claude-code', 'opencode'] },
        modo: { type: 'string', description: '"analisar" só lê; "editar" cria e muda arquivos', enum: ['analisar', 'editar'] },
      }),
      detalhe: (a, c) => {
        if (!a.agente && !a.modo) throw new ErroFerramenta('Diga qual agente usar ou o que ele pode fazer.');
        const qual = d.agentes().find((x) => x.id === a.agente);
        if (a.agente && !qual?.caminho) throw new ErroFerramenta(`Não achei o ${qual?.nome ?? String(a.agente)} neste PC.`);
        if ((a.agente ?? c.trabalhador.agente) === c.trabalhador.agente && (a.modo ?? c.trabalhador.modo) === c.trabalhador.modo) throw new ErroFerramenta('Já está assim.');
        return [qual ? `Agente padrão: ${qual.nome}` : '', a.modo ? `Os agentes podem: ${MODOS[a.modo as ModoAgente]}${a.modo === 'editar' ? ', nas pastas de trabalho, sem perguntar a cada arquivo' : ''}` : ''].filter(Boolean).join('\n');
      },
      executar: async (a, { deposito }) => {
        const { agente, modo } = deposito.ler().config.trabalhador;
        await d.mudar({ trabalhador: { ...(a.agente ? { agente: a.agente } : {}), ...(a.modo ? { modo: a.modo } : {}) } });
        return { texto: `Pronto${a.agente ? `, o agente padrão é o ${d.agentes().find((x) => x.id === a.agente)!.nome}` : ''}${a.modo ? `, os agentes podem ${MODOS[a.modo as ModoAgente]}` : ''}.`, desfazer: async () => { await d.mudar({ trabalhador: { agente, modo } }); return 'Pronto, os agentes voltaram como estavam.'; } };
      },
    },
    {
      nome: 'mudar_alcance', titulo: 'Mudar onde eu mexo em arquivos', grupo: 'ajustes', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Troca entre mexer em arquivos só nas pastas liberadas ("pastas") ou no PC inteiro, menos sistema e senhas ("pc"), só quando a pessoa pedir. A pessoa sempre confirma.',
      parametros: esquema({ alcance: { type: 'string', description: 'Onde mexer', enum: ['pastas', 'pc'] } }, ['alcance']),
      detalhe: (a, c) => {
        if (a.alcance === c.acessoArquivos) throw new ErroFerramenta(a.alcance === 'pc' ? 'Já mexo no PC inteiro, menos sistema e senhas.' : 'Já mexo só nas pastas escolhidas.');
        return a.alcance === 'pc'
          ? 'PC inteiro, em todos os discos.\nFico fora do Windows, dos programas instalados, das senhas e dos perfis. Apagar continua perguntando.'
          : `Só nas pastas escolhidas:${c.pastasBusca.length ? c.pastasBusca.map((x) => `\n${x}`).join('') : ' nenhuma ainda, então fico sem acesso a arquivos.'}`;
      },
      executar: async (a, { deposito }) => {
        const antes = deposito.ler().config.acessoArquivos;
        await d.mudar({ acessoArquivos: a.alcance });
        const vazia = a.alcance === 'pastas' && !deposito.ler().config.pastasBusca.length;
        return {
          texto: a.alcance === 'pc' ? 'Pronto, agora mexo em arquivos no PC inteiro, menos sistema e senhas.' : `Pronto, agora mexo só nas pastas escolhidas.${vazia ? ' Ainda não tem nenhuma: diga "libera a pasta" e o nome.' : ''}`,
          desfazer: async () => { await d.mudar({ acessoArquivos: antes }); return 'Pronto, voltou como estava.'; },
        };
      },
    },
  ];
}
