import { normalizar } from './texto';

/** "Abri", "salvei", "virei". Ficam de fora os que sem acento são outra coisa, como "inclui" e "diminui". */
const FEITOS = 'mudei|troquei|ajustei|alterei|configurei|coloquei|botei|pus|deixei|virei|voltei|abri|fechei|criei|salvei|gravei|apaguei|removi|tirei|anotei|guardei|memorizei|registrei|marquei|agendei|adicionei|liguei|desliguei|ativei|desativei|aumentei|abaixei|baixei|subi|reduzi|movi|minimizei|maximizei|renomeei|copiei|enviei|mandei|cancelei|pausei|rodei|executei';
const PRONTAS = '(?:guardad|anotad|registrad|ajustad|salv|mudad|trocad|feit|criad|marcad|agendad|adicionad|ligad|desligad|ativad|desativad|aumentad|diminuid|abaixad|abert|fechad|movid|removid|apagad|cancelad)[oa]s?';
const CORES = 'verde|azul|rox[oa]|violeta|vermelh[oa]|laranja|rosa|amarel[oa]|branc[oa]|ciano|dourad[oa]';
const ACAO = new RegExp(`(?<!\\b(?:nao|nem|nunca) (?:\\w+ )?)\\b(?:${FEITOS})\\b`);
const PRONTA = new RegExp(`(?:^|[.!?,] *)(?:(?:pronto|prontinho|ok|ja|ta|esta)[,!.]* )*${PRONTAS}\\b`);
const JEITO = new RegExp(`\\b(?:fiquei|agora (?:eu )?(?:estou|to|sou)|(?:estou|to|sou) agora)\\b[^.!?]{0,30}\\b(?:${CORES}|cor|voz|tom|modo|volume)\\b|\\b(?:estou|to)\\b[^.!?]{0,30}\\b(?:${CORES})\\b[^.!?]{0,12}\\bagora\\b|\\b(?:estou|to|esta|ta) (?:mais|menos|bem) \\w+ agora\\b`);
/** Perguntou sobre o que já aconteceu ou sobre como ele está: contar não é dizer que fez agora. */
const SOBRE_ANTES = /\b(?:voce|vc|ja|que|quando|onde|quem)\b[^.!]*\b(?:fez|mudou|trocou|ajustou|alterou|colocou|abriu|fechou|criou|salvou|apagou|removeu|tirou|anotou|guardou|marcou|agendou|adicionou|ligou|desligou|ativou|desativou|moveu|mexeu|mandou|enviou|copiou)\b|\b(?:qual|que) (?:e |a |sua |cor )/;

