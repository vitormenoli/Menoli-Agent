import { describe, expect, it } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Conversas, PrateleiraNaMemoria } from '../nucleo/conversas';
import { CuidarDoQueRepete } from '../nucleo/cuidarDoQueRepete';
import { dadosVazios } from '../nucleo/config';
import { extrairAgenda } from '../nucleo/rotinas';
import { acharRepetido, argsDaRotina, chaveDoPedido, codigoDoPedido, completo, falarRepetido, jaSugeridosDoDisco, marcarMostrado, marcarRespondido, pedidosDaConversa, serveComando, serveSemComando, type JaVisto, type OQueOlhar } from '../nucleo/repete';
import type { ConversaGuardada } from '../nucleo/conversas';
import type { Deposito } from '../nucleo/deposito';
import type { Ferramenta } from '../nucleo/ferramentas/registro';
import type { Rotina } from '../nucleo/tipos';

const TEXTO = 'me mostra as notícias de inteligência artificial';
// Sexta-feira, 29 de janeiro de 2027.
const AGORA = new Date(2027, 0, 29, 12, 0);
const em = (dia: number, h: number, m = 0, mes = 0): string => new Date(2027, mes, dia, h, m).toISOString();
const olhar = (mais: Partial<OQueOlhar> = {}): OQueOlhar => ({ agora: AGORA, rotinas: [], vistos: [], sal: 'sal-de-teste', serve: () => 'ia', ...mais });
const achar = (quando: string[], mais: Partial<OQueOlhar> = {}, texto = TEXTO) => acharRepetido(quando.map((q) => ({ texto, quando: q })), olhar(mais));

describe('o mesmo pedido', () => {
  it.each([
    ['me mostra as notícias de IA', 'mostra as notícias de ia, por favor'],
    ['Como está o trânsito para o centro?', 'como tá o trânsito pro centro'.replace('pro', 'para o')],
    ['me diz a cotação do dólar', 'quero a cotação do dólar hoje'],
  ])('%s = %s', (a, b) => expect(chaveDoPedido(a)).toBe(chaveDoPedido(b)));
  it.each([
    ['resumo do projeto 1', 'resumo do projeto 2'], ['notícias com futebol', 'notícias sem futebol'],
    ['converte dólar para real', 'converte real para dólar'], ['mensagens da Ana', 'mensagens do Pedro'],
  ])('%s é outro: %s', (a, b) => expect(chaveDoPedido(a)).not.toBe(chaveDoPedido(b)));
  it('o código muda com o sal e não traz o texto', () => {
    expect(codigoDoPedido(TEXTO, 'a')).toBe(codigoDoPedido('mostra as notícias de inteligência artificial', 'a'));
    expect(codigoDoPedido(TEXTO, 'a')).not.toBe(codigoDoPedido(TEXTO, 'b'));
    expect(codigoDoPedido(TEXTO, 'a')).toMatch(/^[a-z0-9]{1,14}$/);
  });
});

describe('quando sugere', () => {
  it('três dias úteis perto das 9h viram segunda a sexta', () => {
    const r = achar([em(25, 9, 2), em(26, 9, 20), em(28, 8, 50)])!;
    expect(r).toMatchObject({ hora: '09:00', dias: [1, 2, 3, 4, 5], vezes: 3, texto: TEXTO });
    expect(falarRepetido(r)).toContain(TEXTO);
    expect(falarRepetido(r)).toContain('de segunda a sexta às 9h');
  });
  it('sempre na segunda vira toda segunda, em quatro semanas', () => expect(achar([em(11, 10), em(18, 10, 10), em(25, 10)])).toMatchObject({ dias: [1], hora: '10:00' }));
  it('com um dia de fim de semana, todo dia', () => expect(achar([em(23, 9), em(26, 9), em(27, 9)])!.dias).toHaveLength(7));
  it('só no fim de semana, sábado e domingo', () => expect(achar([em(17, 9), em(23, 9), em(24, 9)])!.dias).toEqual([0, 6]));
  it.each<[string, string[]]>([
    ['dois dias', [em(25, 9), em(26, 9)]], ['três vezes no mesmo dia', [em(28, 9), em(28, 9, 5), em(28, 9, 10)]],
    ['horários longe', [em(25, 9), em(26, 11), em(27, 15)]], ['46 minutos de diferença', [em(25, 9), em(26, 9, 46), em(27, 9, 20)]],
    ['mais de 28 dias', [em(28, 9, 0, -1), em(30, 9, 0, -1), em(28, 9)]], ['largou há mais de uma semana', [em(11, 9), em(12, 9), em(13, 9)]],
  ])('não sugere com %s', (_n, q) => expect(achar(q)).toBeNull());
  it('pega a faixa certa quando ela pede também em outras horas', () => expect(achar([em(25, 9), em(25, 15), em(26, 9, 10), em(26, 20), em(27, 9, 5)])!.hora).toBe('09:05'));

  const dias = [em(25, 9), em(26, 9), em(27, 9)];
  it('o que já é rotina fica de fora', () => {
    const rotina: Rotina = { id: '1', nome: 'Manhã', passos: ['mostra as notícias de inteligência artificial'], ligada: true, criadaEm: em(1, 9) };
    expect(achar(dias, { rotinas: [rotina] })).toBeNull();
  });
  it('um horário no texto fica de fora', () => expect(achar(dias, {}, 'me mostra as notícias todo dia às 8')).toBeNull());
  it('o recusado não volta; o que só apareceu volta uma vez', () => {
    const codigo = codigoDoPedido(TEXTO, 'sal-de-teste'), com = (v: Omit<JaVisto, 'codigo'>) => achar(dias, { vistos: [{ codigo, ...v }] });
    expect(com({ vezes: 1, fim: true })).toBeNull();
    expect(com({ vezes: 1 })).not.toBeNull();
    expect(com({ vezes: 2 })).toBeNull();
  });
  it('o que vai para a rotina é entendido de volta do mesmo jeito', () => {
    for (const q of [dias, [em(11, 10), em(18, 10), em(25, 10)], [em(17, 9), em(23, 9), em(24, 9)], [em(23, 7, 30), em(26, 7, 30), em(27, 7, 30)]]) {
      const r = achar(q)!;
      expect(extrairAgenda(argsDaRotina(r).quando, AGORA)).toMatchObject({ hora: r.hora, dias: r.dias });
    }
  });
  it('um comando pronto ganha outro nome, que não é o comando', () => {
    expect(achar(dias, { serve: () => 'comando' })!.nome).toBe('Pedido das 9h');
    const tem = [{ id: '1', nome: 'Pedido das 9h', passos: ['x'], ligada: true, criadaEm: '' }] as Rotina[];
    expect(achar(dias, { serve: () => 'comando', rotinas: tem })!.nome).toBe('Pedido das 9h 2');
  });
});

