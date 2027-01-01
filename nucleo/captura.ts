import { tempoDaMarca } from './gravacao';
import { FALA_DE_MONITOR, lerQualMonitor, monitorFalado, type QualMonitor } from './monitores';
import { limparPontas, normalizar, semGentileza } from './texto';

/** O que entra no print: o monitor em uso, só a janela da frente ou todos os monitores juntos. */
export const ALVOS_DO_PRINT = ['tela', 'janela', 'tudo'] as const;
export type AlvoDoPrint = (typeof ALVOS_DO_PRINT)[number];

export const QUALIDADES_DO_VIDEO = ['leve', 'normal', 'alta'] as const;
export type QualidadeDoVideo = (typeof QUALIDADES_DO_VIDEO)[number];
/** `lado`: a altura máxima da imagem. Zero deixa no tamanho do monitor. `taxa`: bits por segundo. */
export const VIDEO: Record<QualidadeDoVideo, { nome: string; lado: number; quadros: number; taxa: number }> = {
  leve: { nome: 'leve, em 720p', lado: 720, quadros: 30, taxa: 4_000_000 },
  normal: { nome: 'normal, em 1080p', lado: 1080, quadros: 30, taxa: 8_000_000 },
  alta: { nome: 'alta, no tamanho do monitor e com 60 quadros', lado: 0, quadros: 60, taxa: 16_000_000 },
};
export const MINUTOS_DO_VIDEO = { min: 1, max: 240, normal: 30 } as const;

export interface ConfigGravador { som: boolean; microfone: boolean; monitor: QualMonitor; qualidade: QualidadeDoVideo; minutos: number }
export const GRAVADOR_PADRAO: ConfigGravador = { som: false, microfone: false, monitor: 0, qualidade: 'normal', minutos: MINUTOS_DO_VIDEO.normal };

/** `desde` e `ate` em milissegundos. Em zero, o vídeo ainda não começou. */
export interface EstadoGravador { etapa: 'parado' | 'abrindo' | 'gravando' | 'salvando'; desde: number; ate: number; som: boolean; microfone: boolean }
export const GRAVADOR_PARADO: EstadoGravador = { etapa: 'parado', desde: 0, ate: 0, som: false, microfone: false };

const dois = (n: number) => String(n).padStart(2, '0');
/** "Print 2026-12-31 02h15m07.png". A segunda do mesmo segundo ganha um número. */
export const nomeDaCaptura = (tipo: 'Print' | 'Gravação' | 'Imagem' | 'Vídeo' | 'Música' | 'Efeito' | 'Narração' | 'Corte', d: Date, fim: string, vez = 1): string =>
  `${tipo} ${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}h${dois(d.getMinutes())}m${dois(d.getSeconds())}${vez > 1 ? ` (${vez})` : ''}.${fim}`;

export const tamanhoDito = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
export const minutosDitos = (m: number): string => (m === 1 ? '1 minuto' : m % 60 ? `${m} minutos` : m === 60 ? '1 hora' : `${m / 60} horas`);
/** "print" ou "gravação" pedem o último que ele tirou, e não um arquivo com essa palavra no nome. */
export function ehACaptura(busca: string): ((nome: string) => boolean) | null {
  const n = normalizar(busca).trim();
  const tipo = /^(?:o |a )?(?:ultim[oa] )?(?:(print|screenshot)|gravacao)(?: d[ae] tela)?$/.exec(n);
  return tipo ? (nome) => (tipo[1] ? /^Print \d{4}-/ : /^Gravação \d{4}-/).test(nome.normalize('NFC')) : null;
}
export const tempoGravado = (ms: number): string => tempoDaMarca(ms);

const PRINT = '(?:prints?(?: ?screen)?|printscreen|screenshot|screen shot|captura de tela)';
/** A pessoa falou de print ou de guardar a tela em imagem. Vale para saber se a ideia foi dela. */
export const pediuPrint = (texto: string): boolean => new RegExp(`\\b${PRINT}\\b|\\bprinta\\w*\\b|\\b(?:foto|imagem|captur\\w+) d[ea]s? (?:minha )?(?:tela|janela|monitor)\\b`).test(normalizar(texto));
/** A pessoa falou de gravar a tela ou de filmar o que está nela. */
export const pediuGravar = (texto: string): boolean => /\b(?:grav|film)\w*\b/.test(normalizar(texto));

