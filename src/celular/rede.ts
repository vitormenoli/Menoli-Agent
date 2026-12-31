import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import { enderecoSeguro } from '../../nucleo/ferramentas/pc';
import type { Baixado } from '../../nucleo/pagina';
import { QUEM_PEDE } from '../../nucleo/pesquisa';
import { ErroDaPonte, type Ponte } from './ponte';

/** O lugar da chave no pedido. Quem troca pela chave de verdade é o aplicativo, e só no endereço para o qual a pessoa a guardou: a página nunca vê a chave. */
export const lugarDaChave = (id: string): string => `{{chave ${id}}}`;

export const deBase64 = (b: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

interface Cabeca { status: number; cabecalhos: Record<string, string> }
type Pedaco = { n: number; b?: string; fim?: true; erro?: string };

let numero = 0;

/** Uma `fetch` feita pelo aplicativo: sem cookie, sem as travas de página e com a chave posta do lado de lá. Nunca segue desvio sozinha. `esperaMs`: desiste cedo de quem não atende. */
export function fetchDoAparelho(ponte: Ponte, publico = false, esperaMs = 0): typeof fetch {
  return async (entrada, init = {}) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const sinal = init.signal ?? undefined;
    sinal?.throwIfAborted();
    if (init.body != null && typeof init.body !== 'string') throw new TypeError('Só texto pode ir no pedido.');
    const n = ++numero;
    let fluxo!: ReadableStreamDefaultController<Uint8Array>;
    let acabou = false;
    let recusar: (e: unknown) => void = () => undefined;
    const largar = () => { acabou = true; parar(); sinal?.removeEventListener('abort', cortar); };
    const corpo = new ReadableStream<Uint8Array>({
      start: (c) => { fluxo = c; },
      cancel: () => { if (!acabou) { largar(); void ponte.pedir('parar_busca', { n }).catch(() => undefined); } },
    });
    const parar = ponte.em<Pedaco>('rede', (p) => {
      if (p.n !== n || acabou) return;
      if (p.b) fluxo.enqueue(deBase64(p.b));
      if (p.erro) { largar(); fluxo.error(new TypeError(p.erro)); } else if (p.fim) { largar(); fluxo.close(); }
    });
    const cortar = () => {
      if (acabou) return;
      largar();
      void ponte.pedir('parar_busca', { n }).catch(() => undefined);
      fluxo.error(sinal!.reason);
      recusar(sinal!.reason);
    };
    sinal?.addEventListener('abort', cortar, { once: true });
    const cabecalhos: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => { cabecalhos[k] = v; });
    let r: Cabeca;
    try {
      r = await Promise.race([
        ponte.pedir<Cabeca>('buscar', { n, url, metodo: init.method ?? 'GET', cabecalhos, ...(init.body != null ? { corpo: init.body } : {}), ...(publico ? { publico: true } : {}), ...(esperaMs ? { espera: esperaMs } : {}) }),
        new Promise<never>((_, nao) => { recusar = nao; }),
      ]);
    } catch (e) {
      if (!acabou) largar();
      throw e instanceof ErroDaPonte ? Object.assign(new TypeError('A rede falhou.'), { motivo: e.motivo }) : e;
    }
    const desvio = r.status >= 300 && r.status < 400;
    if (desvio && init.redirect !== 'manual') { await corpo.cancel(); throw new TypeError('O endereço mandou para outro lugar.'); }
    const vazio = [101, 204, 205, 304].includes(r.status);
    if (vazio) await corpo.cancel();
    return new Response(vazio ? null : corpo, { status: r.status, headers: r.cabecalhos });
  };
}

const MAXIMO = 2 * 1024 * 1024;
const FECHADO = 'Esse endereço fica em uma rede particular, então eu não abro.';

/** Um GET sem cookie e sem nada da pessoa. Quem resolve o nome e recusa endereço da rede de casa é o aplicativo, em cada desvio. */
export async function baixarPagina(ponte: Ponte, url: string, sinal: AbortSignal): Promise<Baixado> {
  const buscar = fetchDoAparelho(ponte, true);
  const corte = AbortSignal.any([sinal, AbortSignal.timeout(12_000)]);
  let atual = url;
  try {
    for (let i = 0; i < 6; i++) {
      const u = enderecoSeguro(atual);
      if (!u) throw new ErroFerramenta('Esse endereço não parece válido.');
      if (u.port) throw new ErroFerramenta('Eu só abro páginas nas portas comuns da internet.');
      if (/(?:^|\.)(?:localhost|local|internal|lan|home|intranet)\.?$/i.test(u.hostname)) throw new ErroFerramenta(FECHADO);
      u.hash = '';
      const r = await buscar(u.href, { signal: corte, redirect: 'manual', headers: { 'user-agent': QUEM_PEDE, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.6' } });
      const tipo = (r.headers.get('content-type') ?? '').toLowerCase();
      const recusa = (texto: string) => { void r.body?.cancel(); return new ErroFerramenta(texto); };
      const para = r.headers.get('location');
      if ([301, 302, 303, 307, 308].includes(r.status) && para) { void r.body?.cancel(); atual = new URL(para, u).href; continue; }
      if (r.status !== 200) throw recusa(r.status === 401 || r.status === 403 || r.status === 429 ? 'Esse site não deixou eu ler a página.' : r.status === 404 || r.status === 410 ? 'Essa página não existe mais.' : `O site respondeu com o erro ${r.status}.`);
      if (tipo && !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/.test(tipo)) throw recusa('Esse endereço não é uma página de texto, então não baixei.');
      const partes: Uint8Array[] = [];
      let total = 0;
      const leitor = r.body!.getReader();
      while (total < MAXIMO) {
        const { done, value } = await leitor.read();
        if (done) break;
        partes.push(value);
        total += value.length;
      }
      if (total >= MAXIMO) void leitor.cancel();
      const dados = new Uint8Array(Math.min(total, MAXIMO));
      let onde = 0;
      for (const p of partes) { dados.set(p.subarray(0, dados.length - onde), onde); onde += p.length; if (onde >= dados.length) break; }
      return { endereco: u.href, tipo, dados, cortado: total >= MAXIMO };
    }
    throw new ErroFerramenta('Esse endereço fica mandando de uma página para outra.');
  } catch (e) {
    if (e instanceof ErroFerramenta) throw e;
    if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
    throw new ErroFerramenta(corte.aborted ? 'O site demorou demais para responder.' : (e as { motivo?: string }).motivo === 'rede_particular' ? FECHADO : 'Não consegui abrir essa página.');
  }
}
