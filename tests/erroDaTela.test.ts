import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Copiados } from '../nucleo/copiados';
import { Deposito } from '../nucleo/deposito';
import { limparErroParaPesquisa, pedidoDeErro } from '../nucleo/erroDaTela';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeCopiados } from '../nucleo/ferramentas/copiados';
import { ferramentasDeTela } from '../nucleo/ferramentas/tela';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import { ErroProvedor, type Passo, type PedidoPasso } from '../nucleo/provedores/tipos';
import { paraFalar } from '../nucleo/texto';
import { OlhosDoPc, type Janela } from '../servidor/tela';
import { partes } from '../nucleo/marcas';

describe('o que é pedido de erro', () => {
  it.each(['que erro é esse?', 'Que erro é esse aqui na minha tela?', 'resolve esse erro', 'me ajuda com esse erro que apareceu', 'me ajuda a resolver esse erro, por favor', 'olha esse erro na minha tela', 'o que significa esse erro', 'como eu resolvo esse erro?', 'apareceu um erro aqui', 'deu erro', 'por que tá dando esse erro?', 'explica essa mensagem de erro', 'pesquisa esse erro'])('"%s" olha a tela', (t) => expect(pedidoDeErro(t)).toBe('tela'));
  it.each(['resolve o erro do login no site', 'qual foi o maior erro da sua vida', 'cria uma tarefa de resolver esse erro', 'erro', 'foi um erro meu', 'e agora?', 'não funcionou', 'olha de novo', 'pesquisa erro 404 no nginx', ''])('"%s" não', (t) => expect(pedidoDeErro(t)).toBeNull());
  it.each(['que erro é esse que eu copiei', 'explica o erro que eu copiei', 'o erro que eu copiei'])('"%s" usa o copiado', (t) => expect(pedidoDeErro(t)).toBe('copiado'));
  it('com o texto do erro junto, não olha a tela', () => {
    expect(pedidoDeErro('que erro é esse: TypeError: x is not a function')).toBe('escrito');
    expect(pedidoDeErro('que erro é esse?', { trouxe: true })).toBe('escrito');
  });
  it('depois de um erro, continua sem olhar, a não ser que peça', () => {
    const o = { aberto: true };
    for (const t of ['e agora?', 'não funcionou', 'Tentei e não funcionou.', 'já fiz isso, mas não deu certo', 'continua dando o mesmo erro', 'não funcionou, deu acesso negado', 'o que eu faço agora?']) expect(pedidoDeErro(t, o)).toBe('seguir');
    for (const t of ['olha de novo', 'não funcionou, olha a tela de novo', 'deu outro erro', 'que erro é esse?']) expect(pedidoDeErro(t, o)).toBe('tela');
    expect(pedidoDeErro('pesquisa esse erro', o)).toBe('pesquisar');
    for (const t of ['me conta uma piada', 'que horas são', 'obrigado']) expect(pedidoDeErro(t, o)).toBeNull();
  });
  it('nenhum comando pronto rouba essas frases', () => {
    for (const t of ['que erro é esse?', 'resolve esse erro', 'me ajuda com esse erro que apareceu', 'o erro que eu copiei', 'e agora?', 'não funcionou', 'olha de novo']) expect(interpretar(t, new Date())).toBeNull();
  });
});

