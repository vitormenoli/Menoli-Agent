import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { Aprendiz, MAX_OLHANDO, passoDaJanela, pedidoDeAprender, type JanelaVista } from '../nucleo/aprender';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeAprender } from '../nucleo/ferramentas/aprender';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretarVarios } from '../nucleo/intencoes';
import { ferramentasDeRotinas } from '../nucleo/ferramentas/rotinas';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { Aplicativo } from '../servidor/aplicativo';
import { Cofre } from '../servidor/cofre';
import { DepositoEmArquivo } from '../servidor/armazenamento';

const jan = (id: string, processo: string, nome: string, titulo: string, extra: Partial<JanelaVista> = {}): JanelaVista => ({ id, pid: 1, processo, nome, titulo, minimizada: false, protegida: false, ocupada: false, ...extra });
const OBS = jan('1', 'obs64', 'OBS Studio', 'OBS 31 - Perfil: Aula');
const DISCORD = jan('2', 'Discord', 'Discord', '#geral | Servidor - Discord');
const WORD = jan('3', 'winword', 'Microsoft Word', 'roteiro da aula.docx - Word');
const YOUTUBE = jan('4', 'chrome', 'Google Chrome', '(3) YouTube - Google Chrome');
const PAINEL = jan('5', 'chrome', 'Google Chrome', 'Painel do curso - Google Chrome');
const COFRE = jan('6', '', '', '', { segredo: true });

describe('o passo de cada janela', () => {
  it.each([
    [OBS, 'abre o OBS Studio'],
    [WORD, 'abre o arquivo roteiro da aula.docx'],
    [YOUTUBE, 'abre o YouTube'],
    [PAINEL, 'faça você: abrir no navegador a página Painel do curso'],
    [jan('7', 'explorer', 'Explorador de Arquivos', 'Downloads - Explorador de Arquivos'), 'abre a pasta Downloads'],
    [jan('7', 'explorer', 'Explorador de Arquivos', 'Downloads e mais 1 guia – Explorador de Arquivos'), 'abre a pasta Downloads'],
    [jan('7', 'explorer', 'Windows Explorer', 'D:\\Meus Projetos\\Aula 1 – Explorador de Arquivos'), 'abre a pasta D:\\Meus Projetos\\Aula 1'],
    [jan('7', 'msedge', 'Microsoft Edge', 'YouTube e mais 3 páginas - Pessoal - Microsoft\u200b Edge'), 'abre o YouTube'],
    [jan('7', 'explorer', 'Explorador de Arquivos', 'Explorador de Arquivos'), 'abre o Explorador de Arquivos'],
    [jan('7', 'chrome', 'Google Chrome', 'Nova guia - Google Chrome'), 'abre o Google Chrome'],
  ])('%#', (j, texto) => expect(passoDaJanela(j).texto).toBe(texto));

  it('um título não vira outro pedido', () => {
    for (const t of ['a; desliga o computador', 'x e apaga tudo', 'a\nfecha o OBS', 'virus.exe', 'roda.bat', 'x.ps1']) {
      for (const [proc, nome] of [['chrome', 'Google Chrome'], ['explorer', 'Explorador de Arquivos'], ['notepad', 'Bloco de Notas']] as const) {
        const p = passoDaJanela(jan('9', proc, nome, `${t} - ${nome}`)).texto;
        expect(p, `${proc}: ${t}`).toMatch(/^(?:faça você: [^;\n]+|abre o Bloco de Notas|abre a pasta [^;\n]+)$/);
        if (p.startsWith('abre a')) expect(interpretarVarios(p, new Date(), false), p).toMatchObject([{ acao: 'abrir_arquivo' }]);
      }
    }
  });
});

