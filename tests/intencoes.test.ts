import { describe, expect, it } from 'vitest';
import { extrairQuando, falarQuando } from '../nucleo/datas';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import { ehEco, normalizar, paraFalar, pedeSilencio, emFrases, comecoParecido, separarAtivacao } from '../nucleo/texto';

// quarta-feira, 30/12/2026, 10:00
const agora = new Date(2026, 11, 30, 10, 0, 0);
const p = (t: string) => interpretar(t, agora);
const em = (d: number, mes: number, h: number, m = 0, ano = 2026) => new Date(ano, mes - 1, d, h, m, 0, 0).toISOString();

describe('texto', () => {
  it('normaliza sem mudar o tamanho', () => {
    const t = 'Às três, AÇÃO já!';
    expect(normalizar(t)).toBe('as tres, acao ja!');
    expect(normalizar(t)).toHaveLength(t.length);
  });
  it('reconhece a ativação só no começo', () => {
    expect(separarAtivacao('Ei Menoli, abre o YouTube', 'Menoli')).toEqual({ chamou: true, resto: 'abre o YouTube' });
    expect(separarAtivacao('o canal do Menoli é legal', 'Menoli').chamou).toBe(false);
    expect(separarAtivacao('Menolino chegou', 'Menoli').chamou).toBe(false);
  });
});

describe('datas', () => {
  const casos: Array<[string, string, string]> = [
    ['gravar daqui a 10 minutos', em(30, 12, 10, 10), 'gravar'],
    ['tirar o bolo em meia hora', em(30, 12, 10, 30), 'tirar o bolo'],
    ['reunião amanhã às 9', em(31, 12, 9), 'reunião'],
    ['gravar às 15h30', em(30, 12, 15, 30), 'gravar'],
    ['ligar pra Ana às 8', em(31, 12, 8), 'ligar pra Ana'],
    ['dentista sexta às três da tarde', em(1, 1, 15, 0, 2027), 'dentista'],
    ['almoço ao meio-dia', em(30, 12, 12), 'almoço'],
    ['live às 7 e meia da noite', em(30, 12, 19, 30), 'live'],
    ['ligar pro contador às quatro', em(30, 12, 16), 'ligar pro contador'],
    ['reunião amanhã às 3', em(31, 12, 15), 'reunião'],
    ['me acorda amanhã às 5', em(31, 12, 5), 'me acorda'],
    ['voo às quatro da manhã', em(31, 12, 4), 'voo'],
    ['voo amanhã às 04:00', em(31, 12, 4), 'voo'],
    ['voo às três da madrugada', em(31, 12, 3), 'voo'],
  ];
  it.each(casos)('%s', (t, quando, resto) => {
    const q = extrairQuando(t, agora);
    expect(q?.quando.toISOString()).toBe(quando);
    expect(q?.resto).toBe(resto);
  });
  it('não inventa horário', () => {
    expect(extrairQuando('comprar 3 pães', agora)).toBeNull();
    expect(extrairQuando('gravar às 99h', agora)).toBeNull();
  });
  it('fala a data de um jeito natural', () => {
    expect(falarQuando(new Date(2026, 11, 30, 15, 0), agora)).toBe('hoje às 15h');
    expect(falarQuando(new Date(2026, 11, 31, 9, 5), agora)).toBe('amanhã às 9h05');
    expect(falarQuando(new Date(2027, 0, 2, 8, 0), agora)).toBe('sábado, 02/01, às 8h');
  });
});

describe('conectores', () => {
  it.each([
    ['desliga o conector Contas', 'mudar_conector', { nome: 'Contas', ligar: false }],
    ['liga o conector do GitHub', 'mudar_conector', { nome: 'GitHub', ligar: true }],
    ['quais conectores eu tenho?', 'ver_conectores', {}],
  ])('%s', (t, acao, args) => { expect(p(t)).toEqual({ acao, args }); });
  it('o que vem depois de ligar é para a IA', () => { expect(interpretarVarios('liga o conector do Notion e cria uma nota de comprar tinta', agora)).toBeNull(); });
});

