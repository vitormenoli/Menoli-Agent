import type { Edicao } from '../nucleo/edicao';
import { MAX_OUVIR, MAX_SOM_BYTES, momentos, pedaco, POR_FOLHA, relogio, type Trecho, type Visto } from '../nucleo/midia';
import { useEstado } from './estado';
import { ErroMidia, jpeg, LADO, paraBase64, tela } from './imagem';
import { aoReceber } from './ligacao';
import type { DoFilme } from './filme';
import type { DaFilmagem } from './filmar';
import type { DaMistura } from './misturar';
import type { DaConversao, PedidoDeConverter } from './converter';
import type { DaEscuta, PedidoDeEscuta } from './escutar';
import type { DoRecorte, PedidoDeRecorte } from './recortar';
import type { DaOficina } from './oficina';

/** O que a página tirou de um arquivo, pronto para ir ao servidor. */
export type VistoCru = Omit<Visto, 'imagens'> & { imagens: string[] };

const TAXA = 16_000;
const PEDACO_S = 30;

const esperar = (alvo: EventTarget, certo: string, sinal: AbortSignal, ms: number): Promise<void> => new Promise((ok, falha) => {
  const fim = (e?: Error) => { clearTimeout(relogio); alvo.removeEventListener(certo, foi); alvo.removeEventListener('error', erro); sinal.removeEventListener('abort', cortou); if (e) falha(e); else ok(); };
  const foi = () => fim();
  const erro = () => fim(new ErroMidia('Não consegui abrir esse arquivo. Pode ser um formato que o navegador não conhece: converta para MP4 e tente de novo.'));
  const cortou = () => fim(new DOMException('Cancelado', 'AbortError'));
  const relogio = setTimeout(() => fim(new ErroMidia('Esse arquivo demorou demais para abrir.')), ms);
  alvo.addEventListener(certo, foi);
  alvo.addEventListener('error', erro);
  sinal.addEventListener('abort', cortou);
  if (sinal.aborted) cortou();
});

async function irPara(v: HTMLVideoElement, s: number, sinal: AbortSignal): Promise<void> {
  const chegou = esperar(v, 'seeked', sinal, 20_000);
  v.currentTime = s;
  await chegou;
}

/** Quatro momentos por folha, cada um com o tempo no canto. */
async function folhas(v: HTMLVideoElement, tempos: number[], sinal: AbortSignal, aoAndar: (f: number) => void): Promise<string[]> {
  const deitado = v.videoWidth >= v.videoHeight;
  const colunas = deitado ? 2 : 4;
  const linhas = POR_FOLHA / colunas;
  const escala = Math.min(1, (LADO / colunas) / v.videoWidth, LADO / linhas / v.videoHeight);
  const [l, a] = [Math.round(v.videoWidth * escala), Math.round(v.videoHeight * escala)];
  const prontas: string[] = [];
  for (let f = 0; f < tempos.length; f += POR_FOLHA) {
    const { t, c } = tela(l * colunas, a * linhas);
    c.fillStyle = '#000';
    c.fillRect(0, 0, t.width, t.height);
    for (const [i, s] of tempos.slice(f, f + POR_FOLHA).entries()) {
      await irPara(v, s, sinal);
      const [x, y] = [(i % colunas) * l, Math.floor(i / colunas) * a];
      c.drawImage(v, x, y, l, a);
      const letra = Math.max(16, Math.round(l / 24));
      c.font = `600 ${letra}px sans-serif`;
      const texto = relogio(s);
      c.fillStyle = '#000c';
      c.fillRect(x, y, c.measureText(texto).width + letra, letra * 1.6);
      c.fillStyle = '#fff';
      c.fillText(texto, x + letra / 2, y + letra * 1.15);
      aoAndar((f + i + 1) / tempos.length);
    }
    prontas.push(await paraBase64(await jpeg(t, 0.8)));
  }
  return prontas;
}

/** Som do pedaço em 16 kHz, um canal só. Nulo quando não tem som, ou não dá para abrir. */
async function somDe(fonte: string | Blob, de: number, ate: number, sinal: AbortSignal): Promise<Int16Array | null> {
  const cru = typeof fonte === 'string' ? await (await fetch(fonte, { signal: sinal })).arrayBuffer() : await fonte.arrayBuffer();
  const som = await new OfflineAudioContext(1, 1, TAXA).decodeAudioData(cru).catch(() => null);
  if (!som?.length) return null;
  const inicio = Math.floor(de * TAXA);
  const n = Math.max(0, Math.min(som.length, Math.ceil(ate * TAXA)) - inicio);
  const canais = Array.from({ length: som.numberOfChannels }, (_, i) => som.getChannelData(i));
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) { let x = 0; for (const c of canais) x += c[inicio + i]!; pcm[i] = Math.max(-1, Math.min(1, x / canais.length)) * 0x7fff; }
  return pcm;
}