describe('o que vai para a pesquisa', () => {
  it.each([
    ['C:\\Users\\João Silva\\Meus Projetos\\site\\app.js: Cannot find module "vite"', ['João', 'Silva', 'Projetos', 'app.js'], 'Cannot find module "vite"'],
    ['EPERM: operation not permitted, open C:\\Users\\João Silva', ['João', 'Silva'], 'EPERM: operation not permitted, open'],
    ['ENOENT: no such file or directory, open \'/home/maria/segredos/a.txt\'', ['maria', 'segredos'], 'ENOENT: no such file or directory, open'],
    ['C:\\Users\\Rita não carregou', ['Rita'], 'não carregou'],
    ['error at /Users/Ana Paula/dev/x.ts:10 SyntaxError', ['Ana', 'Paula'], 'SyntaxError'],
    ['Access denied \\\\servidor-casa\\fotos\\2024 0x80070005', ['servidor', 'fotos'], '0x80070005'],
    ['falha ao enviar para maria.souza@empresa.com.br: SMTP 550', ['maria', 'empresa'], 'SMTP 550'],
    ['connect ECONNREFUSED 192.168.0.15:5432', ['192', '5432'], 'connect ECONNREFUSED'],
    ['timeout fe80::1ff:fe23:4567:890a and 2001:db8::1', ['fe80', '2001'], 'timeout'],
    ['Access denied for user \'vitoria\'@\'localhost\' (using password: YES)', ['vitoria'], 'Access denied'],
    ['Invalid API key: sk-teste-falsa-1234 provided', ['sk-', 'falsa'], 'provided'],
    ['Authorization: Bearer abc.def.ghi 401 Unauthorized', ['abc.def'], '401 Unauthorized'],
    ['password=Segredo123 login failed', ['Segredo123'], 'login failed'],
    ['GET https://conta:senha@api.exemplo.com/v1/clientes/88?token=9 500 Internal Server Error', ['exemplo', 'conta', 'clientes', 'token'], '500 Internal Server Error'],
    ['DESKTOP-A1B2C3D\\carlos não tem permissão', ['DESKTOP', 'carlos'], 'não tem permissão'],
    ['sessão 3f2504e0-4f89-11d3-9a0c-0305e82c3301 expirou', ['3f2504e0'], 'sessão expirou'],
    ['cliente (11) 98765-4321 CPF 123.456.789-09 inválido', ['98765', '123.456'], 'inválido'],
    ['file:///C:/Users/Rita/x.html não carregou', ['Rita', 'x.html'], 'não carregou'],
  ])('%s', (entrada, fora, dentro) => {
    const r = limparErroParaPesquisa(entrada);
    for (const x of fora) expect(r).not.toContain(x);
    expect(r).toContain(dentro);
  });
  it.each(['ERR_MODULE_NOT_FOUND', 'TypeError: Cannot read properties of undefined (reading \'map\')', 'Unexpected token: export', 'HRESULT -2147024891', 'npm ERR! peer react@19.0.0', 'Windows 10.0.26300 erro 0xc000007b', 'TS2345', 'how to center a div css', 'std::vector out of range'])('o que ajuda fica: %s', (t) => expect(limparErroParaPesquisa(t)).toBe(t));
  it('tira o nome da conta e do computador, menos os genéricos', () => {
    expect(limparErroParaPesquisa('Perfil de Joaquina não carregou em pc-da-sala', ['joaquina', 'PC-DA-SALA'])).toBe('Perfil de não carregou em');
    expect(limparErroParaPesquisa('admin user not found', ['admin', 'user', 'x'])).toBe('admin user not found');
  });
  it('só dado pessoal vira nada, e um texto enorme não trava', () => {
    for (const t of ['C:\\Users\\Rita\\x.txt', 'rita@exemplo.com', '10.0.0.1', '   ']) expect(limparErroParaPesquisa(t)).toBe('');
    const antes = performance.now();
    for (const t of ['a b/'.repeat(5000), 'C:\\' + 'a a\\'.repeat(5000), ':a'.repeat(9000), '1.'.repeat(9000), ' '.repeat(50_000), '"'.repeat(9000), 'user "'.repeat(3000), '/a a a a a'.repeat(900)]) limparErroParaPesquisa(t);
    expect(performance.now() - antes).toBeLessThan(1000);
  });
});