type EscolhasDoVideo = { microfone?: boolean; som?: boolean; monitor?: QualMonitor; minutos?: number; qualidade?: QualidadeDoVideo };
type PedidoDeCaptura =
  | { acao: 'tirar_print'; args: { alvo?: AlvoDoPrint; monitor?: QualMonitor; programa?: string } }
  | { acao: 'gravar_tela'; args: EscolhasDoVideo }
  | { acao: 'abrir_criado'; args: { busca?: 'print' | 'gravação'; pasta?: true } }
  | { acao: 'parar_de_gravar'; args: Record<string, never> }
  | { acao: 'ajustar'; args: { opcao: 'gravar_microfone' | 'gravar_som' | 'gravar_monitor' | 'gravar_qualidade' | 'gravar_minutos' | 'gravar_tela'; valor: string } };

const TIRA = '(?:tira|tire|tirar|bate|bata|bater|da|de|faz|faca|fazer|captura|capture|capturar|salva|salve|salvar|quero|preciso de)';
const SO_PRINT = new RegExp(`^(?:${TIRA}(?: (?:um|uma|o|a|outro|outra|mais um|mais uma))? ${PRINT}|${PRINT}|(?:printa|printar|captura|capture|capturar)(?= )|(?:salva|salve|salvar) (?:uma |a )?(?:foto|imagem)(?= d))(?= |$)(.*)$`);
const JANELA = /^(?:(?:so )?(?:d?(?:a|essa|esta)|n?(?:essa|esta)) (?:janela|aba|pagina)(?: da frente| aberta)?|(?:d?(?:o|esse|este)) programa(?: aberto)?)$/;
const TUDO = /^(?:de tudo|tudo|(?:d?(?:e|as|os|e todas as|e todos os)) (?:telas|monitores|dois monitores|duas telas|tres monitores|tres telas)|todas as telas|todos os monitores)$/;
const TELA = /^(?:(?:(?:d?a )?minha|d?a|d?essa|d?esta|nessa|nesta|de)? ?tela(?: (?:toda|inteira|agora))?|(?:da )?area de trabalho|d?isso|d?aqui)$/;
/** "print do Discord". Se não for um programa aberto, o pedido segue para a IA. */
const PROGRAMA = /^(?:so )?d[oa] (?:(?:janela|programa|aplicativo|app|aba) d[oa] )?(?!meu |minha |seu |sua )([a-z0-9][\w.+-]*(?: [\w.+-]+){0,3})$/;
const SEM_NOME = /\b(?:e|que|com|sem|tela|telas|monitor|monitores|janela|janelas|aba|pagina|site|video|post|mensagem|conversa|erro|codigo|jogo|programa|outr[oa]|cliente|arquivo|pasta|imagem|foto)\b|^(?:n[oa]|em)\b/;

function interpretarPrint(n: string): PedidoDeCaptura | null {
  if (/^(?:printa(?: (?:agora|ai|pra mim|para mim))?|(?:(?:tira|tire|bate|bata|faz|faca) )?(?:uma |a )?foto d(?:a|essa|esta) (?:minha )?tela(?: (?:agora|ai|pra mim|para mim))?|(?:salva|salve) (?:a |essa )?(?:minha )?tela)$/.test(n)) return { acao: 'tirar_print', args: {} };
  const m = SO_PRINT.exec(n);
  if (!m) return null;
  const resto = m[1]!.replace(/ (?:e salva|e guarda|e copia|agora|ai|pra mim|para mim)$/, '').trim();
  if (!resto) return /^(?:printar|captur\w+|salv\w+ (?:uma |a )?(?:foto|imagem))$/.test(n) ? null : { acao: 'tirar_print', args: {} };
  if (JANELA.test(resto)) return { acao: 'tirar_print', args: { alvo: 'janela' } };
  if (TUDO.test(resto)) return { acao: 'tirar_print', args: { alvo: 'tudo' } };
  if (TELA.test(resto)) return { acao: 'tirar_print', args: {} };
  if (new RegExp(`^(?:d[oa] |n[oa] |o |a )?(?:meu |minha )?${FALA_DE_MONITOR}$`).test(resto)) return { acao: 'tirar_print', args: { monitor: monitorFalado(resto) } };
  const programa = PROGRAMA.exec(resto)?.[1];
  return programa && !SEM_NOME.test(programa) ? { acao: 'tirar_print', args: { alvo: 'janela', programa } } : null;
}