describe('o que pode virar rotina', () => {
  it.each(['e o de ontem?', 'faz de novo', 'agora o outro', 'sim', 'continua', 'resume isso aqui', 'e as notícias de hoje', 'quero ver mais'])('depende da conversa: %s', (t) => expect(completo(t)).toBe(false));
  it.each([TEXTO, 'como está o trânsito para o centro', 'qual a cotação do dólar'])('se entende sozinho: %s', (t) => { expect(completo(t)).toBe(true); expect(serveSemComando(t)).toBe(true); });
  it.each([
    'apaga os arquivos da pasta temporária', 'manda um e-mail para a Ana', 'compra mais café no site', 'instala a atualização do programa', 'desliga o computador do escritório',
    'roda os testes do projeto', 'publica o vídeo no canal', 'cria uma tarefa para amanhã', 'responde os comentários do vídeo', 'paga a conta de luz', 'me lembra de beber água',
  ])('mexe em algo: %s', (t) => expect(serveSemComando(t)).toBe(false));
  it('de comando, só o que consulta ou abre', () => {
    const f = (m: Partial<Ferramenta>): Ferramenta => ({ nome: 'x', nivel: 'livre', grupo: 'pc', ...m }) as Ferramenta;
    const com = (m: Partial<Ferramenta>, acao = 'x') => serveComando([{ acao, args: {} }], () => f(m));
    expect(com({ soLeitura: true })).toBe(true);
    expect(com({ nome: 'abrir_programa' })).toBe(true);
    expect(com({})).toBe(false);
    expect(com({ soLeitura: true, nivel: 'confirmar' })).toBe(false);
    expect(com({ soLeitura: true, grupo: 'ajustes' })).toBe(false);
    expect(com({ nome: 'abrir_programa', perguntar: () => ({ titulo: '', detalhe: '' }) })).toBe(false);
    expect(serveComando([{ acao: 'sumiu', args: {} }], () => undefined)).toBe(false);
  });
});

describe('o que é lido e guardado', () => {
  const fala = (m: object) => ({ de: 'voce', texto: TEXTO, quando: em(25, 9), ...m });
  const conversa = (m: object, ...falas: object[]) => ({ id: 'a', titulo: '', criadaEm: '', mudadaEm: '', falas: falas.length ? falas : [fala({})], ...m }) as unknown as ConversaGuardada;
  const ler = (c: ConversaGuardada) => pedidosDaConversa(c, em(1, 0), 'Menoli').map((p) => p.texto);
  it('o pedido dela, sem o nome dele', () => expect(ler(conversa({}, fala({ texto: `Menoli, ${TEXTO}` }), { de: 'assistente', texto: 'x', quando: em(25, 9) }))).toEqual([TEXTO]));
  it.each([['temporária', { temporaria: true }], ['de um terminal', { pasta: 'D:/x' }], ['de um projeto', { projeto: 'p' }]])('conversa %s fica de fora', (_n, m) => expect(ler(conversa(m))).toEqual([]));
  it.each([['com anexo', { colados: 1 }], ['com imagem', { imagens: 1 }], ['de um agente', { agente: 'Rex' }], ['de várias linhas', { texto: 'a b c\nd' }], ['antigo', { quando: '2026-01-01T00:00:00.000Z' }]])('pedido %s fica de fora', (_n, m) => expect(ler(conversa({}, fala(m)))).toEqual([]));
  it('o disco só tem códigos, e sem o sal eles não valem', () => {
    const j = marcarRespondido(marcarMostrado({ vistos: [] }, 'abc1', 'sal-de-teste', AGORA), 'abc1');
    expect(jaSugeridosDoDisco(JSON.parse(JSON.stringify(j)))).toEqual({ sal: 'sal-de-teste', dia: '2027-01-29', vistos: [{ codigo: 'abc1', vezes: 1, fim: true }] });
    expect(jaSugeridosDoDisco({ vistos: [{ codigo: 'abc1', vezes: 1 }] })).toEqual({ vistos: [] });
    expect(jaSugeridosDoDisco({ sal: 'sal-de-teste', vistos: [null, 3, { codigo: '<b>' }, { codigo: 'ok', vezes: 'x' }] })).toEqual({ sal: 'sal-de-teste', vistos: [{ codigo: 'ok', vezes: 1 }] });
  });
});