describe('na conversa', () => {
  let deposito: Deposito; let a: Assistente; let saidas: DoServidor[]; let passos: Array<Passo | Error>; let pedidos: PedidoPasso[]; let feitos: Array<[string, unknown]>; let fotos: number; let janelas: Janela[];
  const cfg = (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); });
  const chamar = (nome: string, args: object = {}): Passo => ({ texto: '', chamadas: [{ id: '1', nome, args }] });
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const resposta = () => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto;
  const perguntas = () => saidas.filter((s) => s.tipo === 'confirmacao').length;
  const voltou = () => JSON.stringify(pedidos.at(-1)!.mensagens);
  const falsa = (nome: string, soLeitura: boolean, params = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo: 'pc', nivel: 'livre', soLeitura, parametros: esquema(params), executar: (x) => { feitos.push([nome, x]); return { texto: 'ok' }; } });
  const copiados = new Copiados();
  beforeEach(() => {
    deposito = new Deposito(); saidas = []; passos = []; pedidos = []; feitos = []; fotos = 0; janelas = [{ titulo: 'Menoli', programa: 'Menoli' }, { titulo: 'npm run dev', programa: 'WindowsTerminal' }];
    cfg({ cerebro: 'openai', verTela: true, internet: true });
    const olhos = new OlhosDoPc({ cfg: () => deposito.ler().config, aoMudar: () => undefined, sistema: 'win32', tirar: async () => { fotos++; return { monitor: 1, monitores: 1, janelas, foto: 'FOTO' }; } });
    a = new Assistente({
      deposito, nomeProvedor: (i) => i, prazoConfirmacaoMs: 40, nomesPrivados: ['joaquina'],
      registro: new Registro([...ferramentasDeTela(olhos), ...ferramentasDeCopiados({ copiados, existe: true, mostrar: () => undefined, copiar: async () => undefined }), falsa('fechar_programa', false), falsa('pesquisar_na_web', true, { termo: { type: 'string', description: 't', maxLength: 300 } })]),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') setTimeout(() => a.confirmar(m.pedido.id, true)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); const x = passos.shift()!; if (x instanceof Error) throw x; return x; } }),
    });
  });

  it('pergunta, olha uma vez, diz qual é a janela da frente e pede as três partes', async () => {
    passos = [chamar('ver_tela'), dizer('É X.\n\nPor Y.\n\nFaça Z.')];
    await a.falar('1', 'que erro é esse?');
    expect([perguntas(), fotos]).toEqual([1, 1]);
    expect(pedidos[0]!.sistema).toMatch(/três partes curtas[\s\S]*bloco de código/);
    expect(voltou()).toMatch(/Janela da frente: \\"npm run dev\\", do programa WindowsTerminal/);
    expect(resposta()).toContain('Faça Z.');
    passos = [dizer('oi')];
    await a.falar('2', 'conta uma piada');
    expect(pedidos.at(-1)!.sistema).not.toMatch(/três partes/);
  });
  it('não muda nada nesse pedido, nem com "Permitir tudo". Quando a pessoa aceita, valem as regras de sempre', async () => {
    cfg({ autonomo: 'tudo' });
    passos = [chamar('ver_tela'), chamar('fechar_programa'), dizer('Quer que eu feche?'), chamar('fechar_programa'), dizer('Fechei.')];
    await a.falar('1', 'resolve esse erro');
    expect(feitos).toEqual([]);
    expect(voltou()).toMatch(/só explica/);
    await a.falar('2', 'pode fechar');
    expect(feitos).toEqual([['fechar_programa', {}]]);
    passos = [dizer('Tente W.')];
    await a.falar('3', 'não funcionou');
    expect(pedidos.at(-1)!.sistema).toMatch(/continua no erro/);
  });
  it('"não funcionou" não fotografa; "olha de novo" fotografa', async () => {
    passos = [chamar('ver_tela'), dizer('X'), chamar('ver_tela'), dizer('Y'), chamar('ver_tela'), dizer('Z')];
    await a.falar('1', 'que erro é esse?');
    await a.falar('2', 'não funcionou');
    expect(fotos).toBe(1);
    expect(voltou()).toMatch(/não pediu para olhar/);
    await a.falar('3', 'olha de novo');
    expect(fotos).toBe(2);
  });
  it('dois assuntos depois, "e agora?" já não é sobre o erro, e uma conversa nova também esquece', async () => {
    passos = [dizer('X'), dizer('a'), dizer('b'), dizer('c'), dizer('X'), dizer('d')];
    await a.falar('1', 'que erro é esse?'); await a.falar('2', 'conta uma piada'); await a.falar('3', 'conta outra'); await a.falar('4', 'e agora?');
    expect(pedidos.at(-1)!.sistema).not.toMatch(/continua no erro/);
    await a.falar('5', 'que erro é esse?'); a.novaConversa(); await a.falar('6', 'e agora?');
    expect(pedidos.at(-1)!.sistema).not.toMatch(/continua no erro/);
  });
  it('limpa o que a IA pesquisa, também nos pedidos seguintes', async () => {
    passos = [chamar('ver_tela'), chamar('pesquisar_na_web', { termo: 'EPERM open C:\\Users\\Joaquina\\x.js joaquina' }), dizer('X'), chamar('pesquisar_na_web', { termo: 'EPERM joaquina@exemplo.com' }), dizer('Y'), chamar('pesquisar_na_web', { termo: 'joaquina@exemplo.com' }), dizer('Z')];
    await a.falar('1', 'que erro é esse?'); await a.falar('2', 'e em inglês?'); await a.falar('3', 'mais uma vez');
    expect(feitos).toEqual([['pesquisar_na_web', { termo: 'EPERM open' }], ['pesquisar_na_web', { termo: 'EPERM' }]]);
    expect(voltou()).toMatch(/Não pesquisei/);
  });
  it('sem erro nem tela na conversa, a pesquisa passa como veio', async () => {
    passos = [chamar('pesquisar_na_web', { termo: 'o que é 8.8.8.8' }), dizer('X')];
    await a.falar('1', 'me fala do dns do google');
    expect(feitos).toEqual([['pesquisar_na_web', { termo: 'o que é 8.8.8.8' }]]);
  });
  it('"pesquisa esse erro" não procura as palavras "esse erro"', async () => {
    passos = [dizer('X')];
    await a.falar('1', 'pesquisa esse erro');
    expect([feitos.length, pedidos.length]).toEqual([0, 1]);
  });
  it('com a internet desligada, não manda pesquisar', async () => {
    cfg({ internet: false }); passos = [dizer('X')];
    await a.falar('1', 'que erro é esse?');
    expect(pedidos[0]!.sistema).not.toMatch(/só com a mensagem ou o código/);
  });
  it.each([['comandos', /como o Claude Code, o Google Gemini/], ['codex', /não entende imagens.*Claude Code.*cole aqui/]])('%s: diz qual IA escolher, sem gastar um pedido', async (cerebro, diz) => {
    cfg({ cerebro });
    await a.falar('1', 'que erro é esse?');
    expect(resposta()).toMatch(diz);
    expect([pedidos.length, fotos, perguntas()]).toEqual([0, 0, 0]);
  });
  it('com ver a tela desligado ou bloqueado, explica; se já há conversa, a IA tenta com ela', async () => {
    cfg({ verTela: false });
    await a.falar('1', 'que erro é esse?');
    expect(resposta()).toMatch(/desligado.*cole aqui/);
    cfg({ verTela: true, niveis: { ver_tela: 'bloqueada' } });
    await a.falar('2', 'que erro é esse?');
    expect(resposta()).toMatch(/bloqueada/);
    passos = [dizer('oi'), dizer('É X.')];
    await a.falar('3', 'meu código tá com problema'); await a.falar('4', 'resolve esse erro');
    expect(pedidos.at(-1)!.sistema).toMatch(/não consegue ver a tela agora/);
  });
  it('uma fala solta não recebe esse aviso', async () => {
    cfg({ verTela: false }); passos = [dizer('NADA')];
    await a.falar('1', 'que erro é esse?', true);
    expect(saidas.some((s) => s.tipo === 'resposta')).toBe(false);
  });
  it('se o provedor recusar a foto, sugere uma IA que vê', async () => {
    passos = [chamar('ver_tela'), new ErroProvedor('config', 'erro 400')];
    await a.falar('1', 'que erro é esse?');
    expect(resposta()).toMatch(/erro 400.*não entenda imagens.*Gemini/);
  });
  it('colado ou copiado: usa o texto e não olha a tela', async () => {
    cfg({ guardarCopiados: true });
    copiados.guardar('TypeError: x is not a function', new Date());
    passos = [chamar('ver_tela'), dizer('X'), chamar('pegar_copiado'), dizer('Y')];
    await a.falar('1', 'que erro é esse?', false, ['TypeError: colado']);
    expect(fotos).toBe(0);
    await a.falar('2', 'explica o erro que eu copiei');
    expect(voltou()).toMatch(/Conteúdo externo[\s\S]*x is not a function/);
    expect(fotos).toBe(0);
  });
});

it('o comando vira um bloco para copiar e não é lido em voz alta', () => {
  const t = 'Instale de novo.\n\n```powershell\nnpm install\nnpm start\n```\n\nDepois me conte.';
  const p = (texto: string) => ({ tipo: 'paragrafo', trechos: [{ tipo: 'texto', texto }] });
  expect(partes(t)).toEqual([p('Instale de novo.'), { tipo: 'codigo', texto: 'npm install\nnpm start', lingua: 'ps' }, p('Depois me conte.')]);
  expect(partes('Rode:\n```\nnpm i')).toEqual([p('Rode:'), { tipo: 'codigo', texto: 'npm i' }]);
  expect(partes('use ```npm i``` aqui')).toEqual([p('use'), { tipo: 'codigo', texto: 'npm i' }, p('aqui')]);
  expect(paraFalar(t)).toBe('Instale de novo. Depois me conte.');
});
