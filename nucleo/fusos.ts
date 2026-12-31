import { normalizar } from './texto';

/** A hora em outro lugar sai do próprio aparelho, sem internet. */
const LUGARES: Record<string, string> = {
  'America/Sao_Paulo': 'brasilia|sao paulo|rio de janeiro|brasil|minas gerais|belo horizonte|curitiba|porto alegre|salvador|recife|fortaleza', 'America/Manaus': 'manaus|amazonas', 'America/Cuiaba': 'cuiaba|mato grosso',
  'America/Campo_Grande': 'campo grande|mato grosso do sul', 'America/Rio_Branco': 'acre|rio branco', 'America/Porto_Velho': 'rondonia|porto velho', 'America/Boa_Vista': 'roraima|boa vista', 'America/Noronha': 'fernando de noronha|noronha',
  'America/New_York': 'nova york|nova iorque|new york|miami|orlando|boston|washington|atlanta|flórida|florida', 'America/Chicago': 'chicago|texas|dallas|houston', 'America/Denver': 'denver', 'America/Los_Angeles': 'los angeles|california|sao francisco|san francisco|las vegas|seattle|vale do silicio',
  'America/Toronto': 'toronto|montreal|ottawa', 'America/Vancouver': 'vancouver', 'America/Mexico_City': 'mexico|cidade do mexico', 'America/Argentina/Buenos_Aires': 'argentina|buenos aires', 'America/Santiago': 'chile|santiago', 'America/Montevideo': 'uruguai|montevideu',
  'America/Asuncion': 'paraguai|assuncao', 'America/La_Paz': 'bolivia|la paz', 'America/Lima': 'peru|lima', 'America/Bogota': 'colombia|bogota', 'America/Caracas': 'venezuela|caracas',
  'Europe/Lisbon': 'portugal|lisboa|porto', 'Europe/London': 'londres|inglaterra|reino unido', 'Europe/Dublin': 'irlanda|dublin', 'Europe/Madrid': 'espanha|madri|madrid|barcelona', 'Europe/Paris': 'franca|paris', 'Europe/Berlin': 'alemanha|berlim|munique',
  'Europe/Rome': 'italia|roma|milao', 'Europe/Amsterdam': 'holanda|amsterda|amsterdam', 'Europe/Brussels': 'belgica|bruxelas', 'Europe/Zurich': 'suica|zurique|genebra', 'Europe/Vienna': 'austria|viena', 'Europe/Stockholm': 'suecia|estocolmo', 'Europe/Oslo': 'noruega|oslo',
  'Europe/Copenhagen': 'dinamarca|copenhague', 'Europe/Helsinki': 'finlandia|helsinque', 'Europe/Warsaw': 'polonia|varsovia', 'Europe/Athens': 'grecia|atenas', 'Europe/Istanbul': 'turquia|istambul', 'Europe/Kiev': 'ucrania|kiev', 'Europe/Moscow': 'moscou',
  'Africa/Luanda': 'angola|luanda', 'Africa/Maputo': 'mocambique|maputo', 'Africa/Johannesburg': 'africa do sul|joanesburgo|cidade do cabo', 'Africa/Cairo': 'egito|cairo', 'Atlantic/Cape_Verde': 'cabo verde',
  'Asia/Jerusalem': 'israel|jerusalem|tel aviv', 'Asia/Dubai': 'dubai|emirados arabes|abu dhabi', 'Asia/Qatar': 'catar|qatar|doha', 'Asia/Riyadh': 'arabia saudita|riad', 'Asia/Kolkata': 'india|nova deli|mumbai', 'Asia/Bangkok': 'tailandia|bangkok',
  'Asia/Singapore': 'singapura|cingapura', 'Asia/Hong_Kong': 'hong kong', 'Asia/Shanghai': 'china|pequim|xangai|shenzhen', 'Asia/Taipei': 'taiwan|taipe', 'Asia/Tokyo': 'japao|toquio|osaka', 'Asia/Seoul': 'coreia|coreia do sul|seul',
  'Australia/Sydney': 'sydney|melbourne', 'Pacific/Auckland': 'nova zelandia|auckland',
};
const FUSO = new Map(Object.entries(LUGARES).flatMap(([fuso, nomes]) => nomes.split('|').map((n) => [normalizar(n), fuso] as const)));
/** Um país com vários horários não tem uma resposta só. */
const VARIOS: Record<string, string> = { 'estados unidos': 'Nova York ou Los Angeles', eua: 'Nova York ou Los Angeles', canada: 'Toronto ou Vancouver', australia: 'Sydney', russia: 'Moscou', europa: 'Lisboa, Londres ou Paris' };

const limpo = (lugar: string): string => normalizar(lugar).replace(/^(?:em|n[oa]s?|o|a|os|as|la)\s+/, '').replace(/[?.! ]+$/, '');
export const conheceLugar = (lugar: string): boolean => FUSO.has(limpo(lugar)) || limpo(lugar) in VARIOS;

function partes(fuso: string, d: Date): { hora: number; minuto: number; dia: string; utc: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return { hora: p.hour!, minuto: p.minute!, dia: d.toLocaleDateString('pt-BR', { timeZone: fuso, weekday: 'long' }), utc: Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) };
}

/** Null quando o lugar não está na lista. */
export function falarHoraEm(lugar: string, agora: Date): string | null {
  const nome = limpo(lugar);
  if (VARIOS[nome]) return `Esse lugar tem mais de um horário. Diga a cidade, como ${VARIOS[nome]}.`;
  const fuso = FUSO.get(nome);
  if (!fuso) return null;
  const la = partes(fuso, agora);
  const aqui = Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate(), agora.getHours(), agora.getMinutes());
  const min = Math.round((la.utc - aqui) / 60_000);
  const h = Math.floor(Math.abs(min) / 60);
  const m = Math.abs(min) % 60;
  const quanto = [h ? `${h} hora${h > 1 ? 's' : ''}` : '', m ? `${m} minutos` : ''].filter(Boolean).join(' e ');
  const titulo = lugar.replace(/^(?:em|n[oa]s?)\s+/i, '').replace(/[?.! ]+$/, '');
  return `${titulo[0]!.toUpperCase()}${titulo.slice(1)}: ${la.hora}h${la.minuto ? String(la.minuto).padStart(2, '0') : ''} de ${la.dia}, ${min === 0 ? 'o mesmo horário daqui' : `${quanto} ${min > 0 ? 'à frente' : 'atrás'} daqui`}.`;
}

export function interpretarHoraEm(texto: string): { acao: 'que_horas'; args: { lugar: string } } | null {
  const m = /^(?:e |agora )?(?:que horas?(?: (?:sao|e|tem))?|qual (?:e )?(?:a |o )?(?:hora|horario))(?: agora)? ((?:em|n[oa]s?|la (?:em|n[oa]s?)) .+?)(?: agora)?[?.! ]*$/.exec(normalizar(texto));
  if (!m || !conheceLugar(m[1]!.replace(/^la /, ''))) return null;
  // O nome volta com os acentos de quem escreveu.
  const quer = m[1]!.replace(/^la /, '').replace(/^(?:em|n[oa]s?) /, '').split(' ').length;
  const palavras = texto.trim().replace(/[?.!\s]+$/, '').replace(/\s+agora$/i, '').split(/\s+/);
  return { acao: 'que_horas', args: { lugar: palavras.slice(-quer).join(' ') } };
}
