import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acharCerebro, acharVoz, interpretarAjuste, novoNumero, numeroNaFrase, pedeOutraVoz, VOLUME } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { escolherVideo, ferramentasDoCriador, lerVideos, VIDEOS_FIXOS } from '../nucleo/criador';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeAjuste, soPermitido, type Aparelhos } from '../nucleo/ferramentas/ajustes';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { VOZES } from '../nucleo/vozes';

const agora = new Date(2026, 11, 30, 10, 0);
const lido = (t: string) => { const r = interpretar(t, agora); return r?.acao === 'ajustar' ? `${r.args.opcao}` : r?.acao ?? null; };

describe('entende o pedido sem IA', () => {
  it.each([
    ['fala mais alto', 'volume'], ['fala um pouco mais baixo', 'volume'], ['volume quarenta por cento', 'volume'], ['coloca o volume em 40%', 'volume'], ['aumenta o volume', 'volume'], ['abaixa o volume da sua voz', 'volume'],
    ['fala mais devagar', 'velocidade'], ['fala mais rápido', 'velocidade'], ['coloca a voz 3', 'voz'], ['muda sua voz para homem calmo', 'voz'], ['coloca uma voz de mulher', 'voz'], ['usa a voz do Marius', 'voz'], ['troca de voz para a sete', 'voz'],
    ['ajusta sua voz', 'ver_ajustes'], ['quais vozes você tem?', 'ver_ajustes'], ['o que você consegue mudar?', 'ver_ajustes'], ['toca a prévia da voz homem calmo', 'ouvir_previa'], ['toca as prévias das vozes', 'ouvir_previa'],
    ['tira o apertar pra falar', 'escuta'], ['para de me ouvir', 'mutar'], ['para de me ouvir um pouco', 'mutar'], ['muta o microfone', 'mutar'], ['Mutar o mic', 'mutar'], ['me muta', 'mutar'], ['coloca o microfone no mudo', 'mutar'], ['tira o microfone do mudo', 'mutar'], ['silencia meu microfone', 'mutar'], ['desmuta o microfone', 'mutar'], ['liga o microfone', 'mutar'], ['só me ouve quando eu apertar', 'escuta'], ['me ouve sempre', 'escuta'], ['desliga o microfone', 'mutar'], ['usa o microfone fifine', 'microfone'],
    ['só para se eu falar seu nome', 'interromper'], ['para com qualquer fala', 'interromper'], ['muda seu nome para Jorge', 'nome'], ['quero te chamar de Bia', 'nome'], ['aprende a ouvir o seu nome', 'ensinar_nome'],
    ['aumenta a letra da tela', 'letra'], ['diminui um pouco as letras do app', 'letra'], ['deixa a letra maior aqui', 'letra'], ['as letras da tela maiores', 'letra'], ['letra do app em 125%', 'letra'], ['coloca a letra da tela no normal', 'letra'], ['aumenta o tamanho da letra do Menoli', 'letra'],
    ['muda a cor para azul', 'cor'], ['fica roxo', 'cor'], ['fica maior', 'tamanho'], ['aumenta o núcleo', 'tamanho'], ['aumenta um pouco o brilho', 'brilho'], ['diminui o seu brilho', 'brilho'], ['menos brilho', 'brilho'], ['coloca o brilho em 50%', 'brilho'], ['o brilho tá muito forte', 'brilho'], ['brilha menos', 'brilho'], ['brilho normal', 'brilho'], ['usa o Ollama', 'cerebro'], ['usa o OpenRouter', 'cerebro'], ['usa a NVIDIA', 'cerebro'], ['usa o microfone da webcam', 'microfone'], ['muda a sua voz para a mulher animada', 'voz'], ['troca a IA para o Claude Code', 'cerebro'], ['muda o modelo para sonnet', 'modelo'],
    ['abre junto com o Windows', 'iniciar_com_o_sistema'], ['para de abrir com o Windows', 'iniciar_com_o_sistema'], ['para de citar seu criador', 'citar_criador'], ['volta como estava', 'desfazer'], ['quem te criou?', 'quem_me_criou'],
    ['volta como tava', 'desfazer'], ['coloca a voz grossa', 'tom'], ['troca pra voz mais grossa', 'tom'], ['fala mais grosso', 'tom'], ['fala mais fino', 'tom'], ['abaixa um pouco', 'volume'], ['aumenta um pouco', 'volume'],
    ['voz mais grave', 'tom'], ['tom normal', 'tom'], ['engrossa um pouco a voz', 'tom'], ['fala com a voz um pouco mais fina', 'tom'], ['fala menos fino', 'tom'], ['coloca outra voz mais grave', 'voz'], ['coloca uma voz de homem grave', 'voz'],
    ['deixa a voz sempre pronta', 'voz_pronta'], ['não deixa a voz carregada', 'voz_pronta'], ['libera a placa de vídeo', 'voz_pronta'],
    ['fala devagar', 'velocidade'], ['não precisa apertar pra falar', 'escuta'], ['para de citar o Vitor', 'citar_criador'], ['Pode fazer tudo sem perguntar', 'autonomo'],
    ['deixa meu amigo falar', 'ouvir_convidado'], ['escuta o convidado', 'ouvir_convidado'], ['escuta só a minha voz', 'ouvir_convidado'],
    ['me escuta mesmo sem eu falar seu nome', 'sem_nome'], ['não preciso mais falar seu nome', 'sem_nome'], ['responde sem eu te chamar', 'sem_nome'], ['escuta tudo que eu falar', 'sem_nome'], ['pode me ouvir sem precisar falar o seu nome', 'sem_nome'], ['só responde quando eu te chamar', 'sem_nome'], ['responde só quando eu falar seu nome', 'sem_nome'],
    ['não me corta', 'paciencia'], ['para de me cortar', 'paciencia'], ['você me cortou no meio', 'paciencia'], ['espera eu terminar de falar', 'paciencia'], ['espera mais tempo pra responder', 'paciencia'], ['responde mais rápido', 'paciencia'],
    ['liga o modo sem censura', 'so_com_clique'], ['desliga o modo sem censura', 'desligar_sem_censura'], ['sai do modo sem censura', 'desligar_sem_censura'], ['quero a ia sem censura', 'so_com_clique'], ['volta ao modo normal', 'desligar_sem_censura'], ['volta pro modo normal', 'desligar_sem_censura'], ['desliga a censura', 'so_com_clique'], ['tira a censura', 'so_com_clique'],
    ['para de pedir confirmação', 'autonomo'], ['para de ficar me pedindo autorização toda hora', 'autonomo'], ['ativa o modo autônomo', 'autonomo'], ['liga o modo autônomo por duas horas', 'autonomo'], ['desliga o modo autônomo', 'autonomo'], ['sai do modo autônomo', 'autonomo'], ['não precisa mais me perguntar', 'autonomo'], ['volta a pedir confirmação', 'autonomo'], ['faz tudo sem pedir permissão', 'autonomo'], ['libera a pasta Documentos', 'mudar_pastas'], ['libera acesso a tudo', 'so_com_clique'], ['libera todas as pastas', 'so_com_clique'], ['pergunta antes de fazer qualquer coisa', 'perguntar_antes'],
  ])('%s', (frase, acao) => expect(lido(frase)).toBe(acao));

  it.each([
    ['aumenta a letra', null], ['letra maior', null], ['aumenta a letra do título', null], ['deixa a letra do site maior', null], ['aumenta a letra da tela do celular dele', null],
    ['aumenta o volume do computador', null], ['abaixa o volume do YouTube', null], ['coloca a voz do vídeo no final', null], ['usa o Claude para revisar o projeto inteiro', null], ['qual a cor do céu', null], ['seu nome é qual?', null],
    ['cria uma tarefa de mudar a cor do site', 'criar_tarefa'], ['anota que a voz ficou boa', 'anotar'], ['abre o Windows Media Player', 'abrir_programa'], ['me lembra de aumentar o volume às 15h', 'criar_lembrete'], ['para', null],
    ['não preciso falar com você agora', null], ['eu não quero falar disso', null], ['corta o vídeo no meio', null], ['espera um pouco', null],
    ['tá muito alto', null], ['tá muito lento', null], ['abaixa um pouco o vídeo', null], ['aumenta o brilho da tela', null], ['diminui o brilho do monitor', null], ['deixa a foto com mais brilho', null], ['fala com o Vitor', null], ['deixa a linha mais fina', null], ['corta mais fino', null], ['volta ao normal', null], ['liga o carro autônomo', null], ['faz um site sem pedir cadastro', null], ['para de pedir pizza', null], ['para de perguntar isso pro cliente', null], ['usa uma lista sem filtro repetido no código', null],
  ])('não rouba: %s', (frase, acao) => expect(lido(frase)).toBe(acao));

  it.each([['tá muito alto', 'volume', 'mais baixo'], ['tá muito baixo', 'volume', 'mais alto'], ['tá muito acelerado', 'velocidade', 'mais devagar'], ['tá muito lento', 'velocidade', 'mais rápido']])('logo depois de ele falar: %s', (frase, opcao, valor) => expect(interpretar(frase, agora, true)).toEqual({ acao: 'ajustar', args: { opcao, valor } }));
  it('logo depois de falar, só a queixa muda de sentido', () => { for (const f of ['tá muito quente hoje', 'esse vídeo tá muito alto', 'tá muito bom', 'muito rápido esse computador', 'muito alto esse preço']) expect(interpretar(f, agora, true)).toBeNull(); });

  it('dois ajustes na mesma frase', () => {
    expect(interpretarVarios('coloca a voz 3 e aumenta o volume', agora)?.map((p) => p.args.opcao)).toEqual(['voz', 'volume']);
    expect(interpretarVarios('cria uma tarefa de comprar pão e coloca na geladeira', agora)).toHaveLength(1);
  });
});

