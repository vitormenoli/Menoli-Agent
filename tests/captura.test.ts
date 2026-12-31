import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Assistente } from '../nucleo/assistente';
import { GRAVADOR_PADRAO, GRAVADOR_PARADO, interpretarCaptura, lerMonitor, lerQualidade, nomeDaCaptura, pediuAPasta, pediuPrint, soAPasta } from '../nucleo/captura';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeAjuste, soPermitido, type Painel } from '../nucleo/ferramentas/ajustes';
import { ferramentasDeCaptura, resultadoDoGravado, type Gravado } from '../nucleo/ferramentas/captura';
import { ferramentasDeGravacao } from '../nucleo/ferramentas/gravacao';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { lerEstadoMini } from '../nucleo/mini';
import type { MonitorUsado } from '../nucleo/monitores';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import type { Passo } from '../nucleo/provedores/tipos';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { GravadorDaTela } from '../servidor/gravador';
import { Lugares } from '../servidor/lugares';
import { ImpressoraDoPc, type CruDoPrint } from '../servidor/print';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const MINI = '/9j/4AAQSkZJRg==';
const cru = (m: Partial<CruDoPrint> = {}): CruDoPrint => ({ largura: 1920, altura: 1080, janelas: [{ titulo: 'Projeto', programa: 'Code' }], mini: MINI, png: PNG, ...m });
const OBS = '"obs64.exe","4321","Console","1","300.000 K"';