describe('o serviço', () => {
  const montar = async (dias = [em(25, 9), em(26, 9), em(27, 9)]) => {
    const d = dadosVazios(), e = { agora: AGORA, pode: true, livre: true, mudou: 0, leu: 0 };
    const deposito = { ler: () => d, mudar: (fn: (x: typeof d) => void) => fn(d) } as unknown as Deposito;
    const conversas = new Conversas(new PrateleiraNaMemoria(), () => d.config.guardarConversas);
    const ids: string[] = [];
    for (const q of dias) { conversas.nova(); conversas.anotar({ voce: TEXTO, assistente: 'ok', quando: new Date(q) } as Parameters<Conversas['anotar']>[0]); ids.push(conversas.aberta!.id); }
    await conversas.assentar();
    const desde = conversas.desde.bind(conversas);
    conversas.desde = (q, fn) => { e.leu++; return desde(q, fn); };
    const c = new CuidarDoQueRepete({ deposito, conversas, serve: () => 'ia', podeMostrar: () => e.pode, livre: () => e.livre, mudou: () => { e.mudou++; }, agora: () => e.agora });
    return { d, e, c, conversas, ids };
  };
  const maisTarde = (d: Date, h: number): Date => new Date(+d + h * 3_600_000);

  it('mostra, guarda só o código e some quando ela responde', async () => {
    const { d, c } = await montar();
    await c.olhar();
    const r = c.atual!;
    expect(r.texto).toBe(TEXTO);
    expect(JSON.stringify(d.repete)).not.toContain('notícias');
    expect(c.responder('outro')).toBeNull();
    expect(c.responder(r.codigo)).toBe(r);
    expect(c.atual).toBeNull();
    expect(d.repete.vistos).toEqual([{ codigo: r.codigo, vezes: 1, fim: true }]);
    expect(c.responder(r.codigo)).toBeNull();
  });
  it('lê no máximo uma vez por hora, e não no meio de um trabalho', async () => {
    const { e, c } = await montar([em(25, 9)]);
    e.livre = false; await c.olhar(); expect(e.leu).toBe(0);
    e.livre = true; await c.olhar(); await c.olhar(); expect(e.leu).toBe(1);
    e.agora = maisTarde(AGORA, 0.9); await c.olhar(); expect(e.leu).toBe(1);
    e.agora = maisTarde(AGORA, 1.1); await c.olhar(); expect(e.leu).toBe(2);
  });
  it('sem resposta, sai no outro dia, aparece mais uma vez e depois nunca', async () => {
    const { e, c, d } = await montar();
    await c.olhar(); expect(c.atual).not.toBeNull();
    e.agora = maisTarde(AGORA, 24); await c.olhar(); expect(c.atual).not.toBeNull();
    expect(d.repete.vistos[0]!.vezes).toBe(2);
    e.agora = maisTarde(AGORA, 48); await c.olhar(); expect(c.atual).toBeNull();
  });
  it('some gravando e volta depois; desligada, nem lê', async () => {
    const { e, c, d } = await montar();
    await c.olhar(); e.pode = false; expect(c.atual).toBeNull(); e.pode = true; expect(c.atual).not.toBeNull();
    d.config.sugerirRotinas = false; expect(c.atual).toBeNull();
    const b = await montar(); b.d.config.sugerirRotinas = false; await b.c.olhar(); expect(b.e.leu).toBe(0);
    const s = await montar(); s.d.config.guardarConversas = false; await s.c.olhar(); expect(s.e.leu).toBe(0);
  });
  it('apagar uma das conversas tira a sugestão', async () => {
    const { c, conversas, ids } = await montar();
    await c.olhar(); await c.conferir(); expect(c.atual).not.toBeNull();
    await conversas.apagar(ids[0]!); await c.conferir(); expect(c.atual).toBeNull();
  });
});

describe('por voz', () => {
  it.each([['para de sugerir rotinas', 'não'], ['não sugira mais rotinas', 'não'], ['desliga as sugestões de rotina', 'não'], ['volta a sugerir rotinas', 'sim'], ['liga as sugestões de rotinas', 'sim']])('%s', (t, valor) =>
    expect(interpretarAjuste(t)).toEqual({ acao: 'ajustar', args: { opcao: 'sugerir_rotinas', valor } }));
});