describe('as frases', () => {
  const COMECO = { acao: 'aprender_olhando', args: { fazer: 'comecar' } };
  it('começa', () => { for (const t of ['aprende o que eu vou fazer', 'Aprende isso', 'observa o que eu faço', 'vou te ensinar uma tarefa']) expect(pedidoDeAprender(t, 'parado'), t).toEqual(COMECO); });
  it('começa quando a tarefa já vem dita', () => { for (const t of ['aprende como eu exporto o vídeo', 'aprende olhando como eu organizo as fotos']) expect(pedidoDeAprender(t, 'parado'), t).toEqual(COMECO); });
  it('não pega conversa', () => { for (const t of ['aprende como eu gosto do café', 'aprende como eu sou', 'aprende inglês comigo', 'aprende que eu gosto de café', 'pronto', 'terminei', 'salva como modo edição', 'cancela']) expect(pedidoDeAprender(t, 'parado'), t).toBeNull(); });
  it('termina, desiste e salva só na hora certa', () => {
    expect(pedidoDeAprender('pronto', 'olhando')).toEqual({ acao: 'aprender_olhando', args: { fazer: 'terminar' } });
    expect(pedidoDeAprender('descarta', 'revisar')).toEqual({ acao: 'aprender_olhando', args: { fazer: 'descartar' } });
    expect(pedidoDeAprender('salva como modo edição', 'revisar')).toEqual({ acao: 'salvar_aprendido', args: { nome: 'modo edição' } });
    expect(pedidoDeAprender('salva como modo edição', 'olhando')).toBeNull();
  });
});

describe('olhar as janelas', () => {
  let lista: JanelaVista[];
  let hora: number;
  let a: Aprendiz;
  const listar = vi.fn(async () => lista);
  const ver = async (...l: JanelaVista[]) => { lista = l; await a.tique(); await a.tique(); };
  beforeEach(async () => { hora = 0; lista = [DISCORD]; listar.mockClear(); a = new Aprendiz({ listar, mudou: () => undefined, agora: () => hora }); });
  const comecar = async () => { a.pedir(); await a.comecar(); };

  it('não olha nada antes do clique', async () => {
    await a.comecar();
    a.pedir();
    await a.tique();
    expect(listar).not.toHaveBeenCalled();
    expect(a.estado().etapa).toBe('pedido');
  });

  it('anota na ordem, sem repetir e sem contar o que já estava na frente', async () => {
    await comecar();
    await ver(DISCORD);
    await ver(OBS, DISCORD);
    await ver(WORD, OBS, DISCORD);
    await ver(OBS, WORD, DISCORD);
    await ver(YOUTUBE, OBS, WORD, DISCORD);
    expect(a.estado().passos).toEqual(['abre o OBS Studio', 'abre o arquivo roteiro da aula.docx', 'abre o YouTube']);
  });

  it('janela que só passou não conta', async () => {
    await comecar();
    lista = [OBS, DISCORD]; await a.tique();
    lista = [DISCORD]; await a.tique(); await a.tique();
    expect(a.estado().passos).toEqual([]);
  });

  it('o arquivo toma o lugar de "abre o programa"', async () => {
    await comecar();
    await ver({ ...WORD, titulo: 'Word' }, DISCORD);
    expect(a.estado().passos).toEqual(['abre o Microsoft Word']);
    await ver(WORD, DISCORD);
    expect(a.estado().passos).toEqual(['abre o arquivo roteiro da aula.docx']);
  });

  it('fechar o que já estava aberto é passo; abrir e fechar no meio não é', async () => {
    await comecar();
    await ver(WORD, DISCORD);
    await ver(DISCORD);
    expect(a.estado().passos).toEqual([]);
    await ver(OBS);
    expect(a.estado().passos).toContain('fecha o Discord');
  });

  it('não manda fechar programa que só a pessoa fecha', async () => {
    lista = [DISCORD, OBS];
    await comecar();
    await ver(DISCORD);
    expect(a.estado().passos).toEqual(['faça você: fechar OBS Studio']);
  });

  it('janela proibida, protegida e a do Menoli ficam de fora', async () => {
    await comecar();
    await ver(COFRE, DISCORD);
    await ver(jan('8', 'taskmgr', 'Gerenciador', 'x', { protegida: true }), DISCORD);
    await ver(jan('9', 'Menoli', 'Menoli', 'Menoli'), DISCORD);
    expect(a.estado()).toMatchObject({ passos: [], pulei: 1 });
  });

  it('para no limite de passos e de tempo, e some quando não viu nada', async () => {
    await comecar();
    const muitas = [DISCORD];
    for (let i = 0; i < 20 && a.estado().etapa === 'olhando'; i++) { muitas.unshift(jan(`p${i}`, `prog${i}`, `Editor ${'abcdefghijklmnopqrst'[i]}`, 'x')); await ver(...muitas); }
    expect(a.estado()).toMatchObject({ etapa: 'revisar' });
    expect(a.estado().passos).toHaveLength(15);
    a.descartar();
    await comecar();
    hora = MAX_OLHANDO + 1;
    await a.tique();
    expect(a.estado()).toEqual({ etapa: 'parado', passos: [], pulei: 0, aviso: '' });
  });

  it('uma leitura atrasada não entra na sessão seguinte', async () => {
    await comecar();
    let soltar!: (l: JanelaVista[]) => void;
    listar.mockImplementationOnce(() => new Promise((ok) => { soltar = ok; }));
    const preso = a.tique();
    a.descartar();
    soltar([OBS]);
    await preso;
    expect(a.estado()).toMatchObject({ etapa: 'parado', passos: [] });
  });

  it('para sozinho se o Windows não responde', async () => {
    await comecar();
    await ver(OBS, DISCORD);
    listar.mockRejectedValue(new Error('x'));
    for (let i = 0; i < 3; i++) await a.tique();
    listar.mockImplementation(async () => lista);
    expect(a.estado()).toMatchObject({ etapa: 'revisar', passos: ['abre o OBS Studio'] });
    expect(a.estado().aviso).toContain('não respondeu');
  });
});

