import { limparPontas, normalizar, semGentileza } from './texto';

/** Cada medida de volume cobre isto. */
export const JANELA_S = 0.02;
export const PAUSA_PADRAO = 0.6;
export const RESPIRO_PADRAO = 0.35;
/** Mais cortes que isto não cabem em um comando do Windows. As pausas menores ficam. */
export const MAX_TRECHOS = 900;
const SILENCIO_TOTAL = -90;

export interface Trecho { de: number; ate: number }
/** Uma taxa de quadros como 30000/1001. */
export interface Taxa { num: number; den: number }

/** Volume de um pedaço de som de 16 bits, em decibéis. Zero é o máximo. */
export function volumeDe(som: Int16Array): number {
  let soma = 0;
  for (const x of som) soma += x * x;
  return soma ? Math.max(SILENCIO_TOTAL, 10 * Math.log10(soma / som.length / 0x7fff ** 2)) : SILENCIO_TOTAL;
}

/** Onde acaba o silêncio e começa a fala, medido no próprio arquivo. Nulo quando não dá para separar, como em música contínua. */
export function limiarDe(volumes: ArrayLike<number>): number | null {
  if (!volumes.length) return null;
  const v = Float32Array.from(volumes).sort();
  const em = (p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))]!;
  const [piso, fala] = [em(0.05), em(0.95)];
  if (fala < -55 || fala - piso < 15) return null;
  return Math.max(piso + 6, fala - 24);
}

export interface ComoCortar { /** Silêncio mais curto que isto fica. */ pausa: number; /** Quanto sobra de cada pausa, para a fala não ficar atropelada. */ respiro: number }

/** O que fica no vídeo. */
export function acharFala(volumes: ArrayLike<number>, limiar: number, { pausa, respiro }: ComoCortar): Trecho[] {
  const cru: Trecho[] = [];
  for (let i = 0; i < volumes.length; i++) {
    if (volumes[i]! < limiar) continue;
    const u = cru.at(-1);
    // Entre sílabas o volume cai por um instante.
    if (u && i - u.ate <= 0.15 / JANELA_S) u.ate = i + 1; else cru.push({ de: i, ate: i + 1 });
  }
  const fim = volumes.length * JANELA_S;
  const [antes, depois] = [respiro * 0.35, respiro * 0.65];
  const fica: Trecho[] = [];
  for (const c of cru) {
    // Um estalo sozinho, como um clique do mouse, não é fala.
    if ((c.ate - c.de) * JANELA_S < 0.08) continue;
    const [de, ate] = [c.de * JANELA_S, c.ate * JANELA_S];
    const u = fica.at(-1);
    if (u && de - u.ate < pausa) u.ate = ate; else fica.push({ de, ate });
  }
  return fica.map((t) => ({ de: Math.max(0, t.de - antes), ate: Math.min(fim, t.ate + depois) }))
    .reduce<Trecho[]>((l, t) => { const u = l.at(-1); if (u && t.de <= u.ate) u.ate = Math.max(u.ate, t.ate); else l.push(t); return l; }, []);
}

/** Junta os trechos com as menores pausas no meio até caber. */
export function caber(trechos: Trecho[], maximo = MAX_TRECHOS): Trecho[] {
  if (trechos.length <= maximo) return trechos;
  const corte = trechos.slice(1).map((t, i) => t.de - trechos[i]!.ate).sort((a, b) => b - a)[maximo - 1]!;
  return trechos.reduce<Trecho[]>((l, t) => { const u = l.at(-1); if (u && t.de - u.ate <= corte) u.ate = t.ate; else l.push({ ...t }); return l; }, []);
}

/** Em quadros inteiros, com o fim de fora. Som e imagem usam os mesmos números, então não saem de sincronia. */
export function emQuadros(trechos: Trecho[], { num, den }: Taxa): Trecho[] {
  const q = (s: number) => Math.round((s * num) / den);
  return trechos.map((t) => ({ de: q(t.de), ate: q(t.ate) })).filter((t) => t.ate > t.de)
    .reduce<Trecho[]>((l, t) => { const u = l.at(-1); if (u && t.de <= u.ate) u.ate = Math.max(u.ate, t.ate); else l.push(t); return l; }, []);
}

export const somar = (t: readonly Trecho[]): number => t.reduce((s, x) => s + x.ate - x.de, 0);

