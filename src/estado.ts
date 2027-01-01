import type { Chamada, PorqueAcabou, RespostaDaChamada } from '../nucleo/chamada';
import type { PaginaDeAcoes, PedidoDeAcoes } from '../nucleo/acoesFeitas';
import type { CartaoNaLista, EstudoNaTela } from '../nucleo/estudo';
import type { Fonte } from '../nucleo/internet';
import type { Comparacao } from '../nucleo/comparar';
import type { Fechamento } from '../nucleo/fechamento';
import type { Opiniao } from '../nucleo/opinioes';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { nomeDoAnexo } from '../nucleo/anexos';
import { CONVERSA_VAZIA, type ConversaInterpretada } from '../nucleo/interprete';
import { LEGENDA_VAZIA, type TextoDaLegenda } from '../nucleo/legenda';
import { oQueFaltou, type FalaGuardada, type ResumoDeConversa } from '../nucleo/conversas';
import type { DoCliente, DoServidor, PedidoConfirmacao, Retrato } from '../nucleo/protocolo';
import type { Achado } from '../nucleo/atalhos';
import type { RecursoAchado } from '../nucleo/conectores/recursos';
import type { Entrega } from '../nucleo/entregas';
import type { Etapa } from '../nucleo/etapas';
import type { NaFila } from './fila';
import { CORRIJA } from '../nucleo/noProjeto';
import type { NavegadorAoVivo } from '../nucleo/navegador';
import { chegouQuadro } from './quadros';
import type { ParaEscolher } from '../nucleo/perguntas';
import { APROVEI } from '../nucleo/plano';
import type { PainelVisto } from '../nucleo/paineis';
import type { Previa } from '../nucleo/previa';
import type { Diferenca } from '../nucleo/diferenca';
import type { Foto } from '../nucleo/midia';
import type { Lembranca } from '../nucleo/lembrancas';
import type { ModeloSemCensura } from '../nucleo/semCensura';
import type { EstadoNucleo, EstadoPc } from '../nucleo/tipos';

/** Uma imagem, um vídeo ou um áudio que a pessoa mandou, já preparado. */
export interface Enviado { nome: string; mini: string; imagens: string[]; /** O que a IA lê sobre ele. */ texto?: string }
export interface Fala { id: string; de: 'voce' | 'assistente'; texto: string; /** O nome de cada texto que foi junto. */ colados?: string[]; vistos?: Array<Pick<Enviado, 'nome' | 'mini'>>; erro?: boolean; /** É um plano, que ela ainda pode mandar fazer. */ plano?: true | 'revisao'; escolher?: ParaEscolher; por?: string; custo?: number; pronta: boolean; /** O que foi junto e não ficou guardado, em uma conversa reaberta. */ faltou?: string }
export interface Recado { id: number; titulo: string; texto: string; tom: 'info' | 'ok' | 'erro' }
export type Janela = 'nenhuma' | 'config' | 'conversa' | 'teclado' | 'historico';