describe('frases', () => {
  it.each([
    ['tira um print', {}], ['tire um print da tela', {}], ['print', {}], ['printa a tela', {}], ['bate um print aí', {}], ['faz uma captura de tela', {}], ['salva uma foto da tela', {}], ['tira uma screenshot', {}], ['por favor, tira um print da minha tela', {}],
    ['printa', {}], ['tira uma foto da tela', {}], ['foto da minha tela', {}], ['salva a tela', {}],
    ['tira um print dessa janela', { alvo: 'janela' }], ['print da janela', { alvo: 'janela' }], ['captura a janela da frente', { alvo: 'janela' }], ['print de todas as telas', { alvo: 'tudo' }], ['tira um print de tudo', { alvo: 'tudo' }], ['tira um print dos dois monitores', { alvo: 'tudo' }],
    ['print do monitor 2', { monitor: 2 }], ['tira um print da tela 2', { monitor: 2 }], ['tira um print do segundo monitor', { monitor: 2 }],
    ['tira um print do outro monitor', { monitor: 'outro' }], ['print da outra tela', { monitor: 'outro' }], ['tira um print do monitor principal', { monitor: 'principal' }], ['print do monitor da direita', { monitor: 'direita' }], ['print da tela da esquerda', { monitor: 'esquerda' }], ['tira um print do monitor de cima', { monitor: 'cima' }],
    ['tira um print do Discord', { alvo: 'janela', programa: 'discord' }], ['print da janela do OBS Studio', { alvo: 'janela', programa: 'obs studio' }], ['tira um print do navegador', { alvo: 'janela', programa: 'navegador' }],
  ])('print: %s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'tirar_print', args }));
  it.each([
    ['grava a tela', {}], ['começa a gravar a tela', {}], ['grave minha tela', {}], ['filma a tela', {}], ['inicia a gravação da tela', {}], ['quero gravar a tela', {}],
    ['começa a gravar', {}], ['inicia a gravação', {}], ['grava um vídeo da tela', {}], ['grava o jogo', {}], ['grava essa partida', {}], ['grava 5 minutos da tela', { minutos: 5 }], ['grava a tela em alta qualidade', { qualidade: 'alta' }], ['grava a tela em 4k com som', { qualidade: 'alta', som: true }],
    ['grava a tela com o microfone', { microfone: true }], ['grava a tela com a minha voz', { microfone: true }], ['grava a tela com som', { som: true }], ['grava a tela com o som do pc e o microfone', { som: true, microfone: true }], ['grava a tela sem som', { som: false }],
    ['grava a tela por 5 minutos', { minutos: 5 }], ['grava a tela por uma hora', { minutos: 60 }], ['grava o monitor 2', { monitor: 2 }], ['grava a tela do monitor 2 com som por 10 minutos', { monitor: 2, som: true, minutos: 10 }], ['grava o segundo monitor', { monitor: 2 }],
    ['grava o outro monitor', { monitor: 'outro' }], ['grava a tela do monitor da direita com som', { monitor: 'direita', som: true }], ['grava o monitor principal', { monitor: 'principal' }],
  ])('gravar: %s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'gravar_tela', args }));
  it.each(['para de gravar', 'para de gravar a tela', 'pode parar de gravar', 'para a gravação', 'termina a gravação da tela', 'parei de gravar a tela', 'finaliza a gravação', 'termina a gravação', 'encerra a gravação', 'cancela a gravação'])('parar: %s', (frase) => {
    // As que já eram do modo gravação continuam dele: ele também para o vídeo da tela.
    expect(['parar_de_gravar', 'modo_gravacao']).toContain(interpretar(frase, new Date())!.acao);
  });
  it.each([
    ['liga o microfone na gravação', 'gravar_microfone', 'sim'], ['tira o som das gravações', 'gravar_som', 'não'], ['grava o som do pc nos vídeos', 'gravar_som', 'sim'], ['qualidade da gravação alta', 'gravar_qualidade', 'alta'], ['muda o limite da gravação para 1 hora', 'gravar_minutos', '1 hora'],
    ['grava sempre o monitor 2', 'gravar_monitor', 'monitor 2'], ['não grava mais a tela sem perguntar', 'gravar_tela', 'não'],
  ])('opção: %s', (frase, opcao, valor) => expect(interpretar(frase, new Date())).toEqual({ acao: 'ajustar', args: { opcao, valor } }));
  it.each(['vou gravar', 'liga o microfone', 'desliga o som', 'grava um áudio', 'grava isso na memória', 'para', 'tira um print e borra o e-mail', 'tira um print do erro', 'tira um print do e-mail do cliente', 'edita esse print', 'imprime o arquivo', 'captura o e-mail do cliente', 'salva a imagem em webp', 'quanto custa gravar um vídeo', 'tira a tela', 'como tira um print no mac'])('não é captura: %s', (frase) => expect(interpretarCaptura(frase)).toBeNull());
  it.each([
    ['abre o print', 'print'], ['abre o último print', 'print'], ['mostra o print da tela', 'print'], ['abre o print que você tirou', 'print'], ['abre a gravação', 'gravação'], ['abre a última gravação', 'gravação'], ['abre o vídeo da tela', 'gravação'], ['mostra o vídeo que você gravou', 'gravação'],
  ])('abrir: %s', (frase, busca) => expect(interpretar(frase, new Date())).toEqual({ acao: 'abrir_criado', args: { busca } }));
  it.each([
    ['abre a pasta dos prints', { busca: 'print', pasta: true }], ['abre a pasta do print', { busca: 'print', pasta: true }], ['abre a pasta onde está o print', { busca: 'print', pasta: true }], ['mostra o print na pasta', { busca: 'print', pasta: true }], ['abre a pasta onde você salvou', { pasta: true }],
    ['abre a pasta das gravações', { busca: 'gravação', pasta: true }], ['abre a pasta do vídeo que você gravou', { busca: 'gravação', pasta: true }],
  ])('a pasta: %s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'abrir_criado', args }));
  it('as pastas da pessoa continuam delas, e "abre a pasta" sozinho depende da conversa', () => {
    for (const [frase, caminho] of [['abre a pasta dos vídeos', 'vídeos'], ['abre a pasta das fotos', 'fotos'], ['abre a pasta Projetos', 'Projetos']]) expect(interpretar(frase!, new Date())).toEqual({ acao: 'abrir_arquivo', args: { caminho } });
    expect(interpretar('abre a pasta', new Date())).toBeNull();
    expect(['abre a pasta', 'eu pedi a pasta', 'não, a pasta', 'abre a pasta dele', 'eu quero a pasta, não a foto'].every(soAPasta)).toBe(true);
    expect(['a pasta', 'abre a pasta Projetos', 'não mexe na pasta'].some(soAPasta)).toBe(false);
    expect(['abre a pasta desse print', 'quero ver a pasta', 'me mostra na pasta'].every(pediuAPasta)).toBe(true);
    expect(['abre a foto da pasta viagens', 'abre o arquivo que está na pasta fotos', 'abre a pasta X e depois abre o relatório', 'abre ele'].some(pediuAPasta)).toBe(false);
  });
  it.each(['vou começar a gravar', 'tira uma foto', 'tira uma foto minha', 'salva a tela de pintura.png', 'abre o vídeo', 'abre o vídeo da praia', 'abre o vídeo da tela azul', 'grava um vídeo', 'abre o vídeo que você editou', 'grava 5 minutos de podcast', 'começa a gravar um áudio'])('também não é: %s', (frase) => expect(interpretarCaptura(frase)).toBeNull());
  it('sabe se a ideia foi da pessoa', () => {
    expect([pediuPrint('tira um print e borra o e-mail'), pediuPrint('salva uma foto da minha tela'), pediuPrint('olha a tela pra mim')]).toEqual([true, true, false]);
  });
  it('lê monitor e qualidade, e dá nome com data', () => {
    expect([lerMonitor('2'), lerMonitor('monitor 3'), lerMonitor('em uso'), lerMonitor('0'), lerMonitor('o azul'), lerMonitor('segundo monitor'), lerMonitor('monitor principal'), lerMonitor('o da direita')]).toEqual([2, 3, 0, 0, null, 2, 'principal', null]);
    expect([lerQualidade('1080p'), lerQualidade('máxima'), lerQualidade('baixa'), lerQualidade('bonita')]).toEqual(['normal', 'alta', 'leve', null]);
    const d = new Date(2026, 11, 31, 2, 5, 7);
    expect([nomeDaCaptura('Print', d, 'png'), nomeDaCaptura('Gravação', d, 'mp4', 2)]).toEqual(['Print 2026-12-31 02h05m07.png', 'Gravação 2026-12-31 02h05m07 (2).mp4']);
  });
});

it('a configuração só aceita valores conhecidos e vem sem som, sem microfone e sem licença', () => {
  const c = configPadrao();
  expect([c.gravarTela, c.gravador]).toEqual([false, GRAVADOR_PADRAO]);
  expect(juntarConfig(c, { gravador: { som: 'sim', qualidade: 'cinema', minutos: 9999, monitor: -3 } }).gravador).toEqual({ ...GRAVADOR_PADRAO, minutos: 240 });
  expect(() => soPermitido({ gravador: { som: true, pasta: 'C:\\' } })).toThrow('clique');
});

describe('com o assistente', () => {
  let deposito: Deposito;
  let saidas: DoServidor[];
  let passos: Passo[];
  let aceitar: boolean;
  let a: Assistente;
  let prints: object[];
  let monitor: MonitorUsado | undefined;
  let gravou: object[];
  let ligado: boolean;
  let impede: string;
  const config = () => deposito.ler().config;
  const cfg = (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); });
  const cartoes = () => saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : []));
  const ultima = () => saidas.findLast((m) => m.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>;
  const usa = (nome: string, args = {}): Passo => ({ texto: '', chamadas: [{ id: '1', nome, args }] });
  const video: Gravado = { caminho: join('v', 'Gravação x.mp4'), nome: 'Gravação x.mp4', ms: 65_000, bytes: 12e6, foto: { nome: 'Gravação x.mp4', mini: MINI, abrir: true } };
  beforeEach(() => {
    deposito = new Deposito(); saidas = []; passos = []; aceitar = true; prints = []; monitor = undefined; gravou = []; ligado = false; impede = '';
    cfg({ cerebro: 'openai' });
    const gravador = {
      existe: true, estado: () => GRAVADOR_PARADO, conferir: async () => { if (impede) throw new Error(impede); },
      comecar: async (o: object) => { gravou.push(o); ligado = true; return { nome: 'Gravação x.mp4', monitor: 1, monitores: 1 }; },
      parar: async () => { const g = ligado ? video : null; ligado = false; return g; },
    };
    const painel = { ler: config, mudar: async (m: object) => cfg(m), apertar: async () => 0, temGravador: () => true } as unknown as Painel;
    a = new Assistente({
      deposito, nomeProvedor: (i) => i, prazoConfirmacaoMs: 40, acabouDeTirarPrint: () => monitor !== undefined,
      registro: new Registro([
        ...ferramentasDeAjuste(painel), ...ferramentasDeGravacao(undefined, () => deposito.ler(), async () => { const g = await gravador.parar(); return g && resultadoDoGravado(g); }),
        ...ferramentasDeCaptura({ impressora: { tirar: async (p) => { prints.push(p); return { caminho: join('p', 'Print x.png'), nome: 'Print x.png', largura: 10, altura: 10, copiou: true, foto: { nome: 'Print x.png', mini: MINI, abrir: true }, ...(monitor ? { monitor } : {}) }; } }, janela: async (nome) => { if (nome !== 'discord') throw new ErroFerramenta('Não achei.'); return { id: '9', nome: 'Discord' }; }, gravador, lembrar: () => cfg({ gravarTela: true }), lixeira: async () => undefined }),
      ]),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') setTimeout(() => a.confirmar(m.pedido.id, aceitar)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift() ?? { texto: 'ok', chamadas: [] } }),
    });
  });
  it('print sai na hora, conta o arquivo, mostra a miniatura e fica na memória', async () => {
    await a.falar('1', 'tira um print');
    expect(cartoes()).toEqual([]);
    expect(prints).toEqual([{ alvo: 'tela', monitor: 0 }]);
    expect(ultima().texto).toBe('Pronto, salvei Print x.png na pasta Menoli, dentro de Imagens. Também copiei: é só colar com Ctrl+V.');
    expect(saidas.find((m) => m.tipo === 'fotos')).toMatchObject({ id: '1', fotos: [{ nome: 'Print x.png', abrir: true }] });
    expect(deposito.lembrancas.criados()).toHaveLength(1);
  });
  it('conta qual monitor saiu, e "não, o outro" corrige sem passar pela IA', async () => {
    monitor = { numero: 2, de: 2, lugar: 'da direita' };
    await a.falar('1', 'tira um print do outro monitor');
    expect(ultima().texto).toContain('É o monitor 2 de 2, o da direita. Se não era esse, diga "o outro monitor".');
    expect(ultima().fala).toBe('Print do monitor da direita salvo e copiado.');
    await a.falar('2', 'não, o outro!');
    expect(prints).toEqual([{ alvo: 'tela', monitor: 'outro' }, { alvo: 'tela', monitor: 'trocar' }]);
    monitor = undefined;
    passos = [{ texto: 'O outro o quê?', chamadas: [] }];
    await a.falar('3', 'não, o outro!');
    expect(prints).toHaveLength(2);
  });
  it('a IA pode mandar o monitor em número ou em palavra', async () => {
    passos = [usa('tirar_print', { monitor: 2 })];
    await a.falar('1', 'tira um print daquele monitor ali e me conta se salvou');
    passos = [usa('tirar_print', { monitor: 'principal' })];
    await a.falar('2', 'tira um print do que o Windows chama de principal, por gentileza');
    passos = [usa('tirar_print', { monitor: 'azul' })];
    await a.falar('3', 'tira um print daquele monitor ali e me conta se salvou');
    expect(prints).toEqual([{ alvo: 'tela', monitor: 2 }, { alvo: 'tela', monitor: 'principal' }]);
  });
  it('print de um programa pela janela dele. Sem achar, a IA assume', async () => {
    await a.falar('1', 'tira um print do Discord');
    expect(prints).toEqual([{ alvo: 'janela', monitor: 0, janela: { id: '9', nome: 'Discord' } }]);
    passos = [{ texto: 'Não achei esse programa aberto.', chamadas: [] }];
    await a.falar('2', 'tira um print do Fulano');
    expect([prints.length, ultima().texto]).toEqual([1, 'Não achei esse programa aberto.']);
  });
  it('pela IA: sem cartão se a pessoa pediu, com cartão se a ideia foi dela', async () => {
    passos = [usa('tirar_print', { alvo: 'janela' })];
    await a.falar('1', 'tira um print dessa janela e me diz se salvou direitinho');
    expect([cartoes().length, prints.length]).toEqual([0, 1]);
    aceitar = false; passos = [usa('tirar_print')];
    await a.falar('2', 'me conta uma história comprida');
    expect([cartoes().length, prints.length]).toEqual([1, 1]);
  });
  it('gravar pede um clique só na primeira vez', async () => {
    aceitar = false;
    await a.falar('1', 'grava a tela');
    expect(cartoes()[0]!.detalhe).toMatch(/Microfone: não[\s\S]*Paro sozinho em 30 minutos[\s\S]*inclusive mensagens, senhas/);
    // O clique vale para as próximas, então o botão não pode dizer "uma vez".
    expect([cartoes()[0]!.botao, gravou.length, config().gravarTela]).toEqual(['Permitir gravar', 0, false]);
    aceitar = true;
    await a.falar('2', 'grava a tela');
    expect([gravou, config().gravarTela]).toEqual([[GRAVADOR_PADRAO], true]);
    expect(ultima().texto).toContain('Gravando a sua tela, sem som. Paro sozinho em 30 minutos.');
    await a.falar('3', 'para de gravar');
    expect(ultima().texto).toBe('Pronto, parei de gravar. Salvei Gravação x.mp4, com 01:05 e 12 MB, na pasta Menoli, dentro de Vídeos.');
    await a.falar('4', 'grava a tela por 5 minutos');
    expect([cartoes().length, gravou.at(-1)]).toEqual([2, { ...GRAVADOR_PADRAO, minutos: 5 }]);
    await a.falar('5', 'terminei de gravar');
    expect(ultima().texto).toContain('Salvei Gravação x.mp4');
    await a.falar('6', 'para de gravar a tela');
    expect(ultima().texto).toBe('Eu não estou gravando a tela.');
  });
  it('nem o "Permitir tudo" tira o clique da primeira vez, do microfone e da ideia da IA', async () => {
    cfg({ autonomo: 'tudo' });
    await a.falar('1', 'grava a tela');
    expect(cartoes().at(-1)!.motivo).toContain('primeira vez');
    await a.falar('2', 'grava a tela com o microfone');
    expect(cartoes().at(-1)!.botao).toBeUndefined();
    expect(cartoes().at(-1)!.motivo).toBe('Desta vez, o microfone também entra no vídeo.');
    expect(gravou.at(-1)).toMatchObject({ microfone: true });
    expect(config().gravador.microfone).toBe(false);
    aceitar = false; passos = [usa('gravar_tela')];
    await a.falar('3', 'me conta uma história bem comprida');
    expect(cartoes().at(-1)!.motivo).toContain('a ideia foi minha');
    expect(gravou).toHaveLength(2);
    cfg({ gravador: { microfone: true } });
    await a.falar('4', 'grava a tela com o microfone');
    expect([cartoes().length, gravou.length]).toEqual([3, 3]);
  });
  it('as opções mudam falando: o que ouve pede clique, e "pergunta antes" volta a perguntar', async () => {
    aceitar = false;
    await a.falar('1', 'liga o microfone na gravação');
    expect([cartoes().at(-1)!.titulo, config().gravador.microfone]).toEqual(['Gravar o microfone', false]);
    aceitar = true;
    await a.falar('2', 'liga o microfone na gravação');
    await a.falar('3', 'qualidade da gravação alta'); await a.falar('4', 'muda o limite da gravação para 1 hora'); await a.falar('5', 'grava sempre o monitor 2');
    expect(config().gravador).toEqual({ som: false, microfone: true, monitor: 2, qualidade: 'alta', minutos: 60 });
    await a.falar('6', 'tira o microfone da gravação');
    expect(config().gravador.microfone).toBe(false);
    cfg({ gravarTela: true });
    await a.falar('7', 'pergunta antes de fazer tudo');
    expect(config().gravarTela).toBe(false);
    passos = [usa('ajustar', { opcao: 'gravar_som', valor: 'sim' })];
    await a.falar('8', 'me conta uma história bem comprida');
    expect(config().gravador.som).toBe(false);
  });
});

