import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { escolherFerramentas, PEGAR, pedidas, pegarFerramentas } from '../nucleo/escolha';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { ProvedorOllama } from '../nucleo/provedores/ollama';

/** Pedidos que as regras não entendem e chegam à IA, do jeito que as pessoas falam, com o que ela precisa para atender. */
const PEDIDOS: string[][] = [
  ['pega todos os PDFs que estão jogados em Downloads e põe numa pasta Notas', 'organizar_arquivos', 'listar_pasta'],
  ['cria um arquivo com a receita de pão de queijo no meu desktop', 'criar_arquivo'],
  ['troca o título desse html por Barbearia do Zé', 'editar_arquivo'],
  ['na pasta D:\\textos, troca a palavra rascunho por final em a.txt, b.md e c.txt', 'editar_arquivo', 'ler_arquivo'],
  ['quero que você fique de olho nos e-mails do banco e faça isso na ronda', 'ronda'],
  ['dá uma adiantada na tarefa do orçamento da gráfica pra mim', 'adiantar_tarefa'],
  ['passei a tarde na rua, aconteceu alguma coisa importante enquanto isso?', 'o_que_aconteceu'],
  ['hoje eu preciso da IA só pra mim, segura o que você faz sozinho', 'trabalho_sozinho'],
  ['gastei uns 40 no almoço e 25 de estacionamento hoje', 'anotar_valor'],
  ['ontem corri 5 km, guarda isso', 'anotar_valor'],
  ['estou gastando muito com comida?', 'caderno'],
  ['quanto de peso eu já perdi desde dezembro', 'caderno'],
  ['quero uma tela com os inscritos do meu canal, o dólar e a minha agenda', 'painel'],
  ['monta um gráfico dos meus gastos por mês', 'painel', 'caderno'],
  ['pega o extrato do banco que eu baixei e separa pra mim', 'caderno'],
  ['preciso me concentrar no roteiro, não me interrompe na próxima hora', 'foco'],
  ['cria um aplicativozinho de pomodoro pra eu usar aqui', 'criar_miniapp'],
  ['faz um mini app pra eu marcar os pontos do truco', 'criar_miniapp'],
  ['no miniapp de água, põe um botão de zerar', 'miniapp', 'editar_arquivo'],
  ['substitui 2026 por 2027 no config.json', 'editar_arquivo', 'ler_arquivo'],
  ['me explica o que tem dentro do contrato.pdf', 'ler_arquivo'],
  ['faz uma planilha com os meus gastos de dezembro', 'criar_arquivo'],
  ['monta uma apresentação de cinco slides sobre inteligência artificial', 'criar_arquivo'],
  ['quero um pdf com esse resumo', 'criar_arquivo'],
  ['escreve um contrato de prestação de serviço em word', 'criar_arquivo'],
  ['coloca mais uma linha na planilha de gastos com mercado 500', 'editar_arquivo', 'ler_arquivo'],
  ['muda a célula B5 para 120', 'editar_arquivo'],
  ['troca o nome do cliente na proposta.docx', 'editar_arquivo', 'ler_arquivo'],
  ['junta esses contratos em um pdf só', 'mexer_pdf'],
  ['esse pdf tá muito pesado pro email', 'mexer_pdf'],
  ['passa as fotos do documento pra pdf', 'mexer_pdf'],
  ['quero esse pdf em word pra poder mexer no texto', 'mexer_pdf'],
  ['converte o extrato.pdf numa planilha', 'mexer_pdf'],
  ['na proposta.docx, troca padaria por confeitaria em todo lugar', 'editar_arquivo', 'ler_arquivo'],
  ['no solar.pptx, muda o título do slide 2 para Vantagens', 'editar_arquivo', 'ler_arquivo'],
  ['muda a cor do fundo dessa página para azul claro', 'editar_arquivo'],
  ['assiste o clipe que gravei ontem e me diz se ficou bom', 'assistir_video'],
  ['olha esse vídeo https://youtu.be/abc e resume', 'assistir_youtube'],
  ['quanto tá o dólar?', 'pesquisar_na_web'],
  ['quem ganhou o jogo do Flamengo ontem', 'pesquisar_na_web'],
  ['anota aí que o Marcos da padaria ficou de me pagar semana que vem', 'pessoa'],
  ['guarda que eu odeio café sem açúcar', 'lembrar_fato'],
  ['qual era o nome do cliente que te falei semana passada?', 'buscar_memoria'],
  ['põe pra eu ligar pro contador às quatro', 'criar_lembrete'],
  ['quinta tenho dentista às 10, anota aí', 'criar_compromisso'],
  ['o que falta eu fazer hoje?', 'listar_tarefas'],
  ['tira a reunião de amanhã da agenda', 'cancelar_compromisso'],
  ['o que ficou decidido na reunião de ontem?', 'ler_reuniao'],
  ['quem ficou de comprar as cadeiras naquela call?', 'ler_reuniao'],
  ['escreve tudo que o professor falar nessa aula', 'reuniao'],
  ['guarda essa reunião com o nome Festa', 'salvar_reuniao'],
  ['põe o navegador na metade esquerda e o editor na direita', 'mexer_janela'],
  ['fecha essas abas do chrome que não estou usando', 'fechar_aba'],
  ['volta pra aba do YouTube', 'mudar_aba'],
  ['meu computador está muito lento, o que pode ser?', 'medico_pc'],
  ['quero uma voz mais grossa e que fale mais devagar', 'ajustar'],
  ['deixa sua bolinha roxa', 'ajustar'],
  ['seja mais engraçado comigo', 'ajustar'],
  ['vira um gato', 'se_desenhar'],
  ['desenha um foguete com seus pontinhos', 'se_desenhar'],
  ['pede pro Claude Code arrumar o bug do login no projeto portfolio', 'mandar_agente'],
  ['o que os agentes estão fazendo no escritório?', 'ver_escritorio'],
  ['quero ouvir a opinião de outra inteligência sobre esse título', 'segunda_opiniao'],
  ['me avisa quando o download acabar', 'vigiar'],
  ['me avisa quando esse teclado baixar de 300 reais', 'vigiar_pagina', 'pesquisar_na_web'],
  ['compara uns fones sem fio até 300 reais pra mim', 'comparar_compra', 'pesquisar_na_web'],
  ['qual o melhor notebook custo benefício até 4 mil', 'comparar_compra'],
  ['roda os testes do projeto no terminal', 'rodar_comando'],
  ['cria um agente que revisa os meus roteiros', 'criar_agente'],
  ['faz o commit do que eu mudei', 'rodar_comando'],
  ['sobe o servidor com npm run dev', 'rodar_comando', 'parar_comando'],
  ['em que arquivo do projeto aparece o texto fale conosco?', 'procurar_texto'],
  ['corta as partes caladas do vídeo aula1.mp4', 'cortar_silencios'],
  ['o que é esse erro que apareceu aqui?', 'ver_tela'],
  ['tem muita coisa ocupando meu HD, me ajuda a limpar', 'analisar_espaco'],
  ['apaga aquele arquivo teste.txt', 'apagar_arquivo'],
  ['muda o nome da foto IMG_2039 para capa', 'renomear_arquivo'],
  ['quando eu disser bora gravar, abre o OBS e fecha o Discord', 'salvar_rotina'],
  ['todo dia às 8 me fala as notícias de IA', 'salvar_rotina'],
  ['me mostra aquilo que você montou ontem', 'ver_criados'],
  ['manda esse pdf pro meu celular', 'mandar_para_o_celular'],
  ['faz uma cópia de segurança das suas memórias', 'fazer_backup'],
  ['me treina para uma entrevista de emprego', 'usar_habilidade'],
  ['abre o site do banco do brasil', 'abrir_site'],
  ['liga o bloco de notas e escreve oi', 'abrir_programa'],
  ['pesquisa no google por cadeiras gamer', 'pesquisar'],
  ['cola aquele link que eu tinha copiado antes', 'ver_copiados'],
  ['para de me ouvir um pouco', 'ajustar'],
  ['o que eu fiz hoje de manhã no computador?', 'o_que_eu_fiz'],
  ['minimiza tudo que eu quero ver a área de trabalho', 'minimizar_tudo'],
  ['lê esse texto pra mim em voz alta enquanto eu cozinho', 'ler_em_voz_alta'],
  ['duplica a pasta do projeto antes de eu mexer', 'copiar_arquivo'],
  ['cadê a planilha de gastos de novembro', 'buscar_arquivos'],
  ['libera a pasta Projetos pra você mexer', 'mudar_pastas'],
  ['usa o Codex em vez do Claude pra programar', 'mudar_agente'],
  ['marca esse trecho da gravação, errei aqui', 'marcar_gravacao'],
  ['abre o roteiro no teleprompter', 'abrir_teleprompter'],
  ['tô indo jogar, libera a placa', 'modo_jogo'],
  ['quanto de memória ram tá sendo usada', 'estado_pc'],
  ['esquece o que eu falei do meu ex-sócio', 'esquecer_fato'],
  ['aprende como eu exporto o vídeo, olha o que eu faço', 'aprender_olhando'],
  ['quais programas estão abertos?', 'listar_janelas'],
  ['joga fora as fotos repetidas', 'apagar_arquivo'],
  ['risca o item comprar leite da lista', 'concluir_tarefa'],
  ['faz um resumo da página https://exemplo.com/artigo', 'ler_pagina'],
  ['bota as músicas da pasta Área de trabalho dentro de Músicas', 'mover_arquivo', 'listar_pasta'],
  ['escreve um texto de aniversário para minha mãe e salva', 'criar_arquivo'],
  ['acrescenta uma linha no fim das minhas anotações.txt', 'editar_arquivo'],
  ['tem algum print de ontem na pasta imagens?', 'buscar_arquivos'],
  ['me descreve a figura capa.png', 'ver_imagem'],
  ['o que mostra o gráfico da página 3 do relatorio.pdf?', 'ver_imagem', 'ler_arquivo'],
  ['esse contrato.pdf está assinado?', 'ver_imagem'],
  ['borra o e-mail que aparece nesse print', 'editar_imagem', 'ver_imagem'],
  ['cria uma imagem de um gato astronauta na lua', 'estudio'],
  ['faz um logo para a minha padaria', 'estudio'],
  ['gera três artes de fundo para o meu canal', 'estudio'],
  ['cria um vídeo de um barco de papel na chuva', 'estudio'],
  ['dá movimento a essa foto', 'estudio'],
  ['anima essa imagem para mim', 'estudio'],
  ['faz um podcast com duas vozes sobre a história do café', 'criar_som'],
  ['grava uma narração desse roteiro', 'criar_som'],
  ['narra esse texto que eu te mandei', 'criar_som'],
  ['quero uma locução animada pro meu anúncio de pão', 'criar_som'],
  ['faz uns shorts da live de ontem', 'fazer_cortes'],
  ['pega as melhores partes desse vídeo e faz cortes pro TikTok', 'fazer_cortes'],
  ['faz a legenda desse vídeo em inglês', 'fala_do_video'],
  ['seja meu intérprete de inglês com esse hóspede', 'legenda'],
  ['vou conversar com um alemão, traduz pra nós dois', 'legenda'],
  ['fica lendo as perguntas da galera na minha live e me conta as melhores', 'chat_da_live'],
  ['o que o pessoal da live achou do projeto até agora?', 'chat_da_live'],
  ['me dá títulos e descrição pro vídeo que eu gravei hoje', 'fala_do_video'],
  ['em que parte da live eu falei de docker', 'fala_do_video'],
  ['transcreve esse áudio que o cliente mandou', 'fala_do_video'],
  ['resume a gravação da aula de ontem e separa o que eu preciso fazer', 'fala_do_video'],
  ['converte esse vídeo que eu gravei pra mp4', 'converter_midia'],
  ['preciso que o vídeo da aula caiba no discord', 'converter_midia'],
  ['junta os vídeos da viagem em um só', 'converter_midia'],
  ['faz um vídeo contando a história do saci', 'criar_som'],
  ['faz uma seta vermelha apontando para o botão na imagem', 'editar_imagem'],
  ['recorta só o rosto dessa foto', 'editar_imagem'],
  ['deixa a thumb.png em preto e branco e escreve TOP em cima', 'editar_imagem'],
  ['quais arquivos são os mais pesados do meu PC', 'arquivos_grandes'],
  ['quais arquivos mudaram hoje no projeto?', 'arquivos_recentes'], ['no que eu mexi ontem na pasta do site', 'arquivos_recentes'],
  ['dá uma geral no que dá pra jogar fora', 'limpar_faxina'],
  ['qual a previsão do tempo pra amanhã em Curitiba', 'pesquisar_na_web'],
  ['amanhã de manhã preciso levar o carro na oficina, não deixa eu esquecer', 'criar_lembrete'],
  ['o que tenho marcado para sexta?', 'meu_dia'],
  ['tira o lembrete da academia', 'cancelar_lembrete'],
  ['aumenta o som da sua voz', 'ajustar'],
  ['você está me cortando no meio da frase', 'ajustar'],
  ['quero que você se chame Jarbas', 'ajustar'],
  ['muda pro Gemini', 'ajustar'],
  ['fica com cara de coração', 'mudar_forma'],
  ['manda o OpenCode criar um app de tarefas', 'mandar_servico'],
  ['pergunta pro agente do projeto do jogo em que pé está', 'perguntar_agente'],
  ['fecha o Photoshop', 'fechar_programa'],
  ['põe o Spotify no outro monitor', 'mexer_janela'],
  ['fala quando o arquivo aparecer na pasta Render', 'vigiar'],
  ['cancela o aviso do download', 'parar_de_vigiar'],
  ['de que horas a que horas eu editei vídeo hoje?', 'o_que_eu_fiz'],
  ['o que eu estava fazendo antes do almoço?', 'onde_parei'],
  ['traz de volta o backup de ontem', 'restaurar_backup'],
  ['me ajuda a planejar a semana', 'usar_habilidade'],
  ['quais atalhos eu já criei com você?', 'listar_rotinas'],
  ['executa o modo live', 'rodar_rotina'],
  ['remove o modo live', 'apagar_rotina'],
  ['me lê os itens que copiei hoje', 'ver_copiados'],
  ['entra em github.com', 'abrir_site'],
  ['tem último vídeo novo no canal do Vitor?', 'video_do_criador'],
  ['olha pra minha tela enquanto eu instalo isso', 'acompanhar_tela'],
  ['liga os óculos, olha isso aqui e me diz o que clicar', 'ver_tela'],
  ['quem está falando agora é a minha irmã, pode atender ela', 'ouvir_convidado'],
  ['quantos silêncios tem nesse vídeo?', 'medir_silencios'],
  ['vou começar a gravar', 'modo_gravacao'],
  ['me dá os tempos dos erros que marquei', 'ver_marcas'],
  ['em quais pastas você pode mexer?', 'ver_acessos'],
  ['você consegue usar o computador todo?', 'mudar_alcance'],
  ['o que a gente decidiu sobre o site naquela conversa da semana passada?', 'procurar_conversas'],
  ['volta naquele papo de ontem sobre o orçamento', 'abrir_conversa'],
  ['chama esse papo de Ideias para o canal', 'renomear_conversa'],
];
const tamanho = (fs: Ferramenta[]) => JSON.stringify(fs.map((f) => [f.nome, f.descricao, f.parametros])).length;

