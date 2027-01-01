import type { EstadoNucleo } from './tipos';

/** A barra rápida: um campo de texto que abre por cima de qualquer programa. Ela não tem o token nem fala com o servidor: quem pede é a janela grande. */
export interface EstadoDaBarra {
  nome: string;
  tema: string;
  cor: string;
  forma: string;
  pecas: string;
  estado: EstadoNucleo;
  /** Há conexão com o programa. */
  ligado: boolean;
  /** O último pedido feito por aqui. Vazio quando não há nenhum: a conversa de antes nunca aparece na barra. */
  pergunta: string;
  resposta: string;
  /** O que ele está fazendo agora. */
  passo: string;
  /** `fila`: espera o pedido que já estava andando. */
  etapa: 'livre' | 'fila' | 'fazendo' | 'pronta' | 'erro';
  /** Algo que só existe na janela grande: um cartão esperando a resposta, ou uma janela que o pedido abriu. */
  chama: '' | 'cartao' | 'janela';
}
export const BARRA_VAZIA: EstadoDaBarra = { nome: 'Menoli', tema: 'verde', cor: '#77dd77', forma: 'esfera', pecas: '', estado: 'dormindo', ligado: false, pergunta: '', resposta: '', passo: '', etapa: 'livre', chama: '' };

export const MAX_NA_BARRA = 4000;
const MAX_RESPOSTA = 60_000;
const ESTADOS: readonly EstadoNucleo[] = ['dormindo', 'ouvindo', 'pensando', 'trabalhando', 'falando', 'erro'];

/** Confere o que veio da página antes de guardar no aplicativo e mandar para a barra. */
export function lerEstadoDaBarra(m: unknown): EstadoDaBarra {
  const o = Object(m) as Record<string, unknown>;
  const texto = (v: unknown, max: number, reserva = ''): string => (typeof v === 'string' ? v.slice(0, max) : reserva);
  const certo = (v: unknown, r: RegExp, reserva: string): string => (typeof v === 'string' && r.test(v) ? v : reserva);
  const um = <T extends string>(v: unknown, lista: readonly T[], reserva: T): T => lista.find((x) => x === v) ?? reserva;
  return {
    nome: texto(o.nome, 40).trim() || BARRA_VAZIA.nome,
    tema: certo(o.tema, /^[a-z]{1,20}$/, BARRA_VAZIA.tema), cor: certo(o.cor, /^#[\da-f]{6}$/i, BARRA_VAZIA.cor), forma: certo(o.forma, /^[a-z0-9-]{1,40}$/, BARRA_VAZIA.forma),
    pecas: typeof o.pecas === 'string' && o.pecas.length <= 20_000 ? o.pecas : '',
    estado: um(o.estado, ESTADOS, 'dormindo'), ligado: o.ligado === true,
    pergunta: texto(o.pergunta, MAX_NA_BARRA), resposta: texto(o.resposta, MAX_RESPOSTA), passo: texto(o.passo, 200),
    etapa: um(o.etapa, ['livre', 'fila', 'fazendo', 'pronta', 'erro'], 'livre'), chama: um(o.chama, ['', 'cartao', 'janela'], ''),
  };
}

/** O que a barra pode pedir ao aplicativo. */
export type PedidoDaBarra = { tipo: 'pedir'; texto: string } | { tipo: 'parar' } | { tipo: 'fechar' } | { tipo: 'conversa' } | { tipo: 'altura'; px: number };
export function lerPedidoDaBarra(m: unknown): PedidoDaBarra | null {
  const o = Object(m) as Record<string, unknown>;
  if (o.tipo === 'pedir') { const texto = typeof o.texto === 'string' ? o.texto.trim().slice(0, MAX_NA_BARRA) : ''; return texto ? { tipo: 'pedir', texto } : null; }
  if (o.tipo === 'altura') return typeof o.px === 'number' && Number.isFinite(o.px) ? { tipo: 'altura', px: o.px } : null;
  return o.tipo === 'parar' || o.tipo === 'fechar' || o.tipo === 'conversa' ? { tipo: o.tipo } : null;
}

interface Area { x: number; y: number; width: number; height: number }
export const LARGURA_DA_BARRA = 680;
const MENOR = 80;
/** No alto do monitor em que o mouse está. Ela cresce para baixo com a resposta e nunca sai da tela. */
export function lugarDaBarra(area: Area, px: number): Area {
  const width = Math.min(LARGURA_DA_BARRA, area.width);
  const acima = Math.round(area.height * 0.2);
  const height = Math.round(Math.min(Math.max(MENOR, px), Math.min(720, area.height - acima)));
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + acima, width, height };
}

interface FalaDaTela { id: string; de: 'voce' | 'assistente'; texto: string; erro?: boolean }
/** Da conversa inteira, só a pergunta feita na barra e o que veio depois dela. */
export function trocaDaBarra(falas: readonly FalaDaTela[], antes: ReadonlySet<string>, pergunta: string): { achou: boolean; resposta: string; erro: boolean } {
  const onde = falas.findIndex((f) => f.de === 'voce' && !antes.has(f.id) && f.texto === pergunta);
  if (onde < 0) return { achou: false, resposta: '', erro: false };
  const fim = falas.findIndex((f, i) => i > onde && f.de === 'voce');
  const respostas = falas.slice(onde + 1, fim < 0 ? undefined : fim).filter((f) => f.texto);
  return { achou: true, resposta: respostas.map((f) => f.texto).join('\n\n'), erro: respostas.at(-1)?.erro === true };
}