interface Estado {
  ligado: 'conectando' | 'sim' | 'caiu' | 'sem-token';
  retrato: Retrato | null;
  pc: EstadoPc | null;
  historicoPc: EstadoPc[];
  servidor: EstadoNucleo;
  falando: boolean;
  escutando: boolean;
  parcial: string;
  /** O microfone está aberto esperando o nome. */
  atento: boolean;
  /** Fala que foi entendida, mas não era para o assistente. */
  ouviu: string;
  microfone: string;
  erroAte: number;
  falas: Fala[];
  /** Links do que ele pesquisou ou leu, pelo id da resposta. */
  fontes: Record<string, Fonte[]>;
  /** Miniaturas do que ele salvou, pelo id da resposta. */
  fotos: Record<string, Foto[]>;
  /** O que cada IA respondeu em uma segunda opinião, pelo id da resposta. */
  opinioes: Record<string, Opiniao[]>;
  comparacoes: Record<string, Comparacao>;
  fechamentos: Record<string, Fechamento>;
  /** A lista de etapas de cada pedido comprido, pelo id da resposta. */
  etapas: Record<string, Etapa[]>;
  /** Na nuvem, o que dá para baixar de cada resposta, pelo id dela. */
  entregas: Record<string, Entrega[]>;
  /** As páginas criadas em cada resposta, pelo id dela. */
  paginas: Record<string, Previa[]>;
  /** A página que está ao lado da conversa. A versão muda quando o arquivo dela muda. */
  previa: Previa | null;
  versaoDaPrevia: number;
  /** O que a IA disse para o miniapp aberto. */
  respostaDoMiniapp: Extract<DoServidor, { tipo: 'miniapp_resposta' }> | null;
  /** O que ele está fazendo, no mesmo lugar da página: uma coisa ou a outra. */
  acompanhar: '' | 'tarefas' | 'objetivos' | 'ronda' | 'paineis' | 'miniapps' | 'estudar' | 'sozinho' | 'live' | 'navegador';
  /** O baralho aberto no Estudar. Vazio: a lista. */
  baralhoAberto: string;
  /** O cartão que está na mesa. */
  estudo: EstudoNaTela | null;
  /** Os cartões do baralho que a pessoa abriu para mexer. */
  baralhoVisto: { id: string; cartoes: CartaoNaLista[] } | null;
  /** A tarefa da pessoa com o texto que ele adiantou aberto. */
  adiantoAberto: string;
  /** O painel ou o caderno aberto. Vazio: a lista. */
  painelAberto: string;
  /** O período que ele pediu para mostrar em um caderno. */
  painelQuando: string;
  /** O que ele tem, como chegou por último. */
  painelVisto: { id: string; painel: PainelVisto | null } | null;
  /** O Estúdio, no mesmo lugar. */
  atelie: '' | 'criar' | 'modelos';
  /** O navegador dele, com esta tela vendo. Nulo enquanto não chegou nada. */
  navegadorAoVivo: NavegadorAoVivo | null;
  passo: string;
  confirmacao: PedidoConfirmacao | null;
  /** Os outros cartões. Os agentes trabalham juntos, então pode haver mais de um pedido. */
  esperando: PedidoConfirmacao[];
  recados: Recado[];
  modelos: Record<string, { lista: string[]; erro?: string; carregando?: boolean }>;
  testes: Record<string, { ok?: boolean; texto: string }>;
  gasto: number;
  janela: Janela;
  /** A janela das conversas abriu para procurar: o cursor já fica na busca. */
  procurar: boolean;
  /** A busca dentro da conversa aberta. Zero: fechada. Sobe a cada Ctrl+F, e o cursor volta para ela. */
  achar: number;
  /** O PDF com as páginas abertas. O desenho vem junto, para o código dele só carregar quando precisa. */
  paginasDoPdf: (() => ReactNode) | null;
  /** O pedido, ou a ação, com a janela "O que mudou" aberta. */
  vendoMudancas: string;
  mudancas: { id: string; arquivos: Diferenca[] } | null;
  aba: string;
  avisoVoz: string;
  /** Texto longo sendo lido em voz alta. `google`: espera um clique, porque o texto iria para fora do PC. */
  leitura: { titulo: string; feito: number; total: number; lendo: boolean; fora: boolean } | null;
  /** O roteiro aberto na tela. `salto` muda quando é para pular até a palavra do leitor. Sem parágrafos, a tela pede para colar. */
  teleprompter: { titulo: string; paragrafos: string[][]; rolando: boolean; salto: number } | null;
  /** O último texto que a pessoa colou, para "lê o que eu colei". Fica só nesta tela. */
  colado: { texto: string; aqui: boolean } | null;
  /** Nome do microfone aberto que não manda som nenhum. */
  microfoneMudo: string;
  carregandoVoz: boolean;
  /** Conversa com o Google aberta agora: desde quando, e os segundos já usados e permitidos no dia. */
  aoVivo: { desde: number; hoje: number; limite: number } | null;
  /** A conversa por voz sem o nome. Só na memória: se a tela fechar, ela acaba. */
  chamada: Chamada | null;
  resumoDaChamada: { id: string; durou: number; porque: PorqueAcabou; fim: number; resposta: RespostaDaChamada | null } | null;
  /** O último resultado da busca na aba Memória. */
  lembrancas: { busca: string; itens: Lembranca[] } | null;
  /** O texto inteiro da reunião, só com a tela de revisão aberta. */
  textoDaReuniao: string;
  textoDaLegenda: TextoDaLegenda;
  interpretada: ConversaInterpretada;
  /** O intérprete está falando a tradução em voz alta. */
  interpreteFala: boolean;
  /** O texto de uma habilidade que a pessoa pediu para ver. */
  habilidade: { id: string; texto: string } | null;
  /** O histórico, com a busca que trouxe esta lista. Nulo enquanto ela não chegou. */
  conversas: { busca: string; projeto: string; itens: ResumoDeConversa[]; total: number; atual: string } | null;
  /** O que a última pasta digitada na ficha de um projeto tem. */
  /** O que o código entendeu da regra que a pessoa está escrevendo. */
  regraEntendida: Extract<DoServidor, { tipo: 'regra_entendida' }> | null;
  /** Uma regra que veio da conversa e espera o clique. */
  regraParaVer: string;
  /** Abre a lista de pessoas; com um id, naquela ficha. */
  pessoaParaVer: string | null;
  guiaDaPasta: Extract<DoServidor, { tipo: 'guia_da_pasta' }> | null;
  /** Muda quando algo muda no histórico: a lista aberta pede de novo. */
  conversasMudaram: number;
  /** Pedido por voz: abre o histórico já com esta busca. */
  buscaDeConversas: string | null;
  /** O histórico do que ele fez, com a busca que trouxe. */
  acoes: (PaginaDeAcoes & { pedido: PedidoDeAcoes }) | null;
  buscaDeAcoes: string;
  /** O que a pessoa escreveu enquanto ele trabalhava. Parada, espera ela decidir. */
  fila: NaFila[];
  filaParada: '' | 'interrompido' | 'erro' | 'outra';
  /** O pedido da fila que a pessoa mandou juntar ao que está em andamento. */
  juntando: number;
  /** O que o @ achou no PC, com a busca que trouxe. */
  nomes: { busca: string; itens: Achado[]; recursos: RecursoAchado[] } | null;
  /** O que volta para o campo de escrever, quando a pessoa corrige um pedido. */
  rascunho: { texto: string; anexos: string[] } | null;
  /** O trecho que a pessoa marcou para responder. Entra no campo sem tirar o que já está lá. */
  citado: string;
  /** A pergunta ao lado da conversa, aberta em um quadro. */
  rapida: { id: string; pergunta: string; texto: string; fim?: true; erro?: true; por?: string } | null;
  /** Nulo enquanto a lista não chegou. */
  semCensura: { modelos: ModeloSemCensura[]; erro?: string } | null;
  /** Os conectores do Claude Desktop, depois que a pessoa pediu para procurar. */
  achados: Extract<DoServidor, { tipo: 'conectores_achados' }>['achados'] | null;
}

