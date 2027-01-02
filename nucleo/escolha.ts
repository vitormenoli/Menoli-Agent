import type { Ferramenta } from './ferramentas/registro';
import { MARCAR_ETAPAS } from './etapas';
import { PERGUNTAR } from './perguntas';
import type { DescricaoFerramenta } from './provedores/tipos';
import { normalizar } from './texto';

/**
 * São mais de cem ferramentas. Mandar todas em cada pedido gasta uns 15 mil tokens, deixa a resposta mais lenta e não cabe em modelo local.
 * Então a IA recebe as que combinam com o pedido e a lista de nomes das outras, que ela abre com `pegar_ferramentas`.
 */
export const PEGAR = 'pegar_ferramentas';

/** Até este tamanho a lista inteira vai junto: escolher não compensa. */
const LISTA_CURTA = 14_000;
/** Quanto texto de ferramenta escolhida cabe em um pedido, fora as de sempre. */
const CABE = 12_000;
const MAX_ESCOLHIDAS = 24;
/** Modelo local lê devagar e tem pouco contexto. */
const CABE_LOCAL = 6_000;
const MAX_LOCAL = 14;
/** Até onde a lista cresce ao longo da conversa. Passou disso, recomeça pelo pedido atual. */
const CRESCE = 27_900;
const CRESCE_LOCAL = 23_900;
/** Quantas das que mais combinam entram de uma vez quando falta alguma no meio da conversa. */
const FORTES = 12;
/** Abaixo disto é só uma palavra em comum, como em "conta uma piada". */
const NOTA_MINIMA = 4.3;
/** Um pedido qualquer pode precisar destas, e nem sempre com uma palavra que as denuncie. */
const SEMPRE = ['pesquisar_na_web', 'ler_pagina', 'lembrar_fato', 'buscar_memoria', 'ver_tela', 'usar_tela', 'usar_navegador', 'abrir_programa', 'criar_lembrete', 'criar_compromisso', 'criar_tarefa', 'usar_habilidade'];

/** Quem precisa de quem para dar conta do pedido. */
const JUNTO: Array<[RegExp, string[]]> = [
  [/^(?:mover|copiar|renomear|apagar|organizar|editar|ler|abrir)_arquivos?$|^(?:ver_imagem|assistir_video|cortar_silencios|fazer_cortes|fala_do_video|converter_midia|mexer_pdf|ler_em_voz_alta)$/, ['buscar_arquivos', 'listar_pasta']],
  // Quem acha um arquivo quase sempre precisa abrir. E ler em voz alta, sozinha na lista, engana quem só quer saber o que está escrito.
  [/^(?:editar_arquivo|buscar_arquivos|achar_por_assunto|ler_em_voz_alta)$/, ['ler_arquivo']],
  [/^rodar_comando$/, ['ver_saida', 'parar_comando']],
  [/^(?:procurar_texto|achar_por_padrao|ver_mudancas)$/, ['ler_arquivo']],
  [/^gravar_commit$/, ['ver_mudancas']],
  [/^abrir_pr$/, ['ver_mudancas', 'gravar_commit', 'ver_pr']],
  [/^editar_imagem$/, ['ver_imagem']],
  [/^tirar_print$/, ['ver_imagem', 'editar_imagem']],
  [/^gravar_tela$/, ['parar_de_gravar']],
  [/^(?:concluir|apagar)_tarefa$/, ['listar_tarefas']],
  [/^cancelar_lembrete$/, ['listar_lembretes']],
  [/^cancelar_compromisso$/, ['meu_dia', 'remarcar']],
  [/^(?:mexer_janela|mudar_aba|fechar_aba|fechar_programa)$/, ['listar_janelas']],
  [/^(?:rodar|apagar|agendar)_rotina$/, ['listar_rotinas']],
  [/^(?:mudar_forma|ver_formas)$/, ['se_desenhar']],
  [/^(?:criar|chamar|apagar|parar)_agente$/, ['ver_agentes']],
  [/^(?:criar|mudar)_objetivo$/, ['ver_objetivos']],
  [/^mudar_(?:pastas|agente|alcance)$/, ['ver_acessos']],
  [/^(?:criar_)?miniapp$/, ['miniapp', 'editar_arquivo', 'ler_arquivo']],
];

