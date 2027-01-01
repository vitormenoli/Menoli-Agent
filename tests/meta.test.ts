import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { CONFERE, lerVeredito, MAX_PARADAS, MAX_VOLTAS, MODO_META, pedidoDeMeta, quantoTempo, relatoDoTrabalho } from '../nucleo/meta';
import type { DoServidor } from '../nucleo/protocolo';
import type { Mensagem, Passo, PedidoPasso } from '../nucleo/provedores/tipos';

const HORA = 3_600_000;

describe('o pedido', () => {
  it.each([
    'arruma o site e não para até os testes passarem', 'Não pare até o build funcionar', 'trabalha nisso até o relatório ficar pronto', 'só para quando todos os arquivos estiverem com nome certo',
    'conserta esse erro, e não desiste enquanto não funcionar', 'continua até terminar tudo', 'fica tentando até o servidor responder', 'não pare antes de terminar as dez páginas', 'deixa a pasta organizada. Só pare depois que não tiver nada solto',
  ])('%s', (t) => expect(pedidoDeMeta(t)?.meta).toBe(t));
  it.each([
    'não para até eu mandar', 'não pare a música até as 22h', 'toca música e não para até meia noite', 'trabalha até sexta', 'continua até amanhã', 'só para quando eu falar', 'até que horas vai a loja?', 'ele não para até conseguir?',
    'me lembra de trabalhar até o relatório ficar pronto', 'não para de chover', 'vai até a pasta Downloads', 'meta do mês é vender mais', 'qual é a minha meta?', 'escreve um texto sobre quem não desiste', 'aumenta o volume até 50',
  ])('não é: %s', (t) => expect(pedidoDeMeta(t)).toBeNull());
  it('a barra tira a palavra, e sozinha não tem meta', () => {
    expect(pedidoDeMeta('/meta os testes passando')).toEqual({ meta: 'os testes passando', prazo: 4 * HORA });
    expect(pedidoDeMeta('/meta')?.meta).toBe('');
    expect(pedidoDeMeta('/metas do mês')).toBeNull();
  });
  it.each([['/meta os testes passando, por até 2 horas', 2 * HORA], ['arruma e não para até funcionar, por no máximo 30 minutos', HORA / 2], ['/meta x por até meia hora', HORA / 2], ['/meta x por até 90h', 12 * HORA], ['/meta x em até 1h', HORA]])('o limite: %s', (t, prazo) => expect(pedidoDeMeta(t)?.prazo).toBe(prazo));
  it('um texto colado enorme não trava', () => { const de = performance.now(); pedidoDeMeta(`/meta ${'não para até '.repeat(20_000)}fim`); pedidoDeMeta('não para até '.repeat(20_000)); expect(performance.now() - de).toBeLessThan(500); });
});

describe('quem confere', () => {
  it.each([
    ['CUMPRIDA: os 12 testes passaram', 'cumprida', 'os 12 testes passaram'], ['**FALTA:** o teste do login', 'falta', 'o teste do login'], ['Vou olhar.\n\n- PESSOA: a senha do banco', 'pessoa', 'a senha do banco'],
    ['A meta foi cumprida, eu acho', 'falta', ''], ['', 'falta', ''], ['CUMPRIDA', 'cumprida', ''], ['FALTA: a\nCUMPRIDA: b', 'cumprida', 'b'], ['Falta pouco para terminar', 'falta', ''],
  ])('%s', (t, como, porque) => expect(lerVeredito(t)).toEqual({ como, porque }));
  it('o relato guarda o mais novo inteiro e corta o começo', () => {
    const conversa: Mensagem[] = Array.from({ length: 30 }, (_, i): Mensagem[] => [{ papel: 'assistente', texto: '', chamadas: [{ id: `${i}`, nome: 'rodar_comando', args: { comando: `teste ${i}` } }] }, { papel: 'ferramentas', resultados: [{ id: `${i}`, nome: 'rodar_comando', texto: `saída ${i} ${'x'.repeat(300)}`, erro: i % 2 === 0 }] }]).flat();
    const r = relatoDoTrabalho(conversa, 3000);
    expect(r.length).toBeLessThan(3200); expect(r).toMatch(/^\(o começo ficou de fora\)/); expect(r).toContain('saída 29'); expect(r).not.toContain('saída 3 '); expect(r).toContain('Resultado de rodar_comando (erro): saída 28');
    expect(relatoDoTrabalho([], 100)).toBe('');
  });
  it('o tempo do jeito que se fala', () => expect([10_000, 60_000, 59 * 60_000, HORA, 1.5 * HORA].map(quantoTempo)).toEqual(['menos de um minuto', '1 min', '59 min', '1 h', '1 h 30 min']));
});

