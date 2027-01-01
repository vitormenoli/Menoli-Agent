import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Conversas, PrateleiraNaMemoria } from '../nucleo/conversas';
import { lerDados } from '../nucleo/dados';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDeConversas } from '../nucleo/ferramentas/conversas';
import { ferramentasDosProjetos, mexerNosProjetos } from '../nucleo/ferramentas/projetos';
import { ErroFerramenta, Registro, type Contexto } from '../nucleo/ferramentas/registro';
import { acharProjeto, guardarProjeto, lerProjeto, MAX_GUIA, projetoDaPasta, projetosDoDisco, type GuiaDaPasta, type Projeto } from '../nucleo/projetos';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { lerGuiaDaPasta, mesmoNome } from '../servidor/projetos';

const AGORA = new Date(2026, 11, 31, 10, 0);
const projeto = (nome: string, mais: Partial<Projeto> = {}): Projeto => ({ id: `id-${nome.toLowerCase().replace(/[^a-z]/g, '')}`, nome, instrucoes: '', pasta: '', seguirGuia: false, conferir: '', criadoEm: '', ...mais });

describe('os projetos', () => {
  it('aceita só o que tem a forma certa', () => {
    expect(lerProjeto({ nome: ' ' })).toMatchObject({ ok: false });
    expect(lerProjeto({ nome: 'Site\nnovo', seguirGuia: 'sim', instrucoes: 'x'.repeat(9000) })).toMatchObject({ ok: true, projeto: { nome: 'Site novo', seguirGuia: false, instrucoes: 'x'.repeat(8000) } });
    expect(projetosDoDisco([projeto('Um'), projeto('Um'), { nome: 'Sem código' }, null, 'x']).map((p) => p.nome)).toEqual(['Um']);
  });
  it('acha pelo nome falado, e não chuta entre dois parecidos', () => {
    const l = [projeto('Site da padaria'), projeto('Site do clube'), projeto('Canal')];
    expect(acharProjeto(l, 'o projeto canal')?.nome).toBe('Canal');
    expect(acharProjeto(l, 'padaria')?.nome).toBe('Site da padaria');
    expect(acharProjeto(l, 'site')).toBeNull();
    expect(acharProjeto(l, '')).toBeNull();
  });
  it('a pasta mais de dentro ganha, e o nome parecido não conta', () => {
    const l = [projeto('Tudo', { pasta: '/obra' }), projeto('Site', { pasta: '/obra/site/' }), projeto('Conversa')];
    expect(projetoDaPasta(l, '/obra/site/src')?.nome).toBe('Site');
    expect(projetoDaPasta(l, '/obra/sites')?.nome).toBe('Tudo');
    expect(projetoDaPasta(l, '/outra')).toBeNull();
    expect(projetoDaPasta([projeto('W', { pasta: 'D:\\Obra' })], 'd:\\obra\\x', (a, b) => a.toLowerCase() === b.toLowerCase())?.nome).toBe('W');
  });
  it('não repete nome, e sem pasta não segue arquivo nenhum', () => {
    const d = new Deposito();
    const { projeto: p } = guardarProjeto(d, { nome: 'Site', instrucoes: '', pasta: '', seguirGuia: true, conferir: '' }, undefined, AGORA);
    expect(p.seguirGuia).toBe(false);
    expect(() => guardarProjeto(d, { nome: 'síte', instrucoes: '', pasta: '', seguirGuia: false, conferir: '' }, undefined, AGORA)).toThrow('Já existe');
    expect(guardarProjeto(d, { nome: 'Site', instrucoes: 'novo', pasta: '', seguirGuia: false, conferir: '' }, p.id, AGORA).antes?.instrucoes).toBe('');
    expect(lerDados(JSON.stringify(d.ler())).projetos).toHaveLength(1);
  });
});

