import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import type { Caderno } from '../nucleo/cadernos';
import { juntarConfig } from '../nucleo/config';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { CuidarDosPaineis, doTexto } from '../nucleo/cuidarDosPaineis';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDePaineis } from '../nucleo/ferramentas/paineis';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { abrirPainel, comDado, contarPainel, interpretarPainel, lerBloco, montarPainel, numeroDe, paineisDoDisco, tituloDe, vezDoBloco, vistoDe, type Bloco, type Painel } from '../nucleo/paineis';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';

const espera = async (certo: () => boolean) => { for (let i = 0; i < 400; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };
const HOJE = new Date(2027, 0, 13, 14, 10);
const GASTOS: Caderno = { id: 'gastos', nome: 'Gastos', unidade: 'R$', conta: 'soma', anotacoes: ([['2026-12-10', 100, 'Mercado'], ['2026-12-20', 900, 'Lazer'], ['2027-01-05', 150, 'Mercado'], ['2027-01-12', 50, 'Transporte']] as const).map(([dia, valor, grupo], i) => ({ id: `g-${i}0`, dia, valor, oQue: grupo, grupo })) };
const PESO: Caderno = { id: 'peso', nome: 'Peso', unidade: 'kg', conta: 'medida', meta: 70, anotacoes: [{ id: 'p-10', dia: '2026-12-01', valor: 74, oQue: '' }, { id: 'p-20', dia: '2027-01-10', valor: 72.5, oQue: '' }] };
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}-${nome}`, nome, args })) }) as Passo;
const bloco = (t: string, mais: Partial<Bloco> = {}): Bloco => ({ id: t.slice(0, 20), ...lerBloco(t, [GASTOS, PESO], HOJE), ...mais });
const fonte = (t: string) => lerBloco(t, [GASTOS, PESO], HOJE).fonte;
const numero: [string, Record<string, unknown>] = ['preencher_bloco', { forma: 'numero', valor: '126 mil', legenda: 'inscritos' }];

function montar(roteiro: (p: PedidoPasso, vez: number) => Passo | Promise<Passo> = () => passo('OK'), config: Record<string, unknown> = {}) {
  const deposito = new Deposito(), saiu: DoServidor[] = [], abriu: string[] = [], pedidos: PedidoPasso[] = [], fez: string[] = [];
  let agora = HOJE, vez = 0, livre = true, impede: string | null = null;
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); d.cadernos = structuredClone([GASTOS, PESO]); });
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({}), executar: () => { fez.push(nome); return { texto: nome }; }, ...mais });
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return roteiro(p, vez++); } } as unknown as Provedor;
  const registro: Registro = new Registro([
    ...ferramentasDePaineis({ deposito, mostrar: (id) => abriu.push(id), atualizar: (b) => cuidar.atualizar(b), paginas: () => [] }),
    f('x_ler', 'conectores', { soLeitura: true, executar: () => { fez.push('x_ler'); return { texto: '126 mil inscritos', externo: true }; } }), f('x_mandar', 'conectores'), f('criar_tarefa', 'dia'),
    f('ver_pr', 'arquivos', { soLeitura: true, nivel: 'confirmar' }),
    f('cotacao', 'dia', { soLeitura: true, parametros: esquema({ de: { type: 'string', description: 'x' } }), executar: () => { fez.push('cotacao'); return { texto: '1 dólar americano = R$ 5,43, cotação de 13/01.' }; } }),
  ]);
  const cuidar: CuidarDosPaineis = new CuidarDosPaineis({ deposito, registro, emitir: (m) => saiu.push(m), mudou: () => undefined, nomeProvedor: (id) => id, provedor: async () => provedor, agora: () => agora, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => livre, impede: () => impede });
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => agora });
  const p = (): Painel => deposito.ler().paineis[0]!;
  return { deposito, registro, cuidar, assistente, saiu, abriu, pedidos, fez, p, pronto: () => espera(() => !cuidar.andando && !cuidar.buscando.size), hora: (d: Date) => { agora = d; }, ocupar: (v: boolean) => { livre = !v; }, impedir: (v: string | null) => { impede = v; }, por: (...l: string[]) => deposito.mudar((d) => { d.paineis = [{ id: 'um', nome: 'Meu', blocos: l.map((t) => bloco(t)) }]; }) };
}

describe('uma linha vira um bloco', () => {
  it('os números dos cadernos', () => {
    expect(fonte('gastos do mês')).toEqual({ de: 'caderno', caderno: 'Gastos', mostra: 'total', quando: 'mes' });
    expect(fonte('- gastos por categoria')).toMatchObject({ mostra: 'grupos' });
    expect(fonte('últimos gastos')).toMatchObject({ mostra: 'ultimos', quando: 'tudo' });
    expect(fonte('2. peso ao longo do tempo')).toMatchObject({ caderno: 'Peso', mostra: 'tempo', quando: 'ano' });
    expect(fonte('gastos por mês')).toMatchObject({ mostra: 'tempo', quando: 'ano' });
    expect(fonte('caderno de corrida')).toMatchObject({ caderno: 'Corrida' });
    expect(fonte('o que sobrou no mês')).toMatchObject({ de: 'saldo' });
  });
  it('o dia, as consultas e as páginas', () => {
    for (const [t, de] of [['agenda', 'agenda'], ['minhas tarefas', 'tarefas'], ['lembretes', 'lembretes'], ['objetivos em andamento', 'objetivos'], ['preços vigiados', 'paginas'], ['páginas que você vigia', 'paginas'], ['preços', 'paginas']] as const) expect(fonte(t), t).toEqual({ de });
    expect(fonte('dólar')).toEqual({ de: 'cotacao', moeda: 'USD' });
    expect(lerBloco('peso', [], HOJE).fonte).toMatchObject({ de: 'caderno', caderno: 'Peso' });
    expect(fonte('cotação do peso')).toEqual({ de: 'cotacao', moeda: 'ARS' });
    expect(fonte('tempo em Recife')).toEqual({ de: 'tempo', cidade: 'Recife' });
    expect(lerBloco('Recado: pagar o João', [], HOJE)).toEqual({ titulo: '', fonte: { de: 'texto', texto: 'pagar o João' } });
  });
  it('o que ele não conhece a IA procura, no horário dito', () => {
    expect(fonte('inscritos do canal Vitor Menoli, todo dia às 9h')).toEqual({ de: 'ia', pedido: 'inscritos do canal Vitor Menoli', horas: ['09:00'], dias: [0, 1, 2, 3, 4, 5, 6] });
    expect(fonte('notícias de IA')).toMatchObject({ de: 'ia', horas: ['08:00'] });
    expect(fonte('preço do teclado novo na loja')).toMatchObject({ de: 'ia' });
    expect(lerBloco('Canal: inscritos do YouTube de segunda a sexta às 8', [], HOJE)).toMatchObject({ titulo: 'Canal', fonte: { de: 'ia', horas: ['08:00'], dias: [1, 2, 3, 4, 5] } });
    expect(() => lerBloco('??', [], HOJE)).toThrow('Diga o que mostrar');
  });
});

describe('o que aparece', () => {
  const ve = (t: string, mais: Partial<Parameters<typeof vistoDe>[1]> = {}) => vistoDe(bloco(t), { cadernos: [GASTOS, PESO], tarefas: [], lembretes: [], compromissos: [], objetivos: [], ...mais }, HOJE);
  it('o total compara com o mesmo pedaço do mês passado', () => {
    expect(ve('gastos do mês')).toEqual({ forma: 'numero', valor: 'R$ 200,00', legenda: '100% a mais que dezembro até o dia 13, 2 anotações' });
    expect(ve('gastos do mês', { cadernos: [{ ...GASTOS, meta: 400 }] })).toMatchObject({ parte: 0.5, teto: true, legenda: '50% do limite de R$ 400,00, 100% a mais que dezembro até o dia 13' });
  });
  it('barras, colunas e linha', () => {
    expect(ve('gastos por categoria')).toMatchObject({ forma: 'barras', pontos: [{ nome: 'Mercado', valor: 150, cheio: 'Mercado, 75% do total' }, { nome: 'Transporte' }] });
    const dias = ve('gastos por dia');
    expect(dias.forma === 'colunas' && dias.pontos.map((p) => p.valor)).toEqual([0, 0, 0, 0, 150, 0, 0, 0, 0, 0, 0, 50, 0]);
    expect(ve('peso ao longo do tempo')).toMatchObject({ forma: 'linha', unidade: 'kg', pontos: [{ valor: 72.5 }] });
    expect(ve('peso')).toMatchObject({ forma: 'numero', valor: '72,5 kg', legenda: expect.stringContaining('faltam 2,5 kg') });
  });
  it('uma medida sem observação mostra o dia, e não o nome do caderno', () => {
    const v = ve('últimos peso');
    expect(v.forma === 'lista' && v.itens[0]).toEqual({ id: 'p-20', texto: expect.stringMatching(/10 de janeiro/) as string, valor: '72,5 kg', tirar: 'peso' });
  });
  it('categorias demais viram Outros', () => {
    const muitos: Caderno = { ...GASTOS, anotacoes: Array.from({ length: 11 }, (_, i) => ({ id: `m-${i}00`, dia: '2027-01-05', valor: 20 - i, oQue: '', grupo: `G${i}` })) };
    const v = ve('gastos por categoria', { cadernos: [muitos] });
    expect(v.forma === 'barras' && v.pontos.length).toBe(8);
    expect(v.forma === 'barras' && v.pontos.at(-1)).toMatchObject({ nome: 'Outros', valor: 13 + 12 + 11 + 10 });
  });
  it('sem nada, ensina a começar', () => {
    expect(ve('gastos do mês', { cadernos: [] })).toEqual({ forma: 'vazio', texto: 'Diga "gastei 50 reais no mercado" e aparece aqui.' });
    expect(ve('preços vigiados')).toEqual({ forma: 'vazio', texto: 'Este aparelho não vigia páginas.' });
    expect(ve('preços vigiados', { vigiadas: [] })).toMatchObject({ forma: 'vazio', texto: expect.stringContaining('me avisa quando') });
    expect(ve('preços vigiados', { vigiadas: [{ id: 'v', nome: 'Teclado', texto: 'R$ 320,00' } as never] })).toMatchObject({ forma: 'lista', itens: [{ texto: 'Teclado', detalhe: 'R$ 320,00' }] });
  });
  it('tarefas dão para concluir ali mesmo, e a lista longa diz quantas faltam', () => {
    const v = ve('tarefas', { tarefas: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, texto: `T${i}`, feita: i === 0 })) as never });
    expect(v).toMatchObject({ forma: 'lista', mais: 1 });
    expect(v.forma === 'lista' && v.itens[0]).toEqual({ id: 't1', texto: 'T1', fazer: true });
  });
  it('o número que a IA trouxe vira gráfico, um ponto por dia', () => {
    let b = bloco('inscritos do canal');
    for (const [d, v] of [[11, '125,9 mil'], [12, '126 mil'], [12, '126,1 mil'], [13, '126,4 mil']] as const) b = comDado(b, { forma: 'numero', valor: v }, new Date(2027, 0, d, 9));
    expect(b.historia).toEqual([{ dia: '2027-01-11', valor: 125900 }, { dia: '2027-01-12', valor: 126100 }, { dia: '2027-01-13', valor: 126400 }]);
    for (const [t, v] of [['R$ 5,43', 5.43], ['12%', 12], ['-3,5', -3.5], ['1,2 milhão', 1_200_000], ['nada', null]] as const) expect(numeroDe(t), t).toBe(v);
  });
  it('um caderno aberto mostra tudo dele', () => {
    const v = abrirPainel({ cadernos: [GASTOS], tarefas: [], lembretes: [], compromissos: [], objetivos: [], paineis: [] }, 'caderno:gastos', 'mes passado', HOJE)!;
    expect(v.caderno).toMatchObject({ nome: 'Gastos', quando: 'mes passado', total: 4 });
    expect(v.blocos.map((b) => b.titulo)).toEqual(['Em dezembro', 'Por categoria', 'Por dia', 'Anotações']);
    expect(abrirPainel({ cadernos: [], tarefas: [], lembretes: [], compromissos: [], objetivos: [], paineis: [] }, 'caderno:x', '', HOJE)).toBeNull();
  });
});

describe('montar e mexer', () => {
  const le = (t: string, paineis: Painel[] = [{ id: 'um', nome: 'Meu dinheiro', blocos: [] }]) => interpretarPainel(t, paineis, [GASTOS, PESO], HOJE);
  it('entende sem IA', () => {
    expect(le('meus painéis')).toEqual({ acao: 'painel', args: { fazer: 'ver' } });
    expect(le('abre o painel do meu dinheiro')).toEqual({ acao: 'painel', args: { fazer: 'ver', painel: 'Meu dinheiro' } });
    expect(le('cria um painel da minha saúde')).toEqual({ acao: 'painel', args: { fazer: 'criar', painel: 'Minha saúde' } });
    expect(le('cria um painel Casa com agenda, dólar e gastos por categoria')).toEqual({ acao: 'painel', args: { fazer: 'criar', painel: 'Casa', texto: 'agenda\ndólar\ngastos por categoria' } });
    expect(le('coloca o dólar no painel')).toMatchObject({ args: { fazer: 'por', painel: 'Meu dinheiro' } });
    for (const t of ['cria um painel com os inscritos do meu canal', 'abre o painel de controle', 'faz um painel solar', 'abre o painel do carro', 'coloca isso no painel']) expect(le(t), t).toBeNull();
  });
  it('o modelo cria na hora e abre na tela', async () => {
    const m = montar();
    await m.assistente.falar('a', 'cria um painel do meu dinheiro');
    expect(m.p()).toMatchObject({ nome: 'Meu dinheiro' });
    expect(m.p().blocos.map((b) => tituloDe(b, HOJE))).toEqual(['Gastos em janeiro', 'O que sobrou em janeiro', 'Gastos por categoria', 'Gastos por dia', 'Gastos: últimas anotações']);
    expect(m.abriu).toEqual([m.p().id]);
    await m.assistente.falar('b', 'desfaz');
    expect(m.deposito.ler().paineis).toEqual([]);
  });
  it('pôr, subir, tirar, renomear e apagar', async () => {
    const m = montar();
    m.por('agenda', 'tarefas');
    const faz = (fazer: string, texto = '') => m.assistente.acaoDoPainel('painel', { painel: 'um', fazer, texto });
    await faz('por', 'lembretes');
    await faz('subir', 'Lembretes');
    expect(m.p().blocos.map((b) => b.fonte.de)).toEqual(['agenda', 'lembretes', 'tarefas']);
    await faz('tirar', 'agenda');
    await faz('renomear', 'Casa');
    expect(m.p()).toMatchObject({ nome: 'Casa', blocos: [{ fonte: { de: 'lembretes' } }, { fonte: { de: 'tarefas' } }] });
  });
  it('a primeira busca sozinha pergunta; conversa com coisa de fora pergunta sempre; apagar também', () => {
    const m = montar(), f = m.registro.obter('painel')!, c = m.deposito.ler().config, deFora = { externo: true } as never, daqui = { externo: false } as never;
    const pede = { fazer: 'criar', painel: 'Canal', texto: 'inscritos do canal no YouTube' };
    expect(f.exige!(pede, c, daqui)).toContain('primeira vez');
    expect(f.exige!({ fazer: 'criar', painel: 'Dia', texto: 'agenda\ndólar' }, c, daqui)).toBeNull();
    expect(f.exigeSempre!(pede, c, deFora)).toContain('conteúdo de fora');
    expect(f.exigeSempre!(pede, c, daqui)).toBeNull();
    m.por('inscritos do canal');
    expect(f.exige!(pede, c, daqui)).toBeNull();
    expect(f.exigeSempre!({ fazer: 'apagar', painel: 'Meu' }, c, daqui)).toContain('Apaga o painel Meu');
    expect(f.detalhe!(pede, c, daqui)).toBe('Canal\n- inscritos do canal no YouTube. A IA procura todo dia, às 8h');
  });
  it('conta em texto o que está na tela', () => {
    const p: Painel = { id: 'um', nome: 'Meu', blocos: [bloco('gastos do mês'), bloco('gastos por categoria'), bloco('agenda')] };
    expect(contarPainel(montarPainel(p, { cadernos: [GASTOS], tarefas: [], lembretes: [], compromissos: [], objetivos: [] }, HOJE))).toBe('- Gastos em janeiro: R$ 200,00 (100% a mais que dezembro até o dia 13, 2 anotações)\n- Gastos por categoria: Mercado R$ 150,00; Transporte R$ 50,00\n- Agenda: Nada marcado.');
  });
});

describe('o que vem de fora', () => {
  it('a IA só consulta, preenche e não aparece no chat', async () => {
    const m = montar((_p, v) => (v === 0 ? passo('', ['x_ler', {}]) : v === 1 ? passo('', numero) : passo('OK')));
    m.por('inscritos do canal');
    m.cuidar.tique();
    await m.pronto();
    expect(m.p().blocos[0]).toMatchObject({ dado: { forma: 'numero', valor: '126 mil', deFora: true }, historia: [{ dia: '2027-01-13', valor: 126000 }] });
    const nomes = m.pedidos[0]!.ferramentas.map((f) => f.nome);
    expect(nomes).toContain('preencher_bloco');
    for (const n of ['x_mandar', 'criar_tarefa', 'painel', 'anotar_valor']) expect(nomes, n).not.toContain(n);
    expect(m.saiu.filter((x) => x.tipo === 'resposta')).toEqual([]);
  });
  it('uma permissão pedida sem ninguém ali vem negada', async () => {
    const m = montar((_p, v) => (v === 0 ? passo('', ['ver_pr', {}]) : passo('Não consegui ver sem a sua permissão.')));
    m.por('pull requests abertos no projeto');
    m.cuidar.tique();
    await m.pronto();
    expect(m.fez).toEqual([]);
    expect(m.p().blocos[0]).toMatchObject({ erro: 'Não consegui ver sem a sua permissão.' });
  });
  it('cada horário uma vez, e nunca por cima da conversa', async () => {
    const b = bloco('inscritos do canal', { em: new Date(2027, 0, 12, 8, 1).toISOString() });
    expect(vezDoBloco(b, new Date(2027, 0, 13, 7, 50))).toBeNull();
    expect(vezDoBloco(b, new Date(2027, 0, 13, 8, 5))).toBe('2027-01-13 08:00');
    const m = montar((_p, v) => (v % 2 ? passo('OK') : passo('', numero)));
    m.deposito.mudar((d) => { d.paineis = [{ id: 'um', nome: 'Meu', blocos: [b] }]; });
    m.hora(new Date(2027, 0, 13, 8, 5));
    m.ocupar(true); m.cuidar.tique();
    expect(m.cuidar.andando).toBe(false);
    m.ocupar(false); m.impedir('O uso da sessão acabou.'); m.cuidar.tique();
    expect(m.cuidar.andando).toBe(false);
    m.impedir(null); m.cuidar.tique();
    await m.pronto();
    const n = m.pedidos.length;
    m.cuidar.tique();
    await m.pronto();
    expect(m.pedidos.length).toBe(n);
  });
  it('a cotação é buscada ao abrir, sem IA, e não fica insistindo', async () => {
    const m = montar(undefined, { cerebro: 'comandos' });
    m.por('dólar');
    m.cuidar.abriu(m.p()); m.cuidar.abriu(m.p());
    await m.pronto();
    expect(m.fez).toEqual(['cotacao']);
    expect(m.p().blocos[0]).toMatchObject({ dado: { forma: 'numero', valor: 'R$ 5,43' }, historia: [{ valor: 5.43 }] });
    m.cuidar.abriu(m.p());
    expect(m.fez).toEqual(['cotacao']);
  });
  it('sem IA, um bloco dela explica o que falta', () => {
    const m = montar(undefined, { cerebro: 'comandos' });
    m.por('inscritos do canal');
    expect(() => m.cuidar.atualizar(m.p().blocos)).toThrow('ligue uma IA');
  });
  it('parar esvazia a fila, e o que chegar depois não conta', async () => {
    let solta!: (p: Passo) => void;
    const m = montar(() => new Promise<Passo>((ok) => { solta = ok; }));
    m.por('inscritos do canal', 'notícias de IA');
    m.cuidar.tique();
    await espera(() => m.pedidos.length === 1);
    expect(m.cuidar.oQueFaz).toBe('Inscritos do canal, no painel Meu');
    expect(m.cuidar.parar()).toBe(true);
    solta(passo('', numero));
    await new Promise((ok) => setTimeout(ok, 30));
    expect(m.p().blocos.every((b) => !b.dado)).toBe(true);
    expect(m.cuidar.buscando.size).toBe(0);
  });
  it('a frase da cotação vira número e legenda', () => {
    expect(doTexto({ de: 'cotacao', moeda: 'USD' }, '1 dólar americano = R$ 5,43, cotação de 13/01.')).toMatchObject({ forma: 'numero', valor: 'R$ 5,43' });
    expect(doTexto({ de: 'cotacao', moeda: 'USD' }, 'outra frase')).toMatchObject({ forma: 'texto', valor: 'outra frase' });
  });
});

describe('guardar', () => {
  it('volta de um backup, e um arquivo de fora não liga busca sozinha', () => {
    const de = montar(), para = montar(), fora = montar();
    de.deposito.mudar((d) => { d.paineis = [{ id: 'um', nome: 'Canal', blocos: [bloco('inscritos do canal', { dado: { forma: 'numero', valor: '1' }, em: HOJE.toISOString() }), bloco('agenda')] }]; });
    const c = lerCopia(JSON.stringify(montarCopia(de.deposito, '0.5.0', HOJE)));
    for (const m of [para, fora]) m.deposito.mudar((d) => { d.cadernos = []; });
    aplicarCopia(para.deposito, c, 'trocar', HOJE);
    expect(para.p().blocos[0]).toMatchObject({ dado: { valor: '1' }, fonte: { horas: ['08:00'] } });
    expect(para.deposito.ler().cadernos.map((x) => x.nome)).toEqual(['Gastos', 'Peso']);
    aplicarCopia(fora.deposito, c, 'trocar', HOJE, true);
    expect(fora.p().blocos[0]).toMatchObject({ fonte: { de: 'ia', horas: [] } });
    expect(fora.p().blocos[0]!.dado).toBeUndefined();
    expect(vezDoBloco(fora.p().blocos[0]!, HOJE)).toBeNull();
  });
  it('um arquivo estragado não derruba nada', () => {
    expect(paineisDoDisco({})).toEqual([]);
    const [p] = paineisDoDisco([null, { nome: 'X', blocos: [{ fonte: { de: 'rodar', comando: 'x' } }, { fonte: { de: 'ia', pedido: 'algo', horas: ['99:99'], dias: [9] } }, { fonte: { de: 'paginas' }, dado: { forma: 'html', valor: '<b>' } }] }]);
    expect(p!.blocos.map((b) => b.fonte)).toEqual([{ de: 'ia', pedido: 'algo', horas: [], dias: [0, 1, 2, 3, 4, 5, 6] }, { de: 'paginas' }]);
    expect(p!.blocos[1]!.dado).toBeUndefined();
  });
});