/** No lugar do token: ali não há servidor para quem mandar o som. */
export const NO_CELULAR = 'celular';
export interface OpcoesDeAssistir { token: string; bytes: number; inicio?: number; fim?: number; sinal: AbortSignal; aoAndar(texto: string): void }

async function transcrever(pcm: Int16Array, de: number, o: OpcoesDeAssistir): Promise<{ falas: Trecho[]; erro: string }> {
  const id = crypto.randomUUID();
  const falas: Trecho[] = [];
  const passo = PEDACO_S * TAXA;
  for (let i = 0; i < pcm.length; i += passo) {
    o.aoAndar(`Ouvindo ${relogio(de + i / TAXA)} de ${relogio(de + pcm.length / TAXA)}`);
    const r = await fetch(`/api/som/${id}${i + passo >= pcm.length ? '/fim' : ''}`, { method: 'POST', body: pcm.slice(i, i + passo), headers: { authorization: `Bearer ${o.token}` }, signal: o.sinal });
    const j = (await r.json().catch(() => ({}))) as { falas?: Trecho[]; erro?: string };
    if (!r.ok) return { falas, erro: j.erro ?? 'A escuta falhou.' };
    for (const f of j.falas ?? []) falas.push({ de: de + f.de, texto: f.texto });
  }
  return { falas, erro: '' };
}

/** Assiste a um vídeo ou ouve um áudio aqui mesmo, sem instalar nada: o navegador já sabe abrir. */
export async function assistir(fonte: string | Blob, o: OpcoesDeAssistir): Promise<VistoCru> {
  const v = document.createElement('video');
  const url = typeof fonte === 'string' ? fonte : URL.createObjectURL(fonte);
  try {
    v.muted = true;
    v.preload = 'auto';
    o.aoAndar('Abrindo o arquivo');
    const abriu = esperar(v, 'loadeddata', o.sinal, 30_000);
    v.src = url;
    await abriu;
    // Gravação feita no navegador vem sem duração: ir até o fim obriga ele a descobrir.
    if (!Number.isFinite(v.duration)) await irPara(v, 1e7, o.sinal);
    const duracao = Number.isFinite(v.duration) ? v.duration : v.currentTime;
    const { de, ate } = pedaco(duracao, o.inicio, o.fim);
    const imagens = v.videoWidth ? await folhas(v, momentos(de, ate), o.sinal, (f) => o.aoAndar(`Vendo o vídeo, ${Math.round(f * 100)}%`)) : [];
    const visto: VistoCru = { duracao, largura: v.videoWidth, altura: v.videoHeight, de, ate, imagens, falas: [], semSom: '' };
    if (o.bytes > MAX_SOM_BYTES) return { ...visto, semSom: `O arquivo passa de ${MAX_SOM_BYTES / 1024 / 1024} MB, que é o limite para eu ouvir.` };
    o.aoAndar('Preparando o som');
    if (__DEMO__ || o.token === NO_CELULAR) return { ...visto, semSom: `${__DEMO__ ? 'Na demonstração' : 'No celular'} eu só vejo, não ouço.` };
    const pcm = await somDe(fonte, de, Math.min(ate, de + MAX_OUVIR), o.sinal);
    if (!pcm) return { ...visto, semSom: 'Ele não tem som, ou o som está em um formato que eu não abro.' };
    const { falas, erro } = await transcrever(pcm, de, o);
    return { ...visto, falas, semSom: falas.length ? '' : erro };
  } finally {
    v.removeAttribute('src');
    v.load();
    if (typeof fonte !== 'string') URL.revokeObjectURL(url);
  }
}

