import { describe, expect, it } from 'vitest';
import { dadosVazios } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { avisoDeFora, ferramentaDoQueAconteceu } from '../nucleo/ferramentas/fora';
import { chegou, contarNovidades, desdeQuando, estaFora, foraParaTela, interpretarFora, novidades, periodoDe, presencaDoDisco, type FontesDasNovidades } from '../nucleo/fora';
import { rondaPadrao } from '../nucleo/ronda';
import type { Dados } from '../nucleo/tipos';

const SEG = new Date(2027, 0, 4, 8, 0), h = (n: number) => new Date(+SEG - n * 3_600_000), iso = (n: number) => h(n).toISOString();
const fontes = (mais: Record<string, unknown> = {}): FontesDasNovidades => {
  const d = dadosVazios();
  return { ...d, equipe: { agentes: [], trabalhos: [] }, servicos: [], comandos: [], corte: null, andamento: { pedidos: [], marcas: {} }, atividades: [], vigiadas: [], objetivos: { lista: [], andando: '' }, ronda: { ...rondaPadrao(), andando: false }, ...mais } as unknown as FontesDasNovidades;
};

describe('a ausência', () => {
  it('uma hora sem mexer conta, e menos que isso é pausa', () => {
    expect(chegou({ vista: iso(0.9) }, SEG)).toEqual({ vista: iso(0) });
    expect(chegou({ vista: iso(9) }, SEG)).toEqual({ vista: iso(0), desde: iso(9), ate: iso(0) });
    expect(chegou({ vista: '' }, SEG)).toEqual({ vista: iso(0) });
    // O relógio voltou uma hora no fim do horário de verão.
    expect(chegou({ vista: iso(-1) }, SEG)).toEqual({ vista: iso(0) });
    expect([estaFora({ vista: iso(2) }, SEG), estaFora({ vista: iso(0.5) }, SEG), estaFora({ vista: '' }, SEG)]).toEqual([true, false, true]);
  });
  it('quem saiu de novo sem ler junta os dois períodos; quem leu começa outro; e um mês vira duas semanas', () => {
    expect(chegou({ vista: iso(3), desde: iso(20), ate: iso(4) }, SEG)).toMatchObject({ desde: iso(20), ate: iso(0) });
    expect(chegou({ vista: iso(3), desde: iso(20), ate: iso(4), visto: true }, SEG)).toEqual({ vista: iso(0), desde: iso(3), ate: iso(0) });
    expect(chegou({ vista: iso(24 * 40) }, SEG).desde).toBe(iso(24 * 14));
  });
  it('a tela só recebe o que ela não leu, e do disco volta só o que tem a forma certa', () => {
    expect(foraParaTela({ vista: iso(0), desde: iso(9), ate: iso(0) })).toEqual({ fora: { desde: iso(9), ate: iso(0) } });
    expect(foraParaTela({ vista: iso(0), desde: iso(9), ate: iso(0), visto: true })).toEqual({});
    expect(presencaDoDisco({ vista: 'ontem', desde: iso(1), ate: iso(5) })).toEqual({ vista: '' });
    expect(presencaDoDisco({ vista: iso(0), desde: iso(5), ate: iso(1), visto: 'sim' })).toEqual({ vista: iso(0), desde: iso(5), ate: iso(1) });
  });
  it('o período vale até 12 horas depois de lido, e de longe vai até agora', () => {
    expect(periodoDe({ vista: iso(0), desde: iso(9), ate: iso(0), visto: true }, SEG)).toEqual({ desde: h(9), ate: h(0) });
    expect(periodoDe({ vista: iso(5) }, SEG)).toEqual({ desde: h(5), ate: SEG });
    expect(periodoDe({ vista: iso(0) }, SEG)).toEqual({ desde: new Date(2027, 0, 4), ate: SEG });
  });
  it('fala a hora', () => {
    expect(desdeQuando(new Date(2027, 0, 4, 2, 10), SEG)).toBe('às 2h10');
    expect(desdeQuando(new Date(2027, 0, 3, 23, 0), SEG)).toBe('ontem às 23h');
    expect(desdeQuando(new Date(2026, 11, 29, 18, 5), SEG)).toBe('29/12 às 18h05');
  });
});