/** Pedidos que só uma ferramenta resolve, ditos do jeito que for. */
const PEDE = /\b(?:guard[ae]|anot[ae]|lembr[ae]|memoriz[ae]|registr[ae]|salv[ae]|poe|bot[ae]|coloc[ae]|mud[ae]|troc[ae]|troque|vir[ae]|ajust[ae]|aument[ae]|diminui|diminua|abaix[ae]|baix[ae]|reduz|lig[ae]|ligue|deslig[ae]|desligue|ativ[ae]|desativ[ae]|abr[ae]|abre|fech[ae]|apag[ae]|apague|tir[ae]|remov[ae]|mov[ae]|marc[ae]|marque|agend[ae]|cancel[ae]|adicion[ae]|minimiz[ae]|maximiz[ae]|renomei[ae]|(?:mudar|trocar|guardar|anotar|abrir|fechar|ligar|desligar|colocar|aumentar|diminuir|abaixar|baixar|apagar|marcar|agendar|salvar)|da uma (?:maneirada|abaixada|aumentada|arrumada|baixada)|cri[ae] (?:uma? )?(?:nova? )?(?:tarefa|lembrete|pasta|arquivo|rotina|compromisso|nota)|quer(?:o|ia) (?:que )?(?:voce|te ver))\b/;
/** "Cria um miniapp de cronômetro": só fica pronto com a ferramenta. */
const PEDE_CRIAR = /\b(?:cri[ae]|faz|faca|mont[ae]|quero|preciso de|ger[ae]|inventa)\b(?: \w+){0,4} (?:mini ?apps?|aplicativo|app|cronometro|pomodoro|calculadora|placar|contador|joguinho|painel|caderno|baralho|cartoes|habilidade|agente|rotina|lembrete|tarefa|nota)\b/;
/** Destes só existe o de verdade. Um aplicativo ou uma calculadora podem ser código, que a própria resposta entrega. */
const SO_DO_APP = /\b(?:mini ?apps?|painel|caderno|baralho|habilidade|agente|rotina|lembrete|tarefa)\b/;
/** "Criando o miniapp com três botões...", e a resposta acaba aí. */
const DISSE_QUE_ESTA = /^(?:(?:ok|certo|claro|beleza|perfeito|show|entendi|combinado)\b[,.! ]*)?(?:(?:ja )?(?:estou|to|vou) )?(?:criando|criar|fazendo|fazer|montando|montar|gerando|gerar|preparando|preparar)\b/;
/** "Já está na lista com o nome Cronômetro", sem ter criado nem olhado a lista. */
const DISSE_QUE_TEM = /(?<!\bnao )\b(?:ja (?:esta|ta|ficou|existe|tem|foi (?:criad|feit|adicionad|salv)[oa])|(?:esta|ta|ficou|foi) (?:agora )?(?:(?:n?a|em) (?:sua )?(?:lista|tela)|nos? (?:seus )?miniapps?|pront[oa]|criad[oa]))\b/;
/** "Roda o npm test de novo": sem rodar agora, o resultado que ele conta é o da vez passada. */
const PEDE_RODAR = /^(?:por favor |agora |entao |menoli )*(?:rod[ae]|execut[ae]|compil[ae]|test[ae])\b/;
const RODOU = /\b(?:rodou|rodaram|executou|compilou|passou|passaram|falhou|falharam|codigo \d+)\b/;
/** "Como liga o Bluetooth?" e "onde guarda isso?" pedem uma explicação. */
const PERGUNTA = /^(?:e |mas |entao |menoli )*(?:como|onde|quando|qual|quais|quem|quanto|quantos|quantas|por ?que|o que|que|sera|existe|tem|vale)\b/;
/** Recusou, ofereceu ou perguntou: não disse que fez. */
const NAO_DISSE = /\b(?:nao (?:consigo|posso|tenho|da|deu|sei|consegui|encontrei|achei|encontro|entendi|foi|fiz)|sem acesso|infelizmente|posso|podemos|consigo|voce (?:quer|prefere)|quer que|vou precisar|preciso)\b|\?\s*$/;
/** "Tá bom?" no fim de uma afirmação não faz dela uma pergunta. */
const RABICHO = /[,.!]?\s*(?:(?:es)?ta (?:bom|ok|certo)(?: (?:pra|para) voce)?|ok(?: (?:pra|para) voce)?|ne|viu|beleza|certo|blz)\s*\?\s*$/;
/** Uma resposta comprida conta outra coisa, como uma história em que alguém abriu a porta. */
const CURTA = 280;

/**
 * A resposta dá a entender que uma ação foi feita agora? Só faz sentido perguntar quando nenhuma ferramenta foi usada.
 * Vale o que ela diz ("mudei") e também o que foi pedido: um pedido de ação que termina sem ação, sem pergunta e sem recusa.
 */