const GRAVA = /^(?:(?:comeca|comece|comecar|inicia|inicie|iniciar) (?:a |uma |)(?:gravar|gravacao)(?: d)?|grava|grave|gravar|filma|filme|filmar|faz uma gravacao|faca uma gravacao|quero gravar) ?(?:(?:um |o )?video )?(?:a |o |da |do |d?essa |d?esse )?(?:minha |meu )?(?:tela|monitor|jogo|partida|gameplay|jogatina)$|^(?:comeca|comece|inicia|inicie) (?:a gravar|(?:a |uma )?gravacao)$/;
const MIC = '(?:o |a |meu |minha |o meu |a minha )?(?:microfone|mic|voz)';
const SOM = '(?:o )?(?:som|audio)(?: d[oa] (?:pc|computador|jogo|sistema|tela))?';

const TEMPO = '(\\d{1,3}|um|uma|dois|duas|tres|cinco|dez|quinze|vinte|trinta) (minutos?|horas?)';
/** Tira do pedido os "com microfone", "por 5 minutos" e "do monitor 2", e o que sobra tem que ser só "grava a tela". */
function interpretarGravarTela(n: string): PedidoDeCaptura | null {
  const args: EscolhasDoVideo = {};
  let t = ` ${n.replace(/,/g, ' ').replace(/\s+/g, ' ')} `;
  const tirar = (re: RegExp, f: (m: RegExpExecArray) => void) => { const m = re.exec(t); if (m) { f(m); t = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.replace(/\s+/g, ' '); } };
  tirar(new RegExp(` sem ${MIC}(?= )`), () => { args.microfone = false; });
  tirar(new RegExp(` sem ${SOM}(?= )`), () => { args.som = false; });
  tirar(new RegExp(` (?:com|e) ${SOM} e (?:com )?${MIC}(?= )`), () => { args.som = args.microfone = true; });
  tirar(new RegExp(` (?:com|e) ${MIC} e (?:com )?${SOM}(?= )`), () => { args.som = args.microfone = true; });
  tirar(new RegExp(` com ${MIC}(?= )`), () => { args.microfone = true; });
  tirar(new RegExp(` com ${SOM}(?= )`), () => { args.som = true; });
  tirar(/ (?:em|com|na) (?:qualidade )?(leve|baixa|normal|alta|maxima|720p|1080p|4k)(?: qualidade)?(?= )/, (m) => { args.qualidade = lerQualidade(m[1]!)!; });
  const tempo = (m: RegExpExecArray) => {
    const v = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, cinco: 5, dez: 10, quinze: 15, vinte: 20, trinta: 30 }[m[1]!] ?? Number(m[1]);
    args.minutos = Math.min(MINUTOS_DO_VIDEO.max, Math.max(MINUTOS_DO_VIDEO.min, v * (m[2]!.startsWith('hora') ? 60 : 1)));
  };
  tirar(new RegExp(` (?:por|durante) ${TEMPO}(?= )`), tempo);
  tirar(new RegExp(` ${TEMPO}(?= d[aeo] )`), tempo);
  const monitor = monitorFalado(t);
  if (monitor) { args.monitor = monitor; t = t.replace(new RegExp(`(?:tela )?(?:d[oa] |n[oa] |o |a )?${FALA_DE_MONITOR}`), 'tela'); }
  t = t.replace(/ (?:agora|ai|pra mim|para mim|toda|inteira) /g, ' ').trim();
  return GRAVA.test(t) ? { acao: 'gravar_tela', args } : null;
}

const PARA = /^(?:(?:pode )?(?:para|pare|parar|termina|termine|terminar|encerra|encerre|encerrar|finaliza|finalize|finalizar) (?:de gravar|(?:a |essa )?gravacao da)(?: (?:a |minha |a minha )?tela| (?:o )?video)?|(?:pode )?(?:para|pare|parar|finaliza|finalize|termina|termine|encerra|encerre|cancela|cancele) (?:a |essa |com a )?gravacao|(?:parei|terminei|acabei) (?:de|a) gravar a (?:minha )?tela|salva (?:a |essa )gravacao)$/;

const LIGA = '(?:liga|ligue|ligar|ativa|ative|ativar|coloca|coloque|poe|ponha|quero|grava|grave|gravar)';
const DESLIGA = '(?:desliga|desligue|desligar|desativa|desative|tira|tire|tirar|nao grava|nao grave|nao quero)';
const NA_GRAVACAO = '(?: (?:na|da|nas|das) (?:gravacao|gravacoes)(?: d[ea] tela)?| (?:no|do|nos|dos) videos?(?: da tela)?| quando (?:for |voce )?grava(?:r)?(?: a tela)?)';

