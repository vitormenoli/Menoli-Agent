import { esquema, type Args } from '../esquema';
import { ehAMinhaJanela, FALAS_DA_MINHA_JANELA, PROBLEMAS_DA_MINHA_JANELA, type AcaoDaMinhaJanela, type RespostaDaMinhaJanela } from '../minhaJanela';
import { normalizar } from '../texto';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface Janela {
  id: string;
  pid: number;
  /** Nome do executável, sem ".exe". */
  processo: string;
  /** Nome que o fabricante deu ao programa. */
  nome: string;
  /** Vem de fora: uma página escolhe o próprio título. Serve só para mostrar, nunca para decidir. */
  titulo: string;
  minimizada: boolean;
  /** Do sistema ou aberta como administrador: nunca é mexida. */
  protegida: boolean;
  /** Tem uma caixa aberta esperando resposta, como "Deseja salvar?". */
  ocupada: boolean;
}

export type AcaoJanela = 'frente' | 'minimizar' | 'maximizar' | 'restaurar' | 'esquerda' | 'direita' | 'outro_monitor';
export type AcaoAba = 'proxima' | 'anterior' | 'nova' | 'fechar';
export interface LugarDaJanela { modo: number; l: number; t: number; r: number; b: number }

/** O que muda entre o PC de verdade, a demonstração e os testes. */
export interface Janelas {
  /** Da que está na frente para a que está atrás. */
  listar(): Promise<Janela[]>;
  /** `ok` falso: o sistema não obedeceu. Só acontece ao trazer para a frente. */
  mover(j: Janela, acao: AcaoJanela): Promise<{ antes: LugarDaJanela; ok: boolean }>;
  repor(j: Janela, antes: LugarDaJanela): Promise<void>;
  /** Pede para fechar, como o X da janela. Nunca encerra o programa à força. Devolve as que continuam abertas. */
  fechar(lista: Janela[]): Promise<Janela[]>;
  aba(j: Janela, acao: AcaoAba): Promise<void>;
}

const APELIDOS: Record<string, string> = {
  'bloco de notas': 'notepad', calculadora: 'calculatorapp', paint: 'mspaint', word: 'winword', excel: 'excel', powerpoint: 'powerpnt', outlook: 'olk',
  'vs code': 'code', vscode: 'code', 'visual studio code': 'code', terminal: 'windowsterminal', obs: 'obs64', 'obs studio': 'obs64', edge: 'msedge', chrome: 'chrome',
  explorador: 'explorer', 'explorador de arquivos': 'explorer', 'explorador de arquivo': 'explorer', 'gerenciador de arquivos': 'explorer',
};
/** Fechar por engano custaria uma gravação, uma edição ou o próprio assistente. Estes só a pessoa fecha. */
const SO_A_PESSOA_FECHA = /^(?:obs|obs64|obs32|streamlabs.*|adobe premiere pro|adobe media encoder|premiere.*|afterfx|resolve|capcut|kdenlive|shotcut|handbrake|blender|final cut pro|menoli|electron)$/;
const DO_SISTEMA = /^(?:dwm|csrss|winlogon|wininit|services|lsass|smss|sihost|taskmgr|textinputhost|shellexperiencehost|startmenuexperiencehost|searchhost|lockapp|securityhealth.*|sechealthui|consent|finder|windowserver|systemuiserver|gnome-shell|plasmashell)$/;
const NAVEGADORES = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi'];
const NOMES: Record<string, string> = { notepad: 'Bloco de Notas', calculatorapp: 'Calculadora', explorer: 'Explorador de Arquivos', msedge: 'Microsoft Edge', chrome: 'Google Chrome' };

const limpo = (t: string) => normalizar(t).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const processo = (j: Janela) => normalizar(j.processo);
/** O nome para falar. Nunca usa o título, que pode ter sido escrito por uma página. */
export const nomeDaJanela = (j: Janela): string => NOMES[processo(j)] ?? (j.nome.replace(/\.exe$/i, '').trim() || j.processo);

/** O mesmo nome, só com o do executável: "chrome" vira "Google Chrome". */
export const nomeDoPrograma = (exe: string): string => NOMES[normalizar(exe)] ?? exe;

export const soAPessoaFecha = (j: Janela): boolean => SO_A_PESSOA_FECHA.test(processo(j)) || DO_SISTEMA.test(processo(j));