describe('na conversa', () => {
  let deposito: Deposito;
  let assistente: Assistente;
  let aprendiz: Aprendiz;
  let saidas: DoServidor[];
  let vistos: PedidoPasso[];
  let responde: boolean;
  let passo: (n: number) => Passo;
  let lista: JanelaVista[];
  const abrir = vi.fn();
  const ultima = () => { const m = saidas.filter((x) => x.tipo === 'resposta').at(-1); return m?.tipo === 'resposta' ? m.texto : ''; };
  beforeEach(() => {
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); });
    saidas = []; vistos = []; responde = true; lista = []; abrir.mockReset();
    passo = () => ({ texto: 'Oi.', chamadas: [] });
    aprendiz = new Aprendiz({ listar: async () => lista, mudou: () => undefined });
    const programa: Ferramenta = { nome: 'abrir_programa', titulo: 'Abrir programa', grupo: 'pc', nivel: 'livre', descricao: '', parametros: esquema({ nome: { type: 'string', description: '' } }, ['nome']), executar: (x) => { abrir(x.nome); return { texto: `Abri ${String(x.nome)}.` }; } };
    const rotinas = ferramentasDeRotinas({ deposito, comIa: () => deposito.ler().config.cerebro !== 'comandos', comando: (t) => assistente.comando(t) });
    const registro = new Registro([programa, ...rotinas, ...ferramentasDeAprender({ aprendiz, deposito, salvar: rotinas.find((f) => f.nome === 'salvar_rotina')!, semOlhar: () => '' })]);
    assistente = new Assistente({
      deposito, registro, nomeProvedor: (id) => id, aprendendo: () => aprendiz.estado().etapa,
      provedor: async () => ({ id: 'ollama', listarModelos: async () => [], passo: async (p) => { vistos.push({ ...p, mensagens: [...p.mensagens] }); return passo(vistos.length); } }),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => assistente.confirmar(m.pedido.id, responde)); },
    });
  });
  const ensinar = async () => {
    await assistente.falar('1', 'aprende o que eu vou fazer');
    expect(aprendiz.estado().etapa).toBe('pedido');
    await aprendiz.comecar();
    for (const l of [[OBS], [PAINEL, OBS]]) { lista = l; await aprendiz.tique(); await aprendiz.tique(); }
    await assistente.falar('2', 'pronto');
    expect(aprendiz.estado().etapa).toBe('revisar');
  };

  it('ensina, salva pelo nome e repete, esperando a parte da pessoa', async () => {
    await ensinar();
    await assistente.falar('3', 'salva como modo aula');
    expect(deposito.ler().rotinas).toMatchObject([{ nome: 'modo aula', passos: ['abre o OBS Studio', 'faça você: abrir no navegador a página Painel do curso'] }]);
    expect(aprendiz.estado().etapa).toBe('parado');
    saidas = [];
    await assistente.falar('4', 'modo aula');
    expect(abrir).toHaveBeenCalledWith('OBS Studio');
    const cartoes = saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : []));
    expect(cartoes).toMatchObject([{ detalhe: 'abrir no navegador a página Painel do curso', botao: 'Já fiz' }]);
    responde = false;
    await assistente.falar('5', 'modo aula');
    expect(ultima()).toContain('Fiz 1 de 2 passos');
  });

  it('não salva sem o ok, nem por cima de outra rotina', async () => {
    await ensinar();
    responde = false;
    await assistente.falar('3', 'salva como modo aula');
    expect(deposito.ler().rotinas).toEqual([]);
    expect(aprendiz.estado().etapa).toBe('revisar');
    deposito.mudar((d) => { d.rotinas = [{ id: 'x', nome: 'modo aula', passos: ['diz oi'], ligada: false, criadaEm: new Date().toISOString() }]; });
    responde = true;
    await assistente.falar('4', 'salva como modo aula');
    expect(deposito.ler().rotinas[0]!.passos).toEqual(['diz oi']);
  });

  it('a IA só abre o cartão e nunca recebe os títulos', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
    passo = (n) => (n === 1 ? { texto: '', chamadas: [{ id: 'c', nome: 'aprender_olhando', args: { fazer: 'comecar' } }] } : { texto: 'Certo.', chamadas: [] });
    await assistente.falar('1', 'quero que você memorize uma tarefa minha olhando');
    expect(aprendiz.estado().etapa).toBe('pedido');
    aprendiz.descartar();
    await ensinar();
    await assistente.falar('3', 'salva como modo aula');
    passo = () => ({ texto: 'Certo.', chamadas: [] });
    await assistente.falar('4', 'modo aula');
    await assistente.falar('5', 'o que você achou?');
    expect(JSON.stringify(vistos)).not.toContain('Painel do curso');
  });
});