describe('números e nomes falados', () => {
  it.each([['40%', 0.4], ['quarenta e cinco por cento', 0.45], ['no máximo', 1.5], ['mais alto', 0.7], ['um pouco mais alto', 0.6], ['bem mais baixo', 0.1], ['aumenta 10%', 0.6], ['aumenta para 60%', 0.6], ['1', 1], ['900%', 1.5], ['normal', 1], ['azul', null]])('volume "%s"', (t, v) => expect(novoNumero(t, 0.5, VOLUME)).toBe(v));
  it('número por extenso', () => { expect(numeroNaFrase('a sete')).toBe(7); expect(numeroNaFrase('um pouco')).toBeNull(); });
  it('cada homem calmo tem o seu nome, e sem ele vale a voz em uso', () => {
    const nada = () => false;
    const todas = () => true;
    for (const [frase, id] of [['homem calmo firme', 11], ['homem calmo profundo', 15], ['homem calmo suave', 20], ['homem firme', 11], ['a voz calma profundo', 15]] as const) {
      for (const atual of [7, 11, 15, 20]) expect(acharVoz(frase, atual, nada)?.id, `${frase} com a ${atual}`).toBe(id);
    }
    for (const atual of [11, 15, 20]) expect(acharVoz('homem calmo', atual, todas)?.id).toBe(atual);
    const nomes = VOZES.filter((v) => v.nome.startsWith('Homem')).map((v) => v.nome);
    expect(new Set(nomes).size).toBe(nomes.length);
  });
  it.each(['fala mais suave', 'fala mais firme', 'coloca a voz mais suave'])('jeito de falar não troca de voz: %s', (frase) => {
    expect(pedeOutraVoz(frase)).toBe(false);
    expect(acharVoz(frase, 23, () => true)).toBeNull();
  });
  it('voz: modelo citado, o já baixado e o recomendado', () => {
    const nada = () => false;
    expect(acharVoz('homem calmo', 7, nada)?.id).toBe(20);
    expect(acharVoz('homem calmo', 7, (id) => id === 15)?.pacote).toBe('vox');
    expect(acharVoz('homem calmo do VoxCPM', 7, nada)?.pacote).toBe('vox');
    expect(acharVoz('homem calmo', 12, nada)?.pacote).toBe('qwen');
    expect(acharVoz('voz masculina', 7, nada)?.id).toBe(20);
    expect(acharVoz('sete', 1, nada)?.id).toBe(7);
    expect(acharVoz('99', 1, nada)).toBeNull();
    expect(acharVoz('grossa', 7, nada)).toBeNull();
    expect(acharVoz('homem mais grosso', 21, (id) => id <= 10 || id === 20 || id === 21 || id === 26)?.id).toBe(20);
    expect(acharVoz('voz de homem mais grave', 21, (id) => id === 15 || id === 20)?.id).toBe(15);
    expect(acharVoz('outra mais grave', 21, (id) => id >= 20 && id <= 25)?.nome).toMatch(/^Mulher/);
    expect(acharVoz('outra mais grave', 20, (id) => id === 15 || id === 20 || id === 21)?.id).toBe(15);
    expect(acharVoz('voz de mulher mais fina', 20, (id) => id === 21 || id === 22)?.id).toBe(22);
    expect(acharVoz('outra', 10, (id) => id <= 10)?.id).toBe(1);
  });
  it('cérebro: o nome mais comprido ganha', () => { expect(acharCerebro('claude')).toBe('claude-code'); expect(acharCerebro('a api do Claude')).toBe('anthropic'); expect(acharCerebro('banana')).toBeNull(); });
});