describe('as ferramentas de verdade', () => {
  let pasta: string;
  let app: Aplicativo;
  let todas: Ferramenta[];
  beforeAll(() => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-escolha-'));
    mkdirSync(join(pasta, 'web'));
    app = new Aplicativo({ deposito: new DepositoEmArquivo(join(pasta, 'dados.json')), cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: 'teste', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], areaDeCopia: { vigia: () => ({ existe: false, ligar() {}, fechar() {} }), copiar: async () => undefined } });
    todas = (app as unknown as { registro: Registro }).registro.todas();
  });
  afterAll(async () => { await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });

  it('pergunta de conhecimento geral não muda a lista, e pergunta sobre o PC ou o Menoli abre o que precisa', () => {
    for (const local of [true, false]) {
      const abertas = escolherFerramentas(todas, { texto: 'oi, tudo bem?', local }).abertas.map((f) => f.nome);
      const novas = (texto: string) => escolherFerramentas(todas, { texto, antes: 'por que o céu é azul?', abertas, local }).abertas.map((f) => f.nome).filter((n) => !abertas.includes(n));
      for (const t of ['me explica em duas frases o que é um barco a vela', 'por que o céu é azul?', 'quem foi Santos Dumont?', 'traduz "bom dia" para japonês', 'quantos planetas existem?', 'valeu, e qual a capital da França?', 'conta uma piada', 'quais são os benefícios de caminhar?']) expect(novas(t), t).toEqual([]);
      for (const t of ['quais vozes existem?', 'qual monitor é o principal?', 'como funciona o teleprompter?', 'quanto falta para o alarme?', 'o que foi copiado?', 'quais estão abertos?', 'explica o erro', 'fala mais devagar', 'quanto tem de RAM livre?', 'quais faixas de preço estão no contrato?', 'resume a aula', 'quais habilidades tem?']) expect(novas(t), t).not.toEqual([]);
    }
  });

  it('arquivo citado pelo nome leva quem abre aquele tipo', () => {
    for (const [texto, precisa] of [
      ['qual é a multa por atraso no contrato.txt?', 'ler_arquivo'], ['soma quanto eu gastei com farinha no gastos.csv', 'ler_arquivo'], ['o que o Relatório Final.PDF diz do prazo?', 'ler_arquivo'],
      ['cadê a planilha de gastos de novembro', 'ler_arquivo'], ['quantas pessoas tem em praia.jpg?', 'ver_imagem'], ['do que fala o aula.mp4?', 'assistir_video'],
    ] as const) for (const local of [true, false]) expect(escolherFerramentas(todas, { texto, local }).abertas.map((f) => f.nome), texto).toContain(precisa);
  });

  it('"coloca mais um" depois de falar de um arquivo leva quem edita', () => {
    const nomes = (texto: string, antes: string) => escolherFerramentas(todas, { texto, antes, local: true }).abertas.map((f) => f.nome);
    expect(nomes('coloca mais um gasto: dia 28, farmácia, 45,90', 'quanto eu gastei no gastos.csv?')).toContain('editar_arquivo');
    expect(nomes('coloca uma música', 'bom dia')).not.toContain('editar_arquivo');
  });

  it('pedido de código e de agente leva sempre o que precisa, também em modelo local e no meio da conversa', () => {
    const DE_CODIGO: string[][] = [
      ['roda o node teste.js e me diz se passou', 'rodar_comando'],
      ['o teste falhou por causa de um erro no soma.js. lê o arquivo, conserta e roda o teste de novo', 'ler_arquivo', 'editar_arquivo', 'rodar_comando'],
      ['cria um agente chamado Testador que roda o teste do projeto. ele pode usar arquivos e terminal', 'criar_agente'],
      ['conserta o erro do login.ts', 'editar_arquivo', 'ler_arquivo'],
      ['arruma o css do menu, está torto', 'editar_arquivo', 'ler_arquivo'],
      ['cria um componente de botão em React nesse projeto', 'criar_arquivo', 'editar_arquivo'],
      ['faz uma função que valida cpf no utils.js', 'editar_arquivo', 'ler_arquivo'],
      ['instala o express nesse projeto', 'rodar_comando'],
      ['onde fica a função que calcula o frete?', 'procurar_texto'],
      ['por que esse projeto não compila?', 'rodar_comando', 'ler_arquivo'],
      ['reinicia o serviço de impressão do Windows como administrador', 'rodar_comando'],
    ];
    const erros: string[] = [];
    let abertas: string[] = [];
    for (const [texto, ...precisa] of DE_CODIGO) {
      const jeitos = { nuvem: {}, local: { local: true }, conversa: { local: true, abertas } };
      for (const [jeito, p] of Object.entries(jeitos)) {
        const nomes = escolherFerramentas(todas, { texto: texto!, ...p }).abertas.map((f) => f.nome);
        for (const x of precisa) if (!nomes.includes(x)) erros.push(`${jeito}: ${texto} (faltou ${x})`);
        if (jeito === 'conversa') abertas = nomes;
      }
    }
    expect(erros).toEqual([]);
    // Fora de código, o conjunto não vai junto.
    for (const texto of ['conta uma piada', 'arruma minha agenda de amanhã', 'quanto tá o dólar?']) expect(escolherFerramentas(todas, { texto, local: true }).abertas.map((f) => f.nome)).not.toContain('rodar_comando');
  });

  it('o pedido leva a ferramenta certa quase sempre, e bem menos texto', () => {
    const erros: string[] = [];
    let soma = 0;
    for (const [texto, ...precisa] of PEDIDOS) {
      const { abertas, guardadas } = escolherFerramentas(todas, { texto: texto! });
      expect(abertas.length + guardadas.length).toBe(todas.length);
      soma += tamanho(abertas) + JSON.stringify(pegarFerramentas(todas)).length;
      if (!precisa.every((n) => abertas.some((f) => f.nome === n))) erros.push(texto!);
      // O que ficou de fora continua na lista de nomes, então nada some.
      for (const n of precisa) expect(todas.some((f) => f.nome === n)).toBe(true);
    }
    expect(erros.length / PEDIDOS.length, erros.join('\n')).toBeLessThan(0.12);
    expect(soma / PEDIDOS.length).toBeLessThan(tamanho(todas) * 0.4);
  });

  it('modelo local recebe menos ainda', () => {
    const { abertas } = escolherFerramentas(todas, { texto: 'organiza os downloads e me avisa quando terminar', local: true });
    expect(tamanho(abertas) + JSON.stringify(pegarFerramentas(todas)).length).toBeLessThan(18_000);
    expect(abertas.map((f) => f.nome)).toContain('organizar_arquivos');
  });

  it('todo nome guardado aparece na lista, e as citadas e usadas vão junto', () => {
    const { abertas, guardadas } = escolherFerramentas(todas, { texto: 'oi, tudo bem?', usadas: ['editar_arquivo', 'nao_existe'], citadas: 'use medir_silencios antes' });
    const nomes = abertas.map((f) => f.nome);
    expect(nomes).toEqual(expect.arrayContaining(['editar_arquivo', 'ler_arquivo', 'medir_silencios', 'pesquisar_na_web']));
    const { descricao } = pegarFerramentas(todas);
    for (const f of guardadas) expect(descricao).toContain(f.nome);
  });

  it('no meio da conversa, a cor vale no feminino também, e o mesmo assunto não muda a lista', () => {
    const nomes = (texto: string, abertas: string[] = []) => escolherFerramentas(todas, { texto, abertas, local: true }).abertas.map((f) => f.nome);
    const antes = nomes('conta uma curiosidade sobre o mar');
    for (const t of ['deixa sua bolinha roxa', 'fica amarela', 'quero vermelha']) expect(nomes(t, antes), t).toContain('ajustar');
    const depois = nomes('me lembra de tirar o lixo às oito', antes);
    expect(nomes('e me lembra de comprar pão às nove', depois)).toEqual(depois);
  });

  it.each([true, false])('na conversa a lista só cresce no fim, para a IA não reler tudo (local: %s)', (local) => {
    let antes: string[] = [];
    let iguais = 0;
    let recomecos = 0;
    let certos = 0;
    let perto = 0;
    for (const [texto, ...precisa] of PEDIDOS) for (const t of [texto!, 'conta uma piada']) {
      const { abertas, guardadas } = escolherFerramentas(todas, { texto: t, abertas: antes, local });
      expect(abertas.length + guardadas.length).toBe(todas.length);
      expect(tamanho(abertas)).toBeLessThan(local ? 24_000 : 28_000);
      const nomes = abertas.map((f) => f.nome);
      if (antes.length && !antes.every((n, i) => nomes[i] === n)) recomecos++;
      if (t !== texto) { if (nomes.join() === antes.join()) iguais++; } else { perto++; if (precisa.every((n) => nomes.includes(n))) certos++; }
      antes = nomes;
    }
    expect(iguais).toBe(PEDIDOS.length);
    // Cem assuntos sem relação, um atrás do outro, é o pior caso.
    expect(recomecos / perto).toBeLessThan(0.15);
    expect(certos / perto).toBeGreaterThan(0.85);
  });
});