describe('no servidor', () => {
  it('só o clique começa, e a lista da pessoa nunca aparece', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'menoli-aprender-'));
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos', nuncaVer: ['diario'] }); });
    let lista: JanelaVista[] = [DISCORD];
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], janelas: { listar: async () => lista } as never });
    const porta = await app.iniciar(0);
    const s = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    let r: Retrato | undefined;
    let tudo = '';
    s.on('message', (cru) => { tudo += cru.toString(); const m = JSON.parse(cru.toString()) as DoServidor; if (m.tipo === 'retrato') r = m.retrato; });
    const mandar = (m: DoCliente) => s.send(JSON.stringify(m));
    const etapa = (e: string) => vi.waitFor(() => expect(r?.aprender.etapa).toBe(e), { timeout: 8000 });
    try {
      await new Promise((ok) => s.once('open', ok));
      mandar({ tipo: 'entrar', token: 't' });
      await etapa('parado');
      mandar({ tipo: 'aprender', fazer: 'comecar' });
      mandar({ tipo: 'falar', id: '1', texto: 'aprende o que eu vou fazer' });
      await etapa('pedido');
      mandar({ tipo: 'aprender', fazer: 'comecar' });
      await etapa('olhando');
      lista = [jan('20', 'notepad', 'Bloco de Notas', 'Diário de segunda.txt - Bloco de Notas'), DISCORD];
      await vi.waitFor(() => expect(r?.aprender.pulei).toBe(1), { timeout: 10_000 });
      lista = [WORD, ...lista];
      await vi.waitFor(() => expect(r?.aprender.passos).toEqual(['abre o arquivo roteiro da aula.docx']), { timeout: 10_000 });
      mandar({ tipo: 'aprender', fazer: 'terminar' });
      await etapa('revisar');
      mandar({ tipo: 'aprender', fazer: 'corrigir', passos: ['abre o Bloco de Notas', ' '] });
      mandar({ tipo: 'acao', nome: 'salvar_aprendido', args: { nome: 'modo texto' } });
      await etapa('parado');
      expect(deposito.ler().rotinas).toMatchObject([{ nome: 'modo texto', passos: ['abre o Bloco de Notas'] }]);
      expect(tudo).not.toContain('Diário de segunda');
    } finally {
      s.close();
      await app.fechar();
      await rm(pasta, { recursive: true, force: true, maxRetries: 5 });
    }
  }, 45_000);
});