export const useEstado = create<Estado>(() => ({
  ligado: 'conectando', retrato: null, pc: null, historicoPc: [], servidor: 'dormindo', falando: false, escutando: false, parcial: '', atento: false, ouviu: '', microfone: '', erroAte: 0,
  juntando: 0, acoes: null, buscaDeAcoes: '', citado: '', rapida: null, achados: null, guiaDaPasta: null, regraEntendida: null, regraParaVer: '', pessoaParaVer: null, baralhoAberto: '', estudo: null, baralhoVisto: null, respostaDoMiniapp: null, falas: [], fontes: {}, fotos: {}, opinioes: {}, comparacoes: {}, fechamentos: {}, etapas: {}, entregas: {}, paginas: {}, previa: null, versaoDaPrevia: 0, acompanhar: '', adiantoAberto: '', painelAberto: '', painelQuando: '', painelVisto: null, atelie: '', navegadorAoVivo: null, passo: '', paginasDoPdf: null, vendoMudancas: '', mudancas: null, confirmacao: null, esperando: [], recados: [], modelos: {}, testes: {}, gasto: 0, janela: 'nenhuma', procurar: false, achar: 0, aba: 'cerebro', avisoVoz: '', leitura: null, teleprompter: null, colado: null, microfoneMudo: '', textoDaReuniao: '', textoDaLegenda: LEGENDA_VAZIA, interpretada: CONVERSA_VAZIA, interpreteFala: false, carregandoVoz: false, aoVivo: null, chamada: null, resumoDaChamada: null, lembrancas: null, habilidade: null, conversas: null, conversasMudaram: 0, buscaDeConversas: null, rascunho: null, fila: [], filaParada: '', nomes: null, semCensura: null,
}));

const { setState: mudar, getState: ler } = useEstado;
let enviarReal: (m: DoCliente) => void = () => undefined;
export const definirEnvio = (fn: (m: DoCliente) => void): void => { enviarReal = fn; };
export const enviar = (m: DoCliente): void => enviarReal(m);
export const configurar = (config: Record<string, unknown>): void => enviar({ tipo: 'configurar', config });
export const acao = (nome: string, args: Record<string, unknown>): void => enviar({ tipo: 'acao', nome, args });

/** O mesmo tanto que cabe em uma conversa guardada. */
const MAX_NA_TELA = 400;

let contador = 0;
export function recado(titulo: string, texto: string, tom: Recado['tom'] = 'info'): void {
  const id = ++contador;
  mudar((s) => ({ recados: [...s.recados.slice(-3), { id, titulo, texto, tom }] }));
  setTimeout(() => fecharRecado(id), 9000);
}
export const fecharRecado = (id: number): void => mudar((s) => ({ recados: s.recados.filter((r) => r.id !== id) }));