const falsa = (nome: string, extra: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome.replace(/_/g, ' '), grupo: 'pc', nivel: 'livre', descricao: 'x'.repeat(400), parametros: esquema(), executar: () => ({ texto: `feito ${nome}` }), ...extra });

describe('na conversa', () => {
  let assistente: Assistente;
  let saidas: DoServidor[];
  let vistos: string[][];
  let falas: Array<Passo | ((p: PedidoPasso) => Passo)>;
  let deposito: Deposito;
  const chamar = (nome: string, args: unknown = {}): Passo => ({ texto: '', chamadas: [{ id: 'c1', nome, args }] });
  const resposta = () => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto;
  beforeEach(() => {
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'openai', niveis: { zebra_bloqueada: 'bloqueada' } }); });
    saidas = [];
    vistos = [];
    falas = [];
    const registro = new Registro([...Array.from({ length: 60 }, (_, i) => falsa(`coisa_${i}`)), falsa('regar_plantas'), falsa('zebra_bloqueada')]);
    assistente = new Assistente({
      deposito, registro, nomeProvedor: (id) => id, emitir: (m) => saidas.push(m),
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { vistos.push(p.ferramentas.map((f) => f.nome)); const f = falas.shift() ?? { texto: 'Pronto.', chamadas: [] }; return typeof f === 'function' ? f(p) : f; } }),
    });
  });

  it('abre pelo nome, usa, lembra no pedido seguinte e esquece na conversa nova', async () => {
    falas = [chamar(PEGAR, { nomes: 'regar_plantas, zebra_bloqueada' }), chamar('regar_plantas')];
    await assistente.falar('1', 'cuida do meu quintal');
    expect(vistos[0]).toContain(PEGAR);
    expect(vistos[0]).not.toContain('regar_plantas');
    expect(vistos[1]).toContain('regar_plantas');
    expect(vistos.flat()).not.toContain('zebra_bloqueada');
    expect(resposta()).toBe('Pronto.');
    expect(deposito.ler().atividades.map((a) => a.ferramenta)).toEqual(['regar_plantas']);
    await assistente.falar('2', 'mais uma vez');
    expect(vistos.at(-1)).toContain('regar_plantas');
    assistente.esquecerConversa();
    await assistente.falar('3', 'mais uma vez');
    expect(vistos.at(-1)).not.toContain('regar_plantas');
  });

  it('chamar direto uma guardada também funciona', async () => {
    falas = [chamar('regar_plantas')];
    await assistente.falar('1', 'cuida do meu quintal');
    expect(vistos[1]).toContain('regar_plantas');
    expect(deposito.ler().atividades).toHaveLength(1);
  });

  it('abrir não gasta os passos do pedido, mas também não dá volta sem fim', async () => {
    falas = [chamar(PEGAR, { nomes: 'regar_plantas' }), ...Array.from({ length: 7 }, () => chamar('regar_plantas'))];
    await assistente.falar('1', 'cuida do meu quintal');
    expect(resposta()).toBe('Pronto.');
    vistos = [];
    falas = Array.from({ length: 40 }, () => chamar(PEGAR, { nomes: 'nada' }));
    await assistente.falar('2', 'cuida do meu quintal');
    expect(vistos.length).toBeLessThan(13);
    expect(resposta()).toContain('Parei aqui');
  });

  it('lista curta vai inteira, e o nome reservado não pode ser de um plugin', () => {
    const poucas = [falsa('uma'), falsa('outra')];
    expect(escolherFerramentas(poucas, { texto: 'oi' })).toEqual({ abertas: poucas, guardadas: [] });
    expect(() => new Registro([falsa(PEGAR)])).toThrow();
  });

  it('entende o pedido escrito de vários jeitos', () => {
    const fs = [falsa('uma_coisa'), falsa('outra_coisa')];
    for (const a of [{ nomes: 'uma_coisa, outra_coisa' }, { nomes: ['uma_coisa', 'outra_coisa'] }, { ferramentas: '"uma_coisa" e "outra_coisa"' }, 'uma_coisa outra_coisa']) expect(pedidas(a, fs)).toEqual(fs);
    for (const a of [null, {}, { nomes: 7 }, 'uma']) expect(pedidas(a, fs)).toEqual([]);
  });

  it('conector com muitas ações vai em resumo, e a IA acha pelo que quer fazer', () => {
    const acao = (id: string, nome: string): Ferramenta => falsa(`mcp_${id}_${nome}`, { grupo: 'conectores', conector: { id, nome: id === 'github' ? 'GitHub' : 'Blender' }, titulo: `x: ${nome}`, descricao: nome.replaceAll('_', ' ') });
    const poucas = [acao('github', 'create_issue'), acao('blender', 'render')];
    expect(pegarFerramentas(poucas).descricao).toContain('mcp_github_create_issue (x: create_issue)');
    const fs = [...poucas, acao('github', 'list_pull_requests'), acao('github', 'merge_pull_request'), ...Array.from({ length: 200 }, (_, i) => acao(i % 2 ? 'github' : 'blender_2', `coisa_${i}`))];
    const { descricao } = pegarFerramentas(fs);
    expect(descricao).toContain('mcp_github_* (GitHub, 103 ações)');
    expect(descricao.length).toBeLessThan(1500);
    const nomes = (t: string) => pedidas({ nomes: t }, fs).map((f) => f.nome);
    expect(nomes('mcp_github_* create issue')[0]).toBe('mcp_github_create_issue');
    expect(nomes('mcp_github pull request')).toEqual(['mcp_github_list_pull_requests', 'mcp_github_merge_pull_request']);
    expect(nomes('mcp_github_create_new_issue, mcp_blender_render')).toEqual(expect.arrayContaining(['mcp_github_create_issue', 'mcp_blender_render']));
    expect(nomes('mcp_blender_2_*')).toHaveLength(8);
    expect(nomes('mcp_blender_2_*').every((n) => n.startsWith('mcp_blender_2_'))).toBe(true);
    expect(nomes('mcp_sumiu_ issue')).toEqual([]);
  });

  it('quem diz o nome do conector recebe as ações dele, mesmo com nome em inglês', () => {
    const acao = (nome: string): Ferramenta => falsa(`mcp_filesystem_${nome}`, { grupo: 'conectores', conector: { id: 'filesystem', nome: 'Filesystem' }, titulo: `Filesystem: ${nome}`, descricao: `[Filesystem] ${nome.replaceAll('_', ' ')}. ${'x '.repeat(400)}` });
    const fs = [...Array.from({ length: 40 }, (_, i) => falsa(`coisa_${i}`, { descricao: `Lista e lê a coisa ${i}. ${'y '.repeat(400)}` })), ...['read_text_file', 'write_file', 'list_directory', 'move_file', 'search_files', 'get_file_info'].map(acao)];
    const levou = (texto: string, local?: boolean) => escolherFerramentas(fs, { texto, ...(local ? { local } : {}) }).abertas.filter((f) => f.conector).map((f) => f.nome);
    expect(levou('usa o Filesystem e lê a minha lista')).toHaveLength(6);
    expect(levou('usa o Filesystem e lê a minha lista', true)).toContain('mcp_filesystem_read_text_file');
    expect(levou('lê a minha lista de coisas')).toEqual([]);
  });
});

