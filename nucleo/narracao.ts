import { emFrases, limparPontas, normalizar } from './texto';
import { partesDaLeitura } from './leitura';
import { formaDita } from './filmagem';
import type { Forma } from './atelieBase';
import { pacoteDaVoz, PACOTES, TOM, VOZES, VOZ_LEVE_PADRAO, type VozEmbutida } from './vozes';

/** Um texto que vira um arquivo de áudio, com uma voz ou com uma voz para cada pessoa da conversa. */
export const MAX_NARRACAO = 40_000;
/** Mais do que isto na mesma conversa e ninguém sabe quem está falando. */
export const MAX_PESSOAS = 4;

export interface Trecho { /** Posição em `pessoas`. */ quem: number; texto: string; /** Silêncio antes dele, em milissegundos. */ espera: number }
export interface Roteiro { /** Vazio quando é uma voz só. */ pessoas: string[]; trechos: Trecho[] }

const ENTRE_FRASES = 220, NO_MEIO = 60, ENTRE_PARAGRAFOS = 520, ENTRE_PESSOAS = 320;
const QUEM = /^[ \t]*(?:[-*•][ \t]+)?(?:\*\*|__)?([\p{L}][\p{L}\p{N} .'-]{0,28}?)(?:\*\*|__)?[ \t]*:(?:\*\*|__)?[ \t]+(?=\S)/u;
/** "Importante: leia", "Exemplo: a casa" são frases, e não alguém falando. */
const NAO_E_GENTE = /^(?:nota|obs|observacao|importante|exemplo|dica|atencao|aviso|resumo|titulo|cena|por exemplo|ou seja|isto e|resultado|conclusao|pergunta|resposta|fonte|link|data|hora|passo \d+|parte \d+|capitulo \d+|ps|p\.s\.)$/;
/** "(risos)", "[vinheta]": é para quem grava, e não para dizer. */
const RUBRICA = /[([]\s*(?:risos?|rindo|pausa|vinheta|musica|trilha|som|efeito|corte|suspiro|sussurrando|animad[oa]|serio|seria|entra|sai|b-?roll|tela|cena|camera|gancho)\b[^)\]]*[)\]]/giu;

/** O que não couber fica de fora, e o corte é no fim de uma frase. */
export function caberNaNarracao(texto: string): { texto: string; cortou: boolean } {
  if (texto.length <= MAX_NARRACAO) return { texto, cortou: false };
  const t = texto.slice(0, MAX_NARRACAO), fim = Math.max(...['. ', '.\n', '! ', '!\n', '? ', '?\n'].map((x) => t.lastIndexOf(x)));
  return { texto: fim > MAX_NARRACAO / 2 ? t.slice(0, fim + 1) : t, cortou: true };
}

/** Quem fala em cada linha. Só é conversa quando pelo menos duas pessoas falam, e uma delas mais de uma vez ou as duas em sequência. */
export function lerRoteiro(cru: string): Roteiro {
  const texto = cru.normalize('NFC').replace(/\r\n?/g, '\n').slice(0, MAX_NARRACAO);
  const linhas = texto.split('\n').map((l) => { const m = QUEM.exec(l), nome = m ? limparPontas(m[1]!) : ''; return nome && nome.split(' ').length <= 3 && !NAO_E_GENTE.test(normalizar(nome)) ? { nome, resto: l.slice(m![0].length) } : { nome: '', resto: l }; });
  const vezes = new Map<string, { nome: string; n: number }>();
  for (const l of linhas) if (l.nome) { const k = normalizar(l.nome), v = vezes.get(k); if (v) v.n++; else vezes.set(k, { nome: l.nome, n: 1 }); }
  const falas = linhas.filter((l) => l.nome).length, escritas = linhas.filter((l) => l.resto.trim()).length;
  const conversa = vezes.size >= 2 && vezes.size <= MAX_PESSOAS && falas >= escritas / 2;
  const pessoas = conversa ? [...vezes.values()].map((v) => v.nome) : [], trechos: Trecho[] = [];
  const por = (quem: number, bloco: string, antes: number): void => partesDaLeitura(semRubrica(bloco)).forEach((t, i) => trechos.push({ quem, texto: t, espera: !trechos.length ? 0 : !i ? antes : /[.!?…:]$/.test(trechos.at(-1)!.texto) ? ENTRE_FRASES : NO_MEIO }));
  if (!conversa) for (const p of texto.split(/\n[^\S\n]*\n/)) por(0, p, ENTRE_PARAGRAFOS);
  else {
    const blocos: Array<{ quem: number; texto: string }> = [], ordem = [...vezes.keys()];
    for (const l of linhas) {
      if (l.nome) blocos.push({ quem: ordem.indexOf(normalizar(l.nome)), texto: l.resto });
      // O que vem antes da primeira fala é título. Uma linha sem nome continua a fala de cima.
      else if (blocos.length && l.resto.trim()) blocos.at(-1)!.texto += `\n${l.resto}`;
    }
    for (const b of blocos) por(b.quem, b.texto, ENTRE_PESSOAS);
  }
  return { pessoas, trechos };
}
const semRubrica = (t: string): string => t.replace(RUBRICA, (x, onde: number, tudo: string) => (/\S/.test(tudo.slice(0, onde).split('\n').at(-1)!) ? ' ' : x.length > 60 ? x : ' '));