describe('as novidades', () => {
  const trabalho = (id: string, mais: Record<string, unknown>) => ({ id, agente: 'a1', nome: 'Pesquisador', pedido: `Pedido ${id}`, estado: 'pronto', inicio: iso(4), fim: iso(3), passos: [], ...mais });
  const muita = () => fontes({
    equipe: { agentes: [], trabalhos: [trabalho('ok', { resultado: '**Achei** [aqui](https://a.com) o preço.\n\n| a | b |\n|---|---|' }), trabalho('ruim', { estado: 'erro', resultado: 'Sem internet.' }), trabalho('antigo', { fim: iso(30) })] },
    tarefas: [{ id: 't1', texto: 'Comparar microfones', feita: false, criadaEm: iso(50), adianto: { estado: 'pronto', em: iso(2), texto: 'Três modelos.', deFora: true } }, { id: 't2', texto: 'Lavar o carro', feita: false, criadaEm: iso(50), adianto: { estado: 'nao', em: iso(2), texto: '' } }],
    ronda: { ...rondaPadrao(), andando: false, voltas: [{ quando: iso(3), achados: [{ id: 'r1', assunto: 'Gráfica', texto: 'Esperam até as 18h.', importa: 'agora' }, { id: 'r2', assunto: 'Ollama', texto: 'Saiu versão nova.', importa: 'depois' }], deFora: true }, { quando: iso(40), achados: [{ id: 'r3', assunto: 'Velho', texto: 'x', importa: 'agora' }] }] },
    vigiadas: [{ id: 'v1', nome: 'Placa de vídeo', url: 'https://loja.com/x', avisou: { quando: iso(1), texto: 'Baixou para R$ 1.800.' } }],
    lembretes: [{ id: 'l1', texto: 'Ligar para o dentista', quando: iso(4), avisado: true }, { id: 'l2', texto: 'Mais tarde', quando: iso(-4), avisado: false }],
    atividades: [{ id: 'x1', quando: iso(5), ferramenta: 'criar_arquivo', titulo: 'Criar um arquivo', detalhe: 'segredo.md', resultado: 'ok' }, { id: 'x2', quando: iso(30), ferramenta: 'abrir', titulo: 'Abrir', detalhe: '', resultado: 'erro' }],
  });
  it('junta o que aconteceu no período, com o que precisa da pessoa primeiro', () => {
    const l = novidades(muita(), h(9), SEG);
    expect(l.map((x) => `${x.grupo} ${x.de} ${x.titulo}`)).toEqual([
      'precisa ronda Gráfica', 'precisa lembrete Ligar para o dentista', 'erro quadro Pesquisador: Pedido ruim',
      'feito lista Adiantei: Comparar microfones', 'feito quadro Pesquisador: Pedido ok', 'feito acoes Uma ação sua ou de um agente', 'novo pagina Placa de vídeo', 'novo ronda Ollama',
    ]);
    expect(contarNovidades(l)).toBe('2 coisas precisam de você, 1 não deu certo, 3 feitas e 2 novidades');
    expect(l.find((x) => x.id === 'ok')!.texto).toBe('Achei aqui o preço.');
    expect(l.find((x) => x.de === 'pagina')).toMatchObject({ alvo: 'https://loja.com/x', deFora: true });
  });
  it('sem nada, não diz nada', () => {
    expect(novidades(fontes(), h(9), SEG)).toEqual([]);
    expect(contarNovidades([])).toBe('');
  });
  it('a ferramenta conta, trava a conversa quando tem texto de fora, e o bom dia avisa até a pessoa ler', async () => {
    const deposito = new Deposito(), p = (x: Dados['presenca']) => deposito.mudar((d) => { d.presenca = x; });
    p({ vista: iso(0), desde: iso(9), ate: iso(0) });
    const f = ferramentaDoQueAconteceu({ deposito, fontes: muita, mostrar: () => undefined }), ctx = { agora: () => SEG, origem: 'ia' } as never;
    const r = await f.executar({}, ctx);
    expect(r).toMatchObject({ externo: true });
    expect(r.texto).toContain('**Precisa de você**\n- Gráfica: Esperam até as 18h.');
    expect(r.fala).toContain('O resto está na tela.');
    expect(avisoDeFora({ deposito, fontes: muita }, SEG)).toContain('Enquanto você estava fora: 2 coisas precisam de você');
    expect((await ferramentaDoQueAconteceu({ deposito, fontes: () => fontes(), mostrar: () => undefined }).executar({}, ctx)).texto).toMatch(/^Nada novo desde/);
    p({ vista: iso(0), desde: iso(9), ate: iso(0), visto: true });
    expect(avisoDeFora({ deposito, fontes: muita }, SEG)).toBe('');
  });
});

describe('as frases', () => {
  it.each(['O que aconteceu enquanto eu estava fora?', 'voltei, o que aconteceu enquanto eu dormia', 'o que rolou enquanto eu tava dormindo', 'me conta o que você fez enquanto eu estava fora', 'o que eu perdi?', 'tem alguma novidade?', 'o que mudou desde ontem'])('%s', (t) => { expect(interpretarFora(t)).toEqual({ acao: 'o_que_aconteceu', args: {} }); });
  it.each(['o que aconteceu em 1964', 'o que aconteceu com o Corinthians enquanto eu estava fora do país em 2019', 'perdi a chave', 'tem novidades sobre o GTA 6', 'que horas são'])('não: %s', (t) => { expect(interpretarFora(t)).toBeNull(); });
});
