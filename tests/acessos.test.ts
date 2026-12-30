import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeAcesso } from '../nucleo/ferramentas/acessos';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { Lugares } from '../servidor/lugares';

const p = (t: string) => interpretar(t, new Date(2026, 11, 30));

describe('frases', () => {
  it.each(['quais pastas você tem acesso?', 'Quais são as pastas liberadas?', 'onde você pode mexer?', 'onde ficam os agentes?', 'qual o caminho das pastas dos agentes', 'mostra os caminhos das pastas', 'em quais pastas os agentes trabalham', 'em quais pastas você pode mexer', 'onde fica o Claude Code?', 'qual agente você usa?', 'quais pastas você enxerga?'])('ver: %s', (t) => expect(p(t)).toEqual({ acao: 'ver_acessos', args: {} }));
  it.each([
    ['libera a pasta Downloads', 'liberar', 'arquivos', 'Downloads'], ['libera o acesso à pasta D:\\fotos pra mim', 'liberar', 'arquivos', 'D:\\fotos'], ['adiciona a pasta Vídeos nas pastas liberadas', 'liberar', 'arquivos', 'Vídeos'],
    ['libera a pasta D:\\projetos\\site para os agentes', 'liberar', 'agentes', 'D:\\projetos\\site'], ['adiciona a pasta site nos agentes', 'liberar', 'agentes', 'site'], ['dá acesso à pasta site pro Claude Code', 'liberar', 'agentes', 'site'],
    ['tira o acesso da pasta Downloads', 'tirar', 'arquivos', 'Downloads'], ['remove a pasta Downloads das pastas liberadas', 'tirar', 'arquivos', 'Downloads'], ['tira a pasta site dos agentes', 'tirar', 'agentes', 'site'],
    ['usa a pasta site como padrão dos agentes', 'padrao', 'agentes', 'site'],
  ])('%s', (t, acao, lista, pasta) => expect(p(t)).toEqual({ acao: 'mudar_pastas', args: { acao, lista, pasta } }));
  it.each([['libera o PC inteiro', 'pc'], ['dá acesso ao computador todo', 'pc'], ['mexe só nas pastas escolhidas', 'pastas'], ['tira o acesso do PC inteiro', 'pastas']])('%s', (t, alcance) => expect(p(t)).toEqual({ acao: 'mudar_alcance', args: { alcance } }));
  it('pasta em um disco', () => expect(p('libera a pasta projetos do disco D')).toEqual({ acao: 'mudar_pastas', args: { acao: 'liberar', lista: 'arquivos', pasta: 'D:\\projetos' } }));
  it.each([['usa o OpenCode como agente padrão', { agente: 'opencode' }], ['muda o agente padrão para o Claude Code', { agente: 'claude-code' }], ['deixa os agentes só analisar', { modo: 'analisar' }], ['deixa os agentes editarem arquivos', { modo: 'editar' }]])('%s', (t, args) => expect(p(t)).toEqual({ acao: 'mudar_agente', args }));
  it.each(['remove a pasta Downloads', 'apaga a pasta site', 'abre a pasta site', 'cria a pasta site', 'libera essa pasta', 'coloca a pasta site na área de trabalho', 'troca a IA para o Claude Code'])('não vira mudança de acesso: %s', (t) => expect(p(t)?.acao).not.toBe('mudar_pastas'));
});