function juntar(nomes: string[]): string {
  return nomes.length < 2 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)!}`;
}

const nomesDiferentes = (lista: Janela[]) => [...new Set(lista.map(nomeDaJanela))];

type Item = { p: string; n: string };
/** Do nome igual ao parecido. */
function jeitosDeAchar(alvo: string): Array<(i: Item) => boolean> {
  const junto = alvo.replace(/ /g, '');
  if (alvo === 'navegador') return [(i) => NAVEGADORES.includes(i.p)];
  return [
    (i) => i.n === alvo || i.p === junto || i.p === APELIDOS[alvo] || i.n.replace(/ /g, '') === junto,
    (i) => i.n.startsWith(`${alvo} `),
    (i) => alvo.split(' ').every((x) => i.n.split(' ').includes(x)),
    (i) => junto.length >= 4 && i.n.replace(/ /g, '').includes(junto),
  ];
}

/** Quão parecido é o programa aberto mais parecido com o nome falado: 0 é igual, e -1 é nenhum. */
export function quaoParecido(abertos: ReadonlyArray<{ processo: string; nome: string }>, pedido: string): number {
  const itens = abertos.map((a) => { const j = { processo: a.processo, nome: a.nome } as Janela; return { p: processo(j), n: limpo(nomeDaJanela(j)) }; });
  return jeitosDeAchar(limpo(pedido)).findIndex((t) => itens.some(t));
}

/** As janelas do programa falado, da mais recente para a mais antiga. Só compara com o nome do programa. */
export function escolherJanelas(lista: Janela[], pedido: string): Janela[] {
  const alvo = limpo(pedido);
  const junto = alvo.replace(/ /g, '');
  if (!junto) throw new ErroFerramenta('Qual janela?');
  const itens = lista.map((j) => ({ j, p: processo(j), n: limpo(nomeDaJanela(j)) }));
  for (const t of jeitosDeAchar(alvo)) {
    let achadas = itens.filter(t).map((i) => i.j);
    if (!achadas.length) continue;
    // Com dois navegadores abertos, "o navegador" é o que foi usado por último.
    if (alvo === 'navegador') achadas = achadas.filter((j) => j.processo === achadas[0]!.processo);
    const nomes = nomesDiferentes(achadas);
    if (nomes.length > 1) throw new ErroFerramenta(`Achei mais de um: ${nomes.slice(0, 4).join(', ')}. Qual deles?`);
    const livres = achadas.filter((j) => !j.protegida);
    if (!livres.length) throw new ErroFerramenta(`Não mexo em ${nomes[0]!}: é uma janela do sistema ou aberta como administrador.`);
    return livres;
  }
  throw new ErroFerramenta(`Não achei "${pedido.slice(0, 60)}" aberto.`);
}

const FALAS: Record<AcaoJanela, (n: string) => string> = {
  frente: (n) => `${n} na frente.`,
  minimizar: (n) => `Minimizei: ${n}.`,
  maximizar: (n) => `Maximizei: ${n}.`,
  restaurar: (n) => `${n} no tamanho normal.`,
  esquerda: (n) => `${n} do lado esquerdo.`,
  direita: (n) => `${n} do lado direito.`,
  outro_monitor: (n) => `${n} no outro monitor.`,
};
/** Nos outros programas, o mais perto da tela cheia é ocupar o monitor: o atalho muda de um para o outro. */
const NOS_OUTROS = { tela_cheia: 'maximizar', sair_da_tela_cheia: 'restaurar' } as const;
const NOMES_ACAO: Record<AcaoDaMinhaJanela, string> = { tela_cheia: 'tela cheia', sair_da_tela_cheia: 'sair da tela cheia',  frente: 'trazer para a frente', minimizar: 'minimizar', maximizar: 'maximizar', restaurar: 'voltar ao tamanho normal', esquerda: 'pôr do lado esquerdo', direita: 'pôr do lado direito', outro_monitor: 'pôr no outro monitor' };

function podeFechar(lista: Janela[]): Janela[] {
  const j = lista.find(soAPessoaFecha);
  if (j) throw new ErroFerramenta(DO_SISTEMA.test(processo(j)) ? `${nomeDaJanela(j)} é do sistema, então eu não fecho.` : `${nomeDaJanela(j)} eu não fecho, para você não perder nada. Feche você mesmo.`);
  return lista;
}

const semQuebra = (t: string) => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069]+/g, ' ').trim().slice(0, 100);

/** `minha`: a janela do próprio assistente, que só o aplicativo sabe mexer. */
export function ferramentasDeJanelas(pc: Janelas, minha?: (acao: AcaoDaMinhaJanela) => Promise<RespostaDaMinhaJanela>): Ferramenta[] {
  // O que a confirmação mostrou, para fechar exatamente aquilo e nada que apareceu depois.
  const mostradas = new WeakMap<Args, Janela[]>();
  const nomeJanela = { type: 'string', description: 'Nome do programa, como "Discord" ou "Bloco de Notas"', maxLength: 100 } as const;
  const navegador = { type: 'string', description: 'Qual navegador, só se a pessoa disser', maxLength: 100 } as const;
  const doNavegador = async (a: Args): Promise<Janela> => {
    const j = escolherJanelas(await pc.listar(), a.navegador ? String(a.navegador) : 'navegador')[0]!;
    if (!NAVEGADORES.includes(processo(j))) throw new ErroFerramenta(`${nomeDaJanela(j)} não é um navegador que eu conheço.`);
    if (j.ocupada) throw new ErroFerramenta(`${nomeDaJanela(j)} está esperando uma resposta sua. Responda lá primeiro.`);
    return j;
  };

  const abaAberta = async (a: Args): Promise<Janela> => {
    const j = await doNavegador(a);
    if (j.minimizada) throw new ErroFerramenta(`${nomeDaJanela(j)} está minimizado. Abra a janela para eu saber qual aba fechar.`);
    return j;
  };

  return [
    {
      nome: 'listar_janelas', titulo: 'Ver o que está aberto', grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Lista os programas com janela aberta. Com um programa, mostra os títulos das janelas dele.',
      parametros: esquema({ programa: { type: 'string', description: 'Só para ver os títulos das janelas deste programa', maxLength: 100 } }),
      executar: async (a) => {
        const lista = await pc.listar();
        if (a.programa) {
          const dele = escolherJanelas(lista, String(a.programa));
          return { texto: `${nomeDaJanela(dele[0]!)}: ${dele.map((j) => `"${semQuebra(j.titulo)}"${j.minimizada ? ' (minimizada)' : ''}`).join('; ')}.`, externo: true };
        }
        // Sem os títulos, que contam o que a pessoa está vendo e iriam para a IA.
        const nomes = nomesDiferentes(lista.filter((j) => !j.protegida)).map((n) => {
          const quantas = lista.filter((j) => nomeDaJanela(j) === n).length;
          return quantas > 1 ? `${n} (${quantas} janelas)` : n;
        });
        return { texto: nomes.length ? `Aberto agora: ${juntar(nomes)}.` : 'Não achei nenhuma janela aberta.' };
      },
    },
    {
      nome: 'mexer_janela', titulo: 'Arrumar janela', grupo: 'pc', nivel: 'livre',
      descricao: 'Traz para a frente, minimiza, maximiza, volta ao tamanho normal, deixa em tela cheia, põe de um lado da tela ou no outro monitor. Só a janela que a pessoa nomeou. Para a sua própria janela ("fica em tela cheia", "vai pro outro monitor"), use janela "Menoli".',
      parametros: esquema({ janela: nomeJanela, acao: { type: 'string', description: 'O que fazer', enum: Object.keys(NOMES_ACAO) } }, ['janela', 'acao']),
      detalhe: (a) => `${String(a.janela)}: ${NOMES_ACAO[a.acao as AcaoDaMinhaJanela]}`,
      executar: async (a, { deposito }) => {
        const pedida = a.acao as AcaoDaMinhaJanela;
        if (ehAMinhaJanela(String(a.janela), deposito.ler().config.nome)) {
          if (!minha) throw new ErroFerramenta('Mexer na minha janela só funciona no aplicativo instalado.');
          const r = await minha(pedida);
          if (r) throw new ErroFerramenta(PROBLEMAS_DA_MINHA_JANELA[r]);
          return { texto: FALAS_DA_MINHA_JANELA[pedida] };
        }
        const acao: AcaoJanela = pedida === 'tela_cheia' || pedida === 'sair_da_tela_cheia' ? NOS_OUTROS[pedida] : pedida;
        const j = escolherJanelas(await pc.listar(), String(a.janela))[0]!;
        const nome = nomeDaJanela(j);
        const { antes, ok } = await pc.mover(j, acao);
        if (!ok) throw new ErroFerramenta(`O sistema não me deixou trazer ${nome} para a frente. Clique nele na barra de tarefas.`);
        return { texto: FALAS[acao](nome), desfazer: async () => { await pc.repor(j, antes); return `${nome} voltou para onde estava.`; } };
      },
    },
    {
      nome: 'minimizar_tudo', titulo: 'Minimizar tudo', grupo: 'pc', nivel: 'livre',
      descricao: 'Minimiza todas as janelas. Pode deixar um programa de fora.',
      parametros: esquema({ menos: { type: 'string', description: 'Programa que continua aberto na tela', maxLength: 100 } }),
      detalhe: (a) => (a.menos ? `Todas as janelas, menos ${String(a.menos)}` : 'Todas as janelas'),
      executar: async (a) => {
        const lista = await pc.listar();
        const ficam = new Set(a.menos ? escolherJanelas(lista, String(a.menos)).map((j) => j.id) : []);
        const feitas: Array<{ j: Janela; antes: LugarDaJanela }> = [];
        let falhas = 0;
        for (const j of lista) {
          if (j.protegida || j.minimizada || ficam.has(j.id)) continue;
          // Uma janela travada não pode segurar as outras.
          try { feitas.push({ j, antes: (await pc.mover(j, 'minimizar')).antes }); } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; falhas++; }
        }
        if (!feitas.length) return { texto: falhas ? 'Não consegui minimizar as janelas.' : 'Já estava tudo minimizado.' };
        return {
          texto: `Minimizei ${feitas.length === 1 ? '1 janela' : `${feitas.length} janelas`}.${falhas ? ` ${falhas === 1 ? 'Uma não respondeu' : `${falhas} não responderam`}.` : ''}`,
          desfazer: async () => {
            let voltaram = 0;
            // De trás para a frente, para a ordem ficar como estava.
            for (const { j, antes } of [...feitas].reverse()) try { await pc.repor(j, antes); voltaram++; } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; }
            return voltaram === feitas.length ? 'As janelas voltaram.' : `Voltaram ${voltaram} de ${feitas.length} janelas.`;
          },
        };
      },
    },
    {
      nome: 'fechar_programa', titulo: 'Fechar programa', grupo: 'pc', nivel: 'confirmar', nivelMinimo: 'confirmar',
      descricao: 'Fecha as janelas de um programa, como clicar no X. Sempre pergunta antes e nunca força. Não fecha OBS, editor de vídeo, programa do sistema nem o próprio app.',
      parametros: esquema({ janela: nomeJanela }, ['janela']),
      detalhe: async (a) => {
        const dele = podeFechar(escolherJanelas(await pc.listar(), String(a.janela)));
        mostradas.set(a, dele);
        return `${nomeDaJanela(dele[0]!)}\n${dele.map((j) => `- ${semQuebra(j.titulo)}`).join('\n')}\nSe houver algo sem salvar, o programa deve perguntar.`;
      },
      executar: async (a) => {
        // Com "Permitir tudo" não há cartão, então a escolha e as recusas são feitas aqui.
        const dele = mostradas.get(a) ?? podeFechar(escolherJanelas(await pc.listar(), String(a.janela)));
        const nome = nomeDaJanela(dele[0]!);
        const ficaram = await pc.fechar(dele);
        if (ficaram.length) return { texto: `Pedi para fechar ${nome}, mas ${ficaram.length === 1 ? 'uma janela continua aberta' : `${ficaram.length} janelas continuam abertas`}. Talvez esteja perguntando se você quer salvar.`, resumo: `Pedi para fechar ${nome}` };
        return { texto: `Fechei ${dele.length === 1 ? 'a janela' : `as ${dele.length} janelas`} de ${nome}.` };
      },
    },
    {
      nome: 'mudar_aba', titulo: 'Trocar ou abrir aba', grupo: 'pc', nivel: 'livre',
      descricao: 'Vai para a próxima aba ou a anterior do navegador, ou abre uma aba vazia.',
      parametros: esquema({ acao: { type: 'string', description: 'O que fazer', enum: ['proxima', 'anterior', 'nova'] }, navegador }, ['acao']),
      executar: async (a) => {
        await pc.aba(await doNavegador(a), a.acao as AcaoAba);
        return { texto: a.acao === 'nova' ? 'Abri uma aba nova.' : a.acao === 'proxima' ? 'Próxima aba.' : 'Aba anterior.' };
      },
    },
    {
      nome: 'fechar_aba', titulo: 'Fechar aba', grupo: 'pc', nivel: 'confirmar', nivelMinimo: 'confirmar',
      descricao: 'Fecha a aba que está aberta no navegador. Sempre pergunta antes.',
      parametros: esquema({ navegador }),
      detalhe: async (a) => {
        const j = await abaAberta(a);
        mostradas.set(a, [j]);
        return `${nomeDaJanela(j)}\n${semQuebra(j.titulo)}`;
      },
      executar: async (a) => {
        const j = mostradas.has(a) ? mostradas.get(a)![0] : await abaAberta(a);
        const agora = j && (await pc.listar()).find((x) => x.id === j.id && x.pid === j.pid);
        if (!j || !agora || agora.titulo !== j.titulo) throw new ErroFerramenta('A aba mudou enquanto eu perguntava, então não fechei nada.');
        await pc.aba(agora, 'fechar');
        return { texto: 'Fechei a aba.' };
      },
    },
  ];
}