/** Quem mexe em código lê, procura, edita e roda no mesmo pedido, e quase nunca diz "editar arquivo". Então vai o conjunto. */
const CODIGO = ['rodar_comando', 'ler_arquivo', 'editar_arquivo', 'criar_arquivo', 'procurar_texto', 'achar_por_padrao'];
const EH_CODIGO = [
  /[\w)-]\.(?:[cm]?[jt]sx?|py|css|scss|html?|json|ya?ml|toml|sh|ps1|bat|php|rb|go|rs|java|kt|cs|cpp|c|h|sql|vue|svelte|ipynb)\b/,
  /\b(?:codigo|codar|programar|refator\w*|compil\w*|bug|bugs|css|html|javascript|typescript|python|react|node|npm|npx|pnpm|yarn|pip|git|commit|repositorio|backend|frontend|endpoint|api|deploy|lint|sql|regex|terminal|powershell|cmd|bash)\b/,
  /\b(?:conserta\w*|corrig\w+|arruma\w*|cria\w*|faz|implementa\w*|instala\w*|atualiza\w*|muda\w*|roda\w*|testa\w*|adiciona\w*|onde|explica\w*)\b.*\b(?:projeto|funcao|funcoes|componente|script|testes|biblioteca|dependencia\w*|pacotes?|classe|variavel|modulo)\b/,
];
const MUDAR_ALGO = /^(?:agora |e |entao |tambem |por favor )*(?:mud[ae]|troc[ae]|troque|coloc[ae]|coloque|poe|bot[ae]|acrescent[ae]|adicion[ae]|inclu[ia]|atualiz[ae]|corrig[ei]|corrija|substitu[ia]|tir[ae]|remov[ae])\b/;
const TEM_ARQUIVO = /[\w)-]\.(?:txt|md|csv|tsv|json|html?|css|[jt]sx?|py|docx|xlsx|pptx|xml|ini)\b/;
/** O nome do arquivo veio no pedido: vai junto quem abre aquele tipo, mesmo que a frase não diga "lê". */
const PELO_TIPO: Array<[RegExp, string]> = [
  [/[\w)-]\.(?:txt|md|csv|tsv|log|pdf|docx?|xlsx?|pptx?|rtf|odt|srt|xml|ini)\b/, 'ler_arquivo buscar_arquivos'],
  // Sem isto, "cria a planilha notas.csv" só levava quem lê, e a IA local usava o que tinha: marcou cinco compromissos.
  [/\b(?:cri[ae]|criar|faz|faca|fazer|gera|gerar|gere|monta\w*|escrev\w+|salva\w*|salve|guarda\w*|junt[ae]r?|une|unir|combin[ae]r?|traduz\w*|resum[ae]\b.*\bem)\b.*(?:[\w)-]\.(?:txt|md|csv|html?|json|srt|pdf|docx?|xlsx?|pptx?)\b|\b(?:planilhas?|pdf|word|excel|power ?point|slides?|apresentac(?:ao|oes)|documento|curriculo|contrato|orcamento|proposta|recibo|relatorio)\b)/, 'criar_arquivo'],
  [/\b(?:muda\w*|mude|troca\w*|troque|coloca\w*|coloque|poe|bota|acrescenta\w*|adiciona\w*|atualiza\w*|corrig\w+|tira|remove\w*|substitu\w+)\b.*(?:[\w)-]\.(?:docx?|xlsx?|pptx?|txt|md|csv|html?|json|css|js|ts)\b|\b(?:planilha|apresentacao|celula|slides?)\b|\b(?:d?ess[ae]|d?est[ae]|d[ao]|n?ess[ae]) (?:pagina|site)\b)/, 'editar_arquivo ler_arquivo'],
  // "Na proposta.docx, troca o nome": o arquivo vem antes.
  [/[\w)-]\.(?:docx?|xlsx?|pptx?|txt|md|csv|html?|json|css|js|ts)\b.*\b(?:muda\w*|mude|troca\w*|troque|coloca\w*|coloque|poe|bota|acrescenta\w*|adiciona\w*|atualiza\w*|corrig\w+|tira|remove\w*|substitu\w+)\b/, 'editar_arquivo ler_arquivo'],
  // "Cria um aplicativo de pomodoro". Com nome de ferramenta de programar junto, é um projeto de código.
  [/\b(?:cri[ae]|criar|faz|faca|fazer|mont[ae]|montar|quero|preciso de|gera|inventa)\b(?!.*\b(?:react|next|vue|node|python|java|kotlin|swift|flutter|android|iphone|ios|projeto|repositorio|api|banco de dados|electron|tauri)\b).{0,20}\b(?:mini ?-?)?(?:app|aplicativo|aplicativozinho)s?\b/, 'criar_miniapp'],
  [/\bmini ?-?(?:app|aplicativo)s?\b/, 'miniapp'],
  // "Cria um título para a live" não é com o chat.
  [/\b(?:chat|pessoal|galera|publico|audiencia)\b.*\b(?:live|transmissao)\b|\b(?:live|transmissao)\b.*\b(?:chat|pessoal|galera|perguntas?|pergunt\w+|super ?chats?)\b|\b(?:perguntas?|super ?chats?)\b.*\bchat\b/, 'chat_da_live'],
  [/\bpasta nova\b|\bnova pasta\b|\b(?:cri[ae]|criar|faz|faca|fazer) (?:uma |a |outra )?pasta\b/, 'criar_pasta'],
  [/\b(?:commits?|commitar|diff|branch|mensagem d[eo] commit)\b|\b(?:mudancas?|alteracoes|(?:o )?que (?:eu )?mud(?:ei|ou))\b.*\b(?:codigo|projeto|repositorio|git)\b/, 'ver_mudancas'],
  [/\bcommit(?:a|ar|e)?\b/, 'gravar_commit'],
  [/\b(?:avis\w+|saber|fica\w* de olho|vigi\w+|monitor\w+)\b.*\b(?:baixar|preco|promocao|estoque|site|pagina|link|disponivel)\b/, 'vigiar_pagina pesquisar_na_web'],
  [/\b(?:prs?|pull requests?)\b/, 'abrir_pr ver_pr'],
  [/\b(?:arquivos?|pastas?|projeto|downloads?)\b.*\b(?:mud(?:ou|aram|ei|amos)|alter\w+|modific\w+|recentes?|baixei|baixados|mexi|editei)\b|\b(?:mud(?:ou|aram|ei|amos)|alter\w+|modific\w+|recentes|baixei|mexi|editei)\b.*\b(?:arquivos?|pastas?|projeto|downloads?)\b|\bbaixei\b/, 'arquivos_recentes'],
  [/\bcopi(?:a|ar|e)\b.*[\w)-]\.[a-z0-9]{2,4}\b|\bduplic\w+\b/, 'copiar_arquivo'],
  [/\bjog(?:a|ar|ue) fora\b.*\b(?:arquivos?|fotos?|imagens|videos?|pasta|repetid\w+)\b/, 'apagar_arquivo'],
  [/\barquivos?\b.*\b(?:pesad\w+|maiores|grandes)\b/, 'arquivos_grandes'],
  // Frases do dia a dia que não têm nenhuma palavra da ferramenta.
  [/\b(?:quero|queria|preciso|pretendo|planejo|me ajuda a)\b.*\b(?:ate (?:o |a |no )?(?:fim|final|meio) d\w+|ate (?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|(?:n?ess[ae]|n?est[ae]|ate o fim do|ate o) ano|ano que vem|em \d+ (?:mes|meses|semanas))\b|\bminhas? metas?\b/, 'criar_objetivo'],
  [/\b(?:(?:es)?t(?:ou|o|amos)|ando|andei) gastando\b|\b(?:de peso|quilos|kg|emagreci|engordei)\b/, 'caderno'],
  [/\b(?:voce|vc|menoli|seu|sua)\b.*\b(?:diagnostico|funcionando|configurad[oa])\b|\b(?:diagnostico|funcionando|configurad[oa])\b.*\b(?:voce|vc|menoli|em ti)\b/, 'diagnostico_menoli'],
  [/\bo que (?:mais )?(?:eu )?(?:falta|tenho|preciso|devo)\b.*\bfazer\b/, 'listar_tarefas meu_dia'],
  [/\bquando eu (?:disser|falar|pedir|abrir|fechar|ligar|voltar)\b|\b(?:sempre que|toda vez que)\b/, 'salvar_rotina'],
  [/\bo que (?:e que )?(?:voce|vc) (?:ja )?(?:fez|mexeu|mudou)\b/, 'ver_acoes'],
  [/\bo que (?:e que )?eu (?:fiz|(?:es)?tava fazendo)\b|\bde que horas? a(?:te)? que horas?\b/, 'o_que_eu_fiz onde_parei'],
  [/\b(?:pede|peca|manda) (?:pr[oa]|para [oa]|a[o]?) (?:claude|codex|agente)\b/, 'mandar_agente'],
  [/\b(?:pesquis\w+|investig\w+|estud\w+|relatorio|levantamento)\b.*\b(?:a fundo|profund\w+|aprofundad\w+|complet\w+|detalhad\w+|fontes?)\b|\bdeep research\b/, 'pesquisar_a_fundo'],
  // "Um vídeo de um barco na chuva" não é sobre o tempo.
  [/\b(?:cri[ae]|criar|ger[ae]|gerar|faz|faca|fazer|desenha)\b(?: me)?(?: (?:uma?s?|outr[oa]s?|mais|\d+))* (?:videos?|imagem|imagens|desenhos?|ilustrac\w+) (?:de|d[oa]s?|com|em)\b/, 'estudio'],
  [/\b(?:flash ?cards?|anki|baralhos?)\b|\bcartoes (?:de estudo|d[oe]|sobre|com)\b|\bcart(?:ao|oes) (?:no|do) baralho\b/, 'criar_cartoes estudar'],
  [/\b(?:narr[ae]|narrar|narracao|locucao|locutor|podcast)\b/, 'criar_som'],
  [/[\w)-]\.(?:png|jpe?g|webp|gif|bmp|avif)\b/, 'ver_imagem'],
  // O que está desenhado na página não vem no texto dela.
  [/\b(?:graficos?|figuras?|desenh\w+|diagramas?|esquemas?|mapas?|carimb\w+|assina\w+|rubric\w+|plantas?|logotipos?|logos?)\b.*\bpdfs?\b|\bpdfs?\b.*\b(?:graficos?|figuras?|desenh\w+|diagramas?|esquemas?|mapas?|carimb\w+|assina\w+|rubric\w+|plantas?|logotipos?|logos?)\b|\b(?:olh[ae]r?|v[eê]r?|vej[ao]|escrit[oa]|diz|fala|mostra)\b.*\bpagina\b.*\bpdfs?\b/, 'ver_imagem'],
  [/[\w)-]\.(?:mp4|m4v|mov|mkv|webm|mp3|wav|m4a|aac|ogg|opus|flac)\b/, 'assistir_video'],
  [/\btranscr\w+|[\w)-]\.(?:mp3|m4a|aac|ogg|opus)\b|\b(?:audios?|podcast|mensage\w+ de voz)\b.*\b(?:zap|whats\w*|mandou|recebi|gravei|baixei|resum\w*)|\bresum\w*\b.*\b(?:audio|podcast|gravacao)\b/, 'fala_do_video'],
  [/\b(?:convert\w+|comprim\w+|diminu\w+|reduz\w*|compact\w+|encolh\w+|extrai\w*|transform\w+|pass[ae]r?|export\w+|faz|faca|vira\w*)\b.*\b(?:mp4|mp3|m4a|wav|ogg|gif)\b|\b(?:comprim\w+|diminu\w+|reduz\w*|compact\w+|encolh\w+)\b.*\b(?:videos?|audios?|gravac\w+|mkv|mov|webm)\b|\b(?:junt\w+|emend\w+|un[ae]|unir|grud\w+)\b.*\b(?:videos|audios|gravac\w+|mp4|mov|mkv|webm|mp3|wav|m4a)\b|\b(?:videos?|audios?|gravac\w+|mp4|mov|mkv|webm)\b.*\b(?:mais leve|menor|cai?b(?:e|er|a)|\d+ ?(?:mb|megas?)|sem (?:o )?(?:som|audio)|\d{3,4}p)\b/, 'converter_midia'],
  [/\b(?:junt\w+|un[ae]|unir|combin\w+|mescl\w+|separ\w+|divid\w+|extrai\w*|tir[ae]r?|remov\w+|gir[ae]r?|vir[ae]r?|desvir\w+|orden\w+|ordem|invert\w+|numer\w+|comprim\w+|diminu\w+|reduz\w*|compact\w+|encolh\w+|transform\w+|convert\w+|export\w+|pass[ae]r?|coloc\w+|fotos?|imagens)\b.*\bpdfs?\b|\bpdfs?\b.*\b(?:um so|menor|mais leve|pesad\w+|cai?b(?:e|er|a)|paginas?|fotos?|imagens|word|excel|planilha|docx|xlsx|editavel|\d+ ?(?:mb|megas?))\b/, 'mexer_pdf'],
];
/** A ferramenta que faz o que foi pedido, quando a frase deixa claro. As que só leem não contam. */
export const ferramentaDoPedido = (texto: string, abertas: readonly string[]): string | undefined => {
  const n = normalizar(texto);
  return PELO_TIPO.find(([r, quem]) => /^(?:criar|copiar)_/.test(quem) && abertas.includes(quem) && r.test(n))?.[1];
};
/** "Me pergunta antes", "me dá três opções" e "faz um quiz". */
const QUER_ESCOLHER = /\bme (?:pergunt[ae]|perguntar|d[ae]r?|mostr[ae]|entrevist[ae])\b.{0,40}\b(?:antes|opcoes|alternativas|escolher|perguntas)\b|\b(?:faz|faca|fazer)(?: me)? (?:uma?s? )?(?:\w+ )?perguntas?\b|\bme (?:pergunt[ae]|entrevist[ae])\b|\bquiz\b|\bpra eu escolher\b|\bpara eu escolher\b/;
/** Comando do sistema que se pede sem falar em terminal. */
const DO_SISTEMA = /\bcomo administrador\b|\b(?:reinicia|reiniciar|para|parar|inicia|iniciar) o servico\b/;
/** Pergunta que a IA responde sozinha, como "o que é uma quilha?" ou "conta uma piada". */
const PERGUNTA = /^(?:(?:oi|ola|valeu|obrigad[oa]|beleza|entendi|legal|ok|certo|e|mas|entao|ah|nossa)[,!. ]+)*(?:(?:me )?(?:explica|explique|resume|resuma|conta|conte|traduz|traduza|da um exemplo|da outro exemplo)(?: |$)|o que (?:e|eh|sao|significa|quer dizer|foi|voce acha)\b|por ?que\b|quem (?:foi|era|e|inventou|descobriu)\b|qua(?:l|is)\b|quant[oa]s?\b|como (?:se |e que se )?(?:faz|funciona\w*|fala|diz|escreve)\b|isso e\b|faz uma (?:rima|piada)\b)/;
/** Com uma destas, a pergunta pode ser sobre a pessoa, este computador ou algo que muda todo dia. */
const DAQUI = /\b(?:meus?|minhas?|noss[oa]s?|seus?|suas?|eu|mim|aqui|ai|hoje|ontem|amanha|agora|semana|mes|ess[ea]s?|est[ea]s?|aquel[ea]s?|aquilo|pc|computador|maquina|tela|janelas?|abas?|arquivos?|documentos?|planilhas?|textos?|pastas?|downloads?|projetos?|codigo|programas?|apps?|aplicativos?|agentes?|escritorio|lembretes?|tarefas?|compromissos?|agenda|reuni\w+|grav\w+|videos?|audios?|voz|vozes|musicas?|som|volume|cameras?|microfone|memorias?|disco|espaco|lixeira|conversas?|papo|rotinas?|atalhos?|modos?|notas?|listas?|prints?|fotos?|imagens?|backup|plugins?|conectores|conector|ias?|modelos?|bateria|gigas?|ram|cpu|gpu|placa|ip|wifi|rede|monitor(?:es)?|teleprompter|roteiros?|erros?|aulas?|alarmes?|pendentes?|falta\w*|trav\w+|esquent\w+|lent\w+|copi\w+|abert\w+|lig\w+|conectad\w+|cor|bolinha|cust\w+|precos?|contratos?|voce|menoli|limites?|gast\w+|dolar|euro|cotacao|bitcoin|tempo|clima|chuva|previsao|temperatura|horas?|noticias?|site|pagina|internet|legendas?|formas?|canal)\b|https?:|www\.|[\w)-]\.[a-z0-9]{2,4}\b/;

