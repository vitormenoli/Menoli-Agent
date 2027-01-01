import { describe, expect, it } from 'vitest';
import { adiantarDoDisco, adiantoDoDisco, contarMaisUma, interpretarAdiantar, lerAdianto, pedidoDaLista, POR_DIA, proximaDaLista } from '../nucleo/adiantar';
import { quadro } from '../nucleo/andamento';
import { Assistente } from '../nucleo/assistente';
import { dadosVazios, juntarConfig } from '../nucleo/config';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { CuidarDaLista } from '../nucleo/cuidarDaLista';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { ferramentaDeAdiantar } from '../nucleo/ferramentas/fora';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import type { Tarefa } from '../nucleo/tipos';

const espera = async (certo: () => boolean) => { for (let i = 0; i < 400; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };
const SEG = new Date(2027, 0, 4, 14, 10);
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}-${nome}`, nome, args })) }) as Passo;
const tarefa = (id: string, texto: string, mais: Partial<Tarefa> = {}): Tarefa => ({ id, texto, feita: false, criadaEm: new Date(2027, 0, 1, 9, Number(id.slice(1))).toISOString(), ...mais });
const LISTA = [tarefa('t2', 'Comparar microfones até R$ 300'), tarefa('t1', 'Escrever a descrição do vídeo'), tarefa('t3', 'Lavar o carro')];

function montar(roteiro: (p: PedidoPasso, vez: number) => Passo | Promise<Passo> = () => passo('Pronto.\n\nFalta você: ler.'), config: Record<string, unknown> = {}, tarefas: Tarefa[] = LISTA) {
  const deposito = new Deposito();
  let agora = SEG, vez = 0, livre = true, longe = true;
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); d.tarefas = structuredClone(tarefas); });
  const saiu: DoServidor[] = [], pedidos: PedidoPasso[] = [], fez: string[] = [];
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({}), executar: () => { fez.push(nome); return { texto: 'ok' }; }, ...mais });
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return roteiro(p, vez++); } } as unknown as Provedor;
  const registro: Registro = new Registro([
    ...ferramentasDoDia(), ferramentaDeAdiantar({ deposito, lista: () => lista, mostrar: () => saiu.push({ tipo: 'acompanhar', ver: 'tarefas' }) }),
    f('ler_pagina', 'internet' as never, { soLeitura: true, executar: () => { fez.push('ler_pagina'); return { texto: 'site', externo: true }; } }), f('x_mandar', 'conectores'), f('ver_pr', 'arquivos', { soLeitura: true, nivel: 'confirmar' }), f('ler_arquivo', 'arquivos', { soLeitura: true }),
  ]);
  const lista: CuidarDaLista = new CuidarDaLista({ deposito, registro, emitir: (m) => saiu.push(m), mudou: () => undefined, nomeProvedor: (id) => id, provedor: async () => provedor, agora: () => agora, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => livre, longe: () => longe });
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => agora });
  return {
    deposito, registro, lista, assistente, saiu, pedidos, fez, t: (id: string) => deposito.ler().tarefas.find((x) => x.id === id)!, parado: () => espera(() => !lista.andando && !lista.fazendo),
    avisos: () => saiu.flatMap((m) => (m.tipo === 'aviso' ? [m] : [])), respostas: () => saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : [])),
    hora: (d: Date) => { agora = d; }, ocupar: (v: boolean) => { livre = !v; }, perto: (v: boolean) => { longe = !v; },
    ligar: () => deposito.mudar((d) => { d.adiantar = { ligado: true }; }),
  };
}

describe('qual é a próxima', () => {
  const d = (tarefas: Tarefa[], adiantar = { ligado: true }) => ({ tarefas, adiantar });
  it('a mais antiga que ele não tentou, e nunca a que nasceu de um site ou e-mail', () => {
    expect(proximaDaLista(d(LISTA), SEG)?.id).toBe('t1');
    expect(proximaDaLista(d(LISTA, { ligado: false }), SEG)).toBeNull();
    expect(proximaDaLista(d([tarefa('t1', 'a', { deFora: true }), tarefa('t2', 'b', { feita: true }), tarefa('t3', 'c', { adianto: { estado: 'nao', em: '', texto: '' } }), tarefa('t4', 'd')]), SEG)?.id).toBe('t4');
  });
  it('para no limite do dia e volta no outro', () => {
    let a = adiantarDoDisco({ ligado: true });
    for (let i = 0; i < POR_DIA; i++) { expect(proximaDaLista({ tarefas: LISTA, adiantar: a }, SEG)).not.toBeNull(); a = contarMaisUma(a, SEG); }
    expect(a).toMatchObject({ dia: '2027-01-04', quantas: POR_DIA });
    expect(proximaDaLista({ tarefas: LISTA, adiantar: a }, SEG)).toBeNull();
    expect(proximaDaLista({ tarefas: LISTA, adiantar: a }, new Date(2027, 0, 5, 9))).not.toBeNull();
  });
  it('do disco volta só o que tem a forma certa', () => {
    expect(adiantarDoDisco(null)).toEqual({ ligado: false });
    expect(adiantarDoDisco({ ligado: 'sim', dia: '2027-01-04', quantas: -1 })).toEqual({ ligado: false });
    expect(adiantoDoDisco({ estado: 'feito', em: SEG.toISOString(), texto: 'x' })).toBeUndefined();
    expect(adiantoDoDisco({ estado: 'pronto', em: 'ontem', texto: 'x' })).toBeUndefined();
    expect(adiantoDoDisco({ estado: 'pronto', em: SEG.toISOString(), texto: 'x'.repeat(9000), deFora: 'sim' })?.texto).toHaveLength(8000);
  });
});

describe('a resposta', () => {
  it.each(['NADA', 'Nada.', '**NADA**', 'NADA: lavar o carro é com você.'])('"%s" quer dizer que daqui não dá', (t) => { expect(lerAdianto(t).estado).toBe('nao'); });
  it('guarda o motivo, e não confunde um texto que começa com "nada"', () => {
    expect(lerAdianto('NADA: lavar o carro é com você.').texto).toBe('lavar o carro é com você.');
    expect(lerAdianto('Nada de pressa: aqui vai o roteiro.\n\n1. Abertura').estado).toBe('pronto');
    expect(lerAdianto('')).toEqual({ estado: 'nao', texto: '' });
  });
  it('o pedido leva a tarefa, avisa que as outras são só contexto e é comprido o bastante para não virar ordem', () => {
    const p = pedidoDaLista(LISTA[0]!, { tarefas: LISTA, objetivos: dadosVazios().objetivos }, SEG);
    expect(p).toContain('"Comparar microfones até R$ 300"');
    expect(p).toContain('- Lavar o carro');
    expect(p).not.toContain('- Comparar');
    expect(pedidoDaLista(tarefa('t9', 'x'), { tarefas: [], objetivos: dadosVazios().objetivos }, SEG).length).toBeGreaterThan(280);
  });
});

describe('as frases', () => {
  it.each<[string, string, string?]>([
    ['adianta a tarefa do microfone', 'uma', 'microfone'], ['deixa a tarefa do contador com você', 'uma', 'contador'],
    ['adianta as minhas tarefas', 'todas'], ['adianta a minha lista', 'todas'], ['adianta minha lista de tarefas enquanto eu durmo', 'ligar'], ['adianta as minhas tarefas sozinho', 'ligar'], ['para de adiantar as minhas tarefas', 'desligar'],
    ['o que você adiantou da tarefa do microfone?', 'ver', 'microfone'], ['mostra o que você já adiantou na tarefa do vídeo', 'ver', 'vídeo'],
    ['adianta o vídeo 10 segundos', ''], ['adianta o relógio', ''], ['cria a tarefa adiantar o relatório', ''], ['quais são as minhas tarefas', ''], ['deixa a luz acesa', ''], ['deixa isso contigo', ''],
  ])('%s', (frase, fazer, t) => { expect(interpretarAdiantar(frase)).toEqual(fazer ? { acao: 'adiantar_tarefa', args: { fazer, ...(t ? { tarefa: t } : {}) } } : null); });
});

describe('adiantar', () => {
  it('pedida, trabalha em segundo plano, guarda na tarefa e avisa, sem concluir', async () => {
    const m = montar(async () => { await new Promise((ok) => setTimeout(ok, 30)); return passo('Três modelos.\n\nFalta você: escolher.'); });
    await m.assistente.falar('1', 'adianta a tarefa dos microfones');
    expect(m.respostas().at(-1)).toContain('Estou adiantando "Comparar microfones até R$ 300"');
    expect(m.lista.fazendo).toBe('t2');
    expect(quadro({ equipe: { agentes: [], trabalhos: [...m.lista.trabalhos] }, servicos: [], comandos: [], corte: null, andamento: { pedidos: [], marcas: {} } } as never)[0]).toMatchObject({ quem: 'Sua lista', titulo: 'Adiantando: Comparar microfones até R$ 300' });
    await m.parado();
    expect(m.t('t2')).toMatchObject({ feita: false, adianto: { estado: 'pronto', texto: 'Três modelos.\n\nFalta você: escolher.', em: SEG.toISOString() } });
    expect(m.avisos()).toMatchObject([{ titulo: 'Sua lista', falar: true, texto: 'Adiantei "Comparar microfones até R$ 300". Está na sua lista.' }]);
    await m.assistente.falar('2', 'o que você adiantou da tarefa dos microfones');
    expect(m.respostas().at(-1)).toContain('Falta você: escolher.');
  });
  it('só recebe o que consulta, e o que pediria um sim vem negado sem cartão, mesmo com acesso total', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['ver_pr', {}], ['criar_tarefa', { texto: 'x' }]) : passo('Fim.')), { autonomo: 'total' });
    m.lista.fazer(m.t('t1')); await m.parado();
    const nomes = m.pedidos[0]!.ferramentas.map((x) => x.nome);
    expect(nomes).toContain('listar_tarefas');
    for (const n of ['x_mandar', 'criar_tarefa', 'concluir_tarefa', 'ler_arquivo', 'adiantar_tarefa']) expect(nomes, n).not.toContain(n);
    expect(m.fez).not.toContain('ver_pr');
    expect(m.deposito.ler().tarefas).toHaveLength(3);
    expect(m.saiu.some((x) => x.tipo === 'confirmacao')).toBe(false);
  });
  it('sozinho, só com a pessoa longe e o PC livre, uma por vez e calado', async () => {
    const m = montar();
    m.lista.tique(); expect(m.lista.fazendo).toBe('');
    m.ligar();
    m.perto(true); m.lista.tique(); expect(m.lista.fazendo).toBe('');
    m.perto(false); m.ocupar(true); m.lista.tique(); expect(m.lista.fazendo).toBe('');
    m.ocupar(false); m.lista.tique(); expect(m.lista.fazendo).toBe('t1');
    m.lista.tique(); await m.parado();
    expect(m.pedidos).toHaveLength(1);
    expect(m.avisos()).toEqual([]);
    expect(m.deposito.ler().adiantar).toEqual({ ligado: true, dia: '2027-01-04', quantas: 1 });
    for (let i = 0; i < 4; i++) { m.lista.tique(); await m.parado(); }
    expect(m.pedidos).toHaveLength(3);
  });
  it('"NADA" não vira pedido de desculpa nem texto guardado como pronto', async () => {
    const m = montar(() => passo('NADA'));
    m.lista.fazer(m.t('t3')); await m.parado();
    expect(m.t('t3').adianto).toEqual({ estado: 'nao', em: SEG.toISOString(), texto: '' });
    expect(m.avisos()).toMatchObject([{ tom: 'info', texto: 'Em "Lavar o carro" eu não consigo ajudar daqui.' }]);
  });
  it('um erro fica na tarefa e não é tentado de novo sozinho', async () => {
    const m = montar(() => { throw new Error('sem internet'); });
    m.ligar(); m.lista.tique(); await m.parado();
    expect(m.t('t1').adianto?.estado).toBe('erro');
    m.lista.tique(); await m.parado();
    expect(m.t('t2').adianto?.estado).toBe('erro');
  });
  it('a fila anda sozinha, e parar uma deixa as outras', async () => {
    const soltar: Array<() => void> = [], solta = () => { for (const f of soltar.splice(0)) f(); };
    const m = montar(() => new Promise<Passo>((ok) => { soltar.push(() => ok(passo('Aqui vai o texto.'))); }));
    await m.assistente.falar('1', 'adianta as minhas tarefas');
    expect(m.respostas().at(-1)).toContain('Vou adiantar 3 tarefas');
    expect([m.lista.fazendo, ...m.lista.naFila]).toEqual(['t2', 't1', 't3']);
    expect(() => m.lista.fazer(m.t('t1'))).toThrow('já estou adiantando');
    await m.assistente.acaoDoPainel('adiantar_tarefa', { fazer: 'parar', tarefa: 'Escrever a descrição do vídeo' });
    expect(m.lista.naFila).toEqual(['t3']);
    await espera(() => m.pedidos.length === 1);
    await m.assistente.acaoDoPainel('adiantar_tarefa', { fazer: 'parar', tarefa: 'Comparar microfones até R$ 300' });
    expect(m.lista.fazendo).toBe('t3');
    solta();
    await espera(() => m.pedidos.length === 2); solta(); await m.parado();
    expect(m.t('t2').adianto).toBeUndefined();
    expect(m.t('t3').adianto?.estado).toBe('pronto');
    expect(m.lista.parar()).toBe(false);
  });
  it('concluída no meio, o texto não volta para ela', async () => {
    const m = montar(async () => { await new Promise((ok) => setTimeout(ok, 30)); return passo('Pronto.'); });
    m.lista.fazer(m.t('t1'));
    m.deposito.mudar((d) => { d.tarefas.find((x) => x.id === 't1')!.feita = true; });
    await m.parado();
    expect(m.t('t1').adianto).toBeUndefined();
    expect(m.avisos()).toEqual([]);
  });
  it('ligar pede um cartão na primeira vez; jogar fora e desligar voltam atrás', async () => {
    const m = montar(undefined, { autonomo: 'desligado' });
    const vai = m.assistente.falar('1', 'adianta as minhas tarefas enquanto eu durmo');
    await espera(() => m.saiu.some((x) => x.tipo === 'confirmacao'));
    const c = m.saiu.flatMap((x) => (x.tipo === 'confirmacao' ? [x.pedido] : []))[0]!;
    expect(c.detalhe).toContain('Eu não mando, não compro e não concluo nada');
    m.assistente.confirmar(c.id, true); await vai;
    expect(m.deposito.ler().adiantar.ligado).toBe(true);
    m.lista.fazer(m.t('t1')); await m.parado();
    await m.assistente.falar('2', 'para de adiantar as minhas tarefas');
    expect(m.deposito.ler().adiantar.ligado).toBe(false);
    await m.assistente.falar('3', 'desfaz');
    expect(m.deposito.ler().adiantar.ligado).toBe(true);
    await m.assistente.acaoDoPainel('adiantar_tarefa', { fazer: 'tirar', tarefa: 'Escrever a descrição do vídeo' });
    expect(m.t('t1').adianto).toBeUndefined();
  });
  it('o que leu de fora fica marcado, e trava a conversa que lê', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['ler_pagina', {}]) : passo('Achei.')));
    m.lista.fazer(m.t('t1')); await m.parado();
    expect(m.t('t1').adianto?.deFora).toBe(true);
    expect(await m.registro.obter('adiantar_tarefa')!.executar({ fazer: 'ver', tarefa: 'vídeo' }, { agora: () => SEG, origem: 'ia' } as never)).toMatchObject({ externo: true });
  });
  it('a tarefa que a IA criou lendo algo de fora só anda com um clique', async () => {
    const m = montar();
    const criar = m.registro.obter('criar_tarefa')!;
    await criar.executar({ texto: 'Responder a gráfica' }, { deposito: m.deposito, agora: () => new Date(2026, 11, 1), origem: 'ia', externo: true } as never);
    await criar.executar({ texto: 'Comprar pilha' }, { deposito: m.deposito, agora: () => SEG, origem: 'ia' } as never);
    expect(m.deposito.ler().tarefas.filter((t) => t.deFora).map((t) => t.texto)).toEqual(['Responder a gráfica']);
    m.ligar();
    for (let i = 0; i < 6; i++) { m.lista.tique(); await m.parado(); }
    expect(m.deposito.ler().tarefas.filter((t) => !t.adianto).map((t) => t.texto)).toEqual(['Responder a gráfica']);
  });
  it('sem IA, diz o que falta', async () => {
    const m = montar(undefined, { cerebro: 'comandos' });
    m.ligar(); m.lista.tique(); expect(m.lista.fazendo).toBe('');
    await m.assistente.falar('1', 'adianta a tarefa dos microfones');
    expect(m.respostas().at(-1)).toContain('ligue uma IA');
  });
  it('o backup leva o texto, e um arquivo de fora não liga nem põe tarefa para andar sozinha', () => {
    const de = new Deposito(), volta = (deFora: boolean) => { const para = new Deposito(); aplicarCopia(para, lerCopia(JSON.stringify(montarCopia(de, '1.0.0', SEG))), 'trocar', SEG, deFora); return para.ler(); };
    de.mudar((d) => { d.adiantar = { ligado: true, dia: '2027-01-04', quantas: 3 }; d.tarefas = [tarefa('t1', 'a', { adianto: { estado: 'pronto', em: SEG.toISOString(), texto: 'oi' } })]; });
    expect(volta(false)).toMatchObject({ adiantar: { ligado: true }, tarefas: [{ adianto: { texto: 'oi' } }] });
    expect(volta(false).tarefas[0]!.deFora).toBeUndefined();
    expect(volta(true)).toMatchObject({ adiantar: { ligado: false }, tarefas: [{ texto: 'a', deFora: true }] });
  });
});
