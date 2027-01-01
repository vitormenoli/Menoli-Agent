import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo } from '../nucleo/provedores/tipos';
import { interpretarTeclas, lerMudancaDeTeclas, lerTeclas, nomeDasTeclas, teclasDoEvento } from '../nucleo/teclas';

const teclas = (t: string) => { const r = lerTeclas(t); return 'teclas' in r ? r.teclas : r.erro.slice(0, 12); };

describe('as teclas do atalho', () => {
  it('entende do jeito que a pessoa fala, escreve ou aperta', () => {
    expect(['Ctrl+Alt+K', 'control alt k', 'alt, ctrl e K', 'Ctrl mais Shift mais Espaço', 'control+alt+e', 'ctrl alt a', 'Control+Option+Enter', 'alt espaço', 'F 13', 'ctrl f9', 'Win+Shift+J'].map(teclas))
      .toEqual(['Control+Alt+K', 'Control+Alt+K', 'Control+Alt+K', 'Control+Shift+Space', 'Control+Alt+E', 'Control+Alt+A', 'Control+Alt+Enter', 'Alt+Space', 'F13', 'Control+F9', 'Shift+Super+J']);
    const ev = (code: string, m = {}) => teclasDoEvento({ code, ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, ...m });
    expect([ev('KeyK'), ev('NumpadEnter'), ev('Digit7', { altKey: false, shiftKey: true }), ev('AltLeft'), ev('Semicolon')]).toEqual(['Control+Alt+K', 'Control+Alt+Enter', 'Control+Shift+7', '', '']);
    expect([nomeDasTeclas('Control+Alt+Space'), nomeDasTeclas('Control+Alt+Enter', true)]).toEqual(['Ctrl+Alt+Espaço', 'Control+Option+Enter']);
  });
  it('recusa o que atrapalharia os outros programas', () => {
    for (const t of ['ctrl c', 'k', 'shift k', 'enter', 'ctrl enter', 'f5', 'shift f5', 'espaço', 'shift espaço', 'alt f4', 'ctrl alt', 'ctrl alt k j', 'qualquer coisa', '']) expect('erro' in lerTeclas(t), t).toBe(true);
  });
  it('a configuração só guarda o que vale, e nunca as duas iguais', () => {
    const c = configPadrao();
    expect(c.teclas).toEqual({ falar: 'Control+Alt+M', barra: 'Control+Alt+Enter' });
    expect(juntarConfig(c, { teclas: { barra: 'ctrl shift espaço' } }).teclas).toEqual({ falar: 'Control+Alt+M', barra: 'Control+Shift+Space' });
    expect(juntarConfig(c, { teclas: { barra: 'ctrl c', falar: 7 } }).teclas).toEqual(c.teclas);
    expect(juntarConfig(c, { teclas: { barra: 'ctrl alt m' } }).teclas).toEqual(c.teclas);
    expect(juntarConfig(c, { teclas: { barra: '', falar: '' } }).teclas).toEqual({ falar: '', barra: '' });
  });
});

describe('os pedidos sobre atalhos', () => {
  const valor = (t: string) => { const p = interpretarTeclas(t); return p && `${p.args.opcao}=${p.args.valor}`; };
  it('entende sem IA', () => {
    expect(['Abre a barra rápida', 'Muda o atalho da barra para Ctrl Alt K', 'troca a tecla de falar por control shift espaço', 'Tira o atalho da barra rápida.', 'volta o atalho do microfone'].map(valor))
      .toEqual(['janela=barra', 'atalho=barra: ctrl alt k', 'atalho=falar: control shift espaco', 'atalho=barra: nenhum', 'atalho=falar: normal']);
  });
  it('não toma o que é de outra coisa', () => {
    for (const t of ['abre a barra de tarefas', 'esconde a barra', 'muda o atalho do Chrome', 'cria um atalho na área de trabalho', 'tira o atalho da barra de tarefas', 'quais são os atalhos do VS Code?', 'abre a barra de chocolate.txt']) expect(valor(t), t).toBeNull();
  });
  it('lê o valor que a IA manda', () => {
    expect([lerMudancaDeTeclas('barra: Ctrl+Alt+K'), lerMudancaDeTeclas('atalho de falar, alt espaço'), lerMudancaDeTeclas('barra nenhum'), lerMudancaDeTeclas('barra: normal')])
      .toEqual([{ qual: 'barra', teclas: 'Control+Alt+K' }, { qual: 'falar', teclas: 'Alt+Space' }, { qual: 'barra', teclas: '' }, { qual: 'barra', teclas: 'Control+Alt+Enter' }]);
    expect('erro' in lerMudancaDeTeclas('ctrl alt k')).toBe(true);
  });
});

