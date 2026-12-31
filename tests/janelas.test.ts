import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { Deposito } from '../nucleo/deposito';
import { escolherJanelas, ferramentasDeJanelas, type Janela, type Janelas } from '../nucleo/ferramentas/janelas';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { JanelasDoPc } from '../servidor/ferramentas/janelas';

const agora = new Date(2026, 11, 30, 15);
const p = (t: string) => interpretar(t, agora);
const j = (id: string, processo: string, nome: string, titulo = nome, mais: Partial<Janela> = {}): Janela => ({ id, pid: Number(id) * 10, processo, nome, titulo, minimizada: false, protegida: false, ocupada: false, ...mais });

describe('frases', () => {
  it.each([
    ['põe o Discord do lado esquerdo', 'Discord', 'esquerda'],
    ['Coloca o Discord na esquerda, por favor.', 'Discord', 'esquerda'],
    ['joga o Google Chrome pra direita', 'Google Chrome', 'direita'],
    ['bota o Bloco de Notas no lado direito da tela', 'Bloco de Notas', 'direita'],
    ['pode colocar o Spotify à direita?', 'Spotify', 'direita'],
    ['manda o OBS pro outro monitor', 'OBS', 'outro_monitor'],
    ['passa o Discord para a outra tela', 'Discord', 'outro_monitor'],
    ['traz o Chrome pra frente', 'Chrome', 'frente'],
    ['traz a janela do Chrome para a frente', 'Chrome', 'frente'],
    ['minimiza o Discord pra mim', 'Discord', 'minimizar'],
    ['maximiza o Bloco de Notas', 'Bloco de Notas', 'maximizar'],
    ['restaura o Discord', 'Discord', 'restaurar'],
  ])('%s', (t, janela, acao) => expect(p(t)).toEqual({ acao: 'mexer_janela', args: { janela, acao } }));
  it.each([
    ['o que está aberto?', 'listar_janelas', {}], ['quais janelas estão abertas', 'listar_janelas', {}], ['quais programas estão abertos agora?', 'listar_janelas', {}],
    ['abre a janela do Discord', 'abrir_programa', { nome: 'Discord' }],
    ['minimiza tudo', 'minimizar_tudo', {}], ['minimiza todas as janelas', 'minimizar_tudo', {}], ['minimiza tudo menos o OBS', 'minimizar_tudo', { menos: 'obs' }],
    ['fecha o Bloco de Notas', 'fechar_programa', { janela: 'Bloco de Notas' }], ['fecha a janela do Discord aí', 'fechar_programa', { janela: 'Discord' }],
    ['próxima aba', 'mudar_aba', { acao: 'proxima' }], ['vai pra próxima aba do Chrome', 'mudar_aba', { acao: 'proxima', navegador: 'chrome' }],
    ['volta uma aba', 'mudar_aba', { acao: 'anterior' }], ['aba anterior', 'mudar_aba', { acao: 'anterior' }],
    ['abre uma nova aba', 'mudar_aba', { acao: 'nova' }], ['abre uma aba nova no navegador', 'mudar_aba', { acao: 'nova' }],
    ['fecha essa aba', 'fechar_aba', {}], ['fecha a aba do edge', 'fechar_aba', { navegador: 'edge' }],
  ])('%s', (t, acao, args) => expect(p(t)).toEqual({ acao, args }));
  it.each(['fecha tudo', 'fecha isso', 'fecha a janela', 'minimiza ele', 'fecha a conta do restaurante às oito da noite', 'põe o Discord na esquerda e o Chrome na direita', 'fecha o Chrome e o Discord', 'abre o Chrome e põe ele na esquerda', 'coloca uma música', 'fecha a pasta Downloads'])('não chuta, fica para a IA: %s', (t) => expect(interpretarVarios(t, agora)).toBeNull());
  it('não rouba pedidos que já existiam', () => {
    expect(p('coloca a voz 3')?.acao).toBe('ajustar');
    expect(p('desliga o modo sem censura')?.acao).not.toBe('fechar_programa');
    expect(p('abre o Discord')).toEqual({ acao: 'abrir_programa', args: { nome: 'Discord' } });
    expect(p('anota comprar pão e fecha a conta')).toEqual({ acao: 'anotar', args: { texto: 'comprar pão e fecha a conta' } });
    expect(interpretarVarios('minimiza o Discord e maximiza o Chrome', agora)?.map((x) => x.args.acao)).toEqual(['minimizar', 'maximizar']);
  });
});

