import { limparPontas, normalizar, semGentileza } from './texto';

/** `tela`: olhar agora. `copiado`: ler o que a pessoa copiou. `escrito`: o erro já veio no pedido. `seguir` e `pesquisar`: continuar o erro de antes, sem olhar de novo. */
export type TipoDeErro = 'tela' | 'copiado' | 'escrito' | 'seguir' | 'pesquisar';

const ERRO = '(?:mensagem de erro|erro|bug)';
const QUAL = '(?:(?:n?esse|n?este|aquele|naquele|o|um|outro) |(?:nessa|essa|a) (?=mensagem))';
const ONDE = '(?: (?:aqui|ai|agora|de novo|na internet|pra mim|para mim|(?:d|n)?a (?:minha )?tela|que (?:eu )?(?:apareceu|aparece|surgiu|deu|(?:esta|ta) (?:dando|aparecendo|na (?:minha )?tela)|(?:estou|to) vendo)))*';
const FAZER = '(?:resolv(?:e|a|er)|consert(?:e|a|ar)|corrig(?:e|ir)|corrija|arrum(?:e|a|ar)|expli(?:ca|que|car)|entend(?:e|er))';
const OLHAR = '(?:olh(?:a|e|ar)|ve|ver|veja|le|ler|leia|da uma olhada)';
const TELA = new RegExp(`^(?:mas |e |nossa |ixi |opa )?(?:${[
  `que ${ERRO} (?:e|eh|foi) (?:esse|este|isso)`,
  `(?:o que|que) (?:e|eh|foi|significa|quer dizer) (?:esse|este|essa) ${ERRO}`,
  `(?:me )?(?:ajuda|ajude|ajudar)(?: aqui)? (?:com|a ${FAZER}|${FAZER}) ${QUAL}${ERRO}`,
  `(?:(?:voce |vc )?(?:pode|consegue) )?(?:me )?(?:${FAZER}|${OLHAR}) ${QUAL}${ERRO}`,
  `como (?:e que )?(?:eu |se |a gente )?(?:resolv|consert|corrij|corrig|arrum)[a-z]* ${QUAL}${ERRO}`,
  `(?:apareceu|surgiu|aconteceu|deu|(?:esta|ta) (?:dando|aparecendo)) (?:${QUAL})?${ERRO}`,
  `por ?que (?:(?:esta|ta) )?(?:deu|dando|apareceu|aparecendo) ${QUAL}${ERRO}`,
].join('|')})${ONDE}$`);
const SEGUIR = /^(?:e agora|e ai|(?:e )?o que (?:eu )?faco agora|(?:qual (?:e )?o )?proximo passo|(?:(?:ja |eu |ja eu )?(?:fiz|tentei|testei)(?: isso| tudo)? ?(?:e |mas )?)?(?:ainda )?(?:nao (?:funcionou|funciona|deu certo|resolveu|adiantou|mudou nada)|deu (?:o )?mesmo erro|(?:o erro )?continua(?: (?:igual|dando|aparecendo|com|o|do mesmo)\b.*)?$|(?:da|aparece) (?:o )?mesmo erro))\b/;
const DE_NOVO = new RegExp(`\\b${OLHAR}\\b.*\\b(?:de novo|outra vez|tela)\\b`);
const PESQUISA = new RegExp(`^(?:pode )?(?:pesquis|procur|busc)(?:e|a|ar|que)(?: ai)?(?: (?:sobre|por))? ${QUAL}${ERRO}${ONDE}$`);

/** O que a pessoa quer com um erro. `aberto`: vocês acabaram de falar de um. `trouxe`: ela colou um texto ou uma imagem. */
export function pedidoDeErro(texto: string, { aberto = false, trouxe = false } = {}): TipoDeErro | null {
  const limpar = (t: string) => normalizar(semGentileza(limparPontas(t.normalize('NFC')), true)).replace(/[,;]/g, '');
  const n = limpar(texto);
  if (!n) return null;
  if (n.length < 200 && /\berro\b.{0,40}\b(?:que (?:eu )?(?:acabei de copiar|copiei)|copiado)\b/.test(n)) return 'copiado';
  if (PESQUISA.test(n)) return trouxe ? 'escrito' : aberto ? 'pesquisar' : 'tela';
  if (TELA.test(n)) return trouxe ? 'escrito' : 'tela';
  const corte = texto.indexOf(':');
  if (corte > 0 && texto.slice(corte + 1).trim() && TELA.test(limpar(texto.slice(0, corte)))) return 'escrito';
  if (!aberto || n.length > 300) return null;
  if (DE_NOVO.test(n)) return trouxe ? 'escrito' : 'tela';
  return SEGUIR.test(n) ? trouxe ? 'escrito' : 'seguir' : null;
}