/** `solto`: ouviu sem ninguém chamar o nome, então o assistente pode decidir que não era com ele. */
/** A pergunta com opções da conversa da frente, que a voz também responde. */
export const perguntaAberta = (): NonNullable<PedidoConfirmacao['escolha']> | null => { const c = ler().confirmacao; return c?.escolha && !c.conversa ? c.escolha : null; };

export function dizer(texto: string, solto = false, anexos: string[] = [], vistos: Enviado[] = []): void {
  const limpo = texto.trim();
  if (!limpo && !anexos.length && !vistos.length) return;
  const id = crypto.randomUUID();
  ultimo = { id, texto: limpo, anexos, vistos };
  mudar((s) => ({ falas: [...s.falas.slice(-MAX_NA_TELA), { id: `${id}v`, de: 'voce', texto: limpo, pronta: true, ...(anexos.length ? { colados: anexos.map(nomeDoAnexo) } : {}), ...(vistos.length ? { vistos: vistos.map(({ nome, mini }) => ({ nome, mini })) } : {}) }], parcial: '', passo: '' }));
  const textos = [...anexos, ...vistos.flatMap((v) => (v.texto ? [v.texto] : []))];
  const imagens = vistos.flatMap((v) => v.imagens);
  enviar({ tipo: 'falar', id, texto: limpo, ...(solto ? { solto: true } : {}), ...(textos.length ? { anexos: textos } : {}), ...(imagens.length ? { imagens } : {}) });
}

/** Abre o quadro da pergunta rápida. A conversa e o pedido em andamento continuam como estão. */
export function perguntarRapido(pergunta: string): void {
  const id = crypto.randomUUID();
  mudar({ rapida: { id, pergunta, texto: '' } });
  enviar({ tipo: 'rapida', id, texto: pergunta });
}
export function fecharRapida(): void {
  if (useEstado.getState().rapida?.fim === undefined) enviar({ tipo: 'parar_rapida' });
  mudar({ rapida: null });
}

/** O último pedido, com o que foi junto. A tela só guarda o tamanho dos anexos, então refazer depende disto. */
let ultimo: { id: string; texto: string; anexos: string[]; vistos: Enviado[] } | null = null;
const LIMPA = { falas: [], fontes: {}, fotos: {}, opinioes: {}, comparacoes: {}, fechamentos: {}, etapas: {}, entregas: {}, paginas: {}, ouviu: '', passo: '' };
export const aprovarPlano = (qual?: true | 'revisao'): void => dizer(qual === 'revisao' ? CORRIJA : APROVEI);
export const mudarPlano = (): void => mudar({ rascunho: { texto: '/planejar ', anexos: [] }, janela: 'nenhuma' });
export const mostrarPrevia = (previa: Previa): void => mudar({ previa, acompanhar: '', atelie: '', janela: 'nenhuma' });
export const fecharPrevia = (): void => mudar({ previa: null });
export const conversaNova = (temporaria = false): void => { enviar({ tipo: 'nova_conversa', ...(temporaria ? { temporaria: true as const } : {}) }); mudar({ ...LIMPA, gasto: 0 }); };

/** O último pedido da tela e o que dá para fazer com ele. */
export function ultimoPedido(falas: readonly Fala[]): { fala: Fala; refazer: boolean; corrigir: boolean } | null {
  const fala = falas.findLast((f) => f.de === 'voce');
  if (!fala) return null;
  const tenho = ultimo !== null && fala.id === `${ultimo.id}v`;
  const sozinha = !fala.colados?.length && !fala.vistos?.length && !fala.faltou;
  return { fala, refazer: tenho || sozinha, corrigir: tenho ? !ultimo!.vistos.length : sozinha };
}

/** Tira o último pedido e a resposta dele. `corrigir` devolve o texto para o campo; sem ele, o pedido vai de novo igual. */
export function refazer(corrigir: boolean): void {
  const { falas } = ler();
  const u = ultimoPedido(falas);
  if (!u || !(corrigir ? u.corrigir : u.refazer)) return;
  const id = u.fala.id.startsWith(GUARDADA) ? '' : u.fala.id.slice(0, -1);
  const veio = ultimo && u.fala.id === `${ultimo.id}v` ? ultimo : { texto: u.fala.texto, anexos: [], vistos: [] };
  enviar({ tipo: 'conversa', fazer: 'voltar_um', id });
  // O relatório de um agente que chegou depois continua na tela.
  const onde = falas.indexOf(u.fala);
  const resposta = falas[onde + 1];
  mudar({ falas: falas.filter((_, i) => i !== onde && !(i === onde + 1 && (resposta!.id === id || resposta!.id.startsWith(GUARDADA)))) });
  if (corrigir) mudar({ rascunho: { texto: veio.texto, anexos: veio.anexos }, janela: 'nenhuma' });
  else dizer(veio.texto, false, veio.anexos, veio.vistos);
}