/** Pedido com várias partes. A lista de etapas só vai junto quando pode servir. */
const VARIAS_PARTES = /\b(?:depois|em seguida|por fim|passo a passo|etapas?|para cada|cada (?:um|uma)|todos os|todas as)\b/;
const COMPRIDO = 220;
const DE_AGENTE = /\b(?:cri\w+|faz\w*|fac\w+|mont\w+|nov[oa]|quero|adiciona\w*)\b[^.]{0,30}\bagentes?\b/;

const VAZIAS = new Set('faz faca fazer para pra pro por com sem que qual quais uma uns umas dos das nos nas num numa meu minha meus minhas seu sua seus suas voce ele ela isso isto esse essa este esta aquele aquela aqui ali mais muito bem agora hoje favor pfv mim tem ter ser foi era vai vou quero queria pode poderia consegue como quando onde porque mas tambem depois antes ainda tudo todo toda todos todas'.split(' '));
/** Como as pessoas pedem, no lugar da palavra que está na descrição. */
const TROCAS: Array<[RegExp, string]> = [
  [/\b(?:adi[ae]r?|antecip\w+|remar\w+|empurr\w+|(?:uma|meia|\d+) horas? (?:antes|depois)|(?:mud[ae]r?|pass[ae]r?)\b.*\b(?:reuniao|compromisso|lembrete|consulta|horario|amanha|\d{1,2} ?h)\b)/, 'mudar horario compromisso'],
  [/\b(?:aniversari\w+|combin(?:ei|ou|ado|ados)|promet\w+|ficou de|irm[ao]|amig[ao]|conheco)\b/, 'pessoa ficha aniversario combinado'],
  [/\b(?:histori\w+|contando|narrad[oa])\b.*\bvideos?\b|\bvideos?\b.*\b(?:histori\w+|contando|narrad[oa])\b/, 'narracao podcast criar som'],
  [/\b(?:extratos?|fatura|ofx)\b/, 'caderno numeros categoria'],
  [/\b(?:estud(?:ar|o|ando|ei)|decor(?:ar|o|ei)|revisar a? ?materia|toma a licao|vestibular|enem|concurso|prova de)\b/, 'estudar cartoes baralhos'],
  [/\b(?:focar|focad[oa]|concentrar|concentrad[oa]|pomodoro|sem interrupc\w+|nao me (?:interromp\w+|atrapalh\w+))\b/, 'foco modo avisos'],
  [/\b(?:chov\w+|chuva|frio|calor|graus|temperatura|guarda[- ]chuva|casaco|praia)\b/, 'previsao tempo'],
  [/\b(?:compar\w+|custo[- ]beneficio|vale a pena|mais barat\w+|qual (?:e )?(?:o |a )?melhor)\b/, 'comparar compra preco'],
  [/\b(?:dolar(?:es)?|euros?|libras?|bitcoins?|cambio|reais)\b/, 'cotacao moeda'],
  [/\b(?:musica|som|audio|baix\w+|alt\w+|mudo|muta\w*|calad\w+|quiet\w+)\b/, 'volume mutar microfone'],
  [/\b(?:fala|falar|falando|voz|sotaque)\b/, 'voz velocidade jeito'],
  [/\b(?:print|monitor|olha|olhe|enxerga\w*)\b/, 'tela imagem'],
  [/\b(?:clic\w+|clique|digit\w+|preench\w+|rola|role|naveg\w+|mouse|teclado|maozinha|setinha|curt[ei]|inscrev\w+|coment[ae]|joga pra mim|joga por mim)\b/, 'usar tela mouse teclado clica'],
  [/\b(?:cor|cores|colorid[oa]|azul|azuis|verdes?|rox[oa]s?|lilas|violeta|ambar|amarel[oa]s?|laranja|dourad[oa]s?|vermelh[oa]s?|rosa|branc[oa]s?|pret[oa]s?|clar[oa]|escur[oa]|brilho|cham\w+|nome|modelo|opus|sonnet|haiku|gpt|ouve|ouvir|escuta\w*|janelinha|cantinho|canto|pequeno|grande|windows ligar|junto com o windows|abrir com o windows|libera\w*|aumenta\w*|diminui\w*|config\w*|ajust\w*)\b/, 'ajuste ajustar valor'],
  [/\b(?:esquerda|direita|lado|metade|maximiz\w*|minimiz\w*|restaura\w*|tela cheia|segundo monitor|outro monitor)\b/, 'janela mexer lado'],
  [/\b(?:abre|abrir|abra|inicia|roda|executa|entra no)\b/, 'abrir programa'],
  [/\b(?:le|leia|ler|narra)\b/, 'ler arquivo voz'],
  [/\b(?:pc|computador|maquina|notebook)\b/, 'computador estado medico'],
  [/\b(?:outra ia|gemini|claude|chat ?gpt|gpt|as duas|segunda opiniao|acha disso|diria)\b/, 'segunda opiniao cerebro'],
  [/\b(?:agentes?|escritorio|ada|terminou|esperando)\b/, 'escritorio agente'],
  [/\b(?:jog(?:o|os|ar|ando))\b/, 'modo jogo'],
  [/\b(?:grav(?:a|ar|ando|acao)|video|teleprompter|obs)\b/, 'gravacao video'],
  [/\b(?:fez|criou|criar|salvou|fizemos)\b/, 'criado criados arquivo'],
  [/\b(?:cade|acha|achar|encontra|procura|onde)\b/, 'buscar achar arquivo'],
  [/\b(?:amanha|semana)\b/, 'compromissos dia'],
  [/\b(?:terminei|ja fiz|conclui|feito)\b/, 'concluir tarefa'],
  [/\b(?:google|site|internet|noticia)\b/, 'pesquisar site'],
  [/\b(?:libera\w*|permiss\w*|acesso)\b/, 'pasta alcance acesso clique'],
  [/\b(?:so (?:eu|a mim|obedece)|obedece|minha voz|visita|convidad\w*)\b/, 'convidado voz'],
  [/\b(?:foto|fotos|figura|png|jpg)\b/, 'imagem arquivo'],
  [/\b(?:recort\w+|borr\w+|desfoc\w+|gir[aeo]\w*|espelh\w+|redimension\w+|tarja|seta|flecha|circul[aeo]\w*|grif\w+|contorn\w+|censura (?:o|a|os|as|ess[ae])|preto e branco|(?:cort|edit)\w+ (?:(?:o|a|ess[ae]|meu|minha) )*(?:print|foto|imagem|figura))\b/, 'editar imagem'],
  [/\b(?:lixo|lixeira|limpa\w*|espaco|cheio)\b/, 'faxina lixeira espaco'],
  [/\b(?:travand\w+|lent\w+|pesad\w+|esquenta\w*|temperatura|placa|gpu|cpu|ram|memoria do pc)\b/, 'computador medico estado'],
  [/\b(?:avisa\w*|alarme|desperta\w*|timer|cronometro|lembra de|me lembra)\b/, 'lembrete avisar vigiar'],
  [/\b(?:reuniao|consulta|marca\w*|agenda\w*)\b/, 'compromisso agenda'],
  [/\b(?:traduz\w*|traducao|subtitul\w*|caption\w*|interprete)\b/, 'legenda'],
  [/\b(?:limites?|cota|franquia|plano)\b/, 'limites limite sessao semana'],
  [/\b(?:maos?|webcam|cameras?|gestos?)\b/, 'mao camera'],
  [/\b(?:me ve|me vendo|me olha|me enxerga|olha (?:pra|para) mim|segurando|mostrando|minha (?:cara|roupa|camisa|camiseta|aparencia|mesa)|meu (?:rosto|cabelo|look|quarto|cenario|setup))\b/, 'camera webcam olhar'],
  [/\b(?:reuniao|reunioes|call|chamada|ligacao|aula|palestra|entrevista)\b/, 'reuniao anotar escrito'],
  [/\b(?:tir(?:a|e|ar)|desmarca\w*|remove\w*)\b.*\b(?:reuniao|consulta|compromisso|agenda|lembrete|alarme)\b/, 'cancelar compromisso lembrete'],
  [/\b(?:decidid\w+|combinad\w+|ficou de|falaram|disseram)\b/, 'ler reuniao'],
  [/\b(?:afazer\w*|pendencia\w*|lista de compras|comprar)\b/, 'tarefa'],
  [/\b(?:modo|atalhos?|rotinas?)\b/, 'rotina rodar apagar listar'],
  [/\b(?:jogar fora|joga fora|sujeira|limpeza|geral|ench\w+|ocupa\w*|vazias)\b/, 'faxina espaco apagar'],
  [/\b(?:escrev\w+|redig\w+|salv\w+|anota\w*)\b/, 'criar arquivo anotar'],
  [/\b(?:cancela|para de|nao precisa mais)\b/, 'cancelar parar'],
  [/\b(?:marquei|marcas|errei|erros)\b/, 'marcas gravacao'],
  [/\b(?:inteiro|completo|computador todo|pc todo|qualquer pasta)\b/, 'alcance acesso'],
  [/\b(?:muda|troca|altera|renomeia)\b.*\bnome\b/, 'renomear arquivo'],
  [/\b(?:quando eu (?:disser|falar|pedir|abrir|fechar|ligar|voltar)|toda vez que|todo dia|toda (?:segunda|terca|quarta|quinta|sexta|semana|manha|noite)|sempre que)\b/, 'rotina salvar'],
  [/\b(?:poe|bota|coloca|joga|separa|organiza\w*|arruma\w*|junta)\b.*\b(?:pasta|downloads|arquivos?|fotos|pdfs?)\b/, 'organizar mover pasta arquivos'],
  [/\b(?:duplica\w*|copia\w*|cola\w*)\b/, 'copiar copiados'],
  [/\b(?:engracad\w+|seri[oa]|formal|giria\w*|simpatic\w+|direto|grosseir\w+|educad\w+)\b/, 'jeito ajustar tom'],
  [/\b(?:documento|planilha|pdf|txt|word|html|codigo|script|site novo|pagina nova)\b/, 'arquivo'],
  [/\b(?:baixados|desktop|area de trabalho|documentos)\b/, 'pasta arquivo downloads'],
  [/\b(?:bug|projeto|repositorio|programar|programa um|refator\w*)\b/, 'agente servico'],
  [/\b(?:terminal|powershell|cmd|bash|prompt|linha de comando|npm|npx|pnpm|yarn|node|python|pip|git|commit|docker|winget|build|compil\w*|deploy|script|servidor|testes|bug|repositorio|refator\w*)\b/, 'terminal rodar'],
  [/\b(?:youtube|yt|clipe)\b/, 'video youtube'],
];

