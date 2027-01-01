import { lerHora, lerTrecho } from './cortes';
import { ehSom, relogio } from './midia';
import { limparPontas, normalizar, semGentileza } from './texto';

/** Para o que um vídeo ou um áudio do PC pode virar. */
export const FORMATOS = ['mp4', 'gif', 'mp3', 'm4a', 'wav', 'ogg'] as const;
export type FormatoDeMidia = (typeof FORMATOS)[number];
export const soSom = (f: FormatoDeMidia): boolean => f !== 'mp4' && f !== 'gif';
/** Onde a pessoa costuma mandar, e quanto cabe em cada um, em MB. No e-mail o anexo cresce um terço no caminho. */
export const LIMITES = [['discord', 'Discord', 20], ['whatsapp', 'WhatsApp', 16], ['email', 'E-mail', 18]] as const;
export const ALTURAS = [1080, 720, 480, 360] as const;
/** Trocar só de caixa, ou tirar o som, não pesa: dá para fazer com a gravação aberta. Refazer a imagem pesa. */
export const ehLeve = (c: Readonly<Conversao>): boolean => soSom(c.para) || (c.para === 'mp4' && !c.ateMb && !c.menor && !c.altura);
export const MAX_GIF_S = 30;
const MAX_MB = 100_000;

/** O que a página faz com o arquivo. */
export interface Conversao {
  para: FormatoDeMidia;
  /** O arquivo pronto fica abaixo disto. */
  ateMb?: number;
  /** Menor, sem dizer quanto: perto da metade. */
  menor?: true;
  /** O lado menor da imagem, em pontos: 720 é 1280x720 deitado e 720x1280 em pé. */
  altura?: number;
  semSom?: true;
  /** Só este pedaço, em segundos. */
  de?: number;
  ate?: number;
  /** Já está neste formato. */
  mesmo?: true;
}
/** `mais`: os que entram depois dele, na ordem, para virar um arquivo só. */
export interface PedidoDeConversao extends Conversao { caminho: string; nome: string; mais?: Array<{ caminho: string; nome: string }> }
/** O que ficou pronto, para contar. */
export interface Convertido { nome: string; para: FormatoDeMidia; antes: number; depois: number; dura: number; largura: number; altura: number; /** Quantos viraram um só. */ juntou?: number; /** O que a pessoa precisa saber, se tiver. */ nota: string }

export class ErroDeConversao extends Error {}

/** O que a página mediu do original. */
export interface Original { dura: number; bytes: number; largura: number; altura: number; fps: number; /** Nulo quando não tem. */ video: string | null; som: string | null; canais: number }
export interface Plano {
  /** `copiar`: o vídeo passa para o arquivo novo sem perder nada. */
  video: { largura: number; altura: number; fps: number; taxa: number } | 'copiar' | null;
  som: { taxa: number; canais: number } | 'copiar' | null;
}

export const MAX_JUNTAR = 20;
/** Os vários contados como se fossem um só, para planejar o arquivo novo. A imagem fica do tamanho da primeira, e o ritmo é o do mais rápido, até 60. */
export function comoUmSo(os: readonly Original[], menor = false): Original {
  const dura = os.reduce((s, o) => s + o.dura, 0), deImagem = os.filter((o) => o.video), som = os.some((o) => o.som);
  if (deImagem.length && deImagem.length < os.length) throw new ErroDeConversao('Um deles só tem som. Junte só vídeos, ou só áudios.');
  // O que pesa mais manda na qualidade: pela média, o trecho mais cheio de movimento ficaria em quadradinhos.
  const taxa = Math.max(...os.map((o) => (o.bytes * 8 * (RENDE[o.video ?? ''] ?? 1)) / Math.max(0.1, o.dura)));
  return {
    dura, bytes: menor ? os.reduce((s, o) => s + o.bytes, 0) : (taxa * dura) / 8, largura: deImagem[0]?.largura ?? 0, altura: deImagem[0]?.altura ?? 0, fps: ritmoCerto(Math.min(60, Math.max(1, ...deImagem.map((o) => o.fps)))),
    video: deImagem.length ? 'juntos' : null, som: som ? 'juntos' : null, canais: Math.min(2, Math.max(1, ...os.map((o) => (o.som ? o.canais : 1)))),
  };
}

