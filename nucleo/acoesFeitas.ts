import { acharSigilo } from './conferirSaida';
import { falarDia, lerDia } from './diario';
import type { Rastro } from './lembrancas';
import { tirarChaves } from './provedores/compativel';
import { normalizar } from './texto';
import type { Atividade } from './tipos';

/** Uma ação dele, do jeito que fica no disco. Sem o texto da conversa e sem o que estava dentro dos arquivos. */
export interface AcaoFeita {
  id: string;
  quando: string;
  ferramenta: string;
  titulo: string;
  resumo: string;
  origem: Atividade['origem'];
  resultado: Atividade['resultado'];
  /** Só olhou, não mudou nada. */
  consulta?: true;
  agente?: string;
  celular?: true;
  /** Os arquivos e pastas que nasceram, mudaram de lugar, mudaram ou foram para a Lixeira. */
  onde?: Array<Pick<Rastro, 'fez' | 'caminho' | 'de'>>;
  /** Quando foi desfeita. */
  voltou?: string;
}
export type FiltroDeAcoes = 'tudo' | 'mudancas' | 'consultas' | 'negadas' | 'erros' | 'desfeitas';
export interface PedidoDeAcoes { busca: string; filtro: FiltroDeAcoes; /** Dias no formato 2027-01-31, os dois contam. */ de?: string; ate?: string; /** Só as mais antigas que esta, para continuar a lista. */ antes?: string }
export interface PaginaDeAcoes { itens: AcaoFeita[]; mais: boolean }

/** Onde as ações ficam guardadas. */
export interface GuardaDeAcoes {
  anotar(a: AcaoFeita): void;
  desfez(id: string, quando: string): void;
  procurar(p: PedidoDeAcoes, maximo: number): Promise<PaginaDeAcoes>;
}

export const FILTROS: Record<FiltroDeAcoes, string> = { tudo: 'Tudo', mudancas: 'O que mudou algo', consultas: 'Só consultas', negadas: 'Não autorizadas', erros: 'Com erro', desfeitas: 'Desfeitas' };
export const PASSOS_POR_VEZ = 100;
const MAX_RESUMO = 200;
const MAX_ONDE = 20;

/** Uma linha, sem chave, cartão, CPF nem senha. */
export function limparResumo(texto: string): string {
  let t = tirarChaves(texto.slice(0, 2000).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim());
  for (const x of acharSigilo(t)) t = t.replaceAll(x.valor, `[${x.tipo === 'cartao' ? 'cartão' : x.tipo}]`);
  return t.length > MAX_RESUMO ? `${t.slice(0, MAX_RESUMO - 1)}…` : t;
}

/** O que as versões de antes guardavam, na forma de agora. Os arquivos mexidos não eram anotados. */
export const daAtividade = (a: Atividade): AcaoFeita => ({
  id: a.id, quando: a.quando, ferramenta: a.ferramenta, titulo: a.titulo, resumo: limparResumo(a.resumo), origem: a.origem, resultado: a.resultado === 'desfeita' ? 'ok' : a.resultado,
  ...(a.agente ? { agente: a.agente } : {}), ...(a.celular ? { celular: true as const } : {}), ...(a.dif ? { onde: [{ fez: a.dif.novo ? 'criou' as const : 'editou' as const, caminho: a.dif.caminho }] } : {}),
});

export const juntarOnde = (r: readonly Rastro[] | undefined): Pick<AcaoFeita, 'onde'> => (r?.length ? { onde: r.slice(0, MAX_ONDE).map(({ fez, caminho, de }) => ({ fez, caminho, ...(de ? { de } : {}) })) } : {});

const diaDe = (iso: string): string => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Quem pediu, para ler. */
export const quemPediu = (a: Pick<AcaoFeita, 'origem' | 'agente' | 'celular'>): string =>
  `${a.agente ? `Agente ${a.agente}` : a.origem === 'painel' ? 'Clique na tela' : a.origem === 'comando' ? 'Pedido direto' : 'IA, a seu pedido'}${a.celular ? ', pelo celular' : ''}`;
export const comoFoi = (a: Pick<AcaoFeita, 'resultado' | 'voltou'>): string => (a.voltou ? 'Desfeita' : { ok: 'Feita', negada: 'Não autorizada', erro: 'Com erro', desfeita: 'Desfeita' }[a.resultado]);

/** Cada palavra da busca precisa aparecer em algum lugar da ação. */
export function combina(a: AcaoFeita, p: PedidoDeAcoes): boolean {
  const dia = diaDe(a.quando);
  if ((p.de && dia < p.de) || (p.ate && dia > p.ate) || (p.antes && a.quando >= p.antes)) return false;
  const certo = { tudo: true, mudancas: a.resultado === 'ok' && !a.consulta && !a.voltou, consultas: a.consulta === true && a.resultado === 'ok', negadas: a.resultado === 'negada', erros: a.resultado === 'erro', desfeitas: a.voltou !== undefined }[p.filtro];
  if (!certo) return false;
  const palavras = normalizar(p.busca).split(/\s+/).filter(Boolean);
  if (!palavras.length) return true;
  const tudo = normalizar([a.titulo, a.resumo, quemPediu(a), ...(a.onde ?? []).flatMap((x) => [x.caminho, x.de ?? ''])].join(' '));
  return palavras.every((x) => tudo.includes(x));
}

