import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { depoisDeConferir, disseQueFez, disseQueMudou, disseQueSalvou, FACA_AGORA, nadaFeito, NADA_FEITO, NADA_RODOU, NAO_FIZ, NAO_RODEI, SO_LEU, SO_LI, soPrometeu } from '../nucleo/disseQueFez';
import { ferramentaDoPedido } from '../nucleo/escolha';
import { esquema } from '../nucleo/esquema';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

const PEDIDO = 'cansei dessa cor, queria você num tom de verde';

describe('a resposta diz que fez?', () => {
  // As três primeiras são de um qwen3.5:4b de verdade, que não tinha mudado nada.
  it.each(['Pronto, estou em tom de verde agora.', 'Pronto, agora estou verde.', 'Fiquei verde, como você pediu.', 'Mudei minha cor para verde!', 'Feito.', 'Anotei! Boa academia.', 'Já abri o Chrome para você.', 'Prontinho, tudo certo.'])('sim: %s', (t) => { expect(disseQueFez(t, PEDIDO)).toBe(true); });
  it.each([
    'Não mudei nada ainda. Qual verde você prefere?', 'Ainda não abri o Chrome.', 'Pronto para ajudar!', 'Pronto! Aqui está a receita de bolo.', 'Pronto: "A vida é curta"', 'Eu posso mudar para verde. Quer?', 'Verde combina com você.', 'Estou bem, e você?', 'O remédio diminui a febre e isso inclui o descanso.',
    `Ele parou na chuva. "Abri a porta", disse a velha. ${'E a noite seguiu, longa e fria. '.repeat(12)}`,
  ])('não: %s', (t) => { expect(disseQueFez(t, 'me conta algo')).toBe(false); });
  // Também do modelo de verdade: passaram pela primeira versão desta conferência.
  it.each([
    ['Guardado! Não vou mencionar coentro nunca mais na hora.', 'olha, eu não suporto coentro, guarda isso com você'],
    ['Tá no seu jeito! Voltei pra 40% de volume e mais devagar, tá bom?', 'tá gritando demais, dá uma maneirada nesse volume seu'],
    ['Já virei verde, está ok pra você?', PEDIDO], ['Está em verde.', PEDIDO], ['Já anotado na lista: levar o carro.', 'põe na minha listinha que eu preciso levar o carro na revisão'],
    ['Está mais suave agora, assim não grita tanto?', 'tá gritando demais, dá uma maneirada nesse volume seu'], ['Combinado, sem coentro.', 'guarda isso com você: não gosto de coentro'],
  ])('sim: %s', (t, p) => { expect(disseQueFez(t, p)).toBe(true); });
  it.each([
    ['Posso te ver como pessoa, gato ou robô.', 'enjoei dessa bolinha, queria te ver com outro formato'], ['Qual verde você prefere?', PEDIDO], ['Não consigo mudar isso.', 'muda o papel de parede'], ['Pelo menu Iniciar, em Dispositivos.', 'como liga o bluetooth?'],
    ['Fica na pasta Imagens.', 'onde o Windows guarda as capturas?'], ['Rende mais, mas cansa.', 'o que você acha de trabalhar de madrugada?'], ['Foi na Etiópia, segundo a lenda.', 'quem inventou o café?'], ['O polvo tem três corações.', 'me conta uma curiosidade'],
    ['Que tal Bolota?', 'cria um nome pro meu gato'],
  ])('não: %s', (t, p) => { expect(disseQueFez(t, p)).toBe(false); });
  it.each([
    ['O cronômetro já está na lista com um nome novo, "Cronômetro".', 'cria um miniapp de cronômetro', true], ['Ficou pronto: "Placar", no painel de miniapps.', 'faz um miniapp de placar de truco', true], ['Foi criado com o nome "Foco".', 'quero um aplicativo de pomodoro', true],
    ['Que tal um pomodoro? "Foco" é um nome bom.', 'cria um nome pro meu aplicativo', false], ['O cronômetro não está na lista.', 'cria um miniapp de cronômetro', false], ['Já existe um com esse nome. Quer que eu troque?', 'cria um miniapp de cronômetro', false], ['O Flutter está pronto para isso: "é estável".', 'qual linguagem para criar um aplicativo?', false],
  ] as const)('"%s" depois de "%s"', (t, p, disse) => { expect(disseQueFez(t, p)).toBe(disse); });
  it('dizer que está criando, e parar aí, não é criar', () => {
    const agua = 'cria um miniapp de contador de água que soma copos';
    expect(disseQueFez('Criando o Miniapp Contador de Água com botões para contar copos (+1), voltar (-1) e zerar o contador.', agua)).toBe(true);
    expect(disseQueFez(`Claro! Estou montando o seu contador: ${'um botão grande soma um copo. '.repeat(15)}`, agua)).toBe(true);
    expect(disseQueFez('Vou criar. Quantos copos é a meta?', agua)).toBe(false);
    expect(disseQueFez('Criando um aplicativo em Python:\n```python\nprint(1)\n```', 'faz um aplicativo em python que soma dois números')).toBe(false);
    expect(disseQueFez('Criando rotinas, você ganha tempo.', 'por que criar uma rotina ajuda?')).toBe(false);
  });
  it.each(['você mudou a cor?', 'o que você fez?', 'já salvou o arquivo?', 'que cor você está?', 'quando você abriu o Chrome?'])('contar o que já aconteceu não é dizer que fez agora: %s', (p) => { expect(disseQueFez('Sim, mudei a cor para verde.', p)).toBe(false); });
  it('contar de novo o resultado da vez passada não é rodar', () => {
    expect(disseQueFez('`npm test` rodou de novo certo — código 0 e "tudo certo".', 'roda o npm test de novo')).toBe(true);
    expect(disseQueFez('Rodei os testes e passaram.', 'e agora?')).toBe(true);
    expect(disseQueFez('Não consigo rodar: o terminal está desligado.', 'roda o npm test')).toBe(false);
    expect(disseQueFez('O teste passou porque a conta está certa.', 'por que o teste passou?')).toBe(false);
  });
  it('com um arquivo no pedido, as aspas não escondem que nada mudou', () => {
    const p = 'no solar.pptx, muda o título do slide 2 para Como a luz vira energia';
    expect(disseQueFez('Vou trocar o título do slide 2.\n\nPronto. O título do slide 2 ficou "Como a luz vira energia".', p)).toBe(true);
    expect(disseQueFez('Não achei esse arquivo. O título é "Vantagens".', p)).toBe(false);
    expect(disseQueFez('O slide 2 diz "Vantagens". Quer trocar mesmo?', p)).toBe(false);
  });
  it('repetir que salvou, com o caminho, continua sendo dizer que fez', () => {
    const p = 'salva essas ideias em ideias.txt';
    expect(depoisDeConferir('Pronto, você pode abrir pelo caminho `D:\\projeto\\ideias.txt`.', p, false, false)).toBe(NAO_FIZ);
    expect(ferramentaDoPedido(p, ['ler_arquivo', 'criar_arquivo'])).toBe('criar_arquivo');
    expect(ferramentaDoPedido(p, ['ler_arquivo'])).toBeUndefined();
    expect(ferramentaDoPedido('lê o ideias.txt', ['ler_arquivo', 'criar_arquivo'])).toBeUndefined();
    expect(nadaFeito('criar_arquivo')).toContain('é criar_arquivo: chame agora.)');
    expect(nadaFeito(undefined)).toBe(NADA_FEITO);
  });
  it('o que falta dizer depois', () => {
    expect(depoisDeConferir('Mudei para verde.', PEDIDO, true, false)).toBe('');
    expect(depoisDeConferir('São 3 tarefas para hoje.', PEDIDO, true, false)).toBe('São 3 tarefas para hoje.');
    expect(depoisDeConferir('Ó', PEDIDO, true, false)).toBe('');
    expect(depoisDeConferir('Ok, pronto quando você quiser!', 'me conta uma curiosidade', false, false)).toBe('');
    expect(depoisDeConferir('Ok, mudei para verde.', PEDIDO, false, false)).toBe(NAO_FIZ);
    expect(depoisDeConferir('', PEDIDO, true, true)).toBe(NAO_FIZ);
    expect(depoisDeConferir('OK.', PEDIDO, false, false)).toBe('');
    expect(depoisDeConferir('Pronto, agora estou verde.', PEDIDO, false, false)).toBe(NAO_FIZ);
    expect(depoisDeConferir('Não tenho como fazer isso.', PEDIDO, false, false)).toBe('Não tenho como fazer isso.');
  });
});