/** As opções da gravação, sempre com "na gravação" ou "nos vídeos" na frase: "liga o microfone" sozinho é outra coisa. */
function interpretarOpcao(n: string): PedidoDeCaptura | null {
  const ajuste = (opcao: Extract<PedidoDeCaptura, { acao: 'ajustar' }>['args']['opcao'], valor: string): PedidoDeCaptura => ({ acao: 'ajustar', args: { opcao, valor } });
  for (const [re, opcao] of [[MIC, 'gravar_microfone'], [SOM, 'gravar_som']] as const) {
    if (new RegExp(`^${LIGA} ${re}${NA_GRAVACAO}$`).test(n)) return ajuste(opcao, 'sim');
    if (new RegExp(`^${DESLIGA} ${re}${NA_GRAVACAO}$`).test(n)) return ajuste(opcao, 'não');
  }
  const qualidade = /^(?:(?:muda|mude|coloca|coloque|deixa|deixe|poe|ponha|quero) )?(?:a )?(?:qualidade d(?:a gravacao(?: da tela)?|os videos|o video) (?:(?:para|pra|em|na) )?(leve|baixa|normal|media|alta|maxima)|gravacao(?: da tela)? (?:em |na |com )?(?:qualidade )?(leve|baixa|normal|media|alta|maxima))$/.exec(n);
  if (qualidade) return ajuste('gravar_qualidade', (qualidade[1] ?? qualidade[2])!);
  const limite = /^(?:(?:muda|mude|coloca|coloque|deixa|deixe) )?(?:o )?(?:limite|tempo (?:maximo|limite)) d(?:a gravacao(?: da tela)?|os videos|e gravacao) (?:(?:para|pra|em|de) )?(.+ (?:minutos?|horas?))$/.exec(n);
  if (limite) return ajuste('gravar_minutos', limite[1]!);
  const monitor = new RegExp(`^(?:grava|grave|gravar) sempre (?:o |a )?(${FALA_DE_MONITOR}|monitor em uso|tela em uso)$`).exec(n);
  if (monitor) return ajuste('gravar_monitor', monitor[1]!);
  if (/^nao (?:grava|grave) (?:mais )?(?:a |minha |a minha )?tela(?: sem perguntar)?$|^(?:desliga|desligue|bloqueia|bloqueie) (?:o |a )?(?:gravar|gravacao d[ea]) (?:a )?tela$/.test(n)) return ajuste('gravar_tela', 'não');
  return null;
}

/** "abre o print" e "mostra a gravação": o último que ele salvou. */
const ABRE = /^(?:abre|abra|abrir|mostra|mostre|mostrar) (?:o |a |esse |essa |meu |minha )?(?:ultim[oa] )?(?:(print|screenshot|captura)|(?:gravacao|video)(?= (?:d[ae] |que |gravado)|$))(?: d[ae] (?:minha )?tela| gravado| que (?:voce|vc|eu) (?:acabou de |acabei de )?(?:tirou|tirar|tirei|salvou|salvar|gravou|gravar|gravei|fez|fazer))?$/;

const LUGAR = '(?:a |essa |na |da )?(?:pasta|local|lugar)';
const COISA_DELE = '(print|prints|screenshots?|capturas?|gravacao|gravacoes|video|videos|imagem|foto|arquivo)';
/** "abre a pasta dos prints", "abre a pasta onde você salvou", "mostra o print na pasta": a pasta, e nunca a foto. */
const PASTA = [
  new RegExp(`^(?:abre|abra|abrir|mostra|mostre|mostrar|vai|va|entra|entre|quero(?: ver| abrir)?)(?: (?:pra|para|n))? ?${LUGAR} (?:onde (?:(?:voce|vc|ele) )?(?:esta|ta|fica|ficou|salvou|salva|guardou|guarda|colocou|botou|foi)(?: salv[oa])?|em que (?:voce |vc )?(?:salvou|guardou)|d(?:o|a|os|as|esse|essa|esses|essas))(?: (?:o |a |os |as |esse |essa |ultim[oa] |meus? |minhas? )*${COISA_DELE}(?: d[ae] tela)?)?(?: que (?:voce|vc|eu) (?:acabou de |acabei de )?(?:tirou|tirar|tirei|salvou|salvar|gravou|gravar|gravei|fez|fazer))?$`),
  new RegExp(`^(?:abre|abra|abrir|mostra|mostre|mostrar) (?:o |a |esse |essa |ultim[oa] )*${COISA_DELE} na pasta(?: del[ea])?$`),
];
function interpretarPasta(n: string): PedidoDeCaptura | null {
  for (const re of PASTA) {
    const m = re.exec(n);
    const coisa = m?.[1] ?? '';
    // "abre a pasta do" sem dizer do quê, "abre a pasta dos vídeos" e "a pasta das fotos" são da pessoa.
    if (!m || (!coisa && !/ onde | em que /.test(n)) || (/^(?:videos?|fotos?|imagem|arquivo)$/.test(coisa) && !/ onde | em que | que |na pasta|d[ae] tela$/.test(n))) continue;
    const args = { pasta: true as const };
    return { acao: 'abrir_criado', args: /^(?:print|screenshot|captura)/.test(coisa) ? { busca: 'print', ...args } : /^(?:gravac|video)/.test(coisa) ? { busca: 'gravação', ...args } : args };
  }
  return null;
}

