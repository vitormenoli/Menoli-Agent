/**
 * A conversa entre a página e o aplicativo do celular. A página pede uma função pelo nome e espera a resposta;
 * o aplicativo também avisa sozinho quando algo acontece. No Android é um canal só desta página, que nenhum outro site recebe;
 * no iPhone é o canal do próprio WebKit.
 */
export interface Ponte {
  pedir<T = null>(f: string, a?: Record<string, unknown>): Promise<T>;
  /** Devolve como parar de ouvir. */
  em<T = unknown>(ev: string, fn: (d: T) => void): () => void;
}

/** A função existe e respondeu que não. `motivo` é o código dela, como "mudou" ou "sem_permissao". */
export class ErroDaPonte extends Error { constructor(readonly motivo: string) { super(motivo); this.name = 'ErroDaPonte'; } }

type Resposta = { id: number; ok: true; r?: unknown } | { id: number; ok: false; erro?: string } | { ev: string; d?: unknown };

/** O miolo, igual nos dois sistemas: numera os pedidos e junta cada resposta ao seu. */
export class Canal implements Ponte {
  private proximo = 0;
  private readonly esperando = new Map<number, { ok(r: unknown): void; falha(e: Error): void }>();
  private readonly ouvintes = new Map<string, Set<(d: never) => void>>();

  constructor(private readonly mandar: (texto: string) => void) {}

  pedir<T = null>(f: string, a: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.proximo;
    return new Promise<T>((ok, falha) => {
      this.esperando.set(id, { ok: ok as (r: unknown) => void, falha });
      try { this.mandar(JSON.stringify({ id, f, a })); } catch (e) { this.esperando.delete(id); falha(e instanceof Error ? e : new ErroDaPonte('ponte')); }
    });
  }

  em<T = unknown>(ev: string, fn: (d: T) => void): () => void {
    const lista = this.ouvintes.get(ev) ?? new Set();
    this.ouvintes.set(ev, lista);
    lista.add(fn as (d: never) => void);
    return () => void lista.delete(fn as (d: never) => void);
  }

  receber(texto: string): void {
    const m = JSON.parse(texto) as Resposta;
    if ('ev' in m) { this.ouvintes.get(m.ev)?.forEach((fn) => fn(m.d as never)); return; }
    const quem = this.esperando.get(m.id);
    this.esperando.delete(m.id);
    if (m.ok) quem?.ok(m.r ?? null); else quem?.falha(new ErroDaPonte(m.erro ?? 'falhou'));
  }
}

interface DoWebKit { messageHandlers?: { menoli?: { postMessage(m: string): void } } }
declare global { interface Window { webkit?: DoWebKit; menoliRecebe?: (texto: string) => void } }

/** Espera o aplicativo entregar o canal. Em um navegador comum ele nunca chega, e a página diz isso. */
export function abrirPonte(prazoMs = 8000): Promise<Ponte> {
  const ios = window.webkit?.messageHandlers?.menoli;
  if (ios) {
    const canal = new Canal((t) => ios.postMessage(t));
    window.menoliRecebe = (t) => canal.receber(t);
    return Promise.resolve(canal);
  }
  return new Promise((ok, falha) => {
    const prazo = setTimeout(() => { removeEventListener('message', chegou); falha(new Error('Esta página só funciona dentro do aplicativo do Menoli.')); }, prazoMs);
    const chegou = (e: MessageEvent) => {
      // Só o aplicativo consegue mandar uma mensagem sem origem e sem janela.
      const [porta] = e.ports;
      if (e.data !== 'menoli-ponte' || e.origin !== '' || e.source !== null || !porta) return;
      clearTimeout(prazo);
      removeEventListener('message', chegou);
      const canal = new Canal((t) => porta.postMessage(t));
      porta.onmessage = (m) => canal.receber(String(m.data));
      ok(canal);
    };
    addEventListener('message', chegou);
  });
}