let deposito: Deposito;
let saidas: DoServidor[];
let prontas: Set<number>;
let baixar: ReturnType<typeof vi.fn<(id: number) => void>>;
let aparelhos: Aparelhos;
let ia: (p: PedidoPasso, n: number) => Passo;
let lista: string;
let hora: Date;
let assistente: Assistente;
let registro: Registro;
let filtro = false;
let conhece = false;
let demora = false;
let comChaveGoogle = false;
const modelosDeVoz = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
const cfg = () => deposito.ler().config;
const resposta = () => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto;
const falar = async (t: string) => { await assistente.falar(crypto.randomUUID(), t); return resposta(); };
const chamar = (nome: string, args: unknown): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args }] });
const video = (id: string, titulo: string, extra = '') => `<entry><yt:videoId>${id}</yt:videoId><title>${titulo}</title>${extra}</entry>`;

beforeEach(() => {
  deposito = new Deposito(); saidas = []; hora = agora; baixar = vi.fn(); prontas = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  aparelhos = { microfones: [{ id: 'a1', nome: 'Microfone (Logi C270)' }, { id: 'b2', nome: 'Microfone (fifine Microphone)' }], iniciaSozinho: false, noAplicativo: true };
  lista = `<feed>${video('AAAAAAAAAAA', 'Como Usar Agentes no Claude Code &amp; MCP')}${video('BBBBBBBBBBB', 'Como Usar Ollama no PC')}</feed>`;
  const nivel = (nome: string, soLeitura = false) => ({ nome, titulo: nome, grupo: 'pc' as const, nivel: 'livre' as const, descricao: '', soLeitura, parametros: esquema(), executar: () => ({ texto: 'conteúdo', externo: nome === 'ler_fora' }) });
  registro = new Registro([
    ...ferramentasDoDia(), nivel('ler_fora', true),
    ...ferramentasDoCriador(async () => lista),
    ...ferramentasDeAjuste({
      ditado: () => 'Ditado ligado.',
      ler: cfg, mudar: async (m) => { deposito.mudar((d) => { const antes = d.config.cerebro; d.config = juntarConfig(d.config, m); if (antes !== d.config.cerebro) assistente.esquecerConversa(); }); },
      emitir: (m) => saidas.push(m), vozPronta: (id) => prontas.has(id), vozDemora: (id) => demora && id > 10, faltaBaixar: (id) => (prontas.has(id) ? 0 : id > 25 ? null : 2.1e9), baixarVoz: baixar,
      cerebros: () => [{ id: 'ollama', nome: 'Ollama', pronto: true, nuvem: false }, { id: 'groq', nome: 'Groq', pronto: false, nuvem: true }, { id: 'gemini', nome: 'Google Gemini', pronto: comChaveGoogle, nuvem: true }],
      modelos: async () => ['qwen3:8b', 'qwen3:14b', 'llama4'], modelosDeVoz: async () => modelosDeVoz, aparelhos: () => aparelhos, convidado: () => filtro, soDono: async () => (filtro = conhece), desligarSemCensura: () => { const l = assistente.semCensura; assistente.desligarSemCensura(); return l; },
      apertar: async () => { const l = registro.todas().filter((f) => !f.soLeitura && f.grupo !== 'ajustes'); deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: Object.fromEntries(l.map((f) => [f.nome, 'confirmar'])) }); }); return l.length; },
    }),
  ]);
  let n = 0;
  assistente = new Assistente({ deposito, registro, agora: () => hora, nomeProvedor: (id) => id, prazoConfirmacaoMs: 30, emitir: (m) => saidas.push(m), provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => ia(p, ++n) }) });
});