/** Abaixo disto por ponto, por quadro, o vídeo fica todo em quadradinhos: melhor uma imagem menor. */
const MINIMO = 0.045;
const LADOS = [2160, 1440, 1080, 720, 540, 480, 360, 240];
/** O quanto cada um rende a mais que o H.264. */
const RENDE: Readonly<Record<string, number>> = { hevc: 1.6, vp9: 1.5, av1: 1.9 };
/** As taxas que todo codificador aceita. O do Windows não faz AAC abaixo de 96. */
const TAXAS: Readonly<Record<'mp3' | 'm4a' | 'ogg', readonly number[]>> = { mp3: [320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32], m4a: [192, 160, 128, 96], ogg: [192, 160, 128, 96, 64, 48, 32, 24, 16] };
/** O nome dele por dentro do arquivo. */
const POR_DENTRO: Readonly<Record<'mp3' | 'm4a' | 'ogg', string>> = { mp3: 'mp3', m4a: 'aac', ogg: 'opus' };
const par = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** O pedaço que vai, dentro do que o arquivo tem. */
export function pedacoDe(dura: number, c: Pick<Conversao, 'de' | 'ate'>): { de: number; ate: number } {
  const de = c.de ?? 0, ate = Math.min(dura, c.ate ?? dura);
  if (de >= dura) throw new ErroDeConversao(`Esse arquivo tem ${relogio(dura)}, então não chega em ${relogio(de)}.`);
  return { de, ate };
}
const naoCabe = (mb: number, dura: number, cabem: number, oQue: string): ErroDeConversao => new ErroDeConversao(`Em ${String(mb).replace('.', ',')} MB cabem no máximo uns ${relogio(cabem)} de ${oQue}, e isso tem ${relogio(dura)}. Me diga um trecho, ou um tamanho maior.`);