/** Mexer em uma imagem grande pararia a tela, e com a tela ocupada o navegador ainda deixa o salvamento para depois. */
type Feita<T> = Exclude<T, { erro: string }>;
function la<T extends object>(oficina: Worker, pedido: unknown, sinal: AbortSignal, andou?: (feito: number) => void): Promise<Feita<T>> {
  return new Promise<Feita<T>>((ok, falha) => {
    oficina.onmessage = ({ data }: MessageEvent<T>) => { if ('feito' in data) andou?.(Number(data.feito)); else if ('erro' in data) falha(new ErroMidia(String(data.erro))); else ok(data as Feita<T>); };
    oficina.onerror = () => falha(new ErroMidia('Não consegui abrir esse arquivo.'));
    sinal.addEventListener('abort', () => falha(new DOMException('Cancelado', 'AbortError')), { once: true });
    oficina.postMessage(pedido);
  }).finally(() => oficina.terminate());
}
const naOficina = (arquivo: Blob, edicao: Edicao | undefined, regua: boolean, sinal: AbortSignal): Promise<Feita<DaOficina>> => la<DaOficina>(new Worker(new URL('./oficina.ts', import.meta.url), { type: 'module' }), { arquivo, edicao, regua }, sinal);
const noFilme = (arquivo: Blob, sinal: AbortSignal): Promise<Feita<DoFilme>> => la<DoFilme>(new Worker(new URL('./filme.ts', import.meta.url), { type: 'module' }), arquivo, sinal);

const naFilmagem = (arquivo: Blob, sinal: AbortSignal, andou: (feito: number) => void): Promise<Feita<DoFilme>> => la<DaFilmagem>(new Worker(new URL('./filmar.ts', import.meta.url), { type: 'module' }), arquivo, sinal, andou) as Promise<Feita<DoFilme>>;
const naMistura = (arquivo: Blob, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ pronta: Blob; duracao: number }> => la<DaMistura>(new Worker(new URL('./misturar.ts', import.meta.url), { type: 'module' }), arquivo, sinal, andou) as Promise<{ pronta: Blob; duracao: number }>;

const naEscuta = (p: PedidoDeEscuta, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ duracao: number; largura: number; altura: number; semSom: string }> => la<DaEscuta>(new Worker(new URL('./escutar.ts', import.meta.url), { type: 'module' }), p, sinal, andou) as Promise<{ duracao: number; largura: number; altura: number; semSom: string }>;
const noRecorte = (p: PedidoDeRecorte, sinal: AbortSignal, andou: (feito: number) => void): Promise<Feita<DoFilme>> => la<DoRecorte>(new Worker(new URL('./recortar.ts', import.meta.url), { type: 'module' }), p, sinal, andou) as Promise<Feita<DoFilme>>;

const noConversor = (p: PedidoDeConverter, sinal: AbortSignal, andou: (feito: number) => void): Promise<Feita<Exclude<DaConversao, { feito: number }>>> => la<DaConversao>(new Worker(new URL('./converter.ts', import.meta.url), { type: 'module' }), p, sinal, andou) as Promise<Feita<Exclude<DaConversao, { feito: number }>>>;

const daTela = (t: HTMLCanvasElement): Promise<Blob> => new Promise((ok, falha) => t.toBlob((b) => (b ? ok(b) : falha(new ErroMidia('Não consegui desenhar essa página.'))), 'image/jpeg', 0.82));