/** O começo da palavra basta: "abre", "abrir" e "aberto" querem dizer a mesma coisa aqui. */
const raiz = (p: string): string => (p.length <= 4 ? p.replace(/s$/, '') : p.slice(0, p.length <= 6 ? 4 : 5));
const raizes = (t: string): string[] => normalizar(t).split(/[^a-z0-9]+/).filter((p) => (p.length > 2 || p === 'pc' || p === 'ia') && !VAZIAS.has(p)).map(raiz);

const fichas = new WeakMap<Ferramenta, Map<string, number>>();
/** O peso de cada palavra de uma ferramenta: o nome diz mais que o título, que diz mais que a descrição. */
function ficha(f: Ferramenta): Map<string, number> {
  let m = fichas.get(f);
  if (!m) {
    m = new Map();
    const por = (t: string, peso: number) => { for (const r of raizes(t)) m!.set(r, Math.max(m!.get(r) ?? 0, peso)); };
    por(f.descricao, 1);
    // "{fazer:video}" já está na descrição, e aqui pesaria como se fosse o assunto principal.
    por((f.frases ?? []).join(' ').replace(/\{\w+:\w+\}/g, ' '), 1.5);
    por(f.titulo, 2);
    por(f.nome, 3);
    fichas.set(f, m);
  }
  return m;
}

