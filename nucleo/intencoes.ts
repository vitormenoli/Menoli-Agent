import { interpretarAcoesFeitas } from './acoesFeitas';
import { interpretarSorteio } from './acaso';
import { interpretarCalendario } from './calendario';
import { interpretarHoraEm } from './fusos';
import { extrairQuando, lerAntes, lerCada, novoHorario, PERIODO_DITO, proximaVez } from './datas';
import { interpretarDitado } from './ditado';
import { interpretarOpiniao } from './opinioes';
import { interpretarEdicao } from './edicao';
import { interpretarMini } from './mini';
import { interpretarTeclas } from './teclas';
import { interpretarMinhaJanela } from './minhaJanela';
import type { Args } from './esquema';
import { interpretarAjuste } from './ajustes';
import { numeroDito } from './assunto';
import { interpretarEscritorio } from './escritorio';
import { interpretarFaxina } from './faxina';
import { interpretarForma } from './formas';
import { interpretarCopiados } from './copiados';
import { interpretarDiario } from './diario';
import { interpretarFechamento } from './fechamento';
import { interpretarCelular } from './celular';
import { interpretarHabilidades } from './habilidades';
import { interpretarSilencios } from './silencios';
import { interpretarCortes } from './cortes';
import { interpretarConversao } from './conversao';
import { interpretarPdf } from './mexerPdf';
import { interpretarFala } from './falado';
import { interpretarJogo } from './jogo';
import { interpretarInterprete } from './interprete';
import { interpretarLegenda } from './legenda';
import { interpretarGasto } from './gastoComIa';
import { interpretarLimites } from './limites';
import { interpretarMao } from './mao';
import { interpretarCaptura } from './captura';
import { interpretarAcompanhar } from './andamento';
import { interpretarEstudio } from './atelie';
import { interpretarNavegador } from './navegador';
import { interpretarMaozinha } from './usarTela';
import { interpretarReuniao } from './reuniao';
import { interpretarGravacao } from './gravacao';
import { interpretarLeitura } from './leitura';
import { interpretarNarracao, narracaoColada } from './narracao';
import { interpretarConsulta } from './consultas';
import { interpretarPrevia } from './previa';
import { interpretarAFundo } from './aFundo';
import { interpretarInternet } from './internet';
import { interpretarPaginaVigiada } from './paginasVigiadas';
import { interpretarVersao } from './versao';
import { interpretarTeleprompter } from './teleprompter';
import { limparPontas, normalizar, semGentileza } from './texto';

export interface Pedido { acao: string; args: Args }

export const SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com/', 'youtube studio': 'https://studio.youtube.com/', google: 'https://www.google.com/',
  gmail: 'https://mail.google.com/', agenda: 'https://calendar.google.com/', github: 'https://github.com/',
  instagram: 'https://www.instagram.com/', tiktok: 'https://www.tiktok.com/', whatsapp: 'https://web.whatsapp.com/',
  claude: 'https://claude.ai/', chatgpt: 'https://chatgpt.com/', netflix: 'https://www.netflix.com/',
  spotify: 'https://open.spotify.com/', twitch: 'https://www.twitch.tv/', reddit: 'https://www.reddit.com/',
};

const LUGAR = 'area de trabalho|desktop|documentos|downloads|imagens|fotos|videos|musicas';
const NO_LUGAR = `(?:n[oa]s?|em|dentro d[eoa]s?) (?:meus? |minhas? |pasta (?:d[eoa]s? )?)*(${LUGAR})`;
const CHAMADA = '(?:chamada|com (?:o )?nome(?: de)?|de nome|que (?:se )?cham[ae])';

const PAPEIS = 'contratos?|planilhas?|pdfs?|documentos?|apresentac(?:ao|oes)|slides|relatorios?|recibos?|boletos?|notas? fisca(?:l|is)|comprovantes?|curriculos?|orcamentos?|propostas?';
/** "acha aquele contrato do aluguel": sabe o assunto, não o nome. "Acha o arquivo X" continua sendo pelo nome. */
const PELO_ASSUNTO = new RegExp(`^(?:ach[ae]|encontr[ae]|procur[ae]|busca|busque|cade|onde (?:esta|ta|foi parar))(?: (?:pra|para) mim)?(?= (?:(?:o|a|os|as|meus?|minhas?|um|uma|aquel[ea]s?|ess[ea]s?) )*(?:${PAPEIS})\\b| aquel[ea]s? arquivos?\\b| (?:(?:o|um) )?arquivo (?:sobre|que fala)\\b)`);

/** "Acha o contrato e me diz o valor": achar é só o começo, e a IA faz o resto. "Contrato de compra e venda" é um nome só. */
const E_FAZ_MAIS = /(?:,| e|,? depois| pra| para) (?:depois )?(?:me (?:diz|diga|fala|fale|conta|conte|mostra|mostre|explica|explique|manda|mande|le|leia|resume|resuma|passa|passe|avisa|avise)|(?:ve|veja|olha|olhe|confere|confira|resume|resumir|resuma|le|ler|leia|abre|abrir|abra|edita|editar|edite|soma|somar|some|compara|comparar|compare|explica|explicar|explique|traduz|traduzir|traduza|corrige|corrigir|corrija|copia|copiar|copie|move|mover|mova|renomeia|renomear|renomeie|apaga|apagar|apague|troca|trocar|troque|muda|mudar|mude|coloca|colocar|coloque|poe|escreve|escrever|escreva|cria|criar|crie|faz|fazer|faca|diz|diga|fala|fale|mostra|mostre))(?= |$)/;
const ME_AVISA = /[, ]+(?:e )?(?:me )?(?:avis[ae]|avisando|lembr[ae]|lembrando|com aviso)(?: me)?(?: de)? /;
/** "chamada Clientes na área de trabalho" vira "area de trabalho/Clientes". Sem um nome claro, devolve null e a IA entende. */
function pastaNova(texto: string): string | null {
  let t = texto;
  let lugar = '';
  const tirar = (re: string): RegExpExecArray | null => new RegExp(re).exec(normalizar(t));
  const antes = tirar(`^${NO_LUGAR}(?= ${CHAMADA} )`);
  if (antes) { lugar = antes[1]!; t = limparPontas(t.slice(antes[0].length)); }
  const chamada = tirar(`^${CHAMADA} `);
  if (chamada) t = limparPontas(t.slice(chamada[0].length));
  const fim = lugar ? null : tirar(`^(.+?) ${NO_LUGAR}$`);
  if (fim) { lugar = fim[2]!; t = limparPontas(t.slice(0, fim[1]!.length)); }
  const n = normalizar(t);
  // Uma vírgula é o começo de outro pedido: "escola, dentro dela cria aluno1.txt".
  // "de backup", "pra colocar as fotos" e "Fotos e move tudo pra lá" não são nomes.
  if (!t || /[\\/,]|\bdentro del[ae]\b/.test(t) || (!chamada && /^(?:d[eoa]s?|para|pra|com|dentro|n[oa]s?|em|que|onde|chamada)\b/.test(n)) || /\b(?:e|depois) (?:mov|coloc|cri|bot|poe|jog|pass|copi|mand|organiz|separ|apag)\w*/.test(n)) return null;
  return lugar ? `${lugar}/${t}` : t;
}

