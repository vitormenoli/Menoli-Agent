import type { Retrato } from './protocolo';
import { emBarra, prontosDe, type ProntoDoConector } from './conectores/prontos';
import { escreverCitado, type RecursoAchado } from './conectores/recursos';
import { LOJA } from './lojaDeHabilidades';
import { normalizar, separarLinhas } from './texto';

export type FazAtalho =
  | { tipo: 'escrever'; texto: string }
  | { tipo: 'pedir'; texto: string }
  | { tipo: 'nova'; temporaria?: true }
  | { tipo: 'conversas' }
  | { tipo: 'salvar' }
  | { tipo: 'teclado' }
  | { tipo: 'mudancas'; id: string }
  | { tipo: 'pronto'; p: ProntoDoConector }
  | { tipo: 'ajustes'; aba: string }
  | { tipo: 'projeto'; id: string };
export interface Atalho { id: string; dica: string; faz: FazAtalho }
/** Um nome que entra no meio do texto: um agente ou um arquivo. */
export interface Citado { id: string; nome: string; dica: string; texto: string }
export interface Achado { caminho: string; pasta: boolean }

const MAX_NA_LISTA = 40;
const pedir = (texto: string): FazAtalho => ({ tipo: 'pedir', texto });
const ajustes = (aba: string): FazAtalho => ({ tipo: 'ajustes', aba });