const inteiras = (t: string): string[] => normalizar(t).split(/[^a-z0-9]+/).filter((p) => p.length > 3 && !VAZIAS.has(p)).map((p) => p.replace(/s$/, ''));
/** As palavras inteiras dos nomes, títulos e frases de exemplo: quem diz uma delas pode estar falando de uma ação. */
const doMenoli = new WeakMap<Ferramenta, string[]>();
const palavrasDe = (f: Ferramenta): string[] => { let p = doMenoli.get(f); if (!p) doMenoli.set(f, (p = inteiras(`${f.nome} ${f.titulo} ${(f.frases ?? []).join(' ')}`))); return p; };
/** Pergunta de conhecimento geral. Na dúvida, não é: as ações entram, e só a resposta demora mais. */
function respondeSozinha(pedido: string, todas: Ferramenta[]): boolean {
  if (!PERGUNTA.test(pedido) || DAQUI.test(pedido)) return false;
  const ditas = new Set(inteiras(pedido.replace(PERGUNTA, ' ')));
  return !todas.some((f) => palavrasDe(f).some((p) => ditas.has(p)));
}

const tamanhos = new WeakMap<object, number>();
const tamanho = (f: DescricaoFerramenta): number => {
  let n = tamanhos.get(f);
  if (n === undefined) tamanhos.set(f, (n = JSON.stringify({ n: f.nome, d: f.descricao, p: f.parametros }).length));
  return n;
};