describe('o arquivo de instruções da pasta', () => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-guia-')));
  const obra = join(base, 'obra');
  beforeAll(() => { mkdirSync(join(obra, 'docs'), { recursive: true }); writeFileSync(join(base, 'segredo.md'), 'segredo de fora'); });
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const por = (nome: string, texto: string) => writeFileSync(join(obra, nome), texto);

  it('pasta sem ele, e pasta que não existe', async () => {
    expect(await lerGuiaDaPasta(obra)).toBeNull();
    expect(await lerGuiaDaPasta(join(base, 'nada'))).toBeNull();
  });
  it('junta os que ele chama, sem sair da pasta nem dar voltas', async () => {
    por('CLAUDE.md', '@AGENTS.md\n');
    por('docs/jeito.md', 'Teste antes.\n@../CLAUDE.md');
    por('AGENTS.md', '\ufeff# Regras\n@docs/jeito.md\n@../segredo.md\n@/etc/hosts.txt\nFale com @fulano.md amanhã');
    const g = await lerGuiaDaPasta(obra);
    expect(g?.arquivo).toBe('AGENTS.md');
    expect(g?.texto).toContain('# Regras\nTeste antes.');
    expect(g?.texto).toContain('Fale com @fulano.md amanhã');
    expect(g?.texto).not.toContain('segredo de fora');
    // O do Menoli vem antes.
    por('MENOLI.md', `Oi${'a'.repeat(MAX_GUIA)}`);
    const m = await lerGuiaDaPasta(obra);
    expect(m?.arquivo).toBe('MENOLI.md');
    expect(m?.texto).toMatch(/comprido demais …\]$/);
  });
  it.skipIf(process.platform === 'win32')('um atalho para fora não entra', async () => {
    const outra = join(base, 'outra');
    mkdirSync(outra);
    symlinkSync(join(base, 'segredo.md'), join(outra, 'AGENTS.md'));
    expect(await lerGuiaDaPasta(outra)).toBeNull();
  });
  it('maiúscula no nome da pasta', () => { expect(mesmoNome('Obra', 'obra')).toBe(process.platform !== 'linux'); });
});

