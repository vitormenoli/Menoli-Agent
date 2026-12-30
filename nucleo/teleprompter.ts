import { limparPontas, normalizar, semGentileza } from './texto';
import type { Faixa } from './ajustes';

export interface ConfigTeleprompter { /** 1 é uma fala calma, de 130 palavras por minuto. */ velocidade: number; tamanho: number; espelhar: boolean; seguirVoz: boolean }
export const TELEPROMPTER: ConfigTeleprompter = { velocidade: 1, tamanho: 1, espelhar: false, seguirVoz: false };
export const RITMO: Faixa = { min: 0.3, max: 2.5, passo: 0.15, normal: 1 };
export const LETRA: Faixa = { min: 0.5, max: 2, passo: 0.2, normal: 1 };
export const PALAVRAS_POR_MINUTO = 130;
export const MAX_ROTEIRO = 120_000;

/** Tira as marcas do Markdown e junta a linha que só quebrou na margem. Cada item é um parágrafo, já em palavras. */
export function paragrafosDoRoteiro(texto: string): string[][] {
  const saida: string[] = [];
  let aberto = false;
  for (const crua of texto.slice(0, MAX_ROTEIRO).replace(/\r\n?/g, '\n').replace(/[\u00ad\u200b\ufeff]/g, '').split('\n')) {
    const l = crua.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*(?:#{1,6}\s+|>\s?|[-*•]\s+)/, '').replace(/\*\*|__|`/g, '').trim();
    if (!/[\p{L}\p{N}]/u.test(l)) { aberto = false; continue; }
    const novo = /^\s*(?:#{1,6}\s|>|[-*•]\s|\d+[.)]\s)/.test(crua);
    if (aberto && !novo) saida[saida.length - 1] += ` ${l}`; else saida.push(l);
    aberto = l.length >= 45 && !/[.!?…:]$/.test(l);
  }
  return saida.map((p) => p.split(/\s+/));
}

/** A palavra como ela soa, para comparar com o que foi ouvido. Um travessão solto vira vazio. */
export const palavraLimpa = (p: string): string => normalizar(p).replace(/[^\p{L}\p{N}]/gu, '');
const palavras = (t: string): string[] => t.split(/\s+/).map(palavraLimpa).filter(Boolean);

/**
 * Onde a pessoa está no roteiro, pela última coisa que ela falou. Devolve o índice da próxima palavra, ou nulo quando
 * ela saiu do texto. Procura perto de onde estava, então uma frase repetida no roteiro não faz a tela pular longe.
 */
export function acharNoRoteiro(roteiro: readonly string[], onde: number, ouvido: string): number | null {
  const todas = palavras(ouvido);
  const fim = todas.slice(-10);
  if (!fim.length) return null;
  if (fim.length < 3) {
    // Uma ou duas palavras só valem se são exatamente as próximas.
    let j = onde;
    for (const p of fim) { while (j < roteiro.length && !roteiro[j]) j++; if (roteiro[j++] !== p) return null; }
    return j;
  }
  let melhor: { fim: number; nota: number } | null = null;
  for (let e = Math.max(1, onde - 40); e <= Math.min(roteiro.length, onde + 50 + Math.ceil(todas.length * 1.4)); e++) {
    if (roteiro[e - 1] !== fim.at(-1) && roteiro[e - 1] !== fim.at(-2)) continue;
    let j = e - 1;
    let certas = 0;
    for (let i = fim.length - 1; i >= 0; i--) {
      // O reconhecedor come ou troca uma palavra de vez em quando.
      for (let pulo = 0; pulo <= 2 && j - pulo >= 0; pulo++) if (roteiro[j - pulo] === fim[i]) { certas++; j -= pulo + 1; break; }
    }
    if (certas < Math.max(2, Math.ceil(fim.length * 0.6))) continue;
    const nota = certas - Math.abs(e - onde) * 0.03;
    if (!melhor || nota > melhor.nota) melhor = { fim: e, nota };
  }
  return melhor?.fim ?? null;
}

/** O ouvido é a continuação do texto, e não uma ordem: "Continua." também pode estar escrito no roteiro. */
export function estaNoRoteiro(roteiro: readonly string[], onde: number, ouvido: string): boolean {
  const p = palavras(ouvido);
  const perto = roteiro.slice(Math.max(0, onde - 6), onde + 16 + p.length).filter(Boolean);
  return p.length > 0 && perto.some((_, i) => p.every((x, k) => perto[i + k] === x));
}

export type OrdemDoTeleprompter = 'pausar' | 'continuar' | 'fechar' | 'inicio' | 'voltar' | 'avancar' | 'rapido' | 'devagar' | 'maior' | 'menor' | 'espelhar' | 'desespelhar' | 'seguir' | 'nao_seguir';
const DELE = '(?: (?:o|do|no) (?:teleprompter|roteiro|texto))?';
const POUCO = '(?:um pouco |um pouquinho |bem )?';
const ORDENS: ReadonlyArray<readonly [OrdemDoTeleprompter, RegExp]> = [
  ['fechar', /^(?:fecha|feche|fechar|encerra|encerre|sai|saia|sair|tira|tire)(?: (?:o|do))? (?:teleprompter|roteiro)$/],
  ['seguir', /^(?:(?:segue|siga|seguir|acompanha|acompanhe|rola com|rola conforme) (?:a )?minha (?:voz|fala)|(?:me )?(?:acompanha|segue) enquanto eu (?:falo|leio))$/],
  ['nao_seguir', /^(?:para de|pare de|nao) (?:seguir|segue|siga|acompanhar|acompanha) (?:a )?minha (?:voz|fala)$/],
  ['pausar', new RegExp(`^(?:pausa|pause|pausar|para|pare|parar|segura|congela)${DELE}$|^para de (?:rolar|descer)$`)],
  ['continuar', new RegExp(`^(?:pode )?(?:continua|continue|continuar|retoma|retome|segue|rola|role|solta|comeca|comece|comecar)${DELE}$|^volta a (?:rolar|descer)$`)],
  ['inicio', new RegExp(`^(?:volta|volte|vai|voltar)(?: (?:pro|para o|ao|do))? (?:comeco|inicio)${DELE}$|^(?:recomeca|recomece)${DELE}$|^do (?:comeco|inicio)$`)],
  ['voltar', /^(?:volta|volte|sobe|suba)(?: (?:um pouco|um pouquinho|uma frase|um paragrafo|mais))?$/],
  ['avancar', /^(?:avanca|avance|pula|pule|desce|desca)(?: (?:um pouco|um pouquinho|uma frase|um paragrafo|mais))?$/],
  ['rapido', new RegExp(`^(?:(?:vai|rola|role|teleprompter) )?${POUCO}mais (?:rapido|depressa)$|^acelera(?: um pouco)?$`)],
  ['devagar', new RegExp(`^(?:(?:vai|rola|role|teleprompter) )?${POUCO}mais (?:devagar|lento|calma)$|^desacelera(?: um pouco)?$`)],
  ['maior', new RegExp(`^(?:aumenta|aumente) (?:a letra|o texto|a fonte)$|^(?:letra|texto|fonte) ${POUCO}maior(?:es)?$`)],
  ['menor', new RegExp(`^(?:diminui|diminua) (?:a letra|o texto|a fonte)$|^(?:letra|texto|fonte) ${POUCO}menor(?:es)?$`)],
  ['desespelhar', /^(?:desespelha|desespelhe|(?:tira|tire|desliga|desligue) o espelho|para de espelhar|sem espelho)$/],
  ['espelhar', new RegExp(`^(?:espelha|espelhe|espelhar)${DELE}$|^(?:liga|ligue) o espelho$`)],
];

/** Só vale com o teleprompter aberto, e a frase inteira tem que ser a ordem. */
export function ordemDoTeleprompter(texto: string): OrdemDoTeleprompter | null {
  const n = normalizar(semGentileza(limparPontas(texto), true));
  return ORDENS.find(([, re]) => re.test(n))?.[0] ?? null;
}

const NOME = '(?:tele ?prompter|teleprompt|tele ?pronter)';
const ABRE = `(?:(?:abr[ae]|abrir|liga|ligue|mostra|mostre|coloca|coloque|bota|bote|poe|quero|usa|use) )?(?:o |um |no )?${NOME}`;
const COLADO = /^(?:(?:o |esse |este )?(?:texto |roteiro )?(?:que|q) (?:eu )?(?:acabei de colar|colei)|(?:o |esse |este )(?:texto|roteiro|anexo)(?: colado| aqui| ai)?|isso(?: aqui| ai)?|(?:o )?(?:texto |roteiro )?colado)$/;

/** Nulo quando não é com o teleprompter. `alvo` vazio: abriu sem dizer o roteiro. */
function alvoDoTeleprompter(texto: string): { alvo: string } | null {
  const limpo = semGentileza(limparPontas(texto.normalize('NFC')), true);
  const n = normalizar(limpo);
  const m = new RegExp(`^${ABRE}(?=$| )(?: (?:com|pro|para o|do)(?= ))?`).exec(n);
  if (m) {
    const resto = limpo.slice(m[0].length).trim();
    // "teleprompter mais rápido" é ajuste, e só entra aqui o que veio depois de "com".
    return !resto || / (?:com|pro|para o|do)$/.test(m[0]) ? { alvo: resto } : null;
  }
  const f = new RegExp(`^(?:abr[ae]|coloca|coloque|bota|bote|poe|mostra|mostre|joga) (.+) (?:no|em um|num) ${NOME}$`).exec(n);
  return f ? { alvo: limpo.slice(n.indexOf(f[1]!), n.indexOf(f[1]!) + f[1]!.length) } : null;
}

/** O texto está colado nesta tela, então ela resolve sozinha e ele nem sai daqui. */
export function pedeColadoNoTeleprompter(texto: string, naFrente: boolean): boolean {
  const a = alvoDoTeleprompter(texto);
  return a !== null && (COLADO.test(normalizar(a.alvo)) || (!a.alvo && naFrente));
}

export function interpretarTeleprompter(texto: string): { acao: 'abrir_teleprompter'; args: { arquivo?: string; numero?: number } } | null {
  const a = alvoDoTeleprompter(texto);
  if (!a) return null;
  if (!a.alvo || COLADO.test(normalizar(a.alvo))) return { acao: 'abrir_teleprompter', args: {} };
  const numero = /^(?:o |a )?(?:numero |arquivo )?(\d{1,2})(?: da lista)?$/.exec(normalizar(a.alvo));
  if (numero) return { acao: 'abrir_teleprompter', args: { numero: Number(numero[1]) } };
  const arquivo = a.alvo.replace(/^(?:(?:o|a|meu|minha|esse|este)\s+)?(?:(?:roteiro|arquivo|texto|documento)\s+)?(?:(?:chamado|de nome)\s+)?(?=\S)/i, '');
  return { acao: 'abrir_teleprompter', args: { arquivo } };
}
