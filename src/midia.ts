import { MAX_IMAGEM } from '../nucleo/anexos';
import { MAX_OUVIR, MAX_SOM_BYTES, momentos, pedaco, POR_FOLHA, relogio, type Trecho, type Visto } from '../nucleo/midia';
import { useEstado } from './estado';
import { aoReceber } from './ligacao';

/** Erro que já vem escrito para a pessoa. */
export class ErroMidia extends Error {}

/** O que a página tirou de um arquivo, pronto para ir ao servidor. */
export type VistoCru = Omit<Visto, 'imagens'> & { imagens: string[] };

const LADO = 1920;
const TAXA = 16_000;
const PEDACO_S = 30;

export const paraBase64 = async (b: Blob): Promise<string> => {
  const url = await new Promise<string>((ok, falha) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.onerror = () => falha(l.error); l.readAsDataURL(b); });
  return url.slice(url.indexOf(',') + 1);
};

const jpeg = (t: HTMLCanvasElement, qualidade: number): Promise<Blob> => new Promise((ok, falha) => t.toBlob((b) => (b ? ok(b) : falha(new ErroMidia('Não consegui preparar a imagem.'))), 'image/jpeg', qualidade));

function tela(largura: number, altura: number): { t: HTMLCanvasElement; c: CanvasRenderingContext2D } {
  const t = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(largura)), height: Math.max(1, Math.round(altura)) });
  const c = t.getContext('2d')!;
  // Fundo branco: no JPEG, o que era transparente viraria preto.
  c.fillStyle = '#fff';
  c.fillRect(0, 0, t.width, t.height);
  c.imageSmoothingQuality = 'high';
  return { t, c };
}

/** Refaz como JPEG: tira o que vem escondido na foto, como o lugar, e deixa num tamanho que a IA aceita. */
export async function prepararImagem(arquivo: Blob): Promise<{ dados: string; mini: string; largura: number; altura: number }> {
  let foto: ImageBitmap;
  try { foto = await createImageBitmap(arquivo); } catch { throw new ErroMidia('Não consegui abrir essa imagem. Tente em PNG ou JPG.'); }
  try {
    const { width: l, height: a } = foto;
    const desenhar = (lado: number) => { const e = Math.min(1, lado / Math.max(l, a)); const { t, c } = tela(l * e, a * e); c.drawImage(foto, 0, 0, t.width, t.height); return t; };
    for (const [lado, q] of [[LADO, 0.88], [LADO, 0.7], [1280, 0.7]] as const) {
      const dados = await paraBase64(await jpeg(desenhar(lado), q));
      if (dados.length <= MAX_IMAGEM) return { dados, mini: `data:image/jpeg;base64,${await paraBase64(await jpeg(desenhar(240), 0.75))}`, largura: l, altura: a };
    }
    throw new ErroMidia('Essa imagem é pesada demais.');
  } finally { foto.close(); }
}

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
    if (__DEMO__) return { ...visto, semSom: 'Na demonstração eu só vejo, não ouço.' };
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

/** O servidor pede para esta janela abrir um arquivo do PC, por um endereço que só vale agora. */
export function atenderPedidos(token: string): void {
  const abertos = new Map<string, AbortController>();
  aoReceber((m) => {
    if (m.tipo === 'soltar_midia') return abertos.get(m.id)?.abort();
    if (m.tipo !== 'abrir_midia') return;
    const corte = new AbortController();
    abertos.set(m.id, corte);
    const onde = `/midia/${m.id}`;
    const ver = async (): Promise<VistoCru> => {
      if (m.especie === 'video') return assistir(onde, { token, bytes: m.bytes, ...(m.inicio ? { inicio: m.inicio } : {}), ...(m.fim ? { fim: m.fim } : {}), sinal: corte.signal, aoAndar: (passo) => useEstado.setState({ passo }) });
      const f = await prepararImagem(await (await fetch(onde, { signal: corte.signal })).blob());
      return { duracao: 0, largura: f.largura, altura: f.altura, de: 0, ate: 0, imagens: [f.dados], falas: [], semSom: '' };
    };
    void ver().catch((e: unknown) => ({ erro: e instanceof ErroMidia ? e.message : 'Não consegui abrir esse arquivo.' }))
      .then((r) => (corte.signal.aborted ? undefined : fetch(`/api/midia/${m.id}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(r) })))
      .catch(() => undefined).finally(() => abertos.delete(m.id));
  });
}