/** "Homem calmo", "voz 8", "a mulher animada do VoxCPM2". */
export function acharVoz(dito: string, prontas: readonly VozEmbutida[]): VozEmbutida | undefined {
  const n = normalizar(dito).replace(/^(?:com )?(?:a |o )?(?:voz d[eoa] |voz (?=\D))?/, '').trim();
  if (!n) return undefined;
  const numero = /^(?:voz )?(\d{1,2})$/.exec(n)?.[1];
  if (numero) return prontas.find((v) => v.id === Number(numero));
  const igual = prontas.find((v) => normalizar(v.nome) === n);
  if (igual) return igual;
  const palavras = n.split(/[^a-z0-9]+/).filter((p) => p.length > 2);
  const melhor = prontas.map((v) => ({ v, n: palavras.filter((p) => normalizar(v.nome).includes(p)).length })).sort((a, b) => b.n - a.n)[0];
  if (melhor?.n) return melhor.v;
  // "Uma mulher", "voz masculina": as vozes leves não têm nome, só o tom.
  const mulher = /\b(?:mulher|feminin[oa]|moca|menina)\b/.test(n), homem = /\b(?:homem|masculin[oa]|cara|rapaz)\b/.test(n);
  return mulher ? prontas.find((v) => (TOM[v.id] ?? 0) > 180) : homem ? prontas.find((v) => (TOM[v.id] ?? 999) < 160) : undefined;
}

/**
 * Uma voz para cada pessoa. As que ela não escolheu ficam o mais longe possível em tom das que já entraram,
 * e do mesmo modelo: trocar de modelo a cada fala levaria minutos.
 */