/** Como fazer: quanto cada segundo pode pesar, e de que tamanho fica a imagem. `aperto`: a última tentativa passou do limite, e esta precisa pesar só esta parte. */
export function planejar(o: Original, c: Conversao, aperto = 1): Plano {
  const { de, ate } = pedacoDe(o.dura, c), dura = Math.max(0.1, ate - de), bits = (c.ateMb ?? 0) * 8_000_000 * 0.96 * aperto, total = (o.bytes * 8) / Math.max(0.1, o.dura), inteiro = de === 0 && ate === o.dura;
  if (c.para !== 'mp4' && c.para !== 'gif') {
    if (!o.som) throw new ErroDeConversao('Esse vídeo não tem som.');
    if (c.para === 'wav') return { video: null, som: { taxa: 0, canais: Math.min(2, o.canais) } };
    const taxas = TAXAS[c.para], igual = o.som === POR_DENTRO[c.para], ja = o.video === null ? total : Infinity;
    if (igual && !c.menor && (!c.ateMb || (aperto === 1 && ja * dura * 1.02 <= bits))) { if (c.mesmo && inteiro) throw new ErroDeConversao(c.ateMb ? 'Esse arquivo já cabe nesse tamanho.' : `Esse arquivo já é ${c.para.toUpperCase()}.`); return { video: null, som: 'copiar' }; }
    const costume = (o.canais === 1 ? 96 : c.para === 'mp3' ? 192 : 160) * 1000, quer = c.ateMb ? Math.min(bits / dura, 320_000) : c.menor ? Math.min(costume / 2, ja / 2) : costume;
    const taxa = taxas.find((t) => t * 1000 <= quer + 1) ?? (c.ateMb ? 0 : taxas.at(-1)!);
    if (!taxa) throw naoCabe(c.ateMb!, dura, bits / (taxas.at(-1)! * 1000), 'som');
    return { video: null, som: { taxa: taxa * 1000, canais: taxa < 64 ? 1 : Math.min(2, o.canais) } };
  }
  if (!o.video) throw new ErroDeConversao('Esse arquivo só tem som. Ele pode virar MP3, M4A, WAV ou OGG.');
  const menorLado = Math.min(o.largura, o.altura), pede = Math.min(menorLado, c.altura ?? menorLado), reduz = pede < menorLado;
  const medida = (lado: number): { largura: number; altura: number } => ({ largura: par((o.largura * lado) / menorLado), altura: par((o.altura * lado) / menorLado) });
  if (c.para === 'gif') {
    if (dura > MAX_GIF_S + 0.5) throw new ErroDeConversao(`Um GIF de ${relogio(dura)} ficaria enorme. Me diga um trecho de até ${MAX_GIF_S} segundos, como "de 0:10 a 0:20".`);
    const m = medida(reduz ? pede : menorLado), escala = reduz ? 1 : Math.min(1, 480 / Math.max(m.largura, m.altura)), jeito = escala * Math.sqrt(aperto);
    return { video: { largura: par(m.largura * jeito), altura: par(m.altura * jeito), fps: Math.min(o.fps, aperto < 0.5 ? 8 : 12), taxa: 0 }, som: null };
  }
  const temSom = o.som !== null && !c.semSom, abreEmTudo = o.video === 'avc' && (!temSom || o.som === 'aac'), pesa = (m: { largura: number; altura: number }, fps: number, porPonto: number): number => m.largura * m.altura * fps * porPonto;
  const som = (taxa: number): Plano['som'] => (temSom ? { taxa, canais: Math.min(2, o.canais) } : null);
  if (c.ateMb) {
    if (aperto === 1 && abreEmTudo && !reduz && total * dura * 1.02 <= bits) { if (c.mesmo && inteiro && !c.semSom) throw new ErroDeConversao('Esse vídeo já cabe nesse tamanho.'); return { video: 'copiar', som: temSom ? 'copiar' : null }; }
    const cada = bits / dura, doSom = temSom ? (cada > 900_000 ? 128_000 : 96_000) : 0, taxa = cada - doSom;
    if (taxa < 60_000) throw naoCabe(c.ateMb, dura, bits / (60_000 + doSom), 'vídeo');
    const lados = [pede, ...LADOS.filter((l) => l < pede)], ritmos = o.fps > 32 ? [o.fps, 30] : [o.fps];
    for (const lado of lados) for (const fps of ritmos) { const m = medida(lado); if (taxa >= pesa(m, fps, MINIMO)) return { video: { ...m, fps, taxa: Math.round(Math.min(taxa, Math.max(pesa(m, fps, 0.2), 200_000))) }, som: som(doSom) }; }
    return { video: { ...medida(lados.at(-1)!), fps: Math.min(o.fps, 24), taxa: Math.round(taxa) }, som: som(doSom) };
  }
  if (c.menor) {
    const m = medida(Math.min(pede, 1080)), parte = (m.largura * m.altura) / (o.largura * o.altura);
    return { video: { ...m, fps: o.fps, taxa: Math.round(Math.max(150_000, Math.min(pesa(m, o.fps, 0.06), total * 0.45 * Math.max(0.5, parte)))) }, som: som(96_000) };
  }
  if (reduz) { const m = medida(pede); return { video: { ...m, fps: o.fps, taxa: Math.round(Math.max(200_000, Math.min(pesa(m, o.fps, 0.1), total * (RENDE[o.video] ?? 1)))) }, som: !temSom ? null : o.som === 'aac' ? 'copiar' : som(160_000) }; }
  if (abreEmTudo && c.mesmo && inteiro && !c.semSom) throw new ErroDeConversao('Esse vídeo já está em MP4, no jeito que abre em tudo. Se você quer ele menor, me diga o tamanho, como "até 20 MB".');
  const m = medida(menorLado);
  return { video: o.video === 'avc' ? 'copiar' : { ...m, fps: o.fps, taxa: Math.round(Math.max(pesa(m, o.fps, 0.03), 300_000, Math.min(pesa(m, o.fps, 0.12), total * (RENDE[o.video] ?? 1)))) }, som: !temSom ? null : o.som === 'aac' ? 'copiar' : som(160_000) };
}

