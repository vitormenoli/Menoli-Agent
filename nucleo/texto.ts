import { comoSeFala } from './porExtenso';

/** Tira acentos e deixa minúsculo SEM mudar o tamanho, para os índices baterem com o texto original. */
export function normalizar(texto: string): string {
  let saida = '';
  for (const ch of texto.normalize('NFC')) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    saida += base.length === ch.length ? base : ch;
  }
  return saida;
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Jeitos como o reconhecimento de voz costuma escrever o nome. "Menoli" vira "me noli", "menolli"...
 * A regra é geral, então vale para qualquer nome escolhido.
 */
function padraoDoNome(nome: string): string {
  return [...normalizar(nome.normalize('NFC')).replace(/[\s'-]+/g, '')]
    .map((c) => (c === 'i' || c === 'y' ? '[iy]e?' : `${escapar(c)}{1,2}`))
    .join('[\\s-]?');
}

/** Diz se a frase chama o assistente pelo nome e devolve o que vem depois. */
export function separarAtivacao(texto: string, nome: string, grafias: readonly string[] = []): { chamou: boolean; resto: string } {
  const limpo = texto.normalize('NFC');
  const re = new RegExp(`^\\s*(?:(?:ei|oi|ola|e ai|hey|ok|fala|bom dia|boa tarde|boa noite)[\\s,]+)?${padraoDoNome(nome)}(?![\\p{L}\\p{N}])[\\s,.!?:;-]*`, 'u');
  const m = re.exec(normalizar(limpo));
  const semLigacao = (t: string) => t.replace(/^[eé][,\s]+(?=\S)/i, '').trim();
  // "Bom dia, Menoli" sozinho já é um pedido.
  if (m) return { chamou: true, resto: semLigacao(limpo.slice(m[0].length).trim()) || (/^\s*bom dia\b/.test(m[0]) ? 'Bom dia' : '') };
  const parecido = nomeParecido(limpo, nome, grafias);
  return parecido === null ? { chamou: false, resto: limpo.trim() } : { chamou: true, resto: semLigacao(parecido) };
}

/** O "ei" costuma ser transcrito como "e". */
const SAUDACAO = /^(?:e|ei|oi|ola|hey|ok|fala|opa|alo)$/;
const semH = (t: string) => t.replace(/h/g, '');
const consoantes = (t: string) => t.replace(/[aeiouyw]/g, '').replace(/(.)\1+/g, '$1');

/** Aproxima a escrita do som em português: letras que soam igual ficam iguais. */
const som = (t: string): string => t
  .replace(/[^a-z0-9]/g, '').replace(/lh/g, 'l').replace(/nh/g, 'n').replace(/ph/g, 'f').replace(/qu/g, 'k').replace(/c(?=[ei])/g, 's').replace(/[cq]/g, 'k')
  .replace(/y/g, 'i').replace(/w/g, 'v').replace(/z/g, 's').replace(/r(?![aeiou])/g, '').replace(/h/g, '').replace(/(.)\1+/g, '$1')
  .replace(/e/g, 'i').replace(/u/g, 'o').replace(/oa(?=li)|ao(?=l)/g, 'o').replace(/(.)\1+/g, '$1');

function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova.push(Math.min(nova[j - 1]! + 1, linha[j]! + 1, linha[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    linha = nova;
  }
  return linha[b.length]!;
}

/** Letras que o reconhecedor troca num nome que ele não conhece, e quanto cada troca pesa. */
const PARECIDAS: ReadonlyArray<readonly [string, number]> = [['lr', 0.4], ['mn', 0.4], ['nl', 0.45], ['nr', 0.5], ['mb', 0.5], ['mv', 0.5], ['lm', 0.6], ['bv', 0.4], ['ld', 0.5], ['io', 0.6], ['ao', 0.5], ['ai', 0.5], ['td', 0.5], ['pb', 0.5], ['sj', 0.5], ['kg', 0.5], ['fv', 0.5]];
const troca = (a: string, b: string): number => (a === b ? 0 : PARECIDAS.find(([p]) => p.includes(a) && p.includes(b))?.[1] ?? 1);
const VOGAL = /[aeiou]/;

/** Quanto dois sons diferem. Menos de 0,5 é quase igual; a partir de 1 já é outra palavra. */
export function diferencaDeSom(ouvido: string, nome: string): number {
  const [a, b] = [som(ouvido), som(nome)];
  // O começo fraco some na transcrição: "Menoli" vira "Enoli" ou só "Noli".
  const silaba = /^[^aeiou][aeiou](?=[^aeiou][aeiou])/.exec(b)?.[0].length ?? 0;
  if (silaba && b.length >= 6 && a === b.slice(silaba)) return 0.9;
  let linha = [0];
  for (let j = 1; j <= b.length; j++) linha.push(linha[j - 1]! + (j === 1 && !VOGAL.test(b[0]!) ? 0.6 : 1));
  for (let i = 1; i <= a.length; i++) {
    const letra = a[i - 1]!;
    // Sobra no fim ("Menolis", "Menolia") ou um "d" depois do "n" ("Mendoli") pesa menos que trocar o nome.
    const sobra = i === a.length && i > 1 ? (VOGAL.test(letra) ? 0.6 : /[smn]/.test(letra) ? 0.4 : 1) : letra === 'd' && a[i - 2] === 'n' ? 0.5 : 1;
    const nova = [linha[0]! + (i === 1 && VOGAL.test(letra) ? 0.6 : 1)];
    for (let j = 1; j <= b.length; j++) nova.push(Math.min(nova[j - 1]! + (i === a.length || j > 1 ? 1 : 0.6), linha[j]! + sobra, linha[j - 1]! + troca(letra, b[j - 1]!)));
    linha = nova;
  }
  return linha[b.length]!;
}

/** Depois de um nome só parecido, isto confirma que era um chamado: pausa, fim da frase ou começo de pedido. */
const CHAMADO = /^(?:\s*[,.!?:;]|\s*$|\s+(?:abr|fech|que |qual|quais|como |quant|quando |onde |me |cri[ae]|mostr|toca|par[ae]|pesquis|procur|busc|coloc|bot[ae] |mud[ae]|troc|diz|fal[ae]|lig[ae]|deslig|ajud|aument|abaix|volt|organiz|escrev|mand[ae]|pode|voce|vc |ta |tudo|bom |boa |list|lembr|marc|anot|desfa|apag|move|le |ler |resum|explic|faz|faca))/;

/**
 * Pega o nome mal transcrito ("Manoli", "me não li") e o nome no fim ("tudo bem, Menoli?").
 * As consoantes têm que bater, senão "menos" e "menina" também chamariam.
 */
/** "Um cartaz com a palavra Menoli": ali o nome é o que escrever, e não um chamado. */
const CITA_O_NOME = /(?:\b(?:a (?:palavra|frase|marca)|o (?:nome|texto|titulo|letreiro)|dizendo|sobre|(?<!que (?:esta|ta|foi|tem) )escrit[oa]) |["“'])$/;
function nomeParecido(texto: string, nome: string, grafias: readonly string[]): string | null {
  const alvo = semH(palavras(nome).join(''));
  const curto = alvo.length < 5;
  const aprendidas = new Set(grafias.map((g) => som(palavras(g).join(''))).filter((g) => g.length > 2));
  if (curto && !aprendidas.size) return null;
  const partes = [...normalizar(texto).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ t: m[0], ini: m.index, fim: m.index + m[0].length }));
  const bate = (de: number, ate: number) => {
    const inteiro = partes.slice(de, ate).map((x) => x.t).join('');
    if (aprendidas.has(som(inteiro))) return true;
    if (curto) return false;
    const d = diferencaDeSom(inteiro, alvo);
    if (d === 0) return true;
    // De 350 mil palavras em português, só esta soa como Menoli e cai no fim de um pedido: "deixa as letras menores".
    if (inteiro === 'menores') return false;
    const pista = () => CHAMADO.test(normalizar(texto).slice(partes[ate - 1]!.fim));
    if (ate - de === 1) return d < 0.5 || (d < 1 && pista());
    // "Menor e mais barato" não chama; "Menor e, abre o Chrome" chama.
    if (d < 0.5 && /^\s*[,.!?]/.test(texto.slice(partes[ate - 1]!.fim))) return true;
    const junto = semH(inteiro);
    return junto[0] === alvo[0] && consoantes(junto) === consoantes(alvo) && distancia(junto, alvo) <= Math.floor(alvo.length / 3);
  };
  const max = palavras(nome).length + 2;
  // "ô Menoli" chama; "o Menoli" fala sobre ele.
  const comeco = partes[0] && (SAUDACAO.test(partes[0].t) || /^\s*[ôÔ][\s,]/.test(texto)) ? 1 : 0;
  for (let n = Math.min(max, partes.length - comeco); n > 0; n--) {
    if (bate(comeco, comeco + n)) return texto.slice(partes[comeco + n - 1]!.fim).replace(/^[\s,.!?:;-]+/, '').trim();
  }
  for (let n = Math.min(max, partes.length - 1); n > 0; n--) {
    const de = partes.length - n;
    if (bate(de, partes.length) && !CITA_O_NOME.test(normalizar(texto).slice(0, partes[de]!.ini)) && !/^(?:o|a|do|da|de|no|na|ao|pro|pra|para|com|e|um|chama|chamado)$/.test(partes[de - 1]!.t)) return texto.slice(0, partes[de]!.ini).replace(/[\s,;:-]+$/, '').trim();
  }
  return null;
}

/** O começo da frase que pode ter sido o nome mal ouvido, para a pessoa ensinar com um clique. Vazio quando não lembra o nome. */
export function comecoParecido(texto: string, nome: string): string {
  const antes = /^[^,.!?:;]+/.exec(texto.trim())?.[0].split(/\s+/) ?? [];
  const opcoes = [1, 2, 3].filter((n) => n <= antes.length).map((n) => antes.slice(0, n).join(' '));
  const melhor = opcoes.map((t) => ({ t, d: diferencaDeSom(t, nome) })).sort((a, b) => a.d - b.d)[0];
  return melhor && nome.length > 4 && melhor.d <= som(nome).length * 0.45 ? melhor.t : '';
}

/** Um modelo às vezes escreve "<br>" ou "&amp;" em um texto que não é página. Uma marca que faz parte do assunto, como "a tag <div>", fica. */
export const semMarcas = (t: string): string => t.replace(/&(?:lt|#60);/gi, '<').replace(/&(?:gt|#62);/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&(?:quot|#34);/gi, '"').replace(/&(?:apos|#39);/gi, "'").replace(/&amp;/gi, '&').replace(/<\/?(?:br|p|strong|em|b|i|u|span)(?:\s[^<>]*)?\s*\/?>/gi, ' ');

export function limparPontas(texto: string): string {
  return texto.replace(/\s+/g, ' ').replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '');
}

const PRA_QUEM = '(?:pra|para) (?:mim|a gente|gente|n[oó]s)';
const POR_FAVOR = 'por favor|pfv|por gentileza';
const GENTIL_NO_FIM = new RegExp(`(?:^|[\\s,.;!?]+)(?:${PRA_QUEM}|${POR_FAVOR}|a[ií]|l[aá])$`, 'i');
// Com maiúscula é nome, como em "Jornal Agora". Sozinho também: "abre o agora".
const PRESSA_NO_FIM = /[\s,.;!?]+(?:agora|rapidinho)$/;
// Sem acento, "ai" e "la" podem ser nome ("AI Studio", "La Casa"). Só saem quando vem um artigo depois.
const GENTIL_NO_COMECO = new RegExp(`^(?:(?:${PRA_QUEM}|${POR_FAVOR}|aí|lá)(?=[\\s,]|$)|(?:ai|la|agora|rapidinho)(?=[\\s,]+(?:o|a|os|as|meu|minha)\\s))[\\s,]*`, 'i');

/** Tira das pontas o que é só jeito de pedir: "aí o Discord pra mim, por favor" vira "o Discord". */
export function semGentileza(texto: string, comPressa = false): string {
  let t = limparPontas(texto);
  for (let antes = ''; antes !== t;) {
    antes = t;
    t = limparPontas(t.replace(GENTIL_NO_COMECO, '').replace(GENTIL_NO_FIM, ''));
    if (!comPressa && !/^(?:o|a)\s+\S+$/i.test(t)) t = limparPontas(t.replace(PRESSA_NO_FIM, ''));
  }
  return /^(?:agora|rapidinho)$/.test(t) && !comPressa ? '' : t;
}

const palavras = (t: string) => normalizar(t).match(/[\p{L}\p{N}]+/gu) ?? [];

/** O microfone aberto ouve a própria voz do assistente. Isto separa o eco de alguém interrompendo de verdade. */
export function ehEco(ouvido: string, falando: string): boolean {
  const o = palavras(ouvido);
  if (!o.length) return true;
  // "R$ 50,00" sai da voz como "cinquenta reais", e cada ouvido escreve de um jeito.
  const f = new Set([...palavras(falando), ...palavras(comoSeFala(falando))]);
  return o.filter((p) => f.has(p)).length / o.length >= 0.6;
}

const ENCHE = 'ta bom|ta|ok|okay|entendi|beleza|certo|ja|nao|ah|opa|ei|por favor|ai|agora|obrigad[oa]|valeu|um pouco|um pouquinho|la|mas';
const PARA = 'para|pare|parar|pode parar|pode ir parando|(?:para|pare|pode parar) (?:de falar|com isso)|chega|basta|ja chega|ja deu|silencio|cala(?: a)? boca|(?:fica |pode ficar )?quiet[oa]|cancela|cancelar|deixa (?:pra|para) la|esquece|nao precisa (?:mais|continuar)';
const ESPERA = 'espera|espere|pera|perai|calma|(?:so )?um (?:momento|minuto|minutinho|segundo|segundinho)|(?:me )?deixa (?:eu )?(?:falar|terminar)|me escuta';
const so = (partes: string) => new RegExp(`^(?:(?:${partes})(?: |$))+$`);
const tem = (partes: string) => new RegExp(`(?:^| )(?:${partes})(?: |$)`);
const [SO_PARA, SO_ESPERA, TEM_PARA, TEM_ESPERA] = [so(`${PARA}|${ENCHE}`), so(`${ESPERA}|${PARA}|${ENCHE}`), tem(PARA), tem(ESPERA)];

/** Entende a frase inteira como ordem sobre a fala dele: "não para" é o contrário de "não, para". */
export function ordemDeFala(texto: string): 'parar' | 'esperar' | 'continuar' | null {
  const n = limparPontas(normalizar(texto));
  if (/(?:^|[ ,.!])nao (?:para|pare|precisa parar)(?: nao| de falar)?$/.test(n) || /^(?:(?:pode )?(?:continua|continuar|continue|prossiga|segue)(?: falando| ai)?|pode falar)$/.test(n)) return 'continuar';
  const limpo = n.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (SO_ESPERA.test(limpo) && TEM_ESPERA.test(limpo)) return 'esperar';
  return SO_PARA.test(limpo) && TEM_PARA.test(limpo) ? 'parar' : null;
}

export function pedeSilencio(texto: string): boolean { return ordemDeFala(texto) === 'parar'; }

/** Prepara a resposta para ser falada: sem blocos de código, links crus nem marcação. */
export function paraFalar(texto: string): string {
  return texto
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/\b(R|US)\\+(?=\$)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'o link na tela')
    // O número da fonte é para olhar, como em "saiu em março [2]".
    .replace(/\s+(?:\[\d{1,2}\])+/g, '')
    // De uma tabela, lê as células. A linha de traços e as caixinhas de uma lista não são para falar.
    .replace(/^(?=.*--)[|:\- \t]{3,}$/gm, '')
    .replace(/^([ \t]*[-*+•])[ \t]+\[[ xX]\]/gm, '$1')
    .replace(/^[ \t]*\|(.*)$/gm, (_l, c: string) => c.split('|').map((x) => x.trim()).filter(Boolean).join(', '))
    .replace(/[*_`#>|~]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/([.!?:;,])\s*\.(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Divide em pedaços curtos para a voz começar logo. Corta em frase e, se ela for longa, em vírgula. */
export function emFrases(texto: string, max = 140): string[] {
  const r: string[] = [];
  for (const frase of texto.split(/(?<=[.!?…])\s+|\n+/)) {
    let resto = frase;
    while (resto.length > max) {
      const corte = Math.max(resto.lastIndexOf(', ', max), resto.lastIndexOf('; ', max), resto.lastIndexOf(': ', max));
      const onde = corte > 40 ? corte + 1 : resto.lastIndexOf(' ', max);
      if (onde <= 0) break;
      r.push(resto.slice(0, onde));
      resto = resto.slice(onde);
    }
    r.push(resto);
  }
  // Pedaço muito curto soa solto, então vai junto com o seguinte.
  const junto: string[] = [];
  for (const p of r.map((x) => x.trim()).filter(Boolean)) {
    const antes = junto[junto.length - 1];
    if (antes !== undefined && antes.length < 25) junto[junto.length - 1] = `${antes} ${p}`; else junto.push(p);
  }
  return junto;
}

/** "app.ts#L10-40" é o arquivo e as linhas dele. Sem um número no fim, o # é do nome. */
export function separarLinhas(dito: string): { nome: string; linhas: string } {
  const m = /^(.+)#L?(\d{1,7})(?:-L?(\d{1,7}))?$/i.exec(dito);
  const a = Number(m?.[2]), b = Number(m?.[3] ?? m?.[2]);
  if (!m || !a || !b) return { nome: dito, linhas: '' };
  return { nome: m[1]!, linhas: a === b ? `(linha ${a})` : `(linhas ${Math.min(a, b)} a ${Math.max(a, b)})` };
}
