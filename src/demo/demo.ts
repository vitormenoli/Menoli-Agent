import { lerRespostaDada } from '../../nucleo/perguntas';
import { parteDaPesquisa } from '../../nucleo/aFundo';
import { conferirImagens } from '../../nucleo/anexos';
import { Assistente } from '../../nucleo/assistente';
import { juntarConfig } from '../../nucleo/config';
import { idDoConector, resumir } from '../../nucleo/conectores/ligacao';
import { Deposito } from '../../nucleo/deposito';
import { esquema } from '../../nucleo/esquema';
import { ferramentasDoCriador } from '../../nucleo/criador';
import { ferramentasDeAjuste } from '../../nucleo/ferramentas/ajustes';
import { ferramentasDoDia } from '../../nucleo/ferramentas/dia';
import { ferramentasDeDiario } from '../../nucleo/ferramentas/diario';
import { ferramentaDeOpiniao } from '../../nucleo/ferramentas/opinioes';
import { ferramentasDeVersao } from '../../nucleo/ferramentas/versao';
import { SISTEMA_DA_COMPARACAO } from '../../nucleo/opinioes';
import { Diario } from '../../nucleo/diario';
import { SEM_CELULAR, type EstadoCelular } from '../../nucleo/celular';
import { SEM_ELO, type EstadoElo } from '../../nucleo/elo';
import { aplicarCopia, falarContagem, lerCopia, montarCopia, type ModoDeVolta } from '../../nucleo/copia';
import { ferramentasDeCopia, quandoFoi, type CofreDeCopias, type ResumoCopia } from '../../nucleo/ferramentas/copias';
import { Conversas, PrateleiraNaMemoria } from '../../nucleo/conversas';
import { ferramentasDeConversas } from '../../nucleo/ferramentas/conversas';
import { ferramentasDeMemoria } from '../../nucleo/ferramentas/memoria';
import type { GuiaDaPasta } from '../../nucleo/projetos';
import { mexerNasConversas } from '../../nucleo/telaDeConversas';
import { ferramentasDosProjetos, mexerNosProjetos } from '../../nucleo/ferramentas/projetos';
import { ferramentasDeAcesso } from '../../nucleo/ferramentas/acessos';
import { ferramentasDeForma } from '../../nucleo/ferramentas/formas';
import { SEM_DITADO } from '../../nucleo/ditado';
import { ModoJogo } from '../../nucleo/jogo';
import { ferramentasDeJogo } from '../../nucleo/ferramentas/jogo';
import { GRAVADOR_PARADO } from '../../nucleo/captura';
import { ferramentasDeGravacao } from '../../nucleo/ferramentas/gravacao';
import { ferramentasDeRotinas } from '../../nucleo/ferramentas/rotinas';
import { lerEscritorio, VigiaDoEscritorio } from '../../nucleo/escritorio';
import { ferramentasDoEscritorio } from '../../nucleo/ferramentas/escritorio';
import { Agentes } from '../../nucleo/agentes';
import { ferramentasDosAgentes, mexerNosAgentes } from '../../nucleo/ferramentas/agentes';
import { Andamento, mexerNoQuadro, quadro } from '../../nucleo/andamento';
import { CuidarDosObjetivos } from '../../nucleo/cuidarDosObjetivos';
import { ferramentaDeAcompanhar } from '../../nucleo/ferramentas/acompanhar';
import { ferramentasDeObjetivos } from '../../nucleo/ferramentas/objetivos';
import { ehDeObjetivo, objetivosParaTela } from '../../nucleo/objetivos';
import { CuidarDaRonda } from '../../nucleo/cuidarDaRonda';
import { ferramentasDaRonda } from '../../nucleo/ferramentas/ronda';
import { ferramentaDaLive } from '../../nucleo/ferramentas/live';
import { liveDaDemo } from './live';
import { ferramentasDePaineis } from '../../nucleo/ferramentas/paineis';
import { DA_JANELA, ExtratoNaMao } from '../../nucleo/extrato';
import { abrirPainel, paineisNaTela } from '../../nucleo/paineis';
import { AJUDANTE_DOS_PAINEIS, CuidarDosPaineis } from '../../nucleo/cuidarDosPaineis';
import { CuidarDoFoco, focoParaTela } from '../../nucleo/foco';
import { ferramentasDeFoco } from '../../nucleo/ferramentas/foco';
import { AJUDANTE_DA_RONDA } from '../../nucleo/ronda';
import { ferramentasDePessoas, mexerNasPessoas } from '../../nucleo/ferramentas/pessoas';
import { ferramentasDeCartoes } from '../../nucleo/ferramentas/cartoes';
import { MesaDeEstudo } from '../../nucleo/estudo';
import { ferramentasDasRegras, mexerNasRegras, regrasNaTela } from '../../nucleo/ferramentas/regras';
import { AJUDANTE_DA_LISTA, COMO_ADIANTAR } from '../../nucleo/adiantar';
import { CuidarDaLista } from '../../nucleo/cuidarDaLista';
import { chegou, estaFora, foraParaTela } from '../../nucleo/fora';
import { avisoDeFora, ferramentaDeAdiantar, ferramentaDoQueAconteceu } from '../../nucleo/ferramentas/fora';
import { ferramentaDoSozinho } from '../../nucleo/ferramentas/sozinho';
import { comEspera, esperaDe } from '../../nucleo/sozinho';
import { ferramentaDeEtapas } from '../../nucleo/ferramentas/etapas';
import { ferramentaDePerguntas } from '../../nucleo/ferramentas/perguntas';
import { ferramentasDeHabilidades, mexerNasHabilidades } from '../../nucleo/ferramentas/habilidades';
import { paraTela } from '../../nucleo/habilidades';
import { ferramentasDeAprender } from '../../nucleo/ferramentas/aprender';
import { Aprendiz } from '../../nucleo/aprender';
import { ferramentasDeLegenda } from '../../nucleo/ferramentas/legenda';
import { Interprete } from '../../nucleo/interprete';
import { Legenda } from '../../nucleo/legenda';
import { ferramentasDaMao } from '../../nucleo/ferramentas/mao';
import { ferramentasDeLimites } from '../../nucleo/ferramentas/limites';
import { ContaDasIas } from '../../nucleo/gastoComIa';
import type { Limite } from '../../nucleo/limites';
import { Mao } from '../../nucleo/mao';
import { ferramentasDeReuniao } from '../../nucleo/ferramentas/reuniao';
import { acharReuniao, destinoDaTarefa, lerNomeDeReuniao, Reuniao, resumirReuniao, type Canal } from '../../nucleo/reuniao';
import { ferramentasDeJanelas, type Janela } from '../../nucleo/ferramentas/janelas';
import { ferramentasDeVigia, Vigia } from '../../nucleo/ferramentas/vigia';
import { ferramentasDoMedico } from '../../nucleo/ferramentas/medico';
import { ferramentasDaInternet } from '../../nucleo/ferramentas/internet';
import { ferramentasDoPc } from '../../nucleo/ferramentas/pc';
import { ErroFerramenta, Registro } from '../../nucleo/ferramentas/registro';
import { resumirMemoria } from '../../nucleo/lembrancas';
import type { DoCliente, Retrato } from '../../nucleo/protocolo';
import { CATALOGO, provedorPorId } from '../../nucleo/provedores/catalogo';
import type { Passo, PedidoPasso, Provedor } from '../../nucleo/provedores/tipos';
import { diaLocal } from '../../nucleo/rotinas';
import { normalizar } from '../../nucleo/texto';
import type { EstadoPc, Servico } from '../../nucleo/tipos';
import { definirEnvio } from '../estado';
import { entregar } from '../ligacao';

const esperar = (ms: number, sinal?: AbortSignal) => new Promise<void>((ok, falha) => {
  const t = setTimeout(ok, ms);
  sinal?.addEventListener('abort', () => { clearTimeout(t); falha(new Error('cancelado')); });
});

/** Respostas prontas. Não é uma IA: é o que dá para mostrar em uma página sem servidor. */
const FALAS: Array<[RegExp, string]> = [
  [/\b(?:oi|ola|e ai|bom dia|boa tarde|boa noite)\b/, 'Oi! Tudo certo por aqui. Esta é a demonstração, então meu cérebro é simulado. Mas tarefas, lembretes, agenda e permissões funcionam de verdade nesta aba.'],
  [/\b(?:diagrama|fluxograma|mapa mental|organograma)\b/, 'O caminho de um pedido, do que você fala até a resposta.\n\n```mermaid\nflowchart TD\n  A["Você fala ou escreve"] --> B{"Dá para fazer sem IA?"}\n  B -->|Sim| C["Faço na hora"]\n  B -->|Não| D["Pergunto para a IA que você escolheu"]\n  D --> E{"Precisa da sua permissão?"}\n  E -->|Sim| F["Mostro um cartão e espero"]\n  E -->|Não| G["Faço"]\n  F --> G\n```\n\nEste é um exemplo pronto. No seu PC, eu desenho o que você pedir.'],
  [/\berro\b/, 'Exemplo de como eu explico um erro: "Cannot find module \'vite\'" quer dizer que o projeto procura uma peça que não está na pasta.\n\nQuase sempre é porque as dependências ainda não foram instaladas.\n\nAbra o terminal na pasta do projeto e cole:\n\n```\nnpm install\n```\n\nAqui na demonstração eu não vejo a sua tela. No seu PC, eu pergunto antes de olhar.'],
  [/\bpiada\b/, 'Por que o programador confunde Natal com Halloween? Porque outubro 31 é igual a dezembro 25. Em octal e decimal, claro.'],
  [/\b(?:quem e voce|seu nome|se apresenta)\b/, 'Eu sou o Menoli, um assistente que roda no seu PC. Você escolhe meu nome, minha cor e qual IA pensa por mim: na nuvem, em um roteador ou local, com o Ollama.'],
  [/\b(?:segur|privac|dados)\w*/, 'Eu fico só no seu computador. Suas chaves não vão para o navegador, e tudo que é sensível pede a sua confirmação antes.'],
  [/\b(?:instala|baixa|como uso|comecar)\w*/, 'É rápido: clone o repositório do GitHub, rode npm install e depois npm start. O assistente de primeira vez cuida do resto.'],
];

