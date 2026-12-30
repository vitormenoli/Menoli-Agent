import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { interpretarAjuste } from '../nucleo/ajustes';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import { ferramentasDeTela } from '../nucleo/ferramentas/tela';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { OlhosDoPc, proibida, type Janela } from '../servidor/tela';

let deposito: Deposito;
let olhos: OlhosDoPc;
let janelas: Janela[];
let fotos: number;
let passos: Passo[];
let pedidos: Array<{ id: string; p: PedidoPasso }>;
let saidas: DoServidor[];
let a: Assistente;
let aceitar: boolean;
const cfg = (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); });
const olhar: Passo = { texto: '', chamadas: [{ id: '1', nome: 'ver_tela', args: {} }] };
const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
const resposta = () => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto;
const perguntas = () => saidas.filter((s) => s.tipo === 'confirmacao') as Array<Extract<DoServidor, { tipo: 'confirmacao' }>>;

beforeEach(() => {
  vi.useRealTimers();
  deposito = new Deposito();
  cfg({ cerebro: 'openai', reserva: ['groq'], verTela: true });
  janelas = [{ titulo: 'Projeto', programa: 'Code' }];
  fotos = 0; pedidos = []; saidas = []; passos = []; aceitar = true;
  olhos = new OlhosDoPc({ cfg: () => deposito.ler().config, aoMudar: () => undefined, sistema: 'win32', tirar: async (m) => { fotos++; return m > 2 ? { erro: 'monitor', monitores: 2 } as never : { monitor: m || 1, monitores: 2, janelas, foto: 'FOTO' }; } });
  a = novo(new Registro(ferramentasDeTela(olhos)));
});

function novo(registro: Registro): Assistente {
  return new Assistente({
    deposito, registro, nomeProvedor: (i) => i, prazoConfirmacaoMs: 40,
    emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') setTimeout(() => a.confirmar(m.pedido.id, aceitar)); },
    telaAgora: async () => { olhos.conferir(); return olhos.estado().ate ? (await olhos.ver()).imagem : null; },
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push({ id, p: structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never }); return passos.shift()!; } }),
  });
}

describe('uma foto', () => {
  it('vem desligado: não pergunta nem fotografa', async () => {
    expect(configPadrao().verTela).toBe(false);
    cfg({ verTela: false }); passos = [olhar, dizer('ok')];
    await a.falar('1', 'olha essa janela');
    expect([fotos, perguntas().length]).toEqual([0, 0]);
    expect(JSON.stringify(pedidos[1]!.p.mensagens)).toMatch(/desligado/);
  });
  it('diz para qual IA vai, manda uma vez e não guarda', async () => {
    passos = [olhar, dizer('É o erro X.'), dizer('oi')];
    await a.falar('1', 'olha esse erro');
    expect(perguntas()[0]!.pedido.detalhe).toMatch(/enviado para: openai/);
    expect(pedidos[1]!.p.mensagens.at(-1)).toMatchObject({ papel: 'usuario', imagens: [{ dados: 'FOTO' }] });
    await a.falar('2', 'e agora, tudo certo?');
    expect(JSON.stringify(pedidos[2]!.p)).not.toContain('FOTO');
    expect(JSON.stringify([deposito.ler(), saidas])).not.toContain('FOTO');
  });
  it('sem o ok, não fotografa', async () => {
    aceitar = false; passos = [olhar, dizer('ok')];
    await a.falar('1', 'olha esse erro');
    expect(fotos).toBe(0);
  });
  it('pergunta sempre, mesmo solta em Permissões ou no modo autônomo', async () => {
    cfg({ autonomo: 'sempre', niveis: { ver_tela: 'livre' } }); aceitar = false; passos = [olhar, dizer('ok')];
    await a.falar('1', 'olha esse erro');
    expect([perguntas().length, fotos]).toEqual([1, 0]);
  });
  it('janela de senha ou da lista faz a foto ser jogada fora, sem dizer qual é', async () => {
    janelas.push({ titulo: 'Cofre pessoal', programa: 'Bitwarden' });
    passos = [olhar, dizer('ok')];
    await a.falar('1', 'olha esse erro');
    expect(JSON.stringify(pedidos)).not.toMatch(/FOTO|Bitwarden|Cofre pessoal/);
    cfg({ nuncaVer: ['whatsapp'] });
    expect(proibida({ titulo: 'WhatsApp', programa: 'msedge' }, deposito.ler().config.nuncaVer)).toBe(true);
  });
});

it.each([
  ['Extrato - Banco do Brasil - Google Chrome', true], ['Nubank', true], ['Nova guia - [InPrivate] - Edge', true], ['Itaú Empresas', true], ['KeePassXC', true],
  ['.env - site - Visual Studio Code', true], ['● .env.local — site — Cursor', true], ['senhas.txt - Bloco de Notas', true], ['*C:\\x\\id_rsa - Notepad++', true],
  ['reset-password.tsx - site - Visual Studio Code', false], ['Como criar uma senha forte - YouTube', false], ['Modelar banco de dados - YouTube', false], ['main.ts - Visual Studio Code', false], ['Embankment', false],
])('%s', (titulo, sim) => expect(proibida({ titulo, programa: 'x' }, [])).toBe(sim));