export function escolherVozes(pessoas: readonly string[], pedidas: ReadonlyArray<number | null>, deSempre: number, prontas: readonly VozEmbutida[]): VozEmbutida[] {
  if (!prontas.length) return [];
  const com = (id: number | null | undefined): VozEmbutida | undefined => prontas.find((v) => v.id === id);
  const vozes: Array<VozEmbutida | undefined> = Array.from({ length: Math.max(1, pessoas.length) }, (_, i) => com(pedidas[i]));
  const base = vozes.find(Boolean) ?? com(deSempre) ?? com(VOZ_LEVE_PADRAO) ?? prontas[0]!;
  for (let i = 0; i < vozes.length; i++) {
    if (vozes[i]) continue;
    const tem = vozes.filter((v) => v !== undefined), livres = prontas.filter((v) => !tem.includes(v)), combina = vozDoNome(pessoas[i] ?? '');
    if (!tem.length && combina(base)) { vozes[i] = base; continue; }
    const mesmo = livres.filter((v) => v.pacote === base.pacote), sobram = [mesmo.filter(combina), mesmo, livres.filter(combina), livres].find((l) => l.length) ?? [];
    const longe = (v: VozEmbutida): number => Math.min(...(tem.length ? tem : [base]).map((x) => Math.abs(Math.log2((TOM[v.id] ?? 170) / (TOM[x.id] ?? 170)))));
    vozes[i] = sobram.length ? sobram.reduce((a, b) => (longe(b) > longe(a) ? b : a)) : tem[i % tem.length];
  }
  return vozes as VozEmbutida[];
}
/** Só para o começo fazer sentido: "Ana" ganha uma voz aguda e "Beto", uma grave. Quem quiser troca. */
function vozDoNome(nome: string): (v: VozEmbutida) => boolean {
  const n = normalizar(nome).split(' ')[0]!;
  const aguda = /(?:a|ane|ele|iane|ine|liz|beth?|mulher|ester|raquel|isabel|carmen|miriam|ruth?|yasmin)$/.test(n) && !/^(?:luca|josua|noa|garcia|silva|costa|souza|pirata|poeta|artista)$/.test(n), grave = !aguda && /(?:o|os|or|el|an|on|ur|us|ique|ipe|homem|luca|andre|jose|felipe|guilherme|jorge|alexandre|vicente|davi|luis|luiz)$/.test(n);
  return (v) => (aguda ? (TOM[v.id] ?? 0) > 180 : grave ? (TOM[v.id] ?? 999) < 170 : true);
}
/** "Mulher calma e voz 8", na ordem de quem fala, ou "Ana: mulher calma, Beto: voz 8". */
export function lerVozes(dito: string, pessoas: readonly string[], prontas: readonly VozEmbutida[]): { vozes: Array<number | null>; naoAchei: string[] } {
  const vozes: Array<number | null> = [], naoAchei: string[] = [];
  let vez = 0;
  for (const parte of dito.split(/\s*[,;\n]\s*|\s+e\s+(?:(?:a|o|as|os)\s+)?/).filter((p) => p.trim()).slice(0, MAX_PESSOAS)) {
    const m = /^(.+?)\s*(?::|=|\()\s*(.+?)\)?$/.exec(parte), i = m ? pessoas.findIndex((p) => normalizar(p) === normalizar(m[1]!)) : -1, j = m && i < 0 ? pessoas.findIndex((p) => normalizar(p) === normalizar(m[2]!)) : -1;
    const onde = i >= 0 ? i : j >= 0 ? j : vez++, nome = i >= 0 ? m![2]! : j >= 0 ? m![1]! : parte, v = acharVoz(nome, prontas);
    if (v) vozes[onde] = v.id; else naoAchei.push(nome.trim().slice(0, 40));
  }
  return { vozes: Array.from(vozes, (v) => v ?? null), naoAchei };
}
export const usaPlaca = (v: VozEmbutida): boolean => { const p = pacoteDaVoz(v.id); return p !== null && PACOTES.some((x) => x.id === p && x.placa); };
export const vozesProntas = (leves: boolean, pacotes: ReadonlySet<string>): VozEmbutida[] => VOZES.filter((v) => (v.pacote === 'leve' ? leves : pacotes.has(v.pacote)));

// ---------------------------------------------------------------- O som

const CALADO = 260;
/** Os bytes de um som de 16 bits viram números. */
export function amostras(b: Uint8Array): Int16Array {
  const r = new Int16Array(b.length >> 1), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < r.length; i++) r[i] = v.getInt16(i * 2, true);
  return r;
}
/** Cada voz deixa um silêncio diferente nas pontas. Sem ele, quem manda na pausa é o roteiro. */
export function semSilencio(pcm: Int16Array, taxa: number): Int16Array {
  let a = 0, b = pcm.length;
  while (a < b && Math.abs(pcm[a]!) < CALADO) a++;
  while (b > a && Math.abs(pcm[b - 1]!) < CALADO) b--;
  const folga = Math.round(taxa * 0.03);
  return a >= b ? new Int16Array(0) : pcm.subarray(Math.max(0, a - folga), Math.min(pcm.length, b + folga * 2));
}
/** Duas vozes de modelos diferentes vêm com quantidades diferentes de amostras por segundo. */
export function naTaxa(pcm: Int16Array, de: number, para: number): Int16Array {
  if (de === para) return pcm;
  const r = new Int16Array(Math.round((pcm.length * para) / de));
  for (let i = 0; i < r.length; i++) { const x = (i * de) / para, j = Math.floor(x), a = pcm[j] ?? 0, b = pcm[j + 1] ?? a; r[i] = a + (b - a) * (x - j); }
  return r;
}