/** O servidor pede para esta janela abrir um arquivo do PC, por um endereço que só vale agora. */
export function atenderPedidos(token: string): void {
  const abertos = new Map<string, AbortController>();
  aoReceber((m) => {
    if (m.tipo === 'soltar_midia') return abertos.get(m.id)?.abort();
    if (m.tipo !== 'abrir_midia') return;
    const corte = new AbortController();
    abertos.set(m.id, corte);
    const onde = `/midia/${m.id}`;
    const baixar = async (): Promise<Blob> => (await fetch(onde, { signal: corte.signal })).blob();
    const devolver = async (pronta: Blob, grande: string): Promise<void> => {
      const foi = await fetch(`/api/imagem/${m.id}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: pronta, signal: corte.signal });
      if (!foi.ok) throw new ErroMidia(foi.status === 413 ? grande : 'O arquivo pronto não chegou inteiro. Tente de novo.');
      await foi.arrayBuffer();
    };
    /** Um PDF: desenhar algumas páginas para a IA, ler o que está escrito, ou mostrar todas para a pessoa arrumar. */
    const verPdf = async (andou: (feito: number) => void): Promise<VistoCru> => {
      const nada: VistoCru = { duracao: 0, largura: 0, altura: 0, de: 0, ate: 0, imagens: [], falas: [], semSom: '' }, { abrirPdf } = await import('./pdf'), pdf = await abrirPdf(new URL(onde, location.origin).href, m.bytes, corte.signal, m.texto !== undefined);
      try {
        if (m.texto) {
          const quais = m.texto.length ? m.texto : Array.from({ length: pdf.total }, (_, i) => i + 1), lidas: unknown[] = [];
          for (const [i, p] of quais.entries()) { try { lidas.push(await pdf.texto(p, corte.signal)); } catch { corte.signal.throwIfAborted(); lidas.push(null); } if (i % 5 === 0) andou(i / quais.length); }
          await devolver(new Blob([JSON.stringify(lidas)]), 'Esse PDF tem texto demais para uma vez só. Peça algumas páginas.');
          return { ...nada, paginas: { total: pdf.total, vistas: [] } };
        }
        if (!m.paginas) { const { arrumarPaginas } = await import('./tela/PaginasDoPdf'); andou(1); await arrumarPaginas({ id: m.id, nome: m.arrumar ?? '', pdf, sinal: corte.signal, viva: () => andou(1) }); return nada; }
        const { de, quantas, lado } = m.paginas, vistas: number[] = [], imagens: string[] = [];
        for (let p = de; p < de + quantas && p <= pdf.total; p++) {
          // Uma página que não abre não leva as outras junto.
          try { imagens.push(await paraBase64(await daTela(await pdf.desenhar(p, lado, corte.signal)))); vistas.push(p); } catch { corte.signal.throwIfAborted(); }
          andou(1);
        }
        return { ...nada, imagens, paginas: { total: pdf.total, vistas } };
      } finally { pdf.fechar(); }
    };
    const ver = async (): Promise<VistoCru> => {
      const andou = (feito: number): void => void fetch(`/api/midia/${m.id}/andou`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: String(feito), signal: corte.signal }).catch(() => undefined);
      if (m.paginas || m.texto || m.arrumar !== undefined) return verPdf(andou);
      if (m.misturar) {
        const { pronta, duracao } = await naMistura(await baixar(), corte.signal, andou);
        await devolver(pronta, 'O áudio ficou grande demais.');
        return { duracao, largura: 0, altura: 0, imagens: [], de: 0, ate: duracao, falas: [], semSom: '' };
      }
      const inteiro = new URL(onde, location.origin).href;
      if (m.escutar) return { ...await naEscuta({ onde: inteiro, som: new URL(`/api/som/${m.id}`, location.origin).href, token, inicio: m.inicio ?? 0, fim: m.fim ?? 0, soMedir: m.escutar === 'medir' }, corte.signal, andou), imagens: [], de: 0, ate: 0, falas: [] };
      if (m.converter) {
        const { mini, ...p } = await noConversor({ onde: inteiro, para: new URL(`/api/pedaco/${m.id}`, location.origin).href, token, bytes: m.bytes, ...(m.mais?.length ? { mais: m.mais } : {}), conversao: m.converter }, corte.signal, andou);
        return { ...p, imagens: mini ? [mini] : [], de: 0, ate: p.duracao, falas: [], semSom: '' };
      }
      if (m.emMp4 || m.filmar || m.recortar) {
        const { pronta, mini, ...p } = await (m.recortar ? noRecorte({ onde: inteiro, recorte: m.recortar }, corte.signal, andou) : m.filmar ? naFilmagem(await baixar(), corte.signal, andou) : noFilme(await baixar(), corte.signal));
        await devolver(pronta, 'O vídeo ficou grande demais.');
        return { ...p, imagens: [mini], de: 0, ate: p.duracao, falas: [], semSom: '' };
      }
      if (m.especie === 'video') return assistir(onde, { token, bytes: m.bytes, ...(m.inicio ? { inicio: m.inicio } : {}), ...(m.fim ? { fim: m.fim } : {}), sinal: corte.signal, aoAndar: (passo) => useEstado.setState({ passo }) });
      const { pronta, ...p } = await naOficina(await baixar(), m.editar, m.regua ?? false, corte.signal);
      if (pronta) await devolver(pronta, 'A imagem pronta ficou grande demais. Peça em JPG ou menor.');
      // A miniatura é só para a conversa: quem pediu para ver recebe uma imagem.
      return { ...p, imagens: pronta ? p.imagens : p.imagens.slice(0, 1), duracao: 0, de: 0, ate: 0, falas: [], semSom: '' };
    };
    void ver().catch((e: unknown) => ({ erro: e instanceof ErroMidia ? e.message : 'Não consegui abrir esse arquivo.' }))
      .then((r) => (corte.signal.aborted ? undefined : fetch(`/api/midia/${m.id}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(r) })))
      .catch(() => undefined).finally(() => abertos.delete(m.id));
  });
}
