import { cortarFrase } from './mini';
import type { DoServidor } from './protocolo';

/** `calado`: ele já vai dizer isso em voz alta, e o som do sistema atrapalharia. */
export interface AvisoDoSistema { tipo: 'resposta' | 'cartao' | 'lembrete'; id: string; titulo: string; texto: string; calado: boolean }
export type ParaAvisar = { avisar: AvisoDoSistema } | { fechar: string };

/** Mais rápido que isto, a pessoa ainda está olhando. */
const DEMOROU = 10_000;
const MAX_TEXTO = 180;

/** Olha o que vai para a tela e separa o que a pessoa precisa saber mesmo sem a janela à vista. */
export class Avisos {
  private desde = 0;
  private rotina = '';
  private n = 0;

  ver(m: DoServidor, { nome, voz }: { nome: string; voz: { falar: string } }, agora: number): ParaAvisar | null {
    const calado = voz.falar !== 'desligado';
    if (m.tipo === 'estado') { if (m.estado === 'dormindo') this.desde = 0; else this.desde ||= agora; return null; }
    // Uma rotina roda na hora marcada, com a pessoa em outro lugar.
    if (m.tipo === 'rotina') { this.rotina = m.id; return null; }
    if (m.tipo === 'confirmacao') return { avisar: { tipo: 'cartao', id: m.pedido.id, titulo: m.pedido.escolha ? `${nome} tem uma pergunta` : `${m.pedido.agente ?? nome} precisa do seu sim`, texto: cortarFrase(`${m.pedido.conversa ? `${m.pedido.conversa}: ` : ''}${m.pedido.titulo}${m.pedido.escolha ? '?' : ''}`, MAX_TEXTO), calado: false } };
    if (m.tipo === 'confirmacao_fim') return { fechar: m.id };
    if (m.tipo === 'aviso') return m.falar || m.urgente ? { avisar: { tipo: 'lembrete', id: `a${++this.n}`, titulo: m.titulo, texto: cortarFrase(m.texto, MAX_TEXTO), calado: calado && m.falar } } : null;
    if (m.tipo !== 'resposta') return null;
    const rotina = this.rotina === m.id;
    if (rotina) this.rotina = '';
    if (!rotina && (!this.desde || agora - this.desde < DEMOROU)) return null;
    return { avisar: { tipo: 'resposta', id: m.id, titulo: m.erro ? `${nome} não conseguiu terminar` : `${nome} terminou`, texto: cortarFrase(m.fala?.trim() || m.texto, MAX_TEXTO), calado } };
  }
}

/** O mesmo aviso, sem nada que apareça em um vídeo. */
export const semTexto = (a: AvisoDoSistema): AvisoDoSistema => ({ ...a, titulo: a.tipo === 'lembrete' ? 'Aviso do Menoli' : a.titulo, texto: 'Clique para abrir.' });

/** Confere o que veio do servidor antes de mostrar. */
export function lerAviso(m: unknown): ParaAvisar | null {
  const o = Object(m) as Record<string, unknown>;
  if (typeof o.fechar === 'string') return { fechar: o.fechar };
  const a = Object(o.avisar) as Record<string, unknown>;
  if (typeof a.id !== 'string' || typeof a.titulo !== 'string' || typeof a.texto !== 'string' || (a.tipo !== 'resposta' && a.tipo !== 'cartao' && a.tipo !== 'lembrete')) return null;
  return { avisar: { tipo: a.tipo, id: a.id, titulo: a.titulo, texto: a.texto, calado: a.calado === true } };
}