/** As ferramentas de um pedido e as que ficaram guardadas. `abertas` é a lista do pedido anterior da mesma conversa; `usadas`, as que a IA chamou, da mais nova para a mais antiga; `citadas`, um texto que manda usar alguma pelo nome. */
export function escolherFerramentas(todas: Ferramenta[], p: { texto: string; antes?: string; abertas?: readonly string[]; usadas?: readonly string[]; citadas?: string; local?: boolean }): { abertas: Ferramenta[]; guardadas: Ferramenta[] } {
  if (todas.reduce((s, f) => s + tamanho(f), 0) <= LISTA_CURTA) return { abertas: todas, guardadas: [] };
  const quantas = new Map<string, number>();
  for (const f of todas) for (const r of ficha(f).keys()) quantas.set(r, (quantas.get(r) ?? 0) + 1);
  const busca = new Map<string, number>();
  const por = (t: string, peso: number) => { for (const r of new Set(raizes(t))) busca.set(r, Math.max(busca.get(r) ?? 0, peso)); };
  // Em um texto colado, o pedido costuma estar no começo ou no fim.
  const inteiro = normalizar(p.texto);
  const pedido = inteiro.length > 2000 ? `${inteiro.slice(0, 1200)} ${inteiro.slice(-800)}` : inteiro;
  por(p.antes?.slice(-600) ?? '', 0.35);
  for (const [de, para] of TROCAS) if (de.test(pedido)) por(para, 0.7);
  por(pedido, 1);
  const nota = (f: Ferramenta): number => {
    let n = 0;
    for (const [r, peso] of ficha(f)) if (busca.has(r)) n += peso * busca.get(r)! * Math.log(1 + todas.length / quantas.get(r)!);
    return n;
  };
  const porNome = new Map(todas.map((f) => [f.nome, f]));
  const notas = todas.map((f) => ({ f, nota: nota(f) })).filter((x) => x.nota > 0).sort((a, b) => b.nota - a.nota);
  // "Coloca mais um gasto", logo depois de falar do gastos.csv: o arquivo ficou no pedido anterior.
  const segue = MUDAR_ALGO.test(pedido) && TEM_ARQUIVO.test(normalizar(p.antes ?? '')) ? ['editar_arquivo ler_arquivo'] : [];
  const cita = [p.citadas ?? '', ...segue, ...PELO_TIPO.flatMap(([r, quem]) => (r.test(pedido) ? [quem] : [])), ...(EH_CODIGO.some((r) => r.test(pedido)) ? CODIGO : DO_SISTEMA.test(pedido) ? ['rodar_comando'] : []), ...(DE_AGENTE.test(pedido) ? ['criar_agente'] : []),
    // Em modelo local, mudar a lista no meio da conversa faz ele reler tudo.
    ...(EH_CODIGO.some((r) => r.test(pedido)) || pedido.length > COMPRIDO || (!p.local && VARIAS_PARTES.test(pedido)) ? [MARCAR_ETAPAS, ...(p.local ? [] : [PERGUNTAR])] : []), ...(QUER_ESCOLHER.test(pedido) ? [PERGUNTAR] : [])].join(' ');
  const citadas = [...(cita.trim() ? todas.filter((f) => new RegExp(`\\b${f.nome}\\b`).test(cita)) : []), ...doConectorCitado(pedido, todas, nota, p.local ? 5 : 8)];
  const separar = (vai: Set<Ferramenta>) => ({ abertas: [...vai], guardadas: todas.filter((f) => !vai.has(f)) });
  const pelosNomes = (nomes: readonly string[]) => nomes.flatMap((n) => porNome.get(n) ?? []);
  const comPares = (vai: Set<Ferramenta>) => { for (const f of [...vai]) for (const [quem, leva] of JUNTO) if (quem.test(f.nome)) for (const x of pelosNomes(leva)) vai.add(x); return vai; };

  // A IA reaproveita o que já leu enquanto o começo do pedido é igual. Então a conversa segue com a mesma lista, e o que falta entra no fim, de uma vez.
  if (p.abertas?.length) {
    // Com muitos conectores a conta de cada palavra sobe, e uma só, perdida na descrição de duas ferramentas, não pode bastar.
    const umaPalavra = Math.log(1 + todas.length / 2) + 0.01;
    const forte = (minimo: number) => (x: { nota: number }): boolean => x.nota >= Math.max(NOTA_MINIMA, umaPalavra, notas[0]!.nota * minimo);
    // Se as duas que mais combinam já estão abertas, a lista fica como está: mudar uma só já faz muito modelo local reler tudo.
    const falta = !respondeSozinha(pedido, todas) && notas.slice(0, 2).some((x) => forte(0.7)(x) && !p.abertas!.includes(x.f.nome));
    // Perto do limite, entram só as que mais combinam: ainda é bem melhor do que recomeçar.
    for (const quantasFortes of falta ? [FORTES, 4, 2] : [0]) {
      const vai = new Set(pelosNomes(p.abertas));
      // Quem só combina um pouco enche a lista à toa, e ela recomeça antes da hora. Em modelo local isso custa mais.
      const fortes = notas.slice(0, quantasFortes).filter(forte(p.local ? 0.45 : 0.4)).map((x) => x.f);
      for (const f of comPares(new Set([...fortes, ...citadas]))) vai.add(f);
      if ([...vai].reduce((s, f) => s + tamanho(f), 0) <= (p.local ? CRESCE_LOCAL : CRESCE)) return separar(vai);
    }
  }

  const vai = new Set([...pelosNomes(SEMPRE), ...pelosNomes(p.usadas?.slice(0, 8) ?? []), ...citadas]);
  let sobra = p.local ? CABE_LOCAL : CABE;
  let n = 0;
  for (const { f } of notas) {
    if (n >= (p.local ? MAX_LOCAL : MAX_ESCOLHIDAS) || sobra <= 0) break;
    if (vai.has(f)) continue;
    vai.add(f);
    n++;
    sobra -= tamanho(f);
  }
  return separar(comPares(vai));
}