describe('intenções', () => {
  it.each([
    ['abre o YouTube', 'abrir_site', { site: 'youtube' }],
    ['abre o YouTube Studio', 'abrir_site', { site: 'youtube studio' }],
    ['abre o Bloco de Notas', 'abrir_programa', { nome: 'Bloco de Notas' }],
    ['abre o Discord pra mim', 'abrir_programa', { nome: 'Discord' }],
    ['Abre aí o Discord pra gente, por favor.', 'abrir_programa', { nome: 'Discord' }],
    ['abre pra mim o Discord', 'abrir_programa', { nome: 'Discord' }],
    ['abre o YouTube pra mim', 'abrir_site', { site: 'youtube' }],
    ['abre o arquivo que você acabou de criar no meu desktop', 'abrir_criado', {}],
    ['Abre o arquivo padaria.html, que foi você mesmo que criou. Ele está localizado na minha área de trabalho.', 'abrir_criado', { busca: 'padaria.html' }],
    ['abre o site da padaria que você criou', 'abrir_criado', { busca: 'padaria' }],
    ['abre a página que você fez', 'abrir_criado', { busca: 'html' }],
    ['abre a pasta que você criou', 'abrir_criado', { busca: 'pasta' }],
    ['abre o padaria.html', 'abrir_arquivo', { caminho: 'padaria.html' }],
    ['abre o relatório final.pdf', 'abrir_arquivo', { caminho: 'relatório final.pdf' }],
    ['abre o arquivo contrato', 'abrir_arquivo', { caminho: 'contrato' }],
    ['abre a planilha gastos', 'abrir_arquivo', { caminho: 'gastos' }],
    ['abre OBS', 'abrir_programa', { nome: 'OBS' }],
    ['abre agenda', 'abrir_site', { site: 'agenda' }],
    ['abre o site do YouTube aí', 'abrir_site', { site: 'youtube' }],
    ['abre o Discord aí pra gente', 'abrir_programa', { nome: 'Discord' }],
    ['abre o Discord para mim por favor', 'abrir_programa', { nome: 'Discord' }],
    ['abre o Discord pra nós, pfv', 'abrir_programa', { nome: 'Discord' }],
    ['abre o Discord aí, por gentileza', 'abrir_programa', { nome: 'Discord' }],
    ['abre o Discord agora', 'abrir_programa', { nome: 'Discord' }],
    ['abre o Discord rapidinho pra mim', 'abrir_programa', { nome: 'Discord' }],
    ['Abre o Discord pra mim agora, por favor.', 'abrir_programa', { nome: 'Discord' }],
    ['abre aí o Discord', 'abrir_programa', { nome: 'Discord' }],
    ['abre ai o Discord', 'abrir_programa', { nome: 'Discord' }],
    ['abre lá o Discord', 'abrir_programa', { nome: 'Discord' }],
    ['abre aí pra mim o Discord', 'abrir_programa', { nome: 'Discord' }],
    ['pode abrir o Discord?', 'abrir_programa', { nome: 'Discord' }],
    ['você pode abrir o Discord pra mim?', 'abrir_programa', { nome: 'Discord' }],
    ['dá pra abrir o Discord?', 'abrir_programa', { nome: 'Discord' }],
    ['inicia o programa Discord aí', 'abrir_programa', { nome: 'Discord' }],
    ['Abre o Agora', 'abrir_programa', { nome: 'Agora' }],
    ['abre o agora', 'abrir_programa', { nome: 'agora' }],
    ['abre o Jornal Agora', 'abrir_programa', { nome: 'Jornal Agora' }],
    ['abre AI Studio', 'abrir_programa', { nome: 'AI Studio' }],
    ['pesquisa receita de bolo pra mim', 'pesquisar_na_web', { termo: 'receita de bolo' }],
    ['pesquisa aí pra gente no Google sobre Three.js, por favor', 'pesquisar', { termo: 'Three.js' }],
    ['pode pesquisar o que está passando agora?', 'pesquisar_na_web', { termo: 'o que está passando agora' }],
    ['anota pra mim que o café acabou', 'anotar', { texto: 'o café acabou' }],
    ['cria uma tarefa de comprar presente pra mim', 'criar_tarefa', { texto: 'comprar presente pra mim' }],
    ['anota comprar presente pra mim', 'anotar', { texto: 'comprar presente pra mim' }],
    ['pesquisa sobre Three.js', 'pesquisar_na_web', { termo: 'Three.js' }],
    ['quanto tem de placa livre?', 'estado_pc', {}],
    ['como tá o meu PC', 'estado_pc', {}],
    ['cria uma tarefa de editar o vídeo', 'criar_tarefa', { texto: 'editar o vídeo' }],
    ['terminei a tarefa de editar o vídeo', 'concluir_tarefa', { texto: 'editar o vídeo' }],
    ['quais são minhas tarefas', 'listar_tarefas', {}],
    ['anota que a senha do café é grátis', 'anotar', { texto: 'a senha do café é grátis' }],
    ['como tá meu dia', 'meu_dia', {}],
    ['que horas são?', 'que_horas', {}],
    ['pede pro Claude criar um site de barbearia', 'mandar_servico', { pedido: 'criar um site de barbearia', agente: 'claude-code' }],
  ])('%s', (t, acao, args) => expect(p(t)).toEqual({ acao, args }));
  it('cria lembrete com horário', () => {
    expect(p('me lembra de gravar às 15h')).toEqual({ acao: 'criar_lembrete', args: { texto: 'gravar', quando: em(30, 12, 15) } });
    expect(p('me lembra amanhã às 9 de ligar pro banco')).toEqual({ acao: 'criar_lembrete', args: { texto: 'ligar pro banco', quando: em(31, 12, 9) } });
  });
  it('pede horário quando falta', () => expect(p('me lembra de beber água')).toEqual({ acao: 'criar_lembrete', args: { texto: 'beber água' } }));
  it.each(['abre aí pra gente', 'abre pra mim', 'abre aí, por favor', 'abre agora', 'pesquisa pra mim', 'anota pra mim', 'abre a apresentação da aula 3', 'abre a planilha de gastos', 'abre os slides da aula'])('sem dizer o quê, não inventa um programa: %s', (t) => expect(p(t)).toBeNull());
  it('lembrete para a pessoa mantém o texto', () => expect(p('me lembra de comprar presente pra mim às 15h')).toEqual({ acao: 'criar_lembrete', args: { texto: 'comprar presente pra mim', quando: em(30, 12, 15) } }));
  it('deixa conversa livre para a IA', () => {
    for (const t of ['me conta uma piada', 'qual a capital da França', '']) expect(p(t)).toBeNull();
  });
});