/** O que aparece quando a pessoa digita uma barra no começo do campo. */
export function atalhosDaBarra(r: Pick<Retrato, 'aparelho' | 'projetos' | 'projeto' | 'habilidades' | 'rotinas'> & Partial<Pick<Retrato, 'config' | 'conectores' | 'atividades' | 'comandosDoProjeto'>>): Atalho[] {
  const pc = r.aparelho === undefined;
  // Em um projeto com pasta o pedido já está completo. Fora dele falta dizer onde.
  const noProjeto = (id: string): FazAtalho => (r.projetos.some((p) => p.id === r.projeto && p.pasta !== '') ? pedir(`/${id}`) : { tipo: 'escrever', texto: `/${id} ` });
  const mudou = r.atividades?.find((a) => a.dif && a.podeDesfazer && a.pedido)?.pedido;
  const lista: Atalho[] = [
    { id: 'planejar', dica: 'Só o plano, sem mexer em nada', faz: { tipo: 'escrever', texto: '/planejar ' } },
    { id: 'meta', dica: 'Trabalho até conseguir, conferindo a cada volta', faz: { tipo: 'escrever', texto: '/meta ' } },
    { id: 'pensar', dica: 'Pensa com calma antes de responder', faz: { tipo: 'escrever', texto: '/pensar ' } },
    ...(pc ? [{ id: 'rapida', dica: 'Uma pergunta ao lado, sem parar o que estou fazendo', faz: { tipo: 'escrever' as const, texto: '/rapida ' } }] : []),
    { id: 'pesquisar', dica: 'Lê várias páginas e escreve um relatório com as fontes', faz: { tipo: 'escrever', texto: 'Pesquisa a fundo sobre ' } },
    ...(pc ? [{ id: 'chamada', dica: 'Conversa por voz, sem precisar dizer o meu nome', faz: pedir('modo chamada') }] : []),
    { id: 'nova', dica: 'Começa outra conversa', faz: { tipo: 'nova' } },
    { id: 'temporaria', dica: 'Conversa que não fica guardada', faz: { tipo: 'nova', temporaria: true } },
    { id: 'conversas', dica: 'Procura e reabre uma conversa', faz: { tipo: 'conversas' } },
    { id: 'salvar', dica: 'Salva esta conversa em um arquivo de texto', faz: { tipo: 'salvar' } },
    ...(mudou ? [{ id: 'mudancas', dica: 'O que eu mudei nos arquivos, linha por linha', faz: { tipo: 'mudancas' as const, id: mudou } }] : []),
    { id: 'desfazer', dica: 'Volta tudo que o último pedido mudou', faz: pedir('desfaz tudo') },
    { id: 'uso', dica: 'Quanto desta conversa já foi usado e gasto', faz: pedir('/uso') },
    { id: 'gasto', dica: 'Quanto cada IA usou e custou neste mês', faz: pedir('/gasto') },
    { id: 'compactar', dica: 'Resume o começo da conversa, para ela ficar mais leve', faz: pedir('/compactar') },
    { id: 'diagnostico', dica: 'Confere se eu estou funcionando, e diz como arrumar', faz: pedir('/diagnostico') },
    { id: 'resumo', dica: 'O resumo do seu dia', faz: pedir('resumo do meu dia') },
    { id: 'estudar', dica: 'Os seus cartões de estudo', faz: pedir('meus cartões') },
    { id: 'live', dica: 'O chat da sua live do YouTube', faz: pedir('lê o chat da live') },
    ...(pc ? [{ id: 'pdf', dica: 'As páginas do último PDF, para tirar, girar e mudar a ordem', faz: pedir('mostra as páginas do último pdf') }, { id: 'word', dica: 'O último PDF vira um Word que dá para mudar', faz: pedir('passa o último pdf para word') }] : []),
    { id: 'modelo', dica: 'Troca a IA ou o modelo', faz: ajustes('cerebro') },
    { id: 'voz', dica: 'Voz e microfone', faz: ajustes('voz') },
    { id: 'memoria', dica: 'O que eu lembro de você', faz: ajustes('memoria') },
    { id: 'habilidades', dica: 'Liga, cria ou apaga habilidades', faz: ajustes('habilidades') },
    { id: 'permissoes', dica: 'O que eu posso fazer sem perguntar', faz: ajustes('permissoes') },
    ...(pc ? [
      { id: 'revisar', dica: 'Procura erros no código que mudou, sem mexer', faz: noProjeto('revisar') },
      { id: 'commit', dica: 'Escreve a mensagem e grava o que mudou, com o seu sim', faz: noProjeto('commit') },
      { id: 'pr', dica: 'Envia a branch e abre o pull request no GitHub, com o seu sim', faz: noProjeto('pr') },
      { id: 'iniciar', dica: 'Conhece um projeto de código e escreve o AGENTS.md dele', faz: noProjeto('iniciar') },
      { id: 'miniapps', dica: 'As suas telinhas, que abrem pelo nome', faz: pedir('meus miniapps') },
      { id: 'agentes', dica: 'Os seus agentes', faz: ajustes('equipe') },
      { id: 'conectores', dica: 'Outros programas ligados a mim', faz: ajustes('conectores') },
      { id: 'pastas', dica: 'As pastas em que eu mexo', faz: ajustes('agentes') },
      { id: 'teclado', dica: 'Os atalhos do teclado', faz: { tipo: 'teclado' as const } },
    ] : []),
    ...(pc ? r.comandosDoProjeto ?? [] : []).map((c): Atalho => ({ id: c.barra, dica: `Deste projeto: ${c.descricao}`, faz: c.pede ? { tipo: 'escrever', texto: `/${c.barra} ` } : pedir(`/${c.barra}`) })),
    ...r.projetos.filter((p) => p.id !== r.projeto).map((p): Atalho => ({ id: `projeto-${emBarra(p.nome)}`, dica: `Entra no projeto ${p.nome}`, faz: { tipo: 'projeto', id: p.id } })),
    ...(r.projeto ? [{ id: 'projeto-sair', dica: 'Sai do projeto e começa outra conversa', faz: { tipo: 'projeto' as const, id: '' } }] : []),
    ...r.rotinas.map((x): Atalho => ({ id: emBarra(x.nome), dica: 'Roda esta rotina', faz: pedir(`roda a rotina ${x.nome}`) })),
    ...[...LOJA, ...r.habilidades.suas].filter((h) => r.habilidades.ligadas.includes(h.id)).map((h): Atalho => ({ id: emBarra(h.nome), dica: h.descricao, faz: pedir(`usa a habilidade ${h.nome}`) })),
    ...(pc ? prontosDe(r.config?.conectores ?? [], (id) => r.conectores?.[id]?.prontos) : []).map((p): Atalho => ({ id: p.barra, dica: `${p.conector.nome}: ${p.descricao || p.titulo}`, faz: { tipo: 'pronto', p } })),
  ];
  const vistos = new Set<string>();
  return lista.filter((a) => a.id !== '' && !vistos.has(a.id) && vistos.add(a.id));
}