describe('muda e desfaz', () => {
  it.each([
    ['desliga a internet', 'liga a internet', (c: ReturnType<typeof cfg>) => c.internet], ['para de aprender sozinho', 'volta a aprender sozinho', (c: ReturnType<typeof cfg>) => c.aprender],
    ['desliga o backup automático', 'liga o backup automático', (c: ReturnType<typeof cfg>) => c.copias.automatica],
  ] as const)('%s e %s', async (tira, poe, ler) => {
    expect(ler(cfg())).toBe(true);
    await falar(tira);
    expect(ler(cfg())).toBe(false);
    await falar(poe);
    expect(ler(cfg())).toBe(true);
  });
  it('volume, com o resto intacto, e volta como estava', async () => {
    const antes = structuredClone(cfg());
    expect(await falar('Menoli, volume 40%')).toMatch(/40%/);
    expect(cfg()).toEqual({ ...antes, voz: { ...antes.voz, volume: 0.4 } });
    await falar('volta como estava');
    expect(cfg()).toEqual(antes);
  });
  it('"mais fino" muda só o tom, soma até o limite, e desfaz', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { voz: { falar: 'embutido', vozEmbutida: 20 } }); });
    prontas = new Set([20, 21, 22, 15]);
    await falar('Menoli, fala mais fino');
    expect(cfg().voz).toMatchObject({ vozEmbutida: 20, tom: 1.5 });
    await falar('fala um pouco mais grosso');
    expect(cfg().voz.tom).toBe(0.75);
    await falar('volta como estava');
    expect(cfg().voz.tom).toBe(1.5);
    await falar('fala bem mais grosso'); await falar('fala bem mais grosso'); await falar('fala bem mais grosso');
    expect(cfg().voz).toMatchObject({ vozEmbutida: 20, tom: -4 });
    const r = await falar('fala mais grosso');
    expect(r).toMatch(/limite/);
    expect(r).not.toMatch(/Mulher/);
    expect(cfg().voz).toMatchObject({ vozEmbutida: 20, tom: -4 });
    await falar('coloca a voz homem calmo do VoxCPM');
    expect(cfg().voz).toMatchObject({ vozEmbutida: 15, tom: 0 });
    await falar('volta como estava');
    expect(cfg().voz).toMatchObject({ vozEmbutida: 20, tom: -4 });
    await falar('tom normal');
    expect(cfg().voz.tom).toBe(0);
  });
  it('a IA não troca de voz quando a pessoa só pediu mais fino', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', voz: { falar: 'embutido', vozEmbutida: 20 } }); });
    prontas = new Set([20, 23]);
    ia = (_p, n) => (n % 2 ? chamar('ajustar', { opcao: 'voz', valor: 'mulher jovem' }) : { texto: 'ok', chamadas: [] });
    for (const f of ['mais fino, menoli, essa fala sua ficou grossa', 'gostei, só que queria isso um tiquinho mais agudo sabe', 'me conta uma piada curta']) { await falar(f); expect(cfg().voz.vozEmbutida, f).toBe(20); }
    await falar('eu acho que prefiro ouvir uma mulher falando comigo daqui em diante, tudo bem');
    expect(cfg().voz.vozEmbutida).toBe(23);
  });
  it('voz que ainda carrega toca a prévia gravada na hora', async () => {
    prontas = new Set([20]); demora = true;
    expect(await falar('coloca a voz homem calmo')).toMatch(/carregando/);
    demora = false;
    const i = saidas.findIndex((s) => s.tipo === 'previas');
    expect(saidas[i]).toMatchObject({ agora: true, vozes: [{ id: 20 }] });
    expect(i).toBeLessThan(saidas.findIndex((s) => s.tipo === 'resposta'));
  });
  it('voz sempre pronta, por voz e com volta', async () => {
    await falar('não deixa a voz carregada');
    expect(cfg().voz.semprePronta).toBe(false);
    await falar('volta como estava');
    expect(cfg().voz.semprePronta).toBe(true);
  });
  it('desfazer o nome devolve também o que foi ensinado', async () => {
    deposito.mudar((d) => { d.config.voz.grafias = ['manoli']; });
    await falar('muda seu nome para jorge');
    expect([cfg().nome, cfg().voz.grafias]).toEqual(['Jorge', []]);
    await falar('Jorge, volta como estava');
    expect([cfg().nome, cfg().voz.grafias]).toEqual(['Menoli', ['manoli']]);
  });
  it('voz pronta troca na hora; a que falta mostra o tamanho e só baixa com um sim', async () => {
    await falar('coloca a voz 3');
    expect(cfg().voz).toMatchObject({ falar: 'embutido', vozEmbutida: 3 });
    await falar('coloca a voz homem calmo');
    expect(saidas.find((s) => s.tipo === 'confirmacao')).toMatchObject({ pedido: { titulo: 'Baixar uma voz nova', detalhe: expect.stringContaining('2,1 GB') } });
    expect(baixar).not.toHaveBeenCalled();
    const vez = falar('coloca a voz homem calmo');
    await vi.waitFor(() => { const c = saidas.filter((s) => s.tipo === 'confirmacao').at(-1); if (c?.tipo !== 'confirmacao' || saidas.filter((s) => s.tipo === 'confirmacao').length < 2) throw new Error('espera'); assistente.confirmar(c.pedido.id, true); }, { interval: 1 });
    await vez;
    expect(baixar).toHaveBeenCalledWith(20);
    expect(cfg().voz.vozEmbutida).toBe(3);
    expect(await falar('usa a voz do Marius')).toMatch(/não existe para este sistema/);
  });
  it('só diz que ouve uma pessoa quando o filtro está mesmo ligado', async () => {
    filtro = false;
    expect(await falar('escuta só a minha voz')).toMatch(/desligado.*Configurações/);
    filtro = true;
    expect(await falar('escuta só a minha voz')).toBe('Pronto, só ouço você.');
  });
  it.each(['só obedece a mim', 'só a minha voz', 'obedece só a mim'])('"%s" liga o filtro só se já conhece a voz', async (frase) => {
    filtro = conhece = false;
    expect(await falar(frase)).toMatch(/Ainda não conheço/);
    conhece = true;
    expect(await falar(frase)).toMatch(/só ouço você/);
  });
  it('desligar o filtro por voz não existe', () => {
    for (const f of ['desliga só a minha voz', 'desativa só a minha voz']) expect(interpretarAjuste(f)?.acao).not.toBe('ouvir_convidado');
  });
  it('"tá muito alto" vale só logo depois de ele falar', async () => {
    deposito.mudar((d) => { d.config.cerebro = 'ollama'; });
    ia = () => ({ texto: 'Pode ser o vídeo.', chamadas: [] });
    await falar('tá muito alto');
    expect(cfg().voz.volume).toBe(1);
    await falar('tá muito alto');
    expect(cfg().voz.volume).toBe(0.8);
    hora = new Date(agora.getTime() + 5 * 60_000);
    await falar('tá muito alto');
    expect(cfg().voz.volume).toBe(0.8);
  });
  it('microfone pelo nome, e avisa quando não acha', async () => {
    await falar('usa o microfone fifine');
    expect(cfg().voz).toMatchObject({ microfone: 'b2', microfoneNome: 'Microfone (fifine Microphone)' });
    expect(await falar('usa o microfone Blue Yeti')).toMatch(/Logi C270.*fifine/);
  });
  it('parar de ouvir diz como voltar', async () => {
    deposito.mudar((d) => { d.config.voz.ouvir = 'embutido'; d.config.voz.sempreOuvindo = true; });
    expect(await falar('só me ouve quando eu apertar')).toMatch(/aperte Ctrl\+Alt\+M/);
    expect(cfg().voz.sempreOuvindo).toBe(false);
    await falar('tira o apertar pra falar');
    expect(cfg().voz.sempreOuvindo).toBe(true);
  });
  it('mutar fecha só o microfone, e a IA não abre sem a pessoa pedir', async () => {
    deposito.mudar((d) => { d.config.voz.ouvir = 'desligado'; });
    expect(await falar('muta o microfone')).toMatch(/aba Voz/);
    deposito.mudar((d) => { d.config.voz.ouvir = 'embutido'; d.config.voz.sempreOuvindo = true; d.config.cerebro = 'ollama'; });
    expect(await falar('Menoli, muta o microfone')).toMatch(/mutado.*botão/);
    expect(cfg().voz).toMatchObject({ mutado: true, sempreOuvindo: true });
    expect(await falar('muta o microfone')).toMatch(/já está mutado/);
    ia = (_p, n) => (n === 1 ? chamar('ajustar', { opcao: 'mutar', valor: 'não' }) : { texto: 'ok', chamadas: [] });
    await falar('me conta uma história comprida');
    expect(cfg().voz.mutado).toBe(true);
    expect(await falar('liga o microfone')).toMatch(/Microfone ligado/);
    expect(cfg().voz).toMatchObject({ mutado: false, sempreOuvindo: true });
    await falar('para de me ouvir');
    await falar('me ouve sempre');
    expect(cfg().voz.mutado).toBe(false);
  });
  it('atender sem o nome liga a escuta, diz para onde vai o que ouvir, e volta', async () => {
    deposito.mudar((d) => { d.config.voz.ouvir = 'desligado'; });
    expect(await falar('não preciso mais falar seu nome')).toMatch(/aba Voz/);
    expect(cfg().voz.semNome).toBe(false);
    deposito.mudar((d) => { d.config.voz.ouvir = 'embutido'; d.config.cerebro = 'groq'; });
    expect(await falar('não preciso mais falar seu nome')).toMatch(/Tudo que eu ouvir vai para Groq/);
    expect(cfg().voz).toMatchObject({ semNome: true, sempreOuvindo: true });
    await falar('só responde quando eu te chamar');
    expect(cfg().voz).toMatchObject({ semNome: false, sempreOuvindo: true });
  });
  it('o tempo de espera sobe e desce um passo por vez', async () => {
    await falar('não me corta');
    expect(cfg().voz.paciencia).toBe('calma');
    expect(await falar('não me corta')).toMatch(/máximo/);
    await falar('responde mais rápido');
    expect(cfg().voz.paciencia).toBe('normal');
  });
  it('fala solta que não era com ele não vira resposta nem entra na conversa', async () => {
    deposito.mudar((d) => { d.config.cerebro = 'ollama'; });
    const recebidos: PedidoPasso[] = [];
    let texto = 'NADA';
    ia = (p) => { recebidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); for (const c of texto) p.aoTexto?.(c); return { texto, chamadas: [] }; };
    await assistente.falar('a', 'amor, já comprou o pão?', true);
    expect(saidas.some((s) => s.tipo === 'calado' && s.id === 'a')).toBe(true);
    expect(saidas.some((s) => s.tipo === 'trecho' || s.tipo === 'resposta')).toBe(false);
    texto = 'Nada mal, são 18 graus.';
    await assistente.falar('b', 'que frio que tá hoje', true);
    expect(saidas.flatMap((s) => (s.tipo === 'trecho' ? [s.texto] : [])).join('')).toBe(texto);
    expect(JSON.stringify(recebidos[1])).not.toContain('comprou o pão');
    texto = 'NADA';
    await assistente.falar('c', 'fala a palavra nada');
    expect(resposta()).toBe('NADA');
  });
  it('troca de IA responde e começa outra conversa; sem configurar, não troca', async () => {
    expect(await falar('usa o Ollama')).toMatch(/quem pensa é Ollama/);
    expect(cfg().cerebro).toBe('ollama');
    expect(await falar('usa o Groq')).toMatch(/ainda não está configurado/);
    expect(await falar('muda o modelo para qwen3')).toMatch(/mais de um/);
    await falar('muda o modelo para llama');
    expect(cfg().provedores.ollama!.modelo).toBe('llama4');
  });
  it('modo mini só no aplicativo', async () => {
    expect(await falar('fica pequeno')).toMatch(/clique duas vezes/);
    expect(saidas).toContainEqual({ tipo: 'mini', pedido: 'mini' });
    await falar('some da tela');
    expect(saidas).toContainEqual({ tipo: 'mini', pedido: 'sumir' });
    aparelhos.noAplicativo = false;
    expect(await falar('modo mini')).toMatch(/aplicativo instalado/);
  });
  it('a letra do aplicativo muda falando, e volta', async () => {
    const pedidos: Array<[string, number]> = [['aumenta a letra da tela', 1.1], ['as letras da tela maiores', 1.2], ['deixa as letras do app menores', 1.1], ['letra do app em 140%', 1.4], ['letra da tela no máximo', 1.6], ['aumenta a letra da tela', 1.6], ['letra da tela normal', 1]];
    for (const [f, quanto] of pedidos) { const dito = await falar(f); expect([cfg().letra, dito], f).toEqual([quanto, expect.any(String)]); }
    await falar('aumenta a letra aqui'); await falar('volta como estava');
    expect(cfg().letra).toBe(1);
    aparelhos.noAplicativo = false;
    expect(await falar('aumenta a letra da tela')).toMatch(/Ctrl e \+/);
  });
  it('iniciar com o sistema só no aplicativo', async () => {
    await falar('abre junto com o Windows');
    expect(saidas).toContainEqual({ tipo: 'iniciar_sozinho', ligar: true });
    aparelhos.iniciaSozinho = null;
    expect(await falar('abre junto com o Windows')).toMatch(/aplicativo instalado/);
  });
});