/** "Usa o Notion e acha a página": quem diz o nome do conector quer as ações dele, e elas costumam estar em inglês, longe das palavras do pedido. */
function doConectorCitado(pedido: string, todas: Ferramenta[], nota: (f: Ferramenta) => number, limite: number): Ferramenta[] {
  const nomes = new Map(todas.flatMap((f) => (f.conector ? [[f.conector.id, ` ${normalizar(f.conector.nome).replace(/[^a-z0-9]+/g, ' ').trim()} `] as const] : [])));
  const limpo = ` ${pedido.replace(/[^a-z0-9]+/g, ' ')} `;
  return [...nomes].filter(([, n]) => n.length > 4 && limpo.includes(n)).slice(0, 2)
    .flatMap(([id]) => todas.filter((f) => f.conector?.id === id).map((f) => ({ f, n: nota(f) })).sort((a, b) => b.n - a.n).slice(0, limite).map((x) => x.f));
}

const GRUPOS: Record<Ferramenta['grupo'], string> = { dia: 'dia e rotinas', arquivos: 'arquivos e mídia', pc: 'PC e internet', tela: 'tela', ajustes: 'ajustes', terminal: 'terminal', memoria: 'memória e habilidades', agentes: 'agentes e outras IAs', plugins: 'plugins', conectores: 'conectores' };

