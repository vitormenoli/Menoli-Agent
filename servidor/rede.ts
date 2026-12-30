import { lookup as resolverNome } from 'node:dns';
import { request as pedirHttp, type IncomingMessage } from 'node:http';
import { request as pedirHttps } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { enderecoSeguro } from '../nucleo/ferramentas/pc';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';

const MAXIMO = 2 * 1024 * 1024;
const PRAZO_MS = 10_000;
const MAX_DESVIOS = 5;
export const QUEM_PEDE = 'Menoli-Agent/0.4 (assistente pessoal de codigo aberto)';

const fechados = new BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
  // O endereço de serviço da nuvem da Microsoft parece público, mas não é.
  ['168.63.129.16', 32],
] as const) fechados.addSubnet(rede, bits, 'ipv4');
// Túneis carregam um endereço IPv4 dentro, que poderia ser o da rede de casa.
for (const [rede, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) fechados.addSubnet(rede, bits, 'ipv6');
const abertos6 = new BlockList();
abertos6.addSubnet('2000::', 3, 'ipv6');

/** Verdadeiro só para endereço da internet de verdade: nada deste PC, da rede de casa ou da nuvem onde ele rode. */
export function ipPublico(ip: string): boolean {
  const limpo = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const mapeado = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(limpo)?.[1];
  if (mapeado) return ipPublico(mapeado);
  const tipo = isIP(limpo);
  if (tipo === 4) return !fechados.check(limpo, 'ipv4');
  return tipo === 6 && abertos6.check(limpo, 'ipv6') && !fechados.check(limpo, 'ipv6');
}

const FECHADO = 'Esse endereço fica neste PC ou em uma rede particular, então eu não abro.';

export interface Baixado { endereco: string; tipo: string; dados: Buffer; cortado: boolean }
/** Trocados nos testes, para falar com um servidor daqui. */
export interface OpcoesDeRede { publico?: (ip: string) => boolean; resolver?: typeof resolverNome; porta?: (p: string) => boolean; prazoMs?: number }

/** Um GET sem cookie e sem nada da pessoa. O IP é conferido ao resolver o nome e de novo na conexão feita, em cada desvio. */
export async function baixar(url: string, sinal: AbortSignal, o: OpcoesDeRede = {}): Promise<Baixado> {
  const publico = o.publico ?? ipPublico;
  const portaOk = o.porta ?? ((p: string) => p === '');
  const corte = AbortSignal.any([sinal, AbortSignal.timeout(o.prazoMs ?? PRAZO_MS)]);
  const lookup: LookupFunction = (nome, opcoes, pronto) => {
    (o.resolver ?? resolverNome)(nome, { ...opcoes, all: true }, (e, lista) => {
      if (e) return pronto(e, '', 0);
      if (!lista.length || !lista.every((x) => publico(x.address))) return pronto(new ErroFerramenta(FECHADO) as NodeJS.ErrnoException, '', 0);
      if (opcoes.all) return pronto(null, lista);
      pronto(null, lista[0]!.address, lista[0]!.family);
    });
  };
  const pedir = (u: URL) => new Promise<IncomingMessage>((ok, falha) => {
    const req = (u.protocol === 'https:' ? pedirHttps : pedirHttp)(u, {
      method: 'GET', agent: false, lookup, signal: corte, maxHeaderSize: 32 * 1024,
      headers: { 'user-agent': QUEM_PEDE, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.6', 'accept-encoding': 'gzip, deflate, br' },
    });
    req.on('socket', (s) => s.once('connect', () => { if (!publico(s.remoteAddress ?? '')) req.destroy(new ErroFerramenta(FECHADO)); }));
    req.once('response', ok);
    req.on('error', falha);
    req.end();
  });

  let atual = url;
  try {
    for (let i = 0; i <= MAX_DESVIOS; i++) {
      const u = enderecoSeguro(atual);
      if (!u) throw new ErroFerramenta('Esse endereço não parece válido.');
      if (!portaOk(u.port)) throw new ErroFerramenta('Eu só abro páginas nas portas comuns da internet.');
      if (/(?:^|\.)(?:localhost|local|internal|lan|home|intranet)\.?$/i.test(u.hostname) || (isIP(u.hostname.replace(/^\[|\]$/g, '')) && !publico(u.hostname))) throw new ErroFerramenta(FECHADO);
      u.hash = '';
      const r = await pedir(u);
      r.on('error', () => undefined);
      const status = r.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && r.headers.location) {
        r.destroy();
        atual = new URL(r.headers.location, u).href;
        continue;
      }
      const tipo = String(r.headers['content-type'] ?? '').toLowerCase();
      if (status !== 200) { r.destroy(); throw new ErroFerramenta(status === 401 || status === 403 || status === 429 ? 'Esse site não deixou eu ler a página.' : status === 404 || status === 410 ? 'Essa página não existe mais.' : `O site respondeu com o erro ${status}.`); }
      if (tipo && !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/.test(tipo)) { r.destroy(); throw new ErroFerramenta('Esse endereço não é uma página de texto, então não baixei.'); }
      const forma = String(r.headers['content-encoding'] ?? '').toLowerCase();
      const abrir = forma === 'gzip' || forma === 'x-gzip' ? createGunzip() : forma === 'br' ? createBrotliDecompress() : forma === 'deflate' ? createInflate() : null;
      if (abrir) r.once('close', () => { if (!r.complete) abrir.destroy(new Error('cortado')); });
      const corpo = abrir ? r.pipe(abrir) : r;
      const partes: Buffer[] = [];
      let total = 0;
      for await (const p of corpo as AsyncIterable<Buffer>) {
        partes.push(p);
        total += p.length;
        if (total >= MAXIMO) break;
      }
      r.destroy();
      return { endereco: u.href, tipo, dados: Buffer.concat(partes).subarray(0, MAXIMO), cortado: total >= MAXIMO };
    }
    throw new ErroFerramenta('Esse endereço fica mandando de uma página para outra.');
  } catch (e) {
    if (e instanceof ErroFerramenta) throw e;
    if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
    throw new ErroFerramenta(corte.aborted ? 'O site demorou demais para responder.' : 'Não consegui abrir essa página.');
  }
}