export function disseQueFez(resposta: string, pedido: string): boolean {
  // Os dois-pontos de "D:\\fotos" não são os de quem vai mostrar alguma coisa.
  const r = normalizar(resposta).trim().replace(RABICHO, '.').replace(/\b[a-z]:(?=[\\/])/g, '');
  const p = normalizar(pedido).trim();
  if (r && p.length <= CURTA && PEDE_CRIAR.test(p) && !PERGUNTA.test(p) && DISSE_QUE_ESTA.test(r) && (SO_DO_APP.test(p) || (r.length <= CURTA && !r.includes('```'))) && !/\?\s*$/.test(r)) return true;
  if (!r || r.length > CURTA || r.includes('```') || SOBRE_ANTES.test(p)) return false;
  if (ACAO.test(r) || PRONTA.test(r) || JEITO.test(r) || (/^(?:pronto|prontinho)\b(?! (?:pr?a|quando))/.test(r) && !/[:"“?]|\baqui\b/.test(r))) return true;
  if (PEDE_RODAR.test(p) && RODOU.test(r) && !NAO_DISSE.test(r)) return true;
  if (p.length <= CURTA && PEDE_CRIAR.test(p) && !PERGUNTA.test(p) && DISSE_QUE_TEM.test(r) && !NAO_DISSE.test(r)) return true;
  const pediu = p.length <= CURTA && PEDE.test(p) && !PERGUNTA.test(p) && !NAO_DISSE.test(r);
  // 'Pronto. O título ficou "Vantagens"': com um arquivo no pedido, as aspas são do que ele diz que mudou.
  if (pediu && /[\w)-]\.[a-z]{2,4}\b/.test(p) && /\b(?:pronto|prontinho|ficou|ficaram)\b/.test(r)) return true;
  return pediu && !/[:"“]/.test(r);
}

const SALVOU = new RegExp(`(?<!\\b(?:nao|nem|nunca) (?:\\w+ )?)\\b(?:salvei|gravei|atualizei|editei|criei|escrevi|reescrevi|apliquei|foi salv[oa]|foram salv[oa]s|esta salv[oa])\\b[^.!?\\n]{0,70}(?:\\barquivos?\\b|[\\w)-]\\.(?:${'txt|md|csv|html?|css|[jt]sx?|json|py|docx|xlsx|pptx|pdf'})\\b)`);
/** "Fiz a revisão e salvei no arquivo", em uma resposta de qualquer tamanho. Serve para quando ele só leu. */
export const disseQueSalvou = (resposta: string, pedido: string): boolean => !SOBRE_ANTES.test(normalizar(pedido)) && SALVOU.test(normalizar(resposta.replace(/```[\s\S]*?```/g, '')));
/** "Muda a porta no config.json" e "coloca mais um gasto": o pedido é mudar um arquivo, e ler não basta. */
const PEDE_MUDAR = /\b(?:mud[ae]|troc[ae]|troque|coloc[ae]|coloque|poe|bot[ae]|acrescent[ae]|adicion[ae]|inclui|inclua|atualiz[ae]|corrig[ei]|corrija|substitu[ia]|tir[ae]|remov[ae]|deslig[ae]|desligue|lig[ae]|ligue|ativ[ae]|desativ[ae]|escrev[ae]|reescrev[ae])\b/;
/** Leu o arquivo, não mudou, e respondeu "deixei pronto, a porta ficou 8080". */
export const disseQueMudou = (resposta: string, pedido: string): boolean => {
  const [r, p] = [normalizar(resposta.replace(/```[\s\S]*?```/g, '')), normalizar(pedido).trim()];
  return PEDE_MUDAR.test(p) && !PERGUNTA.test(p) && !SOBRE_ANTES.test(p) && !/\?\s*$/.test(r) && (ACAO.test(r) || PRONTA.test(r) || /\b(?:pronto|prontinho|ficou assim|ficaram assim|agora (?:esta|tem|usa))\b/.test(r));
};
export const SO_LEU = '(Aviso do app, que a pessoa não vê: neste pedido você só leu, e nenhum arquivo mudou. Se ela pediu para mudar o arquivo, mude agora com editar_arquivo ou criar_arquivo. Se não pediu, diga em uma frase que o arquivo ficou como estava.)';
export const SO_LI = 'Corrigindo: eu só li. Nenhum arquivo mudou.';

const ESPERA_AI = /(?:^|(?<=[.!]) *)(?:so )?(?:um (?:momento|instante|segundo|minuto)|aguarde(?: um (?:momento|instante))?|ja volto|ja (?:te )?(?:digo|conto|falo)|one moment)[.! ]*$/;
const PROMETEU = /^(?:(?:ok|certo|claro|beleza|perfeito|show|entendi|combinado|pode deixar|sure|okay)\b[,.! ]*)*(?:agora |entao |primeiro |now )?(?:eu )?(?:vou|irei|deixa eu|deixe[- ]me|let me|i will|i['’]?ll|voy a|dejame) (?:(?:agora|primeiro|ja|te|so|now|first) )?(?:ler|abrir|olhar|dar uma olhada|ver|procurar|pesquisar|verificar|conferir|buscar|checar|analisar|consultar|examinar|read|open|look|check|search|find|leer|mirar|revisar)\b/;
const MAIS_TARDE = /\b(?:quando|assim que|depois|amanha|sempre|se (?:voce|algo|alguma coisa|mudar|baixar|chegar)|tod[oa]s? (?:os |as )?(?:dias?|horas?|manhas?|noites?|semanas?|segundas?)|(?:cada|em) (?:hora|dia)|avis\w+|later|when|tomorrow|every)\b/;
/** "Vou ler a página 6 para te mostrar", e a resposta acaba aí: ela fica esperando por nada. */
export function soPrometeu(resposta: string): boolean {
  const r = normalizar(resposta).trim().replace(ESPERA_AI, '').trim();
  return r.length <= CURTA && !/\?\s*$/.test(r) && !MAIS_TARDE.test(r) && PROMETEU.test(r.split(/(?<=[.!])\s+/).at(-1)!);
}
export const FACA_AGORA = '(Aviso do app, que a pessoa não vê: você disse que ia fazer e parou sem fazer, e ela ficou sem resposta. Faça agora, com a ferramenta certa, e responda o que ela pediu. Se não der, diga isso em uma frase.)';

/** Vai como fala da pessoa, porque é ela que os modelos seguem. */
export const NADA_FEITO = '(Aviso do app, que a pessoa não vê: nenhuma ferramenta foi usada neste pedido, então nada mudou de verdade. Se ela pediu uma ação, use agora a ferramenta certa. Se nenhuma serve, diga em uma frase que não deu para fazer. Se ela não pediu uma ação, responda só OK.)';
/** O mesmo aviso, já com o nome da ferramenta quando dá para saber qual é: um modelo pequeno repetia que tinha salvado. */
export function nadaFeito(certa: string | undefined, afirmou = false): string {
  const aviso = afirmou ? NADA_FEITO.replace(' Se ela não pediu uma ação, responda só OK.', '') : NADA_FEITO;
  return certa ? `${aviso.slice(0, -1)} A ferramenta para este pedido é ${certa}: chame agora.)` : aviso;
}
export const NAO_FIZ = 'Corrigindo: eu ainda não fiz isso. Peça de novo, dizendo só o que mudar.';

const AFIRMOU = new RegExp(`(?<!\\b(?:nao|nem|nunca) (?:\\w+ )?)\\b(?:${FEITOS})\\b[^.!?\\n]{0,60}\\b(?:tarefas?|lembretes?|compromissos?|agenda|rotinas?|(?:n?a|sua) lista|lista de (?:compras|tarefas)|arquivos?|pastas?|notas?)\\b`);
/** "Marquei a tarefa como feita" fala de uma coisa do app, e sem ferramenta é mentira. "Anotei mentalmente" não é. */
export const afirmouQueFez = (resposta: string): boolean => { const r = normalizar(resposta); return AFIRMOU.test(r) || DISSE_QUE_TEM.test(r); };

/** Contou o resultado de um comando que não rodou neste pedido. */
export const contouQueRodou = (resposta: string, pedido: string): boolean => PEDE_RODAR.test(normalizar(pedido).trim()) && disseQueFez(resposta, pedido);
/** Sem a saída do "responda só OK": a IA local respondia OK, e o resultado inventado ficava valendo. */
export const NADA_RODOU = '(Aviso do app, que a pessoa não vê: nada rodou neste pedido. O resultado que você contou é de antes. Rode agora com rodar_comando e conte o resultado novo. Se não der para rodar, diga isso em uma frase.)';
export const NAO_RODEI = 'Corrigindo: eu não rodei agora, e esse resultado não vale. Peça de novo.';
/** O resultado de verdade aparece sempre, porque o que já foi dito era inventado. */
export function depoisDeRodar(segunda: string, pedido: string, rodou: boolean): string {
  const t = segunda.trim();
  if (rodou) return `Agora rodei de verdade. ${t}`.trim();
  return !t || /^\(?ok\b/i.test(t) || contouQueRodou(t, pedido) ? NAO_RODEI : t;
}

const PEDE_AGENTE = /\b(?:mand[ae]|ped[ei]|pede|pec[ae]|cham[ae]|bot[ae]|coloc[ae]|coloque|poe|acion[ae]|pass[ae]|quero que)\b/;
/** "Mandi" é de uma IA local de verdade. */
const MANDOU = '(?:mandei|mandi|enviei|passei|chamei|acionei|deleguei|pedi|coloquei|botei|encaminhei)';
const soPalavras = (t: string): string => normalizar(t).replace(/[^\p{L}\p{N}.!?\n]+/gu, ' ');
/** O agente que ela disse que pôs para trabalhar neste pedido sem ter chamado. Vazio quando não há nenhum. */
export function agenteSoPrometido(resposta: string, pedido: string, nomes: readonly string[], chamados: ReadonlySet<string>): string {
  const [r, p] = [soPalavras(resposta.replace(/```[\s\S]*?```/g, '')), soPalavras(pedido).trim()];
  if (!PEDE_AGENTE.test(p) || PERGUNTA.test(p) || SOBRE_ANTES.test(p)) return '';
  return nomes.find((nome) => {
    const n = soPalavras(nome).trim().replace(/[.!?]/g, '\\$&');
    if (!n || chamados.has(normalizar(nome)) || !` ${p} `.replace(/[.!?]/g, ' ').includes(` ${soPalavras(nome).trim()} `)) return false;
    return new RegExp(`(?<!\\b(?:nao|nem|nunca) (?:\\w+ )?)\\b${MANDOU}\\b[^.!?\\n]{0,60}(?<![\\p{L}\\p{N}])${n}(?![\\p{L}\\p{N}])`, 'u').test(r);
  }) ?? '';
}
export const chameDeVerdade = (nome: string): string => `(Aviso do app, que a pessoa não vê: ${nome} não foi chamado neste pedido, e nenhum trabalho começou. Use agora chamar_agente com o agente ${nome}. Se ele já estava trabalhando nisso antes, ou se não der para chamar, diga isso em uma frase.)`;
export const naoChamei = (nome: string): string => `Corrigindo: ${nome} ainda não foi chamado, e nenhum trabalho começou. Peça de novo, dizendo só "manda ${nome}" e o que fazer.`;
/** O que dizer quando o aviso acima não resolveu. */
export const depoisDeCobrarAgente = (segunda: string, pedido: string, nome: string): string => {
  const t = segunda.trim();
  return !t || /^\(?ok\b/i.test(t) || disseQueFez(t, '') || agenteSoPrometido(t, pedido, [nome], new Set()) ? naoChamei(nome) : t;
};

/** O que ainda falta dizer depois da conferência. Vazio quando a primeira resposta já ficou certa. */
export function depoisDeConferir(segunda: string, pedido: string, agiu: boolean, falhou: boolean): string {
  const t = segunda.trim();
  if (agiu && falhou) return t || NAO_FIZ;
  // Às vezes sobra um "Ó" ou um "Ok" solto.
  if (agiu) return t.length < 5 || disseQueFez(t, '') ? '' : t;
  if (/^\(?ok\b/i.test(t) && !disseQueFez(t.replace(/^\(?ok\b[\s,.!)]*/i, ''), '')) return '';
  return !t || disseQueFez(t, pedido) ? NAO_FIZ : t;
}
