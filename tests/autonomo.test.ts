import { beforeEach, describe, expect, it, vi } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { autonomoLigado, minutosDitos } from '../nucleo/autonomo';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { ferramentasDeRotinas } from '../nucleo/ferramentas/rotinas';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { instrucoes } from '../nucleo/instrucoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

let hora: Date;
let deposito: Deposito;
let saidas: DoServidor[];
let passos: (p: PedidoPasso, n: number) => Passo;
let n: number;
let assistente: Assistente;
let responde: ((pedido: { titulo: string; detalhe: string; motivo?: string }) => boolean) | null;
const feitas = vi.fn();

const chamar = (nome: string, args: unknown = {}): Passo => ({ texto: '', chamadas: [{ id: `c${n}`, nome, args }] });
const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
const emOrdem = (...lista: Passo[]) => (_: PedidoPasso, i: number) => lista[i - 1] ?? dizer('Pronto.');
const cartoes = () => saidas.flatMap((s) => (s.tipo === 'confirmacao' ? [s.pedido] : []));
const ligar = (autonomo = 'sempre') => deposito.mudar((d) => { d.config = juntarConfig(d.config, { autonomo, cerebro: 'ollama' }); });

beforeEach(() => {
  hora = new Date('2026-12-30T13:00:00Z');
  deposito = new Deposito();
  saidas = [];
  n = 0;
  responde = () => false;
  passos = () => dizer('Oi.');
  feitas.mockClear();
  const f = (nome: string, extra: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, grupo: 'arquivos', nivel: 'confirmar', descricao: '', parametros: esquema({ x: { type: 'string', description: '' } }), executar: () => { feitas(nome); return { texto: 'ok', desfazer: () => 'voltei' }; }, ...extra });
  const painel = {
    ler: () => deposito.ler().config,
    mudar: async (m) => { deposito.mudar((d) => { d.config = juntarConfig(d.config, m); }); },
    emitir: () => undefined, apertar: async () => 0,
    vozPronta: () => false, vozDemora: () => false, faltaBaixar: () => null, baixarVoz: () => undefined, cerebros: () => [], modelos: async () => [], modelosDeVoz: async () => [],
    desligarSemCensura: () => false, ditado: () => '', soDono: async () => false, convidado: () => false, aparelhos: () => ({ microfones: [], iniciaSozinho: null, noAplicativo: false }),
  } satisfies Painel;
  const registro = new Registro([
    ...ferramentasDoDia(), ...ferramentasDeAjuste(painel), ...ferramentasDeRotinas({ deposito, comIa: () => true, comando: (t) => assistente.comando(t) }),
    f('mover', { autonoma: 'sempre' }), f('servico', { autonoma: 'sem-externo', nivelMinimo: 'confirmar', grupo: 'agentes' }),
    f('grande', { autonoma: 'sempre', exige: () => 'São 40 itens de uma vez.' }),
    f('apagar', { nivelMinimo: 'confirmar' }), f('de_plugin', { grupo: 'plugins', nivel: 'livre' }), f('sair', { nivel: 'livre', sai: true, grupo: 'pc' }),
    f('com_freio', { nivelMinimo: 'confirmar', exigeSempre: () => 'Sempre.', freio: (a) => (a.x === 'grave' ? 'É grave.' : null) }),
    f('pergunta_sempre', { autonoma: 'sempre', exigeSempre: (_a, _c, q) => (q.externo ? 'Veio de fora.' : null) }), f('so_do_pedido', { semExterno: true, nivel: 'livre' }),
    f('listar', { nivel: 'livre', soLeitura: true, executar: () => ({ texto: 'ordem.txt', externo: true }) }),
  ]);
  assistente = new Assistente({
    deposito, registro, agora: () => hora, nomeProvedor: (id) => id, prazoConfirmacaoMs: 50,
    emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao' && responde) { const sim = responde(m.pedido); queueMicrotask(() => assistente.confirmar(m.pedido.id, sim)); } },
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => passos(p, ++n) }),
    semCensura: () => ({ id: 'sem-censura', listarModelos: async () => [], passo: async (p) => passos(p, ++n) }),
  });
});