const RITMOS = [24, 25, 30, 48, 50, 60_000 / 1001, 60, 72, 75, 90, 100, 120, 144, 165, 240];
/** Quem grava a tela raramente acerta a conta: 58,7 quadros por segundo é um vídeo de 60. */
export function ritmoCerto(medido: number): number {
  const n = Math.min(240, Math.max(1, medido || 30)), perto = RITMOS.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
  return Math.abs(perto - n) / n < 0.04 ? perto : Math.round(n * 100) / 100;
}

/** Passou do limite: quanto a próxima tentativa pode pesar. */
export const apertar = (aperto: number, saiu: number, ateMb: number): number => aperto * Math.min(0.95, ((ateMb * 1_000_000) / saiu) * 0.97);

// ---------------------------------------------------------------- O que se conta

const virgula = (n: number): string => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n))).replace('.', ',');
/** Como o Windows mostra: 1 MB são 1024 KB. */
export function tamanhoDito(bytes: number): string {
  const kb = bytes / 1024;
  return kb < 1000 ? `${Math.max(1, Math.round(kb))} KB` : kb < 1000 * 1024 ? `${virgula(kb / 1024)} MB` : `${virgula(kb / 1024 / 1024)} GB`;
}
const mbDito = (mb: number): string => (mb >= 1000 ? `${virgula(mb / 1000)} GB` : mb < 1 ? `${Math.round(mb * 1000)} KB` : `${virgula(mb)} MB`);
const trechoDito = (c: Conversao): string => (c.de === undefined && c.ate === undefined ? '' : c.ate === undefined ? ` a partir de ${relogio(c.de!)}` : ` de ${relogio(c.de ?? 0)} a ${relogio(c.ate)}`);
/** "Converter live.mkv para MP4", "Diminuir aula.mp4 para até 20 MB". */
export function tituloDaConversao(p: Readonly<PedidoDeConversao>): string {
  if (p.mais?.length) return `Juntar ${p.mais.length === 1 ? `${p.nome} e ${p.mais[0]!.nome}` : `${p.mais.length + 1} ${soSom(p.para) ? 'áudios' : 'vídeos'}, a partir de ${p.nome}`}${p.ateMb ? `, com até ${mbDito(p.ateMb)}` : p.menor ? ', menor' : ''}${p.altura ? `, em ${p.altura}p` : ''}${p.semSom ? ', sem som' : ''}`;
  const jeito = `${p.altura ? `, em ${p.altura}p` : ''}${p.semSom ? ', sem som' : ''}`, trecho = trechoDito(p), fim = `${jeito}${jeito && trecho ? ',' : ''}${trecho}`;
  if (p.ateMb) return `Deixar ${p.nome} com até ${mbDito(p.ateMb)}${p.mesmo ? '' : `, em ${p.para.toUpperCase()}`}${fim}`;
  if (p.menor) return `Diminuir ${p.nome}${p.mesmo ? '' : `, em ${p.para.toUpperCase()}`}${fim}`;
  return p.mesmo ? `${p.nome}${fim.replace(/^, /, ' ')}` : `Converter ${p.nome} para ${p.para.toUpperCase()}${fim}`;
}
/** O nome do arquivo novo, sem o final: diz o que mudou, para não confundir com o original. */
export const nomeDoConvertido = (base: string, c: Readonly<Conversao>, juntos = false): string => [base, ...(juntos ? ['junto'] : []), ...(c.de !== undefined || c.ate !== undefined ? ['trecho'] : []), ...(c.ateMb || c.menor ? ['menor'] : []), ...(c.altura ? [`${c.altura}p`] : []), ...(c.semSom ? ['sem som'] : [])].join(' - ');
/** Saiu de outro arquivo daqui: "o último vídeo" é o de onde ele saiu, que tem mais qualidade. */
export const jaDiminuido = (nome: string): boolean => / - (?:trecho|menor|\d{3,4}p|sem som)(?: \(?\d{1,3}\)?)?\.\w{2,4}$/.test(nome);
export const jaJunto = (nome: string): boolean => / - junto(?: \(?\d{1,3}\)?)?\.\w{2,4}$/.test(nome);
export const ONDE_SAI: Readonly<Record<'mp4' | 'gif' | 'som', 'Vídeos' | 'Imagens' | 'Músicas'>> = { mp4: 'Vídeos', gif: 'Imagens', som: 'Músicas' };
export const pastaDe = (f: FormatoDeMidia): 'Vídeos' | 'Imagens' | 'Músicas' => ONDE_SAI[f === 'mp4' || f === 'gif' ? f : 'som'];
export function contarConvertido(r: Readonly<Convertido>): string {
  const partes = [tamanhoDito(r.depois), ...(r.largura ? [`${r.largura}x${r.altura}`] : []), relogio(r.dura)];
  return `**${r.nome}**: ${partes.join(', ')}. ${r.juntou ? `Juntei ${r.juntou}, e eles continuam iguais.` : `O original tem ${tamanhoDito(r.antes)} e continua igual.`} Está na pasta Menoli, dentro de ${pastaDe(r.para)}.${r.nota ? ` ${r.nota}` : ''}`;
}