/** Uma linha do arquivo. Nula quando está estragada: as outras continuam valendo. */
export function lerLinha(linha: string): AcaoFeita | { desfez: string; quando: string } | null {
  let j: unknown;
  try { j = JSON.parse(linha); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
  const quando = texto(o.quando, 40);
  if (Number.isNaN(Date.parse(quando))) return null;
  if (typeof o.desfez === 'string') return { desfez: o.desfez, quando };
  if (typeof o.id !== 'string' || typeof o.titulo !== 'string') return null;
  const onde = Array.isArray(o.onde) ? o.onde.filter((x): x is { fez: Rastro['fez']; caminho: string; de?: string } => !!x && typeof x === 'object' && typeof (x as Rastro).caminho === 'string' && ['criou', 'moveu', 'editou', 'apagou'].includes((x as Rastro).fez)).slice(0, MAX_ONDE) : [];
  return {
    id: o.id, quando, ferramenta: texto(o.ferramenta, 80), titulo: texto(o.titulo, 120), resumo: texto(o.resumo, MAX_RESUMO),
    origem: o.origem === 'painel' || o.origem === 'comando' ? o.origem : 'ia', resultado: o.resultado === 'negada' || o.resultado === 'erro' ? o.resultado : 'ok',
    ...(o.consulta === true ? { consulta: true as const } : {}), ...(typeof o.agente === 'string' ? { agente: texto(o.agente, 80) } : {}), ...(o.celular === true ? { celular: true as const } : {}),
    ...(onde.length ? { onde: onde.map((x) => ({ fez: x.fez, caminho: x.caminho, ...(typeof x.de === 'string' ? { de: x.de } : {}) })) } : {}),
  };
}

const FEZ: Record<Rastro['fez'], string> = { criou: 'Criou', moveu: 'Moveu', editou: 'Mudou', apagou: 'Mandou para a Lixeira' };
export const falarOnde = (x: NonNullable<AcaoFeita['onde']>[number]): string => `${FEZ[x.fez]} ${x.caminho}${x.de ? `, que estava em ${x.de}` : ''}`;

/** Uma planilha que o Excel em português abre direto. O apóstrofo impede que um texto vire fórmula. */
export function paraPlanilha(itens: readonly AcaoFeita[]): string {
  const celula = (v: string): string => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const linhas = itens.map((a) => [new Date(a.quando).toLocaleString('pt-BR'), a.titulo, a.resumo, quemPediu(a), comoFoi(a), (a.onde ?? []).map(falarOnde).join(' | ')]);
  return `\uFEFF${[['Quando', 'Ação', 'Resumo', 'Quem pediu', 'Como ficou', 'Arquivos'], ...linhas].map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`;
}

const DIA = '(hoje|ontem|anteontem|(?:na |no )?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira| feira)?(?: passada| passado)?|(?:no )?dia \\d{1,2}\\/\\d{1,2})';
const O_QUE_VOCE_FEZ = new RegExp(`^(?:me )?(?:diz |diga |conta |conte |mostra |mostre |fala |fale )?(?:pra mim |para mim )?(?:o que|oq|tudo (?:o )?que|quais coisas|que acoes) (?:que )?(?:voce|vc|tu|o menoli) (?:ja )?(?:fez|mexeu|mudou)(?: no (?:meu )?(?:pc|computador))?(?: ${DIA})?$`);
const ABRE = /^(?:abre|abra|mostra|mostre|ver|quero ver) (?:o |a )?(?:seu |sua )?(?:historico|registro|lista) (?:completo |completa )?(?:de|das|do que voce|com as) (?:suas |tuas )?(?:acoes|fez)(?: suas)?$/;

/** "O que você fez ontem?", "abre o histórico de ações". */
export function interpretarAcoesFeitas(n: string): { acao: string; args: Record<string, string> } | null {
  if (ABRE.test(n)) return { acao: 'ver_acoes', args: { abrir: 'sim' } };
  const m = O_QUE_VOCE_FEZ.exec(n);
  return m ? { acao: 'ver_acoes', args: m[1] ? { dia: m[1].replace(/^(?:na|no) /, '').replace(/^dia /, '') } : {} } : null;
}

/** O resumo de um dia, para falar e para ler. */
export function contarAcoes(itens: readonly AcaoFeita[], mais: boolean, quando: string): string {
  if (!itens.length) return `Não fiz nada ${quando}.`;
  const n = itens.length, nao = itens.filter((a) => a.resultado === 'negada').length, erro = itens.filter((a) => a.resultado === 'erro').length, voltou = itens.filter((a) => a.voltou).length;
  const extras = [nao && `${nao} você não autorizou`, erro && `${erro} ${erro === 1 ? 'deu' : 'deram'} erro`, voltou && `${voltou} ${voltou === 1 ? 'foi desfeita' : 'foram desfeitas'}`].filter(Boolean);
  return `${mais ? `Mais de ${n}` : n} ${n === 1 && !mais ? 'ação' : 'ações'} ${quando}${extras.length ? `: ${extras.join(', ')}` : ''}.`;
}
export const diaPedido = (texto: string, agora: Date): { dia: string; falado: string } | null => { const d = lerDia(texto, agora); return d && { dia: diaDe(d.toISOString()), falado: falarDia(d, agora) }; };