describe('Ollama como cérebro', () => {
  let pedidos: Array<{ url: string; corpo: any; cabecalho: Record<string, string> }>;
  const linhas = (...x: object[]) => new Response(x.map((l) => JSON.stringify(l)).join('\n'));
  const criar = (responder: (url: string, n: number) => Response, url = 'http://localhost:11434/v1', chave?: string) => new ProvedorOllama({
    url, modelo: 'qwen3.5:4b', ...(chave ? { chave } : {}),
    buscar: (async (u: string, o: RequestInit) => { pedidos.push({ url: u, corpo: JSON.parse(String(o.body)), cabecalho: o.headers as Record<string, string> }); return responder(u, pedidos.length); }) as typeof fetch,
  });
  const pedido = (mensagens: PedidoPasso['mensagens'] = [{ papel: 'usuario', texto: 'oi' }]): PedidoPasso => ({ sistema: 's', mensagens, ferramentas: [{ nome: 'que_horas', descricao: 'd', parametros: esquema() }], sinal: AbortSignal.timeout(2000), aoTexto: () => undefined });
  beforeEach(() => { pedidos = []; });

  it('pede espaço para a conversa inteira e devolve o raciocínio no passo seguinte', async () => {
    const p = criar(() => linhas({ message: { thinking: 'hum', tool_calls: [{ function: { name: 'que_horas', arguments: {} } }] } }, { done: true, prompt_eval_count: 5, eval_count: 2 }));
    const r = await p.passo(pedido([{ papel: 'usuario', texto: 'olha', imagens: [{ tipo: 'image/jpeg', dados: 'QUJD' }] }]));
    expect(pedidos[0]).toMatchObject({ url: 'http://localhost:11434/api/chat', corpo: { model: 'qwen3.5:4b', options: { num_ctx: 16_384 }, tools: [{ function: { name: 'que_horas' } }] } });
    expect(pedidos[0]!.corpo.messages[1]).toEqual({ role: 'user', content: 'olha', images: ['QUJD'] });
    expect(pedidos[0]!.corpo).not.toHaveProperty('think');
    expect(r).toMatchObject({ chamadas: [{ nome: 'que_horas', args: {} }], uso: { entrada: 5, saida: 2 } });
    await p.passo(pedido([{ papel: 'usuario', texto: 'olha' }, { papel: 'assistente', texto: '', chamadas: r.chamadas, nativo: { provedor: 'ollama', dados: r.nativo } }, { papel: 'ferramentas', resultados: [{ id: 'x', nome: 'que_horas', texto: '10h', erro: false }] }]));
    expect(pedidos[1]!.corpo.messages.slice(2)).toEqual([{ role: 'assistant', content: '', thinking: 'hum', tool_calls: [{ function: { name: 'que_horas', arguments: {} } }] }, { role: 'tool', tool_name: 'que_horas', content: '10h' }]);
  });

  it('em trabalho curto e repetido, não raciocina antes', async () => {
    const p = criar(() => linhas({ message: { content: 'Oi!' } }, { done: true }));
    await p.passo({ ...pedido(), semPensar: true });
    expect(pedidos[0]!.corpo).toMatchObject({ think: false });
  });
  it('modelo sem ferramentas ainda conversa', async () => {
    const p = criar((_, n) => (n === 1 ? Response.json({ error: 'registry.ollama.ai/library/x does not support tools' }, { status: 400 }) : linhas({ message: { content: 'Oi!' } }, { done: true })));
    expect((await p.passo(pedido())).texto).toBe('Oi!');
    expect(pedidos[1]!.corpo).not.toHaveProperty('tools');
  });

  it('outro servidor no mesmo endereço continua no padrão da OpenAI', async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"Oi!"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
    const p = criar((u) => (u.endsWith('/v1/chat/completions') ? new Response(sse) : new Response('Not Found', { status: 404 })), 'http://localhost:8080/v1', 'segredo-longo');
    expect((await p.passo(pedido())).texto).toBe('Oi!');
    expect(pedidos.map((x) => x.url)).toEqual(['http://localhost:8080/api/chat', 'http://localhost:8080/v1/chat/completions']);
    expect(pedidos[0]!.cabecalho.authorization).toBe('Bearer segredo-longo');
  });

  it('servidor que diz 200 até para o que não conhece também vai no padrão da OpenAI', async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"oi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
    const p = criar((u) => (u.endsWith('/v1/chat/completions') ? new Response(sse) : Response.json({ error: 'Unexpected endpoint or method. (POST /api/chat)' })), 'http://localhost:1234/v1');
    expect((await p.passo(pedido())).texto).toBe('oi');
  });
  it('modelo que não existe e Ollama desligado viram erro claro', async () => {
    await expect(criar(() => Response.json({ error: 'model "qwen3.5:4b" not found, try pulling it first' }, { status: 404 })).passo(pedido())).rejects.toMatchObject({ codigo: 'modelo' });
    expect(pedidos).toHaveLength(1);
    await expect(criar(() => { throw new TypeError('fetch failed'); }).passo(pedido())).rejects.toMatchObject({ codigo: 'rede' });
  });
});
