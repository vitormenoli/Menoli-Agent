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
export function separarAtivacao(texto: string, nome: string): { chamou: boolean; resto: string } {
  const limpo = texto.normalize('NFC');
  const re = new RegExp(`^\\s*(?:(?:ei|oi|ola|e ai|hey|ok|fala|bom dia|boa tarde|boa noite)[\\s,]+)?${padraoDoNome(nome)}(?![\\p{L}\\p{N}])[\\s,.!?:;-]*`, 'u');
  const m = re.exec(normalizar(limpo));
  return m ? { chamou: true, resto: limpo.slice(m[0].length).trim() } : { chamou: false, resto: limpo.trim() };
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

export function pedeSilencio(texto: string): boolean {
  return /^(?:para|pare|parar|chega|silencio|cala a boca|quieto|cancela|cancelar|deixa pra la|esquece)$/.test(limparPontas(normalizar(texto)));
}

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
