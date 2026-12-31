import { normalizar } from './texto';

/** O que um clique ou um Enter pode causar fora da tela. */
export type Cuidado = 'dinheiro' | 'permissao' | 'instalar' | 'protecao' | 'conta' | 'apagar' | 'enviar' | 'social';

/** Estes perguntam sempre, até com "Permitir tudo": um texto na tela poderia levar a IA até eles. */
const SEMPRE: ReadonlySet<Cuidado> = new Set(['dinheiro', 'permissao', 'instalar', 'protecao', 'conta']);

const LISTA: Array<[Cuidado, RegExp]> = [
  ['protecao', /\b(?:desativ\w*|deslig\w*|remov\w*|turn off|disable)\b.*\b(?:protec\w*|firewall|antiv\w*|defender|seguranca|security|backup|duas etapas|2fa|verificac\w*)\b|\bignorar (?:o )?aviso\b|\bexecutar (?:assim mesmo|mesmo assim)\b|\brun anyway\b|\bprosseguir (?:para|assim)\b.*\b(?:nao seguro|unsafe)\b/],
  ['dinheiro', /\b(?:compr(?:ar?|e|o)|pag(?:ar?|ue|amento)|pix|transfer(?:ir?|encia)|finalizar (?:a )?(?:compra|pedido)|fechar (?:o )?pedido|fazer (?:o )?pedido|confirmar (?:a |o )?(?:compra|pedido|pagamento)|checkout|buy|purchase|place (?:your )?order|pay|donate|doar|doacao|deposit\w*|sacar|saque|apost(?:ar?|e)|bet|assinar|assine|contratar|renovar|alugar|upgrade|comecar (?:o )?teste|start (?:free )?trial|vender|invest\w+|recarreg\w+)\b/],
  ['permissao', /\b(?:autoriz\w*|permit\w*|allow|conced\w*|grant|authorize|aceit\w*|accept|concord\w*|agree|liber(?:ar?|e) acesso|dar acesso)\b/],
  ['instalar', /\b(?:instal\w*|install|baix(?:ar?|e)|download|execut(?:ar?|e)|run|add to chrome|usar no chrome|adicionar (?:ao|extensao)|atualizar agora|update now)\b/],
  ['conta', /\b(?:criar (?:a |uma )?(?:nova )?conta|create account|cadastr\w*|sign up|registr(?:ar|e)(?:-?se)?|trocar (?:a )?senha|change password|sair da conta|sign out|log ?out|encerrar conta|(?:continuar|entrar|fazer login|sign in|continue) (?:com|with|como|as)\b.*)/],
  ['apagar', /\b(?:apag(?:ar?|ue)|exclu(?:ir?|a)|delet(?:ar?|e)|remov(?:er?|a)|remove|esvaziar|empty|lixeira|trash|descart(?:ar?|e)|discard|limpar tudo|clear all|desinstal\w*|uninstall|formatar|nao salvar|don'?t save|sobrescrever|substituir|overwrite|replace|redefinir|reset|sair sem salvar|cancelar (?:a )?(?:assinatura|conta|inscricao))\b/],
  ['enviar', /\b(?:envi(?:ar?|e)|send|public(?:ar?|que)|publish|post(?:ar?|e)?|tweetar|compartilh(?:ar?|e)|share|respond(?:er?|a)|reply|coment(?:ar|e)|comment|encaminh(?:ar?|e)|forward|submit|submeter|convid(?:ar?|e)|invite|lig(?:ar|ue) para|ligacao|chamada de (?:voz|video)|call|agendar|schedule|entrar ao vivo|go live|transmitir)\b/],
  ['social', /\b(?:curt(?:ir?|a)|like|gostei|segu(?:ir|e)|follow|inscrever(?:-?se)?|subscribe|reagir|denunciar|report|bloquear)\b/],
];

/** Botões que só dizem "sim": quem conta o que acontece é a janela. */
const GENERICO = /^(?:ok|sim|yes|confirmar?|continuar?|avancar|prosseguir|proximo|next|concluir|finalizar|aplicar|submit)$/;
const NUNCA = /\bcaptcha\b|\bnao sou (?:um )?robo\b|\bnot a robot\b|\bverif\w+ (?:que )?(?:voce e|you are|se voce e) (?:um )?human\w*\b/;

/** "Como comprar um PC barato" é o título de um vídeo. "Comprar agora por R$ 199" é um botão: o verbo vem no começo. */
const enxuto = (t: string): string => { const p = normalizar(t).trim().split(/\s+/); return p.length <= 5 ? p.join(' ') : /^(?:como|por|porque|quando|onde|qual|quais|quem|how|why|what|when|where)$/.test(p[0]!) ? '' : p.slice(0, 2).join(' '); };

const qual = (n: string): Cuidado | null => LISTA.find(([, r]) => r.test(n))?.[0] ?? null;

/**
 * `nomes`: o que o Windows diz que está ali. `diz`: o que a IA disse que vai acontecer, inteiro, porque ela está vendo a tela toda.
 * Basta um dos dois acender o aviso.
 */
export function cuidadoCom(nomes: ReadonlyArray<string | undefined>, diz = '', janela = ''): Cuidado | null {
  const limpos = nomes.filter((n): n is string => Boolean(n)).map(enxuto);
  for (const n of limpos) { const c = qual(n); if (c) return c; }
  const generico = limpos.some((n) => GENERICO.test(n));
  // Com um nome comprido e conhecido, a frase da IA costuma só repetir o título dele.
  const titulo = nomes.some((n) => n && normalizar(n).trim().split(/\s+/).length > 5);
  return (titulo ? null : qual(normalizar(diz))) ?? (generico ? qual(normalizar(janela)) : null);
}

export const ehCaptcha = (...textos: Array<string | undefined>): boolean => textos.some((t) => t && NUNCA.test(normalizar(t)));

const PEDIU: Partial<Record<Cuidado, RegExp>> = {
  apagar: /\b(?:apag|exclu|delet|remov|limp|esvazi|descart|jog(?:a|ue|ar) fora|desinstal)\w*/,
  enviar: /\b(?:mand|envi|respond|post|public|coment|compartilh|encaminh|convid|lig(?:a|ue|ar) (?:pra|para|pro)|tweet|avis|escrev\w* (?:pra|para|pro)|agend)\w*/,
  social: /\b(?:curt|like|segu(?:e|ir|i)|inscrev|reag|bloque|denunci)\w*/,
};

/** Vai direto? Com "Permitir tudo", só o que a pessoa pediu com as próprias palavras. Com "Acesso total", tudo que não gasta dinheiro. */
export function vaiDireto(c: Cuidado, pedido: string, tudo: boolean, total = false): boolean {
  if (total) return c !== 'dinheiro';
  if (SEMPRE.has(c)) return false;
  const pediu = PEDIU[c]!.test(normalizar(pedido));
  return pediu && (tudo || c === 'social');
}

export const CUIDADOS: Record<Cuidado, { titulo: string; botao: string }> = {
  dinheiro: { titulo: 'Isto pode gastar dinheiro', botao: 'Clicar mesmo assim' },
  permissao: { titulo: 'Isto dá uma permissão', botao: 'Permitir desta vez' },
  instalar: { titulo: 'Isto baixa, instala ou roda algo', botao: 'Pode clicar' },
  protecao: { titulo: 'Isto desliga uma proteção', botao: 'Clicar mesmo assim' },
  conta: { titulo: 'Isto mexe com uma conta sua', botao: 'Pode clicar' },
  apagar: { titulo: 'Isto apaga ou descarta algo', botao: 'Pode apagar' },
  enviar: { titulo: 'Isto envia algo em seu nome', botao: 'Pode enviar' },
  social: { titulo: 'Isto aparece para outras pessoas', botao: 'Pode clicar' },
};
