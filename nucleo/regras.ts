import type { Cuidado } from './cuidado';
import { lerOpcoes } from './comparar';
import type { Args } from './esquema';
import type { Ferramenta } from './ferramentas/registro';
import { enderecosNoTexto } from './internet';
import { SITES } from './intencoes';
import { limparPontas, normalizar } from './texto';
import { novoId } from './tipos';

/**
 * O que a pessoa disse uma vez e vale para sempre. Quem confere é este código, antes de cada ação: a IA nem fica sabendo que
 * poderia tentar. Só existe regra que dá para conferir. O resto vira preferência na memória.
 */
export type TipoDeRegra = 'nunca' | 'pergunte' | 'pode';
export type Fazer = 'ler' | 'mudar' | 'apagar';
export type Assunto = 'mandar' | 'email' | 'publicar' | 'comprar' | 'apagar' | 'instalar' | 'baixar' | 'comando' | 'tela' | 'print' | 'camera' | 'gravar' | 'navegador' | 'pesquisar' | 'abrir' | 'fechar' | 'arquivos' | 'agentes' | 'tudo';
/** Tudo que estiver preenchido precisa bater. */
export interface AlvoDaRegra {
  assunto?: Assunto;
  /** O nome de uma ferramenta, quando a frase é o título dela. */
  ferramenta?: string;
  /** Um serviço: o conector com este nome, ou o site dele. */
  servico?: string;
  /** Pasta ou arquivo, pelo caminho real. */
  pasta?: string;
  /** O domínio, sem www. Vale para os subdomínios. */
  site?: string;
  /** Com abrir ou fechar: qual programa. */
  programa?: string;
  fazer?: Fazer;
  /** 0 é domingo. */
  dias?: number[];
  /** Minutos do dia. Quando `ate` vem antes de `das`, passa da meia-noite. */
  das?: number;
  ate?: number;
}
export interface Regra { id: string; frase: string; tipo: TipoDeRegra; alvo: AlvoDaRegra; ligada: boolean; vezes: number; criadaEm: string; ultimaEm?: string }

export const MAX_REGRAS = 40;
const MAX_FRASE = 200;
const TIPOS: readonly TipoDeRegra[] = ['nunca', 'pergunte', 'pode'];
const PESO: Record<TipoDeRegra, number> = { nunca: 3, pergunte: 2, pode: 1 };

// ---------------------------------------------------------------- o que cada ação é

/** O que vai acontecer agora. `pastas`: as pastas de regras em que esta ação encosta. `sites`: os endereços que ela abre. */
export interface Ato {
  f: Pick<Ferramenta, 'nome' | 'grupo' | 'soLeitura' | 'sai' | 'conector' | 'quieta'>;
  args: Args;
  pastas?: readonly string[];
  sites?: readonly string[];
  /** Um clique dentro de usar_tela ou usar_navegador. */
  cuidado?: Cuidado;
  /** O título e o programa da janela em que é o clique. */
  janela?: string;
}