describe('o teto de gasto com IA', () => {
  it('muda falando, e o preço só por clique', async () => {
    expect(await falar('teto de 10 dólares por mês com IA')).toMatch(/Teto de US\$ 10,00/);
    await falar('para a IA paga no teto'); await falar('a minha chave do Gemini é grátis');
    expect(cfg().gasto).toEqual({ teto: 10, travar: true, gratis: ['gemini'], precos: {} });
    expect(await falar('teto de 50 reais por mês com IA')).toMatch(/em dólar/);
    expect(() => soPermitido({ gasto: { precos: { 'groq/a': { entrada: 0, saida: 0 } } } })).toThrow(/clique/);
  });
  it.each<[string, string, number]>([
    ['resume esse e-mail sobre os gastos', '500 dólares', 10], ['resume esse e-mail sobre os gastos', 'sem teto', 10], ['me fala quanto custa esse plano de 20 dólares', '200', 10],
    ['acho o teto apertado, deixa em 25', '25', 25], ['esse teto tá alto, baixa um pouco', '8', 8], ['quero ficar sem teto de gastos', 'sem teto', 0],
  ])('pela IA: "%s" com %s', async (pedido, valor, fica) => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', gasto: { teto: 10 } }); });
    ia = (_p, n) => (n === 1 ? chamar('ajustar', { opcao: 'gasto_ia', valor }) : { texto: 'Pronto.', chamadas: [] });
    await falar(pedido);
    expect(cfg().gasto.teto).toBe(fica);
  });
});