describe('o print no PC', () => {
  let pasta: string;
  let r: CruDoPrint;
  let pediu: unknown[];
  let minis: boolean[];
  const impressora = (m: object = {}) => new ImpressoraDoPc({ nuncaVer: () => ['WhatsApp'], pasta: async () => join(pasta, 'Menoli'), semMini: async (s) => { minis.push(s); }, tirar: async (p) => { pediu.push(p); return r; }, sistema: 'win32', agora: () => new Date(2026, 11, 31, 2, 5, 7), copiar: async () => true, ...m });
  beforeEach(() => { pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-print-'))); r = cru(); pediu = []; minis = []; return () => rmSync(pasta, { recursive: true, force: true }); });
  it('salva inteiro e nunca por cima de outro', async () => {
    const p = await impressora().tirar({ alvo: 'janela', monitor: 0 });
    await impressora().tirar({ alvo: 'tela', monitor: 2 });
    expect(p).toEqual({ caminho: join(pasta, 'Menoli', 'Print 2026-12-31 02h05m07.png'), nome: 'Print 2026-12-31 02h05m07.png', largura: 1920, altura: 1080, copiou: true, foto: { nome: 'Print 2026-12-31 02h05m07.png', mini: MINI, abrir: true }, programa: 'Code' });
    expect(readFileSync(p.caminho)).toEqual(PNG);
    expect(readdirSync(join(pasta, 'Menoli'))).toHaveLength(2);
    expect(pediu).toEqual([{ alvo: 'janela', monitor: 0, base: -1 }, { alvo: 'tela', monitor: 2, base: -1 }]);
    expect(minis).toEqual([true, false, true, false]);
  });
  it.each([[{ titulo: 'Conversa', programa: 'WhatsApp' }], [{ titulo: 'Meu cofre', programa: 'KeePassXC' }]])('com janela proibida, nada chega ao disco nem ao copiar', async (j) => {
    r = cru({ janelas: [{ titulo: 'ok', programa: 'Code' }, j] });
    const copiar = vi.fn(async () => true);
    await expect(impressora({ copiar }).tirar({ alvo: 'tudo', monitor: 0 })).rejects.toThrow('nunca olhar');
    expect([existsSync(join(pasta, 'Menoli')), copiar.mock.calls.length]).toEqual([false, 0]);
  });
  const DUAS = [{ x: 0, y: 0, largura: 1920, altura: 1080, principal: true }, { x: 1920, y: 0, largura: 1920, altura: 1080, principal: false }];
  it('diz qual monitor foi, e "o outro" logo em seguida é o que não saiu', async () => {
    let hora = Date.UTC(2026, 11, 31, 5);
    const i = impressora({ agora: () => new Date(hora) });
    const tirar = async (monitor: Parameters<typeof i.tirar>[0]['monitor'], saiu: number) => { r = cru({ monitor: saiu, telas: DUAS }); const p = await i.tirar({ alvo: 'tela', monitor }); return [(pediu.at(-1) as { monitor: unknown; base: number }).monitor, (pediu.at(-1) as { base: number }).base, p.monitor?.lugar]; };
    expect(i.acabouDeTirar()).toBe(false);
    expect(await tirar('outro', 2)).toEqual(['outro', -1, 'da direita']);
    // A mesma frase de novo, na hora: saiu o errado.
    hora += 20_000; expect(await tirar('outro', 1)).toEqual(['outro', 1, 'da esquerda']);
    expect(i.acabouDeTirar()).toBe(true);
    // Mais tarde, é um print novo, e vale onde a pessoa está.
    hora += 90_000; expect(await tirar('outro', 2)).toEqual(['outro', -1, 'da direita']);
    // "não, o outro" vale por mais tempo.
    hora += 90_000; expect(await tirar('trocar', 1)).toEqual(['outro', 1, 'da esquerda']);
    hora += 130_000; expect(i.acabouDeTirar()).toBe(false);
    r = cru({ telas: DUAS }); await i.tirar({ alvo: 'janela', monitor: 0 });
    expect(i.acabouDeTirar()).toBe(false);
  });
  it('com um monitor só não fala de monitor, e a janela pedida leva o nome dela', async () => {
    r = cru({ monitor: 1, telas: DUAS.slice(0, 1) });
    expect(await impressora().tirar({ alvo: 'tela', monitor: 0 })).not.toHaveProperty('monitor');
    expect((await impressora().tirar({ alvo: 'janela', monitor: 0, janela: { id: '77', nome: 'Google Chrome' } })).programa).toBe('Google Chrome');
    expect(pediu.at(-1)).toEqual({ alvo: 'janela', monitor: 0, base: -1, janela: '77' });
    r = cru({ erro: 'janela' });
    await expect(impressora().tirar({ alvo: 'janela', monitor: 0, janela: { id: '77', nome: 'Discord' } })).rejects.toThrow('A janela de Discord não está aparecendo');
  });
  it('conta o que deu errado sem travar', async () => {
    r = cru({ erro: 'monitor', monitores: 2 });
    await expect(impressora().tirar({ alvo: 'tela', monitor: 3 })).rejects.toThrow('Não existe o monitor 3. Este PC tem 2.');
    r = cru({ erro: 'monitor', monitores: 1 });
    await expect(impressora().tirar({ alvo: 'tela', monitor: 'outro' })).rejects.toThrow('só tem um monitor');
    r = cru({ erro: 'janela' });
    await expect(impressora().tirar({ alvo: 'janela', monitor: 0 })).rejects.toThrow('nenhuma janela');
    await expect(impressora({ sistema: 'linux' }).tirar({ alvo: 'tela', monitor: 0 })).rejects.toThrow('Windows');
    r = cru();
    expect((await impressora({ copiar: async () => { throw new Error('x'); } }).tirar({ alvo: 'tela', monitor: 0 })).copiou).toBe(false);
  });
});

describe('o serviço que grava', () => {
  let pasta: string;
  let ordens: Array<Record<string, unknown>>;
  let programas: string;
  let livre: number;
  let hora: number;
  let sozinhos: Gravado[];
  let g: GravadorDaTela;
  const abrir = async (o = {}) => { const p = g.comecar({ ...GRAVADOR_PADRAO, ...o }); await vi.waitFor(() => expect(ordens.at(-1)).toMatchObject({ fazer: 'gravar' })); g.receber({ n: ordens.at(-1)!.n, abriu: { monitor: 1, monitores: 2 } }); return p; };
  const acabar = (m = {}) => g.receber({ n: ordens.at(-1)!.n, fim: { bytes: 5e6, mini: MINI, motivo: '', ...m } });
  beforeEach(() => {
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-video-'))); ordens = []; programas = ''; livre = 50e9; hora = new Date(2026, 11, 31, 2, 5, 7).getTime(); sozinhos = [];
    g = new GravadorDaTela({ pedir: (m) => { ordens.push(m as Record<string, unknown>); }, pasta: async () => join(pasta, 'Menoli'), programas: async () => programas, livre: async () => livre, agora: () => hora, sozinho: (x) => { sozinhos.push(x); }, nomeDoMicrofone: () => 'fifine' });
    return () => { g.fechar(); rmSync(pasta, { recursive: true, force: true }); };
  });
  it('começa, conta o tempo e entrega o vídeo', async () => {
    expect(await abrir({ microfone: true, minutos: 2 })).toEqual({ nome: 'Gravação 2026-12-31 02h05m07.mp4', monitor: 1, monitores: 2, lugar: '' });
    expect(ordens[0]).toMatchObject({ caminho: join(pasta, 'Menoli', 'Gravação 2026-12-31 02h05m07.mp4'), microfone: true, qualMicrofone: 'fifine', som: false, lado: 1080 });
    expect(g.estado()).toEqual({ etapa: 'gravando', desde: hora, ate: hora + 120_000, som: false, microfone: true });
    await expect(g.comecar(GRAVADOR_PADRAO)).rejects.toThrow('Já estou gravando');
    hora += 10_000;
    const fim = g.parar();
    expect([g.estado().etapa, ordens.at(-1)]).toEqual(['salvando', { fazer: 'parar', n: 1 }]);
    acabar();
    expect(await fim).toMatchObject({ ms: 10_000, bytes: 5e6, foto: { mini: MINI, abrir: true } });
    expect([g.estado(), await g.parar(), sozinhos]).toEqual([GRAVADOR_PARADO, null, []]);
  });
  it('não escreve por cima de um vídeo que já existe', async () => {
    mkdirSync(join(pasta, 'Menoli'));
    writeFileSync(join(pasta, 'Menoli', 'Gravação 2026-12-31 02h05m07.mp4'), 'antigo');
    expect((await abrir()).nome).toBe('Gravação 2026-12-31 02h05m07 (2).mp4');
  });
  it('recusa com outro gravador, sem espaço e fora do aplicativo', async () => {
    programas = OBS;
    await expect(g.comecar(GRAVADOR_PADRAO)).rejects.toThrow('O OBS está aberto');
    programas = ''; livre = 2e9;
    await expect(g.comecar(GRAVADOR_PADRAO)).rejects.toThrow('3 GB');
    expect([ordens, g.estado()]).toEqual([[], GRAVADOR_PARADO]);
    await expect(new GravadorDaTela({ pasta: async () => pasta }).conferir()).rejects.toThrow('aplicativo para Windows');
  });
  it('para sozinho no limite, com o disco cheio e quando o OBS abre', async () => {
    for (const [mudar, motivo] of [[() => { hora += 30 * 60_000; }, 'tempo limite'], [() => { livre = 5e8; }, 'disco'], [() => { livre = 50e9; programas = OBS; }, 'OBS']] as const) {
      programas = ''; livre = 50e9;
      await abrir(); await g.olhar();
      expect(g.estado().etapa).toBe('gravando');
      mudar();
      const olhou = g.olhar();
      await vi.waitFor(() => expect(ordens.at(-1)).toMatchObject({ fazer: 'parar' }));
      acabar(); await olhou;
      expect(sozinhos.at(-1)!.motivo).toContain(motivo);
      expect(g.estado()).toEqual(GRAVADOR_PARADO);
    }
  });
  it('a falha ao abrir volta ao normal, e a queda no meio conta o que ficou', async () => {
    const p = g.comecar(GRAVADOR_PADRAO);
    const erro = expect(p).rejects.toThrow('microfone');
    await vi.waitFor(() => expect(ordens).toHaveLength(1));
    g.receber({ n: 99, erro: 'de outra' }); g.receber({ n: 1, erro: 'Não achei nenhum microfone neste PC.' });
    await erro;
    expect([g.estado(), ordens.at(-1)]).toEqual([GRAVADOR_PARADO, { fazer: 'desistir', n: 1 }]);
    await abrir();
    acabar({ motivo: 'a gravação caiu.', mini: '<script>' });
    await vi.waitFor(() => expect(sozinhos).toMatchObject([{ motivo: 'a gravação caiu.', foto: { mini: '' } }]));
  });
  it('um clique no aviso para e conta', async () => {
    await abrir();
    g.receber({ parar: true }); acabar();
    await vi.waitFor(() => expect(sozinhos).toHaveLength(1));
    expect(sozinhos[0]!.motivo).toBeUndefined();
  });
});

it('a conta de reduzir a imagem não vira número inteiro no PowerShell', () => {
  // [Math]::Min(1, 0.25) dá 0 no PowerShell 5: a miniatura saía com 1 ponto e a foto de um monitor 4K falhava.
  for (const f of ['print.ts', 'tela.ts']) expect(readFileSync(join(import.meta.dirname, '..', 'servidor', f), 'utf8')).not.toMatch(/\[Math\]::Min\(1,/);
});

it('a janelinha recebe quando o vídeo começou', () => {
  expect([lerEstadoMini({ gravando: 5 }).gravando, lerEstadoMini({ gravando: 'x' }).gravando]).toEqual([5, 0]);
});

describe('o caminho inteiro, pelo servidor', () => {
  const pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-captura-')));
  const TOKEN = 'token-de-teste';
  const abertos: string[] = [];
  const ordens: Array<Record<string, unknown>> = [];
  const copiados: string[] = [];
  class PcFalso extends PcDeVerdade {
    override async abrirArquivo(c: string) { abertos.push(c); }
    override async estado() { return { cpu: 1, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
  }
  // Sem a lista de lugares fechados: no Windows e no Mac, a pasta temporária fica dentro de um deles.
  class LugaresFalsos extends Lugares {
    override async deCostume() { return ['Documentos', 'Imagens', 'Vídeos', 'Downloads'].map((nome) => ({ nome, caminho: join(pasta, nome) })); }
  }
  let app: Aplicativo;
  let deposito: DepositoEmArquivo;
  let ws: WebSocket;
  const chegou: DoServidor[] = [];
  const mandar = (m: DoCliente) => ws.send(JSON.stringify(m));
  const resposta = async (id: string) => { await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'resposta' && m.id === id)).toBe(true), 5000); return chegou.findLast((m) => m.tipo === 'resposta' && m.id === id) as Extract<DoServidor, { tipo: 'resposta' }>; };
  const retrato = () => (chegou.findLast((m) => m.tipo === 'retrato') as Extract<DoServidor, { tipo: 'retrato' }>).retrato;
  beforeAll(async () => {
    mkdirSync(join(pasta, 'web'));
    deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    app = new Aplicativo({
      deposito, cofre: new Cofre(join(pasta, 'chaves')), token: TOKEN, versao: '0', pastaDados: join(pasta, 'dados'), pastaWeb: join(pasta, 'web'), pastasPlugins: [], pc: new PcFalso(), jogoAberto: () => false,
      areaDeCopia: { vigia: () => ({ existe: false, ligar() {}, fechar() {} }), copiar: async () => undefined }, lugares: new LugaresFalsos(pasta, [], false), sistema: 'win32', programas: async () => '',
      tirarPrint: async () => cru(), copiarImagem: async (c) => { copiados.push(c); return true; }, gravador: (m) => { ordens.push(m as Record<string, unknown>); },
    });
    const porta = await app.iniciar(0);
    ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
    await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
    mandar({ tipo: 'entrar', token: TOKEN });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  });
  afterAll(async () => { ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  it('"tira um print": arquivo, copiar, miniatura e botões que só abrem o que ele salvou', async () => {
    mandar({ tipo: 'falar', id: 'p', texto: 'tira um print' });
    const nome = /salvei (Print .+\.png) na/.exec((await resposta('p')).texto)![1]!;
    const caminho = join(pasta, 'Imagens', 'Menoli', nome);
    expect(readFileSync(caminho)).toEqual(PNG);
    expect(copiados).toEqual([caminho]);
    expect(chegou.find((m) => m.tipo === 'fotos')).toEqual({ tipo: 'fotos', id: 'p', fotos: [{ nome, mini: MINI, abrir: true }] });
    mandar({ tipo: 'abrir_captura', nome, pasta: false }); mandar({ tipo: 'abrir_captura', nome, pasta: true }); mandar({ tipo: 'abrir_captura', nome: '..\\..\\dados.json', pasta: false });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'aviso' && m.texto.includes('Não achei'))).toBe(true));
    expect(abertos).toEqual([caminho, join(pasta, 'Imagens', 'Menoli')]);
    // Um arquivo mais novo com a palavra no nome não é o print. E nenhuma pasta precisou ser liberada.
    expect(deposito.ler().config.pastasBusca).toEqual([]);
    const outro = join(pasta, 'Imagens', 'Menoli', 'print antigo.txt'); writeFileSync(outro, 'x');
    deposito.lembrancas.seguirRastro([{ fez: 'criou', caminho: outro }], 'print antigo');
    mandar({ tipo: 'falar', id: 'a', texto: 'abre o print' });
    expect((await resposta('a')).texto).toBe(`Abrindo ${nome}.`);
    expect(abertos.at(-1)).toBe(caminho);
  });
  it('"grava a tela": cartão, aviso aceso, parar pelo aviso e o vídeo na conversa', async () => {
    mandar({ tipo: 'falar', id: 'g', texto: 'grava a tela' });
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'confirmacao')).toBe(true));
    expect(ordens).toEqual([]);
    mandar({ tipo: 'confirmar', id: (chegou.find((m) => m.tipo === 'confirmacao') as Extract<DoServidor, { tipo: 'confirmacao' }>).pedido.id, aceita: true });
    await vi.waitFor(() => expect(ordens).toHaveLength(1));
    writeFileSync(String(ordens[0]!.caminho), 'video');
    app.doGravador({ n: ordens[0]!.n, abriu: { monitor: 1, monitores: 1 } });
    expect((await resposta('g')).texto).toContain('Gravando a sua tela');
    await vi.waitFor(() => expect([retrato().gravador.etapa, retrato().config.gravarTela]).toEqual(['gravando', true]));
    mandar({ tipo: 'parar_de_gravar' });
    await vi.waitFor(() => expect(ordens.at(-1)).toMatchObject({ fazer: 'parar' }));
    app.doGravador({ n: ordens[0]!.n, fim: { bytes: 5e6, mini: MINI, motivo: '' } });
    const nome = basename(String(ordens[0]!.caminho));
    await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'resposta' && m.fala === ' ' && m.texto.includes(nome))).toBe(true));
    await vi.waitFor(() => expect(retrato().gravador.etapa).toBe('parado'));
    mandar({ tipo: 'abrir_captura', nome, pasta: true });
    await vi.waitFor(() => expect(abertos.at(-1)).toBe(join(pasta, 'Vídeos', 'Menoli')));
    mandar({ tipo: 'falar', id: 'v', texto: 'abre a gravação' });
    expect((await resposta('v')).texto).toBe(`Abrindo ${nome}.`);
  });
});