describe('nome escolhido pela pessoa', () => {
  it.each([
    ['me noli abre o google', 'Menoli', 'abre o google'],
    ['Menolli, que horas são', 'Menoli', 'que horas são'],
    ['ei sexta-feira, resumo do dia', 'Sexta Feira', 'resumo do dia'],
    ['Zé, toca aí', 'Zé', 'toca aí'],
  ])('%s', (t, nome, resto) => expect(separarAtivacao(t, nome)).toEqual({ chamou: true, resto }));
  it('não quebra com símbolos no nome', () => expect(separarAtivacao('a+b (c', 'a+b (').chamou).toBe(false));
});

describe('voz', () => {
  it('separa eco de interrupção', () => {
    const fala = 'Você tem duas tarefas: editar o vídeo e gravar a chamada.';
    expect(ehEco('duas tarefas editar o vídeo', fala)).toBe(true);
    expect(ehEco('para, abre o navegador', fala)).toBe(false);
  });
  it('entende pedido de silêncio', () => {
    expect(pedeSilencio('Chega!')).toBe(true);
    expect(pedeSilencio('para amanhã')).toBe(false);
  });
  it('limpa a resposta para falar', () => {
    expect(paraFalar('**Pronto.**\n- veja [o guia](https://a.b/c)\n```js\nx()\n```')).toBe('Pronto. veja o guia.');
    expect(paraFalar('abre https://x.com/abc')).toBe('abre o link na tela');
  });
});