// ---------------------------------------------------------------- O que a pessoa fala

/** "20 MB", "1,5 giga", "discord", "whatsapp". Em MB. Nulo quando não é um tamanho. */
export function lerTamanho(dito: string): number | null {
  const n = normalizar(dito).trim();
  const app = /nitro/.test(n) ? 500 : LIMITES.find(([id]) => (id === 'whatsapp' ? /\b(?:whats(?: ?app)?|zap(?:zap)?|wpp)\b/ : id === 'email' ? /\b(?:e-?mail|gmail|outlook)\b/ : /\bdiscord\b/).test(n))?.[2];
  const m = /(\d{1,5}(?:[.,]\d{1,3})?) ?(k(?:b|ilobytes?)?|m(?:b|ega(?:s|bytes?)?)?|g(?:b|iga(?:s|bytes?)?)?)?\b/.exec(n);
  if (!m) return app ?? null;
  const mb = Number(m[1]!.replace(',', '.')) * (m[2]?.startsWith('k') ? 0.001 : m[2]?.startsWith('g') ? 1000 : 1);
  return mb >= 0.01 && mb <= MAX_MB ? mb : null;
}
/** "a partir de 1:20", "até 0:30", "os primeiros 10 segundos", "de 0:10 a 0:30". Nulo quando não deu para entender. */
export function lerPedaco(dito: string): { de?: number; ate?: number } | null {
  const n = normalizar(dito).trim(), depois = /^(?:so )?(?:a partir|depois) d[eoa] (.+)$|^(?:de|do|da) (.+?) (?:em diante|ate o (?:fim|final)|pra frente)$/.exec(n), antes = /^(?:so )?(?:ate|antes d[eoa]) (.+)$|^(?:so )?(?:os )?primeiros (.+)$/.exec(n);
  const sem = /^(?:sem|tira(?:ndo|r)?|menos|corta(?:ndo|r)?) (?:os )?primeiros (.+)$/.exec(n);
  if (depois ?? sem) { const de = lerHora((depois ?? sem)!.slice(1).find((x) => x !== undefined)!); return de === null ? null : { de }; }
  if (antes) { const ate = lerHora(antes[1] ?? antes[2]!); return ate ? { ate } : null; }
  const t = / (?:a|ao|ate|ate o|ate os) |[-–—]/.test(n) ? lerTrecho(dito) : null;
  return t && t.ate > t.de ? t : null;
}
/** "720p", "4k", "hd". */
export function lerAltura(dito: string): number | null {
  const n = normalizar(dito), m = /(\d{3,4}) ?p?\b/.exec(n);
  if (m) return Number(m[1]) >= 144 && Number(m[1]) <= 4320 ? Number(m[1]) : null;
  return /\b4k\b|\bultra ?hd\b/.test(n) ? 2160 : /\b2k\b|\bquad ?hd\b/.test(n) ? 1440 : /\bfull ?hd\b/.test(n) ? 1080 : /\bhd\b/.test(n) ? 720 : null;
}