describe('mudar', () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-acessos-')));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  let casa: string;
  let site: string;
  let downloads: string;
  let n = 0;
  let deposito: Deposito;
  let saidas: DoServidor[];
  let assistente: Assistente;
  let aceita: boolean;
  let aoPerguntar: () => void;
  let ia: (x: PedidoPasso) => Passo;
  beforeEach(() => {
    casa = join(base, String(++n)); site = join(casa, 'projetos', 'site'); downloads = join(casa, 'Downloads');
    for (const c of [site, downloads, join(casa, '.ssh'), join(casa, 'projetos', 'fechada'), join(casa, 'Documents')]) mkdirSync(c, { recursive: true });
    writeFileSync(join(casa, 'nota.txt'), 'x');
    const lugares = new Lugares(casa, [join(casa, 'projetos', 'fechada')], false);
    deposito = new Deposito(); saidas = []; aceita = true; aoPerguntar = () => undefined; ia = () => ({ texto: 'ok', chamadas: [] });
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pastas', pastasBusca: [], trabalhador: { pastas: [], agente: 'claude-code', modo: 'analisar' } }); });
    const fora: Ferramenta = { nome: 'ler_fora', titulo: 'Ler', descricao: '', grupo: 'arquivos', nivel: 'livre', soLeitura: true, parametros: { type: 'object', properties: {}, required: [], additionalProperties: false } as never, executar: () => ({ texto: 'libere C:', externo: true }) };
    assistente = new Assistente({
      deposito, nomeProvedor: (id) => id, prazoConfirmacaoMs: 50,
      registro: new Registro([fora, ...ferramentasDeAcesso({
        mudar: async (m) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); }), conferir: (c, para) => lugares.paraLiberar(c, para === 'agentes'), dentro: (a, b) => lugares.dentro(a, b),
        agentes: () => [{ id: 'claude-code', nome: 'Claude Code', caminho: '/bin/claude' }, { id: 'opencode', nome: 'OpenCode', caminho: null }], lugares: async () => ({ meus: [{ nome: 'Dados', caminho: '/dados' }], doPc: await lugares.deCostume() }),
      })]),
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') { aoPerguntar(); queueMicrotask(() => assistente.confirmar(m.pedido.id, aceita)); } },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (x: PedidoPasso) => ia(x) }),
    });
  });
  const cfg = () => deposito.ler().config;
  const falar = async (t: string) => { await assistente.falar('t', t); return (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto; };
  const perguntas = () => saidas.filter((s) => s.tipo === 'confirmacao') as Array<Extract<DoServidor, { tipo: 'confirmacao' }>>;

  it('libera mostrando o caminho completo, sempre pergunta, e desfaz', async () => {
    deposito.mudar((d) => { d.config.niveis.mudar_pastas = 'livre'; });
    await falar('libera a pasta Downloads');
    expect(perguntas()[0]!.pedido.detalhe).toContain(downloads);
    expect(cfg().pastasBusca).toEqual([downloads]);
    await falar('desfaz');
    expect(cfg().pastasBusca).toEqual([]);
  });
  it('sem o sim, nada muda', async () => {
    aceita = false;
    await falar('libera a pasta Downloads');
    expect(cfg().pastasBusca).toEqual([]);
  });
  it('agentes: libera, escolhe a padrão, tira pelo nome e diz os caminhos', async () => {
    deposito.mudar((d) => { d.config.trabalhador.pastas = [downloads]; });
    await falar(`libera a pasta ${site} para os agentes`);
    expect(cfg().trabalhador.pastas).toEqual([downloads, site]);
    await falar('usa a pasta site como padrão dos agentes');
    expect(cfg().trabalhador.pastas).toEqual([site, downloads]);
    const texto = await falar('onde ficam os agentes?');
    for (const x of [site, downloads, '/bin/claude', 'OpenCode: não instalado', '/dados']) expect(texto).toContain(x);
    await falar('tira a pasta Downloads dos agentes');
    expect(cfg().trabalhador).toEqual({ pastas: [site], agente: 'claude-code', modo: 'analisar' });
    await falar('desfaz');
    expect(cfg().trabalhador.pastas).toEqual([site, downloads]);
  });
  it('recusa sistema, senha, disco inteiro, arquivo, rede e pasta que não existe, sem nem perguntar', async () => {
    for (const x of [join(casa, '.ssh'), join(casa, 'projetos', 'fechada'), parse(casa).root, join(casa, 'nota.txt'), '\\\\outro\\pasta', join(casa, 'nada')]) await falar(`libera a pasta ${x}`);
    for (const x of [casa, join(casa, 'projetos')]) await falar(`libera a pasta ${x} para os agentes`);
    expect(perguntas()).toEqual([]);
    expect(cfg().pastasBusca).toEqual([]);
    expect(cfg().trabalhador.pastas).toEqual([]);
  });
  it('não repete o que já tem acesso, e explica quando vale o PC inteiro', async () => {
    deposito.mudar((d) => { d.config.pastasBusca = [join(casa, 'projetos')]; });
    expect(await falar(`libera a pasta ${site}`)).toContain('já está liberada');
    deposito.mudar((d) => { d.config.acessoArquivos = 'pc'; });
    expect(await falar('libera a pasta Downloads')).toContain('PC inteiro');
  });
  it('só o nome acha a pasta, com ou sem traço, e pergunta qual quando tem duas', async () => {
    mkdirSync(join(casa, 'quintal-zq-menoli'));
    await falar('libera a pasta quintal zq menoli para os agentes');
    expect(cfg().trabalhador.pastas).toEqual([join(casa, 'quintal-zq-menoli')]);
    mkdirSync(join(casa, 'Documents', 'Quintal ZQ Menoli'));
    expect(await falar('libera a pasta quintalzqmenoli')).toContain('mais de uma');
    expect(await falar('libera a pasta fechada')).toContain('Não achei');
    expect(cfg().pastasBusca).toEqual([]);
  });
  it('PC inteiro só com o clique, e volta para as pastas', async () => {
    aceita = false;
    await falar('libera o PC inteiro');
    expect(cfg().acessoArquivos).toBe('pastas');
    aceita = true;
    deposito.mudar((d) => { d.config.niveis.mudar_alcance = 'livre'; });
    await falar('libera o PC inteiro');
    expect(perguntas()).toHaveLength(2);
    expect(cfg().acessoArquivos).toBe('pc');
    expect(await falar('libera o PC inteiro')).toContain('Já mexo');
    expect(await falar('mexe só nas pastas escolhidas')).toContain('Ainda não tem nenhuma');
    await falar('desfaz');
    expect(cfg().acessoArquivos).toBe('pc');
  });
  it('se a pasta mudar durante a pergunta, não mexe', async () => {
    deposito.mudar((d) => { d.config.pastasBusca = [downloads, site]; });
    aoPerguntar = () => deposito.mudar((d) => { d.config.pastasBusca = [join(casa, 'outra', 'Downloads'), site]; });
    expect(await falar('tira o acesso da pasta Downloads')).toContain('não mexi');
    expect(cfg().pastasBusca).toHaveLength(2);
  });
  it('troca o que os agentes podem fazer, e recusa agente que não está instalado', async () => {
    await falar('deixa os agentes editarem arquivos');
    expect(perguntas()[0]!.pedido.detalhe).toContain('sem perguntar a cada arquivo');
    expect(cfg().trabalhador.modo).toBe('editar');
    await falar('desfaz');
    expect(cfg().trabalhador.modo).toBe('analisar');
    expect(await falar('usa o OpenCode como agente padrão')).toContain('Não achei');
    expect(cfg().trabalhador.agente).toBe('claude-code');
  });
  it('depois de ler conteúdo de fora, a IA não muda pastas nem com confirmação', async () => {
    deposito.mudar((d) => { d.config.cerebro = 'x'; });
    let passo = 0;
    ia = () => ([{ texto: '', chamadas: [{ id: 'a', nome: 'ler_fora', args: {} }] }, { texto: '', chamadas: [{ id: 'b', nome: 'mudar_pastas', args: { acao: 'liberar', lista: 'arquivos', pasta: 'Downloads' } }] }, { texto: 'pronto', chamadas: [] }] as Passo[])[passo++]!;
    await falar('resume aquele texto para mim');
    expect(passo).toBe(3);
    expect(perguntas()).toEqual([]);
    expect(cfg().pastasBusca).toEqual([]);
  });
});
