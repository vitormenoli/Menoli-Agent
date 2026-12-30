import { normalizar } from './texto';

/** Voz do Google pela mesma chave do Gemini. O texto de cada fala vai para lá, então só entra quando a pessoa escolhe. */
export const PROVEDOR_VOZ_GOOGLE = 'gemini';
export const MODELO_VOZ_GOOGLE = 'gemini-3.8-flash-lite-tts';
export const VOZ_GOOGLE_PADRAO = 'Kore';

/** Nomes e jeitos da página do Google. Ela não diz quais são de homem ou de mulher, e nós também não chutamos. */
export const VOZES_GOOGLE: ReadonlyArray<{ id: string; jeito: string }> = ([
  ['Zephyr', 'brilhante'], ['Puck', 'animada'], ['Charon', 'informativa'], ['Kore', 'firme'], ['Fenrir', 'empolgada'], ['Leda', 'jovem'], ['Orus', 'firme'], ['Aoede', 'leve'], ['Callirrhoe', 'tranquila'], ['Autonoe', 'brilhante'],
  ['Enceladus', 'sussurrada'], ['Iapetus', 'clara'], ['Umbriel', 'tranquila'], ['Algieba', 'suave'], ['Despina', 'suave'], ['Erinome', 'clara'], ['Algenib', 'rouca'], ['Rasalgethi', 'informativa'], ['Laomedeia', 'animada'], ['Achernar', 'macia'],
  ['Alnilam', 'firme'], ['Schedar', 'equilibrada'], ['Gacrux', 'madura'], ['Pulcherrima', 'direta'], ['Achird', 'amigável'], ['Zubenelgenubi', 'casual'], ['Vindemiatrix', 'gentil'], ['Sadachbia', 'viva'], ['Sadaltager', 'entendida'], ['Sulafat', 'calorosa'],
] as const).map(([id, jeito]) => ({ id, jeito }));

export const ehModeloDeVoz = (m: string): boolean => /^[\w.-]{1,120}$/.test(m) && /(?:^|[-.])tts(?:[-.]|$)/i.test(m);
/** O que aparece na lista do Gemini e não serve para conversar por texto. */
export const conversaPorTexto = (m: string): boolean => !/tts|live|transcri|embedding|image|imagen|veo|lyria|audio|robotics|computer-use|(?:^|\/)aqa$/i.test(m);

export const falouDoGoogle = (texto: string): boolean => /\b(?:google|gemini)\b/.test(normalizar(texto));

/** Voz do Google pedida na frase: pelo nome sempre; por "outra" ou pelo jeito, só quando o assunto já é o Google. */
export function acharVozGoogle(texto: string, atual: string, usando: boolean): string | null {
  const n = normalizar(texto);
  const palavras = new Set(n.match(/[a-z]+/g) ?? []);
  const nome = VOZES_GOOGLE.find((v) => palavras.has(normalizar(v.id)));
  if (nome) return nome.id;
  const citou = falouDoGoogle(texto);
  if (!citou && !usando) return null;
  if (/\b(?:outra|proxima|diferente)\b/.test(n)) return VOZES_GOOGLE[(VOZES_GOOGLE.findIndex((v) => v.id === atual) + 1) % VOZES_GOOGLE.length]!.id;
  if (!citou) return null;
  return VOZES_GOOGLE.find((v) => palavras.has(normalizar(v.jeito)))?.id ?? atual;
}

/** O texto do Google não vai para a tela nem para o log: só uma explicação nossa. */
export function porqueNaoFalou(status: number, razao = ''): string {
  if (status === 401 || status === 403 || /api.?key/i.test(razao)) return 'O Google não aceitou a sua chave.';
  if (status === 429) return 'O limite de voz da sua conta do Google acabou por agora.';
  if (status === 404) return 'A sua conta do Google não tem este modelo de voz.';
  return status ? 'O Google não conseguiu gerar a voz.' : 'Não consegui falar com o Google.';
}
