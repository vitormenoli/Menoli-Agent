import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { Baixado } from '../nucleo/pagina';
import type { PaginaAberta } from '../nucleo/paginaEscondida';

const PRAZO_MS = 12_000;
/** Cada uma é um navegador inteiro na memória. */
const JUNTAS = 3;

interface Opcoes { mandar(m: unknown): void; proibidos?(): string[]; prazoMs?: number }

/** Pede ao aplicativo que abra uma página escondida, com JavaScript, e devolva o que ficou nela. */
export class PaginasDoAplicativo {
  private n = 0;
  private abertas = 0;
  private readonly fila: Array<() => void> = [];
  private readonly esperando = new Map<number, (r: PaginaAberta | null) => void>();

  constructor(private readonly o: Opcoes) {}

  receber(m: unknown): void {
    const x = Object(m) as { n?: unknown; r?: unknown }, r = Object(x.r) as Partial<PaginaAberta>;
    this.esperando.get(Number(x.n))?.(typeof r.html === 'string' && typeof r.endereco === 'string' ? { html: r.html, endereco: r.endereco, status: Number(r.status) || 0 } : null);
  }

  /** O HTML depois do JavaScript. Um site que não deixa ser lido fica sem ser lido. */
  async abrir(url: string, sinal: AbortSignal): Promise<Baixado> {
    while (this.abertas >= JUNTAS) await new Promise<void>((ok) => { this.fila.push(ok); });
    if (sinal.aborted) { this.fila.shift()?.(); throw new ErroFerramenta('Cancelado.'); }
    this.abertas++;
    const n = ++this.n, ms = this.o.prazoMs ?? PRAZO_MS;
    try {
      const r = await new Promise<PaginaAberta | null>((ok) => {
        const fim = (x: PaginaAberta | null): void => { clearTimeout(relogio); sinal.removeEventListener('abort', parar); this.esperando.delete(n); ok(x); };
        const parar = (): void => { this.o.mandar({ n, parar: true }); fim(null); }, relogio = setTimeout(parar, ms + 5000);
        this.esperando.set(n, fim);
        sinal.addEventListener('abort', parar, { once: true });
        this.o.mandar({ n, url, ms, proibidos: this.o.proibidos?.() ?? [] });
      });
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      if (!r) throw new ErroFerramenta('Não consegui abrir essa página.');
      if (r.status === 401 || r.status === 403 || r.status === 429 || r.status === 503) throw new ErroFerramenta('Esse site não deixou eu ler a página.');
      if (r.status >= 400) throw new ErroFerramenta(r.status === 404 || r.status === 410 ? 'Essa página não existe mais.' : `O site respondeu com o erro ${r.status}.`);
      return { endereco: r.endereco, tipo: 'text/html; charset=utf-8', dados: new TextEncoder().encode(r.html), cortado: false };
    } finally { this.abertas--; this.fila.shift()?.(); }
  }
}