/** Pastas liberadas e agentes. "remove a pasta X" sem falar em acesso não entra: pode ser apagar. */
function interpretarAcesso(cru: string): Pedido | null {
  const t = cru.replace(/^(?:(?:você |voce )?(?:pode|consegue) )/i, '');
  const n = normalizar(t);
  if (/^(?:(?:quais|que|em quais|em que|a quais) (?:sao as )?pastas (?:que )?(?:(?:voce|vc) (?:tem acesso|pode (?:mexer|acessar|usar)|acessa|mexe)|(?:estao |foram )?liberadas|(?:d?os )?agentes (?:usam|trabalham|tem acesso))|onde (?:e que )?(?:(?:voce|vc) (?:pode mexer|tem acesso|mexe)|(?:os |seus )?agentes (?:ficam|trabalham|estao)|(?:ficam|estao|trabalham) (?:os |seus )?agentes)|(?:mostr[ae]|list[ae]|me diz|diz|qual (?:e )?|quais (?:sao )?) ?(?:o |os )?caminhos? d(?:as pastas(?: liberadas| dos agentes)?|os agentes)|(?:mostr[ae]|list[ae]) (?:as )?pastas (?:liberadas|dos agentes))$/.test(n)) return { acao: 'ver_acessos', args: {} };

  if (/^(?:(?:quais|que|em quais|em que|onde|a quais)\b.*\bpastas\b.*\b(?:enxerga|ve|acessa|acesso|mexer?|liberei|escolhi)|onde (?:ficam?|estao|esta|ta|tao) (?:o |os )?(?:claude code|open ?code|seus dados|suas pastas|suas coisas)|qual (?:e )?(?:o )?(?:(?:caminho|pasta) d[oa]s? )?(?:claude code|open ?code|seu agente|agente padrao)|qual agente (?:voce|vc) usa|(?:o que|quais arquivos) (?:voce|vc) (?:pode|consegue) (?:acessar|enxergar)|quais (?:sao )?(?:os )?seus acessos)$/.test(n)) return { acao: 'ver_acessos', args: {} };
  // Pergunta não é ordem: "você mexe no PC inteiro?" só conta como está.
  if (/^(?:liber(?:a|e|ar)|desbloque(?:ia|ie|ar)) (?:o )?(?:acesso (?:ao|no|do) )?(?:meu )?(?:pc|computador)(?: inteiro| todo)?$|^(?:mex(?:e|a|er)|procur(?:a|e|ar)) (?:em arquivos )?no (?:meu )?(?:pc|computador) (?:inteiro|todo)$|^da acesso (?:total )?ao (?:meu )?(?:pc|computador)(?: inteiro| todo)?$/.test(n)) return { acao: 'mudar_alcance', args: { alcance: 'pc' } };
  if (/^(?:volta a |volte a )?(?:mex(?:e|a|er)|fi(?:ca|que)|acess(?:a|e|ar)) (?:so|somente|apenas) nas (?:minhas )?pastas (?:escolhidas|liberadas|que eu (?:escolhi|liberei))$|^tir(?:a|e|ar) (?:o |seu |o seu )?acesso (?:ao|do) (?:meu )?(?:pc|computador)(?: inteiro| todo)?$/.test(n)) return { acao: 'mudar_alcance', args: { alcance: 'pastas' } };

  const noDisco = (p: string) => p.replace(/^(.+?) (?:do|no) (?:meu )?(?:disco|hd|ssd|drive) ([a-z])$/i, (_t, nome: string, disco: string) => `${disco.toUpperCase()}:\\${nome}`);
  const alvo = (p: string) => limparPontas(semGentileza(p)).replace(/^(?:(?:a |as |à |o |minha |meu |nova |pasta (?:d[aeo] |chamada )?))+/i, '').trim();
  const pedir = (acao: string, lista: string, p: string): Pedido | null => { const pasta = noDisco(alvo(p)); return pasta && !/^(?:tudo|ess[ea]|est[ea]|isso|ela|ele)\b/i.test(pasta) ? { acao: 'mudar_pastas', args: { acao, lista, pasta } } : null; };
  const AGENTES = '(?:os |seus |o )?(?:agentes?|claude code|opencode)';
  let m = new RegExp(`^(?:liber(?:a|e|ar)|adicion(?:a|e|ar)|coloc(?:a|que|ar)|dá acesso|da acesso) (?:o )?(?:acesso )?(?:(?:à|a|para a|pra) )?(?:minha )?pasta (.+?) (?:para |pra |pr|p|n|a)${AGENTES}$`, 'i').exec(t);
  if (m) return pedir('liberar', 'agentes', m[1]!);
  m = /^(?:adicion(?:a|e|ar)|coloc(?:a|que|ar)) (?:a )?(?:minha )?pasta (.+?) nas (?:suas )?pastas liberadas$/i.exec(t) ?? /^(?:liber(?:a|e|ar)(?: o acesso)?|dá acesso|da acesso) (?:(?:à|a|para a|pra) )?(?:minha )?pasta (.+?)(?: (?:para|pra) (?:você|voce|vc))?$/i.exec(t);
  if (m) return pedir('liberar', 'arquivos', m[1]!);
  m = new RegExp(`^(?:tir(?:a|e|ar)|remov(?:a|e|er)) (?:o acesso d${AGENTES} (?:à|a) pasta (.+)|(?:a )?pasta (.+?) d${AGENTES})$`, 'i').exec(t);
  if (m) return pedir('tirar', 'agentes', m[1] ?? m[2]!);
  m = /^(?:(?:tir(?:a|e|ar)|remov(?:a|e|er)) (?:o |seu |o seu )?acesso (?:da|à|a) pasta (.+)|(?:tir(?:a|e|ar)|remov(?:a|e|er)) (?:a )?pasta (.+?) das (?:suas )?(?:pastas )?liberadas)$/i.exec(t);
  if (m) return pedir('tirar', 'arquivos', m[1] ?? m[2]!);
  m = new RegExp(`^(?:us(?:a|e|ar)|deix(?:a|e|ar)|coloc(?:a|que|ar)) (?:a )?pasta (.+?) como (?:pasta )?padr[ãa]o d${AGENTES}$`, 'i').exec(t);
  if (m) return pedir('padrao', 'agentes', m[1]!);

  const agente = /^(?:us[ae]|deix[ae]|coloca|coloque|troca|muda) (?:o )?(?:agente padrao (?:para|pra|pro) (?:o )?)?(claude code|opencode|open code)(?: como (?:o )?agente padrao)?$/.exec(n);
  if (agente && n.includes('agente padrao')) return { acao: 'mudar_agente', args: { agente: agente[1] === 'claude code' ? 'claude-code' : 'opencode' } };
  const modo = /^(?:deix[ae]|coloca|coloque) (?:os )?agentes (?:(?:so|somente|apenas) (analisar(?:em)?|ler(?:em)?)|(?:criar(?:em)? e )?(editar(?:em)?)(?: (?:os )?arquivos)?)$/.exec(n);
  return modo ? { acao: 'mudar_agente', args: { modo: modo[1] ? 'analisar' : 'editar' } } : null;
}

const LADOS: Array<[RegExp, string]> = [
  [/ (?:d[oe]|n[oa]|para o|pro|a|pra|para a)? ?(?:lado (?:esquerdo|da esquerda)|esquerda)(?: da tela)?$/, 'esquerda'],
  [/ (?:d[oe]|n[oa]|para o|pro|a|pra|para a)? ?(?:lado (?:direito|da direita)|direita)(?: da tela)?$/, 'direita'],
  [/ (?:n[oa]|para [oa]|pr[oa]|em) (?:outr[oa]|segund[oa]) (?:monitor|tela)$/, 'outro_monitor'],
  [/ (?:(?:para|pra|na|a) (?:a )?)frente$/, 'frente'],
  [/ (?:em |na |no |pra |para )?(?:modo )?(?:de )?tela (?:cheia|inteira)$/, 'tela_cheia'],
];
const VERBO_JANELA = '(?:minimiz|maximiz|restaur|poe|ponha|por|coloc|bot|joga|mand|pass|mov|traz|traga|fech|encerr)';

/** Só devolve o nome de um programa. "ele", "tudo" e dois nomes juntos ficam para a IA. */
function janelaFalada(cru: string): string | null {
  const nome = limparPontas(semGentileza(cru).replace(/^(?:(?:o|a|os|as)\s+)?(?:(?:meu|minha)\s+)?(?:(?:janela|programa|aplicativo|app)(?:\s+d[oa])?(?:\s+|$))?/i, ''));
  const n = normalizar(nome);
  // Nome de programa é curto. "fecha a conta do restaurante às oito" não é.
  if (!n || n.split(' ').length > 5 || / e | esquerd| direit| monitor$/.test(` ${n}`) || /^(?:ele|ela|eles|elas|isso|ess[ea]|est[ea]|aquel[ea]|aquilo|tudo|todas?|todos|outr[oa]|janelas?|abas?|(?:o )?que)\b/.test(n) || /^(?:arquivo|pasta|tarefa|lembrete|nota|versao|modo|conversa)\b/.test(n)) return null;
  return nome;
}

/** Janelas e abas. `texto` já vem sem pontas, e `n` é ele sem acento. */
function interpretarJanela(texto: string, n: string): Pedido | null {
  const t = n.replace(/^(?:(?:voce )?(?:pode|consegue) |da (?:pra|para) )/, '');
  const inicio = n.length - t.length;
  if (/^(?:quais (?:sao )?|que |list[ae] |mostr[ae] )(?:(?:as |os )?janelas(?: (?:que )?(?:estao |tao )?abertas)?|(?:os )?(?:programas|aplicativos) (?:que )?(?:estao |tao )?abertos)(?: agora)?$/.test(t) || /^o que (?:esta|ta) aberto(?: n[oe](?:ste| meu)? (?:pc|computador))?(?: agora)?$/.test(t)) return { acao: 'listar_janelas', args: {} };

  const doNavegador = /^(.+?) (?:d|n)o (chrome|edge|firefox|brave|opera|vivaldi|navegador)$/.exec(t);
  const aba = semGentileza(doNavegador ? doNavegador[1]! : t);
  const qual: Args = doNavegador && doNavegador[2] !== 'navegador' ? { navegador: doNavegador[2]! } : {};
  if (/^(?:(?:vai|va|muda|troca|passa|pula|ir|abre|abrir) )?(?:(?:pra|para) )?(?:a )?(?:proxima aba|aba seguinte|outra aba)$/.test(aba)) return { acao: 'mudar_aba', args: { acao: 'proxima', ...qual } };
  if (/^(?:(?:vai|va|muda|troca|passa|volta|voltar) )?(?:(?:pra|para) )?(?:a |uma )?(?:aba anterior|aba de tras)$|^volta(?:r)? uma aba$/.test(aba)) return { acao: 'mudar_aba', args: { acao: 'anterior', ...qual } };
  if (/^(?:(?:abr[ae]|abrir|cri[ae]) )?(?:uma )?(?:nova aba|aba nova)$|^abr(?:[ae]|ir) (?:uma|outra) aba$/.test(aba)) return { acao: 'mudar_aba', args: { acao: 'nova', ...qual } };
  if (/^fech(?:[ae]|ar) (?:a |ess[ae] |est[ae] )?aba(?: atual| aberta)?$/.test(aba)) return { acao: 'fechar_aba', args: qual };

  const tudo = /^(?:minimiz(?:[ae]|ar)|abaix(?:[ae]|ar)) (?:tudo|(?:todas )?as janelas|todas(?: elas)?)(?:,? (?:menos|exceto|fora) (.+))?$/.exec(semGentileza(t));
  if (tudo) {
    if (!tudo[1]) return { acao: 'minimizar_tudo', args: {} };
    const menos = janelaFalada(tudo[1]);
    return menos ? { acao: 'minimizar_tudo', args: { menos } } : null;
  }

  const verbo = new RegExp(`^${VERBO_JANELA}[a-z]* `).exec(t);
  if (!verbo) return null;
  const resto = semGentileza(texto.slice(inicio + verbo[0].length));
  const v = verbo[0];
  const direta = v.startsWith('minimiz') ? 'minimizar' : v.startsWith('maximiz') ? 'maximizar' : v.startsWith('restaur') ? 'restaurar' : null;
  if (direta) { const janela = janelaFalada(resto); return janela ? { acao: 'mexer_janela', args: { janela, acao: direta } } : null; }
  if (/^(?:fech|encerr)/.test(v)) { const janela = janelaFalada(resto); return janela ? { acao: 'fechar_programa', args: { janela } } : null; }
  const r = ` ${normalizar(resto)}`;
  for (const [re, acao] of LADOS) {
    const m = re.exec(r);
    const janela = m && janelaFalada(resto.slice(0, Math.max(0, m.index - 1)));
    // O vídeo em tela cheia é com o site, e não com uma janela.
    if (janela && acao === 'tela_cheia' && /^(?:video|musica|filme|serie|jogo|aba|site|pagina|imagem|foto|print|live|apresentacao|slides?)\b/.test(normalizar(janela))) return null;
    if (janela) return { acao: 'mexer_janela', args: { janela, acao } };
  }
  return null;
}