describe('mais intenções', () => {
  it.each([
    ['marca dentista amanhã às 9', { acao: 'criar_compromisso', args: { titulo: 'Dentista', inicio: em(31, 12, 9) } }],
    ['lembra que eu prefiro café sem açúcar', { acao: 'lembrar_fato', args: { texto: 'eu prefiro café sem açúcar' } }],
    ['lembra de mim que eu tenho alergia a camarão', { acao: 'lembrar_fato', args: { texto: 'eu tenho alergia a camarão' } }],
    ['lembra de mim que toda sexta eu jogo bola', { acao: 'lembrar_fato', args: { texto: 'toda sexta eu jogo bola' } }],
    ['não esquece que eu sou canhoto', { acao: 'lembrar_fato', args: { texto: 'eu sou canhoto' } }],
    ['me lembra todo dia às 8 de tomar água', { acao: 'criar_lembrete', args: { texto: 'tomar água', quando: em(31, 12, 8), repetir: 'diario' } }],
    ['me lembra toda sexta às 18h de fazer backup', { acao: 'criar_lembrete', args: { texto: 'fazer backup', quando: em(1, 1, 18, 0, 2027), repetir: 'semanal' } }],
    ['acha o arquivo contrato', { acao: 'buscar_arquivos', args: { termo: 'contrato' } }],
    ['cancela o lembrete de gravar', { acao: 'cancelar_lembrete', args: { texto: 'gravar' } }],
    ['desfaz isso', { acao: 'desfazer', args: {} }],
    ['manda pro opencode: arrumar os testes', { acao: 'mandar_servico', args: { pedido: 'arrumar os testes', agente: 'opencode' } }],
  ])('%s', (t, r) => expect(p(t)).toEqual(r));
  it('divide pedidos compostos só quando entende todos', () => {
    expect(interpretarVarios('abre o YouTube e me lembra de gravar às 15h', agora)?.map((x) => x.acao)).toEqual(['abrir_site', 'criar_lembrete']);
    const tarefas = (t: string) => interpretarVarios(t, agora)?.map((x) => [x.acao, x.args.texto]);
    expect(tarefas('cria uma tarefa de ligar pro contador e outra de pagar a luz')).toEqual([['criar_tarefa', 'ligar pro contador'], ['criar_tarefa', 'pagar a luz']]);
    expect(tarefas('cria uma tarefa de ligar pro contador, outra de pagar a luz e mais uma outra tarefa de lavar o carro')).toEqual([['criar_tarefa', 'ligar pro contador'], ['criar_tarefa', 'pagar a luz'], ['criar_tarefa', 'lavar o carro']]);
    expect(tarefas('me lembra às 15h de gravar e outro às 18h de editar')).toEqual([['criar_lembrete', 'gravar'], ['criar_lembrete', 'editar']]);
    expect(tarefas('cria uma tarefa de comprar uma mesa e outra cadeira')).toEqual([['criar_tarefa', 'comprar uma mesa e outra cadeira']]);
    expect(interpretarVarios('todo dia às 8h me lembra de beber água', agora)).toEqual(interpretarVarios('me lembra todo dia às 8h de beber água', agora));
    expect(interpretarVarios('amanhã às 9h, me lembra de ligar pro banco', agora)).toEqual(interpretarVarios('me lembra amanhã às 9h de ligar pro banco', agora));
    expect(interpretarVarios('cria uma tarefa de comprar pão e leite', agora)).toEqual([{ acao: 'criar_tarefa', args: { texto: 'comprar pão e leite' } }]);
    expect(interpretarVarios('que horas são e me conta uma piada', agora)).toBeNull();
    expect(interpretarVarios('abre o google e diz uma piada', agora)).toBeNull();
  });
});

describe('pedidos com mais de uma frase', () => {
  const agora = new Date(2026, 11, 30, 10, 0);
  it('não ignora o resto quando só entende o começo', () => {
    expect(interpretarVarios('quais tarefas eu tenho? escolha a mais urgente e marque para amanhã às 10h na agenda', agora)).toBeNull();
    expect(interpretarVarios('olha as minhas tarefas e me diz qual delas é a mais urgente de todas', agora)).toBeNull();
  });
  it('junta duas frases que são dois comandos', () => {
    expect(interpretarVarios('Cria a tarefa revisar o texto. Quais são minhas tarefas?', agora)?.map((p) => p.acao)).toEqual(['criar_tarefa', 'listar_tarefas']);
  });
  it('mantém a nota de duas frases inteira', () => {
    const p = interpretarVarios('Anota que o teste passou. O cliente gostou', agora);
    expect(p).toHaveLength(1);
    expect(JSON.stringify(p)).toContain('gostou');
  });
});

it('entende o estado do PC mesmo com o reconhecimento de voz trocando palavras', () => {
  for (const t of ['como este é o meu computador?', 'como está o meu computador', 'como tá meu pc']) expect(interpretarVarios(t, agora)?.[0]?.acao).toBe('estado_pc');
  expect(interpretarVarios('como limpar meu computador', agora)).toBeNull();
});

describe('dividir a resposta para falar', () => {
  it('não perde texto e não corta número', () => {
    const t = 'Oi! Seu PC usa 3.5 GB. Posso abrir programas, criar tarefas, procurar arquivos, marcar compromissos, ver o clima, contar o que mudou no seu PC, desfazer o que fiz e avisar na hora certa.';
    const f = emFrases(t);
    expect(f.join(' ')).toBe(t);
    expect(f.length).toBeGreaterThan(1);
    expect(Math.max(...f.map((x) => x.length))).toBeLessThanOrEqual(165);
  });
  it('aguenta texto vazio e palavra enorme', () => { expect(emFrases(' ')).toEqual([]); expect(emFrases('a'.repeat(400)).join('')).toHaveLength(400); });
});