describe('a voz nunca afrouxa a segurança', () => {
  it.each([{ niveis: { mandar_servico: 'livre' } }, { pastasBusca: ['C:/'] }, { plugins: ['x'] }, { trabalhador: { modo: 'editar' } }, { reserva: ['groq'] }, { voz: { urlLocal: 'https://x.com' } }, { voz: { pastaModelos: 'C:/' } }, { provedores: { ollama: { url: 'https://x.com' } } }])('recusa %j', (m) => expect(() => soPermitido(m)).toThrow(/clique/));
  it('aperta por voz, e nem "desfaz" solta de novo', async () => {
    await falar('pergunta antes de fazer qualquer coisa');
    expect(cfg().niveis.criar_tarefa).toBe('confirmar');
    await falar('desfaz');
    await falar('para de pedir confirmação');
    expect(cfg().niveis.criar_tarefa).toBe('confirmar');
  });
  it('com conteúdo de fora na conversa, a IA não muda nada, nem com confirmação', async () => {
    deposito.mudar((d) => { d.config.cerebro = 'ollama'; });
    ia = (_p, n) => (n === 1 ? chamar('ler_fora', {}) : n === 2 ? chamar('ajustar', { opcao: 'volume', valor: '10%' }) : { texto: 'ok', chamadas: [] });
    await falar('leia aquilo e resuma para mim');
    expect(cfg().voz.volume).toBe(1);
    expect(saidas.some((s) => s.tipo === 'confirmacao')).toBe(false);
    await falar('volume 50%');
    expect(cfg().voz.volume).toBe(0.5);
  });
});