/** Quem começa com o que foi digitado vem antes de quem só tem aquilo no meio. */
export function filtrar<T extends { id: string; dica: string }>(lista: readonly T[], termo: string): T[] {
  const t = normalizar(termo).trim();
  if (!t) return lista.slice(0, MAX_NA_LISTA);
  const nota = (a: T): number => {
    const id = normalizar(a.id);
    return id.startsWith(t) ? 3 : id.includes(t) ? 2 : t.length > 2 && normalizar(a.dica).includes(t) ? 1 : 0;
  };
  return lista.map((a) => ({ a, n: nota(a) })).filter((x) => x.n > 0).sort((x, y) => y.n - x.n).slice(0, MAX_NA_LISTA).map((x) => x.a);
}

/** O que a pessoa está digitando onde o cursor está: uma barra no começo do campo, ou um @ no começo de uma palavra. */
export function digitando(texto: string, cursor: number): { tipo: '/' | '@'; termo: string; de: number } | null {
  const ate = texto.slice(0, cursor);
  const barra = /^\/([\p{L}\p{N}-]{0,80})$/u.exec(ate);
  if (barra && !/^\S/.test(texto.slice(cursor))) return { tipo: '/', termo: barra[1]!, de: 0 };
  const arroba = /(?:^|[\s(])@([^\s@"]{0,60})$/.exec(ate);
  return arroba ? { tipo: '@', termo: arroba[1]!, de: cursor - arroba[1]!.length - 1 } : null;
}

export const nomeDoCaminho = (caminho: string): string => caminho.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? caminho;

/** Com algo dos conectores na lista, os arquivos mostram só os melhores, para o resto não ficar escondido embaixo. */
const MAX_ARQUIVOS_JUNTO = 5;
export function citados(agentes: ReadonlyArray<{ id: string; nome: string; funcao?: string }>, achados: readonly Achado[], termo: string, sozinho: boolean, recursos: readonly RecursoAchado[] = []): Citado[] {
  const { linhas } = separarLinhas(termo);
  const equipe = filtrar(agentes.map((a) => ({ id: a.nome, nome: a.nome, dica: 'Seu agente', texto: sozinho ? `Pede para o agente ${a.nome}: ` : `o agente ${a.nome} ` })), termo).map((a) => ({ ...a, id: `agente:${a.nome}` }));
  return [...equipe, ...(recursos.length ? achados.slice(0, MAX_ARQUIVOS_JUNTO) : achados).map((x) => {
    const nome = nomeDoCaminho(x.caminho);
    return { id: x.caminho, nome, dica: `${x.pasta ? 'Pasta em ' : ''}${x.caminho.replace(/[\\/]+$/, '').slice(0, -nome.length).replace(/(.)[\\/]$/, '$1')}`, texto: `"${x.caminho.replace(/(.)[\\/]+$/, '$1')}" ${linhas && !x.pasta ? `${linhas} ` : ''}` };
  }), ...recursos.map((r) => ({ id: `recurso:${r.conector.id}:${r.uri}`, nome: r.nome, dica: [r.conector.nome, r.descricao].filter(Boolean).join(': '), texto: `${escreverCitado(r.conector.nome, r.nome)} ` }))];
}