describe('nome mal transcrito pela voz', () => {
  it.each([
    ['Manoli, tudo bem?', 'tudo bem?'], ['Me não li, tudo bem?', 'tudo bem?'], ['Minha oli, que horas são?', 'que horas são?'],
    ['Ô Menoli, como está meu PC?', 'como está meu PC?'], ['tudo bem, Menoli?', 'tudo bem'], ['Oi Menole', ''], ['E Menoli, que horas são?', 'que horas são?'], ['Menoli, e que horas são?', 'que horas são?'], ['Menor lhe, tudo bem?', 'tudo bem?'],
  ])('%s chama', (t, resto) => expect(separarAtivacao(t, 'Menoli')).toEqual({ chamou: true, resto }));
  it.each([
    'melhor deixar para depois', 'me ouve agora', 'menos barulho aí', 'menina, vem cá', 'me ligue mais tarde', 'manual do carro', 'mais um minuto',
    'eu vi o vídeo do Menoli', 'o Menoli é legal', 'animal bonito', 'não me diga', '',
  ])('%s não chama', (t) => expect(separarAtivacao(t, 'Menoli').chamou).toBe(false));
  it('aprende como o nome sai na voz da pessoa', () => {
    expect(separarAtivacao('Mendo ali, tudo bem?', 'Menoli').chamou).toBe(false);
    expect(separarAtivacao('Mendo ali, tudo bem?', 'Menoli', ['Mendo ali'])).toEqual({ chamou: true, resto: 'tudo bem?' });
    expect(separarAtivacao('Zeh, toca aí', 'Zoe', ['Zeh oi']).chamou).toBe(false);
  });
  it.each(['cria um cartaz com a palavra MENOLI', 'faz uma camiseta com o nome Menoli', 'cria uma placa escrito "Menoli"', 'cria um cartaz escrito Menoli', 'faz um letreiro dizendo Menoli', 'pesquisa sobre Menoli'])('%s: o nome faz parte do pedido', (t) => expect(separarAtivacao(t, 'Menoli')).toEqual({ chamou: false, resto: t }));
  it('no fim, o nome ainda chama', () => {
    expect(separarAtivacao('lê o que está escrito Menoli', 'Menoli')).toEqual({ chamou: true, resto: 'lê o que está escrito' });
    expect(separarAtivacao('abre o Chrome Menoli', 'Menoli')).toEqual({ chamou: true, resto: 'abre o Chrome' });
    expect(separarAtivacao('lê essa frase, Menoli', 'Menoli').chamou).toBe(true);
    expect(separarAtivacao('Menoli, cria um cartaz com a palavra Menoli', 'Menoli')).toEqual({ chamou: true, resto: 'cria um cartaz com a palavra Menoli' });
  });
  it('nome curto só vale igual', () => expect(separarAtivacao('Zeca chegou', 'Zé').chamou).toBe(false));
});

describe('o nome dito de vários jeitos', () => {
  it.each(['Menóli', 'Menôli', 'Menori', 'Menore', 'Monoli', 'Manoli', 'Minóri', 'Benoli', 'Venoli', 'Enoli', 'Noli', 'Nóli', 'Mendoli', 'Menolis', 'Menolim', 'Menuli', 'Meloni', 'Emenoli', 'Me noli', 'Menor e', 'Ei Menori'])('"%s, abre o Chrome" chama', (t) =>
    expect(separarAtivacao(`${t}, abre o Chrome`, 'Menoli')).toEqual({ chamou: true, resto: 'abre o Chrome' }));
  it.each(['deixa as letras menores', 'Menores de 18 não entram', 'Menor e mais barato', 'Menor que isso', 'Menos um', 'Melhor eu ir', 'Menino chegou', 'Memória do computador', 'Manolo chegou', 'Minoria das pessoas', 'Meu nome é Vitor', 'Manual do carro', 'Não li o texto', 'Mano, liga lá', 'Monitor novo', 'Menorzinho', 'No link da descrição', 'Meloni venceu a eleição', 'Emanuele ligou'])('"%s" não chama', (t) =>
    expect(separarAtivacao(t, 'Menoli').chamou).toBe(false));
  it('vale para outros nomes', () => {
    expect(separarAtivacao('Jarbis, que horas são?', 'Jarvis').chamou).toBe(true);
    expect(separarAtivacao('Já vi esse filme', 'Jarvis').chamou).toBe(false);
  });
  it('sugere o começo da frase só quando ele lembra o nome', () => {
    expect(comecoParecido('Menote, abre o Chrome', 'Menoli')).toBe('Menote');
    expect(comecoParecido('eu vou sair agora', 'Menoli')).toBe('');
  });
});