/** O nome do pedido de uma fala: o mesmo que o assistente guarda, na conversa de agora e em uma reaberta. */
const pedidoDa = (f: Fala): string => f.id.replace(REABERTA, '').replace(/v$/, '');
/** Segue de uma mensagem antiga em uma cópia da conversa. Em um pedido seu, ele volta para o campo para você mudar. */
export function continuarDaqui(f: Fala): void {
  const semEle = f.de === 'voce';
  enviar({ tipo: 'conversa', fazer: 'continuar_de', id: pedidoDa(f), ...(semEle ? { semEle: true as const } : {}) });
  if (semEle) mudar({ rascunho: { texto: f.texto, anexos: [] }, janela: 'nenhuma' });
}

const doAgente = (nome: string, texto: string): string => `Relatório do agente ${nome}:\n\n${texto}`;
const deTras = (p: PedidoConfirmacao): boolean => p.agente !== undefined || p.conversa !== undefined;
const GUARDADA = 'guardada-';
const REABERTA = /^guardada-\d+-/;
let reabertas = 0;
function reabrir(guardadas: FalaGuardada[]): Pick<Estado, 'falas' | 'fontes' | 'fotos' | 'opinioes' | 'comparacoes' | 'fechamentos' | 'etapas' | 'entregas' | 'paginas' | 'ouviu' | 'passo'> {
  const n = ++reabertas;
  const fontes: Record<string, Fonte[]> = {};
  const etapas: Record<string, Etapa[]> = {};
  const entregas: Record<string, Entrega[]> = {};
  const comparacoes: Record<string, Comparacao> = {}, fechamentos: Record<string, Fechamento> = {};
  const falas = guardadas.flatMap((f, i): Fala[] => {
    if (f.agente) return [];
    const agente = guardadas[i - 1]?.agente;
    const pedido = f.de === 'voce' ? f.id : guardadas[i - 1]?.id;
    const id = `${GUARDADA}${n}-${pedido ? pedido + (f.de === 'voce' ? 'v' : '') : i}`;
    if (f.fontes?.length) fontes[id] = [...f.fontes];
    if (f.etapas?.length) etapas[id] = f.etapas;
    if (f.entregas?.length) entregas[id] = f.entregas;
    if (f.comparacao) comparacoes[id] = f.comparacao;
    if (f.fechamento) fechamentos[id] = f.fechamento;
    const faltou = oQueFaltou(f);
    return [{ id, de: f.de, texto: agente ? doAgente(agente, f.texto) : f.texto, pronta: true, ...(f.por ? { por: f.por } : {}), ...(faltou ? { faltou } : {}) }];
  });
  return { ...LIMPA, falas, fontes, etapas, entregas, comparacoes, fechamentos };
}

/** O pedido que ainda está no meio não está na conversa guardada: entra com o mesmo nome, e o resto do texto continua nele. */
function comAndamento<T extends Pick<Estado, 'falas'>>(s: T, a: Extract<DoServidor, { tipo: 'conversa_aberta' }>['andando']): T {
  if (!a) return s;
  const resposta: Fala[] = a.texto || a.pronta ? [{ id: a.id, de: 'assistente', texto: a.texto, pronta: a.pronta === true, ...(a.erro ? { erro: true } : {}) }] : [];
  return { ...s, falas: [...s.falas, { id: `${a.id}v`, de: 'voce', texto: a.voce, pronta: true }, ...resposta] };
}

/** Na conversa ao vivo o texto chega aos pedaços, dos dois lados. */
export const falaAoVivo = (id: string, de: Fala['de'], texto: string): void => mudar((s) => (s.falas.some((f) => f.id === id)
  ? { falas: s.falas.map((f) => (f.id === id ? { ...f, texto: f.texto + texto } : f)) }
  : { falas: [...s.falas.slice(-MAX_NA_TELA), { id, de, texto: texto.trimStart(), pronta: true, ...(de === 'assistente' ? { por: 'Google, ao vivo' } : {}) }], passo: '' }));