export interface Dito { quem: number; texto: string; espera: number; taxa: number; pcm: Int16Array }
export interface Pronto { taxa: number; pcm: Int16Array; /** Quando cada trecho começa e acaba, em segundos. */ tempos: Array<{ de: number; ate: number; quem: number; texto: string; /** Posição em `trechos`. Um trecho mudo não entra. */ trecho: number }> }

const ALVO = 32768 * 10 ** (-19 / 20), TETO = 32768 * 10 ** (-1.5 / 20);
/** Junta os trechos, com as vozes na mesma altura e sem estourar. */
export function montar(ditos: readonly Dito[]): Pronto {
  const taxa = Math.max(...ditos.map((d) => d.taxa)), soma = new Map<number, { quadrados: number; n: number; pico: number }>();
  const limpos = ditos.map((d) => ({ ...d, pcm: naTaxa(semSilencio(d.pcm, d.taxa), d.taxa, taxa) }));
  for (const d of limpos) {
    const s = soma.get(d.quem) ?? { quadrados: 0, n: 0, pico: 0 };
    for (const x of d.pcm) { const a = Math.abs(x); if (a > CALADO) { s.quadrados += x * x; s.n++; } if (a > s.pico) s.pico = a; }
    soma.set(d.quem, s);
  }
  const ganho = new Map([...soma].map(([q, s]) => [q, s.n ? Math.min(ALVO / Math.sqrt(s.quadrados / s.n), TETO / s.pico, 6) : 1]));
  const vao = (ms: number): number => Math.round((taxa * ms) / 1000), tudo = new Int16Array(limpos.reduce((n, d) => n + vao(d.espera) + d.pcm.length, vao(250)));
  const tempos: Pronto['tempos'] = [];
  let i = 0;
  for (const [trecho, d] of limpos.entries()) {
    i += vao(d.espera);
    const g = ganho.get(d.quem)!, de = i;
    for (const x of d.pcm) tudo[i++] = Math.max(-32768, Math.min(32767, Math.round(x * g)));
    if (d.pcm.length) tempos.push({ de: de / taxa, ate: i / taxa, quem: d.quem, texto: d.texto, trecho });
  }
  return { taxa, pcm: tudo, tempos };
}

export const hora = (s: number): string => { const ms = Math.round(s * 1000), p = (n: number, c = 2): string => String(n).padStart(c, '0'); return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
const quantas = (t: string): number => t.split(/\s+/).filter(Boolean).length;
/** A legenda do que foi dito, em blocos curtos. O tempo dentro de um trecho vem da hora de cada palavra; sem ela, é dividido pelo tamanho do texto. */
export function legendaDa(p: Pronto, palavras: ReadonlyArray<{ de: number; ate: number }> = []): string {
  const certas = palavras.length > 0 && palavras.length === p.tempos.reduce((n, t) => n + quantas(t.texto), 0);
  let vez = 0;
  const blocos = p.tempos.flatMap((t) => {
    const partes = emFrases(t.texto, 76), total = partes.reduce((n, x) => n + x.length, 0);
    if (certas && partes.reduce((n, x) => n + quantas(x), 0) === quantas(t.texto)) return partes.map((x) => { const primeira = palavras[vez]!, ultima = palavras[(vez += quantas(x)) - 1]!; return { de: primeira.de, ate: ultima.ate, texto: x }; });
    vez += quantas(t.texto);
    let de = t.de;
    return partes.map((x) => { const ate = de + ((t.ate - t.de) * x.length) / total, b = { de, ate, texto: x }; de = ate; return b; });
  });
  return blocos.map((b, i) => `${i + 1}\n${hora(b.de)} --> ${hora(b.ate)}\n${emDuas(b.texto)}\n`).join('\n');
}
/** Duas linhas de tamanho parecido cabem melhor do que uma comprida. */
export function emDuas(t: string): string {
  if (t.length <= 42) return t;
  const meio = t.length / 2, onde = [...t.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - meio) - Math.abs(b - meio))[0];
  return onde === undefined ? t : `${t.slice(0, onde)}\n${t.slice(onde + 1)}`;
}