/** Até aqui, as ações dos conectores vão pelo nome. Mais que isso pesaria em todo pedido, então vai um resumo e a IA busca por palavras. */
const NOMES_DE_CONECTOR = 5000;
const inteira = (f: Ferramenta): string => `${f.nome} (${f.titulo.slice(0, 60)})`;
function listarConectores(fs: Ferramenta[]): string {
  const nomes = fs.map(inteira).join(', ');
  if (nomes.length <= NOMES_DE_CONECTOR) return nomes;
  const quantas = new Map<string, { nome: string; n: number }>();
  for (const f of fs) { const c = f.conector ?? { id: f.nome, nome: f.titulo }; quantas.set(c.id, { nome: c.nome, n: (quantas.get(c.id)?.n ?? 0) + 1 }); }
  return `${[...quantas].map(([id, c]) => `mcp_${id}_* (${c.nome}, ${c.n} ações)`).join(', ')}. Nos que terminam em *, peça com o começo e o que quer fazer em inglês, como "mcp_${[...quantas.keys()][0]} create issue"`;
}

/** A ferramenta que abre as outras. A descrição tem o nome de todas, abertas ou não, para não mudar no meio da conversa. */
export function pegarFerramentas(todas: Ferramenta[]): DescricaoFerramenta {
  const lista = (Object.keys(GRUPOS) as Array<Ferramenta['grupo']>).flatMap((g) => {
    const fs = todas.filter((f) => f.grupo === g && !SEMPRE.includes(f.nome));
    return fs.length ? [`${GRUPOS[g]}: ${g === 'conectores' ? listarConectores(fs) : fs.map((f) => (g === 'plugins' ? inteira(f) : f.nome)).join(', ')}`] : [];
  });
  return {
    nome: PEGAR,
    descricao: `Abre mais ferramentas suas. Só as que combinam com a conversa já vêm abertas, e estas também são suas: ${lista.join('; ')}. Se precisar de uma que não está aberta, abra pelo nome e use em seguida. Nunca diga que não consegue fazer algo que está nesta lista.`,
    parametros: { type: 'object', properties: { nomes: { type: 'string', description: 'Um ou mais nomes da lista, separados por vírgula', maxLength: 400 } }, required: ['nomes'], additionalProperties: false },
  };
}

/** Quais a IA pediu. Aceita texto ou lista, porque cada modelo escreve de um jeito. */
export function pedidas(args: unknown, todas: Ferramenta[]): Ferramenta[] {
  const cru = (args && typeof args === 'object' ? Object.values(args).flat().join(',') : String(args ?? '')).toLowerCase().slice(0, 2000);
  const nomes = new Set(cru.split(/[^a-z0-9_]+/));
  return [...new Set([...todas.filter((f) => nomes.has(f.nome)), ...cru.split(/[,;\n]+/).flatMap((parte) => noConector(parte, todas))])].slice(0, 12);
}

/** "mcp_github create issue": o começo diz o conector, e o resto, o que ela quer fazer. */
function noConector(parte: string, todas: Ferramenta[]): Ferramenta[] {
  const comeco = /\bmcp_[a-z0-9_]+/.exec(parte)?.[0];
  if (!comeco || todas.some((f) => f.nome === comeco)) return [];
  const ids = [...new Set(todas.flatMap((f) => f.conector?.id ?? []))].filter((id) => `${comeco}_`.startsWith(`mcp_${id}_`));
  const id = ids.sort((a, b) => b.length - a.length)[0];
  if (!id) return [];
  const dele = todas.filter((f) => f.conector?.id === id);
  const palavras = new Set(raizes(parte.replace(`mcp_${id}`, ' ').replace(/_/g, ' ')));
  const notas = dele.map((f) => ({ f, nota: [...ficha(f)].reduce((s, [r, peso]) => s + (palavras.has(r) ? peso : 0), 0) })).filter((x) => x.nota > 0).sort((a, b) => b.nota - a.nota);
  return (notas.length ? notas.map((x) => x.f) : dele).slice(0, 8);
}