describe('qual janela', () => {
  const lista = [j('1', 'chrome', 'Google Chrome', 'Discord - baixe agora'), j('2', 'Discord', 'Discord'), j('3', 'Code', 'Visual Studio Code'), j('4', 'devenv', 'Visual Studio'), j('5', 'Notepad', 'Notepad.exe', 'Sem título'), j('6', 'chrome', 'Google Chrome', 'Outra'), j('7', 'Taskmgr', 'Gerenciador de Tarefas', 'x', { protegida: true }), j('8', 'obs64', 'OBS Studio')];
  it.each([['discord', ['2']], ['Chrome', ['1', '6']], ['navegador', ['1', '6']], ['bloco de notas', ['5']], ['vs code', ['3']], ['visual studio', ['4']], ['obs', ['8']]])('%s', (n, ids) => expect(escolherJanelas(lista, n).map((x) => x.id)).toEqual(ids));
  it('o título nunca decide, e o que é do sistema fica de fora', () => {
    expect(() => escolherJanelas(lista, 'baixe agora')).toThrow('Não achei');
    expect(() => escolherJanelas(lista, 'gerenciador de tarefas')).toThrow('Não mexo');
    expect(() => escolherJanelas([j('1', 'a', 'Editor Azul'), j('2', 'b', 'Editor Verde')], 'editor')).toThrow('Achei mais de um');
  });
});

