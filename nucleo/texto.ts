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
  if (m) return { chamou: true, resto: semLigacao(limpo.slice(m[0].length).trim()) };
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
  .replace(/e/g, 'i').replace(/u/g, 'o').replace(/oa(?=li)/g, 'o');

function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova.push(Math.min(nova[j - 1]! + 1, linha[j]! + 1, linha[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    linha = nova;
  }
  return linha[b.length]!;
}

/**
 * Pega o nome mal transcrito ("Manoli", "me não li") e o nome no fim ("tudo bem, Menoli?").
 * As consoantes têm que bater, senão "menos" e "menina" também chamariam.
 */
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
    if (som(inteiro) === som(alvo)) return true;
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
    if (bate(de, partes.length) && !/^(?:o|a|do|da|de|no|na|ao|pro|pra|para|com|e|um|chama|chamado)$/.test(partes[de - 1]!.t)) return texto.slice(0, partes[de]!.ini).replace(/[\s,;:-]+$/, '').trim();
  }
  return null;
}

export function limparPontas(texto: string): string {
  return texto.replace(/\s+/g, ' ').replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '');
}

const palavras = (t: string) => normalizar(t).match(/[\p{L}\p{N}]+/gu) ?? [];

/** O microfone aberto ouve a própria voz do assistente. Isto separa o eco de alguém interrompendo de verdade. */
export function ehEco(ouvido: string, falando: string): boolean {
  const o = palavras(ouvido);
  if (!o.length) return true;
  const f = new Set(palavras(falando));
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
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'o link na tela')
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