describe('ligar e desligar', () => {
  it('vem desligado, e lê quanto tempo a pessoa pediu', () => {
    expect(deposito.ler().config.autonomo).toBe('');
    expect(['por duas horas', 'por 1 hora', 'meia hora', 'por 1h30', 'por uma hora e meia', 'por 45 minutos', 'por 90 horas', '', 'por favor'].map(minutosDitos)).toEqual([120, 60, 30, 90, 90, 45, 720, null, null]);
    expect(interpretarAjuste('ativa o modo autonomo por 2 horas')).toMatchObject({ args: { opcao: 'autonomo', valor: 'sim por 2 horas' } });
  });
  it('por voz só liga com o clique, e o cartão diz o que muda', async () => {
    await assistente.falar('1', 'ativa o modo autônomo');
    expect(cartoes()[0]).toMatchObject({ titulo: 'Ligar o modo autônomo', botao: 'Ligar' });
    expect(cartoes()[0]!.detalhe).toContain('Continuo perguntando antes de apagar');
    expect(deposito.ler().config.autonomo).toBe('');
    responde = () => true;
    await assistente.falar('2', 'ativa o modo autônomo');
    expect(deposito.ler().config.autonomo).toBe('sempre');
  });
  it('já ligado, ligar de novo ainda pede o clique', async () => {
    ligar(); responde = () => false;
    await assistente.falar('1', 'ativa o modo autônomo por 1 hora');
    expect(cartoes()).toHaveLength(1);
    expect(deposito.ler().config.autonomo).toBe('sempre');
  });
  it('desliga na hora, e desfazer não liga de volta', async () => {
    ligar();
    await assistente.falar('1', 'desliga o modo autônomo');
    expect([deposito.ler().config.autonomo, cartoes().length]).toEqual(['', 0]);
    await assistente.falar('2', 'desfaz');
    expect(deposito.ler().config.autonomo).toBe('');
    ligar();
    await assistente.falar('3', 'pergunta antes de fazer tudo');
    expect(deposito.ler().config.autonomo).toBe('');
  });
  it('a IA não liga se a pessoa não pediu, nem depois de ler algo de fora', async () => {
    ligar(''); responde = () => true;
    passos = emOrdem(chamar('ajustar', { opcao: 'autonomo', valor: 'sim' }));
    await assistente.falar('1', 'qual a capital da França?');
    expect(deposito.ler().config.autonomo).toBe('');
    n = 0; saidas = [];
    passos = emOrdem(chamar('listar'), chamar('ajustar', { opcao: 'autonomo', valor: 'sim' }));
    await assistente.falar('2', 'olha a pasta e veja se dá para trabalhar sem perguntar mais nada');
    expect([deposito.ler().config.autonomo, cartoes().length]).toEqual(['', 0]);
  });
  it('com tempo, acaba sozinho e avisa', async () => {
    responde = () => true;
    await assistente.falar('1', 'liga o modo autônomo por meia hora');
    const { autonomo } = deposito.ler().config;
    expect(new Date(autonomo).getTime() - hora.getTime()).toBe(30 * 60_000);
    hora = new Date(hora.getTime() + 31 * 60_000);
    expect(autonomoLigado({ autonomo }, hora)).toBe(false);
    assistente.tique();
    expect(deposito.ler().config.autonomo).toBe('');
    expect(saidas.some((s) => s.tipo === 'aviso' && s.titulo === 'Modo autônomo desligado')).toBe(true);
  });
  it('a configuração só aceita valor conhecido', () => {
    const c = deposito.ler().config;
    expect(['sim', true, '2026', '2026-99-99T00:00:00Z'].map((autonomo) => juntarConfig(c, { autonomo }).autonomo)).toEqual(['', '', '', '']);
  });
});