/** "me avisa quando o render terminar". Com hora, é lembrete; sem saber o que é, fica para a IA. */
function interpretarVigia(texto: string, n: string): Pedido | null {
  if (/^o que (?:e que )?(?:voce|vc) (?:esta|ta) (?:vigiando|olhando|de olho)$|^(?:voce|vc)? ?(?:esta|ta) de olho em (?:que|quais coisas|alguma coisa)$/.test(n)) return { acao: 'ver_vigias', args: {} };
  if (/^(?:para|pare) de (?:vigiar|ficar de olho)(?: tudo| nisso)?$/.test(n)) return { acao: 'parar_de_vigiar', args: {} };
  const parar = /^(?:para|pare) de (?:vigiar |ficar de olho n?)(?:(?:o|a|os|as) )?(download|render|programa)s?$/.exec(n);
  if (parar) return { acao: 'parar_de_vigiar', args: { alvo: parar[1] === 'render' ? 'arquivo' : parar[1]! } };

  const pararNome = /^(?:para|pare) de (?:vigiar|monitorar|ficar de olho (?:em|n[oa]s?)) (?:(?:o|a|os|as) )?(.{2,80})$/.exec(n);
  if (pararNome) return { acao: 'parar_de_vigiar', args: { alvo: pararNome[1]! } };

  const inicio = /^(?:(?:me )?(?:avis[ae]|fal[ae]|cham[ae])(?: me)? (?:quando|assim que|na hora que) |fi(?:ca|que) de olho (?:n)?(?=[oa]s? ))/.exec(n);
  if (!inicio) return null;
  const r = semGentileza(texto.slice(inicio[0].length));
  const t = normalizar(r).replace(/^(?:(?:o|a|os|as|um|uma|meu|minha|esse|essa|este|esta) )+/, '');
  const FIM = '(?:terminar(?:em)?|acabar(?:em)?|finalizar|ficar(?:em)? pront[oa]s?|completar)';
  if (new RegExp(`^(?:downloads?(?: ${FIM})?|${FIM} (?:de baixar|o download|os downloads)|(?:arquivo |jogo |programa )?${FIM} de baixar|baixar tudo)$`).test(t)) return { acao: 'vigiar', args: { tipo: 'download' } };
  const RENDER = '(?:render(?:izacao)?|exportacao|gravacao|video|export)';
  if (new RegExp(`^(?:${RENDER}(?: (?:do|da|no) [a-z0-9 ]{2,30}?)?(?: ${FIM})?|(?:[a-z0-9 ]{2,30} )?${FIM} (?:de (?:renderizar|exportar)|o render|a exportacao|a renderizacao))$`).test(t)) return { acao: 'vigiar', args: { tipo: 'arquivo' } };
  const pasta = new RegExp(`^${RENDER} (?:n|d)a pasta .+? ${FIM}$`).test(t) && /\bpasta (.+?) \S+(?: pront[oa]s?)?$/i.exec(r);
  if (pasta) return { acao: 'vigiar', args: { tipo: 'arquivo', alvo: pasta[1]! } };
  const programa = /^(?:(?:o|a|os|as|meu|minha) )*(?:programa |aplicativo |app )?(.+?) (?:fechar|encerrar|for fechado|sair do ar)$/i.exec(r);
  return programa && !/^(?:ele|ela|isso|eu|voce)$/.test(normalizar(programa[1]!)) ? { acao: 'vigiar', args: { tipo: 'programa', alvo: programa[1]! } } : null;
}

/** "cadê o html que você criou?", "o que você lembra do canal?", "faz um backup". */
function interpretarMemoria(texto: string, agora: Date): Pedido | null {
  const n = normalizar(texto);
  if (/^(?:faz|faca|fazer|cria|crie|salva|salve|quero)(?: (?:um|o|seu))? (?:novo )?backup(?: (?:(?:d[aeo]|tudo|seu|sua|suas|que|voce|vc|sabe|aprendeu|memoria|tudo que)\b ?)*)?(?: ?agora)?$/.test(n)) return { acao: 'fazer_backup', args: {} };
  if (/^(?:restaura|restaure|restaurar|recupera|recupere|volta|volte)(?: (?:o|do|para o|pro|seu))* (?:ultimo )?backup$/.test(n)) return { acao: 'restaurar_backup', args: {} };
  const pasta = /^(?:guarda|guarde|salva|salve|coloca|coloque|deixa|deixe|manda|mande) (?:o |os |seu |seus |uma copia d[eo] )*backups? (?:também |tambem )?(?:em|na|no|para|pra|pro) (?:a |o )?(?:pasta )?((?:[a-z]:[\\/]|\/).+)$/i.exec(texto);
  if (pasta) return { acao: 'pasta_do_backup', args: { caminho: limparPontas(pasta[1]!) } };
  const depois = (re: RegExp): string | null => { const m = re.exec(n); return m ? limparPontas(texto.slice(m.index + m[0].length)) : null; };
  if (/^o que (?:e que )?(?:voce|vc) (?:ja )?(?:sabe|lembra|guardou|aprendeu)(?: (?:sobre|de) mim)?$|^(?:mostra|abre|le) (?:a )?(?:sua )?memoria$/.test(n)) return { acao: 'buscar_memoria', args: {} };
  const busca = depois(/^(?:o que (?:e que )?(?:voce|vc) (?:(?:ja )?(?:sabe|lembra|guardou|aprendeu)|tem (?:guardado )?na memoria)|(?:voce |vc )?(?:se )?lembra|procur[ae] na (?:sua )?memoria|busc[ae] na (?:sua )?memoria) (?:sobre|d[aeo]s?|daquel[ea]s?|dess[ea]s?|por|pel[ao])\b/);
  // "lembra de gravar às 15h" é um lembrete, e "lembra do que eu falei?" precisa da conversa.
  if (busca && !temPrazo(busca, agora) && !/^(?:mim$|que\b|quando\b|como\b|\p{L}+[aei]r\b)/iu.test(busca)) return { acao: 'buscar_memoria', args: { busca } };
  return null;
}

const FEZ = '(?:criou|fez|gerou|montou|escreveu|salvou)';
function interpretarCriado(texto: string): Pedido | null {
  const n = normalizar(texto);
  if (new RegExp(`^(?:o que|quais (?:arquivos|coisas|projetos|pastas)|que arquivos|tudo que) (?:e que |que )?(?:voce|vc) (?:ja )?(?:me )?${FEZ}(?: (?:pra|para) mim| ate (?:agora|hoje)| por aqui| hoje)*$|^(?:mostra|lista|ver|abre) (?:tudo |os arquivos |as coisas |o )(?:o )?que (?:voce|vc) (?:ja )?${FEZ}(?: (?:pra|para) mim)?$|^(?:mostra |ver |abre )?(?:o )?(?:seu )?historico (?:do que|de tudo que) (?:voce|vc) (?:ja )?${FEZ}$`).test(n)) return { acao: 'ver_criados', args: {} };
  const m = new RegExp(`^(?:cade|kd|onde (?:e que )?(?:esta|ta|ficou|fica|foi parar|voce (?:salvou|colocou|deixou|botou)|vc (?:salvou|colocou|deixou|botou))|qual (?:e )?(?:o )?caminho d[aeo]|(?:voce |vc )?(?:se )?lembra d(?:[aeo]s?|aquel[ea]s?|ess[ea]s?)|ach[ae]|mostr[ae])(?: (?:o|a|os|as|aquel[ea]s?|ess[ea]s?))? (.+?),? que (?:eu (?:te )?pedi (?:pra|para) (?:voce |vc )?(?:criar|fazer|gerar|montar|escrever|salvar)|(?:voce|vc) (?:me |ja )*${FEZ})(?: (?:pra|para) mim| ontem| hoje| antes| outro dia| semana passada)*$`).exec(n);
  if (m) return { acao: 'ver_criados', args: { busca: m[1]! } };
  const onde = /^onde (?:e que )?(?:voce|vc) (?:me )?(?:salvou|colocou|deixou|botou|criou|fez) (?:(?:o|a|os|as|aquel[ea]s?|ess[ea]s?) )?(.+)$/.exec(n);
  return onde ? { acao: 'ver_criados', args: { busca: onde[1]! } } : null;
}