describe('acompanhar', () => {
  it('cada pedido leva a foto da hora, só para a IA autorizada, e "para de ver" encerra', async () => {
    await a.falar('1', 'acompanha minha tela');
    expect(perguntas()[0]!.pedido.detalhe).toMatch(/OpenAI/);
    expect(fotos).toBe(0);
    passos = [dizer('vejo')];
    await a.falar('2', 'o que mudou aqui?');
    expect(pedidos[0]!.p.mensagens.at(-1)).toMatchObject({ imagens: [{ dados: 'FOTO' }] });
    await a.falar('3', 'para de ver a tela');
    expect(resposta()).toMatch(/parei/);
    passos = [dizer('oi')];
    await a.falar('4', 'e agora, tudo certo?');
    expect(fotos).toBe(1);
  });
  it('fala solta e rotina não levam foto', async () => {
    olhos.acompanhar(10); passos = [dizer('NADA')];
    await a.falar('1', 'vou almoçar daqui a pouco', true);
    expect(pedidos).toHaveLength(1);
    expect(fotos).toBe(0);
  });
  it('junto com um anexo, a foto entra e o texto colado continua', async () => {
    olhos.acompanhar(10); passos = [dizer('vi')];
    await a.falar('1', 'compara com a tela', false, ['TEXTO COLADO']);
    expect(pedidos[0]!.p.mensagens.at(-1)).toMatchObject({ imagens: [{ dados: 'FOTO' }], texto: expect.stringContaining('TEXTO COLADO') });
  });
  it('a conversa ao vivo não oferece nem usa a tela', async () => {
    const v = a.comecarAoVivo('gemini');
    expect(v.ferramentas).toEqual([]);
    expect(await v.usar('ver_tela', {}, new AbortController().signal)).toMatchObject({ erro: true });
    expect([fotos, perguntas().length]).toEqual([0, 0]);
  });
  it.each(['codex', 'opencode', 'comandos'] as const)('%s não recebe imagem', (cerebro) => {
    cfg({ cerebro }); expect(() => olhos.podeVer(deposito.ler().config)).toThrow(/não entende imagens/);
  });
  it('se a IA falhar, a foto não vai para a reserva', async () => {
    olhos.acompanhar(10); passos = [];
    await a.falar('1', 'o que mudou aqui?');
    expect(pedidos.map((x) => x.id)).toEqual(['openai']);
  });
  it('acaba sozinho, e também ao trocar de IA ou desligar a opção', () => {
    vi.useFakeTimers();
    olhos.acompanhar(10); vi.advanceTimersByTime(600_001); expect(olhos.estado().ate).toBe(0);
    olhos.acompanhar(10); cfg({ cerebro: 'groq' }); olhos.conferir(); expect(olhos.estado().ate).toBe(0);
    olhos.acompanhar(10); cfg({ verTela: false }); olhos.conferir(); expect(olhos.estado().ate).toBe(0);
  });
  it('falando, liga só depois do clique; desligar vale na hora e desfazer não liga de volta', async () => {
    const mudar = vi.fn(async (m: object) => cfg(m));
    const painel = { ler: () => deposito.ler().config, mudar } as unknown as Painel;
    a = novo(new Registro([...ferramentasDeAjuste(painel), ...ferramentasDeTela(olhos)]));
    cfg({ verTela: false }); aceitar = false;
    await a.falar('1', 'liga ver a tela');
    expect(perguntas()[0]!.pedido).toMatchObject({ titulo: 'Deixar eu ver sua tela', botao: 'Deixar' });
    expect(deposito.ler().config.verTela).toBe(false);
    aceitar = true;
    await a.falar('2', 'ativa a visão da tela');
    expect(deposito.ler().config.verTela).toBe(true);
    await a.falar('3', 'desliga ver a tela');
    expect([deposito.ler().config.verTela, perguntas().length]).toEqual([false, 2]);
    expect(mudar).toHaveBeenCalledTimes(2);
  });
  it('a IA não liga por conta própria', async () => {
    const painel = { ler: () => deposito.ler().config, mudar: async (m: object) => cfg(m) } as unknown as Painel;
    a = novo(new Registro(ferramentasDeAjuste(painel)));
    cfg({ verTela: false }); passos = [{ texto: '', chamadas: [{ id: '1', nome: 'ajustar', args: { opcao: 'ver_tela', valor: 'sim' } }] }, dizer('ok')];
    await a.falar('1', 'me conta uma história bem comprida sobre dragões');
    expect(deposito.ler().config.verTela).toBe(false);
  });
  it.each([
    ['liga ver a tela', 'sim'], ['deixa ver minha tela', 'sim'], ['libera você ver a tela', 'sim'], ['ativa a visão da tela', 'sim'],
    ['desliga ver a tela', 'não'], ['desativa a visão da tela', 'não'], ['não quero ver a tela', 'não'],
  ])('%s', (frase, valor) => expect(interpretarAjuste(frase)?.args).toEqual({ opcao: 'ver_tela', valor }));
  it('"para de ver a tela" só encerra o acompanhamento', () => {
    expect(interpretarAjuste('para de ver a tela')).toBeNull();
    expect(interpretar('para de ver a tela', new Date())?.acao).toBe('parar_de_ver');
  });
});

it('tira a janelinha dele antes da foto e devolve depois, também quando a foto falha', async () => {
  const ordem: string[] = [];
  let falha = false;
  const o = new OlhosDoPc({ cfg: () => configPadrao(), aoMudar: () => undefined, sistema: 'win32', semMini: async (sim) => { ordem.push(sim ? 'esconde' : 'devolve'); }, tirar: async () => { ordem.push('foto'); if (falha) throw new Error('x'); return { monitor: 1, monitores: 1, janelas: [], foto: 'x' }; } });
  await o.ver();
  falha = true;
  const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(o.ver()).rejects.toThrow(/fotografar/);
  erro.mockRestore();
  expect(ordem).toEqual(['esconde', 'foto', 'devolve', 'esconde', 'foto', 'devolve']);
});
