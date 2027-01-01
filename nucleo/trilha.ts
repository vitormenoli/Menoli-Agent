import { emPacote, doPacote, reamostrar } from './filmagem';
import { semSilencio, type Pronto } from './narracao';
import { limparPontas } from './texto';

/** A música que toca baixinho atrás de uma narração. */
export type Volume = 'baixa' | 'media' | 'alta';
export const VOLUMES: ReadonlyArray<readonly [Volume, string]> = [['baixa', 'Bem baixa'], ['media', 'Normal'], ['alta', 'Mais alta']];
export const EH_MUSICA = /\.(?:mp3|wav|m4a|aac|ogg|opus|flac)$/i;
export const MAX_MUSICA_BYTES = 80 * 1024 * 1024;
/** O que passa disto não é lido: a música volta ao começo. */
export const MAX_MUSICA_S = 600;
/** A música ainda toca um pouco depois da última palavra, e some. */
export const CAUDA_S = 1.6;
/** Em um áudio comprido, a taxa da voz já basta, e o arquivo sai com a metade do tamanho. */
const COMPRIDO_S = 1200, TAXA = 48_000;
export const taxaDaMistura = (amostras: number, taxa: number): number => (amostras / taxa > COMPRIDO_S ? taxa : Math.max(TAXA, taxa));

const NO_FIM = /[\s,;]+(?:(?:bem|mais|muito|um pouco|volume|em|no|com)\s+)*(baix\p{L}*|alt[ao])$/iu;
const ULTIMA = /^(?:(?:a|minha|essa|na)\s+)*(?:[úu]ltima(?:\s+(?:m[úu]sica|trilha))?|m[úu]sica(?=\s+que\s))(?:\s+que\s+(?:voc[êe]|vc)\s+(?:criou|fez|gerou|comp[ôo]s))?$/iu;
/** "chuva.mp3, bem baixa", "a última que você criou". `qual` vazio: a última que ele criou. */
export function lerTrilha(dito: string): { qual: string; volume: Volume } {
  const cru = limparPontas(dito.normalize('NFC')), v = NO_FIM.exec(cru), resto = limparPontas(v ? cru.slice(0, v.index) : cru);
  return { qual: ULTIMA.test(resto) ? '' : resto.replace(/^(?:(?:a|o|minha|meu)\s+)?(?:m[úu]sica|trilha)\s+(?=\S)/iu, ''), volume: !v ? 'media' : /^b/i.test(v[1]!) ? 'baixa' : 'alta' };
}

/** Quantos decibéis abaixo da voz. Entre uma fala e outra a música sobe um pouco, e no fim também. */
const ABAIXO: Readonly<Record<Volume, number>> = { baixa: 26, media: 20, alta: 14 };
const SOBE = 6, PAUSA_S = 0.9, ANTES_S = 0.3, DEPOIS_S = 0.25, ENTRA_S = 0.5, SOME_S = 1.4, PASSO_S = 0.01, EMENDA_S = 2;
const MUDA = 260;

/** A altura de um som, sem contar os trechos calados. */
function altura(pcm: Int16Array, taxa: number): number {
  const n = Math.max(1, Math.round(taxa * 0.4)), blocos: number[] = [];
  for (let i = 0; i < pcm.length; i += n) { let s = 0, q = 0; for (let j = i; j < Math.min(pcm.length, i + n); j += 2) { s += pcm[j]! ** 2; q++; } blocos.push(s / q); }
  const corte = Math.max(...blocos, 0) / 100, vale = blocos.filter((x) => x >= corte);
  return vale.length ? Math.sqrt(vale.reduce((a, b) => a + b, 0) / vale.length) : 0;
}

