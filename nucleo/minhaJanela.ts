import { limparPontas, normalizar, semGentileza } from './texto';

/** O que ele faz com a própria janela. Quem mexe é o aplicativo: o Windows não a mostra para os outros quando ela está pequena ou na bandeja. */
export const ACOES_DA_MINHA_JANELA = ['frente', 'minimizar', 'maximizar', 'restaurar', 'esquerda', 'direita', 'outro_monitor', 'tela_cheia', 'sair_da_tela_cheia'] as const;
export type AcaoDaMinhaJanela = (typeof ACOES_DA_MINHA_JANELA)[number];
/** Vazio: deu certo. */
export type RespostaDaMinhaJanela = '' | 'um_monitor' | 'nao_estava' | 'guardada' | 'falhou';
export const RESPOSTAS_DA_MINHA_JANELA: readonly RespostaDaMinhaJanela[] = ['', 'um_monitor', 'nao_estava', 'guardada', 'falhou'];

export const FALAS_DA_MINHA_JANELA: Record<AcaoDaMinhaJanela, string> = {
  frente: 'Estou na frente.', minimizar: 'Pronto, me minimizei. Continuo aqui.', maximizar: 'Pronto, ocupei o monitor.', restaurar: 'Voltei ao tamanho normal.',
  esquerda: 'Fiquei do lado esquerdo.', direita: 'Fiquei do lado direito.', outro_monitor: 'Mudei de monitor.',
  tela_cheia: 'Pronto, estou em tela cheia. Para sair, aperte F11 ou diga "sai da tela cheia".', sair_da_tela_cheia: 'Saí da tela cheia.',
};
export const PROBLEMAS_DA_MINHA_JANELA: Record<Exclude<RespostaDaMinhaJanela, ''>, string> = {
  um_monitor: 'Só achei um monitor ligado.', nao_estava: 'Eu não estava em tela cheia.', guardada: 'Minha janela já está guardada.', falhou: 'Não consegui mexer na minha janela.',
};

/** "você", "a sua janela" ou o nome dele: a janela é a do próprio assistente. */
export function ehAMinhaJanela(pedido: string, nome: string): boolean {
  const n = normalizar(pedido).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:[oa] )?(?:(?:janela|tela|programa|aplicativo|app) (?:d[aeo] )?)?(?:[oa] )?/, '');
  return n === normalizar(nome).trim() || /^(?:menoli(?: agent)?|(?:voce|vc|tu|te|se|si|eu|mim|me)(?: mesm[oa])?|(?:(?:a )?(?:sua|tua|minha|sua propria|minha propria|propria))(?: (?:janela|tela))?|(?:sua|minha|propria) propria janela|(?:do )?assistente|del[ea] mesm[oa])$/.test(n);
}

const CHEIA = '(?:modo )?(?:de )?(?:tela (?:cheia|inteira)|full ?screen)';
const TU = '(?:voce(?: mesm[oa])?|vc|a sua janela|sua janela|a tua janela|tua janela|a propria janela|a sua propria janela|(?:a janela d)?o menoli|menoli)';
const LEVA = '(?:coloca|coloque|bota|bote|poe|ponha|deixa|deixe|muda|mude|joga|jogue|passa|passe|leva|leve|move|mova|manda|mande)';
const FICA = `(?:(?:se |te )?${LEVA}(?: (?:se|te))?)`;
/** Com ele no pedido: "coloca você", "se coloca". */
const A_ELE = `(?:${FICA} ${TU}|(?:se|te) ${LEVA})`;
const VAI = '(?:fica|fique|vai|va|entra|entre|pula|pule|abre|abra|anda|ande)';
const NO = '(?:em|n[oa]|d[oa]|pr[oa]|pra|para|para [oa]|ao?)';
const FRASES: Array<[RegExp, AcaoDaMinhaJanela]> = [
  // "coloca em tela cheia", sem dizer o quê: a única tela cheia que ele sabe fazer é a dele.
  [new RegExp(`^(?:(?:${FICA}|${VAI})(?: ${TU})?(?: ${NO})? ${CHEIA}|(?:em )?${CHEIA}|(?:ocupa|ocupe|preenche|preencha|enche|encha) a tela(?: toda| inteira)?)$`), 'tela_cheia'],
  [new RegExp(`^(?:(?:sai|saia|sair|tira|tire|desliga|desligue|desativa|desative|cancela|cancele|para|pare|fecha|feche)(?: ${TU})?(?: d[aeo]| [oa]| com a)? ${CHEIA})$`), 'sair_da_tela_cheia'],
  [new RegExp(`^(?:se maximiz[ae]|maximiz[ae](?:-se| se)|maximiz[ae] ${TU})$`), 'maximizar'],
  [new RegExp(`^(?:se minimiz[ae]|minimiz[ae](?:-se| se)|(?:minimiz[ae]|abaix[ae]) ${TU})$`), 'minimizar'],
  [new RegExp(`^(?:restaur[ae] ${TU}|(?:volta|volte)(?: ${TU})? (?:ao|para o|pro|no) (?:seu )?tamanho normal)$`), 'restaurar'],
  [new RegExp(`^(?:(?:${A_ELE}|${VAI}|passa|passe|muda|mude)(?: ${TU})? ${NO} (?:outr[oa]|segund[oa]) (?:monitor|tela)|(?:troca|troque|muda|mude) de (?:monitor|tela))$`), 'outro_monitor'],
  [new RegExp(`^(?:${A_ELE}|${VAI})(?: ${TU})? ${NO} (?:lado )?(?:d?a )?esquerd[ao](?: da tela| do monitor)?$`), 'esquerda'],
  [new RegExp(`^(?:${A_ELE}|${VAI})(?: ${TU})? ${NO} (?:lado )?(?:d?a )?direit[ao](?: da tela| do monitor)?$`), 'direita'],
  [new RegExp(`^(?:(?:vem|venha|aparece|apareca|fica|fique) (?:pra|para a|na) frente|(?:traz|traga) ${TU} (?:pra|para a) frente)$`), 'frente'],
];

/** "fica em tela cheia", "vai pro outro monitor", "se minimiza": é com ele, e não com um programa. */
export function interpretarMinhaJanela(texto: string): { acao: 'mexer_janela'; args: { janela: 'Menoli'; acao: AcaoDaMinhaJanela } } | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/,/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:voce |vc )?(?:pode|consegue) (?:ficar |ir )?|da (?:pra|para) )/, '');
  const acao = n.length <= 80 ? FRASES.find(([re]) => re.test(n))?.[1] : undefined;
  return acao ? { acao: 'mexer_janela', args: { janela: 'Menoli', acao } } : null;
}