const GUIA: GuiaDaPasta = { arquivo: 'AGENTS.md', texto: 'Preço em centavos.' };
function montar({ guia = GUIA as GuiaDaPasta | null, terminal = '' } = {}) {
  const deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); d.projetos = [projeto('Site', { pasta: '/obra/site', instrucoes: 'Respostas curtas.' }), projeto('Canal')]; });
  const saiu: DoServidor[] = [];
  const vistos: PedidoPasso[] = [];
  const pastas: Array<string | undefined> = [];
  const lidas: string[] = [];
  const liberadas: string[] = [];
  let responder: () => Passo = () => ({ texto: 'Certo.', chamadas: [] }) as unknown as Passo;
  const conversas = new Conversas(new PrateleiraNaMemoria(), () => true);
  const partes = { deposito, pasta: async (p: string) => { if (p.includes('nada')) throw new ErroFerramenta('Não achei a pasta.'); return p; }, liberar: async (p: string) => { liberadas.push(p); } };
  const registro = new Registro([
    ...ferramentasDeConversas(conversas, () => undefined), ...ferramentasDosProjetos({ ...partes, mostrar: () => saiu.push({ tipo: 'mostrar_conversas', busca: '' }) }),
    { nome: 'onde', titulo: 'Onde', grupo: 'dia', nivel: 'livre', descricao: 'x', parametros: esquema(), executar: (_a, c: Contexto) => { pastas.push(c.pasta); return { texto: 'ok' }; } },
  ]);
  const cada = (c: Conversas, extra: object = {}) => new Assistente({
    deposito, registro, conversas: c, projetos: { guia: async (p) => { lidas.push(p); return guia; } }, emitir: (m) => { saiu.push(m); }, nomeProvedor: (id) => id, ...extra,
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { vistos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); return responder(); } }),
  });
  const a = cada(conversas, terminal ? { terminal: { pasta: () => terminal } } : {});
  const clicar = (m: Extract<DoCliente, { tipo: 'projeto' }>) => mexerNosProjetos({ ...partes, assistente: a, guia: async () => guia, responder: (r) => saiu.push(r), emitir: (r) => saiu.push(r) }, m, AGORA);
  let n = 0;
  return {
    deposito, saiu, vistos, pastas, lidas, liberadas, conversas, a, clicar, cada,
    dizer: (t: string) => a.falar(`p${n++}`, t),
    usar(nome: string, args: object) { let foi = false; responder = () => { if (foi) return { texto: 'Pronto.', chamadas: [] } as unknown as Passo; foi = true; return { texto: '', chamadas: [{ id: 'c', nome, args }] } as unknown as Passo; }; },
    ultima: () => saiu.findLast((m) => m.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>,
    cartao: async () => { for (let i = 0; i < 100; i++) { const c = saiu.findLast((m) => m.tipo === 'confirmacao'); if (c?.tipo === 'confirmacao') return c.pedido; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('sem cartão'); },
  };
}
type Rig = ReturnType<typeof montar>;

describe('conversar em um projeto', () => {
  let r: Rig;
  beforeEach(() => { r = montar(); });

  it('entra falando, a IA lê as instruções, e sair volta ao normal', async () => {
    await r.dizer('abre o projeto site');
    expect(r.ultima().texto).toContain('estamos no projeto Site');
    expect(r.a.emProjeto).toBe('id-site');
    await r.dizer('me ajuda com o título da página');
    expect(r.vistos[0]!.sistema).toContain('Esta conversa é do projeto "Site"');
    expect(r.vistos[0]!.sistema).toContain('Respostas curtas.');
    // O arquivo da pasta só entra se a pessoa ligou.
    expect(r.vistos[0]!.sistema).not.toContain('centavos');
    expect(r.lidas).toEqual([]);
    expect(r.conversas.aberta).toMatchObject({ projeto: 'id-site' });
    await r.dizer('sai do projeto');
    await r.dizer('me ajuda com outra coisa agora');
    expect(r.vistos[1]!.sistema).not.toContain('Esta conversa é do projeto');
    expect(r.conversas.aberta?.projeto).toBeUndefined();
    expect((await r.conversas.listar({ projeto: 'id-site' })).map((c) => c.titulo)).toEqual(['Me ajuda com o título da página']);
  });

  it('segue o arquivo da pasta quando a pessoa ligou, lido uma vez por conversa, e trabalha nela', async () => {
    r.deposito.mudar((d) => { d.projetos[0]!.seguirGuia = true; });
    r.a.irParaProjeto('id-site');
    r.usar('onde', {});
    await r.dizer('faz aquilo que combinamos para mim');
    await r.dizer('e mais uma coisa sobre isso aí');
    expect(r.vistos.every((v) => v.sistema.includes('Preço em centavos.') && v.sistema.includes('não libera nada'))).toBe(true);
    expect(r.lidas).toEqual(['/obra/site']);
    expect(r.pastas[0]).toBe('/obra/site');
  });

  it('voltar para uma conversa antiga volta para o projeto dela', async () => {
    r.a.irParaProjeto('id-canal');
    await r.dizer('ideias de vídeo para janeiro, por favor');
    const { id } = r.conversas.aberta!;
    r.a.irParaProjeto('');
    await r.dizer('uma conversa qualquer fora dele');
    await r.a.retomar(id);
    expect(r.a.emProjeto).toBe('id-canal');
    // Levar para outro projeto muda a conversa guardada, sem começar outra.
    await r.clicar({ tipo: 'projeto', fazer: 'levar', id: 'id-site' });
    expect(r.conversas.aberta).toMatchObject({ id, projeto: 'id-site' });
    await r.clicar({ tipo: 'projeto', fazer: 'levar', id: '' });
    expect(r.conversas.aberta?.projeto).toBeUndefined();
  });

  it('pela IA, criar pergunta antes, mostra a pasta e nunca liga o arquivo dela sozinho', async () => {
    r.usar('salvar_projeto', { nome: 'Padaria', instrucoes: 'Fale de pão.', pasta: '/obra/padaria' });
    const fim = r.dizer('cria um projeto da padaria com aquela pasta que eu falei');
    const c = await r.cartao();
    expect(c.detalhe).toContain('/obra/padaria');
    expect(c.detalhe).toContain('Fale de pão.');
    expect(r.deposito.ler().projetos).toHaveLength(2);
    r.a.confirmar(c.id, true);
    await fim;
    const novo = r.deposito.ler().projetos[2]!;
    expect(novo).toMatchObject({ nome: 'Padaria', pasta: '/obra/padaria', seguirGuia: false, conferir: '' });
    expect(r.liberadas).toEqual(['/obra/padaria']);
    expect(r.a.emProjeto).toBe(novo.id);
  });

  it('o nome não engole o resto do pedido', async () => {
    r.usar('salvar_projeto', { nome: 'Padaria', pasta: '/obra/padaria' });
    const fim = r.dizer('cria um projeto chamado Padaria e usa a pasta /obra/padaria');
    const c = await r.cartao();
    expect(c.detalhe).toContain('Projeto novo: Padaria\nPasta: /obra/padaria');
    r.a.confirmar(c.id, false);
    await fim;
  });

  it('trocar a pasta desliga o arquivo dela, porque o da outra ninguém conferiu', async () => {
    r.deposito.mudar((d) => { d.projetos[0]!.seguirGuia = true; });
    r.usar('salvar_projeto', { nome: 'site', pasta: '/obra/outra' });
    const fim = r.dizer('muda a pasta do projeto site para a outra');
    r.a.confirmar((await r.cartao()).id, true);
    await fim;
    expect(r.deposito.ler().projetos[0]).toMatchObject({ nome: 'Site', instrucoes: 'Respostas curtas.', pasta: '/obra/outra', seguirGuia: false, conferir: '' });
  });

  it('apagar deixa as conversas, e dá para desfazer', async () => {
    r.a.irParaProjeto('id-canal');
    await r.dizer('ideias de vídeo para janeiro, por favor');
    const fim = r.dizer('apaga o projeto canal');
    r.a.confirmar((await r.cartao()).id, true);
    await fim;
    expect(r.a.emProjeto).toBe('');
    expect(await r.conversas.quantas()).toBe(1);
    const desfazer = r.deposito.ler().atividades[0]!;
    await r.a.desfazer(desfazer.id);
    expect(r.deposito.ler().projetos.map((p) => p.nome)).toEqual(['Site', 'Canal']);
  });

  it('no modo sem censura não vale projeto', async () => {
    const s = r.cada(r.conversas.irma(), { semCensura: () => ({ id: 'livre', passo: async (p: PedidoPasso) => { r.vistos.push({ ...p }); return { texto: 'Certo.', chamadas: [] }; } }) });
    s.irParaProjeto('id-site');
    s.ligarSemCensura();
    expect(() => s.irParaProjeto('id-canal')).toThrow('modo sem censura');
    await s.falar('x', 'me conta uma história bem curta de terror');
    expect(r.vistos.at(-1)!.sistema).not.toContain('Respostas curtas.');
  });
});

describe('os cliques na tela', () => {
  it('cria já entrando nele, mostra o arquivo da pasta e conta quando a pasta não existe', async () => {
    const r = montar();
    await r.clicar({ tipo: 'projeto', fazer: 'olhar', pasta: '/obra/x' });
    expect(r.saiu.at(-1)).toEqual({ tipo: 'guia_da_pasta', pasta: '/obra/x', existe: true, guia: GUIA, sugestao: '' });
    await r.clicar({ tipo: 'projeto', fazer: 'olhar', pasta: '/nada' });
    expect(r.saiu.at(-1)).toEqual({ tipo: 'guia_da_pasta', pasta: '/nada', existe: false, guia: null, sugestao: '' });
    await r.clicar({ tipo: 'projeto', fazer: 'salvar', projeto: { nome: 'Novo', pasta: '/nada', seguirGuia: true, conferir: '' } });
    expect(r.saiu.at(-1)).toMatchObject({ tipo: 'aviso', tom: 'erro' });
    await r.clicar({ tipo: 'projeto', fazer: 'salvar', projeto: { nome: 'Novo', pasta: '/obra/x', seguirGuia: true, conferir: '' } });
    const p = r.deposito.ler().projetos[2]!;
    expect(p).toMatchObject({ nome: 'Novo', seguirGuia: true, conferir: '' });
    expect(r.a.emProjeto).toBe(p.id);
    await r.clicar({ tipo: 'projeto', fazer: 'sair' });
    expect(r.a.emProjeto).toBe('');
    await r.clicar({ tipo: 'projeto', fazer: 'entrar', id: 'não existe' });
    expect(r.a.emProjeto).toBe('');
  });
});

describe('o terminal divide o histórico com a janela', () => {
  it('a pasta diz o projeto, e a conversa de um não fecha a do outro', async () => {
    const r = montar({ terminal: '/obra/site/src' });
    expect(r.a.emProjeto).toBe('id-site');
    const janela = r.conversas.irma();
    janela.anotar({ voce: 'uma conversa na janela', assistente: 'Certo.', quando: AGORA });
    await r.dizer('o que falta no título desta página?');
    expect(r.conversas.aberta).toMatchObject({ projeto: 'id-site', pasta: '/obra/site/src' });
    expect(janela.aberta?.titulo).toBe('Uma conversa na janela');
    expect((await janela.listar({ pasta: '/obra/site/src' }))).toHaveLength(1);
    // Aberta nos dois lugares, é a mesma conversa.
    const { id } = r.conversas.aberta!;
    await janela.abrir(id);
    await r.dizer('e o rodapé dela, como fica?');
    expect(janela.aberta?.falas).toHaveLength(4);
    r.conversas.soltar();
    expect(r.conversas.aberta).toBeNull();
    expect((await janela.ver(id))?.falas).toHaveLength(4);
  });
  it('"esta conversa" é a de quem pediu', async () => {
    const r = montar({ terminal: '/x' });
    const janela = r.conversas.irma();
    janela.anotar({ voce: 'uma conversa na janela', assistente: 'Certo.', quando: AGORA });
    await r.dizer('uma pergunta qualquer no terminal');
    await r.dizer('chama esta conversa de Do terminal');
    expect(r.conversas.aberta?.titulo).toBe('Do terminal');
    expect(janela.aberta?.titulo).toBe('Uma conversa na janela');
  });
});