/** Junta o que foi pedido, e diz o que não faz sentido antes de abrir o arquivo. */
export function montarConversao(nome: string, p: { para?: string; ateMb?: number | null; menor?: boolean; altura?: number | null; semSom?: boolean; de?: number; ate?: number }, mais: readonly string[] = []): Conversao {
  const som = ehSom(nome), fim = nome.slice(nome.lastIndexOf('.') + 1).toLowerCase(), ja = fim === 'm4v' ? 'mp4' : fim === 'opus' ? 'ogg' : fim;
  const para = FORMATOS.find((f) => f === p.para) ?? (som ? FORMATOS.find((f) => f === ja && f !== 'wav') ?? 'mp3' : 'mp4');
  if (som && !soSom(para)) throw new ErroDeConversao('Esse arquivo só tem som. Ele pode virar MP3, M4A, WAV ou OGG.');
  if (p.semSom && (som || soSom(para))) throw new ErroDeConversao('Sem o som não sobraria nada nesse arquivo.');
  if (mais.length) {
    if (mais.length >= MAX_JUNTAR) throw new ErroDeConversao(`Eu junto até ${MAX_JUNTAR} de uma vez.`);
    if (mais.some((m) => ehSom(m) !== som)) throw new ErroDeConversao('Junte só vídeos, ou só áudios.');
    if (para === 'gif') throw new ErroDeConversao('Juntar em GIF eu não faço. Junte em MP4 e depois peça o GIF de um trecho.');
    if (p.de !== undefined || p.ate !== undefined) throw new ErroDeConversao('Para juntar, eu uso os arquivos inteiros. Apare cada um antes, se precisar.');
  }
  if (para === 'wav' && (p.ateMb || p.menor)) throw new ErroDeConversao('WAV é som sem compressão, e não dá para diminuir. Peça em MP3.');
  if (p.de !== undefined && p.ate !== undefined && p.ate <= p.de) throw new ErroDeConversao('O fim do trecho precisa vir depois do começo.');
  const c: Conversao = { para, ...(p.ateMb ? { ateMb: p.ateMb } : p.menor ? { menor: true as const } : {}), ...(p.altura && !soSom(para) ? { altura: p.altura } : {}), ...(p.semSom && para !== 'gif' ? { semSom: true as const } : {}), ...(p.de ? { de: p.de } : {}), ...(p.ate !== undefined ? { ate: p.ate } : {}), ...(ja === para && !mais.length ? { mesmo: true as const } : {}) };
  if (c.mesmo && soSom(para) && !c.ateMb && !c.menor && c.de === undefined && c.ate === undefined) throw new ErroDeConversao(`Esse arquivo já é ${para.toUpperCase()}.`);
  return c;
}