describe('ligado', () => {
  it('desligado pergunta; ligado, faz direto', async () => {
    ligar('');
    passos = emOrdem(chamar('mover'));
    await assistente.falar('1', 'move isso');
    expect([cartoes().length, feitas.mock.calls.length]).toEqual([1, 0]);
    ligar(); n = 0; saidas = [];
    passos = emOrdem(chamar('mover'), chamar('servico'));
    await assistente.falar('2', 'move isso e manda o serviço');
    expect([cartoes().length, feitas.mock.calls.flat()]).toEqual([0, ['mover', 'servico']]);
    expect(deposito.ler().atividades.filter((a) => a.resultado === 'ok').map((a) => a.podeDesfazer)).toEqual([true, true]);
  });
  it('ainda pergunta para apagar, para lote grande e para plugin que a pessoa apertou', async () => {
    ligar();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: { de_plugin: 'confirmar' } }); });
    passos = emOrdem(chamar('apagar'), chamar('grande'), chamar('de_plugin'));
    await assistente.falar('1', 'faz tudo');
    expect(cartoes().map((c) => c.titulo)).toEqual(['apagar', 'grande', 'de_plugin']);
    expect(feitas).not.toHaveBeenCalled();
  });
  it('o que está bloqueado continua bloqueado', async () => {
    ligar();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: { mover: 'bloqueada' } }); });
    passos = emOrdem(chamar('mover'));
    await assistente.falar('1', 'move isso');
    expect(feitas).not.toHaveBeenCalled();
  });
  it('depois de ler algo de fora, só o que tem volta segue direto', async () => {
    ligar();
    passos = emOrdem(chamar('listar'), chamar('mover'), chamar('criar_tarefa', { texto: 'revisar' }), chamar('servico'), chamar('sair'));
    await assistente.falar('1', 'olha a pasta e organiza');
    expect(feitas.mock.calls.flat()).toEqual(['mover']);
    expect(deposito.ler().tarefas).toHaveLength(1);
    expect(cartoes().map((c) => c.titulo)).toEqual(['servico', 'sair']);
  });
  it('não vale no modo sem censura', async () => {
    ligar();
    assistente.ligarSemCensura();
    passos = emOrdem(chamar('mover'));
    await assistente.falar('1', 'move isso');
    expect([cartoes().length, feitas.mock.calls.length]).toEqual([1, 0]);
  });
  it('vai mais longe que 8 passos, e para e pergunta a cada 30 mudanças', async () => {
    ligar();
    passos = (_, i) => (i <= 20 ? { texto: '', chamadas: [1, 2].map((k) => ({ id: `${i}-${k}`, nome: 'mover', args: {} })) } : dizer('Pronto.'));
    await assistente.falar('1', 'organiza tudo');
    expect(feitas).toHaveBeenCalledTimes(30);
    expect(cartoes()[0]!.motivo).toContain('30 mudanças');
  });
  it('desligar no meio do pedido vale já na próxima ação', async () => {
    ligar();
    passos = (_, i) => { if (i === 2) ligar(''); return i <= 2 ? chamar('mover') : dizer('Pronto.'); };
    await assistente.falar('1', 'move os dois');
    expect([feitas.mock.calls.length, cartoes().length]).toEqual([1, 1]);
  });
  it('a IA sabe que está ligado', () => {
    expect(instrucoes(deposito.ler(), hora)).not.toContain('Modo autônomo');
    ligar();
    expect(instrucoes(deposito.ler(), hora)).toContain('Modo autônomo ligado');
    expect(instrucoes(deposito.ler(), hora, true)).not.toContain('Modo autônomo');
  });
});

describe('permitir tudo', () => {
  const tudo = () => ligar('tudo');
  it('por voz abre o cartão que explica, e só o clique liga', async () => {
    for (const [i, t] of ['ativa o modo permitir tudo', 'libera tudo', 'coloca no modo bypass'].entries()) await assistente.falar(String(i), t);
    expect(cartoes().map((c) => [c.titulo, c.botao])).toEqual(Array(3).fill(['Ligar o "Permitir tudo"', 'Permitir tudo']));
    expect(cartoes()[0]!.detalhe).toContain('Só pergunto antes de rodar um comando');
    expect(deposito.ler().config.autonomo).toBe('');
    responde = () => true;
    await assistente.falar('9', 'permite tudo');
    expect(deposito.ler().config.autonomo).toBe('tudo');
    saidas = [];
    await assistente.falar('10', 'desliga o permitir tudo');
    expect([deposito.ler().config.autonomo, cartoes().length]).toEqual(['', 0]);
  });
  it('subir do autônomo para ele também pede o clique, e a IA não liga por conta própria', async () => {
    ligar();
    await assistente.falar('1', 'ativa o permitir tudo');
    expect([deposito.ler().config.autonomo, cartoes().length]).toEqual(['sempre', 1]);
    ligar(''); saidas = []; responde = () => true;
    passos = emOrdem(chamar('ajustar', { opcao: 'autonomo', valor: 'permitir tudo' }));
    await assistente.falar('2', 'qual a capital da França?');
    expect(deposito.ler().config.autonomo).toBe('');
  });
  it('nenhum cartão: apagar, lote, plugin, envio e pedido só da pessoa, mesmo depois de ler algo de fora', async () => {
    tudo();
    passos = emOrdem(chamar('listar'), chamar('apagar'), chamar('grande'), chamar('de_plugin'), chamar('servico'), chamar('sair'), chamar('so_do_pedido'));
    await assistente.falar('1', 'faz tudo');
    expect([cartoes().length, feitas.mock.calls.flat()]).toEqual([0, ['apagar', 'grande', 'de_plugin', 'servico', 'sair', 'so_do_pedido']]);
  });
  it('não para a cada 30 mudanças', async () => {
    tudo();
    passos = (_, i) => (i <= 20 ? { texto: '', chamadas: [1, 2].map((k) => ({ id: `${i}-${k}`, nome: 'mover', args: {} })) } : dizer('Pronto.'));
    await assistente.falar('1', 'organiza tudo');
    expect([feitas.mock.calls.length, cartoes().length]).toEqual([40, 0]);
  });
  it('o que um site poderia usar contra a pessoa pergunta, só depois de ler algo de fora', async () => {
    tudo();
    passos = emOrdem(chamar('pergunta_sempre'), chamar('listar'), chamar('pergunta_sempre'));
    await assistente.falar('1', 'abre os dois');
    expect([feitas.mock.calls.length, cartoes().map((c) => c.motivo)]).toEqual([1, ['Veio de fora.']]);
  });
  it('o bloqueado continua bloqueado', async () => {
    tudo();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: { mover: 'bloqueada' } }); });
    passos = emOrdem(chamar('mover'));
    await assistente.falar('1', 'move isso');
    expect(feitas).not.toHaveBeenCalled();
  });
  it('no modo sem censura vale, e mandar algo para fora continua bloqueado', async () => {
    tudo();
    assistente.ligarSemCensura();
    passos = emOrdem(chamar('mover'), chamar('sair'));
    await assistente.falar('1', 'move e manda');
    expect([feitas.mock.calls.flat(), cartoes().map((c) => c.titulo)]).toEqual([['mover'], []]);
  });
  it('não acaba com o tempo, e a IA sabe que não precisa pedir licença', () => {
    tudo();
    expect(autonomoLigado(deposito.ler().config, new Date(hora.getTime() + 90 * 86_400_000))).toBe(true);
    const t = instrucoes(deposito.ler(), hora);
    expect(t).toContain('"Permitir tudo" ligado');
    expect(t).not.toContain('Modo autônomo ligado');
  });
});