describe('abrir sem dizer o quê', () => {
  it('frase comprida sobre o que ele criou ainda é um pedido só', () => {
    const agora = new Date();
    expect(interpretarVarios('abre o arquivo que você acabou de criar no meu desktop agora por favor', agora)).toEqual([{ acao: 'abrir_criado', args: {} }]);
    expect(interpretarVarios('Abre o arquivo padaria.html, que foi você mesmo que criou. Ele está localizado na minha área de trabalho.', agora)).toEqual([{ acao: 'abrir_criado', args: { busca: 'padaria.html' } }]);
    expect(interpretarVarios('Abre o arquivo que você criou. Depois muda a cor dele.', agora)).toBeNull();
  });
  it('é a conversa que diz, então quem responde é a IA', () => {
    for (const t of ['abre o arquivo, sim', 'abre ele', 'abre isso aí', 'abre o arquivo', 'abre a foto do gato', 'abre o html que você fez e muda a cor pra azul']) expect(interpretar(t, new Date()), t).toBeNull();
  });
});

describe('lembra, sem ser lembrete', () => {
  it.each(['lembra: nesta conversa a palavra é ABACAXI', 'Lembre: o projeto usa pnpm', 'lembra, nesta conversa a gente só fala inglês', 'lembra nessa conversa que o cliente é a Ana'])('%s vai para a IA', (t) => {
    expect(interpretar(t, new Date(2026, 9, 1, 10))).toBeNull();
  });
  it.each(['lembra: dentista às 15h', 'me lembra: pagar a luz', 'lembra de pagar a luz', 'lembrete: pagar a luz'])('%s continua lembrete', (t) => {
    expect(interpretar(t, new Date(2026, 9, 1, 10))).toMatchObject({ acao: 'criar_lembrete' });
  });
});

describe('lista de compras e de tarefas', () => {
  it('uma lista que a IA precisa pensar não vira tarefa', () => {
    for (const t of ['faz uma lista de tarefas para organizar uma festa', 'monta uma lista de tarefas com as etapas da mudança', 'faz uma lista de tarefas do projeto']) expect(interpretarVarios(t, new Date(2026, 11, 30, 10)), t).toBeNull();
  });
  const agora = new Date(2026, 11, 30, 10, 0);
  const itens = (t: string) => interpretarVarios(t, agora)?.map((p) => (p.acao === 'criar_tarefa' ? p.args.texto : p.acao)) ?? null;
  it.each([
    ['cria uma lista de compras com arroz, feijão e café', ['Comprar arroz', 'Comprar feijão', 'Comprar café']],
    ['coloca pilha e pão de queijo na lista de compras', ['Comprar pilha', 'Comprar pão de queijo']],
    ['coloca comprar pilha e ligar pro contador na lista de tarefas', ['Comprar pilha', 'Ligar pro contador']],
    ['põe leite na lista', ['Leite']],
    ['adiciona comprar pão na lista', ['Comprar pão']],
    ['adiciona ligar pro João e Maria na minha lista de tarefas', ['Ligar pro João e Maria']],
  ])('%s', (t, sim) => expect(itens(t)).toEqual(sim));
  it('"não esquece que" com data é da agenda, e não da memória', () => expect(interpretarVarios('não esquece que amanhã tem dentista às 15h', agora)).toBe(null));
  it('com arquivo, ou outro pedido junto, não é com a regra', () => {
    for (const t of ['cria uma lista de compras com arroz e café em um arquivo txt', 'cria uma lista de compras com arroz e me avisa amanhã', 'cria uma lista de compras', 'cria uma lista de compras para um churrasco de 10 pessoas', 'cria uma lista de compras com o que falta para um bolo', 'faz uma lista de compras com ingredientes de lasanha', 'cria uma lista de compras com carne e pão para um churrasco']) expect(itens(t)?.some((x) => String(x).startsWith('Comprar')) ?? false, t).toBe(false);
  });
});