/** Um desenho como uma IA escreveria, para dar para ver na demonstração. */
const DRAGAO = `esfera 0 -0.2 0 1.1 1.4 1 #3fbf6b
esfera 0 -0.25 0.28 0.75 1.05 0.6 #ffd27a
linha 0 0.35 0.1 0 0.95 0.35 0.42 #3fbf6b
esfera 0 1.1 0.45 0.72 0.6 0.75 #3fbf6b
esfera 0 0.98 0.85 0.48 0.34 0.5 #3fbf6b
esfera -0.2 1.25 0.75 0.17 0.2 0.12 #ffe14d brilho espelho
cone -0.22 1.5 0.25 0.16 0.5 0.16 -25 0 14 #fff1cf espelho
linha -0.35 0.35 -0.2 -1.25 1.25 -0.45 0.09 #3fbf6b espelho
linha -1.25 1.25 -0.45 -1.95 0.55 -0.5 0.07 #3fbf6b espelho
linha -1.25 1.25 -0.45 -1.3 0.1 -0.45 0.06 #3fbf6b espelho
caixa -0.95 0.6 -0.42 0.75 0.75 0.04 0 0 38 #ff7a4d espelho
esfera -0.38 -0.95 0.25 0.42 0.3 0.62 #3fbf6b espelho
esfera -0.52 -0.1 0.42 0.2 0.45 0.24 0 0 -24 #3fbf6b espelho
linha 0 -0.7 -0.4 0.85 -1 -0.6 0.3 #3fbf6b
linha 0.85 -1 -0.6 1.5 -0.7 -0.5 0.18 #3fbf6b
cone 1.62 -0.55 -0.48 0.34 0.42 0.1 0 0 -40 #ff7a4d
cone 0 0.75 -0.2 0.1 0.3 0.22 -40 0 0 #ff7a4d
cone 0 0.35 -0.5 0.12 0.36 0.26 -70 0 0 #ff7a4d`;

/** Segunda opinião de mentira, sem nome de IA nenhuma: ninguém de verdade disse isto. */
const OPINIOES = {
  placa: ['Eu só trocaria se o que você mais usa está travando. Se o limite for o processador, a placa nova não muda nada, então olhe primeiro qual dos dois chega a 100%.', 'Depende do uso. Para editar vídeo ou rodar IA no PC, a memória da placa faz diferença todo dia e vale trocar. Só para jogar em Full HD, dá para esperar mais um ano.', 'As duas concordam que só para jogar dá para esperar. [1] e [2] olham para lados diferentes: uma manda ver antes quem está no limite, a outra decide pelo uso. Eu faria as duas coisas nessa ordem, porque conferir o limite é de graça.'],
  outra: ['Exemplo da primeira resposta. No seu PC, aqui aparece o que a sua IA principal respondeu.', 'Exemplo da segunda resposta. No seu PC, aqui aparece o que a outra IA respondeu, sem ter visto a primeira.', 'Na demonstração as respostas são prontas. No seu PC, aqui eu digo em que [1] e [2] concordam, em que discordam e com qual eu ficaria.'],
};

/** Uma pesquisa de mentira, para mostrar como o relatório fica. */
const PESQUISA = {
  plano: 'O que é e para que serve? | o que é\nQuanto custa e onde achar? | preço\nO que dizem quem já usa? | opiniões',
  notas: '- Exemplo de fato anotado',
  lacunas: 'NADA',
  relatorio: '# Exemplo de relatório\n\nIsto é a demonstração, então nada foi pesquisado de verdade. No seu PC, aqui vem a resposta para o que você perguntou, em poucas frases [1].\n\n## Como funciona\n\n- Eu divido o assunto em perguntas e leio várias páginas para cada uma [1][2]\n- Cada fato sai com o número da fonte, e o número abre a página [2]\n- Se as páginas discordam, eu conto [3]\n\n## Um exemplo de comparação\n\n| Opção | Preço | Para quem |\n|---|---|---|\n| A | R$ 100 [2] | Quem está começando |\n| B | R$ 250 [2] | Quem usa todo dia |',
};

/** Um pedido com várias partes, para mostrar a lista de etapas. */
const ETAPAS_DO_VIDEO = ['Escolher o tema e anotar', 'Criar as tarefas da gravação', 'Conferir o que ficou na lista'];
const ate = (n: number): string => ETAPAS_DO_VIDEO.map((t, i) => `${i < n ? '[x]' : i === n ? '[>]' : '[ ]'} ${t}`).join('\n');
const PLANO_DO_VIDEO: Array<Array<[string, Record<string, unknown>]>> = [
  [['marcar_etapas', { etapas: ate(0) }]],
  [['anotar', { texto: 'Tema do vídeo: um assistente que faz o trabalho comigo' }], ['marcar_etapas', { etapas: ate(1) }]],
  [['criar_tarefa', { texto: 'Gravar a abertura' }], ['criar_tarefa', { texto: 'Gravar a parte da tela' }], ['marcar_etapas', { etapas: ate(2) }]],
  [['listar_tarefas', {}], ['marcar_etapas', { etapas: ate(3) }]],
];

class CerebroSimulado implements Provedor {
  readonly id = 'demo';
  constructor(private readonly segundo = false) {}
  listarModelos = async () => ['cerebro-simulado'];
  async passo(p: PedidoPasso): Promise<Passo> {
    const ultima = p.mensagens.at(-1);
    const pergunta = ultima?.papel === 'usuario' ? normalizar(ultima.texto) : '';
    await esperar(1100, p.sinal);
    const parte = parteDaPesquisa(p.sistema);
    if (parte) return { texto: parte === 'notas' && ultima?.papel === 'usuario' ? (ultima.texto.match(/\[\d+\](?=:)/g) ?? []).map((n) => `${PESQUISA.notas} ${n}`).join('\n') : PESQUISA[parte], chamadas: [] };
    if (p.sistema.includes(COMO_ADIANTAR.split('\n')[0]!)) { await esperar(2500, p.sinal); return { texto: ADIANTADO, chamadas: [] }; }
    if (!p.ferramentas.length) return { texto: OPINIOES[/\bplacas?\b/.test(pergunta) ? 'placa' : 'outra'][p.sistema === SISTEMA_DA_COMPARACAO ? 2 : this.segundo ? 1 : 0]!, chamadas: [] };
    if (ultima?.papel === 'usuario' && ultima.imagens?.length) { const t = 'Recebi! Aqui na demonstração eu não tenho uma IA para ver de verdade. No seu PC, eu te conto o que tem na imagem ou no vídeo.'; p.aoTexto(t); return { texto: t, chamadas: [] }; }
    const pedido = p.mensagens.findLastIndex((m) => m.papel === 'usuario');
    const falado = p.mensagens[pedido];
    if (falado?.papel === 'usuario' && /\bplanej\w+\b.*\bvideo\b/.test(normalizar(falado.texto))) {
      const passo = PLANO_DO_VIDEO[p.mensagens.slice(pedido).filter((m) => m.papel === 'ferramentas').length];
      if (passo) return { texto: '', chamadas: passo.map(([nome, args]) => ({ id: crypto.randomUUID(), nome, args })) };
      const pronto = 'O vídeo está planejado: anotei o tema e pus duas gravações nas suas tarefas.';
      p.aoTexto(pronto);
      return { texto: pronto, chamadas: [] };
    }
    if (/\bdragao\b/.test(pergunta)) return { texto: '', chamadas: [{ id: crypto.randomUUID(), nome: 'se_desenhar', args: { nome: 'Dragão', pecas: DRAGAO } }] };
    if (ultima?.papel === 'ferramentas') { p.aoTexto('Pronto, virei um dragão. Fui eu que me desenhei.'); return { texto: 'Pronto, virei um dragão. Fui eu que me desenhei.', chamadas: [] }; }
    const texto = FALAS.find(([r]) => r.test(pergunta))?.[1] ?? 'Aqui na demonstração eu não tenho uma IA de verdade para responder isso. No seu PC, com uma IA ligada, eu converso sobre qualquer assunto. Tente "me lembra de gravar daqui a 1 minuto" ou "resumo do meu dia".';
    for (const palavra of texto.split(/(?<= )/)) { await esperar(38, p.sinal); p.aoTexto(palavra); }
    return { texto, chamadas: [] };
  }
}

const TRIPE = 'Três que cabem em R$ 200, com preços de exemplo:\n\n| Tripé | Altura | Peso | Preço |\n|---|---|---|---|\n| Alumínio básico | 1,35 m | 900 g | R$ 89 |\n| Com bolha e suporte de celular | 1,60 m | 1,3 kg | R$ 139 |\n| De mesa, flexível | 30 cm | 350 g | R$ 59 |\n\nPara gravar em pé, o **de 1,60 m** é o único que chega na altura do rosto.\n\nFalta você: escolher e comprar.';
const ADIANTADO = 'Aqui na demonstração eu não pesquiso de verdade. No seu PC, este espaço traz a parte pronta: o texto escrito, a comparação com preços e endereços, ou o passo a passo.\n\nFalta você: ler, mudar o que quiser e concluir.';