describe('ações', () => {
  let lista: Janela[];
  let feitas: string[];
  let teimosas: string[];
  let saidas: DoServidor[];
  let assistente: Assistente;
  let deposito: Deposito;
  let ia: (p: PedidoPasso) => Passo;
  let aoPerguntar: () => boolean;
  beforeEach(() => {
    lista = [j('1', 'chrome', 'Google Chrome', 'Vídeo'), j('2', 'Discord', 'Discord'), j('3', 'chrome', 'Google Chrome', 'Outra'), j('4', 'Taskmgr', 'Gerenciador', 'x', { protegida: true })];
    feitas = []; teimosas = []; saidas = []; aoPerguntar = () => true; ia = () => ({ texto: 'ok', chamadas: [] });
    const pc: Janelas = {
      listar: async () => lista.map((x) => ({ ...x })),
      mover: async (x, acao) => { if (teimosas.includes(x.id)) throw new ErroFerramenta('travada'); feitas.push(`${acao} ${x.id}`); return { antes: { modo: 1, l: 1, t: 2, r: 3, b: 4 }, ok: !(acao === 'frente' && x.id === '2') }; },
      repor: async (x, a) => { feitas.push(`repor ${x.id} ${a.l}`); },
      fechar: async (js) => { feitas.push(`fechar ${js.map((x) => x.id).join(',')}`); return js.filter((x) => teimosas.includes(x.id)); },
      aba: async (x, acao) => { feitas.push(`aba ${acao} ${x.id}`); },
    };
    deposito = new Deposito();
    assistente = new Assistente({
      deposito, registro: new Registro(ferramentasDeJanelas(pc)), agora: () => agora, nomeProvedor: (id) => id, prazoConfirmacaoMs: 50,
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') { const aceita = aoPerguntar(); queueMicrotask(() => assistente.confirmar(m.pedido.id, aceita)); } },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (x: PedidoPasso) => ia(x) }),
    });
  });
  const falar = async (t: string) => { await assistente.falar('t', t); return (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto; };
  const perguntas = () => saidas.filter((s) => s.tipo === 'confirmacao') as Array<Extract<DoServidor, { tipo: 'confirmacao' }>>;

  it('arruma a mais recente e desfaz', async () => {
    expect(await falar('põe o Chrome do lado direito')).toBe('Google Chrome do lado direito.');
    await falar('desfaz');
    expect(feitas).toEqual(['direita 1', 'repor 1 1']);
    expect(perguntas()).toEqual([]);
  });
  it('conta a verdade quando o Windows não deixa', async () => {
    expect(await falar('traz o Discord pra frente')).toContain('não me deixou');
  });
  it('minimiza tudo menos o que foi pedido, não para em uma travada e volta na ordem', async () => {
    teimosas = ['3'];
    expect(await falar('minimiza tudo menos o Discord')).toBe('Minimizei 1 janela. Uma não respondeu.');
    teimosas = []; feitas = [];
    await falar('minimiza tudo');
    await falar('desfaz');
    expect(feitas).toEqual(['minimizar 1', 'minimizar 2', 'minimizar 3', 'repor 3 1', 'repor 2 1', 'repor 1 1']);
  });
  it('fechar sempre pergunta, mesmo liberado, e fecha só o que mostrou', async () => {
    deposito.mudar((d) => { d.config.niveis.fechar_programa = 'livre'; });
    aoPerguntar = () => { lista.unshift(j('9', 'chrome', 'Google Chrome', 'Apareceu depois')); return true; };
    expect(await falar('fecha o Chrome')).toBe('Fechei as 2 janelas de Google Chrome.');
    expect(perguntas()[0]!.pedido.detalhe).toMatch(/Vídeo[\s\S]*Outra/);
    expect(feitas).toEqual(['fechar 1,3']);
  });
  it.each([['obs64', 'OBS Studio'], ['Adobe Premiere Pro', 'Adobe Premiere Pro'], ['Resolve', 'DaVinci Resolve'], ['Menoli', 'Menoli'], ['Taskmgr', 'Gerenciador de Tarefas']])('%s nunca é fechado, nem chega a perguntar', async (exe, nome) => {
    lista.unshift(j('8', exe, nome));
    aoPerguntar = () => true;
    expect(await falar(`fecha o ${nome}`)).toMatch(/não fecho/);
    expect(perguntas()).toEqual([]);
    expect(feitas).toEqual([]);
  });
  it('com "Permitir tudo", fecha sem cartão o programa e a aba, e continua sem fechar o OBS', async () => {
    deposito.mudar((d) => { d.config.autonomo = 'tudo'; });
    expect(await falar('fecha o Discord')).toBe('Fechei a janela de Discord.');
    expect(await falar('fecha a aba')).toBe('Fechei a aba.');
    lista.unshift(j('8', 'obs64', 'OBS Studio'));
    expect(await falar('fecha o OBS Studio')).toMatch(/não fecho/);
    expect(feitas).toEqual(['fechar 2', 'aba fechar 1']);
    expect(perguntas()).toEqual([]);
  });
  it('sem o sim, não fecha; e avisa se o programa continuou aberto', async () => {
    aoPerguntar = () => false;
    await falar('fecha o Discord');
    expect(feitas).toEqual([]);
    aoPerguntar = () => true; teimosas = ['2'];
    expect(await falar('fecha o Discord')).toContain('continua aberta');
  });
  it('não fecha outra aba se ela mudou durante a pergunta', async () => {
    aoPerguntar = () => { lista[0]!.titulo = 'Banco'; return true; };
    expect(await falar('fecha a aba')).toContain('não fechei nada');
    expect(feitas).toEqual([]);
    aoPerguntar = () => true;
    await falar('fecha a aba');
    expect(feitas).toEqual(['aba fechar 1']);
  });
  it('troca de aba no navegador usado por último, e só em navegador', async () => {
    await falar('próxima aba');
    expect(feitas).toEqual(['aba proxima 1']);
    lista = [j('2', 'Discord', 'Discord')];
    expect(await falar('próxima aba')).toContain('Não achei');
    lista = [j('1', 'chrome', 'Google Chrome', 'x', { ocupada: true })];
    expect(await falar('próxima aba')).toContain('esperando uma resposta');
  });
  it('a lista não mostra títulos; com títulos, a IA passa a precisar de confirmação', async () => {
    expect(await falar('o que está aberto?')).toBe('Aberto agora: Google Chrome (2 janelas) e Discord.');
    deposito.mudar((d) => { d.config.cerebro = 'x'; });
    let n = 0;
    ia = () => ([{ texto: '', chamadas: [{ id: 'a', nome: 'listar_janelas', args: { programa: 'chrome' } }] }, { texto: '', chamadas: [{ id: 'b', nome: 'mexer_janela', args: { janela: 'Discord', acao: 'minimizar' } }] }, { texto: 'pronto', chamadas: [] }] as Passo[])[n++]!;
    await falar('me conta algo sobre o que eu estava vendo');
    expect(perguntas()).toHaveLength(1);
    expect(feitas).toEqual(['minimizar 2']);
  });
});

describe('ponte com o sistema', () => {
  it('no Mac e no Linux diz que ainda não faz', async () => {
    for (const s of ['darwin', 'linux'] as const) await expect(new JanelasDoPc(s).listar()).rejects.toThrow('só funciona no Windows');
  });
  // Só lê. Nenhuma janela é aberta nem mexida, e nenhum título aparece no resultado do teste.
  it.runIf(process.platform === 'win32')('lista de verdade no Windows e recusa uma janela que não existe', async () => {
    const pc = new JanelasDoPc();
    const erros = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const lista = await pc.listar();
      expect(Array.isArray(lista)).toBe(true);
      expect(lista.every((x) => /^\d+$/.test(x.id) && typeof x.titulo === 'string' && typeof x.protegida === 'boolean')).toBe(true);
      for (const id of ['1', 'abc']) await expect(pc.mover({ ...j('1', 'x', 'x'), id }, 'minimizar')).rejects.toThrow('não está mais aberta');
      expect(erros).not.toHaveBeenCalled();
    } catch (e) {
      // Sem o motivo do PowerShell, uma falha só no servidor de testes não dá para entender.
      throw new Error(`${String(e)} ${JSON.stringify(erros.mock.calls.map((c) => c.map(String)))}`);
    } finally { erros.mockRestore(); pc.encerrar(); }
  }, 40_000);
});