export interface ConversaoDita { acao: 'converter_midia'; args: { arquivo: string; juntar?: string; para?: FormatoDeMidia; tamanho?: string; altura?: string; trecho?: string; sem_som?: true } }
const NUMERO = '\\d{1,5}(?:[.,]\\d{1,3})? ?(?:kb|mb|gb|megas?|megabytes?|gigas?|gigabytes?)';
const APP = '(?:discord(?: nitro)?|whats(?: ?app)?|zap(?:zap)?|wpp|e-?mail|gmail)';
const HORA = '\\d{1,3}(?::\\d{2}){1,2}|\\d{1,5} ?(?:s|seg|segundos?|m|min|minutos?)(?:(?: e)? ?\\d{1,2} ?(?:s|seg|segundos?)?)?';
const TEM_FIM = /\.(?:mp4|m4v|mov|mkv|webm|mp3|wav|m4a|aac|ogg|opus|flac)$/, ULTIMO = /^(?:o )?(?:meu )?ultimo (?:video|audio)$|^(?:a )?(?:minha )?ultima gravacao$/;
/** "Os últimos 3 vídeos", "os dois últimos áudios": quantos, e do quê. */
export function lerUltimos(dito: string): { quantos: number; som: boolean } | null {
  const n = normalizar(dito).trim(), m = /^(?:os |as |meus |minhas )*(?:(?:ultim[oa]s (\d{1,2}|dois|duas|tres|quatro|cinco|seis))|(?:(\d{1,2}|dois|duas|tres|quatro|cinco|seis) ultim[oa]s)) (videos?|gravacoes|audios?)$/.exec(n);
  if (!m) return null;
  const d = m[1] ?? m[2]!, quantos = Number(d) || ({ dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 } as Record<string, number>)[d]!;
  return quantos >= 2 && quantos <= MAX_JUNTAR ? { quantos, som: m[3]!.startsWith('audio') } : null;
}
/** "a.mp4, b.mp4 e c.mp4", "a.mp4 com o b.mp4". Nulo quando algum não parece um arquivo. */
function lerLista(dito: string): string[] | null {
  const l = dito.split(/\s*[,;]\s*(?:e\s+)?|(?<=\.\w{3,4}["”']?)\s+(?:e|com|mais|depois)\s+/i).map((x) => x.replace(/^(?:e |com |mais |depois )?(?:o |a |os |as )?(?:v[ií]deos? |[aá]udios? |arquivos? |grava[cç][aã]o )?(?=\S.*\.\w{3,4}["”']?$)/i, '').replace(/^["“']|["”']$/g, '').trim()).filter(Boolean);
  return l.length >= 2 && l.length <= MAX_JUNTAR && l.every((x) => TEM_FIM.test(normalizar(x))) ? l : null;
}
/** "Junta o intro.mp4 com o aula.mp4", "junta os últimos 3 vídeos em um só". */
function interpretarJuncao(cru: string): ConversaoDita | null {
  const m = /^(?:junta|junte|juntar|emenda|emende|emendar|une|una|unir|gruda|grude|cola|cole) (.+)$/i.exec(cru);
  if (!m) return null;
  let resto = m[1]!.replace(/,? (?:em|num|para|pra) (?:um |uma )?(?:(?:v[ií]deo|[aá]udio|arquivo) )?(?:s[oó]|[uú]nico)(?: (?:v[ií]deo|[aá]udio|arquivo))?$/i, ''), para: FormatoDeMidia | undefined;
  const f = /,? (?:em|para|pra|como)(?: um)? \.?(mp4|mp3|m4a|wav|ogg)$/i.exec(resto);
  if (f) { para = f[1]!.toLowerCase() as FormatoDeMidia; resto = resto.slice(0, f.index); }
  const args = para ? { para } : {};
  if (lerUltimos(resto)) return { acao: 'converter_midia', args: { arquivo: resto.replace(/^(?:os|as) /i, ''), ...args } };
  const l = lerLista(resto.replace(/^(?:os |as )?(?:v[ií]deos|[aá]udios|arquivos|grava[cç][oõ]es) /i, ''));
  return l && { acao: 'converter_midia', args: { arquivo: l[0]!, juntar: l.slice(1).join('; '), ...args } };
}
/**
 * "Converte o video.mkv pra mp4", "deixa a aula.mp4 com menos de 20 MB", "diminui o último vídeo pra caber no Discord", "extrai o áudio do aula.mp4", "faz um gif do jogo.mp4 de 0:10 a 0:15".
 * O que não ficar claro é com a IA.
 */
export function interpretarConversao(texto: string): ConversaoDita | null {
  let cru = semGentileza(limparPontas(texto.normalize('NFC')), true), n = normalizar(cru);
  if (cru.length !== n.length || n.length > 600) return null;
  const junta = interpretarJuncao(cru);
  if (junta ?? n.length > 300) return junta;
  const fora = (r: RegExp): RegExpExecArray | null => { const m = r.exec(n); if (m) { cru = cru.slice(0, m.index) + cru.slice(m.index + m[0].length); n = n.slice(0, m.index) + n.slice(m.index + m[0].length); } return m; };
  const args: Omit<ConversaoDita['args'], 'arquivo'> = {};
  const tira = fora(/^(?:tira|tire|tirar|remove|remova) (?:o |todo o )?(?:som|audio) (?=d[oae] )/), extrai = !tira && fora(/^(?:extrai|extraia|extrair|separa|pega|salva|quero|faz|faca|gera|cria) (?:so )?(?:o |um )?(?:(audio|som)|(mp3|m4a|wav|ogg)) (?=d[oae] )/), gif = !tira && !extrai && fora(/^(?:faz|faca|cria|crie|gera|gere|monta|quero) (?:um )?gif (?=d[oae] )/);
  const troca = !tira && !extrai && !gif && fora(/^(?:converte|converta|converter|transforma|transforme|transformar|passa|passe|passar|exporta|muda|mude) /), encolhe = !tira && !extrai && !gif && !troca && fora(/^(?:diminui|diminua|diminuir|comprime|comprima|comprimir|reduz|reduza|reduzir|encolhe|encolha|compacta|compacte|compactar) /), deixa = !tira && !extrai && !gif && !troca && !encolhe && fora(/^(?:deixa|deixe|deixar|coloca|coloque|poe|faz|faca) /);
  if (!tira && !extrai && !gif && !troca && !encolhe && !deixa) return null;
  if (tira ?? extrai ?? gif) fora(/^d[oae] /);
  if (encolhe) fora(/^(?:o |a )?(?:tamanho|peso|resolucao|qualidade) d[oae] /);
  for (let achou = true, vez = 0; achou && vez < 6; vez++) {
    const formato = fora(/,? (?:para|pra|pro|em|no formato|como)(?: um| o)?(?: formato| arquivo)? \.?(mp4|mp3|m4a|wav|ogg|gif|audio|som)$/);
    if (formato) { args.para = formato[1] === 'audio' || formato[1] === 'som' ? 'mp3' : formato[1] as FormatoDeMidia; continue; }
    const tamanho = fora(new RegExp(`,? (?:(?:para|pra|pro|ate|com|em|a|de|que|abaixo|menos|no maximo|maximo|ficar|fique|tenha|caber|caiba) )+(${NUMERO})(?: no maximo)?$`)) ?? fora(new RegExp(`,? (?:(?:(?:para|pra|que|ate) )?(?:eu )?(?:caber|caiba|mandar|enviar|subir|postar) (?:no|pelo|em um|por)${troca || encolhe ? `|(?:para|pra|pro)(?: o)?` : ''}) (${APP})$`));
    if (tamanho) { args.tamanho = tamanho[1]!; continue; }
    if (fora(new RegExp(`(?<=\\d ?[a-z]{1,9}) (?:para|pra|pro)(?: o)? ${APP}$`))) continue;
    const altura = fora(/,? (?:para|pra|em|com|a) (\d{3,4} ?p|4k|full ?hd|hd)$/);
    if (altura) { args.altura = altura[1]!; continue; }
    const trecho = fora(new RegExp(`,? (?:so )?(?:de|do minuto|dos) (${HORA}) (?:a|ate|ao) (${HORA})$`));
    if (trecho) { args.trecho = `${trecho[1]!} a ${trecho[2]!}`; continue; }
    if (fora(/,? sem (?:o )?(?:som|audio)$/)) { args.sem_som = true; continue; }
    if (fora(/,? (?:bem )?(?:menor|mais leve)$/)) { args.tamanho ??= 'menor'; continue; }
    achou = false;
  }
  if (encolhe && !args.tamanho && !args.altura) args.tamanho = 'menor';
  if (extrai) args.para ??= extrai[2] as FormatoDeMidia | undefined ?? 'mp3';
  if (gif) args.para = 'gif';
  if (tira) { if (args.para === undefined) args.sem_som = true; else if (!soSom(args.para)) return null; }
  if (!Object.keys(args).length) return null;
  const arquivo = limparPontas(cru).replace(/^["“']|["”']$/g, '').replace(/^(?:o|a|esse|este|meu) (?=\S)/i, '').replace(/^(?:v[ií]deo|[aá]udio|arquivo|grava[cç][aã]o) (?=\S.*\.\w{3,4}$)/i, '').trim(), limpo = normalizar(arquivo);
  // "O volume do video.mp4" é outra coisa, e sem um nome de arquivo ou "último vídeo" quem decide é a IA.
  if (!(TEM_FIM.test(limpo) || ULTIMO.test(limpo)) || /^(?:volume|brilho|velocidade|nome|titulo|comeco|final|fim|inicio|capa|legenda|cor|fundo) d[oae] /.test(limpo) || / e (?:o |a )?\S+\.\w{3,4}$/.test(limpo)) return null;
  return { acao: 'converter_midia', args: { arquivo, ...args } };
}