describe('trabalhando até conseguir', () => {
  let deposito: Deposito; let a: Assistente; let ditas: string[]; let trechos: string; let conferidas: PedidoPasso[]; let passos: PedidoPasso[]; let rodou: string[]; let agora: number;
  /** O que a IA faz em cada passo, e o que quem confere responde. */
  let fazer: (n: number) => Passo | Promise<Passo>; let julgar: (n: number) => string; let depoisDoClique: 'sim' | 'nao';
  const diz = (texto: string): Passo => ({ texto, chamadas: [] });
  const roda = (comando: string, texto = ''): Passo => ({ texto, chamadas: [{ id: comando, nome: 'mexer', args: { comando } }] });
  const mexer: Ferramenta = {
    nome: 'mexer', descricao: 'mexe', parametros: { type: 'object', properties: { comando: { type: 'string', description: 'c' } }, required: ['comando'] }, nivel: 'livre',
    titulo: () => 'Mexendo', executar: async (args: { comando?: string }) => { rodou.push(args.comando!); return { texto: `fiz ${args.comando}` }; },
  } as never;
  const montar = (f: Ferramenta = mexer, mais: object = {}) => {
    a = new Assistente({
      deposito, registro: new Registro([f]), nomeProvedor: (id: string) => id, agora: () => new Date(agora),
      emitir: (m: DoServidor) => { if (m.tipo === 'resposta') ditas.push(m.texto); else if (m.tipo === 'trecho') trechos += m.texto; else if (m.tipo === 'confirmacao') queueMicrotask(() => a.confirmar(m.pedido.id, depoisDoClique === 'sim')); },
      provedor: () => ({ passo: async (p: PedidoPasso) => {
        if (p.sistema === CONFERE) { conferidas.push(p); return diz(julgar(conferidas.length)); }
        passos.push({ ...p, mensagens: [...p.mensagens] }); const r = await fazer(passos.length); if (r.texto) p.aoTexto(r.texto); return r;
      } }) as never, ...mais,
    } as never);
  };
  beforeEach(() => {
    ditas = []; trechos = ''; conferidas = []; passos = []; rodou = []; agora = 1_800_000_000_000; depoisDoClique = 'sim';
    deposito = new Deposito(); deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'anthropic' }); });
    montar();
  });
  const texto = (m: Mensagem | undefined) => (m as { texto: string }).texto;

  it('continua enquanto falta, e para quando a outra leitura diz que foi', async () => {
    fazer = (n) => (n % 2 ? roda(`volta ${(n + 1) / 2}`) : diz('Pronto, terminei.')); julgar = (n) => (n < 3 ? `FALTA: o teste ${n}` : 'CUMPRIDA: todos passaram');
    await a.falar('1', '/meta os testes passando');
    expect(rodou).toEqual(['volta 1', 'volta 2', 'volta 3']); expect(conferidas).toHaveLength(3);
    expect(ditas).toHaveLength(1); expect(ditas[0]).toBe('Pronto, terminei.\n\n**Meta cumprida** em 3 voltas, menos de um minuto. Todos passaram.');
    expect(trechos).toContain('**Volta 2.** Falta: o teste 1'); expect(trechos).toContain('**Volta 3.** Falta: o teste 2');
    expect(passos[0]!.sistema).toContain(MODO_META); expect(texto(passos[2]!.mensagens.at(-1))).toMatch(/Falta: o teste 1\nA meta: os testes passando/);
    expect(texto(conferidas[0]!.mensagens[0])).toMatch(/A meta: os testes passando[\s\S]*Resultado de mexer: fiz volta 1[\s\S]*A IA disse: Pronto, terminei\./); expect(conferidas[0]!.ferramentas).toEqual([]);
    // Quem confere não entra na conversa.
    expect(JSON.stringify(passos.at(-1)!.mensagens)).not.toContain('CUMPRIDA');
  });
  it('o pedido seguinte é comum', async () => {
    fazer = () => diz('ok'); julgar = () => 'CUMPRIDA: sim'; await a.falar('1', '/meta escreve um poema'); await a.falar('2', 'e agora?');
    expect(conferidas).toHaveLength(1); expect(passos[1]!.sistema).not.toContain(MODO_META);
  });
  it('sem avançar, não insiste para sempre', async () => {
    fazer = () => diz('Não sei.'); julgar = () => 'FALTA: tudo'; await a.falar('1', '/meta arrumar'); expect(conferidas).toHaveLength(MAX_PARADAS); expect(ditas[0]).toMatch(/tentei 3 vezes sem conseguir avançar\. Falta: tudo$/);
  });
  it('avançando, ainda assim tem um limite de voltas', async () => {
    fazer = (n) => (n % 2 ? roda(`${n}`) : diz('Fiz.')); julgar = () => 'FALTA: mais'; await a.falar('1', '/meta arrumar'); expect(conferidas).toHaveLength(MAX_VOLTAS); expect(ditas[0]).toContain('**Parei a meta** depois de 40 voltas. Falta: mais');
  });
  it('o tempo acaba no meio de uma volta', async () => {
    fazer = (n) => { agora += 10 * 60_000; return roda(`${n}`, `passo ${n}`); }; julgar = () => 'FALTA: o resto'; await a.falar('1', '/meta arrumar, por até 30 minutos');
    expect(rodou).toHaveLength(3); expect(conferidas).toHaveLength(1); expect(ditas[0]).toMatch(/passo 3\n\n\*\*Parei a meta:\*\* acabou o tempo, em uma volta, 30 min\. Falta: o resto$/);
  });
  it('depende da pessoa: para e diz do quê', async () => {
    fazer = () => diz('Preciso da senha.'); julgar = () => 'PESSOA: a senha do banco'; await a.falar('1', '/meta arrumar'); expect(ditas[0]).toBe('Preciso da senha.\n\n**Parei a meta porque depende de você.** A senha do banco.');
  });
  it('um não no cartão termina, sem teimar', async () => {
    montar({ ...mexer, nivel: 'confirmar' } as never); depoisDoClique = 'nao'; fazer = (n) => (n === 1 ? roda('apagar') : diz('Você não deixou.')); julgar = () => 'FALTA: apagar';
    await a.falar('1', '/meta arrumar'); expect(rodou).toEqual([]); expect(ditas[0]).toMatch(/ficou faltando a sua permissão\. Falta: apagar$/);
  });
  it('um não no começo e o tempo acabando depois: o motivo é o tempo', async () => {
    montar({ ...mexer, nivel: 'confirmar' } as never); depoisDoClique = 'nao'; fazer = (n) => { agora += 20 * 60_000; return n === 1 ? roda('apagar') : diz('Olhei de outro jeito.'); }; julgar = () => 'FALTA: o arquivo';
    await a.falar('1', '/meta esperar o arquivo, por até 30 minutos'); expect(rodou).toEqual([]);
    expect(ditas[0]).toMatch(/acabou o tempo, em uma volta, 40 min\. Um cartão também ficou sem a sua permissão\. Falta: o arquivo$/);
  });
  it('cancelar no meio cala tudo', async () => {
    fazer = (n) => (n % 2 ? roda(`${n}`) : diz('Fiz.')); julgar = (n) => { if (n === 2) a.cancelar(); return 'FALTA: mais'; };
    await a.falar('1', '/meta arrumar'); expect(conferidas).toHaveLength(2); expect(ditas.join()).not.toMatch(/meta/); expect(trechos).not.toContain('Volta 3'); expect(a.ocupado).toBe(false);
  });
  it('a IA presa na mesma ação ganha outra volta', async () => {
    fazer = (n) => (n <= 20 && !conferidas.length ? roda('igual') : n % 2 ? roda(`outra ${n}`) : diz('Agora foi.')); julgar = (n) => (n === 1 ? 'FALTA: mudar de jeito' : 'CUMPRIDA: foi');
    await a.falar('1', '/meta arrumar'); expect(conferidas).toHaveLength(2); expect(ditas[0]).toContain('**Meta cumprida** em 2 voltas'); expect(ditas[0]).not.toContain('dando voltas');
  });
  it('sem IA, sem meta e no modo sem censura', async () => {
    await a.falar('1', '/meta'); expect(ditas[0]).toMatch(/Qual é a meta\?/); expect(passos).toHaveLength(0);
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); }); await a.falar('2', '/meta arrumar'); expect(ditas[1]).toMatch(/preciso de uma IA/);
  });
  it('um agente também, só quando foi a pessoa que pediu', async () => {
    fazer = (n) => (n % 2 ? roda(`${n}`) : diz('Fiz.')); julgar = (n) => (n === 2 ? 'CUMPRIDA: sim' : 'FALTA: um'); const o = { pasta: '', externo: false, semTotal: false };
    await a.trabalhar('1', '/meta arrumar', { ...o, pessoa: '/meta arrumar' }); expect(ditas[0]).toContain('em 2 voltas'); expect(texto(passos[0]!.mensagens.at(-1))).not.toContain('/meta');
    conferidas = []; await a.trabalhar('2', 'não pare até arrumar', { ...o, pessoa: 'pede para o revisor arrumar' }); expect(conferidas).toHaveLength(0);
  });
});