describe('mudar o atalho pela conversa', () => {
  let deposito: Deposito, a: Assistente, saidas: DoServidor[], ocupadas: string[], passos: Passo[], abriu: number;
  const teclasAgora = () => deposito.ler().config.teclas;
  const texto = () => (saidas.findLast((m) => m.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>).texto;
  const painel = (mais: Partial<Painel>) => ({
    ler: () => deposito.ler().config, mudar: async (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); }), aparelhos: () => ({ microfones: [], iniciaSozinho: null, noAplicativo: true }), ...mais,
  }) as unknown as Painel;
  const montar = (mais: Partial<Painel>) => {
    a = new Assistente({
      deposito, nomeProvedor: (i) => i, registro: new Registro(ferramentasDeAjuste(painel(mais))), emitir: (m) => saidas.push(m),
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async () => passos.shift() ?? { texto: 'ok', chamadas: [] } }),
    });
  };
  beforeEach(() => { deposito = new Deposito(); saidas = []; ocupadas = []; passos = []; abriu = 0; montar({ teclasLivres: async (t) => !ocupadas.includes(t), abrirBarra: () => { abriu++; } }); });

  it('troca, desliga, volta ao normal e desfaz, sem IA e sem cartão', async () => {
    await a.falar('1', 'muda o atalho da barra para ctrl alt k');
    expect([teclasAgora().barra, texto()]).toEqual(['Control+Alt+K', 'Pronto, agora Ctrl+Alt+K abre a barra rápida, com qualquer programa na frente.']);
    await a.falar('2', 'desfaz'); expect(teclasAgora().barra).toBe('Control+Alt+Enter');
    await a.falar('3', 'tira o atalho de falar'); expect(teclasAgora().falar).toBe('');
    await a.falar('4', 'volta o atalho de falar'); expect(teclasAgora().falar).toBe('Control+Alt+M');
    expect(saidas.some((m) => m.tipo === 'confirmacao')).toBe(false);
  });
  it('não aceita o que outro programa usa, o do outro atalho, nem uma tecla solta', async () => {
    ocupadas = ['Alt+Space'];
    for (const [pedido, resposta] of [['muda o atalho da barra para alt espaço', /Outro programa já usa Alt\+Espaço/], ['muda o atalho da barra para ctrl alt m', /já abre o microfone/], ['muda o atalho da barra para ctrl c', /pelo menos duas/]] as const) { await a.falar('1', pedido); expect(texto()).toMatch(resposta); }
    expect(teclasAgora()).toEqual(configPadrao().teclas);
  });
  it('abre a barra por voz, e fora do aplicativo explica', async () => {
    await a.falar('1', 'abre a barra rápida'); expect([abriu, texto()]).toEqual([1, 'Abri a barra rápida. Para abrir sem falar, aperte Ctrl+Alt+Enter.']);
    montar({}); await a.falar('2', 'abre a barra rápida'); expect(texto()).toMatch(/só funciona no aplicativo/);
    await a.falar('3', 'muda o atalho da barra para ctrl alt k'); expect(texto()).toMatch(/só funcionam no aplicativo/);
  });
  it('a IA só mexe nisso quando a pessoa fala de atalho', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'openai' }); });
    const chama = (): Passo => ({ texto: '', chamadas: [{ id: '1', nome: 'ajustar', args: { opcao: 'atalho', valor: 'barra: nenhum' } }] });
    passos = [chama()]; await a.falar('1', 'me explica o que é uma barra de progresso'); expect(teclasAgora().barra).toBe('Control+Alt+Enter');
    passos = [chama()]; await a.falar('2', 'não quero mais aquele atalho que abre o campo por cima de tudo'); expect(teclasAgora().barra).toBe('');
  });
});