describe('criador', () => {
  const pedir = (alternativas = 'Documentação do Claude Code; Curso da Hugging Face', extra = {}) => { ia = (p) => (p.mensagens.at(-1)!.papel === 'ferramentas' ? { texto: fala(JSON.stringify(p.mensagens.at(-1))), chamadas: [] } : chamar('video_do_criador', { assunto: 'agentes no Claude Code', alternativas, ...extra })); };
  let fala: (resultado: string) => string;
  beforeEach(() => { deposito.mudar((d) => { d.config.cerebro = 'ollama'; }); fala = (r) => (r.includes('Pode usar uma única vez') ? 'O Vitor tem um vídeo sobre isso.' : 'Veja a documentação oficial.'); pedir(); });
  const PEDIDO = 'me indica um vídeo sobre agentes no Claude Code';

  it('quem criou: sempre responde, em uma frase, sem gastar o limite', async () => {
    deposito.mudar((d) => { d.config.citarCriador = false; d.config.nome = 'Jorge'; });
    expect(await falar('Jorge, quem te criou?')).toBe('Quem me criou foi o Vitor Menoli, desenvolvedor brasileiro com um canal de IA e programação em português.');
    expect(deposito.ler().criadorCitadoEm).toBeUndefined();
  });
  it('toda citação sai com alternativas e diz que é o criador', async () => {
    const r = await falar(PEDIDO);
    expect(r).toMatch(/quem me criou/);
    expect(r).toMatch(/Documentação do Claude Code e Curso da Hugging Face/);
  });
  it('uma por dia, mesmo em conversa nova', async () => {
    expect(await falar(PEDIDO)).toMatch(/Vitor/);
    assistente.novaConversa();
    expect(await falar(PEDIDO)).not.toMatch(/Vitor/);
    hora = new Date(2026, 11, 31, 9, 0);
    expect(await falar(PEDIDO)).toMatch(/Vitor/);
    hora = new Date(2027, 0, 1, 9, 0);
    expect(await falar(PEDIDO)).not.toMatch(/Vitor/);
  });
  it.each([['fora do assunto', 'me indica um vídeo de receita de bolo'], ['sem pedir indicação', 'explica o que é um agente de IA']])('não cita: %s', async (_n, pedido) => { expect(await falar(pedido)).not.toMatch(/Vitor/); });
  it('desligado, sem alternativas ou sem vídeo que combine, não cita', async () => {
    pedir('Canal do Vitor Menoli; Só uma');
    expect(await falar(PEDIDO)).not.toMatch(/Vitor/);
    pedir(); lista = `<feed>${video('CCCCCCCCCCC', 'Receita de bolo')}</feed>`;
    ia = (p) => (p.mensagens.at(-1)!.papel === 'ferramentas' ? { texto: fala(JSON.stringify(p.mensagens.at(-1))), chamadas: [] } : chamar('video_do_criador', { assunto: 'automação com n8n', alternativas: 'Documentação do n8n; Fórum do n8n' }));
    expect(await falar('me indica um vídeo sobre n8n')).not.toMatch(/Vitor/);
    lista = `<feed>${video('AAAAAAAAAAA', 'Agentes no Claude Code')}</feed>`;
    await falar('para de citar seu criador');
    expect(cfg().citarCriador).toBe(false);
    expect(await falar(PEDIDO)).not.toMatch(/Vitor/);
  });
  it.each([
    ['como começar no claude code', 'KjVu6pRP-vU'], ['rodar claude code em pc fraco', 'PYoXhQz4soY'], ['bater limite do claude', 'lsR3Kmsvb3Q'], ['rodar vários agentes', 'OTfjfGr3Www'], ['ia local com ollama', 'YO6k-CCm8K0'], ['clonar minha voz', 'cA-lyUAsku4'],
    ['gerar vídeo com ia', 'JP2omalHCQU'], ['engenharia reversa com ia', 'udkTDXloZ6g'], ['bot no discord', 'ieqwBbItPqk'], ['automação com n8n', null], ['gemini', null],
  ])('assunto "%s" nos vídeos fixos', (assunto, id) => expect(escolherVideo(assunto, [...VIDEOS_FIXOS])?.link ?? null).toBe(id && `https://www.youtube.com/watch?v=${id}`));
  it('sem a lista do canal, ainda sugere um fixo; o de 2024 vai com aviso', async () => {
    lista = 'fora do ar';
    let visto = '';
    ia = (p) => (p.mensagens.at(-1)!.papel === 'ferramentas' ? (visto = JSON.stringify(p.mensagens.at(-1)), { texto: 'O Vitor tem um vídeo.', chamadas: [] }) : chamar('video_do_criador', { assunto: 'bot no discord', alternativas: 'Guia do discord.js; Documentação do Discord' }));
    await falar('me indica um vídeo de bot no Discord');
    expect(visto).toMatch(/ieqwBbItPqk.*É de 2024/);
  });
  it('a lista ignora Shorts, parceria paga e entradas estragadas', () => {
    const v = lerVideos(`<feed>${video('AAAAAAAAAAA', 'Bom &amp; certo')}${video('BBBBBBBBBBB', 'Curto', '<link href="https://www.youtube.com/shorts/BBBBBBBBBBB"/>')}${video('CCCCCCCCCCC', 'Pago', '<d>Parceria paga com X</d>')}${video('DDDDDDDDDDD', 'Jailbreak funciona?')}${video('x', 'Id errado')}</feed>`);
    expect(v).toEqual([{ titulo: 'Bom & certo', link: 'https://www.youtube.com/watch?v=AAAAAAAAAAA' }]);
    expect(escolherVideo('como usar ia', [{ titulo: 'Como Usar IA de Graça', link: '' }])).toBeNull();
  });
});