/** Filtro de vídeo do ffmpeg que deixa passar só estes quadros. */
export const filtroDeQuadros = (quadros: readonly Trecho[], { num, den }: Taxa): string =>
  `fps=${num}/${den}:start_time=0,select='${quadros.map((t) => `between(n,${t.de},${t.ate - 1})`).join('+')}',setpts=N*${den}/${num}/TB`;

const limpo = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
/** "C:\Vídeos\aula 1.mp4" vira "file://localhost/C%3a/V%C3%ADdeos/aula%201.mp4", como o Premiere escreve. */
export const enderecoDoArquivo = (caminho: string): string => `file://localhost/${caminho.replace(/\\/g, '/').replace(/^\//, '').split('/').map((p) => encodeURIComponent(p).replace(/%3A/g, '%3a')).join('/')}`;

export interface DadosDoVideo { caminho: string; nome: string; taxa: Taxa; largura: number; altura: number; /** Do arquivo inteiro, em quadros. */ total: number; canais: number }

/** Linha do tempo já cortada, no formato XML do Final Cut 7, que o Premiere e o DaVinci Resolve importam. O vídeo original não muda. */
export function xmlParaEditor(v: DadosDoVideo, quadros: readonly Trecho[]): string {
  const taxa = `<rate><timebase>${Math.round(v.taxa.num / v.taxa.den)}</timebase><ntsc>${v.taxa.den === 1001 ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
  const canais = Math.min(2, Math.max(1, v.canais));
  const arquivo = `<file id="arquivo"><name>${limpo(v.nome)}</name><pathurl>${limpo(enderecoDoArquivo(v.caminho))}</pathurl>${taxa}<duration>${v.total}</duration><media>${v.largura ? `<video><samplecharacteristics>${taxa}<width>${v.largura}</width><height>${v.altura}</height></samplecharacteristics></video>` : ''}<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>${canais}</channelcount></audio></media></file>`;
  let usado = false;
  const faixa = (tipo: 'video' | 'audio', n: number) => {
    let onde = 0;
    return `<track>${quadros.map((q, i) => {
      const dura = q.ate - q.de;
      const id = (t: string, k: number) => `${t}${k}-${i + 1}`;
      const ligacoes = [...(v.largura ? [['video', 1] as const] : []), ...Array.from({ length: canais }, (_, k) => ['audio', k + 1] as const)]
        .map(([t, k]) => `<link><linkclipref>${id(t, k)}</linkclipref><mediatype>${t}</mediatype><trackindex>${k}</trackindex><clipindex>${i + 1}</clipindex></link>`).join('');
      const x = `<clipitem id="${id(tipo, n)}"><name>${limpo(v.nome)}</name><duration>${v.total}</duration>${taxa}<start>${onde}</start><end>${onde + dura}</end><in>${q.de}</in><out>${q.ate}</out>${usado ? '<file id="arquivo"/>' : arquivo}<sourcetrack><mediatype>${tipo}</mediatype><trackindex>${n}</trackindex></sourcetrack>${ligacoes}</clipitem>`;
      usado = true;
      onde += dura;
      return x;
    }).join('')}</track>`;
  };
  const video = v.largura ? `<video><format><samplecharacteristics>${taxa}<width>${v.largura}</width><height>${v.altura}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>${faixa('video', 1)}</video>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="sequencia"><name>${limpo(v.nome)} sem silêncios</name><duration>${somar(quadros)}</duration>${taxa}<media>${video}<audio>${Array.from({ length: canais }, (_, k) => faixa('audio', k + 1)).join('')}</audio></media></sequence></xmeml>\n`;
}

/** Lê o que o ffmpeg conta sobre um arquivo. */
export function lerFicha(texto: string): { duracao: number; taxa: Taxa | null; largura: number; altura: number; canais: number; som: boolean } {
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(texto);
  // Capa de álbum em MP3 também aparece como vídeo.
  const video = texto.split('\n').find((l) => /Stream #.*: Video:/.test(l) && !/attached pic/.test(l)) ?? '';
  const som = texto.split('\n').find((l) => /Stream #.*: Audio:/.test(l)) ?? '';
  const medida = /, (\d{2,5})x(\d{2,5})[ ,\]]/.exec(`${video} `);
  const fps = Number(/, (\d+(?:\.\d+)?) fps/.exec(video)?.[1] ?? /, (\d+(?:\.\d+)?)(k?) tbr/.exec(video)?.[1] ?? 0);
  return {
    duracao: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0,
    taxa: video && fps > 0 && fps <= 240 ? taxaDe(fps) : null,
    largura: Number(medida?.[1] ?? 0), altura: Number(medida?.[2] ?? 0),
    canais: /, mono/.test(som) ? 1 : 2, som: Boolean(som),
  };
}

export function taxaDe(fps: number): Taxa {
  const inteira = Math.round(fps);
  if (Math.abs(fps - inteira) < 0.005) return { num: inteira, den: 1 };
  // 23,976, 29,97 e 59,94 são frações de 1001.
  if (Math.abs(fps - (Math.ceil(fps) * 1000) / 1001) < 0.01) return { num: Math.ceil(fps) * 1000, den: 1001 };
  return { num: Math.round(fps * 1000), den: 1000 };
}

type PedidoDeCorte = { acao: 'cortar_silencios'; args: { arquivo: string; pausa?: number; para?: 'editor' } } | { acao: 'medir_silencios'; args: { arquivo: string } } | { acao: 'parar_corte'; args: Record<string, never> };
const ULTIMO = /^(?:meu |minha |o |a |do meu |da minha |do |da )?ultim[oa] (?:video|arquivo|gravacao|live)(?: que (?:eu )?(?:gravei|fiz|criei))?$|^(?:o |do )?video (?:que (?:eu )?)?acabei de gravar$/;
export const pedeOUltimoAudio = (pedido: string): boolean => /^(?:meu |minha |o |a |do |da )?ultim[oa] (?:audio|podcast|(?:mensagem|nota|gravacao) de voz|audio do (?:whatsapp|zap|telegram))(?: que (?:eu )?(?:gravei|recebi|baixei|salvei))?$/.test(normalizar(limparPontas(pedido)));
export const pedeOUltimo = (pedido: string): boolean => ULTIMO.test(normalizar(limparPontas(pedido)));

export function interpretarSilencios(texto: string): PedidoDeCorte | null {
  const cru = semGentileza(limparPontas(texto.normalize('NFC')), true);
  const n = normalizar(cru);
  if (/^(?:para|pare|cancela|cancele) (?:o corte|de cortar)(?: (?:do video|dos silencios|os silencios|das pausas|as pausas))?$/.test(n)) return { acao: 'parar_corte', args: {} };
  const mede = /^quant[oa]s? (?:de )?(?:silencios?|pausas?)(?: tem| ha)? (?:n[oa]|em) (?:(?:video|arquivo|audio) )?(?=\S)/.exec(n);
  if (mede) return { acao: 'medir_silencios', args: { arquivo: alvo(cru.slice(mede[0].length)) } };
  const corta = /^(?:corta|corte|cortar|tira|tire|tirar|remove|remova|remover) (?:os |as |o |todos os |todas as )?(?:silencios?|pausas?|partes em silencio|partes mudas) (?:d[oae]|n[oa]|em) (?:(?:video|arquivo|audio|gravacao) )?(?=\S)/.exec(n);
  if (!corta) return null;
  let resto = cru.slice(corta[0].length);
  const fora = (r: RegExp): RegExpExecArray | null => { const m = r.exec(normalizar(resto)); if (m) resto = resto.slice(0, m.index) + resto.slice(m.index + m[0].length); return m; };
  const editor = fora(/,? (?:para|pro|e abre no|no formato do) (?:o )?(?:premiere|resolve|davinci(?: resolve)?|editor|meu editor)$/);
  const pausa = fora(/,? (?:com |de |so )?(?:pausas? )?(?:mais de|maior(?:es)? (?:que|do que|de)|acima de) (\d+(?:[.,]\d+)?|um|dois|tres|meio) segundos?$/);
  const segundos = pausa && ({ um: 1, dois: 2, tres: 3, meio: 0.5 }[pausa[1]!] ?? Number(pausa[1]!.replace(',', '.')));
  return { acao: 'cortar_silencios', args: { arquivo: alvo(resto), ...(segundos ? { pausa: segundos } : {}), ...(editor ? { para: 'editor' as const } : {}) } };
}
const alvo = (t: string): string => limparPontas(t).replace(/^["“']|["”']$/g, '').trim();