/** O que a IA precisa saber só neste pedido. */
export function roteiroDoErro(tipo: TipoDeErro, o: { internet: boolean; semTela?: string }): string {
  const seguir = tipo === 'seguir' || tipo === 'pesquisar';
  return [
    seguir ? 'A pessoa continua no erro de que vocês acabaram de falar. Não olhe a tela de novo: se precisar ver, pergunte se pode olhar.' : 'A pessoa quer ajuda com um erro.',
    tipo === 'tela' ? o.semTela ? `Você não consegue ver a tela agora: ${o.semTela} Se o erro já estiver escrito na conversa, ajude com ele. Se não, diga por que não consegue ver e peça para ela colar o texto do erro.` : 'Se ainda não veio uma foto da tela neste pedido, use ver_tela agora, uma vez. Leia primeiro a janela da frente. Se não achar erro nenhum na foto, diga isso e não invente.' : '',
    tipo === 'copiado' ? 'O texto do erro está no que ela copiou: use pegar_copiado, só o mais novo.' : '',
    seguir ? 'Diga em poucas frases o próximo passo, diferente do que já foi tentado.' : 'Responda em três partes curtas, cada uma em um parágrafo de uma ou duas frases: o que é, por que acontece e o que fazer agora. No que fazer, dê um passo só, o mais provável. Se não tiver certeza da causa, diga.',
    'Neste pedido você só explica: não mude nada e nunca diga que fez. Se o passo for um comando, escreva em um bloco de código com três crases, só o comando, e diga onde colar. Se uma ferramenta sua faz o passo, ofereça no fim com uma pergunta e espere a resposta.',
    o.internet ? `${tipo === 'pesquisar' ? 'Use pesquisar_na_web agora' : 'Se não reconhecer o erro, use pesquisar_na_web'}, só com a mensagem ou o código do erro, sem caminhos, nomes, e-mails, endereços nem chaves.` : tipo === 'pesquisar' ? 'A internet está desligada para você: diga que ela pode falar "pode usar a internet".' : '',
  ].filter(Boolean).join(' ');
}

