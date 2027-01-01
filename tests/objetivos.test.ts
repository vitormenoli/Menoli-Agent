import { describe, expect, it } from 'vitest';
import { quadro } from '../nucleo/andamento';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { CuidarDosObjetivos, maisRigida } from '../nucleo/cuidarDosObjetivos';
import { Deposito } from '../nucleo/deposito';
import { escolherFerramentas } from '../nucleo/escolha';
import { esquema } from '../nucleo/esquema';
import { resumoDeHoje } from '../nucleo/ferramentas/dia';
import { ferramentasDeObjetivos } from '../nucleo/ferramentas/objetivos';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { acharObjetivo, acharPasso, estaNaHora, falaDeObjetivo, falarPrazo, interpretarObjetivos, lerPassos, lerPrazo, lerRitmo, objetivosDoDisco, objetivosParaTela, resumoDoObjetivo, type Objetivo } from '../nucleo/objetivos';
import type { DoServidor, PedidoConfirmacao } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';

const espera = async (certo: () => boolean) => { for (let i = 0; i < 400; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };
const SEG = new Date(2027, 0, 4, 10, 0);
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}-${nome}`, nome, args })) }) as Passo;
const um = (mais: Partial<Objetivo> = {}): Objetivo => ({
  id: 'carro-1', titulo: 'Vender o carro', pedido: 'quero vender meu carro', ate: '2027-01-31', estado: 'andando', diario: [], quando: { hora: '09:00', dias: [0, 1, 2, 3, 4, 5, 6] }, criadoEm: '2027-01-01T12:00:00Z',
  passos: [{ id: 'p-preco', texto: 'Pesquisar o preço', de: 'menoli', situacao: 'aberto' }, { id: 'p-fotos', texto: 'Tirar as fotos', de: 'pessoa', situacao: 'aberto' }], ...mais,
});

function montar(roteiro: (p: PedidoPasso, vez: number) => Passo | Promise<Passo> = () => passo('ok'), config: Record<string, unknown> = {}, lista: Objetivo[] = []) {
  const deposito = new Deposito();
  let agora = SEG, vez = 0, livre = true;
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); d.objetivos = lista; });
  const saiu: DoServidor[] = [], pedidos: PedidoPasso[] = [], mandou: string[] = [];
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({}), executar: () => ({ texto: 'ok' }), ...mais });
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return roteiro(p, vez++); } } as unknown as Provedor;
  const registro: Registro = new Registro([
    ...ferramentasDeObjetivos({ deposito, comIa: () => deposito.ler().config.cerebro !== 'comandos', avancar: (id, n, e) => cuidar.avancar(id, n, e), parar: (id) => cuidar.parar(id), mostrar: () => saiu.push({ tipo: 'acompanhar', ver: 'objetivos' }) }),
    f('ler_pagina', 'pc', { executar: () => ({ texto: 'página', externo: true }) }),
    f('x_mandar', 'conectores', { executar: () => { mandou.push('foi'); return { texto: 'mandei' }; } }), f('x_ler', 'conectores', { soLeitura: true }), f('ajustar', 'ajustes'),
  ]);
  const cuidar: CuidarDosObjetivos = new CuidarDosObjetivos({ deposito, registro, emitir: (m) => saiu.push(m), mudou: () => undefined, nomeProvedor: (id) => id, provedor: async () => provedor, agora: () => agora, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => livre });
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => agora });
  const cartao = () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])).at(-1) as PedidoConfirmacao | undefined;
  const avisos = () => saiu.flatMap((m) => (m.tipo === 'aviso' ? [m.texto] : []));
  const parado = () => espera(() => cuidar.andando.length === 0);
  return { deposito, registro, cuidar, assistente, saiu, pedidos, mandou, cartao, avisos, parado, um: (i = 0) => deposito.ler().objetivos[i]!, dia: (d: Date) => { agora = d; }, ocupar: (v: boolean) => { livre = !v; } };
}

describe('ler um objetivo', () => {
  it('separa os passos dele e os da pessoa', () => {
    expect(lerPassos('1. Pesquisar o preço\n- você: tirar as fotos\nVocê: assinar\n\n* menoli: escrever o anúncio')).toEqual([
      { texto: 'Pesquisar o preço', de: 'menoli' }, { texto: 'tirar as fotos', de: 'pessoa' }, { texto: 'assinar', de: 'pessoa' }, { texto: 'escrever o anúncio', de: 'menoli' },
    ]);
  });
  it('entende o prazo do jeito que se fala, e recusa o que já passou', () => {
    expect(lerPrazo('2027-01-31', SEG)).toBe('2027-01-31');
    expect(lerPrazo('até o fim do mês', SEG)).toBe('2027-01-31');
    expect(lerPrazo('dia 20', SEG)).toBe('2027-01-20');
    expect(lerPrazo('sem prazo', SEG)).toBe('');
    expect(() => lerPrazo('2026-12-20', SEG)).toThrow('já passou');
    expect(() => lerPrazo('quando der', SEG)).toThrow('Não entendi');
  });
  it('entende quando avançar', () => {
    expect(lerRitmo('toda segunda às 8', SEG)).toEqual({ hora: '08:00', dias: [1] });
    expect(lerRitmo('nunca', SEG)).toBeNull();
    expect(() => lerRitmo('de vez em quando', SEG)).toThrow('Não entendi');
  });
  it('do disco volta só o que tem a forma certa', () => {
    const lido = objetivosDoDisco([um(), um(), { ...um({ id: 'abcd' }), ate: 'amanhã', quando: { hora: '25:00', dias: [1] }, passos: [{ id: '../x', texto: 'a' }, null, { id: 'abcd', texto: 'b', de: 'x', situacao: 'y' }], diario: [{ quando: 'x', texto: 'a' }] } as never, { id: 'so-id' }, null, 7]);
    expect(lido).toHaveLength(2);
    expect(lido[1]).toMatchObject({ ate: '', quando: null, diario: [], passos: [{ id: 'abcd', texto: 'b', de: 'menoli', situacao: 'aberto' }] });
    expect(objetivosDoDisco('nada')).toEqual([]);
  });
  it('fala o prazo e o que falta', () => {
    expect(falarPrazo(um(), SEG)).toBe('até 31 de janeiro, faltam 27 dias');
    expect(falarPrazo(um({ ate: '2027-01-05' }), SEG)).toBe('o prazo é amanhã');
    expect(falarPrazo(um({ ate: '2027-01-01' }), SEG)).toBe('o prazo era 1 de janeiro');
    expect(resumoDoObjetivo(um(), SEG)).toBe('Vender o carro: 0 de 2 passos, até 31 de janeiro, faltam 27 dias, esperando você: Tirar as fotos');
  });
  it('acha pelo nome, por um pedaço e diz quando há dois', () => {
    const l = [um(), um({ id: 'casa-1', titulo: 'Vender a casa' }), um({ id: 'velho', titulo: 'Trocar o carro', estado: 'concluido' })];
    expect(acharObjetivo(l, 'meu carro').id).toBe('carro-1');
    expect(acharObjetivo(l, 'casa-1').id).toBe('casa-1');
    expect(() => acharObjetivo(l, 'vender')).toThrow('mais de um');
    expect(() => acharObjetivo(l, 'viagem')).toThrow('Não achei');
    expect(acharPasso(um(), 'passo 2').id).toBe('p-fotos');
    expect(acharPasso(um(), 'preco').id).toBe('p-preco');
    expect(() => acharPasso(um(), '9')).toThrow('Não achei');
  });
  it('para a tela o diário vai curto', () => {
    const diario = Array.from({ length: 40 }, (_, i) => ({ quando: SEG.toISOString(), por: 'menoli' as const, texto: String(i) }));
    expect(objetivosParaTela([um({ diario })])[0]!.diario.map((d) => d.texto)).toEqual(Array.from({ length: 12 }, (_, i) => String(i + 28)));
  });
});

describe('as frases', () => {
  it.each([
    ['avança o objetivo do carro', { objetivo: 'carro', fazer: 'avancar' }], ['Trabalha um pouco no objetivo inglês', { objetivo: 'inglês', fazer: 'avancar' }],
    ['pausa o objetivo da Mudança', { objetivo: 'Mudança', fazer: 'pausar' }], ['conclui o objetivo vender o carro', { objetivo: 'vender o carro', fazer: 'concluir' }], ['apaga meu objetivo do carro', { objetivo: 'carro', fazer: 'apagar' }],
  ])('%s', (frase, args) => expect(interpretarObjetivos(frase)).toEqual({ acao: 'mudar_objetivo', args }));
  it('o que não é isso não se mete', () => {
    for (const x of ['qual é o objetivo do jogo', 'pausa a música', 'avança o vídeo', 'escreve o objetivo do projeto', 'cria um objetivo de ler mais']) expect(interpretarObjetivos(x), x).toBeNull();
  });
  it('sem IA, criar, ver e marcar funcionam, e avançar explica o que falta', async () => {
    const m = montar(undefined, { cerebro: 'comandos', autonomo: 'tudo' });
    await m.assistente.falar('1', 'cria um objetivo de vender o carro até o fim do mês');
    expect(m.um()).toMatchObject({ titulo: 'Vender o carro', ate: '2027-01-31', estado: 'andando', quando: { hora: '09:00' } });
    await m.assistente.falar('2', 'meus objetivos');
    expect(m.saiu).toContainEqual({ tipo: 'acompanhar', ver: 'objetivos' });
    await m.assistente.falar('3', 'avança o objetivo do carro');
    expect(JSON.stringify(m.saiu)).toContain('ligue uma IA');
    await m.assistente.falar('4', 'pausa o objetivo do carro');
    expect(m.um().estado).toBe('pausado');
  });
});

describe('a ação certa vai junto', () => {
  it('"quero… até o fim do mês" abre a de criar, e falar de um passo abre a de mudar', () => {
    const { registro } = montar();
    const nomes = (texto: string) => escolherFerramentas(registro.todas(), { texto }).abertas.map((f) => f.nome);
    for (const t of ['quero vender meu carro até o fim do mês', 'preciso juntar 5 mil reais em 6 meses', 'quero aprender violão esse ano']) expect(nomes(t), t).toContain('criar_objetivo');
    expect(falaDeObjetivo([um()], 'já tirei as fotos')).toBe(true);
    expect(falaDeObjetivo([um()], 'quanto vale um carro desses')).toBe(true);
    expect(falaDeObjetivo([um()], 'conta uma piada')).toBe(false);
    expect(falaDeObjetivo([um({ estado: 'pausado' })], 'já tirei as fotos')).toBe(false);
  });
});

describe('as ações', () => {
  const agir = (m: ReturnType<typeof montar>, args: Record<string, unknown>) => m.assistente.acaoDoPainel('mudar_objetivo', { objetivo: 'carro-1', ...args });
  it('marcar, pôr, tirar e reabrir passos', async () => {
    const m = montar(undefined, {}, [um()]);
    await agir(m, { fazer: 'passo_feito', passo: 'p-fotos' });
    expect(m.um().passos[1]!.situacao).toBe('feito');
    expect(m.um().diario.at(-1)).toMatchObject({ por: 'pessoa', texto: 'Passo feito: Tirar as fotos' });
    await agir(m, { fazer: 'passo_aberto', passo: 'p-fotos' });
    await agir(m, { fazer: 'novo_passo', texto: 'você: assinar' });
    await agir(m, { fazer: 'tirar_passo', passo: '1' });
    expect(m.um().passos.map((p) => [p.texto, p.de, p.situacao])).toEqual([['Tirar as fotos', 'pessoa', 'aberto'], ['assinar', 'pessoa', 'aberto']]);
    await agir(m, { fazer: 'concluir' });
    expect(m.um()).toMatchObject({ estado: 'concluido', fim: SEG.toISOString() });
    await agir(m, { fazer: 'apagar' });
    expect(m.deposito.ler().objetivos).toEqual([]);
  });
  it('apagar falando mostra um cartão, e desfazer traz de volta', async () => {
    const m = montar(undefined, { cerebro: 'comandos' }, [um()]);
    const fim = m.assistente.falar('1', 'apaga o objetivo do carro');
    await espera(() => m.cartao() !== undefined);
    expect(m.cartao()!.titulo).toContain('Apagar o objetivo');
    m.assistente.confirmar(m.cartao()!.id, true);
    await fim;
    expect(m.deposito.ler().objetivos).toEqual([]);
    await m.assistente.desfazer('1');
    expect(m.um().titulo).toBe('Vender o carro');
  });
  it('a IA vê os que estão andando na nota, e o ajudante não vê os outros', async () => {
    const m = montar(undefined, {}, [um(), um({ id: 'ingles', titulo: 'Aprender inglês', estado: 'pausado' })]);
    await m.assistente.falar('1', 'já tirei as fotos do carro');
    const nota = JSON.stringify(m.pedidos[0]);
    expect(nota).toContain('Objetivos em andamento');
    expect(nota).toContain('esperando você: Tirar as fotos');
    expect(nota).not.toContain('Aprender inglês: ');
  });
  it('o resumo do dia conta o que espera pela pessoa', () => {
    const m = montar(undefined, {}, [um()]);
    expect(resumoDeHoje(m.deposito.ler(), SEG)).toContain('Nos seus objetivos, falta você: Tirar as fotos (Vender o carro).');
  });
});

describe('trabalhar sozinho', () => {
  it('na hora, faz o passo dele, registra e guarda o relatório no diário', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['registrar_avanco', { situacao: 'feito', passo: '1', texto: 'Vale uns R$ 42 mil' }]) : passo('Olhei a tabela: vale uns R$ 42 mil.')), {}, [um()]);
    m.cuidar.tique();
    expect(m.cuidar.andando).toEqual(['carro-1']);
    expect(quadro({ equipe: { agentes: [], trabalhos: [...m.cuidar.trabalhos] }, servicos: [], comandos: [], corte: null, andamento: { pedidos: [], marcas: {} } } as never)[0]).toMatchObject({ quem: 'Objetivo', titulo: 'Vender o carro', estado: 'andamento' });
    await m.parado();
    expect(m.um()).toMatchObject({ ultima: '2027-01-04', passos: [{ situacao: 'feito', nota: 'Vale uns R$ 42 mil' }, { situacao: 'aberto' }] });
    expect(m.um().diario.at(-1)).toMatchObject({ por: 'menoli', texto: 'Olhei a tabela: vale uns R$ 42 mil.' });
    expect(m.um().emVao).toBeUndefined();
    const nomes = m.pedidos[0]!.ferramentas.map((f) => f.nome);
    expect(nomes).toContain('registrar_avanco');
    for (const n of ['ajustar', 'criar_objetivo', 'mudar_objetivo']) expect(nomes, n).not.toContain(n);
    // No mesmo dia não repete.
    m.cuidar.tique();
    expect(m.cuidar.andando).toEqual([]);
  });
  it('ocupado, espera; e com a IA desligada não começa', () => {
    const m = montar(undefined, {}, [um()]);
    m.ocupar(true); m.cuidar.tique();
    expect(m.pedidos).toHaveLength(0);
    const s = montar(undefined, { cerebro: 'comandos' }, [um()]);
    s.cuidar.tique();
    expect(s.cuidar.andando).toEqual([]);
    expect(s.avisos()).toEqual(['"Vender o carro" está esperando você: Tirar as fotos.']);
  });
  it('avisa quando passa a precisar da pessoa', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['registrar_avanco', { situacao: 'esperando', passo: '1', texto: 'Qual é o ano do carro?' }]) : passo('Falta o ano.')), {}, [um()]);
    m.cuidar.tique(); await m.parado();
    expect(m.avisos().at(-1)).toBe('Preciso de você em "Vender o carro": Qual é o ano do carro?');
  });
  it('três vezes sem andar, pausa e explica', async () => {
    const m = montar(() => passo('Não deu.'), {}, [um()]);
    for (let d = 4; d < 7; d++) { m.dia(new Date(2027, 0, d, 10)); m.cuidar.tique(); await m.parado(); }
    expect(m.um()).toMatchObject({ estado: 'pausado', emVao: 3 });
    expect(m.avisos().at(-1)).toContain('Pausei "Vender o carro"');
    await m.assistente.acaoDoPainel('mudar_objetivo', { objetivo: 'carro-1', fazer: 'retomar' });
    expect(m.um()).toMatchObject({ estado: 'andando' });
    expect(m.um().emVao).toBeUndefined();
  });
  it('sem nada dele para fazer, lembra a pessoa só de vez em quando e não gasta IA', () => {
    const m = montar(undefined, {}, [um({ passos: [um().passos[1]!] })]);
    for (let d = 4; d < 8; d++) { m.dia(new Date(2027, 0, d, 10)); m.cuidar.tique(); }
    expect(m.pedidos).toHaveLength(0);
    expect(m.avisos()).toHaveLength(2);
  });
  it('o que sai do computador pede um sim mesmo com tudo permitido, e ler não', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['x_mandar', {}]) : passo('Mandei.')), { autonomo: 'total' }, [um()]);
    m.cuidar.tique();
    await espera(() => m.cartao() !== undefined);
    expect(m.mandou).toEqual([]);
    expect(JSON.stringify(m.cartao())).toContain('por um objetivo seu');
    m.cuidar.confirmar(m.cartao()!.id, false);
    await m.parado();
    expect(m.mandou).toEqual([]);
    const ler = { nome: 'x', grupo: 'conectores', soLeitura: true } as Ferramenta;
    expect(maisRigida(ler)).toBe(ler);
  });
  it('parar para, e o que foi apagado no meio não volta', async () => {
    let solta = (): void => undefined;
    const m = montar(() => new Promise<Passo>((ok) => { solta = () => ok(passo('fim')); }), {}, [um()]);
    await m.assistente.acaoDoPainel('mudar_objetivo', { objetivo: 'carro-1', fazer: 'avancar' });
    await espera(() => m.pedidos.length === 1);
    await m.assistente.acaoDoPainel('mudar_objetivo', { objetivo: 'carro-1', fazer: 'apagar' });
    solta(); await m.parado();
    expect(m.deposito.ler().objetivos).toEqual([]);
  });
  it('criar na tela já começa, e contar uma novidade também', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['registrar_avanco', { situacao: 'novo', texto: 'Ver o preço\nvocê: tirar as fotos' }]) : passo('Dividi em passos.')));
    await m.assistente.acaoDoPainel('criar_objetivo', { titulo: 'vender o carro', ate: '2027-01-31' });
    await m.parado();
    expect(m.um().passos.map((p) => p.de)).toEqual(['menoli', 'pessoa']);
    await m.assistente.acaoDoPainel('mudar_objetivo', { objetivo: m.um().id, fazer: 'contar', texto: 'Já tirei as fotos' });
    await m.parado();
    expect(JSON.stringify(m.pedidos.at(-1))).toContain('A pessoa contou agora: \\"Já tirei as fotos\\"');
  });
  it('depois de ler algo de fora, o objetivo lembra disso', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['ler_pagina', {}]) : passo('Li.')), { autonomo: 'tudo' }, [um()]);
    m.cuidar.tique(); await m.parado();
    expect(m.um().deFora).toBe(true);
  });
  it('a hora só vale uma vez por dia e só para quem está andando', () => {
    expect(estaNaHora(um(), new Date(2027, 0, 4, 8, 59))).toBe(false);
    expect(estaNaHora(um(), new Date(2027, 0, 4, 21, 0))).toBe(true);
    expect(estaNaHora(um({ ultima: '2027-01-04' }), SEG)).toBe(false);
    expect(estaNaHora(um({ estado: 'pausado' }), SEG)).toBe(false);
  });
});

describe('o backup', () => {
  it('leva os objetivos, e de um arquivo eles voltam pausados', () => {
    const de = montar(undefined, {}, [um()]), para = montar();
    const c = lerCopia(JSON.stringify(montarCopia(de.deposito, '0.5.0', SEG)));
    expect(c.contagem.objetivos).toBe(1);
    aplicarCopia(para.deposito, c, 'juntar', SEG, true);
    expect(para.um()).toMatchObject({ titulo: 'Vender o carro', estado: 'pausado', deFora: true });
    const volta = montar();
    aplicarCopia(volta.deposito, c, 'trocar', SEG);
    expect(volta.um().estado).toBe('andando');
  });
});