const DA_PASTA = '(?:a |essa |esta |minha |a minha |a sua )?pasta';
/** A pessoa quer ver a pasta, e não o arquivo que está nela. "abre a foto da pasta tal" continua sendo a foto. */
export const pediuAPasta = (texto: string): boolean => {
  const n = normalizar(texto).replace(/[.,!?;]+/g, ' ').replace(/\s+/g, ' ').trim();
  // "abre a pasta tal e depois abre o relatório": cada coisa é uma.
  if ((n.match(/\b(?:abr[aei]\w*|mostr\w+)\b/g) ?? []).length > 1) return false;
  return new RegExp(`\\b(?:abr[aei]\\w*|mostr\\w+|entr[ae]\\w*|vai|ver|quer(?:o|ia)|pedi|falei|era|nao)(?: (?:ai|la|aqui|pra mim|para mim|me|so))* (?:(?:n|pra |para )?${DA_PASTA})\\b`).test(n) || /\bna pasta(?: del[ea])?$/.test(n) && /^(?:me )?mostr/.test(n);
};

/** "abre a pasta" ou "eu pedi a pasta", sem dizer qual. Logo depois de criar algo, é a pasta dele. */
export const soAPasta = (texto: string): boolean => new RegExp(`^(?:(?:nao |cara |mano )*(?:eu )?(?:abre|abra|abrir|mostra|mostre|quero|queria|pedi|falei|era)(?: (?:ai|me|pra (?:voce |vc )?(?:abrir|mostrar)|ver|abrir))* ${DA_PASTA}|nao(?: e isso)? ${DA_PASTA})(?: (?:del[ea]|disso|onde (?:ele |ela )?(?:esta|ta)))?(?: (?:e )?nao (?:a |o )?(?:foto|imagem|arquivo|print|video))?$`)
  .test(normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/[.,!?;]+/g, ' ').replace(/\s+/g, ' ').trim());

/** "printa a tela", "grava a tela com microfone por 5 minutos", "para de gravar". O que tiver mais coisa na frase fica para a IA. */
export function interpretarCaptura(texto: string): PedidoDeCaptura | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/\s+/g, ' ').trim();
  if (!n || n.length > 120) return null;
  if (PARA.test(n)) return { acao: 'parar_de_gravar', args: {} };
  const pasta = interpretarPasta(n);
  if (pasta) return pasta;
  const abre = ABRE.exec(n);
  // "abre o vídeo" sozinho pode ser qualquer um.
  if (abre && (abre[1] || !/ video$/.test(n))) return { acao: 'abrir_criado', args: { busca: abre[1] ? 'print' : 'gravação' } };
  return interpretarPrint(n) ?? interpretarOpcao(n) ?? interpretarGravarTela(n);
}

/** O valor de "gravar_monitor": um número, o principal do Windows, ou zero para o monitor em uso. Os outros dependem de onde a pessoa está, então não servem para sempre. */
export function lerMonitor(valor: string): number | 'principal' | null {
  const m = lerQualMonitor(valor);
  return m === 'esquerda' ? 1 : typeof m === 'number' || m === 'principal' ? m : null;
}

export function lerQualidade(valor: string): QualidadeDoVideo | null {
  const n = normalizar(valor);
  return /\b(?:leve|baixa|menor|720p?)\b/.test(n) ? 'leve' : /\b(?:normal|media|1080p?)\b/.test(n) ? 'normal' : /\b(?:alta|maxima|melhor|4k|60)\b/.test(n) ? 'alta' : null;
}
