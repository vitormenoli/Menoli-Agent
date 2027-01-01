import { normalizar } from './texto';

/** Os atalhos que valem no computador inteiro, mesmo com outro programa na frente. Vazio: desligado. */
export interface ConfigTeclas { /** Abre o microfone. */ falar: string; /** Abre a barra rápida. */ barra: string }
/** Quais estão valendo agora. Falso quando outro programa chegou antes. */
export type EstadoDasTeclas = Record<keyof ConfigTeclas, boolean>;
export const TECLAS: ConfigTeclas = { falar: 'Control+Alt+M', barra: 'Control+Alt+Enter' };

const MODIFICADORES = ['Control', 'Alt', 'Shift', 'Super'] as const;
type Modificador = (typeof MODIFICADORES)[number];
const DITOS: Record<string, Modificador> = {
  control: 'Control', ctrl: 'Control', controle: 'Control', ctl: 'Control', alt: 'Alt', option: 'Alt', opcao: 'Alt', altgr: 'Alt', shift: 'Shift',
  super: 'Super', win: 'Super', windows: 'Super', cmd: 'Super', command: 'Super', comando: 'Super', meta: 'Super',
};
const ESPECIAIS: Record<string, string> = { espaco: 'Space', space: 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' };
const NOMES: Record<string, string> = { Space: 'Espaço', PageUp: 'Page Up', PageDown: 'Page Down' };

const NAO_ENTENDI = 'Diga as teclas juntas, como "Ctrl Alt K".';

/** Deixa as teclas sempre no mesmo formato, o que o aplicativo entende. */
export function lerTeclas(texto: string): { teclas: string } | { erro: string } {
  const partes = normalizar(texto).replace(/\bpage (up|down)\b/g, 'page$1').replace(/\bf (\d{1,2})\b/g, 'f$1').match(/[a-z0-9]+/g) ?? [];
  const mods = new Set<Modificador>();
  let tecla = '';
  for (const [i, p] of partes.entries()) {
    const mod = Object.hasOwn(DITOS, p) ? DITOS[p]! : null;
    if (mod) { mods.add(mod); continue; }
    // "Ctrl mais Alt e K". No fim, E e A são a própria tecla.
    if (i < partes.length - 1 && /^(?:mais|e|a|o)$/.test(p)) continue;
    const nova = Object.hasOwn(ESPECIAIS, p) ? ESPECIAIS[p]! : /^(?:[a-z0-9]|f(?:[1-9]|1\d|2[0-4]))$/.test(p) ? p.toUpperCase() : '';
    if (!nova || tecla) return { erro: NAO_ENTENDI };
    tecla = nova;
  }
  if (!tecla) return { erro: mods.size ? 'Falta uma tecla depois de Ctrl, Alt ou Shift.' : NAO_ENTENDI };
  const fortes = [...mods].filter((m) => m !== 'Shift').length;
  const f = /^F(\d+)$/.exec(tecla);
  if (tecla === 'F4' && mods.size === 1 && fortes) return { erro: 'Esse atalho já fecha janelas. Escolha outro.' };
  // O atalho vale em todo programa: com uma tecla só, a pessoa perderia o Ctrl+C ou a letra.
  const basta = f ? Number(f[1]) > 12 || fortes > 0 : tecla === 'Space' ? fortes > 0 : mods.size > 1 && fortes > 0;
  if (!basta) return { erro: 'Use pelo menos duas destas antes da tecla: Ctrl, Alt e Shift. Assim ele não atrapalha os outros programas.' };
  return { teclas: [...MODIFICADORES.filter((m) => mods.has(m)), tecla].join('+') };
}

/** O que a pessoa apertou no campo das configurações. Vazio enquanto só há Ctrl, Alt ou Shift. */
export function teclasDoEvento(e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>): string {
  const t = /^(?:Key([A-Z])|Digit(\d)|(F\d{1,2})|(?:Numpad)?(Enter)|(Space|Tab|Insert|Home|End|PageUp|PageDown))$/.exec(e.code);
  const tecla = t && (t[1] ?? t[2] ?? t[3] ?? t[4] ?? t[5]);
  return tecla ? [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', tecla].filter(Boolean).join('+') : '';
}

/** Como a pessoa lê: "Ctrl+Alt+Enter". */
export function nomeDasTeclas(teclas: string, mac = false): string {
  const nomes: Record<string, string> = mac ? { Alt: 'Option', Super: 'Command' } : { Control: 'Ctrl', Super: 'Win' };
  return teclas.split('+').map((p) => nomes[p] ?? NOMES[p] ?? p).join('+');
}

export function juntarTeclas(m: Record<string, unknown>, atual: ConfigTeclas): ConfigTeclas {
  const uma = (v: unknown, antes: string): string => {
    if (typeof v !== 'string') return antes;
    if (v.trim() === '') return '';
    const r = lerTeclas(v.slice(0, 60));
    return 'teclas' in r ? r.teclas : antes;
  };
  const novo = { falar: uma(m.falar, atual.falar), barra: uma(m.barra, atual.barra) };
  // As duas iguais não dá: fica como estava.
  return novo.falar !== '' && novo.falar === novo.barra ? { ...atual } : novo;
}

const BARRA = '(?:barra(?: rapida)?|barrinha)';
const PARTE = `(?:atalho|teclas?|combinacao)`;
/** "Abre a barra rápida", "muda o atalho da barra para Ctrl Alt K", "tira o atalho de falar". */
export function interpretarTeclas(texto: string): { args: { opcao: 'atalho' | 'janela'; valor: string } } | null {
  const n = normalizar(texto).replace(/[.!?]+$/, '').trim();
  if (new RegExp(`^(?:abre|abra|abrir|mostra|mostre|chama|chame) (?:a |sua |tua )?(?:barra rapida|barrinha rapida)$`).test(n)) return { args: { opcao: 'janela', valor: 'barra' } };
  const m = new RegExp(`^(?:mud[ae]|mudar|troc[ae]|troque|trocar|coloc[ae]|coloque|poe|bot[ae]|defin[ae]|us[ae]|tir[ae]|tirar|deslig[ae]|desligue|remov[ae]|volt[ae]) (?:o |as? )?${PARTE} (?:d[aeo]s? |para |pra )?(?:abrir |chamar )?(?:a |o )?(${BARRA}|falar|fala|microfone|mic|voz|ouvir)\\b(.*)$`).exec(n);
  if (!m) return null;
  const qual = new RegExp(`^${BARRA}$`).test(m[1]!) ? 'barra' : 'falar';
  const resto = m[2]!.replace(/^ (?:para|pra|por|em|como|com)\b(?: [oa]\b)?/, '').trim();
  if (/^(?:tir|deslig|remov)/.test(n)) return resto ? null : { args: { opcao: 'atalho', valor: `${qual}: nenhum` } };
  if (/^volt/.test(n)) return { args: { opcao: 'atalho', valor: `${qual}: normal` } };
  return resto ? { args: { opcao: 'atalho', valor: `${qual}: ${resto}` } } : null;
}

/** O valor que `ajustar` recebe: "barra: ctrl alt k". Também como a IA costuma mandar. */
export function lerMudancaDeTeclas(valor: string): { qual: keyof ConfigTeclas; teclas: string } | { erro: string } {
  const n = normalizar(valor);
  const qual = /\bbarr(?:a|inha)\b/.test(n) ? 'barra' : /\b(?:falar|fala|microfone|mic|voz|ouvir)\b/.test(n) ? 'falar' : null;
  if (!qual) return { erro: 'Diga qual atalho: o da barra rápida ou o de falar.' };
  const resto = n.replace(/\b(?:barr(?:a|inha)|rapida|falar|fala|microfone|mic|voz|ouvir|atalho|teclas?|para|pra|d[aeo])\b|:/g, ' ').trim();
  if (/^(?:nenhuma?|nada|sem|nao|desliga\w*|tira\w*)$/.test(resto)) return { qual, teclas: '' };
  if (/^(?:normal|padrao|de fabrica|original)$/.test(resto)) return { qual, teclas: TECLAS[qual] };
  const r = lerTeclas(resto);
  return 'teclas' in r ? { qual, teclas: r.teclas } : r;
}