// ---------------------------------------------------------------- O que a pessoa fala

const GRAVA = '(?:(?:me )?(?:faz|faca|cri[ae]|grav[ae]|ger[ae]|salv[ae]|quero) )';
const DO_ARQUIVO = '(?:(?:o|a|do|da|desse|deste|esse|este|meu|minha|de|um) )*(?:(?:arquivo|documento|pdf)(?: chamad[oa])? |(?:texto|roteiro) chamado )?';
const COM_VOZ = / com (?:a |as )?(?:voz(?:es)? (?:d[aeo]s? )?)?(.{2,80})$/;
const COM_FUNDO = / (?:com|usando) (?:(?:as?|minhas?) )*((?:\d{1,2} )?ultimas?(?: \d{1,2})?(?: (?:imagens|imagem|fotos?))?)(?: (?:de fundo|no fundo|que (?:voce|vc) (?:criou|fez)))*(?= |$)/;
const COM_CENAS = / (?:com (?:(\d{1,2}) )?(?:imagens|cenas) (?:novas|criadas|desenhadas)(?: por voce)?|e (?:cri[ae]|desenh[ae]|ger[ae]) (?:(?:as|umas) |(\d{1,2}) )?(?:imagens|cenas)|(?:criando|desenhando|gerando) (?:(?:as|umas) |(\d{1,2}) )?(?:imagens|cenas))(?: (?:pra|para) (?:ele|o video|cada parte))?(?= |$)/;
const COM_TRILHA = / (?:e |com |usando )+(?:(?:a|o|uma|minha|meu|essa) )*((?:ultima (?:musica|trilha)(?: que (?:voce|vc) (?:criou|fez|gerou|compos))?)|(?:(?:musica|trilha)(?: sonora)?(?: de fundo| chamada)?:? )?((?:(?! com | usando |vozes? )[^,;]){1,80}?\.(?:mp3|wav|m4a|aac|ogg|opus|flac)))(?: (?:de fundo|no fundo|ao fundo|atras))?(?:,? ((?:(?:bem|mais|um pouco|muito) )*(?:baix\w*|alt[ao])))?(?: (?:de fundo|no fundo|ao fundo|atras))?(?= |$)/;
const EM_VIDEO = / (?:em|num|como|para|pra) (?:um )?video(?: (em pe|vertical|deitado|horizontal|quadrado|(?:para|pra|pro|no formato d[eo]|de) (?:o |os )?(?:youtube )?(?:shorts?|reels?|tik ?tok|stories|youtube|celular|feed)))?$/;
type PedidoDeNarracao = { acao: 'criar_som'; args: { tipo: 'narracao'; arquivo?: string; texto?: string } & Jeito };
type Jeito = { vozes?: string; video?: Forma; fundo?: string; trilha?: string };
/** Tira do pedido a voz, o vídeo, as imagens e a música. O que sobra diz o que narrar. */
function separarJeito(texto: string): { cru: string; base: string; jeito: Jeito } | null {
  let cru = limparPontas(texto.normalize('NFC')), n = normalizar(cru);
  if (cru.length !== n.length || n.length > 300 || /\b(?:resum\w+|traduz\w*|podcast|conversa|depois|e me)\b/.test(n)) return null;
  const musica = COM_TRILHA.exec(n), daMusica = musica && (musica[2] ? cru.slice(musica.index + musica[0].indexOf(musica[2]), musica.index + musica[0].indexOf(musica[2]) + musica[2].length) : 'última');
  if (musica) { const ate = musica.index + musica[0].length; cru = cru.slice(0, musica.index) + cru.slice(ate); n = n.slice(0, musica.index) + n.slice(ate); }
  const novas = COM_CENAS.exec(n), imagens = novas ?? COM_FUNDO.exec(n);
  if (imagens) { const ate = imagens.index + imagens[0].length; cru = cru.slice(0, imagens.index) + cru.slice(ate); n = n.slice(0, imagens.index) + n.slice(ate); }
  const voz = COM_VOZ.exec(n), fim = voz ? voz.index : n.length, video = EM_VIDEO.exec(n.slice(0, fim)), base = n.slice(0, video ? video.index : fim);
  if (imagens && !video) return null;
  return { cru, base, jeito: { ...(voz ? { vozes: cru.slice(fim + voz[0].length - voz[1]!.length) } : {}), ...(video ? { video: formaDita(video[1] ?? '') ?? 'em_pe' } : {}), ...(novas ? { fundo: ['criar', novas[1] ?? novas[2] ?? novas[3]].filter(Boolean).join(' ') } : imagens ? { fundo: imagens[1]! } : {}), ...(daMusica ? { trilha: musica[3] ? `${daMusica}, ${musica[3]}` : daMusica } : {}) } };
}
const DITO_AQUI = new RegExp(`^(?:(?:${GRAVA}(?:um |uma |o |a )?(?:narracao|audio|locucao)|narra|narre)(?: (?:com |d[eoa] )?(?:isso|isto|(?:(?:ess[ea]|est[ea]|dess[ea]|dest[ea]|o|a|meu|minha) )?(?:texto|roteiro|historia|mensagem|frase))?)?(?: (?:aqui|abaixo|a seguir))?|(?:transform[ae]|convert[ae]|pass[ae]) (?:isso|isto|(?:ess[ea]|est[ea]|o|a) (?:texto|roteiro|historia|mensagem|frase))(?: (?:aqui|abaixo|a seguir))? (?:em|para|pra) (?:audio|narracao|locucao))(?: em (?:audio|voz alta))?$`);
/** "Narra este texto em vídeo em pé: Oi, eu sou o Menoli." O texto vai palavra por palavra, sem passar por uma IA. */
export function narracaoColada(texto: string): PedidoDeNarracao | null {
  const m = /^\s*([^:\n]{5,200}?)\s*(?::|\n)\s*(\S[\s\S]*)$/.exec(texto), dito = m?.[2]!.trim().replace(/^(["“'])([\s\S]+)["”']$/, (tudo, _a: string, dentro: string) => (/["“”]/.test(dentro) ? tudo : dentro)) ?? '';
  if (!m || !/\p{L}.*\p{L}/su.test(dito) || /^\S.{0,120}\.(?:txt|md|csv|docx|pptx|pdf)$/i.test(dito)) return null;
  const p = separarJeito(m[1]!);
  return p && DITO_AQUI.test(p.base.trim()) ? { acao: 'criar_som', args: { tipo: 'narracao', texto: dito, ...p.jeito } } : null;
}
/** "Narra o roteiro.docx em áudio", "transforma o artigo.pdf em áudio com a voz da mulher calma", "narra o conto.txt em vídeo em pé com as últimas 4 imagens". Um assunto, ou pedir um podcast, é com a IA. */
export function interpretarNarracao(texto: string): PedidoDeNarracao | null {
  const p = separarJeito(texto);
  if (!p) return null;
  const { cru, base, jeito } = p;
  const m = new RegExp(`^(?:${GRAVA}(?:um |uma |o |a )?(?:narracao|audio|locucao) (?:com |d[eoa] )|(?:narra|narre|transforma|transforme|converte|converta|passa|passe|coloca|bota|grav[ae]) )${DO_ARQUIVO}(?=\\S)`).exec(base);
  if (!m) return null;
  const arquivo = /^(.+?\.(?:txt|md|csv|docx|pptx|pdf))(?: (?:em|para|pra|como|e salva em|num arquivo de|em um arquivo de) (?:um )?(?:audio|mp3|wav|narracao|arquivo de audio|locucao))?$/.exec(base.slice(m[0].length));
  if (!arquivo) return null;
  // "Passa o roteiro.txt" sozinho não diz que é para virar som. "Transforma o slides.pdf em vídeo" pode ser outra coisa.
  if (/^(?:transforma|transforme|converte|converta|passa|passe|coloca|bota|grav[ae])/.test(m[0]) && !/\baudio|narrac|locuc|mp3|wav/.test(base.replace(arquivo[1]!, ''))) return null;
  const de = m[0].length;
  return { acao: 'criar_som', args: { tipo: 'narracao', arquivo: cru.slice(de, de + arquivo[1]!.length), ...jeito } };
}