describe('na conversa', () => {
  let pedidos: PedidoPasso[], passos: Passo[], saiu: DoServidor[], cor: string, assistente: Assistente;
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const usar = (nome: string): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args: {} }] });
  const falar = async (t = PEDIDO) => { await assistente.falar('1', t); return saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])).at(-1); };
  const falado = () => saiu.flatMap((m) => (m.tipo === 'trecho' ? [m.texto] : [])).join('');
  beforeEach(() => {
    [pedidos, passos, saiu, cor] = [[], [], [], 'violeta'];
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    const cerebro = (id: string) => ({ id, listarModelos: async () => [], passo: async (p: PedidoPasso) => {
      pedidos.push({ ...p, mensagens: structuredClone(p.mensagens) });
      const passo = passos.shift() ?? dizer('Fim.');
      if (passo.texto) p.aoTexto?.(passo.texto);
      return passo;
    } });
    assistente = new Assistente({
      deposito, nomeProvedor: (id) => id, prazoConfirmacaoMs: 20, emitir: (m) => saiu.push(m), agora: () => new Date(2026, 11, 30, 21, 5),
      registro: new Registro([
        { nome: 'pintar', titulo: 'Pintar', grupo: 'pc', nivel: 'livre', descricao: 'Muda a cor', parametros: esquema(), executar: () => { cor = 'verde'; return { texto: 'Cor: verde.' }; } },
        { nome: 'ler', titulo: 'Ler', grupo: 'pc', nivel: 'livre', soLeitura: true, descricao: 'Lê', parametros: esquema(), executar: () => ({ texto: 'um texto' }) },
        { nome: 'quebrar', titulo: 'Quebrar', grupo: 'pc', nivel: 'livre', descricao: 'Falha', parametros: esquema(), executar: () => { throw new ErroFerramenta('Não deu.'); } },
      ]),
      provedor: async (id) => cerebro(id), semCensura: () => cerebro('sem-censura'),
    });
  });

  it('disse que mudou sem mudar: ele muda de verdade e não repete a fala', async () => {
    passos = [dizer('Pronto, agora estou verde.'), usar('pintar'), dizer('Mudei para verde.')];
    expect(await falar()).toBe('Pronto, agora estou verde.');
    expect(cor).toBe('verde');
    expect(falado()).toBe('Pronto, agora estou verde.');
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', texto: NADA_FEITO });
  });
  it('se insiste sem fazer, ele corrige na frente da pessoa', async () => {
    passos = [dizer('Pronto, agora estou verde.'), dizer('Fiquei verde, como você pediu.')];
    expect(await falar()).toBe(`Pronto, agora estou verde.\n\n${NAO_FIZ}`);
    expect(falado()).toBe(`Pronto, agora estou verde.\n\n${NAO_FIZ}`);
    expect(pedidos).toHaveLength(2);
  });
  it('contou um resultado que não rodou: o "OK" não deixa o inventado valer', async () => {
    const inventado = 'De novo, código 0, todos os testes passaram.';
    const p = 'roda o npm test de novo';
    passos = [dizer(inventado), dizer('OK')];
    expect(await falar(p)).toBe(`${inventado}\n\n${NAO_RODEI}`);
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', texto: NADA_RODOU });
    passos = [dizer(inventado), dizer('Rodou de novo e passou.')];
    expect(await falar(p)).toBe(`${inventado}\n\n${NAO_RODEI}`);
    passos = [dizer(inventado), usar('pintar'), dizer('Rodei, e desta vez um teste falhou.')];
    expect(await falar(p)).toBe(`${inventado}\n\nAgora rodei de verdade. Rodei, e desta vez um teste falhou.`);
    passos = [dizer(inventado), usar('ler'), dizer('Rodou de novo e passou.')];
    expect(await falar(p)).toBe(`${inventado}\n\n${NAO_RODEI}`);
    passos = [dizer(inventado), dizer('Não consigo rodar: o terminal está desligado.')];
    expect(await falar(p)).toBe(`${inventado}\n\nNão consigo rodar: o terminal está desligado.`);
  });
  it('disse que marcou a tarefa e não marcou: o "OK" não basta', async () => {
    const mentira = 'Marquei como feita a tarefa "Comprar arroz".';
    passos = [dizer(mentira), dizer('OK')];
    expect(await falar('já comprei o arroz')).toBe(`${mentira}\n\n${NAO_FIZ}`);
    expect(JSON.stringify(pedidos[1]!.mensagens.at(-1))).not.toContain('responda só OK');
    passos = [dizer(mentira), usar('pintar'), dizer('Marquei.')];
    expect(await falar('já comprei o arroz')).toBe(mentira);
  });
  it('só leu e disse que salvou: ganha uma chance, e se insistir a pessoa fica sabendo', async () => {
    const claro = 'O texto está bom. Fiz a revisão e salvei a versão revisada no arquivo.';
    passos = [usar('ler'), dizer(claro), usar('pintar'), dizer('Salvei no arquivo.')];
    expect(await falar('revisa o churrasco.txt')).toBe(claro);
    expect(pedidos[2]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', texto: SO_LEU });
    passos = [usar('ler'), dizer(claro), dizer('Pronto, está salvo no arquivo.')];
    expect(await falar('revisa o churrasco.txt')).toBe(`${claro}\n\n${SO_LI}`);
    passos = [usar('ler'), dizer(claro), dizer('O arquivo ficou como estava.')];
    expect(await falar('revisa o churrasco.txt')).toBe(`${claro}\n\nO arquivo ficou como estava.`);
  });
  it.each([
    ['Vou trocar a porta. Deixei pronto. Config ficou assim: porta 8080.', 'no config.json muda a porta pra 8080 e desliga o debug', true],
    ['Pronto, adicionei a linha.', 'coloca mais um gasto: dia 28', true],
    ['A porta é a 3000.', 'qual porta está no config.json?', false],
    ['Abri o contrato: a multa é de 2%.', 'abre o contrato.pdf e resume', false],
    ['Quer que eu troque só a porta?', 'muda a porta do config.json', false],
    ['Não mudei: já estava em 8080.', 'muda a porta do config.json pra 8080', false],
  ])('só leu. Disse que mudou? %s', (r, p, sim) => expect(disseQueMudou(r, p)).toBe(sim));
  it.each([['Salvei em D:\\x\\notas.csv.', true], ['Não salvei nada no arquivo.', false], ['Li o arquivo e está tudo certo.', false], ['Quer que eu salve no arquivo?', false], ['```\nsalvei no arquivo\n```', false]])('disse que salvou? %s', (t, sim) => expect(disseQueSalvou(t, 'revisa')).toBe(sim));
  // A primeira é de um qwen3.5:4b de verdade, que parou aí.
  it.each(['Vou ler a página 6 do arquivo visitas-14.pdf para te mostrar o que tem ali.', 'Claro! Vou olhar isso agora.', 'Vou verificar. Um momento...', 'Achei o arquivo. Agora vou abrir a página 9', 'Deixa eu dar uma olhada na agenda.', "Let me check the file.", "Sure, I'll read page 6."])('só prometeu: %s', (t) => expect(soPrometeu(t)).toBe(true));
  it.each([
    'Vou ler. A página 6 mostra 390 visitas na quinta.', 'Vou procurar em qual pasta?', 'Vou olhar o preço todos os dias e te aviso.', 'Vou conferir quando você voltar.', 'Não vou ler esse arquivo.', 'Você vai ver o mar.', 'Quinta teve 390 visitas.',
    'Vou sentir saudade.', 'Combinado, amanhã vou ver isso.', '', `${'A página fala de visitas e de quem passou. '.repeat(8)}Vou ler mais.`,
  ])('não só prometeu: %s', (t) => expect(soPrometeu(t)).toBe(false));
  it('disse que ia ler e parou: ganha uma chance de fazer, uma vez só', async () => {
    const vou = 'Vou ler a página 6 para te mostrar.';
    passos = [dizer(vou), usar('ler'), dizer('Quinta teve 390 visitas.')];
    expect(await falar('o que mostra o gráfico?')).toBe(`${vou}\n\nQuinta teve 390 visitas.`);
    expect(falado()).toBe(`${vou}\n\nQuinta teve 390 visitas.`);
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'usuario', texto: FACA_AGORA });
    [pedidos, passos] = [[], [dizer(vou), dizer('Vou olhar agora.')]];
    expect(await falar('e o da página 7?')).toBe(`${vou}\n\nVou olhar agora.`);
    expect(pedidos).toHaveLength(2);
  });
  it('se a ferramenta falha, conta o que houve', async () => {
    passos = [dizer('Pronto, agora estou verde.'), usar('quebrar'), dizer('Não consegui mudar a cor.')];
    expect(await falar()).toBe('Pronto, agora estou verde.\n\nNão consegui mudar a cor.');
  });
  it('alarme falso não aparece, e o aviso do app não fica na conversa', async () => {
    passos = [dizer('Anotei mentalmente, que dia bonito!'), dizer('OK')];
    expect(await falar('que dia lindo hoje')).toBe('Anotei mentalmente, que dia bonito!');
    await falar('me conta uma curiosidade sobre o mar');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).not.toContain('Aviso do app');
  });
  it('se age e não diz nada, a pessoa lê o que a ferramenta fez', async () => {
    passos = [usar('pintar'), dizer('')];
    expect(await falar()).toBe('Cor: verde.');
    passos = [usar('quebrar'), dizer('')];
    expect(await falar()).toBe('Fiquei sem resposta para isso.');
  });
  it('quem usou a ferramenta não passa por isso', async () => {
    passos = [usar('pintar'), dizer('Mudei para verde.')];
    expect(await falar()).toBe('Mudei para verde.');
    expect(pedidos).toHaveLength(2);
  });
});

describe('as horas', () => {
  const agora = new Date(2026, 11, 30, 21, 5);
  it.each(['que horas são?', 'e agora, que horas são aí?', 'sabe que horas são agora', 'me diz as horas', 'pode me dizer a hora certa por favor', 'que dia é hoje?', 'que dia da semana é hoje', 'me fala que horas são'])('sem IA: %s', (t) => { expect(interpretar(t, agora)?.acao).toBe('que_horas'); });
  it('em outra cidade, leva a cidade', () => { expect(interpretar('que horas são em Tóquio?', agora)).toEqual({ acao: 'que_horas', args: { lugar: 'Tóquio' } }); });
  it.each(['que horas são em Xique-Xique?', 'que horas é a reunião?', 'que horas são boas para postar', 'que horas começa o jogo'])('não é a hora daqui: %s', (t) => { expect(interpretar(t, agora)?.acao).not.toBe('que_horas'); });
});