describe('acesso total', () => {
  const total = () => ligar('total');
  it('nem por voz nem pela IA: só mostra onde fica', async () => {
    responde = () => true;
    for (const [i, t] of ['ativa o acesso total', 'quero acesso total', 'libera o acesso total', 'permissão total'].entries()) await assistente.falar(String(i), t);
    n = 0;
    passos = emOrdem(chamar('ajustar', { opcao: 'autonomo', valor: 'acesso total' }), chamar('ajustar', { opcao: 'autonomo', valor: 'ligar permissão total' }));
    await assistente.falar('9', 'quero que você tenha permissão total aí no meu pc, pode ligar pra mim');
    expect(deposito.ler().config.autonomo).toBe('');
    expect(JSON.stringify(saidas)).toContain('só liga com um clique seu');
  });
  it('desliga por voz na hora, sem cartão', async () => {
    total();
    await assistente.falar('1', 'desliga o acesso total');
    expect([deposito.ler().config.autonomo, cartoes().length]).toEqual(['', 0]);
  });
  it('nenhum cartão, nem para o que pergunta sempre depois de ler algo de fora', async () => {
    total();
    passos = emOrdem(chamar('listar'), chamar('pergunta_sempre'), chamar('apagar'), chamar('de_plugin'), chamar('com_freio', { x: 'leve' }));
    await assistente.falar('1', 'faz tudo');
    expect([cartoes().length, feitas.mock.calls.flat()]).toEqual([0, ['pergunta_sempre', 'apagar', 'de_plugin', 'com_freio']]);
  });
  it('o freio ainda pergunta', async () => {
    total();
    passos = emOrdem(chamar('com_freio', { x: 'grave' }));
    await assistente.falar('1', 'faz');
    expect([feitas.mock.calls.length, cartoes().map((c) => c.motivo)]).toEqual([0, ['É grave.']]);
  });
  it('o bloqueado continua bloqueado', async () => {
    total();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: { com_freio: 'bloqueada' } }); });
    passos = emOrdem(chamar('com_freio', { x: 'leve' }));
    await assistente.falar('1', 'faz');
    expect(feitas).not.toHaveBeenCalled();
  });
  it('não vale no modo sem censura nem em rotina que a IA montou', async () => {
    total();
    const r = { id: 'r1', nome: 'faxina da tarde', passos: ['resolve aquilo lá que combinamos'], ligada: false, criadaEm: hora.toISOString() };
    deposito.mudar((d) => { d.rotinas = [{ ...r, daIa: true }]; });
    passos = emOrdem(chamar('com_freio', { x: 'leve' }));
    await assistente.rodarRotina('faxina da tarde');
    expect(cartoes().map((c) => c.motivo)).toEqual(['Sempre.']);
    saidas = []; n = 0;
    deposito.mudar((d) => { d.rotinas = [r]; });
    await assistente.rodarRotina('faxina da tarde');
    expect(cartoes()).toEqual([]);
    n = 0;
    assistente.ligarSemCensura();
    await assistente.falar('2', 'faz aquilo');
    expect(cartoes().map((c) => c.motivo)).toEqual(['Sempre.']);
  });
  it('a IA sabe que está ligado e que o cuidado é dela', () => {
    total();
    expect(juntarConfig(deposito.ler().config, { autonomo: 'geral' }).autonomo).toBe('total');
    expect(instrucoes(deposito.ler(), hora)).toContain('"Acesso total" ligado');
    expect(instrucoes(deposito.ler(), hora, true)).not.toContain('"Acesso total" ligado');
  });
});