const palavras = (t: string): string => ` ${normalizar(t.replace(/([a-z0-9])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim()} `;
const MANDA = / (?:send|sends|reply|replies|respond|post|posts|publish|tweet|share|forward|invite|comment|comments|message|mandar|enviar|responder|publicar|postar|compartilhar|encaminhar|convidar|comentar|draft send) /;
const PUBLICA = / (?:post|posts|publish|tweet|upload|publicar|postar|share|compartilhar|comment|comentar) /;
const CORREIO = / (?:e ?mails?|gmail|outlook|hotmail|protonmail|mailbox|inbox|correio|resend|mailchimp) /;
const APAGA_NO_TERMINAL = /(?:^|[\s;&|({/])(?:rm|del|erase|rd|rmdir|remove-item|ri|rimraf|shred|unlink|clear-recyclebin|clear-content|truncate)(?:\.exe)?(?=\s|$)|\brmtree\b|\brm(?:sync|dirsync)?\s*\(|\.delete\s*\(|\s-delete\b|\bgit\s+clean\b|\/(?:mir|purge)\b|--delete\b/i;
const INSTALA = /\b(?:winget|choco|scoop|brew|apt|apt-get|dnf|yum|pacman|snap|flatpak|pip3?|pipx|uv|npm|pnpm|yarn|bun|cargo|gem|go|msiexec|add-appxpackage|install-module|install-package)\b[^;&|\n]*\b(?:install|add|i|ci|upgrade|-s)\b|\bmsiexec\b|\badd-appxpackage\b|\binstall-(?:module|package)\b|\b(?:npx|bunx|pnpm dlx)\b/i;
const BAIXA = /\b(?:curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm|start-bitstransfer|bitsadmin|downloadfile|downloadstring|git\s+clone|yt-dlp|aria2c)\b/i;
const MANDA_NO_TERMINAL = /\b(?:git\s+push|gh\s+(?:pr|issue|release|gist)\s+(?:create|comment|review|merge|edit)|send-mailmessage|npm\s+publish|sendmail)\b|\bcurl\b.*(?:\s-(?:d|F|T|X\s*(?:POST|PUT|PATCH))|--data|--form|--upload-file)|-method\s+(?:post|put|patch)/i;
const TELA = new Set(['ver_tela', 'acompanhar_tela', 'usar_tela']);
const CAMERA = new Set(['ver_camera', 'mao', 'fotografar']);
const GRAVA = new Set(['gravar_tela', 'reuniao', 'legenda', 'acompanhar_reuniao']);
const PESQUISA = new Set(['pesquisar', 'pesquisar_na_web', 'pesquisar_a_fundo', 'ler_pagina', 'vigiar_pagina', 'comparar_compra', 'usar_navegador', 'cotacao', 'previsao_do_tempo']);
const MANDAM = new Set(['mandar_mensagem', 'mandar_agente', 'mandar_para_o_celular', 'abrir_pr', 'ligar_para']);

const noTerminal = (a: Ato): string => (a.f.nome === 'rodar_comando' ? String(a.args.comando ?? '') : '');
const doConector = (a: Ato): string => (a.f.conector ? palavras(`${a.f.nome} ${a.f.conector.nome}`) : '');
/** O que o conector diz de si veio de fora: se o nome fala em mandar, não vale como só consulta. */
const soConsulta = (a: Ato): boolean => (a.f.conector ? a.f.conector.le === true && !MANDA.test(doConector(a)) : a.f.soLeitura === true);
const apaga = (a: Ato): boolean => a.cuidado === 'apagar' || a.f.conector?.apaga === true || /^(?:apagar|limpar|esquecer|esvaziar)_/.test(a.f.nome) || APAGA_NO_TERMINAL.test(noTerminal(a));
const manda = (a: Ato): boolean => a.cuidado === 'enviar' || a.cuidado === 'social' || MANDAM.has(a.f.nome) || (!!a.f.conector && !soConsulta(a)) || MANDA_NO_TERMINAL.test(noTerminal(a));

/** Quando dá dúvida, conta como sendo: uma regra a mais pergunta ou para, e uma a menos deixa passar. */
const EH: Record<Assunto, (a: Ato) => boolean> = {
  mandar: manda,
  email: (a) => (a.f.conector ? CORREIO.test(doConector(a)) && !soConsulta(a) : a.cuidado === 'enviar' ? CORREIO.test(palavras(`${a.janela ?? ''} ${(a.sites ?? []).join(' ')}`)) || (a.sites ?? []).some((s) => noSite('mail.google.com', s)) : /\bsend-mailmessage\b|\bsendmail\b/i.test(noTerminal(a)) || (a.f.nome === 'mandar_mensagem' && /mail/i.test(JSON.stringify(a.args)))),
  publicar: (a) => a.cuidado === 'enviar' || a.f.nome === 'abrir_pr' || (!!a.f.conector && !soConsulta(a) && PUBLICA.test(doConector(a))) || MANDA_NO_TERMINAL.test(noTerminal(a)),
  comprar: (a) => a.cuidado === 'dinheiro' || a.f.conector?.paga === true,
  apagar: apaga,
  instalar: (a) => a.cuidado === 'instalar' || INSTALA.test(noTerminal(a)),
  baixar: (a) => a.cuidado === 'instalar' || BAIXA.test(noTerminal(a)) || INSTALA.test(noTerminal(a)),
  comando: (a) => a.f.nome === 'rodar_comando',
  tela: (a) => TELA.has(a.f.nome),
  print: (a) => a.f.nome === 'tirar_print',
  camera: (a) => CAMERA.has(a.f.nome),
  gravar: (a) => GRAVA.has(a.f.nome),
  navegador: (a) => a.f.nome === 'usar_navegador',
  pesquisar: (a) => PESQUISA.has(a.f.nome),
  abrir: (a) => a.f.nome === 'abrir_programa',
  fechar: (a) => a.f.nome === 'fechar_programa' || /\b(?:taskkill|stop-process|pkill|killall|kill)\b/i.test(noTerminal(a)),
  arquivos: (a) => a.f.grupo === 'arquivos' && !a.f.soLeitura,
  agentes: (a) => a.f.nome === 'chamar_agente' || a.f.nome === 'mandar_servico' || a.f.nome === 'mandar_agente',
  tudo: (a) => a.cuidado !== undefined || (!soConsulta(a) && !a.f.quieta),
};

const fazDe = (a: Ato): Fazer => (apaga(a) ? 'apagar' : soConsulta(a) ? 'ler' : 'mudar');
/** O terminal pode ler, mudar e apagar na mesma linha: só o apagar dá para separar. */
function bateFazer(quer: Fazer, a: Ato): boolean {
  if (a.f.nome === 'rodar_comando') return quer !== 'apagar' || apaga(a);
  const e = fazDe(a);
  return quer === e || (quer === 'mudar' && e === 'apagar');
}

export const dominio = (endereco: string): string => {
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(endereco) ? endereco : `https://${endereco}`).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, ''); } catch { return ''; }
};
export const noSite = (site: string, endereco: string): boolean => { const d = dominio(endereco); return d !== '' && (d === site || d.endsWith(`.${site}`)); };
const doServico = (servico: string, endereco: string): boolean => Object.hasOwn(SITES, servico) && noSite(dominio(SITES[servico]!), endereco);

const DO_YOUTUBE = new Set(['assistir_youtube', 'video_do_criador']);
/** Os endereços que uma ação abre, pelos argumentos dela. */
export function sitesDe(nome: string, args: Args): string[] {
  const l: string[] = [];
  for (const c of ['url', 'endereco', 'pagina', 'link', 'video']) if (typeof args[c] === 'string' && /\.[a-z]{2,}|:\/\//i.test(args[c])) l.push(args[c]);
  for (const c of ['site', 'endereco', 'pagina']) { const s = normalizar(String(args[c] ?? '')).trim(); if (s && Object.hasOwn(SITES, s)) l.push(SITES[s]!); }
  if (DO_YOUTUBE.has(nome)) l.push(SITES.youtube!);
  if (nome === 'pesquisar') l.push(args.onde === 'youtube' ? SITES.youtube! : SITES.google!);
  if (nome === 'comparar_compra') l.push(...lerOpcoes(String(args.opcoes ?? '')).map((o) => o.url));
  if (nome === 'rodar_comando') l.push(...enderecosNoTexto(String(args.comando ?? '')));
  // O pedido de quem trabalha no navegador ou na tela pode dizer o site com as palavras da pessoa.
  if (nome === 'usar_navegador' || nome === 'usar_tela') l.push(...enderecosNoTexto(String(args.objetivo ?? '')));
  return l.filter((e) => dominio(e) !== '');
}

const mesmoPrograma = (quer: string, a: Ato): boolean => {
  const junto = (t: string) => normalizar(t).replace(/[^a-z0-9]/g, '');
  const q = junto(quer), tem = junto([a.args.nome, a.args.programa, a.args.qual, noTerminal(a)].filter(Boolean).join(' '));
  return q !== '' && tem.includes(q);
};

/** Está no dia e na hora? Passando da meia-noite, a madrugada ainda é do dia em que começou. */
export function naHora({ dias, das, ate }: AlvoDaRegra, agora: Date): boolean {
  const min = agora.getHours() * 60 + agora.getMinutes();
  const vira = das !== undefined && ate !== undefined && ate <= das;
  const deOntem = vira && min < ate!;
  if (dias && !dias.includes((agora.getDay() + (deOntem ? 6 : 0)) % 7)) return false;
  if (das === undefined || ate === undefined) return true;
  return vira ? min >= das || min < ate : min >= das && min < ate;
}

function bate(r: Regra, a: Ato, agora: Date): boolean {
  const { assunto, ferramenta, servico, pasta, site, programa, fazer } = r.alvo;
  if (!r.ligada || !naHora(r.alvo, agora)) return false;
  if (assunto && !EH[assunto](a)) return false;
  if (ferramenta && a.f.nome !== ferramenta) return false;
  if (programa && !mesmoPrograma(programa, a)) return false;
  if (pasta && !a.pastas?.includes(pasta)) return false;
  if (site && !a.sites?.some((s) => noSite(site, s))) return false;
  if (servico) {
    const doNome = !!a.f.conector && palavras(a.f.conector.nome).includes(palavras(servico));
    // Uma "pode" só vale para o conector: em um site, um clique pode ser qualquer coisa.
    if (!doNome && (r.tipo === 'pode' || !a.sites?.some((s) => doServico(servico, s)))) return false;
    if (fazer && doNome) return bateFazer(fazer, a);
    // No site, só olhar não dá para separar do resto.
    return true;
  }
  return !fazer || bateFazer(fazer, a);
}

/** As regras que valem para esta ação, a mais rígida na frente. */
export const julgar = (regras: readonly Regra[], a: Ato, agora: Date): Regra[] => regras.filter((r) => bate(r, a, agora)).sort((x, y) => PESO[y.tipo] - PESO[x.tipo]);

/** `caminho` é esta pasta, este arquivo, ou está dentro. No Windows e no Mac, maiúscula e minúscula são o mesmo nome. */
export function dentroDaPasta(pasta: string, caminho: string): boolean {
  const junto = (t: string) => { const b = t.normalize('NFC').replace(/\\/g, '/').replace(/\/+$/, ''); return /^(?:[a-z]:|\/(?:users|volumes|private)(?:\/|$))/i.test(b) ? b.toLowerCase() : b; };
  const p = junto(pasta), c = junto(caminho);
  return c === p || c.startsWith(`${p}/`);
}

/** Confere cada caminho do disco antes de ele ser aberto, no meio de uma ação. */
export interface VigiaDeCaminhos {
  /** Lança quando uma regra não deixa. Espera a pessoa quando a regra é perguntar. */
  passar(caminho: string): Promise<void>;
  /** Fica fora das listas e das buscas. */
  escondido(caminho: string): boolean;
}
/** O disco de verdade, para as regras de pasta. Só onde há um. */
export interface CercasDasRegras {
  /** Em quais destas pastas a ação encosta, pelo que ela pediu. */
  tocadas(nome: string, args: Args, pastas: readonly string[], trabalho: string): Promise<string[]>;
  vigiar<T>(v: VigiaDeCaminhos, f: () => Promise<T>): Promise<T>;
}

/** As pastas que têm regra ligada, para quem olha o disco saber o que procurar. */
export const pastasComRegra = (regras: readonly Regra[]): string[] => [...new Set(regras.flatMap((r) => (r.ligada && r.alvo.pasta ? [r.alvo.pasta] : [])))];
/** Os domínios em que ele não entra agora. */
export const sitesProibidos = (regras: readonly Regra[], agora: Date): string[] => regras.flatMap((r) => (r.ligada && r.tipo === 'nunca' && !r.alvo.assunto && !r.alvo.ferramenta && naHora(r.alvo, agora) ? (r.alvo.site ? [r.alvo.site] : r.alvo.servico && Object.hasOwn(SITES, r.alvo.servico) ? [dominio(SITES[r.alvo.servico]!)] : []) : []));

/** Não pula: o que apaga, paga, instala ou mexe em conta pergunta sempre, mesmo com uma "pode". */
export const podePular = (a: Ato): boolean => !a.cuidado && !EH.apagar(a) && !EH.comprar(a) && !EH.instalar(a) && a.f.grupo !== 'terminal' && a.f.grupo !== 'ajustes' && a.f.grupo !== 'plugins';

export const recusa = (r: Regra, ia: boolean): string => `Sua regra não deixa: "${r.frase}".${ia ? ' Nada foi feito. Não tente outro caminho para o mesmo fim: diga à pessoa, em uma frase curta, qual regra parou isto.' : ''}`;

// ---------------------------------------------------------------- o que a pessoa disse

export interface Entendida { tipo: TipoDeRegra; alvo: AlvoDaRegra }

const DIA: Record<string, number> = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const DIAS = '(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(?:-feiras?| feiras?)?';
const HORA = '(\\d{1,2})(?:(?::|h)(\\d{2}))?\\s*(?:h|hs|horas?)?(?: (?:da|de) (manha|tarde|noite|madrugada))?|(meio[- ]dia|meia[- ]noite)';
const minutos = (m: ReadonlyArray<string | undefined>): number | null => {
  if (m[3]) return m[3].startsWith('meio') ? 720 : 0;
  let h = Number(m[0]);
  const min = Number(m[1] ?? 0);
  if ((m[2] === 'tarde' || m[2] === 'noite') && h < 12) h += 12;
  return h <= 24 && min < 60 ? (h % 24) * 60 + min : null;
};

/** Tira o dia e a hora da frase. Nulo quando há uma hora que não deu para entender. */
function tirarHora(n: string): { resto: string; quando: Pick<AlvoDaRegra, 'dias' | 'das' | 'ate'> } | null {
  let resto = n;
  const quando: Pick<AlvoDaRegra, 'dias' | 'das' | 'ate'> = {};
  const tirar = (r: RegExp, usar: (m: RegExpExecArray) => boolean): boolean => {
    const m = r.exec(resto);
    if (!m || !usar(m)) return false;
    resto = limparPontas(`${resto.slice(0, m.index)} ${resto.slice(m.index + m[0].length)}`);
    return true;
  };
  const janela = (das: number | null, ate: number | null): boolean => { if (das === null || ate === null || das === ate) return false; quando.das = das; quando.ate = ate; return true; };
  const h = `(?:${HORA})`;
  const achou = tirar(new RegExp(`\\b(?:entre (?:as )?|d[ae]s? (?:as )?)${h} (?:as?|e(?: as)?|ate(?: as)?|ao) ${h}(?![\\w])`), (m) => janela(minutos(m.slice(1, 5)), minutos(m.slice(5, 9))))
    // De noite, "depois das 22h" vai até de manhã. De dia, até a meia-noite.
    || tirar(new RegExp(`\\b(?:depois|a partir|apos) (?:d?[ao]s? )?${h}(?![\\w])`), (m) => { const d = minutos(m.slice(1, 5)); return janela(d, d !== null && (d >= 18 * 60 || d < 6 * 60) ? 6 * 60 : 0); })
    || tirar(new RegExp(`\\bantes d[ao]s? ${h}(?![\\w])`), (m) => janela(0, minutos(m.slice(1, 5))))
    || tirar(/\b(?:de|a|durante a) noite\b/, () => janela(22 * 60, 6 * 60)) || tirar(/\b(?:de|na|durante a) madrugada\b/, () => janela(0, 6 * 60));
  const dias = (l: number[]): true => { quando.dias = l; return true; };
  const achouDia = tirar(/\b(?:n[oa]s?|aos?|em|durante o)? ?(?:fim|fins|finais|final) de semana\b/, () => dias([0, 6]))
    || tirar(new RegExp(`\\b(?:de )?(${DIAS}) a (${DIAS})\\b`), (m) => { const d = (t: string) => DIA[/^[a-z]+?(?=s?\b|-| )/.exec(t)![0].replace(/s$/, '')]; const a = d(m[1]!), b = d(m[2]!); if (a === undefined || b === undefined) return false; const l: number[] = []; for (let i = a; ; i = (i + 1) % 7) { l.push(i); if (i === b) break; } return dias(l.sort()); })
    || tirar(/\b(?:nos|em) dias? (?:de semana|uteis)\b/, () => dias([1, 2, 3, 4, 5]))
    || tirar(new RegExp(`\\b(?:n[oa]s?|aos?|de|toda?s?(?: [oa]s?)?) ${DIAS}(?:(?:,| e|, e)(?: n?[oa]s?| aos?)? ${DIAS})*\\b`), (m) => dias([...new Set([...m[0].matchAll(/domingo|segunda|terca|quarta|quinta|sexta|sabado/g)].map((x) => DIA[x[0]]!))].sort()));
  if (!achou && /\b(?:depois|a partir|apos|antes|entre) (?:(?:d?[ao]s?|as) )?\d/.test(resto)) return null;
  if (!achouDia && /\b(?:hoje|amanha|ontem|agora|essa semana|esta semana)\b/.test(resto)) return null;
  return { resto, quando };
}

const DONO = '(?:(?:n?[oa]s?|d[oa]s?|em|um|uma|uns|umas|meus?|minhas?|seus?|suas?|nenhuma?|qualquer|mais|nada|algo|coisas?|todos?|todas?|outr[oa]s?) )*';
const EM_MEU_NOME = '(?: (?:por mim|em meu nome|no meu nome|para ninguem|pra ninguem|para fora|para os outros))*';
const MENSAGEM = '(?:nada|mensage(?:m|ns)|recados?|algo|qualquer coisa|coisas?)';
const V = {
  mandar: '(?:mand(?:e|a|ar)|envi(?:e|a|ar)|respond(?:a|e|er)|encaminh(?:e|a|ar)|escrev(?:a|e|er)|dispar(?:e|a|ar))', publicar: '(?:publi(?:que|ca|car)|post(?:e|a|ar)|coment(?:e|a|ar)|compartilh(?:e|a|ar))',
  apagar: '(?:apag(?:ue|a|ar)|exclu(?:a|i|ir)|delet(?:e|a|ar)|remov(?:a|e|er)|jog(?:ue|a|ar) fora|limp(?:e|a|ar))', instalar: '(?:instal(?:e|a|ar))', baixar: '(?:baix(?:e|a|ar)|fa(?:ca|zer) downloads? de)',
  ler: '(?:lei(?:a|o)|le|ler|olh(?:e|a|ar)|ve|veja|ver|consult(?:e|a|ar)|resum(?:a|e|ir))', mudar: '(?:mud(?:e|a|ar)|alter(?:e|a|ar)|edit(?:e|a|ar)|escrev(?:a|e|er)|salv(?:e|a|ar)|cri(?:e|a|ar)|mov(?:a|e|er)|renomei(?:e|a)|renomear|troqu?(?:e|a|ar)|organiz(?:e|a|ar))',
  tocar: '(?:mex(?:a|e|er)|encost(?:e|a|ar)|toqu?(?:e|a|ar)|abr(?:a|e|ir)|entr(?:e|a|ar)|acess(?:e|a|ar)|us(?:e|a|ar)|visit(?:e|a|ar))',
};
const reg = (t: string): RegExp => new RegExp(`^(?:${t})$`);
/** Cada frase inteira que eu sei conferir. Uma sobra que eu não entendo, como "para o João", derruba a regra toda. */
const ASSUNTOS: Array<[Assunto, RegExp]> = [
  ['email', reg(`${V.mandar} ${DONO}(?:e-?mails?|correios?)${EM_MEU_NOME}`)],
  ['mandar', reg(`${V.mandar}(?: ${DONO}?${MENSAGEM})?${EM_MEU_NOME}`)],
  ['mandar', reg(`${V.mandar} (?:${DONO})?${MENSAGEM}${EM_MEU_NOME}`)],
  ['publicar', reg(`${V.publicar}(?: ${DONO}(?:nada|algo|coisas?|posts?|comentarios?|videos?|fotos?))?(?: (?:nas redes(?: sociais)?|na internet|online))?${EM_MEU_NOME}`)],
  ['comprar', reg(`(?:compr(?:e|a|ar)|pag(?:ue|a|ar)|gast(?:e|a|ar)|assin(?:e|a|ar))(?: ${DONO}(?:nada|algo|coisas?|dinheiro|contas?|compras?|assinaturas?|boletos?))?|fa(?:ca|z|zer) ${DONO}(?:compras?|pagamentos?|pix|pedidos?)`)],
  ['apagar', reg(`${V.apagar}(?: ${DONO}(?:nada|algo|coisas?|arquivos?|pastas?|documentos?))?`)],
  ['instalar', reg(`${V.instalar}(?: ${DONO}(?:nada|algo|coisas?|programas?|aplicativos?|apps?|extens(?:ao|oes)|pacotes?))?(?: no (?:meu )?(?:pc|computador))?`)],
  ['baixar', reg(`${V.baixar}(?: ${DONO}(?:nada|algo|coisas?|arquivos?|programas?|videos?))?(?: (?:da internet|no (?:meu )?(?:pc|computador)))?`)],
  ['comando', reg(`(?:rod(?:e|a|ar)|execut(?:e|a|ar)|us(?:e|a|ar)|abr(?:a|e|ir)|mex(?:a|e|er)|d(?:e|a|ar)) ${DONO}(?:comandos?|terminal|powershell|cmd|prompt)(?: (?:no|do) (?:terminal|powershell|cmd|pc|computador))?`)],
  ['print', reg(`tir(?:e|a|ar) ${DONO}(?:prints?|capturas?|fotos?)(?: (?:da|de) (?:minha )?tela)?`)],
  ['tela', reg(`(?:olh(?:e|a|ar)|ve|veja|ver|mex(?:a|e|er)|us(?:e|a|ar)|acompanh(?:e|a|ar)|tir(?:e|a|ar) fotos? d[ae]) ${DONO}tela|(?:us(?:e|a|ar)|mex(?:a|e|er)(?: n| com)?) ?${DONO}(?:mouse|teclado|maozinha)(?: e ${DONO}(?:mouse|teclado))?`)],
  ['camera', reg(`(?:us(?:e|a|ar)|abr(?:a|e|ir)|lig(?:ue|a|ar)|olh(?:e|a|ar)(?: pela)?|me (?:olhe|filme|filmar|olhar)(?: pela)?|mex(?:a|e|er)) ${DONO}(?:camera|webcam)`)],
  ['gravar', reg(`(?:grav(?:e|a|ar)|filme|filmar) ${DONO}(?:nada|tela|audio|reuni(?:ao|oes)|videos?|som)`)],
  ['navegador', reg(`(?:us(?:e|a|ar)|abr(?:a|e|ir)|mex(?:a|e|er)) ${DONO}(?:navegador|browser)`)],
  ['pesquisar', reg(`(?:pesquis(?:e|a|ar)|procur(?:e|a|ar)|busqu?(?:e|a|ar)|entr(?:e|a|ar)|us(?:e|a|ar)) ${DONO}?(?:nada )?(?:na|a) (?:internet|web)`)],
  ['arquivos', reg(`(?:${V.tocar}|${V.mudar}) ${DONO}(?:arquivos?|pastas?|arquivos e pastas)`)],
  ['agentes', reg(`(?:${V.tocar}|cham(?:e|a|ar)|mand(?:e|a|ar)(?: trabalho para)?) ${DONO}agentes?`)],
  ['tudo', reg(`fa(?:ca|z|zer) (?:nada|qualquer coisa|alguma coisa|algo)(?: sozinho)?|(?:mex(?:a|e|er)) em nada`)],
];
const LUGARES = 'area de trabalho|desktop|documentos|downloads|imagens|fotos|videos|musicas';
const SERVICOS = new Set([...Object.keys(SITES), 'outlook', 'hotmail', 'slack', 'discord', 'telegram', 'notion', 'trello', 'asana', 'linear', 'jira', 'google drive', 'drive', 'dropbox', 'onedrive', 'google agenda', 'google calendar', 'calendar', 'figma', 'canva', 'stripe', 'twitter', 'facebook', 'linkedin', 'supabase', 'vercel']);

interface Conhece { /** As ferramentas de agora, para achar uma pelo título, e os conectores pelo nome. */ ferramentas: ReadonlyArray<Pick<Ferramenta, 'nome' | 'titulo' | 'conector'>> }

const raiz = (v: string): string => v.slice(0, Math.max(3, v.length - 2));
function peloTitulo(resto: string, conhece: Conhece): string | undefined {
  const limpar = (t: string) => normalizar(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((p) => p && !/^(?:o|a|os|as|um|uma|de|do|da|no|na|meus?|minhas?|suas?|seus?)$/.test(p));
  const q = limpar(resto);
  if (q.length < 2) return undefined;
  return conhece.ferramentas.find((f) => { if (f.conector) return false; const t = limpar(f.titulo); return t.length === q.length && raiz(t[0]!) === raiz(q[0]!) && t.slice(1).every((p, i) => p.replace(/s$/, '') === q[i + 1]!.replace(/s$/, '')); })?.nome;
}

/** O resto da frase, depois do "nunca". `cru` é o mesmo texto com as letras da pessoa. */
function alvoDe(n: string, cru: string, conhece: Conhece): AlvoDaRegra | null {
  const verbo = (v: string): boolean => new RegExp(`^${v}\\b`).test(n);
  const fazer: Fazer | null = verbo(V.apagar) ? 'apagar' : verbo(V.mudar) ? 'mudar' : verbo(V.ler) ? 'ler' : null;
  if (!fazer && !verbo(V.tocar) && !ASSUNTOS.some(([, r]) => r.test(n)) && !/^(?:fech|abr|encerr|mat|mand|envi|respond|publi|post|coment)/.test(n)) { const t = peloTitulo(n, conhece); return t ? { ferramenta: t } : null; }
  const com = (x: AlvoDaRegra): AlvoDaRegra => ({ ...x, ...(fazer ? { fazer } : {}) });
  const pedaco = (m: RegExpExecArray | null, i = 1): string => (m?.indices?.[i] ? limparPontas(cru.slice(...m.indices[i]!)).replace(/^["'“”]|["'“”]$/g, '') : '');

  // Um caminho escrito inteiro, ou "a pasta tal".
  const caminho = pedaco(/(?:^|\s)["“']?((?:[a-z]:[\\/]|~[\\/]|\/(?:home|users|mnt|media|volumes)\/).+)$/d.exec(n));
  if (caminho) return com({ pasta: caminho });
  const pasta = /^\S+(?: fora)? (?:(?:n?[oa]s?|em|d[oa]s?|nada|arquivos?|com|coisas?|dentro|tudo|minhas?|meus?|que|esta|ta|tem) )*(?:pastas?|diretorio|arquivo)(?: chamad[oa])? (?:d[oae]s? )?(.+)$/d.exec(n);
  if (pasta && (!/^\S+(?: \S+)* arquivo /.test(n.slice(0, pasta.indices![1]![0])) || /\.\w{1,8}$/.test(pasta[1]!))) return com({ pasta: pedaco(pasta) });
  const disco = /^\S+ (?:(?:n?[oa]|em|d[oa]|nada|arquivos?) )*(?:disco|drive|hd|unidade) ([a-z])$/.exec(n);
  if (disco) return com({ pasta: `${disco[1]!.toUpperCase()}:\\` });
  const costume = new RegExp(`^\\S+(?: fora)? (?:(?:n?[oa]s?|em|d[oa]s?|nada|arquivos?|meus?|minhas?|com) )+(${LUGARES})$`).exec(n);
  if (costume && !verbo(V.publicar) && !/^(?:mand|envi)/.test(n)) return com({ pasta: costume[1]! });

  // "no site tal", "x.com" ou um serviço conhecido.
  const [endereco] = enderecosNoTexto(cru);
  const aoSite = (site: string): AlvoDaRegra => { const s = dominio(site); return /^(?:mand|envi|respond)/.test(n) ? { assunto: 'mandar', site: s } : verbo(V.publicar) ? { assunto: 'publicar', site: s } : { site: s }; };
  if (endereco && dominio(endereco) && n.endsWith(normalizar(endereco))) return aoSite(endereco);
  const nome = /^\S+(?: (?:nada|algo|mensagens?|mensagem|posts?|comentarios?|videos?|e-?mails?))* (?:(?:n?[oa]s?|em|d[oa]s?|pel[oa]|meus?|minhas?|com|site|conector) )+(.+)$/.exec(n)?.[1] ?? /^\S+ (.+)$/.exec(n)?.[1];
  const conector = conhece.ferramentas.find((f) => f.conector && new RegExp(`^\\S+ (?:\\S+ )*${normalizar(f.conector.nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(n) && n.split(' ').length <= normalizar(f.conector.nome).split(' ').length + 3)?.conector?.nome;
  const servico = conector ? normalizar(conector) : nome && SERVICOS.has(nome) ? nome : '';
  if (servico) {
    const assunto: Assunto | undefined = /^(?:mand|envi|respond|encaminh)/.test(n) ? 'mandar' : verbo(V.publicar) ? 'publicar' : undefined;
    return { servico, ...(assunto ? { assunto } : fazer ? { fazer } : {}) };
  }

  const assunto = ASSUNTOS.find(([, r]) => r.test(n))?.[0];
  if (assunto) return { assunto };
  const programa = /^(fech(?:e|a|ar)|encerr(?:e|a|ar)|mat(?:e|a|ar)|abr(?:a|e|ir)) (?:(?:o|a|os|as|programa|aplicativo|app|meu|minha) )*([a-z0-9][a-z0-9 .+-]{1,40})$/.exec(n);
  if (programa && !/\b(?:nada|algo|coisa|link|links?|que|eu|nao|isso|esse|essa|e|ou|para|pra|quando|se|sem|com)\b/.test(programa[2]!) && programa[2]!.split(' ').length < 4) return { assunto: programa[1]!.startsWith('abr') ? 'abrir' : 'fechar', programa: programa[2]! };
  if (/^(?:fech(?:e|a|ar)|encerr(?:e|a|ar)) (?:nada|(?:(?:o|a|os|as|meus?|nenhum) )*programas?)$/.test(n)) return { assunto: 'fechar' };
  const t = peloTitulo(n, conhece);
  return t ? { ferramenta: t } : null;
}

const DAQUI = /^(?:(?:por favor|olha|escuta|regra(?: nova)?|nova regra|(?:cria|crie|guarda|guarde|anota|anote|adiciona|adicione)(?: (?:uma|essa|esta))?(?: nova)? regra(?: de que| que)?|(?:a partir|de) (?:de )?(?:agora|hoje)(?: em diante)?|daqui (?:para|pra) (?:a )?frente|lembra(?: sempre)?(?: de)? que|voce|vc)[\s,:.]+)+/;
const SEM_PERGUNTAR = '(?:sem|antes de) (?:me )?(?:perguntar?|pedir(?: (?:a )?(?:minha )?(?:permissao|autorizacao|confirmacao))?|confirmar|avisar)(?: (?:comigo|antes|primeiro|para mim|pra mim|nada))*';

/** Entende a frase inteira, ou nada. Uma parte que o código não sabe conferir derruba a regra. */
export function entenderRegra(frase: string, conhece: Conhece = { ferramentas: [] }): Entendida | null {
  const limpa = limparPontas(frase.normalize('NFC'));
  if (!limpa || limpa.length > MAX_FRASE || frase.trim().endsWith('?')) return null;
  const cheia = normalizar(limpa), inicio = DAQUI.exec(cheia)?.[0].length ?? 0;
  const n = cheia.slice(inicio), cru = limpa.slice(inicio);
  let tipo: TipoDeRegra, meio: [number, number] | undefined, fim = '';
  const pode = new RegExp(`^(?:ja )?(?:pode|podes|tem permissao para|esta liberado para) (?:sempre )?(.+?) ${SEM_PERGUNTAR}(.*)$`, 'd').exec(n) ?? new RegExp(`^nao precisa (?:mais )?(?:me )?(?:perguntar|pedir(?: permissao)?|confirmar)(?: (?:mais|antes|comigo|nada))* (?:para|pra|antes de|quando for) (.+?)()$`, 'd').exec(n);
  const pergunte = new RegExp(`^(?:sempre )?(?:me )?(?:pergunt(?:e|a)|pec?a(?: (?:a )?(?:minha )?(?:permissao|autorizacao))?|pede(?: permissao)?|confirm(?:e|a)|avis(?:e|a))(?: (?:comigo|sempre|para mim|pra mim))* (?:sempre )?(?:antes de|quando for) (.+?)()$`, 'd').exec(n) ?? new RegExp(`^(?:nunca|jamais|nao) (?:mais )?(.+?) ${SEM_PERGUNTAR}(.*)$`, 'd').exec(n) ?? new RegExp(`^(?:so|somente) (.+?) (?:depois de|se) (?:me )?(?:perguntar|eu (?:deixar|autorizar|confirmar))(.*)$`, 'd').exec(n);
  const nunca = /^(?:nunca|jamais|nao|(?:e )?proibido|nao (?:pode|quero que (?:voce )?)) (?:mais |pode |quero que (?:voce )?|deve |e para |e pra )?(.+?)()$/d.exec(n);
  if (pode) [tipo, meio, fim] = ['pode', pode.indices![1], pode[2]!];
  else if (pergunte) [tipo, meio, fim] = ['pergunte', pergunte.indices![1], pergunte[2]!];
  else if (nunca) [tipo, meio] = ['nunca', nunca.indices![1]];
  else return null;
  // A hora sai antes: o que sobra tem que ser uma frase conhecida, do começo ao fim. Só caminho e nome de pasta guardam as letras da pessoa.
  const corpo = cru.slice(...meio!), t = tirarHora(`${normalizar(corpo)}${fim ? ` ${fim.trim()}` : ''}`);
  if (!t) return null;
  const resto = t.resto.replace(/(?: (?:mais|nunca|sozinho|por favor|ta|ok|viu|hein))+$/, '');
  const onde = normalizar(corpo).indexOf(resto);
  const alvo = alvoDe(resto, onde < 0 ? resto : corpo.slice(onde, onde + resto.length), conhece);
  if (!alvo) return null;
  const temHora = Object.keys(t.quando).length > 0;
  if (alvo.assunto === 'tudo' && (tipo === 'pode' || !temHora)) return null;
  // Uma "pode" para o que pergunta sempre não mudaria nada, e prometeria o que ele não faz.
  if (tipo === 'pode' && (alvo.site || (alvo.assunto && SEMPRE_PERGUNTA.has(alvo.assunto)) || alvo.fazer === 'apagar')) return null;
  return { tipo, alvo: { ...alvo, ...t.quando } };
}
const SEMPRE_PERGUNTA: ReadonlySet<Assunto> = new Set(['mandar', 'email', 'publicar', 'comprar', 'apagar', 'instalar', 'baixar', 'comando', 'tela', 'tudo', 'fechar']);

/**
 * Uma ordem falada que é, com certeza, uma regra: "nunca", "sempre me pergunte" ou "a partir de agora". Um "não abra o Chrome"
 * solto é sobre este momento, e fica para a conversa.
 */
export function interpretarRegra(texto: string, conhece: Conhece): { acao: 'regras'; args: { fazer: 'criar' | 'ver'; regra?: string } } | null {
  const n = normalizar(limparPontas(texto));
  if (/^(?:(?:quais|me (?:mostra|diz|fala)|mostra|mostre|ver|ve|abre|abra|lista|liste)(?: sao)?(?: quais sao)?(?: as| suas| minhas)* regras|(?:as )?minhas regras)(?: (?:que eu (?:te )?(?:dei|criei)|suas|minhas))?$/.test(n)) return { acao: 'regras', args: { fazer: 'ver' } };
  const certa = /\b(?:nunca|jamais|sempre|proibido|regra)\b|\b(?:a partir de|de) agora\b|\bdaqui (?:para|pra) (?:a )?frente\b|\bsem (?:me )?(?:perguntar|pedir)\b|\bnao precisa (?:mais )?(?:me )?(?:perguntar|pedir)\b/.test(n);
  const e = entenderRegra(texto, conhece);
  // "Não mande nada depois das 22h" tem hora ou dia, então é para sempre.
  if (!e || !(certa || (e.tipo !== 'pode' && (e.alvo.das !== undefined || (e.alvo.dias && /\b(?:aos|nos|nas|todo|toda|fins? de semana|dias? uteis|dias? de semana)\b|\bde \w+ a \w+/.test(n)))))) return null;
  return { acao: 'regras', args: { fazer: 'criar', regra: limparPontas(texto).slice(0, MAX_FRASE) } };
}

// ---------------------------------------------------------------- contar de volta

const hora = (m: number): string => (m % 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m / 60}h`);
const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const emLista = (l: string[]): string => l.join(', ').replace(/, ([^,]*)$/, ' e $1');
const quandoVale = ({ dias, das, ate }: AlvoDaRegra): string => [
  dias && (dias.length === 2 && dias[0] === 0 && dias[1] === 6 ? 'no fim de semana' : dias.join() === '1,2,3,4,5' ? 'de segunda a sexta' : `só ${emLista(dias.map((d) => NOMES_DIA[d]!))}`),
  das !== undefined && ate !== undefined && `das ${hora(das)} ${ate === 0 ? 'à meia-noite' : `às ${hora(ate)}`}`,
].filter(Boolean).join(', ');
const OQUE: Record<Assunto, string> = {
  mandar: 'mandar algo em seu nome, por conector, clique ou terminal', email: 'mandar e-mail', publicar: 'publicar ou comentar', comprar: 'comprar ou pagar', apagar: 'apagar algo', instalar: 'instalar programas', baixar: 'baixar da internet',
  comando: 'rodar comandos no terminal', tela: 'olhar a tela ou usar o mouse', print: 'tirar print', camera: 'usar a câmera', gravar: 'gravar tela, reunião ou áudio', navegador: 'usar o meu navegador', pesquisar: 'pesquisar ou ler páginas na internet',
  abrir: 'abrir programas', fechar: 'fechar programas', arquivos: 'criar ou mudar arquivos', agentes: 'chamar agentes', tudo: 'fazer qualquer coisa além de consultar',
};
const FAZER: Record<Fazer, string> = { ler: 'ler', mudar: 'criar, mudar ou apagar', apagar: 'apagar' };

/** O que o código entendeu, sem jargão: a pessoa confere antes de salvar. */
const nomeProprio = (t: string): string => t.replace(/(^|\s)([a-z])/g, (_x, a: string, b: string) => a + b.toUpperCase());
export function contarRegra({ tipo, alvo: a }: Entendida, titulo: (ferramenta: string) => string = (f) => f): string {
  const coisa = a.pasta ? `${a.fazer ? FAZER[a.fazer] : 'abrir, ler ou mudar'} o que está em ${a.pasta}`
    : a.ferramenta ? `usar "${titulo(a.ferramenta)}"`
      : a.programa ? `${a.assunto === 'abrir' ? 'abrir' : 'fechar'} ${nomeProprio(a.programa)}`
        : a.servico ? `${a.assunto ? OQUE[a.assunto].replace(', por conector, clique ou terminal', '') : a.fazer ? FAZER[a.fazer] : 'usar'} ${a.assunto ? 'pelo' : 'no'} ${nomeProprio(a.servico)}`
          : a.site ? `${a.assunto ? `${OQUE[a.assunto].replace(', por conector, clique ou terminal', '')} em` : 'entrar em'} ${a.site}`
            : OQUE[a.assunto ?? 'tudo'];
  const quando = quandoVale(a);
  return `${tipo === 'nunca' ? 'Nunca vou' : tipo === 'pergunte' ? 'Vou perguntar antes de' : 'Não preciso perguntar para'} ${coisa}${quando ? `, ${quando}` : ''}.`;
}

export function regrasParaIa(regras: readonly Regra[]): string[] {
  return regras.filter((r) => r.ligada && r.tipo !== 'pode').map((r) => `"${r.frase}"`);
}

const mesmoAlvo = (a: AlvoDaRegra, b: AlvoDaRegra): boolean => { const chave = (x: AlvoDaRegra) => JSON.stringify(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))); return chave(a) === chave(b); };
/** Põe uma regra na lista. Devolve a que já existia quando é a mesma coisa. Nulo: a lista encheu. */
export function porRegra(regras: Regra[], frase: string, e: Entendida, agora: Date): { regra: Regra; nova: boolean } | null {
  const igual = regras.find((r) => r.tipo === e.tipo && mesmoAlvo(r.alvo, e.alvo));
  if (igual) { const nova = !igual.ligada; igual.ligada = true; return { regra: igual, nova }; }
  if (regras.length >= MAX_REGRAS) return null;
  const regra: Regra = { id: novoId(), frase: limparPontas(frase.replace(/["“”\n\r]+/g, ' ')).slice(0, MAX_FRASE), ...e, ligada: true, vezes: 0, criadaEm: agora.toISOString() };
  regras.push(regra);
  return { regra, nova: true };
}

// ---------------------------------------------------------------- disco

const curto = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\u0000-\u001f]/.test(v);
const data = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
const minuto = (v: unknown): v is number => Number.isInteger(v) && Number(v) >= 0 && Number(v) < 1440;
function lerAlvo(v: unknown): AlvoDaRegra | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>, a: AlvoDaRegra = {};
  // Um campo estragado deixaria a regra mais larga ou mais frouxa do que a pessoa disse: fica de fora inteira.
  for (const k of Object.keys(x)) {
    if (k === 'assunto' && Object.hasOwn(EH, String(x.assunto))) a.assunto = x.assunto as Assunto;
    else if (k === 'fazer' && ['ler', 'mudar', 'apagar'].includes(String(x.fazer))) a.fazer = x.fazer as Fazer;
    else if ((k === 'ferramenta' || k === 'servico' || k === 'programa' || k === 'site') && curto(x[k], 200)) a[k] = x[k] as string;
    else if (k === 'pasta' && curto(x.pasta, 1000)) a.pasta = x.pasta;
    else if (k === 'dias' && Array.isArray(x.dias) && x.dias.length > 0 && x.dias.every((d) => Number.isInteger(d) && d >= 0 && d < 7)) a.dias = [...new Set(x.dias as number[])].sort();
    else if ((k === 'das' || k === 'ate') && minuto(x[k])) a[k] = x[k] as number;
    else return null;
  }
  if ((a.das === undefined) !== (a.ate === undefined)) return null;
  return a.assunto || a.ferramenta || a.servico || a.pasta || a.site ? a : null;
}

export function regrasDoDisco(v: unknown): Regra[] {
  const l: Regra[] = [], ids = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []) as Array<Partial<Regra> | null>) {
    const alvo = lerAlvo(x?.alvo);
    if (!x || !alvo || !curto(x.id, 64) || ids.has(x.id) || !curto(x.frase, MAX_FRASE) || !TIPOS.includes(x.tipo as TipoDeRegra) || l.length >= MAX_REGRAS) continue;
    ids.add(x.id);
    l.push({ id: x.id, frase: x.frase, tipo: x.tipo!, alvo, ligada: x.ligada !== false, vezes: Number.isInteger(x.vezes) && x.vezes! > 0 ? x.vezes! : 0, criadaEm: data(x.criadaEm) ? x.criadaEm : new Date(0).toISOString(), ...(data(x.ultimaEm) ? { ultimaEm: x.ultimaEm } : {}) });
  }
  return l;
}