export function ligarDemo(): void {
  const agora = new Date();
  const em = (h: number, m = 0, dias = 0) => new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dias, h, m).toISOString();
  const deposito = new Deposito();
  const mesa = new MesaDeEstudo(deposito);
  const naMao = new ExtratoNaMao();
  deposito.mudar((d) => {
    d.config = juntarConfig(d.config, { cerebro: 'ollama', opiniao: 'gemini', primeiraVez: false, voz: { falar: 'desligado' }, trabalhador: { pastas: ['~/projetos/site'] } });
    d.tarefas = ['Gravar o vídeo da semana', 'Revisar o roteiro', 'Responder os comentários', 'Escolher um tripé de até R$ 200'].map((texto, i) => ({ id: `t${i}`, texto, feita: i === 1, criadaEm: agora.toISOString() }));
    d.tarefas[3]!.adianto = { estado: 'pronto', em: new Date(+agora - 2 * 3_600_000).toISOString(), texto: TRIPE, deFora: true };
    // A página abre como se a pessoa tivesse acabado de voltar.
    d.presenca = { vista: agora.toISOString(), desde: new Date(+agora - 9 * 3_600_000).toISOString(), ate: agora.toISOString() };
    d.compromissos = [{ id: 'c1', titulo: 'Reunião com a equipe', inicio: new Date(+agora + 95 * 60_000).toISOString() }, { id: 'c2', titulo: 'Dentista', inicio: em(9, 30, 1) }];
    d.lembretes = [{ id: 'l1', texto: 'Beber água', quando: new Date(+agora + 25 * 60_000).toISOString(), avisado: false }];
    const daqui = (n: number) => diaLocal(new Date(+agora + n * 86_400_000));
    d.objetivos = [{
      id: 'obj-curso', titulo: 'Lançar o curso de edição', pedido: 'quero lançar meu curso de edição até o fim do mês que vem', ate: daqui(40), estado: 'andando', quando: { hora: '09:00', dias: [1, 2, 3, 4, 5] }, criadoEm: new Date(+agora - 3 * 86_400_000).toISOString(),
      passos: [
        { id: 'passo-1', texto: 'Comparar quanto cobram cursos parecidos', de: 'menoli', situacao: 'feito', nota: 'De R$ 89 a R$ 249. A maioria tem de 20 a 30 aulas.' },
        { id: 'passo-2', texto: 'Escrever a lista de aulas', de: 'menoli', situacao: 'esperando', nota: 'Fiz uma com 24 aulas, em Documentos. Diga o que tirar.' },
        { id: 'passo-3', texto: 'Gravar a primeira aula', de: 'pessoa', situacao: 'aberto' },
        { id: 'passo-4', texto: 'Escrever a página de venda', de: 'menoli', situacao: 'aberto' },
      ],
      diario: [{ quando: new Date(+agora - 2 * 86_400_000).toISOString(), por: 'menoli', texto: 'Comparei 9 cursos de edição. Os mais vendidos custam **de R$ 89 a R$ 249** e mostram a primeira aula de graça.' }, { quando: new Date(+agora - 86_400_000).toISOString(), por: 'pessoa', texto: 'Quero aulas curtas, de até 10 minutos' }],
    }];
    d.ronda = {
      ...d.ronda, ligada: true, olhar: ['E-mails esperando a minha resposta', 'Inscrição em eventos de edição'],
      voltas: [
        { id: 'volta-2', quando: new Date(+agora - 70 * 60_000).toISOString(), olhou: 'Agenda, tarefas, lembretes e objetivos. Também consultei: Gmail: procurar e-mails, Pesquisar na web.', achados: [
          { id: 'achado-1', assunto: 'A gráfica espera sua resposta', texto: 'O orçamento dos 200 adesivos vale até as 18h de hoje: R$ 180, com entrega na quinta.', importa: 'agora', proposta: 'Escrever a resposta' },
          { id: 'achado-2', assunto: 'Duas coisas no mesmo horário', texto: 'A aula de inglês de amanhã ficou às 9h30, junto com o dentista.', importa: 'hoje', proposta: 'Sugerir outro horário' },
        ] },
        { id: 'volta-1', quando: new Date(+agora - 6 * 3_600_000).toISOString(), olhou: 'Agenda, tarefas, lembretes e objetivos. Também consultei: Gmail: procurar e-mails.', achados: [] },
      ],
    };
    const dia = (atras: number): string => diaLocal(new Date(+agora - atras * 86_400_000)), g = (atras: number, valor: number, oQue: string, grupo: string) => ({ id: `g-${atras}-${valor}`, dia: dia(atras), valor, oQue, grupo });
    const cartao = (i: number, frente: string, verso: string, visto?: { s: number; d: number; ha: number; volta: number; erros?: number }) => ({ id: `cartao-${i}`, frente, verso, de: undefined as string | undefined, quando: daqui(visto ? visto.volta : 0), vezes: visto ? 3 : 0, erros: visto?.erros ?? 0, ...(visto ? { s: visto.s, d: visto.d, ultima: daqui(-visto.ha), primeira: daqui(-visto.ha - 9) } : {}) });
    d.baralhos = [{
      id: 'baralho-foto', nome: 'Fotografia', criadoEm: daqui(-12), fonte: 'aula de luz.pdf', prova: daqui(18),
      cartoes: [
        { ...cartao(1, 'O que a abertura do diafragma controla?', 'A quantidade de luz que entra e a profundidade de campo.', { s: 6, d: 5, ha: 6, volta: 0 }), de: 'A abertura regula quanta luz entra e o quanto do fundo fica nítido.' },
        { ...cartao(2, 'Por que f/1.8 deixa o fundo mais borrado que f/8?', 'Porque a abertura é maior, e a profundidade de campo fica menor.', { s: 4, d: 6, ha: 4, volta: 0, erros: 1 }), de: 'Quanto menor o número f, maior a abertura e menor a profundidade de campo.' },
        cartao(3, 'O que o ISO alto traz junto com a luz?', 'Ruído na imagem.', { s: 21, d: 3, ha: 8, volta: 13 }),
        { ...cartao(4, 'O que é a hora dourada?', 'O período logo depois do nascer e antes do pôr do sol, com luz baixa e quente.'), de: 'Chamamos de hora dourada o começo e o fim do dia, quando o sol está baixo.' },
        cartao(5, 'Que velocidade congela alguém correndo?', '1/500 s ou mais rápida.'),
      ].map(({ de, ...c }) => ({ ...c, ...(de ? { de } : {}) })),
    }];
    d.cadernos = [
      { id: 'cad-gastos', nome: 'Gastos', unidade: 'R$', conta: 'soma', meta: 1800, anotacoes: [g(34, 212.4, 'Mercado', 'Mercado'), g(31, 89.9, 'Internet', 'Casa'), g(27, 46, 'Uber', 'Transporte'), g(24, 184.3, 'Mercado', 'Mercado'), g(20, 62.5, 'Pizza', 'Comida fora'), g(17, 320, 'Microfone usado', 'Canal'), g(14, 158.75, 'Mercado', 'Mercado'), g(11, 38, 'Farmácia', 'Saúde'), g(8, 54.9, 'Cinema', 'Lazer'), g(6, 97.2, 'Mercado', 'Mercado'), g(4, 31, 'Uber', 'Transporte'), g(3, 72, 'Almoço de domingo', 'Comida fora'), g(1, 120, 'Luz', 'Casa'), g(0, 24.5, 'Padaria', 'Mercado')] },
      { id: 'cad-ganhos', nome: 'Ganhos', unidade: 'R$', conta: 'soma', anotacoes: [{ id: 'gn-1', dia: dia(0), valor: 3200, oQue: 'Salário' }, { id: 'gn-2', dia: dia(0), valor: 450, oQue: 'Edição de vídeo' }] },
      { id: 'cad-peso', nome: 'Peso', unidade: 'kg', conta: 'medida', meta: 74, anotacoes: [79.2, 78.8, 78.9, 78.1, 77.6, 77.7, 77.0, 76.4].map((valor, i) => ({ id: `p-${i}`, dia: dia((7 - i) * 6), valor, oQue: '' })) },
    ];
    d.paineis = [
      { id: 'painel-1', nome: 'Meu dinheiro', blocos: [
        { id: 'pb-1', titulo: '', fonte: { de: 'caderno', caderno: 'Gastos', mostra: 'total', quando: '' } }, { id: 'pb-2', titulo: '', fonte: { de: 'saldo', quando: '' } },
        { id: 'pb-3', titulo: '', fonte: { de: 'caderno', caderno: 'Gastos', mostra: 'tempo', quando: 'tudo' } }, { id: 'pb-4', titulo: '', fonte: { de: 'caderno', caderno: 'Gastos', mostra: 'grupos', quando: 'tudo' } }, { id: 'pb-5', titulo: '', fonte: { de: 'caderno', caderno: 'Gastos', mostra: 'ultimos', quando: 'tudo' } },
      ] },
      { id: 'painel-2', nome: 'Meu dia', blocos: [
        { id: 'pb-6', titulo: '', fonte: { de: 'agenda' } }, { id: 'pb-7', titulo: '', fonte: { de: 'tarefas' } }, { id: 'pb-8', titulo: '', fonte: { de: 'lembretes' } }, { id: 'pb-9', titulo: '', fonte: { de: 'caderno', caderno: 'Peso', mostra: 'tempo', quando: 'tudo' } },
        { id: 'pb-10', titulo: 'Novidades de IA', fonte: { de: 'ia', pedido: 'as 3 novidades mais importantes de IA', horas: ['08:00'], dias: [0, 1, 2, 3, 4, 5, 6], ultima: `${diaLocal(agora)} 08:00` }, em: new Date(+agora - 3 * 3_600_000).toISOString(), dado: { forma: 'lista', valor: '', linhas: [{ nome: 'Exemplo de novidade', dito: 'Aqui entra o que a IA achou, com a fonte' }, { nome: 'Outra novidade', dito: 'Uma linha por assunto' }] } },
      ] },
    ];
    d.rotinas = [
      { id: 'r1', nome: 'modo live', passos: ['abre o OBS', 'abre o Discord', 'diz Tudo pronto, boa live!'], ligada: false, criadaEm: agora.toISOString() },
      { id: 'r2', nome: 'bom dia', passos: ['resumo do meu dia', 'como está o meu PC'], ligada: true, hora: '08:00', dias: [1, 2, 3, 4, 5], ultima: diaLocal(agora), criadaEm: agora.toISOString() },
    ];
  });

  deposito.lembrancas.guardar({ tipo: 'preferencia', texto: 'Prefere respostas curtas e café sem açúcar.', fixa: true });
  deposito.lembrancas.seguirRastro([{ fez: 'criou', caminho: '~/projetos/site/index.html' }], 'cria uma página de barbearia');

  // Os backups da demonstração duram só enquanto a aba estiver aberta.
  const guardadas = new Map<string, { copia: ResumoCopia; texto: string }>();
  const copiar = (tipo: ResumoCopia['tipo']): ResumoCopia => {
    const texto = JSON.stringify(montarCopia(deposito, 'demo', new Date()), null, 1);
    const { criadoEm, contagem } = lerCopia(texto);
    const copia: ResumoCopia = { nome: `menoli-backup-demo-${guardadas.size + 1}.json`, criadoEm, contagem, bytes: texto.length, tipo };
    guardadas.set(copia.nome, { copia, texto });
    mandar();
    return copia;
  };
  const restaurar = (texto: string, modo: ModoDeVolta): string => {
    const c = lerCopia(texto);
    copiar('antes');
    aplicarCopia(deposito, c, modo, new Date(), true);
    mandar();
    return `Restaurei o backup de ${quandoFoi(c.criadoEm)}, com ${falarContagem({ ...c.contagem, miniapps: 0 })}.`;
  };
  const listar = () => [...guardadas.values()].map((g) => g.copia).reverse();
  const cofre: CofreDeCopias = {
    fazer: async () => ({ copia: copiar('pedida'), onde: 'Só nesta aba, porque isto é a demonstração.' }),
    listar: async () => listar(),
    voltar: async (nome, modo) => restaurar(guardadas.get(nome)?.texto ?? '', modo),
    conferirPasta: async () => { throw new ErroFerramenta('Na demonstração não existem pastas de verdade.'); }, mudarPasta: async () => undefined,
  };

  const servicos: Servico[] = [];
  const onda = (base: number, amplitude: number, periodo: number) => base + amplitude * Math.sin(Date.now() / periodo) + Math.random() * 4;
  const GB = 1024 ** 3;
  const pc = async (): Promise<EstadoPc> => ({
    cpu: onda(28, 14, 5200), ramUsada: onda(14, 0.8, 9000) * GB, ramTotal: 32 * GB, ligadoHa: 12_600,
    discos: [{ nome: 'C:', livre: 412 * GB, total: 1000 * GB }, { nome: 'D:', livre: 96 * GB, total: 1000 * GB }],
    gpu: { nome: 'Placa simulada', uso: onda(36, 22, 7400), memoriaUsada: 5.2 * GB, memoriaTotal: 12 * GB, temperatura: onda(54, 5, 9000) },
  });
  const janelas: Janela[] = [['chrome', 'Google Chrome', 'Vídeo novo'], ['discord', 'Discord', 'Discord'], ['notepad', 'Bloco de Notas', 'Ideias']].map(([processo, nome, titulo], i) => ({ id: String(i + 1), pid: i + 1, processo: processo!, nome: nome!, titulo: `${titulo!} (de mentira)`, minimizada: false, protegida: false, ocupada: false }));
  const jogo = new ModoJogo(() => mandar());
  /** Tudo aqui termina 20 segundos depois. */
  const vigia = new Vigia({ achar: async (tipo, alvo) => {
    const nome = tipo === 'programa' ? alvo : tipo === 'download' ? 'o download de mentira' : 'render-de-mentira.mp4';
    let falta = 20_000;
    return { nome, olhar: async (passou) => ((falta -= passou) > 0 ? null : { texto: `Terminou: ${nome}.`, certo: true }) };
  } }, (a) => entregar({ tipo: 'aviso', titulo: a.titulo, texto: a.texto, falar: true, tom: 'ok' }));
  setInterval(() => void vigia.tique(), 5000);
  // Uma pessoa de mentira faz a tarefa: abre o editor, um texto e um site.
  const cenas: Array<[string, string, string]> = [['obs64', 'OBS Studio', 'OBS 31 - Perfil: Aula'], ['winword', 'Microsoft Word', 'roteiro da aula.docx - Word'], ['chrome', 'Google Chrome', 'YouTube Studio - Google Chrome'], ['chrome', 'Google Chrome', 'Painel do curso - Google Chrome']];
  let leituras = 0;
  const GUIA_DA_DEMO: GuiaDaPasta = { arquivo: 'AGENTS.md', texto: '# Site da padaria\n\n- Texto de tela em português, curto.\n- Rode os testes antes de dizer que terminou.\n- Preço sempre em centavos.' };
  const conversas = new Conversas(new PrateleiraNaMemoria(), () => deposito.ler().config.guardarConversas);
  conversas.eventos.em('mudou', () => { entregar({ tipo: 'conversas_mudaram' }); mandar(); });
  const aprendiz = new Aprendiz({
    listar: async () => cenas.slice(0, Math.floor(leituras++ / 2)).map(([processo, nome, titulo], i) => ({ id: String(i + 1), pid: i + 1, processo, nome, titulo, minimizada: false, protegida: false, ocupada: false })).reverse(),
    mudou: () => { if (aprendiz.estado().etapa === 'pedido') leituras = 0; mandar(); },
  });
  setInterval(() => void aprendiz.tique(), 1000);
  const rotinas = ferramentasDeRotinas({ deposito, comIa: () => true, comando: (t) => assistente.comando(t) });
  /** Um dia de mentira, para dar para perguntar. */
  const diario = new Diario();
  const passeio = (fim: number, minutos: number) => {
    const janelas = [['Editor de vídeo de exemplo', 'corte final'], ['Navegador de exemplo', 'Como prender a atenção no começo do vídeo'], ['Editor de texto de exemplo', 'roteiro da semana']] as const;
    for (let m = 0; m <= minutos; m++) { const [programa, titulo] = janelas[Math.min(2, Math.floor(m / minutos * 3))]!; diario.olhar({ programa, titulo }, fim - (minutos - m) * 60_000); }
    diario.parar();
  };
  const meiaNoite = new Date().setHours(0, 0, 0, 0);
  passeio(meiaNoite - 3 * 3_600_000, 150);
  passeio(Date.now(), Math.max(3, Math.min(130, Math.floor((Date.now() - meiaNoite) / 60_000))));
  /** Aqui nada abre: o conector entra na lista com as ações que ele costuma ter. */
  const mexerNosConectores = (m: Extract<DoCliente, { tipo: 'conector' }>) => {
    if (m.fazer === 'procurar') return entregar({ tipo: 'conectores_achados', achados: [] });
    deposito.mudar((d) => {
      const { config: c } = d;
      if (m.fazer === 'adicionar') c.conectores = [...c.conectores, { id: idDoConector(m.nome, c.conectores.map((x) => x.id)), nome: m.nome, tipo: m.ligacao.tipo, resumo: resumir(m.ligacao), ligado: true, consultas: false }];
      if (m.fazer === 'apagar') c.conectores = c.conectores.filter((x) => x.id !== m.id);
      if (m.fazer === 'ligar' || m.fazer === 'desligar') c.conectores = c.conectores.map((x) => (x.id === m.id ? { ...x, ligado: m.fazer === 'ligar' } : x));
      if (m.fazer === 'consultas') c.conectores = c.conectores.map((x) => (x.id === m.id ? { ...x, consultas: m.sim } : x));
    });
    mandar();
  };
  // Um escritório de mentira: Ada termina pouco depois de os avisos serem ligados.
  const agentes = [
    { key: 'demo:1', provider: 'claude-code', kind: 'main', name: 'Ada', state: 'working', stateSince: 1, stateReason: 'tool.start', currentTool: 'Edit', projectName: 'site-da-padaria' },
    { key: 'demo:2', provider: 'claude-code', kind: 'main', name: 'Grace', state: 'waiting', stateSince: 1, stateReason: 'permission.request', projectName: 'jogo-de-exemplo' },
    { key: 'demo:3', provider: 'claude-code', kind: 'main', name: 'Tim', state: 'available', stateSince: 1, projectName: 'aplicativo-de-notas' },
  ];
  const olharEscritorio = async () => lerEscritorio({ agents: agentes });
  const vigiaDoEscritorio = new VigiaDoEscritorio();
  let olhadas = 0;
  setInterval(() => void olharEscritorio().then((lista) => {
    if (!deposito.ler().config.escritorio.avisar) { olhadas = 0; return vigiaDoEscritorio.zerar(); }
    if (++olhadas === 3) Object.assign(agentes[0]!, { state: 'done', stateSince: 2, stateReason: 'turn.stop' });
    const texto = vigiaDoEscritorio.olhar(lista);
    if (texto) entregar({ tipo: 'aviso', titulo: 'Escritório 3D', texto, falar: true, tom: 'info' });
  }), 3000);
  // Uma reunião de mentira: ninguém é ouvido aqui.
  const conversa: Array<[Canal, string]> = [
    ['outros', 'Bom dia! Vamos falar do lançamento do curso de violão.'], ['voce', 'Bom dia. A página de inscrição já está quase pronta.'],
    ['outros', 'Então fica combinado: a inscrição abre na segunda.'], ['voce', 'Fechado. Eu gravo a aula de apresentação até sexta.'],
    ['outros', 'A Clara manda as fotos amanhã.'], ['outros', 'Só ficou faltando saber quanto vai custar.'],
  ];
  const reuniao = new Reuniao({ mudou: () => mandar() });
  let ditas = 0;
  const terminarReuniao = () => {
    if (!reuniao.fechar()) return;
    setTimeout(() => {
      reuniao.pronta();
      const avisos = reuniao.soltarAvisos();
      if (avisos.length) entregar({ tipo: 'aviso', titulo: 'Durante a reunião', texto: avisos.join('\n'), falar: false, tom: 'info' });
    }, 900);
  };
  setInterval(() => {
    if (reuniao.onde === 'pedido') ditas = 0;
    if (reuniao.onde === 'anotando' && ditas < conversa.length && reuniao.tempoAgora > 2000 * (ditas + 1)) { const [canal, texto] = conversa[ditas++]!; if (reuniao.estado()[canal === 'voce' ? 'mic' : 'pc']) reuniao.ouviu(canal, reuniao.tempoAgora, texto); }
    if (reuniao.tique() === 'fim') terminarReuniao();
  }, 500);
  // Um vídeo de mentira em inglês, para mostrar a legenda e a tradução.
  const video: Array<[string, string]> = [
    ['Welcome back to the workshop.', 'Bem-vindos de volta à oficina.'], ["Today we're going to build a small guitar from scratch.", 'Hoje vamos construir um violão pequeno do zero.'],
    ['First, pick a piece of wood that is completely dry.', 'Primeiro, escolha uma madeira que esteja bem seca.'], ["If it's still wet, the neck will bend in a few weeks.", 'Se ela ainda estiver úmida, o braço entorta em poucas semanas.'],
  ];
  const legenda = new Legenda({ mudou: () => mandar(), escreveu: (t) => entregar({ tipo: 'legenda', ...t }) });
  // Uma conversa de mentira na recepção de um hotel, para mostrar o intérprete.
  const recepcao: Array<[string, string, string]> = [
    ['PT', 'Oi, boa tarde! Vocês têm um quarto para hoje?', 'Hi, good afternoon! Do you have a room for tonight?'], ['EN', 'Yes, we do. It is ninety dollars with breakfast.', 'Temos sim. São noventa dólares com café da manhã.'],
    ['PT', 'Fechado. Dá para entrar agora?', 'Deal. Can I check in now?'], ['EN', 'Sure. I just need your passport, please.', 'Claro. Só preciso do seu passaporte, por favor.'],
  ];
  const interprete = new Interprete({
    mudou: () => mandar(), escreveu: (c) => entregar({ tipo: 'interprete', ...c }),
    traduzir: async (pedido) => { await new Promise((ok) => setTimeout(ok, 700)); const f = recepcao.find(([, dito]) => pedido.includes(`<TRECHO>${dito}<`)); return f ? `${f[0]}\n${f[2]}` : 'PT\nNa demonstração eu só sei esta conversa.'; },
  });
  let dita = 0;
  setInterval(() => {
    if (!interprete.ligado) { dita = 0; return; }
    if (interprete.estado().pausado) return;
    let n = dita++ - 4;
    for (const [, dito] of recepcao) {
      const ps = dito.split(' ');
      if (n < 0) return;
      if (n < ps.length - 1) return interprete.chegou({ falas: [], parcial: ps.slice(0, n + 1).join(' '), falando: true });
      if (n < ps.length + 8) return interprete.chegou({ falas: n === ps.length - 1 ? [dito] : [], parcial: '', falando: false });
      n -= ps.length + 8;
    }
  }, 300);
  const mao = new Mao(() => undefined);
  let palavra = 0;
  setInterval(() => {
    legenda.tique();
    if (!legenda.ligada) { palavra = 0; return; }
    // Uma pausa entre as frases, e o vídeo recomeça no fim.
    let n = palavra++ - 4;
    for (const [dito, traduzido] of video) {
      const ps = dito.split(' ');
      if (n >= 0 && n < ps.length - 1) { if (n % 2) legenda.espiou(ps.slice(0, n + 1).join(' ')); return; }
      if (n === ps.length - 1) { legenda.ouviu(dito); return; }
      if (n === ps.length + 1) { legenda.traduziu(traduzido); return; }
      n -= ps.length + 4;
    }
    if (n > 24) palavra = 0;
  }, 330);
  const RESUMO = JSON.stringify({
    frase: 'Conversa sobre o lançamento do curso de violão.', decisoes: ['A inscrição abre na segunda'],
    tarefas: [{ texto: 'Gravar a aula de apresentação', quem: 'Você', prazo: 'sexta' }, { texto: 'Mandar as fotos', quem: 'Clara', prazo: 'amanhã' }], duvidas: ['Quanto o curso vai custar'],
  });
  const salvos = new Map<string, string>();
  // De mentira, como os limites.
  const conta = new ContaDasIas({ config: () => deposito.ler().config.gasto, nome: (id) => id, mudou: () => mandar(), avisar: () => undefined, buscar: async () => { throw new Error('a demonstração não usa a internet'); } });
  {
    const hoje = new Date(), linha = (antes: number, provedor: string, modelo: string, pedidos: number, tokens: number, cobrado?: number) => ({ dia: diaLocal(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - antes)), provedor, modelo, pedidos, entrada: tokens, saida: Math.round(tokens / 9), ...(cobrado === undefined ? {} : { cobrado }) });
    conta.abrir(JSON.stringify({ linhas: Array.from({ length: 40 }, (_, i) => [linha(i, 'openrouter', 'exemplo/modelo-rapido', 6 + (i * 7) % 11, 42_000 + (i * 9_700) % 60_000, 0.04 + ((i * 37) % 23) / 100), linha(i, 'claude-code', '', 9 + (i * 5) % 8, 310_000, 0.9), linha(i, 'ollama', 'exemplo:9b', 3, 12_000)]).flat() }));
  }
  const foco = new CuidarDoFoco({ deposito, emitir: (m) => entregar(m), mudou: () => mandar(), veJanelas: false });
  const live = liveDaDemo({ mudou: (e) => entregar({ tipo: 'live', live: e }), mostrar: () => entregar({ tipo: 'acompanhar', ver: 'live' }) });
  const registro: Registro = new Registro([
    ...ferramentasDeLimites({ lista: () => limitesDeExemplo, olhar: async () => undefined, cerebro: () => 'claude-code', prontas: () => [{ id: 'claude-code', nome: 'Claude Code (exemplo)' }, { id: 'codex', nome: 'ChatGPT (exemplo)' }], gasto: () => ({ resumo: conta.resumo(), config: deposito.ler().config.gasto }), verPrecos: async () => undefined }),
    ...ferramentasDaMao({ mao, semPoder: () => 'Controlar com a mão funciona no aplicativo para Windows, com uma webcam.', parar: () => mao.parar() }),
    ...ferramentasDeLegenda({ legenda, semPoder: () => (reuniao.ligada ? 'Estou anotando uma reunião. Termine ela e peça de novo.' : ''), parar: () => legenda.parar(), interprete, semInterprete: () => '', pararInterprete: () => interprete.parar() }),
    ...ferramentasDeReuniao({
      reuniao, semPoder: () => '', terminar: terminarReuniao, pausar: () => { reuniao.pausar(); }, continuar: () => { reuniao.continuar(); }, salvou: () => reuniao.descartar(),
      criar: {
        nome: 'criar_arquivo', titulo: 'Criar arquivo', grupo: 'arquivos', nivel: 'confirmar', descricao: 'Cria um arquivo.', parametros: esquema({ caminho: { type: 'string', description: 'Caminho' }, conteudo: { type: 'string', description: 'Texto' } }, ['caminho']),
        detalhe: (a) => String(a.caminho),
        executar: (a) => { salvos.set(String(a.caminho), String(a.conteudo)); return { texto: `Criei ${String(a.caminho)} (de mentira, porque isto é a demonstração).`, rastro: [{ fez: 'criou', caminho: `~/${String(a.caminho)}` }] }; },
      },
      achar: async (qual) => {
        const x = acharReuniao([...salvos.keys()].map((c) => lerNomeDeReuniao(c.split('/').at(-1)!)).filter((r) => r !== null), qual, new Date());
        return x && { ...x, caminho: `Reuniões/${x.arquivo}` };
      },
      ler: async (caminho) => salvos.get(caminho) ?? '',
    }),
    ...ferramentasDoEscritorio({
      agentes: olharEscritorio, conversas: async () => ({ ligadas: true, provedores: ['claude-code'] }), abrir: async () => undefined,
      perguntar: async () => { await new Promise((ok) => setTimeout(ok, 1200)); return 'Resposta de mentira, porque isto é a demonstração: terminei a página inicial e agora estou acertando as cores.'; },
    }),
    ferramentaDeOpiniao, ...ferramentasDeVersao({ perguntar: async () => ({ atual: 'de demonstração', nova: null, olhou: true }) }, () => undefined),
    ...ferramentasDeDiario({ diario, existe: true, ligado: () => true, alerta: async () => '', salvar: async () => { entregar({ tipo: 'retrato', retrato: retrato() }); return true; }, fora: (h) => avisoDeFora({ deposito, fontes: () => retrato() }, h) }),
    ...ferramentasDoCriador(async () => ''), ...ferramentasDeVigia(vigia), ...ferramentasDeGravacao(), ...ferramentasDeJogo(jogo),
    ...ferramentasDaInternet({
      ligada: () => deposito.ler().config.internet, comIa: () => true, abrirPesquisa: () => undefined,
      buscar: async (termo) => ({ quem: 'wikipedia', achados: [{ titulo: `Resultado de mentira sobre ${termo}`, endereco: `https://example.com/${encodeURIComponent(termo)}`, resumo: 'Isto é a demonstração: nada foi pesquisado.' }] }),
      ler: async (url) => ({ titulo: 'Página de mentira', endereco: url, texto: 'Isto é a demonstração: nenhuma página foi aberta. '.repeat(5), cortado: false }),
    }),
    ...ferramentasDeAcesso({
      mudar: async (m) => { deposito.mudar((d) => { d.config = juntarConfig(d.config, m); }); entregar({ tipo: 'retrato', retrato: retrato() }); },
      conferir: async (p) => p, dentro: (a, b) => b === a || b.startsWith(`${a}/`),
      agentes: () => [{ id: 'claude-code', nome: 'Claude Code', caminho: '(de mentira, na demonstração)' }, { id: 'opencode', nome: 'OpenCode', caminho: null }],
      lugares: async () => ({ meus: [], doPc: [] }),
    }),
    ...ferramentasDeAjuste({
      ler: () => deposito.ler().config,
      mudar: async (m) => { deposito.mudar((d) => { d.config = juntarConfig(d.config, m); }); entregar({ tipo: 'retrato', retrato: retrato() }); },
      emitir: entregar, vozDemora: () => false, vozPronta: () => false, faltaBaixar: () => null, baixarVoz: () => undefined, cerebros: () => [], modelos: async () => [], modelosDeVoz: async () => [],
      ditado: () => 'Na demonstração não dá para ditar. No aplicativo, no Windows, eu escrevo o que você falar em outro programa.',
      desligarSemCensura: () => false, soDono: async () => false, convidado: () => false,
      donoDoCelular: () => celular.dono,
      aparelhos: () => ({ microfones: [], iniciaSozinho: null, noAplicativo: false }),
      temDiario: () => true,
      apertar: async () => {
        const soltas = registro.todas().filter((f) => !f.soLeitura && f.grupo !== 'ajustes' && registro.nivelDe(f, deposito.ler().config) === 'livre');
        deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: Object.fromEntries(soltas.map((f) => [f.nome, 'confirmar'])) }); });
        return soltas.length;
      },
    }),
    ...ferramentasDoDia(), ...ferramentasDeMemoria(), ...ferramentasDeConversas(conversas, (busca) => entregar({ tipo: 'mostrar_conversas', busca })), ...ferramentasDosProjetos({ deposito, pasta: async (p) => p, mostrar: () => entregar({ tipo: 'mostrar_conversas', busca: '' }) }), ...ferramentasDeCopia(cofre), ...ferramentasDeForma(),
    ...ferramentasDeObjetivos({ deposito, comIa: () => true, avancar: (id, novidade, externo) => objetivos.avancar(id, novidade, externo), parar: (id) => objetivos.parar(id), mostrar: () => entregar({ tipo: 'acompanhar', ver: 'objetivos' }) }),
    ...ferramentasDaRonda({ deposito, fazer: () => ronda.fazer(), parar: () => ronda.parar(), mostrar: () => entregar({ tipo: 'acompanhar', ver: 'ronda' }) }),
    ferramentaDaLive(live.partes), ferramentaDoQueAconteceu({ deposito, fontes: () => retrato(), mostrar: () => entregar({ tipo: 'acompanhar', ver: 'tarefas' }) }), ferramentaDeAdiantar({ deposito, lista: () => lista, mostrar: () => entregar({ tipo: 'acompanhar', ver: 'tarefas' }) }),
    ferramentaDoSozinho({ deposito, fontes: () => retrato(), espera: () => esperaDe(deposito.ler().sozinho, [], { id: '', nome: '' }, new Date()), mostrar: () => entregar({ tipo: 'acompanhar', ver: 'sozinho' }) }),
    ...ferramentasDeFoco({ deposito, foco }),
    ...ferramentasDePaineis({ deposito, mostrar: (painel, quando) => entregar({ tipo: 'acompanhar', ver: 'paineis', painel, ...(quando ? { quando } : {}) }), extrato: async (_dito, agora) => naMao.ler(agora), avisar: (titulo, texto) => entregar({ tipo: 'aviso', titulo, texto, falar: false, tom: 'ok' }), atualizar: (b) => paineis.atualizar(b), salvar: (nome, conteudo) => entregar({ tipo: 'copia', nome, conteudo }) }),
    ...ferramentasDosAgentes({ deposito, agentes: () => equipe, pasta: async (p) => p, cerebros: () => [], mostrar: () => entregar({ tipo: 'mostrar', aba: 'equipe' }) }),
    ferramentaDeAcompanhar({ tarefas: () => quadro(retrato()).filter((t) => t.id !== assistente.pedidoDeAgora?.id), mostrar: (ver) => entregar({ tipo: 'acompanhar', ver }), navegador: () => false }),
    ...ferramentasDeCartoes({ deposito, mesa, ia: () => null, salvar: (nome, conteudo) => entregar({ tipo: 'copia', nome, conteudo }), mostrar: (baralho) => entregar({ tipo: 'acompanhar', ver: 'estudar', painel: baralho ?? '' }) }),
    ...ferramentasDePessoas({ deposito, mostrar: (id) => entregar({ tipo: 'mostrar_pessoas', ...(id ? { id } : {}) }) }),
      ...ferramentasDasRegras({ deposito, ferramentas: () => registro.todas(), mostrar: (frase = '') => entregar({ tipo: 'mostrar_regras', frase }) }),
    ferramentaDeEtapas(), ferramentaDePerguntas(), ...ferramentasDeHabilidades({ deposito, mostrar: () => entregar({ tipo: 'mostrar', aba: 'habilidades' }) }),
    ...rotinas, ...ferramentasDeAprender({ aprendiz, salvar: rotinas.find((f) => f.nome === 'salvar_rotina')!, deposito, semOlhar: () => '' }),
    ...ferramentasDoPc({ abrirEndereco: () => undefined, abrirPrograma: async (n) => `${n} (de mentira, porque isto é a demonstração)`, estado: pc }),
    ...ferramentasDeJanelas({
      listar: async () => janelas.map((j) => ({ ...j })),
      mover: async (j, acao) => { const x = janelas.find((y) => y.id === j.id); const antes = { modo: x?.minimizada ? 2 : 1, l: 0, t: 0, r: 0, b: 0 }; if (x) x.minimizada = acao === 'minimizar'; return { antes, ok: true }; },
      repor: async (j, antes) => { const x = janelas.find((y) => y.id === j.id); if (x) x.minimizada = antes.modo === 2; },
      fechar: async (lista) => { for (const j of lista) { const i = janelas.findIndex((x) => x.id === j.id); if (i >= 0) janelas.splice(i, 1); } return []; },
      aba: async () => undefined,
    }),
    ...ferramentasDoMedico({ examinar: async () => ({ nucleos: 8, temperatura: null, discos: [], inicio: ['Programa de exemplo'], processos: [{ nome: 'Navegador de exemplo', cpu: 6, memoria: 4 * 1024 ** 3 }, { nome: 'Editor de exemplo', cpu: 3, memoria: 2 * 1024 ** 3 }] }) }, { estado: pc }),
    {
      nome: 'abrir_arquivo', titulo: 'Abrir arquivo ou pasta', grupo: 'arquivos', nivel: 'livre', descricao: 'Abre um arquivo ou uma pasta.',
      parametros: esquema({ caminho: { type: 'string', description: 'Nome ou caminho' } }, ['caminho']),
      executar: (a) => ({ texto: `Abrindo ${String(a.caminho)} (de mentira, porque isto é a demonstração).` }),
    },
    {
      nome: 'mandar_para_o_celular', titulo: 'Mandar arquivo para o celular', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', descricao: 'Manda um arquivo para o celular.',
      parametros: esquema({ arquivo: { type: 'string', description: 'Nome do arquivo' } }, ['arquivo']),
      detalhe: (a) => `${String(a.arquivo)}\nPara: ${celular.dono || 'nenhum celular conectado'}, pelo Telegram`,
      executar: () => ({ texto: 'Na demonstração não há arquivo para mandar. No aplicativo, ele chega na sua conversa do Telegram.' }),
    },
    {
      nome: 'mandar_servico', titulo: 'Mandar serviço para um agente', grupo: 'agentes', nivel: 'confirmar', nivelMinimo: 'confirmar', autonoma: 'sem-externo', descricao: 'Entrega uma tarefa de programação ao Claude Code ou ao OpenCode.',
      parametros: esquema({ pedido: { type: 'string', description: 'Pedido' }, agente: { type: 'string', description: 'Agente' } }, ['pedido']),
      detalhe: (a) => `${a.agente === 'opencode' ? 'OpenCode' : 'Claude Code'} em ~/projetos/site\nModo: só analisar, sem mudar arquivos\n\n${String(a.pedido)}`,
      executar: (a) => {
        const s: Servico = { id: crypto.randomUUID(), agente: a.agente === 'opencode' ? 'opencode' : 'claude-code', pasta: '~/projetos/site', pedido: String(a.pedido), estado: 'rodando', andamento: 'Lendo os arquivos', inicio: new Date().toISOString() };
        servicos.unshift(s);
        setTimeout(() => { s.andamento = 'Escrevendo o plano'; mandar(); }, 3000);
        setTimeout(() => {
          Object.assign(s, { estado: 'pronto', andamento: '', fim: new Date().toISOString(), resultado: 'Serviço simulado. No seu PC, aqui aparece o relatório do agente.' });
          mandar();
          entregar({ tipo: 'aviso', titulo: 'Agente terminou', texto: 'Terminei o serviço simulado.', falar: true, tom: 'ok' });
        }, 7000);
        return { texto: 'Mandei para o agente. Te aviso quando terminar.' };
      },
    },
  ]);
  const cerebro = new CerebroSimulado();
  const outro = new CerebroSimulado(true);
  const provedorDaDemo = async (id: string) => (id === 'ollama' ? cerebro : outro);
  const equipe: Agentes = new Agentes({
    deposito, registro, emitir: entregar, mudou: () => mandar(), provedor: provedorDaDemo, nomeProvedor: () => 'Cérebro simulado',
    terminou: (t, { entregue, ...extra }) => { if (!entregue) assistente.receberRelatorio(t, extra); },
  });
  const objetivos: CuidarDosObjetivos = new CuidarDosObjetivos({ deposito, registro, emitir: entregar, mudou: () => mandar(), provedor: provedorDaDemo, nomeProvedor: () => 'Cérebro simulado', comIa: () => true, livre: () => false });
  const ronda: CuidarDaRonda = new CuidarDaRonda({ deposito, registro, emitir: entregar, mudou: () => mandar(), provedor: provedorDaDemo, nomeProvedor: () => 'Cérebro simulado', comIa: () => true, livre: () => false });
  const paineis: CuidarDosPaineis = new CuidarDosPaineis({ deposito, registro, emitir: entregar, mudou: () => mandar(), provedor: provedorDaDemo, nomeProvedor: () => 'Cérebro simulado', comIa: () => true, livre: () => false });
  const lista: CuidarDaLista = new CuidarDaLista({ deposito, registro, emitir: entregar, mudou: () => mandar(), provedor: provedorDaDemo, nomeProvedor: () => 'Cérebro simulado', comIa: () => true, livre: () => false, longe: () => false });
  const andamento = new Andamento({ mudou: () => mandar() });
  conversas.eventos.em('apagou', (id) => andamento.esquecer(id));
  const assistente: Assistente = new Assistente({ deposito, conversas, projetos: { guia: async () => GUIA_DA_DEMO, mudou: () => mandar() }, registro, aprendendo: () => aprendiz.estado().etapa, emReuniao: () => reuniao.ligada, naLive: () => live.ligada(), trocouHabilidade: () => mandar(), emitir: (m) => { andamento.ouvir(m, { cena: 'demo', pedido: assistente.pedidoDeAgora, parou: assistente.parou, passageira: assistente.temporaria, conversa: conversas.aberta?.id, parar: () => assistente.cancelar() }); entregar(m); }, provedor: provedorDaDemo, nomeProvedor: (id) => (id === 'ollama' ? 'Cérebro simulado' : 'Outro cérebro simulado') });

  // Na demonstração, alguém de mentira manda o código depois de uns segundos.
  let celular: EstadoCelular = { ...SEM_CELULAR };
  let elo: EstadoElo = { ...SEM_ELO };
  const mexerNoCelular = (fazer: string) => {
    if (fazer === 'comecar') {
      const este = celular = { ...celular, situacao: 'conectando', bot: 'exemplo_bot', codigo: '1234 5678', ate: Date.now() + 600_000, pedido: '' };
      setTimeout(() => { if (celular === este) { celular = { ...celular, codigo: '', pedido: 'Pessoa de Exemplo' }; mandar(); } }, 4000);
    } else if (fazer === 'aceitar') { celular = { ...SEM_CELULAR, situacao: 'ligado', bot: 'exemplo_bot', dono: celular.pedido }; deposito.mudar((d) => { d.config.celular.ligado = true; }); }
    else if (fazer === 'apagar_bot') celular = { ...SEM_CELULAR };
    else celular = { ...SEM_CELULAR, situacao: 'sem_celular', bot: 'exemplo_bot' };
    mandar();
  };

  const mexerNoElo = (m: Extract<DoCliente, { tipo: 'elo' }>) => {
    if (m.fazer === 'esquecer') elo = { ...elo, celulares: elo.celulares.filter((c) => c.id !== m.id) };
    else if (m.fazer === 'comecar') {
      const este = elo = { ...elo, situacao: 'ligado', enderecos: ['192.168.0.10'], ate: Date.now() + 180_000 };
      setTimeout(() => { if (elo === este) { elo = { ...elo, pedido: { nome: 'Celular de Exemplo', numero: '482 913' } }; mandar(); } }, 4000);
    } else {
      const novo = m.fazer === 'aceitar' && elo.pedido ? [{ id: crypto.randomUUID(), nome: elo.pedido.nome, aqui: true }] : [];
      elo = { ...elo, ate: 0, pedido: null, celulares: [...elo.celulares, ...novo] };
      if (novo.length) deposito.mudar((d) => { d.config.elo.ligado = true; });
    }
    mandar();
  };

  // De mentira, e a lista na tela diz isso.
  const visto = Date.now();
  const limitesDeExemplo: Limite[] = [
    { provedor: 'claude-code', janela: 'sessao', usado: 0.42, renovaEm: visto + 2.5 * 3_600_000, vistoEm: visto },
    { provedor: 'claude-code', janela: 'semana', usado: 0.83, renovaEm: visto + 52 * 3_600_000, vistoEm: visto },
    { provedor: 'codex', janela: 'sessao', usado: 0.07, renovaEm: visto + 4 * 3_600_000, vistoEm: visto - 6 * 60_000 },
    { provedor: 'codex', janela: 'semana', usado: 0.31, renovaEm: visto + 90 * 3_600_000, vistoEm: visto - 6 * 60_000 },
  ];

  const retrato = (): Retrato => {
    const { foco: emFoco, ...d } = structuredClone(deposito.ler());
    return {
      ...focoParaTela(emFoco), versao: 'demo', demonstracao: true, live: live.estado(), elo, tela: { ate: 0, ia: '' }, andamento: andamento.estado(), comandos: [], projeto: assistente.emProjeto, ...(assistente.temporaria ? { temporaria: true as const } : {}), equipe: { agentes: d.agentes, trabalhos: [...equipe.trabalhos, ...objetivos.trabalhos, ...ronda.trabalhos, ...paineis.trabalhos, ...lista.trabalhos] }, comandoMenoli: { existe: false, ligado: false }, administrador: { existe: false, aberto: false }, camera: { etapa: 'desligada', motivo: '' }, gravador: { ...GRAVADOR_PARADO, existe: false }, ditado: SEM_DITADO, busca: { quem: 'wikipedia', chaves: [] }, semCensura: { modelo: '', estado: 'desligado' }, dono: { modelo: { instaladas: false, pasta: '', etapa: 'parado', feito: 0, total: 0, parcial: 0 }, temPerfil: false, aprendendo: null, convidadoAte: 0 }, ...d, baralhos: mesa.resumos(), objetivos: { lista: objetivosParaTela(d.objetivos), andando: objetivos.andando, avanca: true }, ronda: { ...d.ronda, andando: ronda.andando }, adiantar: { ligado: d.adiantar.ligado, fazendo: lista.fazendo, fila: lista.naFila }, sozinho: comEspera(d.sozinho, esperaDe(d.sozinho, [], { id: '', nome: '' }, new Date())), ...foraParaTela(d.presenca), paineis: paineisNaTela(d), gravacao: d.gravacao ?? null, aprender: aprendiz.estado(), reuniao: reuniao.estado(), interprete: interprete.estado(), legenda: legenda.estado(), limites: limitesDeExemplo, gasto: conta.resumo(), teclas: null, mao: { etapa: 'parado', tem: false, modelo: { instaladas: false, pasta: '', etapa: 'parado', feito: 0, total: 0, parcial: 0 } }, corte: null, jogo: { ...jogo.estado(), percebe: false }, copiados: { existe: false, itens: [] }, diario: { existe: true, ...diario.resumo(Date.now()) }, habilidades: paraTela(d.habilidades, assistente.emUso), celular: { ...celular, ...(celular.dono && { situacao: deposito.ler().config.celular.ligado ? 'ligado' as const : 'desligado' as const }) }, memoria: structuredClone(resumirMemoria(deposito.lembrancas.todas())), copias: listar(), servicos: structuredClone(servicos), plugins: [], conectores: Object.fromEntries(d.config.conectores.map((c) => [c.id, { situacao: c.ligado ? 'pronto' as const : 'desligado' as const, acoes: [], campos: [] }])), pastaDados: 'só na memória desta aba', agentes: [], vozes: { instaladas: false, pasta: '', etapa: 'parado', feito: 0, total: 0, parcial: 0 }, estudio: {},
      regras: regrasNaTela({ deposito, ferramentas: () => registro.todas() }),
      provedores: CATALOGO.map((p) => ({ ...p, modelo: d.config.provedores[p.id]?.modelo ?? '', temChave: false, chaveDoAmbiente: false, instalado: true })),
      ferramentas: registro.todas().map((f) => ({ nome: f.nome, titulo: f.titulo, descricao: f.descricao, grupo: f.grupo, nivel: registro.nivelDe(f, d.config), piso: f.nivelMinimo ?? 'livre' })),
    };
  };
  let pendente = false;
  const mandar = () => {
    if (pendente) return;
    pendente = true;
    queueMicrotask(() => { pendente = false; entregar({ tipo: 'retrato', retrato: retrato() }); });
  };
  deposito.eventos.em('mudou', mandar);
  deposito.lembrancas.eventos.em('mudou', mandar);
  const mandarPc = () => void pc().then((e) => entregar({ tipo: 'pc', pc: e }));

  definirEnvio((m: DoCliente) => {
    switch (m.tipo) {
      case 'falar': return void assistente.falar(m.id, m.texto, m.solto === true, m.anexos, conferirImagens(m.imagens) ?? []);
      case 'confirmar': equipe.confirmar(m.id, m.aceita, m.sempre); objetivos.confirmar(m.id, m.aceita); return assistente.confirmar(m.id, m.aceita, m.sempre, lerRespostaDada(m));
      case 'cartoes': { const r = mesa.atender(m); if (r) entregar(r); return mandar(); }
      case 'pessoa': { const r = mexerNasPessoas(deposito, m, new Date()); if (r) entregar(r); return mandar(); }
      case 'regra': return void mexerNasRegras({ deposito, ferramentas: () => registro.todas() }, m, new Date()).then((r) => { if (r) entregar(r); mandar(); });
      case 'agente': if (m.fazer === 'parar' && m.id === AJUDANTE_DA_RONDA) { ronda.parar(); return mandar(); } if (m.fazer === 'parar' && m.id === AJUDANTE_DOS_PAINEIS) { paineis.parar(); return; } if (m.fazer === 'parar' && m.id === AJUDANTE_DA_LISTA) { lista.parar(); return; } if (m.fazer === 'parar' && ehDeObjetivo(m.id)) { objetivos.parar(m.id); return mandar(); } return void mexerNosAgentes({ deposito, agentes: equipe, pasta: async (p) => p }, m, new Date()).then((r) => { if (r) entregar(r); mandar(); });
      case 'juntar': return entregar({ tipo: 'juntar_fim', vez: m.vez, deu: assistente.juntar(m.texto), texto: m.texto });
      case 'cancelar': return assistente.cancelar();
      case 'painel': { const d = deposito.ler(), p = d.paineis.find((x) => x.id === m.id); if (p) paineis.abriu(p); return entregar({ tipo: 'painel', id: m.id, painel: abrirPainel(d, m.id, m.quando ?? '', new Date(), paineis.buscando) }); }
      case 'presente': { const h = new Date(); if (m.vi || estaFora(deposito.ler().presenca, h, 50_000)) deposito.mudar((d) => { const nova = chegou(d.presenca, h); d.presenca = m.vi && nova.desde ? { ...nova, visto: true } : nova; }); return; }
      case 'quadro': return mexerNoQuadro(andamento, m, () => quadro(retrato()));
      case 'nova_conversa': return assistente.novaConversa(m.temporaria === true);
      case 'projeto': return void mexerNosProjetos({ deposito, assistente, pasta: async (p) => p, guia: async () => GUIA_DA_DEMO, responder: entregar, emitir: entregar }, m, new Date()).then(mandar);
      case 'conversas': case 'conversa': return mexerNasConversas(m, { conversas, assistente, nome: deposito.ler().config.nome, responder: entregar, emitir: entregar, salvar: (nome, conteudo) => entregar({ tipo: 'copia', nome, conteudo }) });
      case 'habilidade': {
        if (m.fazer === 'soltar') assistente.soltarHabilidade();
        const r = mexerNasHabilidades(deposito, m, new Date());
        if (r) entregar(r);
        return mandar();
      }
      case 'aprender':
        if (m.fazer === 'comecar') return void aprendiz.comecar();
        if (m.fazer === 'terminar') return aprendiz.estado().etapa === 'olhando' ? aprendiz.terminar() : undefined;
        return m.fazer === 'corrigir' ? aprendiz.corrigir(m.passos) : aprendiz.descartar();
      case 'interprete':
        if (m.fazer === 'comecar') interprete.comecar('en', m.comVoz); else if (m.fazer === 'pausar') interprete.pausar(m.sim); else if (m.fazer === 'voz') interprete.voz(m.sim);
        else if (m.fazer === 'trocar') interprete.trocarLado(m.id); else if (m.fazer === 'tentar') interprete.tentar(m.id); else interprete.parar();
        return;
      case 'legenda':
        if (m.fazer === 'comecar') legenda.comecar(m.fonte, m.traduzir); else if (m.fazer === 'traduzir') legenda.traduzir(m.sim); else legenda.parar();
        return;
      case 'reuniao': return void (async () => {
        if (m.fazer === 'comecar') reuniao.comecar(m);
        else if (m.fazer === 'terminar') terminarReuniao();
        else if (m.fazer === 'pausar') reuniao.pausar();
        else if (m.fazer === 'continuar') reuniao.continuar();
        else if (m.fazer === 'descartar') reuniao.descartar();
        else if (m.fazer === 'renomear') reuniao.renomear(m.nome);
        else if (m.fazer === 'texto') entregar({ tipo: 'texto_da_reuniao', texto: reuniao.texto() });
        else if (m.fazer === 'resumir') reuniao.comResumo(await resumirReuniao(reuniao.texto(), 60_000, async () => { await esperar(1400); return RESUMO; }, (t) => reuniao.resumir(t)));
        else if (m.fazer === 'salvar') { if (await assistente.acaoDoPainel('salvar_reuniao', { nome: m.nome })) entregar({ tipo: 'aviso', titulo: 'Reunião salva', texto: 'De mentira, porque isto é a demonstração. Tente "o que ficou decidido na reunião?".', falar: false, tom: 'ok' }); }
        else if (m.fazer === 'tarefas') for (const i of m.quais) { const t = reuniao.estado().resumo?.tarefas[i]; if (t) { const d = destinoDaTarefa(t, reuniao.comeco, new Date()); await assistente.acaoDoPainel(d.acao, d.args); } }
      })().catch((e: unknown) => entregar({ tipo: 'aviso', titulo: 'Reunião', texto: e instanceof Error ? e.message : 'Não deu certo.', falar: false, tom: 'erro' }));
      case 'extrato': naMao.receber(m.nome, m.conteudo); return void assistente.acaoDoPainel('caderno', { caderno: 'Gastos', fazer: 'importar', texto: DA_JANELA });
      case 'acao': return void assistente.acaoDoPainel(m.nome, m.args);
      case 'diferencas': return entregar({ tipo: 'diferencas', id: m.id, arquivos: (equipe.quemDesfaz(m.id) ?? assistente).diferencas(m.id) });
      case 'desfazer': return void (equipe.quemDesfaz(m.id) ?? assistente).desfazer(m.id, m.caminho).then((texto) => entregar({ tipo: 'aviso', titulo: 'Desfazer', texto, falar: false, tom: 'info' }));
      case 'conector': return mexerNosConectores(m);
      case 'configurar': return deposito.mudar((d) => { d.config = juntarConfig(d.config, m.config); });
      case 'chave': return entregar({ tipo: 'aviso', titulo: 'Demonstração', texto: 'Aqui nenhuma chave é usada nem guardada. Nunca cole uma chave de verdade em um site.', falar: false, tom: 'erro' });
      case 'celular': return mexerNoCelular(m.fazer);
      case 'elo': return mexerNoElo(m);
      case 'modelos': return entregar({ tipo: 'modelos', provedor: m.provedor, modelos: ['cerebro-simulado'] });
      case 'testar': return void setTimeout(() => entregar({ tipo: 'teste', provedor: m.provedor, ok: true, texto: `Teste simulado de ${provedorPorId(m.provedor)?.nome ?? m.provedor}.` }), 700);
      case 'procurar_memoria': return entregar({ tipo: 'lembrancas', busca: m.busca, itens: deposito.lembrancas.buscar(m.busca, 40) });
      case 'copia': {
        const avisar = (texto: string, tom: 'ok' | 'erro') => entregar({ tipo: 'aviso', titulo: 'Backup', texto, falar: false, tom });
        try {
          if (m.fazer === 'criar') return avisar(`Feito, com ${falarContagem(copiar('pedida').contagem)}. Dura só enquanto esta aba estiver aberta.`, 'ok');
          const texto = m.fazer === 'restaurar' && m.conteudo ? m.conteudo : guardadas.get(m.nome ?? '')?.texto ?? '';
          return m.fazer === 'baixar' ? entregar({ tipo: 'copia', nome: m.nome, conteudo: texto }) : avisar(restaurar(texto, m.modo), 'ok');
        } catch (e) { return avisar(e instanceof Error ? e.message : 'Não deu certo.', 'erro'); }
      }
      default:
    }
  });
  mandar();
  mandarPc();
  setInterval(mandarPc, 2500);
  setInterval(() => { assistente.tique(); foco.tique(); }, 2000);
}