const FIM_DE_CAMINHO = `[^\\s\\\\/:*?"'<>|]*`;
/** Pastas podem ter espaço no nome. O nome logo depois de "Users" também, mesmo sem barra no fim. */
const DO_WINDOWS = new RegExp(`(?:\\b[a-z]:|\\\\\\\\[^\\s\\\\/]+|%\\w+%)[\\\\/]+(?:[^\\\\/:*?"'<>|\\r\\n]{1,120}[\\\\/]+)*${FIM_DE_CAMINHO}`, 'gi');
const DE_USUARIO = /(?:\b[A-Za-z]:)?[\\/]+(?:[Uu][Ss][Ee][Rr][Ss]|[Uu]su[aá]rios|home)[\\/]+[^\s\\/:*?"'<>|]+(?: \p{Lu}[\p{L}-]*)*/gu;
const DO_UNIX = /(?<![\w.:/\\])~?\/(?:[^\s/:"'<>|]{1,80}(?: [^\s/:"'<>|]{1,80}){0,4}\/)+[^\s/:"'<>|]*|(?<![\w.:/\\])~\/[^\s/:"'<>|]*/g;
const CHAVE = /\b(?:sk|pk|rk)[-_][\w-]{8,}|\bgh[pousr]_\w{8,}|\bgithub_pat_\w{8,}|\bglpat-[\w-]{8,}|\bAIza[\w-]{10,}|\bA(?:KIA|SIA)[A-Z0-9]{8,}|\bxox[a-z]-[\w-]{8,}|\b(?:nvapi|tvly)-[\w-]{8,}|\bhf_\w{8,}|\beyJ[\w-]{6,}(?:\.[\w-]*)*/g;
const ROTULADA = /(?<!\b(?:unexpected|invalid|missing|inesperado) )\b(?:senha|password|passwd|pwd|pass|secret|[\w-]*token|[\w-]*api[ _-]?key|[\w-]*_key|chave|cookie|authorization|usu[aá]rio|username|user|login|host(?:name)?)["']?\s{0,3}[:=]\s{0,3}(?:(?:bearer|basic) )?(?:"[^"]{1,300}"|'[^']{1,300}'|[^\s"',;]{3,})/gi;
const NOME_CITADO = /\b(?:usu[aá]rio|username|user|login|account|conta|for|para)\s+["'‘“][^"'’”]{1,80}["'’”](?:@["'][^"']{1,80}["'])?/gi;
const IPV6 = /(?<![\w:])(?=[\da-f:]*:[\da-f]*:)(?:[\da-f]{1,4})?(?::{1,2}[\da-f]{1,4}){2,7}(?:::)?(?:%\w+)?(?![\w:])|(?<![\w:])::1(?![\w:])/gi;
const GENERICOS = new Set(['user', 'usuario', 'users', 'admin', 'administrador', 'administrator', 'root', 'home', 'default', 'desktop', 'localhost', 'public', 'server', 'windows', 'node', 'python']);

/** Um texto comprido que mistura letras e números não é nome de erro. `0x80070005` e `ERR_MODULE_NOT_FOUND` ficam. */
const embaralhado = (p: string): boolean => p.length >= 20 && (p.match(/\d/g)?.length ?? 0) >= 3 && /[a-z]/i.test(p) && !/^0x[\da-f]{1,16}$/i.test(p);

/** Tira caminhos, e-mails, chaves, IPs, endereços e nomes. Na dúvida, tira. O texto volta em uma linha só. */
export function semDadoPessoal(texto: string, nomes: readonly string[] = []): string {
  let t = texto.normalize('NFC').replace(/\x1b\[[\d;]*m/g, '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ');
  const tirar = (re: RegExp) => { t = t.replace(re, ' '); };
  tirar(CHAVE);
  tirar(ROTULADA);
  tirar(/\b(?:bearer|basic) [\w+/=.-]{6,}/gi);
  // O endereço inteiro sai antes, para um caminho dentro dele não virar um pedaço solto.
  tirar(/\bfile:\/+/gi);
  tirar(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>]+|\bwww\.[^\s"'<>]+/gi);
  t = t.replace(DE_USUARIO, ' C:\\x');
  tirar(DO_WINDOWS);
  tirar(DO_UNIX);
  tirar(NOME_CITADO);
  // "react@19.0.0" é a versão de um pacote, e ajuda a achar o erro.
  t = t.replace(/[\w.+-]+@[\w.-]+/g, (x) => (/@[~^]?\d+(?:\.\d+)*(?:-[\w.]+)?$/.test(x) ? x : ' '));
  tirar(/\b(?:desktop|laptop)-[\da-z]{4,}(?:\\\S+)?/gi);
  tirar(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.]*\d)(?::\d{1,5})?(?:\/\d{1,2})?/g);
  tirar(/\b(?:[\da-f]{2}[:-]){5}[\da-f]{2}\b/gi);
  tirar(IPV6);
  tirar(/\{?\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b\}?/gi);
  t = t.replace(/[\w+=-]{20,}/g, (x) => (embaralhado(x) ? ' ' : x));
  // Telefone, documento e cartão. Número de versão e código de erro do Windows, como -2147024891, ficam.
  t = t.replace(/(?<![\w.])[-+(]?\d[\d .()/-]{6,}\d(?![\w])/g, (x) => (/^-\d{10}$/.test(x) || (/^\d{1,5}(?:\.\d{1,5})+$/.test(x) && !/^\d{3}\.\d{3}\.\d{3}/.test(x)) || x.replace(/\D/g, '').length < 8 ? x : ' '));
  for (const nome of nomes) {
    if (nome.trim().length < 3 || GENERICOS.has(normalizar(nome.trim()))) continue;
    tirar(new RegExp(`(?<![\\p{L}\\p{N}])${nome.trim().replace(/[.*+?^${'$'}{}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'));
  }
  return t.replace(/"\s*"|'\s*'|`\s*`|\(\s*\)|\[\s*\]|<\s*>|\{\s*\}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').replace(/^[\s,.;:)\]>}]+|[\s,;:(\[<{-]+$/g, '').trim();
}

/**
 * O que pode ir para uma pesquisa: a mensagem ou o código do erro. Caminhos, e-mails, chaves, IPs, endereços e nomes saem.
 * Na dúvida, tira: uma pesquisa pior é melhor do que mandar um dado da pessoa. Vazio quando não sobra nada útil.
 */
export function limparErroParaPesquisa(texto: string, nomes: readonly string[] = []): string {
  let t = semDadoPessoal(texto.slice(0, 2000), nomes);
  if (t.length > 200) t = t.slice(0, 200).replace(/\s+\S*$/, '');
  return /[\p{L}]{3}|0x[\da-f]{3}|\d{3}/iu.test(t) ? t : '';
}
