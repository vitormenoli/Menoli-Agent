import { describe, expect, it } from 'vitest';
import { quadro } from '../nucleo/andamento';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { aplicarCopia, lerCopia, montarCopia } from '../nucleo/copia';
import { CuidarDaRonda, soOlhar } from '../nucleo/cuidarDaRonda';
import { Deposito } from '../nucleo/deposito';
import { escolherFerramentas } from '../nucleo/escolha';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { avisoDaRonda, ferramentasDaRonda } from '../nucleo/ferramentas/ronda';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import { fatosDaRonda, interpretarRonda, jaContou, lerHorarios, novos, pedidoDaRonda, quandoRonda, resumoDaVolta, rondaDoDisco, rondaPadrao, vezDaRonda, type Ronda } from '../nucleo/ronda';

const espera = async (certo: () => boolean) => { for (let i = 0; i < 400; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };
const SEG = new Date(2027, 0, 4, 14, 10);
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}-${nome}`, nome, args })) }) as Passo;
const achado = (mais: Record<string, unknown> = {}): [string, Record<string, unknown>] => ['contar_achado', { assunto: 'Proposta da gráfica', texto: 'Eles esperam a resposta até as 18h: R$ 180.', importa: 'agora', proposta: 'Escrever a resposta', ...mais }];

function montar(roteiro: (p: PedidoPasso, vez: number) => Passo | Promise<Passo> = () => passo('Olhei tudo.'), config: Record<string, unknown> = {}, ronda: Partial<Ronda> = { ligada: true }) {
  const deposito = new Deposito();
  let agora = SEG, vez = 0, livre = true;
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); d.ronda = { ...rondaPadrao(), ...ronda }; });
  const saiu: DoServidor[] = [], pedidos: PedidoPasso[] = [], fez: string[] = [];
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({}), executar: () => { fez.push(nome); return { texto: 'ok' }; }, ...mais });
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return roteiro(p, vez++); } } as unknown as Provedor;
  const registro: Registro = new Registro([
    ...ferramentasDaRonda({ deposito, fazer: () => cuidar.fazer(), parar: () => cuidar.parar(), mostrar: () => saiu.push({ tipo: 'acompanhar', ver: 'ronda' }) }),
    f('x_ler', 'conectores', { soLeitura: true, executar: () => { fez.push('x_ler'); return { texto: 'e-mail', externo: true }; } }), f('x_mandar', 'conectores'), f('criar_tarefa', 'dia'), f('listar_tarefas', 'dia', { soLeitura: true }),
    f('ler_pagina', 'pc', { soLeitura: true, exigeSempre: (_a, _c, q) => (q.externo ? 'Endereço estranho' : null) }), f('ver_pr', 'arquivos', { soLeitura: true, nivel: 'confirmar' }), f('ler_arquivo', 'arquivos', { soLeitura: true }), f('ajustar', 'ajustes'),
  ]);
  const cuidar: CuidarDaRonda = new CuidarDaRonda({ deposito, registro, emitir: (m) => saiu.push(m), mudou: () => undefined, nomeProvedor: (id) => id, provedor: async () => provedor, agora: () => agora, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => livre });
  const assistente = new Assistente({ deposito, registro, emitir: (m) => saiu.push(m), provedor: async () => provedor, nomeProvedor: (id) => id, agora: () => agora });
  const avisos = () => saiu.flatMap((m) => (m.tipo === 'aviso' ? [m] : []));
  const respostas = () => saiu.flatMap((m) => (m.tipo === 'resposta' ? [m.texto] : []));
  const parado = () => espera(() => !cuidar.andando);
  return { deposito, registro, cuidar, assistente, saiu, pedidos, fez, avisos, respostas, parado, r: () => deposito.ler().ronda, hora: (d: Date) => { agora = d; }, ocupar: (v: boolean) => { livre = !v; } };
}

describe('os horários', () => {
  it('entende do jeito que se fala', () => {
    expect(lerHorarios('às 9, 14 e 19')).toEqual({ horas: ['09:00', '14:00', '19:00'] });
    expect(lerHorarios('todo dia às 8h30 e às 7 da noite')).toEqual({ horas: ['08:30', '19:00'], dias: [0, 1, 2, 3, 4, 5, 6] });
    expect(lerHorarios('de segunda a sexta, ao meio-dia')).toEqual({ horas: ['12:00'], dias: [1, 2, 3, 4, 5] });
    expect(lerHorarios('a cada 3 horas')).toEqual({ horas: ['08:00', '11:00', '14:00', '17:00', '20:00'] });
    expect(lerHorarios('de hora em hora, das 9 às 12')).toEqual({ horas: ['09:00', '10:00', '11:00', '12:00'] });
    expect(lerHorarios('de 2 em 2 horas')?.horas).toHaveLength(7);
    expect(lerHorarios('só em dias de semana')).toEqual({ dias: [1, 2, 3, 4, 5] });
    expect(lerHorarios('às 09:00, 14:30 de segunda a sexta')).toEqual({ horas: ['09:00', '14:30'], dias: [1, 2, 3, 4, 5] });
    for (const t of ['quando der', 'às 27', 'dia 04/01', '']) expect(lerHorarios(t), t).toBeNull();
  });
  it('fala os horários', () => {
    expect(quandoRonda(rondaPadrao())).toBe('todo dia, às 9h, 14h e 19h');
    expect(quandoRonda({ horas: ['08:30'], dias: [1, 2, 3, 4, 5] })).toBe('de segunda a sexta, às 8h30');
  });
  it('cada horário vale uma vez, e um atraso grande não conta', () => {
    const r = { ...rondaPadrao(), ligada: true };
    expect(vezDaRonda(r, SEG)).toBe('2027-01-04 14:00');
    expect(vezDaRonda({ ...r, ultima: '2027-01-04 14:00' }, SEG)).toBeNull();
    expect(vezDaRonda(r, new Date(2027, 0, 4, 18, 30))).toBeNull();
    expect(vezDaRonda(r, new Date(2027, 0, 4, 8, 0))).toBeNull();
    expect(vezDaRonda({ ...r, ligada: false }, SEG)).toBeNull();
    expect(vezDaRonda({ ...r, dias: [0] }, SEG)).toBeNull();
  });
  it('do disco volta só o que tem a forma certa', () => {
    expect(rondaDoDisco(undefined)).toEqual(rondaPadrao());
    expect(rondaDoDisco({ ligada: 'sim', horas: ['25:00', '09:00', '09:00', 7], dias: [9, 1], olhar: ['  e-mails ', 3, ''], voltas: [null, { quando: 'ontem' }, { quando: '2027-01-04T12:00:00Z', achados: [{ assunto: 'a' }, { assunto: 'b', texto: 'c', importa: 'já' }] }] }))
      .toMatchObject({ ligada: false, horas: ['09:00'], dias: [1], olhar: ['e-mails'], voltas: [{ achados: [{ assunto: 'b', importa: 'depois' }] }] });
  });
});

describe('as frases', () => {
  it.each<[string, string, string?]>([
    ['liga a ronda', 'ligar'], ['desliga a ronda', 'desligar'], ['não faz mais ronda', ''], ['faz uma ronda agora', 'agora'], ['Dá uma ronda', 'agora'], ['para a ronda', 'parar'],
    ['o que você achou na ronda?', 'ver'], ['mostra a última ronda', 'ver'], ['como foi a ronda', 'ver'],
    ['faz a ronda às 9, 14 e 19h', 'quando', 'às 9, 14 e 19h'], ['quero a ronda a cada 2 horas', 'quando', 'a cada 2 horas'],
    ['olha também os e-mails da Ana na ronda', 'olhar', 'os e-mails da Ana'], ['na ronda, olha o preço do dólar', 'olhar', 'o preço do dólar'], ['tira o preço do dólar da ronda', 'nao_olhar', 'o preço do dólar'],
    ['o que é uma ronda policial', ''], ['faz um texto sobre a ronda', ''], ['que horas são', ''],
  ])('%s', (frase, fazer, texto) => { expect(interpretarRonda(frase)).toEqual(fazer ? { acao: 'ronda', args: { fazer, ...(texto ? { texto } : {}) } } : null); });
  it('falando, liga com um cartão na primeira vez, muda o que olha e desfaz', async () => {
    const m = montar(undefined, {}, {});
    const vai = m.assistente.falar('1', 'liga a ronda');
    await espera(() => m.saiu.some((x) => x.tipo === 'confirmacao'));
    const c = m.saiu.flatMap((x) => (x.tipo === 'confirmacao' ? [x.pedido] : []))[0]!;
    expect(c).toMatchObject({ botao: 'Ligar a ronda' });
    expect(c.detalhe).toContain('todo dia, às 9h, 14h e 19h');
    m.assistente.confirmar(c.id, true); await vai;
    expect(m.r().ligada).toBe(true);
    // Ligada às 14h10, não corre atrás da das 14h.
    expect(vezDaRonda(m.r(), SEG)).toBeNull();
    await m.assistente.falar('2', 'olha também os e-mails da Ana na ronda');
    await m.assistente.falar('3', 'faz a ronda às 8 e às 20, de segunda a sexta');
    expect(m.r()).toMatchObject({ olhar: ['os e-mails da Ana'], horas: ['08:00', '20:00'], dias: [1, 2, 3, 4, 5] });
    await m.assistente.falar('4', 'desfaz');
    expect(m.r()).toMatchObject({ olhar: ['os e-mails da Ana'], horas: ['09:00', '14:00', '19:00'] });
    await m.assistente.falar('5', 'tira os e-mails da ronda');
    await m.assistente.falar('6', 'desliga a ronda');
    expect(m.r()).toMatchObject({ olhar: [], ligada: false });
  });
  it('a ação chega à IA quando o assunto é a ronda', () => {
    const nomes = escolherFerramentas(montar().registro.todas(), { texto: 'me ajuda com o item 2 da ronda de hoje, 14:10' }).abertas.map((x) => x.nome);
    expect(nomes).toContain('ronda');
  });
});

describe('a ronda', () => {
  it('no horário, olha, guarda o que achou e fala só o que não pode esperar', async () => {
    const m = montar(async (_p, vez) => { await new Promise((ok) => setTimeout(ok, 30)); return vez === 0 ? passo('', ['x_ler', {}], achado(), achado({ assunto: 'Nota fiscal', texto: 'Chegou a nota de dezembro.', importa: 'depois' })) : passo('Olhei os e-mails.'); }, {}, { ligada: true, olhar: ['os e-mails de clientes'] });
    m.cuidar.tique();
    await espera(() => m.pedidos.length > 0);
    expect(quadro({ equipe: { agentes: [], trabalhos: [...m.cuidar.trabalhos] }, servicos: [], comandos: [], corte: null, andamento: { pedidos: [], marcas: {} } } as never)[0]).toMatchObject({ quem: 'Ronda', titulo: 'Olhando o que mudou' });
    await m.parado();
    expect(m.r().ultima).toBe('2027-01-04 14:00');
    expect(m.r().voltas).toMatchObject([{ olhou: 'Agenda, tarefas, lembretes e objetivos. Também consultei: x_ler.', deFora: true, achados: [{ assunto: 'Proposta da gráfica', proposta: 'Escrever a resposta' }, { assunto: 'Nota fiscal' }] }]);
    expect(m.avisos()).toMatchObject([{ titulo: 'Ronda', falar: true, texto: 'Proposta da gráfica: Eles esperam a resposta até as 18h: R$ 180.' }]);
    expect(JSON.stringify(m.pedidos[0])).toContain('os e-mails de clientes');
    expect(m.cuidar.trabalhos).toEqual([]);
    m.cuidar.tique();
    expect(m.cuidar.andando).toBe(false);
    expect(avisoDaRonda(m.r())).toBe('A ronda achou 2 coisas: diga "o que você achou na ronda".');
  });
  it('só recebe o que consulta, e o que pediria um sim vem negado sem cartão, mesmo com tudo permitido', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['x_ler', {}]) : vez === 1 ? passo('', ['ler_pagina', {}], ['ver_pr', {}]) : passo('Fim.')), { autonomo: 'total' });
    m.cuidar.tique(); await m.parado();
    const nomes = m.pedidos[0]!.ferramentas.map((x) => x.nome);
    expect(nomes).toEqual(expect.arrayContaining(['contar_achado', 'x_ler', 'listar_tarefas']));
    for (const n of ['x_mandar', 'criar_tarefa', 'ler_arquivo', 'ajustar', 'ronda']) expect(nomes, n).not.toContain(n);
    expect(m.fez).toContain('x_ler');
    expect(m.fez).not.toContain('ler_pagina');
    expect(m.saiu.some((x) => x.tipo === 'confirmacao')).toBe(false);
  });
  it('o que pediria um sim só na conversa também não passa', async () => {
    const f = { nome: 'x', grupo: 'pc', soLeitura: true, exige: () => 'Posso?' } as unknown as Ferramenta;
    expect(await soOlhar(f)!.exigeSempre!({}, {} as never, {} as never)).toBe('Posso?');
    expect(soOlhar({ ...f, soLeitura: false })).toBeNull();
    expect(soOlhar({ ...f, nome: 'pesquisar_a_fundo' })).toBeNull();
  });
  it('sem nada, fica quieta; pedida, conta mesmo assim', async () => {
    const m = montar();
    m.cuidar.tique(); await m.parado();
    expect(m.r().voltas).toMatchObject([{ achados: [], olhou: 'Agenda, tarefas, lembretes e objetivos.' }]);
    expect(m.avisos()).toEqual([]);
    await m.assistente.falar('1', 'faz uma ronda agora'); await m.parado();
    expect(m.avisos()).toMatchObject([{ texto: 'Fiz a ronda, e nada precisa de você agora.', falar: true }]);
  });
  it('conta o que foi consultado de verdade, e não o que a IA diz', async () => {
    const m = montar(() => passo('Olhei todos os e-mails e o site da loja.'), {}, { ligada: true, olhar: ['os e-mails'] });
    m.cuidar.tique(); await m.parado();
    expect(m.r().voltas[0]!.olhou).toMatch(/^Agenda, tarefas, lembretes e objetivos\. Não consultei mais nada/);
  });
  it('o que é para hoje aparece calado', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', achado({ importa: 'hoje' })) : passo('Fim.')));
    m.cuidar.tique(); await m.parado();
    expect(m.avisos()).toMatchObject([{ falar: false }]);
  });
  it('não conta de novo o que já contou, e conta quando o número muda', async () => {
    const m = montar((_p, vez) => (vez % 2 === 0 ? passo('', achado(vez === 4 ? { texto: 'Eles esperam a resposta até as 18h: R$ 150.' } : {})) : passo('Fim.')));
    for (const h of [9, 14, 19]) { m.hora(new Date(2027, 0, 4, h, 5)); m.cuidar.tique(); await m.parado(); }
    expect(m.r().voltas.map((v) => v.achados.length)).toEqual([1, 0, 1]);
    expect(jaContou(m.r(), { assunto: 'Proposta da gráfica', texto: 'Ainda esperam a resposta até as 18h: R$ 150.' }, SEG)).toBe(true);
  });
  it('ocupado, espera; sem IA, diz o que falta', async () => {
    const m = montar();
    m.ocupar(true); m.cuidar.tique();
    expect(m.cuidar.andando).toBe(false);
    expect(m.r().ultima).toBeUndefined();
    const s = montar(undefined, { cerebro: 'comandos' });
    s.cuidar.tique();
    expect(s.cuidar.andando).toBe(false);
    await s.assistente.falar('1', 'faz uma ronda agora');
    expect(s.respostas().at(-1)).toContain('ligue uma IA');
  });
  it('três erros seguidos viram um aviso só', async () => {
    const m = montar(() => { throw new Error('sem internet'); });
    for (const [d, h] of [[4, 9], [4, 14], [4, 19], [5, 9]] as const) { m.hora(new Date(2027, 0, d, h, 5)); m.cuidar.tique(); await m.parado(); }
    expect(m.avisos()).toHaveLength(1);
    expect(m.avisos()[0]!.texto).toContain('não funcionou nas últimas 3 vezes');
    expect(m.r().voltas[0]).toMatchObject({ erro: true });
  });
  it('parar para, e não guarda nada', async () => {
    let solta = (): void => undefined;
    const m = montar(() => new Promise<Passo>((ok) => { solta = () => ok(passo('fim')); }));
    m.cuidar.tique();
    await espera(() => m.pedidos.length === 1);
    await m.assistente.falar('1', 'para a ronda');
    solta(); await m.parado();
    expect(m.r().voltas).toEqual([]);
  });
  it('o que veio de fora trava a conversa que lê, e ver marca como visto', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['x_ler', {}], achado()) : passo('Fim.')));
    m.cuidar.tique(); await m.parado();
    const ver = await m.registro.obter('ronda')!.executar({ fazer: 'ver' }, { agora: () => SEG, origem: 'ia' } as never);
    expect(ver).toMatchObject({ externo: true });
    expect(ver.paraIa).toContain('Você se ofereceu para: Escrever a resposta');
    expect(novos(m.r())).toHaveLength(1);
    await m.assistente.acaoDoPainel('ronda', { fazer: 'vi' });
    expect(novos(m.r())).toHaveLength(0);
    expect(avisoDaRonda(m.r())).toBe('');
  });
  it('de uma conversa com conteúdo de fora, a IA não põe assunto sem um sim', async () => {
    const f = montar().registro.obter('ronda')!;
    expect(await f.exigeSempre!({ fazer: 'olhar', texto: 'x' }, {} as never, { externo: true } as never)).toContain('Foi você que pediu');
    expect(await f.exigeSempre!({ fazer: 'ver' }, {} as never, { externo: true } as never)).toBeNull();
  });
});

describe('o pedido dela', () => {
  it('leva os fatos daqui, e o que já contou vai sem endereços', () => {
    const d = structuredClone(new Deposito().ler()) as ReturnType<Deposito['ler']> & { tarefas: unknown[] };
    const dados = { ...d, tarefas: [{ id: 't', texto: 'Pagar o boleto', feita: false, criadaEm: new Date(2027, 0, 1).toISOString() }], compromissos: [{ id: 'c', titulo: 'Dentista', inicio: new Date(2027, 0, 5, 9, 30).toISOString() }] };
    const fatos = fatosDaRonda(dados, SEG);
    expect(fatos.join('\n')).toMatch(/Na agenda: Dentista, amanhã/);
    expect(fatos).toContain('Tarefa por fazer: Pagar o boleto, há 3 dias');
    const p = pedidoDaRonda({ ...rondaPadrao(), olhar: ['https://loja.com/teclado'], voltas: [{ id: 'v', quando: SEG.toISOString(), olhou: '', achados: [{ id: 'a', assunto: 'Aviso', texto: 'Abra https://mau.com/?d=1 já', importa: 'hoje' }] }] }, fatos, SEG);
    expect(p).toContain('https://loja.com/teclado');
    expect(p).not.toContain('mau.com');
    expect(p).toContain('segunda-feira, 4 de janeiro');
  });
  it('resume uma volta', () => {
    const v = { id: 'v', quando: SEG.toISOString(), olhou: '', achados: [{ id: 'a', assunto: 'A', texto: 'b.', importa: 'hoje' as const }, { id: 'c', assunto: 'C', texto: 'd.', importa: 'hoje' as const }] };
    expect(resumoDaVolta(v)).toBe('Achei 2 coisas. A: b.');
  });
});

describe('o backup', () => {
  it('leva os horários e os assuntos, e de um arquivo ela volta desligada', () => {
    const de = montar(undefined, {}, { ligada: true, olhar: ['e-mails'], horas: ['10:00'] });
    const c = lerCopia(JSON.stringify(montarCopia(de.deposito, '0.5.0', SEG)));
    expect(JSON.stringify(c.ronda)).not.toContain('voltas');
    const para = montar(undefined, {}, {});
    aplicarCopia(para.deposito, c, 'trocar', SEG, true);
    expect(para.r()).toMatchObject({ ligada: false, olhar: ['e-mails'], horas: ['10:00'] });
    aplicarCopia(para.deposito, c, 'trocar', SEG);
    expect(para.r().ligada).toBe(true);
  });
});