function salvarArquivo(nome: string, conteudo: string): void {
  const url = URL.createObjectURL(new Blob([conteudo], { type: nome.endsWith('.md') ? 'text/markdown' : 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function receber(m: DoServidor): void {
  switch (m.tipo) {
    case 'retrato': return mudar({ retrato: m.retrato, ligado: 'sim' });
    case 'vozes': return mudar((s) => ({ retrato: s.retrato && { ...s.retrato, vozes: m.vozes, estudio: m.estudio } }));
    case 'pc': return mudar((s) => ({ pc: m.pc, historicoPc: [...s.historicoPc.slice(-39), m.pc] }));
    case 'estado': return mudar({ servidor: m.estado, ...(m.estado === 'dormindo' ? { passo: '' } : {}) });
    case 'interprete': return mudar({ interpretada: { ouvindo: m.ouvindo, falando: m.falando, traduzindo: m.traduzindo, falas: m.falas ?? useEstado.getState().interpretada.falas } });
    case 'legenda': return mudar({ textoDaLegenda: { falas: m.falas, parcial: m.parcial, original: m.original } });
    case 'texto_da_reuniao': return mudar({ textoDaReuniao: m.texto });
    case 'carregando_voz': return mudar({ carregandoVoz: m.sim });
    // O que esperava na fila era para a conversa que foi para trás.
    case 'conversa_limpa': return mudar((s) => ({ ...LIMPA, ...(m.fundo && s.fila.length ? { filaParada: 'outra' as const } : {}) }));
    case 'conversa_aberta': return m.inicio && ler().falas.length ? undefined : mudar(comAndamento(reabrir(m.falas), m.andando));
    case 'diferencas': return mudar({ mudancas: { id: m.id, arquivos: m.arquivos } });
    case 'nomes': return mudar({ nomes: { busca: m.busca, itens: m.itens, recursos: m.recursos ?? [] } });
    case 'conversas': return mudar({ conversas: { busca: m.busca, projeto: m.projeto, itens: m.itens, total: m.total, atual: m.atual } });
    case 'regra_entendida': return mudar({ regraEntendida: m });
    case 'mostrar_pessoas': window.menoliApp?.mini?.('ver'); return mudar({ janela: 'config', aba: 'memoria', pessoaParaVer: m.id ?? '' });
    case 'mostrar_regras': window.menoliApp?.mini?.('ver'); return mudar({ janela: 'config', aba: 'permissoes', regraParaVer: m.frase });
    case 'guia_da_pasta': return mudar({ guiaDaPasta: m });
    case 'conversas_mudaram': return mudar((s) => ({ conversasMudaram: s.conversasMudaram + 1 }));
    case 'mostrar_conversas': window.menoliApp?.mini?.('ver'); return mudar({ janela: 'conversa', buscaDeConversas: m.busca });
    case 'acoes': return mudar((s) => ({ acoes: { pedido: m.pedido, mais: m.pagina.mais, itens: m.pedido.antes && s.acoes ? [...s.acoes.itens, ...m.pagina.itens] : m.pagina.itens } }));
    case 'mostrar_acoes': window.menoliApp?.mini?.('ver'); return mudar({ janela: 'historico', buscaDeAcoes: m.busca });
    case 'conectores_achados': return mudar({ achados: m.achados });
    case 'modelos_sem_censura': return mudar({ semCensura: { modelos: m.modelos, ...(m.erro ? { erro: m.erro } : {}) } });
    case 'habilidade': return mudar({ habilidade: { id: m.id, texto: m.texto } });
    case 'lembrancas': return mudar({ lembrancas: { busca: m.busca, itens: m.itens } });
    case 'copia': return salvarArquivo(m.nome, m.conteudo);
    case 'mostrar': window.menoliApp?.mini?.('ver'); return mudar({ janela: 'config', aba: m.aba });
    case 'mini':
      // Pequeno, o roteiro sumiria no meio da leitura.
      if (ler().teleprompter && m.pedido !== 'grande') return recado('Teleprompter aberto', 'Feche o teleprompter antes de me deixar pequeno.');
      return window.menoliApp?.mini?.(m.pedido);
    case 'iniciar_sozinho': return window.menoliApp?.iniciarSozinho(m.ligar);
    case 'passo': return mudar({ passo: m.titulo });
    case 'juntou':
      // Pedir de novo leva junto o que foi acrescentado.
      if (ultimo?.id === m.id) ultimo = { ...ultimo, texto: [ultimo.texto, m.texto].filter(Boolean).join('\n\n') };
      return mudar((s) => ({ passo: 'Anotei o que você acrescentou', falas: s.falas.map((f) => (f.id === `${m.id}v` ? { ...f, texto: [f.texto, m.texto].filter(Boolean).join('\n\n') } : f)) }));
    case 'juntar_fim': {
      // Só quem clicou precisa saber que não deu: o que foi sozinho continua na fila, como sempre.
      if (!m.deu && ler().juntando === m.vez && ler().fila.some((x) => x.id === m.vez)) recado('Ficou na fila', 'Este pedido não aceita mais nada agora. Mando quando ele terminar.', 'info');
      return mudar((s) => ({ juntando: s.juntando === m.vez ? 0 : s.juntando, ...(m.deu ? { fila: s.fila.filter((x) => x.id !== m.vez) } : {}) }));
    }
    // O relógio ou o botão chamou uma rotina: ela entra na conversa como se a pessoa tivesse pedido.
    case 'rotina': return mudar((s) => ({ falas: [...s.falas.slice(-MAX_NA_TELA), { id: `${m.id}v`, de: 'voce', texto: m.texto ?? `Rotina: ${m.nome}`, pronta: true }], parcial: '', passo: '' }));
    case 'fontes': return mudar((s) => {
      const todas = [...(s.fontes[m.id] ?? []), ...m.fontes];
      const fontes = { ...s.fontes, [m.id]: todas.filter((f, i) => todas.findIndex((x) => x.endereco === f.endereco) === i) };
      // Na conversa ao vivo, a fala dele tem outro id: os links entram como uma linha própria.
      return s.aoVivo && !s.falas.some((f) => f.id === m.id) ? { fontes, falas: [...s.falas.slice(-MAX_NA_TELA), { id: m.id, de: 'assistente', texto: 'O que eu achei:', pronta: true }] } : { fontes };
    });
    case 'fotos': return mudar((s) => {
      const fotos = { ...s.fotos, [m.id]: [...(s.fotos[m.id] ?? []), ...m.fotos].slice(-6) };
      return s.aoVivo && !s.falas.some((f) => f.id === m.id) ? { fotos, falas: [...s.falas.slice(-MAX_NA_TELA), { id: m.id, de: 'assistente', texto: 'Salvei:', pronta: true }] } : { fotos };
    });
    case 'opinioes': return mudar((s) => {
      const opinioes = { ...s.opinioes, [m.id]: m.opinioes };
      return s.aoVivo && !s.falas.some((f) => f.id === m.id) ? { opinioes, falas: [...s.falas.slice(-MAX_NA_TELA), { id: m.id, de: 'assistente', texto: 'O que cada uma respondeu:', pronta: true }] } : { opinioes };
    });
    // A lista chega antes de qualquer texto: a resposta nasce vazia, e ela aparece nela.
    case 'etapas': return mudar((s) => ({ etapas: { ...s.etapas, [m.id]: m.etapas }, ...(s.falas.some((f) => f.id === m.id) ? {} : { falas: [...s.falas.slice(-MAX_NA_TELA), { id: m.id, de: 'assistente' as const, texto: '', pronta: false }] }) }));
    case 'comparacao': return mudar((s) => ({ comparacoes: { ...s.comparacoes, [m.id]: m.comparacao } }));
    case 'fechamento': return mudar((s) => ({ fechamentos: { ...s.fechamentos, [m.id]: m.fechamento } }));
    case 'entregas': return mudar((s) => ({ entregas: { ...s.entregas, [m.id]: m.entregas } }));
    case 'previa': return mudar((s) => {
      const lista = s.paginas[m.id] ?? [];
      const paginas = m.id ? { paginas: { ...s.paginas, [m.id]: [...lista.filter((p) => p.id !== m.previa.id), m.previa].slice(-6) } } : {};
      if (s.previa?.id === m.previa.id) return { ...paginas, previa: m.previa };
      // Uma página recém-criada só abre sozinha com espaço ao lado, e nunca por cima do que a pessoa está fazendo.
      const cabe = !m.id || (s.janela === 'nenhuma' && !s.acompanhar && !s.atelie && !s.teleprompter && !document.hidden && matchMedia('(min-width: 1081px)').matches);
      return { ...paginas, ...(m.abrir && cabe ? { previa: m.previa, acompanhar: '' as const, atelie: '' as const, ...(m.id ? {} : { janela: 'nenhuma' as const }) } : {}) };
    });
    case 'previa_mudou': return mudar((s) => (s.previa?.id === m.previa ? { versaoDaPrevia: s.versaoDaPrevia + 1 } : {}));
    case 'previa_fim': return fecharPrevia();
    case 'miniapp_resposta': return mudar({ respostaDoMiniapp: m });
    case 'acompanhar': return mudar({ acompanhar: m.ver, ...(m.ver === 'estudar' ? { baralhoAberto: m.painel ?? '', estudo: null } : m.painel !== undefined ? { painelAberto: m.painel, painelQuando: m.quando ?? '' } : {}), atelie: '', previa: null, janela: 'nenhuma' });
    case 'estudo': { const { tipo: _, ...estudo } = m; return mudar({ estudo }); }
    case 'baralho': return mudar({ baralhoVisto: { id: m.id, cartoes: m.cartoes } });
    case 'painel': return mudar({ painelVisto: { id: m.id, painel: m.painel } });
    case 'atelie': return mudar((s) => (s.retrato ? { retrato: { ...s.retrato, atelie: m.atelie } } : {}));
    case 'live': return mudar((s) => (s.retrato ? { retrato: { ...s.retrato, live: m.live } } : {}));
    case 'abrir_atelie': return mudar({ atelie: m.ver, acompanhar: '', previa: null, janela: 'nenhuma' });
    case 'navegador_ao_vivo': return mudar({ navegadorAoVivo: m.estado });
    case 'navegador_quadro': return chegouQuadro(m.dados);
    case 'trecho': return mudar((s) => {
      const i = s.falas.findIndex((f) => f.id === m.id);
      if (i < 0) return { falas: [...s.falas, { id: m.id, de: 'assistente', texto: m.texto, pronta: false }] };
      return { falas: s.falas.map((f, k) => (k === i ? { ...f, texto: f.texto + m.texto } : f)) };
    });
    case 'resposta': return mudar((s) => {
      const f: Fala = { id: m.id, de: 'assistente', texto: m.texto, pronta: true, ...(m.erro ? { erro: true } : {}), ...(m.plano ? { plano: m.plano } : {}), ...(m.escolher ? { escolher: m.escolher } : {}), ...(m.por ? { por: m.por } : {}), ...(m.uso?.custoUsd ? { custo: m.uso.custoUsd } : {}) };
      return { falas: [...s.falas.filter((x) => x.id !== m.id), f], gasto: s.gasto + (m.uso?.custoUsd ?? 0), ...(m.erro ? { erroAte: Date.now() + 2500 } : {}) };
    });
    case 'calado': return mudar((s) => ({ falas: s.falas.filter((f) => f.id !== `${m.id}v` && f.id !== m.id) }));
    case 'confirmacao': return mudar(({ confirmacao: agora, esperando }) => {
      if (!agora) return { confirmacao: m.pedido };
      // O que a pessoa acabou de pedir passa na frente dos agentes e das outras conversas.
      return deTras(agora) && !deTras(m.pedido) ? { confirmacao: m.pedido, esperando: [agora, ...esperando] } : { esperando: [...esperando, m.pedido] };
    });
    case 'confirmacao_fim': return mudar(({ confirmacao: agora, esperando }) => {
      const resto = esperando.filter((p) => p.id !== m.id);
      return agora?.id === m.id ? { confirmacao: resto[0] ?? null, esperando: resto.slice(1) } : { esperando: resto };
    });
    case 'relatorio': return mudar((s) => ({
      falas: [...s.falas.slice(-MAX_NA_TELA), { id: m.id, de: 'assistente', texto: doAgente(m.nome, m.texto), pronta: true, ...(m.erro ? { erro: true } : {}), ...(m.uso?.custoUsd ? { custo: m.uso.custoUsd } : {}) }], gasto: s.gasto + (m.uso?.custoUsd ?? 0),
    }));
    case 'resumo_da_chamada': return mudar((s) => (s.resumoDaChamada?.id === m.id ? { resumoDaChamada: { ...s.resumoDaChamada, resposta: m.resposta } } : {}));
    case 'rapida': return mudar((s) => (s.rapida?.id !== m.id || s.rapida.fim ? {} : { rapida: { ...s.rapida, texto: m.fim ? m.texto : s.rapida.texto + m.texto, ...(m.fim ? { fim: true as const } : {}), ...(m.erro ? { erro: true as const } : {}), ...(m.por ? { por: m.por } : {}) }, gasto: s.gasto + (m.uso?.custoUsd ?? 0) }));
    // Com o Estúdio aberto, a própria tela já mostra o que ficou pronto e o que falhou.
    case 'aviso': return m.titulo === 'Estúdio' && ler().atelie === 'criar' ? undefined : recado(m.titulo, m.texto, m.tom);
    case 'modelos': return mudar((s) => ({ modelos: { ...s.modelos, [m.provedor]: { lista: m.modelos, ...(m.erro ? { erro: m.erro } : {}) } } }));
    case 'teste': return mudar((s) => ({ testes: { ...s.testes, [m.provedor]: { ok: m.ok, texto: m.texto } } }));
  }
}

/** O que o núcleo 3D mostra: junta o que o assistente faz com o que a voz faz. */
export function estadoVisual(s: Pick<Estado, 'ligado' | 'erroAte' | 'falando' | 'servidor' | 'escutando' | 'confirmacao'>): EstadoNucleo {
  if (s.ligado === 'caiu' || s.erroAte > Date.now()) return 'erro';
  if (s.falando) return 'falando';
  if (s.servidor !== 'dormindo') return s.servidor;
  return s.escutando ? 'ouvindo' : 'dormindo';
}