/** Quanto a música sobe em cada centésimo, de 0 a 1: no chão enquanto alguém fala, e com a mão leve para mudar. */
function subida(tempos: ReadonlyArray<{ de: number; ate: number }>, dura: number): Float32Array {
  const falas: Array<{ de: number; ate: number }> = [];
  for (const t of tempos) { const u = falas.at(-1); if (u && t.de - u.ate < PAUSA_S) u.ate = Math.max(u.ate, t.ate); else falas.push({ de: t.de, ate: t.ate }); }
  const r = new Float32Array(Math.ceil(dura / PASSO_S) + 2);
  let qual = 0, agora = falas.length && falas[0]!.de > PAUSA_S ? 1 : 0;
  for (let i = 0; i < r.length; i++) {
    const t = i * PASSO_S;
    while (qual < falas.length - 1 && t > falas[qual]!.ate + DEPOIS_S) qual++;
    const f = falas[qual], alvo = f && t >= f.de - ANTES_S && t <= f.ate + DEPOIS_S ? 0 : 1;
    agora += (alvo - agora) * (1 - Math.exp(-PASSO_S / (alvo ? 0.45 : 0.1)));
    r[i] = agora;
  }
  return r;
}

/** A voz com a música atrás. As duas têm que estar na mesma taxa. Nulo quando a música não tem som. */
export function misturar(voz: Int16Array, crua: Int16Array, taxa: number, tempos: ReadonlyArray<{ de: number; ate: number }>, volume: Volume): Int16Array<ArrayBuffer> | null {
  const musica = semSilencio(crua, taxa), daMusica = altura(musica, taxa), daVoz = altura(voz, taxa);
  if (musica.length < taxa || daMusica < MUDA / 4) return null;
  const total = voz.length + Math.round(CAUDA_S * taxa), dura = total / taxa, sobe = subida(tempos, dura), r = new Int16Array(total), soma = new Float32Array(total);
  const base = Math.min(10, ((daVoz || 3000) * 10 ** (-ABAIXO[volume] / 20)) / daMusica), emenda = Math.min(Math.round(EMENDA_S * taxa), musica.length >> 2), volta = musica.length - emenda;
  let pico = 0;
  for (let i = 0; i < total; i++) {
    const vez = Math.floor(i / volta), j = i - vez * volta;
    let m = musica[j]!;
    // O fim de uma volta e o começo da outra tocam juntos, para não dar um tranco.
    if (vez && j < emenda) { const x = (j / emenda) * (Math.PI / 2); m = m * Math.sin(x) + musica[volta + j]! * Math.cos(x); }
    const t = i / taxa, p = t / PASSO_S, k = Math.floor(p), s = sobe[k]! + (sobe[k + 1]! - sobe[k]!) * (p - k);
    const ponta = Math.min(1, t / ENTRA_S) * Math.min(1, (dura - t) / SOME_S);
    const x = (voz[i] ?? 0) + m * base * 10 ** ((s * SOBE) / 20) * ponta * ponta;
    soma[i] = x;
    if (Math.abs(x) > pico) pico = Math.abs(x);
  }
  const cabe = pico > 32_000 ? 32_000 / pico : 1;
  for (let i = 0; i < total; i++) r[i] = Math.round(soma[i]! * cabe);
  return r;
}

interface Ficha { taxa: number; tempos: Array<{ de: number; ate: number }>; volume: Volume }
/** O que a janela precisa para juntar os dois: ela sabe abrir MP3, e o servidor não. */
export function pacoteDaMistura(p: Pronto, musica: Uint8Array, volume: Volume): Uint8Array<ArrayBuffer> {
  return emPacote({ taxa: p.taxa, tempos: p.tempos.map(({ de, ate }) => ({ de, ate })), volume } satisfies Ficha, [new Uint8Array(p.pcm.buffer, p.pcm.byteOffset, p.pcm.byteLength), musica]);
}
export function abrirMistura(b: Uint8Array): (Ficha & { voz: Int16Array; musica: Uint8Array }) | null {
  const r = doPacote<Ficha>(b);
  return r?.partes.length === 2 ? { ...r.ficha, voz: new Int16Array(r.partes[0]!.buffer, 0, r.partes[0]!.length >> 1), musica: r.partes[1]! } : null;
}
/** A voz pronta para a mistura, e quantas amostras ela vai ter no fim. */
export const vozParaMistura = (voz: Int16Array, taxa: number): { taxa: number; voz: Int16Array } => { const para = taxaDaMistura(voz.length, taxa); return { taxa: para, voz: reamostrar(voz, taxa, para) }; };
export function amostrasDaMistura(amostras: number, taxa: number): number { const para = taxaDaMistura(amostras, taxa); return Math.round((amostras * para) / taxa) + Math.round(CAUDA_S * para); }