const COISA = 'arquivo|documento|pdf|planilha|apresentacao|pagina|site|html|texto|roteiro|foto|imagem|video|audio|musica|projeto|pasta|coisa|negocio|link';
const DELE = '(?:(?:o|a|os|as|esse|essa|este|esta|aquele|aquela|meu|minha|ultimo|ultima|novo|nova|proprio|propria) )*';
const CRIADO_POR_ELE = new RegExp(`^${DELE}(?:(${COISA})\\b)?(.*?),? ?\\b(?:que|q) (?:foi )?(?:voce|vc|tu) (?:(?:mesmo|mesma|proprio|propria|ja|me|que|acabou de|acaba de|tinha|agora) )*(?:criou|criar|criado|fez|fazer|feito|gerou|gerar|escreveu|escrever|montou|montar|salvou|salvar)\\b(.*)$`);
/** O que o pedido de abrir quer, quando não é programa. Nulo: a IA entende melhor. Indefinido: segue como programa ou site. */
function abrirArquivo(aberto: string): Pedido | null | undefined {
  const n = normalizar(aberto);
  const criado = CRIADO_POR_ELE.exec(n);
  if (criado) {
    // "abre o html que você criou e muda a cor" são dois pedidos.
    if (/\b(?:e|depois|ai) (?:me )?[a-z]{2,}[aei]\b/.test(criado[3]!)) return null;
    const busca = limparPontas(criado[2]!.replace(/^[\s,]*(?:(?:d[aeo]s?|chamad[oa]|com o nome|sobre) )*/, ''));
    const tipo = /^(?:html|pagina|site)$/.test(criado[1] ?? '') ? 'html' : criado[1] === 'pasta' ? 'pasta' : '';
    return { acao: 'abrir_criado', args: busca || tipo ? { busca: busca || tipo } : {} };
  }
  const comFim = new RegExp(`^${DELE}(?:(?:${COISA}) (?:chamad[oa] )?)?(?=\\S)`).exec(n);
  const nome = comFim ? aberto.slice(comFim[0].length) : aberto;
  if (/^[^\\/:*?"<>|,]{1,120}\.(?:html?|txt|md|pdf|csv|json|docx|xlsx|pptx|png|jpe?g|webp|gif|svg|mp4|mov|webm|mkv|mp3|wav|m4a|bat|ps1|py|js|css)$/i.test(nome)) return { acao: 'abrir_arquivo', args: { caminho: nome } };
  const so = /^(?:arquivo|documento|planilha|apresentacao|pdf|word|excel) (?:chamad[oa] )?(?=\S)/.exec(n.replace(/^(?:o|a) /, ''));
  if (so && !/[,.]/.test(nome) && nome.split(/\s+/).length <= 5 && !/^(?:que|d[aeo]s?|no|na|em|com|aqui|ai|la|sim|novo|nova)\b/.test(normalizar(nome))) return { acao: 'abrir_arquivo', args: { caminho: nome } };
  // "ele", "isso", "o arquivo, sim": só a conversa diz do que se trata.
  return new RegExp(`^(?:(?:isso|isto|el[ea]|este|esse|essa|esta)(?: (?:aqui|ai|la))?|${DELE}(?:arquivo|documento|pdf|planilha|apresentacao|slides?|pagina|html|texto|roteiro|foto|imagem|video|audio))(?:$|[,.;]| (?:que|d[aeo]s?|no|na|em|aqui|ai|la|sim|pra|para|com)\\b)`).test(n) ? null : undefined;
}
const PODE = '(?:(?:voce )?(?:pode|consegue) |(?:voce )?poderia |da (?:pra|para) )?';

/** A pergunta inteira tem que ser essa: "que horas é a reunião" e "que horas são em Tóquio" são outra coisa. */
/** "Meu aniversário é dia 5 de março" é um fato: só a hora, ou um "amanhã", faz disso um lembrete. */
const temPrazo = (t: string, agora: Date): boolean => { const q = extrairQuando(t, agora); return !!q && (!q.data || !!q.comHora); };
/** "O que eu tenho amanhã", "minha agenda da semana que vem". "O que tem amanhã" sozinho pode ser na TV, então não entra. */
const QUE_EU_FIZ = '(?:(?:voce|vc|tu) )?(?:fez|mudou|mexeu|criou)(?: (?:agora|ai|nisso|nesse pedido|no (?:ultimo|meu) pedido))?';
/** O pedido inteiro, e não só a última ação dele. */
const DESFAZ_TUDO = new RegExp(`^(?:(?:desfaz|desfaca|desfazer|reverte|reverta|volta|volte|volta atras)(?: (?:em|com))? tudo(?: isso| atras)?(?: (?:o )?que ${QUE_EU_FIZ})?|(?:desfaz|desfaca|desfazer|reverte|reverta) (?:o que ${QUE_EU_FIZ}|(?:todas )?(?:as|essas|suas|as suas) (?:mudancas|alteracoes)(?: que ${QUE_EU_FIZ})?|(?:o|esse|meu|o meu) (?:ultimo )?pedido(?: (?:inteiro|todo))?))$`);
const AGENDA_DE = new RegExp(`^(?:(?:e|ei|oi|entao|me (?:diz|fala|mostra)|diz|fala|mostra|ve|olha)[, ]+)*(?:(?:o que|oq|que|quais compromissos|qual compromisso) (?:e que )?(?:(?:eu|a gente) )?(?:(?:tenho|temos|vou ter)(?: (?:marcado|agendado|na agenda|de compromisso|(?:pra|para) fazer))*|(?:tem|ta|esta) (?:marcado|agendado|na (?:minha )?agenda))|(?:(?:eu )?tenho )(?:algo|alguma coisa|algum compromisso|compromisso)(?: (?:marcado|marcada))?|(?:(?:como|qual|quais) (?:ta|esta|e|fica) )?(?:a )?minha agenda) (${PERIODO_DITO})$`);
const HORAS = /^(?:(?:e|ei|oi|opa|mas|entao|agora|ai|vc|voce|sabe|ve|olha|me|pode|consegue|diz|dizer|fala|falar|conta|contar|informa|por favor|pfv)[, ]+)*(?:que horas? (?:ja )?(?:sao|e|tem|deu)|que horas|quantas horas sao|as horas|a hora(?: certa| exata)?|que dia (?:da semana )?(?:e|eh) hoje|hoje e que dia(?: da semana)?)(?:[, ]+(?:agora|hoje|mesmo|ai|aqui|ja|por favor|pfv|exatamente|certinho|nesse momento|neste momento))*$/;

/** Entende os pedidos comuns por regra, sem IA. É rápido, funciona sem internet e move a demonstração. */
const EM_MIM = '(?:voce|vc|(?:o |do |no )?menoli)';
/** Só quando é sobre ele mesmo: "confere se está tudo funcionando" pode ser sobre o projeto aberto, e "tudo bem com você?" é conversa. */
const DIAGNOSTICO = new RegExp(`^(?:/(?:diagnostico|doctor)|(?:(?:me )?(?:faz|faca|fazer|roda|rode|da) )?(?:um |o |seu )*auto ?diagnostico|(?:(?:me )?(?:faz|faca|fazer|roda|rode) )(?:um |o )?(?:seu diagnostico|diagnostico (?:seu|de si mesmo|(?:de |em |sobre )?${EM_MIM}))|(?:(?:confere|confira|ve|veja|verifica|verifique|testa|teste|olha|olhe) )?(?:se )?(?:${EM_MIM} (?:esta|ta) (?:todo |tudo )?funcionando(?: (?:direito|bem|certo|certinho|normal|normalmente))?|(?:esta |ta )?tudo (?:esta |ta )?funcionando (?:com|em) ${EM_MIM})|o que (?:falta|precisa) (?:configurar|arrumar|ligar) em ${EM_MIM}|o que (?:esta|ta) (?:errado|quebrado|faltando) (?:com|em) ${EM_MIM})$`);

export function interpretar(entrada: string, agora: Date, recente = false): Pedido | null {
  const texto = limparPontas(entrada.normalize('NFC')).replace(/^(?:por favor|pfv)[, ]+/i, '');
  const n = normalizar(texto);
  if (!n) return null;
  const depois = (re: RegExp): string | null => {
    const m = re.exec(n);
    return m ? limparPontas(texto.slice(m.index + m[0].length)) : null;
  };

  if (/^(?:ajuda|me ajuda|o que voce (?:faz|sabe fazer)|quais (?:sao )?(?:os |seus )?comandos)$/.test(n)) return { acao: 'ajuda', args: {} };
  if (HORAS.test(n)) return { acao: 'que_horas', args: {} };
  if (DIAGNOSTICO.test(n)) return { acao: 'diagnostico_menoli', args: {} };
  const sozinha = interpretarHoraEm(texto) ?? interpretarSorteio(texto);
  if (sozinha) return sozinha;
  // Antes da agenda: "como foi meu dia" é sobre o que já passou.
  const diario = interpretarFechamento(texto) ?? interpretarDiario(texto);
  if (diario) return diario;
  const habilidades = interpretarHabilidades(texto);
  if (habilidades) return habilidades;
  const celular = interpretarCelular(texto);
  if (celular) return celular;
  const calendario = interpretarCalendario(texto, agora);
  if (calendario) return calendario;
  const outroDia = AGENDA_DE.exec(n)?.[1];
  if (outroDia) return { acao: 'meu_dia', args: /\bhoje$/.test(outroDia) ? {} : { quando: outroDia } };
  if (/\b(?:meu dia|minha agenda|o que (?:eu )?tenho (?:pra|para) (?:hoje|fazer hoje)|resumo do dia)\b/.test(n) && !/^abr/.test(n)) return { acao: 'meu_dia', args: {} };

  if (DESFAZ_TUDO.test(n)) return { acao: 'desfazer', args: { tudo: 'sim' } };
  if (/^(?:desfaz|desfaca|desfazer|volta atras)(?: isso| a ultima)?$/.test(n)) return { acao: 'desfazer', args: {} };

  const gravacao = interpretarGravacao(texto);
  if (gravacao) return gravacao;

  const captura = interpretarCaptura(texto);
  if (captura) return captura;

  // Direto, porque a IA não pode mexer nisso depois de ler algo de fora, e a resposta de um conector é de fora.
  const conector = /^(des)?(?:liga|ligue|ligar|ativa|ative|ativar) (?:o |meu |o meu )?conector (?:d[oae] )?/.exec(n);
  if (conector) { const nome = limparPontas(texto.slice(conector[0].length)); if (nome && nome.length <= 60) return { acao: 'mudar_conector', args: { nome, ligar: !conector[1] } }; }
  if (/^(?:quais|que|mostra|lista) (?:sao )?(?:os |meus |os meus )?conectores(?: (?:que )?(?:eu )?(?:tenho|estao ligados))?$/.test(n)) return { acao: 'ver_conectores', args: {} };

  const ditado = interpretarDitado(texto);
  if (ditado) return ditado;

  const mini = interpretarMini(texto);
  if (mini) return mini;
  const teclas = interpretarTeclas(texto);
  if (teclas) return { acao: 'ajustar', args: teclas.args };
  const minhaJanela = interpretarMinhaJanela(texto);
  if (minhaJanela) return minhaJanela;

  const edicao = interpretarEdicao(texto);
  if (edicao) return edicao;

  const silencio = interpretarSilencios(texto) ?? interpretarCortes(texto) ?? interpretarFala(texto) ?? interpretarConversao(texto) ?? interpretarPdf(texto);
  if (silencio) return silencio;

  const escritorio = interpretarEscritorio(texto);
  if (escritorio) return escritorio;

  const reuniao = interpretarReuniao(texto);
  if (reuniao) return reuniao;
  const legenda = interpretarInterprete(texto) ?? interpretarLegenda(texto);
  if (legenda) return legenda;
  const mao = interpretarMao(texto);
  if (mao) return mao;
  const limites = interpretarGasto(texto) ?? interpretarLimites(texto);
  if (limites) return limites;
  const jogo = interpretarJogo(texto);
  if (jogo) return jogo;

  const copiado = interpretarCopiados(texto);
  if (copiado) return copiado;

  const roteiro = interpretarTeleprompter(texto);
  if (roteiro) return roteiro;

  const narracao = interpretarNarracao(texto);
  if (narracao) return narracao;

  const leitura = interpretarLeitura(texto);
  if (leitura) return leitura;

  const faxina = interpretarFaxina(n);
  if (faxina) return faxina;

  const acesso = interpretarAcesso(texto);
  if (acesso) return acesso;

  const forma = interpretarForma(texto);
  if (forma) return forma;

  const daVersao = interpretarVersao(texto);
  if (daVersao) return daVersao;
  const ajuste = interpretarAjuste(texto, recente);
  if (ajuste) return ajuste;
  const acompanhar = interpretarAcompanhar(texto);
  if (acompanhar) return acompanhar;
  const noEstudio = interpretarEstudio(texto);
  if (noEstudio) return noEstudio;
  const noMeu = interpretarNavegador(texto);
  if (noMeu) return noMeu;
  const naTela = interpretarMaozinha(texto);
  if (naTela) return naTela;

  const agente = /^(?:pede|peca|manda|fala|diz)(?: isso)? (?:pro|para o|ao|pra o) (claude(?: code)?|open ?code)\b[ ,:]*/.exec(n);
  if (agente) {
    const pedido = limparPontas(texto.slice(agente[0].length)).replace(/^(?:para|pra|que) /i, '');
    if (pedido) return { acao: 'mandar_servico', args: { pedido, agente: agente[1]!.startsWith('claude') ? 'claude-code' : 'opencode' } };
  }

  const fato = depois(/^(?:lembra|lembre(?:-se)?|guarda|guarde|memoriza|grava|nao (?:se )?(?:esquece|esqueca))(?: na memoria)?(?: (?:sobre|de) mim)?(?: de)? que\b/);
  // "Lembra de mim que toda sexta eu jogo bola" é sobre a pessoa. Sem isso, uma data é da agenda.
  if (fato && (/^\S+(?: na memoria)? (?:sobre|de) mim\b/.test(n) || !temPrazo(fato, agora))) return { acao: 'lembrar_fato', args: { texto: fato } };
  const esquece = depois(/^(?:esquece|esqueca)(?: que| de que)\b/);
  if (esquece) return { acao: 'esquecer_fato', args: { texto: esquece } };

  // O que ele mesmo fez vem antes de procurar no disco: a memória sabe o caminho.
  const memoria = interpretarAcoesFeitas(n) ?? interpretarCriado(texto) ?? interpretarMemoria(texto, agora);
  if (memoria) return memoria;

  const cancelar = /^(?:cancela|cancelar|desmarca|desmarcar|apaga|apagar) (?:o |a |meu |minha )?(lembrete|tarefa|compromisso|reuniao)\b(?: (?:de|do|da|com))?/.exec(n);
  if (cancelar) {
    const alvo = limparPontas(texto.slice(cancelar[0].length));
    if (alvo) {
      if (cancelar[1] === 'lembrete') return { acao: 'cancelar_lembrete', args: { texto: alvo } };
      if (cancelar[1] === 'tarefa') return { acao: 'apagar_tarefa', args: { texto: alvo } };
      return { acao: 'cancelar_compromisso', args: { titulo: alvo } };
    }
  }

  const mudar = /^(?:mud[ae]|pass[ae]|adi[ae]|remar(?:ca|que)|tro(?:ca|que)|jog[ae]|antecip[ae]|adiant[ae]|empurr[ae]) (?:(?:a hora|o horario|a data|o dia) d(?=[ao] ))?(?:o |a |meu |minha )?(?:(?:compromisso|lembrete) (?:de |do |da )?)?(.+?) (?:(?:para|pra|pro)(?: (?:as?|o)(?= ))?|(?=(?:em |por )?(?:meia hora|uma? (?:hora|dia|semana)|\d+ (?:min|hora|dia|semana))))\s?(.+)$/.exec(n);
  if (mudar && novoHorario(agora, mudar[2]!, agora) && !extrairQuando(mudar[2]!, agora)?.resto) {
    const fim = n.length - mudar[2]!.length;
    const inicio = n.indexOf(mudar[1]!);
    return { acao: 'remarcar', args: { texto: limparPontas(texto.slice(inicio, inicio + mudar[1]!.length)), quando: texto.slice(fim) } };
  }

  const marcar = depois(/^(?:(?:marca|marque|marcar|agenda|agende|agendar)\b(?: (?:um|uma|o|a)\b)?(?: compromisso(?: de)?)?|(?:cri[ae]|coloc[ae]|coloque|bot[ae]|poe|adicion[ae]) (?:um |o )?compromisso(?: de)?\b)/);
  if (marcar) {
    const aviso = ME_AVISA.exec(normalizar(marcar));
    const antes = aviso && lerAntes(marcar.slice(aviso.index + aviso[0].length));
    // "E me avisa no Discord" é mais do que marcar: vai para a IA.
    if (aviso && (!antes || antes.resto)) return null;
    const q = extrairQuando(aviso ? marcar.slice(0, aviso.index) : marcar, agora);
    const titulo = q && limparPontas(q.resto.replace(/\s+(?:para|pra|às|as|no|na)$/i, ''));
    // A agenda guarda um dia só. O que se repete é lembrete, e a resposta diz que é todo dia ou toda semana.
    if (q?.repetir && titulo) return antes ? null : { acao: 'criar_lembrete', args: { texto: titulo, quando: q.quando.toISOString(), repetir: q.repetir } };
    if (q && titulo) return { acao: 'criar_compromisso', args: { titulo: titulo[0]!.toUpperCase() + titulo.slice(1), inicio: q.quando.toISOString(), ...(antes ? { avisar: antes.minutos } : {}) } };
  }
  const avisa = depois(/^me (?:avis[ae]|lembr[ae])\b/);
  const antesDe = avisa && lerAntes(avisa);
  const doQue = antesDe && /^(?:d[oae]s?|que) (?:(?:meu|minha) )?(.+)$/i.exec(antesDe.resto)?.[1];
  // Com data dentro, é um lembrete novo, e não um compromisso que já existe.
  if (doQue && !extrairQuando(doQue, agora)) return { acao: 'remarcar', args: { texto: limparPontas(doQue), avisar: antesDe.minutos } };

  // "O que eu baixei hoje?", "quais arquivos mudaram ontem na pasta site?"
  const mexidos = /^(?:o que|quais arquivos|que arquivos|os arquivos que) (?:eu )?(baixei|mudaram|mudou) (hoje|ontem|(?:n?essa|esta) semana|(?:n?esse|este) mes)(?: n[ao]s? (?:pasta )?(?:d[aeo]s? )?(.+))?$/.exec(n);
  if (mexidos && (mexidos[3] ?? '') !== 'projeto' && (mexidos[1] === 'baixei' ? !mexidos[3] : mexidos[3] && /\b(?:arquivos|pasta)\b/.test(n))) {
    const quando = mexidos[2]!;
    return { acao: 'arquivos_recentes', args: { pasta: mexidos[3] ?? 'Downloads', periodo: quando.endsWith('semana') ? 'semana' : quando.endsWith('mes') ? 'mes' : quando } };
  }

  // "no Google" e "no Gmail" não são deste computador.
  const maisQueAchar = E_FAZ_MAIS.test(n);
  const papel = /\b(?:google|internet|web|site|youtube|gmail|e-?mail|drive|whatsapp)\b/.test(n) ? null : depois(PELO_ASSUNTO);
  if (papel && maisQueAchar) return null;
  const assunto = papel && semGentileza(papel, true);
  if (assunto) return { acao: 'achar_por_assunto', args: { assunto } };

  const arquivo = depois(/^(?:acha|ache|encontra|encontre|procura|procure|busca|busque)(?: (?:o|a|os|as|meu|minha|um|uma))? (?:arquivo|documento|pdf|planilha|foto|video)s?\b(?: (?:de|do|da|sobre|chamado|chamada))?/);
  if (arquivo && maisQueAchar) return null;
  const nomeDoArquivo = arquivo && semGentileza(arquivo, true);
  if (nomeDoArquivo) return { acao: 'buscar_arquivos', args: { termo: nomeDoArquivo } };

  const pasta = depois(/^(?:cri[ae]|criar|faz|faca)(?: (?:uma|a))?(?: nova)? pasta\b(?: nova\b)?/);
  if (pasta) {
    const caminho = pastaNova(semGentileza(pasta, true));
    if (caminho) return { acao: 'criar_pasta', args: { caminho } };
  }
  const ver = depois(/^(?:(?:o )?que (?:e que )?tem (?:n[oa]s?|em)|list[ae]|mostr[ae])(?: (?:o|a|os|as|meus?|minhas?))* (?:pasta\b(?: d[eoa]s?\b)?|(?=(?:downloads|documentos|area de trabalho|desktop)$))/);
  // "A pasta do projeto" não é uma pasta chamada "projeto": a IA sabe em qual a conversa está.
  if (ver && !/^(?:(?:meu|nosso|seu|este|esse) )?(?:projeto|trabalho)(?: atual)?$/.test(normalizar(semGentileza(ver) || ver))) return { acao: 'listar_pasta', args: { caminho: semGentileza(ver) || ver } };

  const daVigia = interpretarPaginaVigiada(texto) ?? interpretarVigia(texto, n);
  if (daVigia) return daVigia;
  const daPrevia = interpretarPrevia(texto);
  if (daPrevia) return daPrevia;
  const daJanela = interpretarJanela(texto, n);
  if (daJanela) return daJanela;

  const consulta = interpretarConsulta(texto);
  if (consulta) return consulta;
  const daInternet = interpretarAFundo(texto) ?? interpretarInternet(texto);
  if (daInternet) return daInternet;
  const paraAbrir = depois(new RegExp(`^${PODE}abr(?:[ae]|ir)(?: ai)? (?:uma |a )?(?:pesquisa|busca)(?: (?:no google|no navegador|na internet))? (?:de|do|da|sobre|por)\\b`));
  if (paraAbrir) return { acao: 'pesquisar', args: { termo: semGentileza(paraAbrir, true) || paraAbrir } };
  const abrir = depois(new RegExp(`^${PODE}(?:abr(?:[ae]|ir)|inici(?:[ae]|ar)|execut(?:[ae]|ar)|entr(?:[ae]|ar) n[oa])\\b`));
  // "o OBS pra eu gravar": o motivo não faz parte do nome.
  const aberto = abrir && semGentileza(semGentileza(abrir).replace(/\s+(?:pra|para) (?:eu|a gente|gente|n[oó]s) \S.*$/i, ''));
  if (aberto) {
    const numero = numeroDito(aberto);
    if (numero) return { acao: 'abrir_achado', args: { numero } };
    const principal = new RegExp(`^(?:(?:a|o|os|as|meus?|minhas?) )*(${LUGAR})$`).exec(normalizar(aberto));
    if (principal) return { acao: 'abrir_arquivo', args: { caminho: principal[1]! } };
    const arquivo = abrirArquivo(aberto);
    if (arquivo !== undefined) return arquivo;
    // "abre a pasta", sem dizer qual: só a conversa sabe.
    if (/^(?:(?:a|essa|esta|minha) )?pasta(?: (?:dele|dela|disso))?$/.test(normalizar(aberto))) return null;
    const daPasta = /^(?:(?:a|minha)\s+)?pasta\s+(?:d[eoa]s?\s+)?(?:(?:meus?|minhas?)\s+)?(\S.*)$/i.exec(aberto);
    if (daPasta) return { acao: 'abrir_arquivo', args: { caminho: daPasta[1]! } };
    // Programa de uma janela só, como o Discord, volta para a frente ao ser aberto de novo.
    const daJanelaDele = /^(?:a\s+)?janela\s+d[eoa]\s+(\S.*)$/i.exec(aberto);
    if (daJanelaDele) return { acao: 'abrir_programa', args: { nome: daJanelaDele[1]! } };
  }

  if (/^(?:para|pare|parar) de (?:ver|olhar|acompanhar)(?: (?:a |minha |a minha )?tela)?$/.test(n)) return { acao: 'parar_de_ver', args: {} };
  if (/^(?:acompanh[ae]|acompanhar|fica (?:vendo|olhando)|fique (?:vendo|olhando)) (?:a |minha |a minha )?tela$/.test(n)) return { acao: 'acompanhar_tela', args: {} };

  const lembrar = depois(/^(?:me lembr[ae]|lembra(?:-me| me)?|cri[ae] (?:um )?lembrete|lembrete|me avis[ae])\b/);
  if (lembrar !== null) {
    const vezes = lerCada(lembrar);
    const dito = extrairQuando(vezes?.resto ?? lembrar, agora);
    const q = vezes && !(dito?.comHora && !dito.repetir) ? { quando: proximaVez({ quando: agora.toISOString(), ...vezes }, agora)!, resto: vezes.resto, repetir: undefined } : dito;
    // "Lembra: nesta conversa a palavra é X" é para a IA ter em mente, e não um lembrete sem hora.
    if (!q && /^lembr[ae](?:\s*:|[\s,]+[nd]?es[st]a conversa\b)/.test(n)) return null;
    const cru = q?.resto ?? lembrar;
    const o = limparPontas(cru.replace(/^(?:(?:de|para|pra|que|do|da)\s+)+/i, '').replace(/\s+(?:de|para|pra|às|as|no|na)$/i, ''));
    // Sem horário a ferramenta pergunta quando: não adianta chutar.
    return { acao: 'criar_lembrete', args: { texto: o || 'Lembrete', ...(q ? { quando: q.quando.toISOString() } : {}), ...(q?.repetir ? { repetir: q.repetir } : {}), ...(vezes ? { cada: vezes.cada } : {}), ...(vezes?.entre ? { entre: vezes.entre.join('-') } : {}) } };
  }
  // "Faz uma lista de tarefas para a mudança" é para a IA escrever, e não para ler as que já existem.
  const fazLista = /\b(?:cri[ae]r?|faz|faca|fazer|mont[ae]r?|ger[ae]r?|prepar[ae]r?|escrev[ae]r?) (?:uma |a |outra |minha )?(?:nova )?lista\b/.test(n);
  if (!fazLista && /\b(?:meus|quais|listar?|mostra)\b.*\blembretes\b/.test(n)) return { acao: 'listar_lembretes', args: {} };

  const feita = depois(/^(?:conclui(?:r)?|termin(?:ei|ar)|marca(?:r)?(?: como)? (?:feita|concluida)|risca(?:r)?|ja fiz)\b(?: a)?(?: tarefa)?(?: de)?/);
  if (feita) return { acao: 'concluir_tarefa', args: { texto: feita } };
  const tarefa = depois(/^(?:cri[ae]|adicion[ae]|anot[ae]|coloc[ae]|bot[ae]|nova)(?: (?:uma|a|na lista))?(?: nova)? tarefas?\b(?: (?:de|para|pra))?/);
  if (tarefa) return { acao: 'criar_tarefa', args: { texto: tarefa } };
  if (!fazLista && /\b(?:minhas|quais|listar?|mostra)\b.*\btarefas\b|\bo que falta fazer\b/.test(n)) return { acao: 'listar_tarefas', args: {} };
  if (/\b(?:minhas|quais|listar?|mostra|le)\b.*\bnotas\b/.test(n)) return { acao: 'ler_notas', args: {} };
  const nota = depois(/^(?:anot[ae](?: ai| isso)?|tom[ae] nota|escrev[ae] uma nota)\b(?: (?:pra|para) (?:mim|gente|a gente|nos)\b)?(?: que\b| de\b)?/);
  if (nota) return { acao: 'anotar', args: { texto: nota } };

  // Antes do estado do PC, que também entende "memória" e "processador".
  const PC = '(?:o |a |meu |minha |este |esse )*(?:pc|computador|maquina|notebook|windows|mac)';
  if (new RegExp(`^(?:por ?que|pq|o que (?:e que )?(?:esta|ta) (?:deixando|fazendo))\\b.*\\b(?:pc|computador|maquina|notebook)\\b.*\\b(?:lent[oa]|lerd[oa]|trav\\w+|devagar|pesad[oa])\\b|^${PC} (?:esta|ta|anda|ficou) (?:muito |tao |meio |bem )?(?:lent[oa]|lerd[oa]|travando|travad[oa]|devagar|pesad[oa])(?: demais| hoje| agora)*$|^o que (?:e que )?(?:mais )?(?:esta|ta) (?:mais )?pesando(?: (?:n|d)?${PC})?$`).test(n)) return { acao: 'medico_pc', args: {} };
  const pesa = /^(?:o que|qual programa|quais programas|quem)\b.*\b(?:mais (?:usa|usam|usando|gasta|gastam|gastando|consome|consumindo|come|comendo)|(?:usa|usam|usando|gasta|gastam|gastando|consome|consumindo|come|comendo)(?: \w+)? mais)\b(?: \w+)? (memoria|ram|processador|cpu)\b/.exec(n);
  if (pesa) return { acao: 'medico_pc', args: { foco: /memoria|ram/.test(pesa[1]!) ? 'memoria' : 'processador' } };
  if (new RegExp(`^(?:o que|quais programas|que programas|quem)\\b.*\\b(?:abre|abrem|inicia|iniciam|liga|ligam)\\b.*\\b(?:junto|sozinhos?|com|quando)\\b.*\\b(?:pc|computador|windows|mac|sistema)\\b`).test(n)) return { acao: 'medico_pc', args: { foco: 'inicio' } };

  if (
    /\b(?:estado|status|saude) (?:do|da|de) (?:pc|computador|maquina|placa)\b|\bcomo (?:esta|ta) (?:o |a |meu |minha )*(?:pc|computador|maquina|placa)\b/.test(n) ||
    /\b(?:quanto|quanta|qual)\b.*\b(?:memoria|ram|placa|gpu|cpu|disco|espaco|vram)\b/.test(n)
    // O reconhecimento de voz troca "está" por "este é" e parecidos.
    || /^como (?:e que )?(?:esta|este e|ta|anda|vai)(?: o)? (?:meu |este )?(?:pc|computador)$/.test(n)
  ) return { acao: 'estado_pc', args: {} };

  const busca = depois(new RegExp(`^${PODE}(?:pesquis(?:[ae]|ar)|busc(?:[ae]|ar)|procur(?:[ae]|ar))\\b`));
  if (busca) {
    // "agora" fica: em "pesquisa o que está passando agora", ele muda a busca.
    const termo = semGentileza(limparPontas(semGentileza(busca, true).replace(/^(?:(?:no google|na internet)(?=\s|$)\s*)?(?:(?:por|sobre)\s+)?/i, '')), true);
    if (termo) return { acao: /\bno (?:google|navegador|chrome|edge|firefox)\b/.test(normalizar(busca)) ? 'pesquisar' : 'pesquisar_na_web', args: { termo: termo.replace(/\s+(?:na internet|na web|no navegador)$/i, '') } };
  }

  // "abre o Chrome e põe na esquerda" são dois pedidos, e o segundo depende do primeiro: fica para a IA.
  if (aberto && !new RegExp(` (?:e|depois) (?:depois )?${VERBO_JANELA}[a-z]* `).test(`${normalizar(aberto)} `)) {
    // O espaço depois do artigo é obrigatório: sem ele, "OBS" virava "BS" e "aí" virava "í".
    const alvo = limparPontas(aberto.replace(/^(?:(?:o|a|os|as)\s+)?(?:(?:meu|minha)\s+)?(?:(?:site|programa|aplicativo|app)\s+(?:d[oa]\s+)?)?/i, ''));
    const chave = normalizar(alvo).replace(/ (?:no navegador|na (?:internet|web))$/, '');
    if (Object.hasOwn(SITES, chave)) return { acao: 'abrir_site', args: { site: chave } };
    if (alvo) return { acao: 'abrir_programa', args: { nome: alvo } };
  }
  return null;
}

const VERBO = 'abr[ae]|minimiz[ae]|maximiz[ae]|cri[ae]|anot[ae]|pesquis[ae]|busc[ae]|procur[ae]|marca|agenda|me lembr[ae]|lembr[ae]|mand[ae]|ped[ae]|conclui|cancela|desmarca|adicion[ae]|diz|fala|mostra|le|(?:coloca|muda|troca|aumenta|abaixa|diminui|deixa)(?=.*\\b(?:voz|volume|cor|nome)\\b)';

/**
 * "abre o YouTube e me lembra de gravar às 15h" são dois pedidos. Só divide quando TODAS as partes
 * são entendidas por regra; se sobrar alguma, a frase inteira vai para a IA.
 */
export function interpretarVarios(entrada: string, agora: Date, recente = false): Pedido[] | null {
  // "Usa a tela: escreve Ana no nome, pesquisa e marca a caixa": as partes só fazem sentido juntas.
  const noMeu = narracaoColada(entrada) ?? interpretarNavegador(entrada);
  if (noMeu) return [noMeu];
  const pedidos = varios(entrada, agora, recente) ?? [interpretarMaozinha(entrada)].filter((p) => p !== null);
  if (!pedidos.length) return null;
  // "Liga o conector do Notion e cria uma nota": a nota é lá, e só a IA sabe chamar as ações dele.
  if (pedidos.length > 1 && pedidos.some((p) => p.acao === 'mudar_conector')) return null;
  // "Abre o YouTube e pausa o vídeo": nenhum programa se chama assim. O pedido inteiro é para a mãozinha.
  return pedidos.some((p) => p.acao.startsWith('abrir_') && Object.values(p.args).some((v) => typeof v === 'string' && DEPOIS_DE_ABRIR.test(normalizar(v)))) ? [{ acao: 'usar_tela', args: { objetivo: entrada.trim().slice(0, 1500) } }] : pedidos.flatMap(comSites);
}
const DEPOIS_DE_ABRIR = /(?:,| e| depois) (?:clica|clique|aperta|aperte|pausa|pause|despausa|escreve|escreva|digita|digite|rola|role|arrasta|arraste|preenche|preencha|seleciona|selecione|curte|curta|joga|jogue|da (?:um )?(?:play|clique|duplo clique)|faz|faca)\b/;

const MAX_ITENS = 20;
/** "Cria uma lista de compras com arroz e café", "coloca pilha na lista de compras": cada item é uma tarefa. Com um arquivo no pedido, a lista é outra coisa. */
function itensDaLista(entrada: string): Pedido[] | null {
  const texto = limparPontas(entrada.normalize('NFC'));
  const n = normalizar(texto);
  if (/\b(?:arquivo|pasta|planilha|excel|word|pdf|txt|documento|notion|e me|depois|lembr\w+|avis\w+)\b|[.?!;\n]/.test(n)) return null;
  const nova = /^(?:cri[ae]|faz|faca|mont[ae]) (?:uma |a |minha )?lista de (compras|tarefas)(?: com|:|,) /.exec(n);
  const poe = nova ? null : /^(?:coloc[ae]|coloque|adicion[ae]|bot[ae]|poe|inclui|inclua|acrescent[ae]) (.+) n?a (?:minha )?lista(?: de (compras|tarefas))?$/.exec(n);
  const ditos = nova ? texto.slice(nova[0].length) : poe ? texto.slice(n.indexOf(poe[1]!, poe[0].indexOf(' ')), n.indexOf(poe[1]!, poe[0].indexOf(' ')) + poe[1]!.length) : '';
  if (!ditos) return null;
  // "Coloca isso na lista", "coloca a Ana na lista": sem dizer qual lista, só vale o que é claramente um item solto.
  if (poe && !poe[2] && (/\b(?:iss[oa]|ess[ea]s?|est[ea]s?|aquilo|aquel[ea]s?|el[ea]s?|me|tu[dt]o|contatos?|convidad\w+|e-?mails?|numeros?|videos?|musicas?)\b/.test(normalizar(ditos)) || /(?:^|\s)(?:[oa]s?\s+)?\p{Lu}/u.test(ditos) || ditos.split(' ').length > 8)) return null;
  const compras = (nova?.[1] ?? poe?.[2]) === 'compras';
  // "Com o que falta para um bolo", "com ideias de presente": quem escolhe os itens é a IA.
  if (/\b(?:tudo|o que|ingredientes?|itens|coisas|produtos|ideias|sugest\w+|exemplos?|passos|etapas)\b/.test(normalizar(ditos)) || (compras && /\b(?:para|pra|pro) (?:um|uma|o|a|fazer|\d)\b/.test(normalizar(ditos)))) return null;
  // "Ligar pro João e Maria" é uma tarefa só. "Comprar pilha e ligar pro contador" são duas.
  const itens = ditos.split(compras ? /\s*,\s*(?:e\s+)?|\s+e\s+/ : /\s*,\s*(?:e\s+)?|\s+e\s+(?=\p{L}+[aei]r\s)/u).map((x) => limparPontas(x)).filter(Boolean);
  if (!itens.length || itens.length > MAX_ITENS) return null;
  return itens.map((x) => ({ acao: 'criar_tarefa', args: { texto: compras && !/^comprar\b/i.test(x) ? `Comprar ${x}` : x[0]!.toUpperCase() + x.slice(1) } }));
}

function varios(entrada: string, agora: Date, recente: boolean): Pedido[] | null {
  // A pergunta pode ter várias frases e verbos: nada nela é outro pedido.
  const opiniao = interpretarOpiniao(entrada);
  if (opiniao) return [opiniao];
  const lista = itensDaLista(entrada);
  if (lista) return lista;
  // "Marca dentista às 14h, me lembra 30 minutos antes": o aviso é do compromisso, e não outro lembrete.
  const aviso = /^(?:marca|marque|agenda|agende)\b/.test(normalizar(entrada)) ? ME_AVISA.exec(normalizar(entrada)) : null;
  if (aviso && lerAntes(entrada.slice(aviso.index + aviso[0].length).replace(/[.!\s]+$/, ''))?.resto === '') { const um = interpretar(entrada, agora, recente); if (um) return [um]; }
  const frases = entrada.split(/(?<=[.?!;])\s+/).filter((f) => f.trim());
  // "Abre o padaria.html que você criou. Ele está na área de trabalho." O resto só diz onde fica.
  const abrir = frases.length > 1 ? interpretar(frases[0]!, agora, recente) : null;
  if (abrir?.acao === 'abrir_criado' && frases.slice(1).every((f) => /^(?:el[ea] )?(?:esta|ta|fica|ficou)\b[^,]*\b(?:em|n[oa]s?|aqui|ai)\b/.test(normalizar(f)) && !/\b(?:e|depois) [a-z]+[aei]\b/.test(normalizar(f)))) return [abrir];
  if (frases.length > 1) {
    const cada = frases.map((f) => juntas(f, agora, recente));
    if (cada.every((c): c is Pedido[] => c !== null)) return cada.flat();
    // O resto só pode ser ignorado se já estiver dentro do pedido, como em uma nota de duas frases.
    const tudo = juntas(entrada, agora, recente);
    const fim = normalizar(frases.at(-1)!).split(' ').at(-1)!;
    return tudo?.some((p) => Object.values(p.args).some((v) => typeof v === 'string' && normalizar(v).endsWith(fim))) ? tudo : null;
  }
  const pedidos = juntas(entrada, agora, recente);
  // Uma consulta simples dentro de uma frase comprida quase sempre é parte de um pedido maior.
  if (pedidos?.length === 1 && pedidos[0]!.acao !== 'abrir_criado' && !Object.keys(pedidos[0]!.args).length && normalizar(entrada).split(' ').length > 10) return null;
  return pedidos;
}

/** "Cria uma tarefa de ligar pro contador e outra de pagar a luz" são duas. O começo do pedido vale para cada uma. */
const COM_HORA = /\b(?:daqui (?:a |ha )?|em )(?:\d|uma?\b|dois|duas|tres|meia|cinco|dez|quinze|vinte|trinta)|\bas? \d|\bmeio[- ]dia\b|\bmeia[- ]noite\b|\b\d{1,2} ?h\b|\b\d{1,2}:\d\d\b/;
const TEM_DIA = /\b(?:hoje|amanha|dia \d|segunda|terca|quarta|quinta|sexta|sabado|domingo|todo|toda|semana|mes|daqui|em)\b/;
/** "Me lembra em 2 minutos de beber água e daqui a 3 horas de almoçar", "me lembra às 9 e às 18h de tomar o remédio". */
function variosHorarios(texto: string, agora: Date, recente: boolean): Pedido[] | null {
  const n = normalizar(texto);
  if (!/^(?:me lembr[ae]|me avis[ae]|cri[ae] (?:um )?lembrete)\b/.test(n) || /\bentre\b|\bdas? \d/.test(n)) return null;
  const cortes = [...n.matchAll(/(?:, e|,| e) (?=(?:daqui|em (?:\d|uma?\b|meia\b)|as? \d{1,2}(?:h|:|\b)|amanha\b|depois de amanha\b|meio[- ]dia\b))/g)];
  if (!cortes.length || cortes.length > 5) return null;
  const partes = [texto.slice(0, cortes[0]!.index), ...cortes.map((c, i) => `me lembra ${texto.slice(c.index + c[0].length, cortes[i + 1]?.index)}`)];
  if (!partes.every((p) => COM_HORA.test(normalizar(p)))) return null;
  const lidos = partes.map((p) => interpretar(p, agora, recente));
  if (!lidos.every((p): p is Pedido => p?.acao === 'criar_lembrete' && typeof p.args.quando === 'string' && !p.args.cada)) return null;
  const [um] = lidos as [Pedido, ...Pedido[]];
  const base = new Date(String(um.args.quando));
  return lidos.map((p, i) => {
    // Quem só diz a hora continua no dia que já disse.
    let { quando, repetir } = p.args;
    if (i && !TEM_DIA.test(normalizar(partes[i]!))) {
      const h = new Date(String(quando));
      const nele = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h.getHours(), h.getMinutes());
      if (nele > agora) quando = nele.toISOString();
      repetir ??= um.args.repetir;
    }
    // Sem o assunto, vale o da parte seguinte ou, no fim, o da anterior.
    const dono = [...lidos.slice(i), ...lidos.slice(0, i).reverse()].find((x) => x.args.texto !== 'Lembrete');
    return { acao: p.acao, args: { ...p.args, texto: dono?.args.texto ?? 'Lembrete', quando: quando!, ...(repetir ? { repetir } : {}) } };
  });
}

const DE_NOVO: Record<string, string> = { criar_tarefa: 'cria uma tarefa', criar_lembrete: 'me lembra', criar_compromisso: 'marca' };
function eOutra(entrada: string, agora: Date, recente: boolean): Pedido[] | null {
  const texto = entrada.normalize('NFC');
  const cortes = [...normalizar(texto).matchAll(/(?:,|,? e)(?:(?: mais)?(?: uma?)? outr[oa]| mais uma?)(?: (?:tarefa|lembrete|compromisso))?(?= (?:de|para|pra|as|amanha|hoje|dia)\b)/g)];
  if (!cortes.length) return null;
  const primeiro = interpretar(texto.slice(0, cortes[0]!.index), agora, recente);
  const comeco = primeiro && DE_NOVO[primeiro.acao];
  if (!comeco) return null;
  const resto = cortes.map((c, i) => interpretar(`${comeco}${texto.slice(c.index + c[0].length, cortes[i + 1]?.index)}`, agora, recente));
  return resto.every((p): p is Pedido => p?.acao === primeiro.acao) ? [primeiro, ...resto] : null;
}

/** "Todo dia às 8h me lembra de beber água" é o mesmo que "me lembra todo dia às 8h de beber água". */
function lembreteNaOrdem(entrada: string, agora: Date): string {
  const texto = entrada.normalize('NFC');
  const m = /^(.{3,50}?),? (me lembr[ae]|me avis[ae])(?= (?:de|que|pra|para)\b)/.exec(normalizar(texto));
  const q = m && (lerCada(texto.slice(0, m[1]!.length)) ?? extrairQuando(texto.slice(0, m[1]!.length), agora));
  return q && !limparPontas(q.resto.replace(/^(?:para|pra|em|n[ao])\b/i, '')) ? `${m[2]!} ${texto.slice(0, m[1]!.length)}${texto.slice(m[0].length)}` : entrada;
}

function juntas(cru: string, agora: Date, recente: boolean): Pedido[] | null {
  const entrada = lembreteNaOrdem(cru, agora);
  const n = normalizar(entrada.normalize('NFC'));
  const cortes = [...n.matchAll(new RegExp(`(?:,| e|,? depois|,? e depois) (?=(?:${VERBO})\\b)`, 'g'))];
  const partes: string[] = [];
  let inicio = 0;
  for (const c of cortes) {
    partes.push(entrada.normalize('NFC').slice(inicio, c.index));
    inicio = c.index + c[0].length;
  }
  partes.push(entrada.normalize('NFC').slice(inicio));
  if (partes.length === 1) {
    const mais = eOutra(partes[0]!, agora, recente) ?? variosHorarios(partes[0]!, agora, recente);
    if (mais) return mais;
  }
  const pedidos = partes.map((p) => interpretar(p, agora, recente));
  return pedidos.every((p): p is Pedido => p !== null) ? pedidos : null;
}

const ENTRE_NOMES = /\s*,\s*(?:e\s+)?|\s+e\s+/i;
const semArtigo = (nome: string): string => limparPontas(nome.replace(/^(?:depois\s+)?(?:(?:o|a|os|as)\s+)?/i, ''));
/** "Chrome, o OBS e depois o Discord" vira três nomes. */
export const nomesSeparados = (texto: string): string[] => texto.split(ENTRE_NOMES).map(semArtigo).filter(Boolean).slice(0, 6);

/** "Abre o YouTube e o Discord": com um site conhecido no meio, são pedidos separados. Só com programas, quem separa é a ferramenta, que sabe o que está instalado. */
function comSites(p: Pedido): Pedido[] {
  if (p.acao !== 'abrir_programa') return [p];
  const crus = String(p.args.nome).split(ENTRE_NOMES).filter(Boolean);
  const ehSite = (nome: string) => Object.hasOwn(SITES, normalizar(semArtigo(nome)));
  // "YouTube e põe música" não é uma lista: sem o artigo, só vale outro site.
  if (crus.length < 2 || !crus.some(ehSite) || !crus.slice(1).every((n) => ehSite(n) || /^(?:depois\s+)?(?:o|a|os|as)\s/i.test(n))) return [p];
  return crus.map(semArtigo).slice(0, 6).map((nome): Pedido => (ehSite(nome) ? { acao: 'abrir_site', args: { site: normalizar(nome) } } : { acao: 'abrir_programa', args: { nome } }));
}