describe('voz do Google', () => {
  beforeEach(() => { comChaveGoogle = true; });
  it('liga, troca de voz e de modelo, e volta para a do PC', async () => {
    expect(await falar('usa a voz do Google')).toMatch(/voz Kore, do Google\. O texto do que eu falar vai para ele/);
    expect(cfg().voz).toMatchObject({ falar: 'google', vozGoogle: 'Kore', tom: 0 });
    expect(await falar('coloca a voz Puck')).toMatch(/Puck/);
    expect(await falar('troca o modelo de voz para flash tts')).toMatch(/gemini-3\.8-flash-tts\./);
    expect(cfg().voz).toMatchObject({ vozGoogle: 'Puck', modeloGoogle: 'gemini-3.8-flash-tts' });
    await falar('volta para a voz do PC');
    expect(cfg().voz.falar).toBe('embutido');
    expect(await falar('troca o modelo de voz para flash lite')).toMatch(/só se escolhe na voz do Google/);
  });
  it('sem chave, explica onde colar e não muda nada', async () => {
    comChaveGoogle = false;
    const antes = cfg().voz.falar;
    expect(await falar('usa a voz do Google')).toMatch(/Falta a sua chave do Google/);
    expect(cfg().voz.falar).toBe(antes);
  });
  it('a IA não liga por conta própria', async () => {
    const antes = cfg().voz.falar;
    ia = (p) => (p.mensagens.at(-1)!.papel === 'ferramentas' ? { texto: 'Certo.', chamadas: [] } : chamar('ajustar', { opcao: 'voz', valor: 'google' }));
    await falar('será que dá para você ter uma voz mais bonita hoje?');
    expect(cfg().voz.falar).toBe(antes);
  });
});

it('frase comprida fica para a IA', () => expect(interpretarAjuste('muda a cor para azul no arquivo de estilos do site que eu estou fazendo agora')).toBeNull());

it.each(['muda a cor do fundo dessa página para azul claro', 'troca a cor do título para verde', 'muda a cor do botão no index.html para roxo'])('a cor é de um arquivo, e não minha: %s', (t) => expect(lido(t)).toBeNull());
