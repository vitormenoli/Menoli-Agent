import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { camposCom, comandoDaExtensao, conferirValores, lerManifesto, ligacaoDaExtensao, type LugaresDaExtensao } from '../nucleo/conectores/extensao';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { fazerZip, pecas } from '../nucleo/documentos/zip';
import { Registro } from '../nucleo/ferramentas/registro';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { comoAbrir, Conectores } from '../servidor/conectores';
import { comprimir } from '../servidor/documentos';
import { lugarNaPasta } from '../servidor/extensoes';

const NODE = {
  manifest_version: '0.3', name: 'notas-de-mentira', display_name: 'Notas', version: '1.0.0', description: 'Guarda notas.', author: { name: 'Fulana' },
  server: { type: 'node', entry_point: 'server/conectorDeMentira.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/conectorDeMentira.mjs', 'nova', '${user_config.pastas}', '--limite=${user_config.limite}'], env: { CHAVE_DELA: '${user_config.chave}', SEM_VALOR: '${user_config.apelido}' } } },
  tools: [{ name: 'somar', description: 'Soma dois números' }],
  user_config: {
    chave: { type: 'string', title: 'Chave', sensitive: true, required: true }, apelido: { type: 'string', title: 'Apelido' },
    pastas: { type: 'directory', title: 'Pastas', multiple: true, default: ['${HOME}/Documents'] }, limite: { type: 'number', title: 'Limite', default: 10, min: 1, max: 100 }, detalhado: { type: 'boolean', title: 'Detalhado' },
  },
};
const LUGARES: LugaresDaExtensao = { pasta: '/dados/extensoes/x', casa: '/casa', desktop: '/casa/Desktop', documentos: '/casa/Documents', downloads: '/casa/Downloads', separador: '/' };
const ler = (m: object, sistema: 'win32' | 'darwin' | 'linux' = 'linux') => lerManifesto(JSON.stringify(m), sistema);

describe('o que o arquivo da extensão diz', () => {
  it('monta o comando com o que a pessoa preencheu, e o que ficou vazio não vai', () => {
    const e = ler(NODE);
    expect(comandoDaExtensao(e)).toBe('node server/conectorDeMentira.mjs nova [Pastas] --limite=[Limite]');
    expect(camposCom(e, LUGARES).map((c) => [c.id, c.tipo, c.precisa, c.secreto, c.padrao])).toEqual([
      ['chave', 'texto', true, true, []], ['apelido', 'texto', false, false, []], ['pastas', 'pasta', false, false, ['/casa/Documents']], ['limite', 'numero', false, false, ['10']], ['detalhado', 'sim_ou_nao', false, false, ['false']],
    ]);
    const v = conferirValores(e.campos, { chave: ['k-${HOME}'], pastas: ['/a b', ' ', '/c'], limite: ['7'], detalhado: ['true'], intruso: ['x'] });
    expect(v).toEqual({ chave: ['k-${HOME}'], pastas: ['/a b', '/c'], limite: ['7'], detalhado: ['true'] });
    // O que a pessoa escreveu nunca é lido como variável, e uma lista vira um argumento para cada.
    expect(ligacaoDaExtensao(e, v, LUGARES)).toEqual({ tipo: 'programa', comando: 'node', args: ['/dados/extensoes/x/server/conectorDeMentira.mjs', 'nova', '/a b', '/c', '--limite=7'], ambiente: { CHAVE_DELA: 'k-${HOME}' } });
    expect(ligacaoDaExtensao(e, conferirValores(e.campos, { chave: ['k'] }), LUGARES).args).toEqual(['/dados/extensoes/x/server/conectorDeMentira.mjs', 'nova']);
  });

  it('explica o que falta, e um segredo guardado pode ficar em branco', () => {
    const { campos } = ler(NODE);
    expect(() => conferirValores(campos, {})).toThrow('Falta preencher "Chave".');
    expect(() => conferirValores(campos, { chave: ['k'], limite: ['900'] })).toThrow('Em "Limite", ponha um número de 1 a 100.');
    expect(() => conferirValores(campos, { chave: ['a\nb'] })).toThrow('Tem um símbolo');
    expect(conferirValores(campos, { chave: [''] }, { chave: ['antiga'] })).toMatchObject({ chave: ['antiga'] });
  });

  it('cada sistema com o seu comando, e quem não serve aqui é recusado antes de instalar', () => {
    const binaria = { name: 'b', version: '1', server: { type: 'binary', entry_point: 'server/b', mcp_config: { command: 'server/b', args: ['--a'], env: { A: '1' }, platform_overrides: { win32: { command: '${__dirname}/server/b.exe', env: { B: '2' } } } } }, compatibility: { platforms: ['win32', 'darwin'] } };
    expect(ligacaoDaExtensao(ler(binaria, 'darwin'), {}, LUGARES)).toEqual({ tipo: 'programa', comando: '/dados/extensoes/x/server/b', args: ['--a'], ambiente: { A: '1' } });
    expect(ligacaoDaExtensao(ler(binaria, 'win32'), {}, { ...LUGARES, pasta: 'C:\\x', separador: '\\' })).toEqual({ tipo: 'programa', comando: 'C:\\x/server/b.exe', args: ['--a'], ambiente: { A: '1', B: '2' } });
    expect(() => ler(binaria)).toThrow('feita só para Windows e macOS. Ela não abre no Linux.');
    expect(ler({ name: 'u', server: { type: 'uv', entry_point: 'src/a.py' } })).toMatchObject({ comando: 'uv', args: ['run', '--directory', '${__dirname}', 'src/a.py'] });
    for (const ruim of [{}, { name: 'a' }, { name: 'a', server: { type: 'magia', entry_point: 'a' } }, { name: 'a', server: { type: 'node' } }]) expect(() => ler(ruim)).toThrow();
    expect(() => lerManifesto('{', 'linux')).toThrow('estragado');
  });

  it('nenhum arquivo sai da pasta dela', () => {
    const p = resolve('/dados/x');
    expect(lugarNaPasta('server\\a.js', p)).toBe(join(p, 'server', 'a.js'));
    for (const n of ['../a', 'a/../../b', '/etc/passwd', '..\\a', 'a\0b', '', '.']) expect(() => lugarNaPasta(n, p, false), n).toThrow('não é seguro');
    for (const n of ['a:b', 'C:/x', 'nul', 'x/CON.txt', 'fim.', 'a /b']) expect(() => lugarNaPasta(n, p, true), n).toThrow('não é seguro');
  });
});

let pasta: string;
let fechar: Array<() => unknown> = [];
beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'menoli-ext-')); });
afterEach(async () => { for (const f of fechar) await f(); fechar = []; await vi.waitFor(() => rm(pasta, { recursive: true, force: true }), { timeout: 20_000, interval: 200 }); }, 30_000);
const espera = (certo: () => unknown) => vi.waitFor(() => { if (!certo()) throw new Error('não aconteceu'); }, { timeout: 15_000, interval: 10 });

const PROGRAMA = readFileSync(resolve('tests/conectorDeMentira.mjs'));
const pacote = (m: object = NODE, mais: Array<[string, string | Uint8Array]> = []) => fazerZip([['manifest.json', JSON.stringify(m)], ['server/', ''], ['server/conectorDeMentira.mjs', PROGRAMA], ...mais], comprimir);
function montar(deposito = new Deposito()) {
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); });
  const cofre = new Cofre(join(pasta, 'chaves'));
  const registro = new Registro([]);
  const c = new Conectores({ deposito, registro, cofre, pasta, versao: '9', mudou: () => undefined, avisar: () => undefined, imagem: async () => ({}) as never, lugares: async () => ({ documentos: '/docs' }) });
  fechar.push(() => c.fechar());
  const usar = async (id: string, acao: string) => (await registro.obter(c.estado()[id]!.acoes.find((a) => a.titulo === acao || a.nome.endsWith(acao))!.nome)!.executar({}, { sinal: new AbortController().signal } as never)).texto;
  const aberto = async (id: string) => { await espera(() => ['aberto', 'erro'].includes(c.estado()[id]!.situacao)); return c.estado()[id]!; };
  return { c, deposito, cofre, usar, aberto };
}
const pastas = () => (existsSync(join(pasta, 'extensoes')) ? readdirSync(join(pasta, 'extensoes')) : []);

describe('instalar uma extensão', () => {
  it('nada roda antes do segundo clique; depois, abre com o Node do próprio aplicativo', async () => {
    const { c, usar, aberto, cofre } = montar();
    const x = await c.abrirArquivo(pacote());
    expect(x).toMatchObject({ nome: 'Notas', versao: '1.0.0', autor: 'Fulana', acoes: ['Soma dois números'] });
    expect(x.campos.find((k) => k.id === 'pastas')!.padrao).toEqual([`${homedir()}/Documents`]);
    expect([pastas(), c.estado()]).toEqual([[], {}]);
    await expect(c.instalar(x.id, {})).rejects.toThrow('Falta preencher');
    const id = await c.instalar(x.id, { chave: ['segredo-da-fulana'], limite: ['5'] });
    const e = await aberto(id);
    expect(e).toMatchObject({ situacao: 'aberto', campos: [], extensao: { versao: '1.0.0', valores: { limite: ['5'], detalhado: ['false'] }, guardados: ['chave'] } });
    expect(JSON.stringify(e)).not.toContain('segredo-da-fulana');
    const ambiente = JSON.parse(await usar(id, 'ambiente')) as Record<string, string>;
    expect(ambiente).toMatchObject({ CHAVE_DELA: 'segredo-da-fulana', ELECTRON_RUN_AS_NODE: '1' });
    expect(ambiente).not.toHaveProperty('SEM_VALOR');
    // O mesmo arquivo não instala duas vezes sem a pessoa escolher de novo.
    await expect(c.instalar(x.id, { chave: ['a'] })).rejects.toThrow('de novo');
    expect(cofre.obter(`conector:${id}`, '')).toContain('segredo-da-fulana');
  });

  it('uma versão nova fica no lugar da antiga, com o que já estava preenchido', async () => {
    const { c, aberto, deposito, usar } = montar();
    const id = await c.instalar((await c.abrirArquivo(pacote())).id, { chave: ['k1-comprida'], limite: ['5'] });
    await aberto(id);
    deposito.mudar((d) => { d.config.niveis[`mcp_${id}_somar`] = 'livre'; });
    const antiga = pastas();
    const x = await c.abrirArquivo(pacote({ ...NODE, version: '2.0.0' }));
    expect(x.atual).toEqual({ versao: '1.0.0', valores: { limite: ['5'], detalhado: ['false'] }, guardados: ['chave'] });
    expect(await c.instalar(x.id, { limite: ['6'] })).toBe(id);
    await aberto(id);
    expect(deposito.ler().config.conectores).toEqual([expect.objectContaining({ id, nome: 'Notas', resumo: 'Extensão 2.0.0, de Fulana', ligado: true })]);
    expect(JSON.parse(await usar(id, 'ambiente'))).toMatchObject({ CHAVE_DELA: 'k1-comprida' });
    expect(deposito.ler().config.niveis[`mcp_${id}_somar`]).toBe('livre');
    await espera(() => pastas().length === 1 && pastas()[0] !== antiga[0]);
  }, 30_000);

  it('mudar os campos abre de novo com o valor novo, e apagar leva os arquivos e o segredo', async () => {
    const { c, aberto, usar, cofre } = montar();
    const id = await c.instalar((await c.abrirArquivo(pacote())).id, { chave: ['k1'] });
    await aberto(id);
    await c.configurar(id, { apelido: ['Vi'] });
    await aberto(id);
    expect(JSON.parse(await usar(id, 'ambiente'))).toMatchObject({ CHAVE_DELA: 'k1', SEM_VALOR: 'Vi' });
    // O caminho de trocar chave dos outros conectores não vale aqui: ele guardaria o comando já pronto.
    await c.valores(id, { CHAVE_DELA: 'outra' });
    expect(cofre.obter(`conector:${id}`, '')).toContain('"extensao"');
    await c.apagar(id);
    expect(cofre.obter(`conector:${id}`, '') ?? '').toBe('');
    await espera(() => pastas().length === 0);
  }, 30_000);

  it('um arquivo estragado ou que tenta sair da pasta não deixa nada para trás', async () => {
    const { c, deposito } = montar();
    await expect(c.abrirArquivo(new Uint8Array([1, 2, 3]))).rejects.toThrow('não é uma extensão');
    await expect(c.abrirArquivo(fazerZip([['outro.json', '{}']]))).rejects.toThrow('não é uma extensão');
    await expect(c.instalar((await c.abrirArquivo(pacote(NODE, [['../fora.txt', 'x']]))).id, { chave: ['k'] })).rejects.toThrow('não é seguro');
    const zip = pacote(NODE, [['dado.bin', new Uint8Array(400).map((_, i) => i * 7)]]);
    zip[pecas(zip).at(-1)!.crua.byteOffset + 9]! ^= 255;
    await expect(c.instalar((await c.abrirArquivo(zip)).id, { chave: ['k'] })).rejects.toThrow('estragado');
    expect([deposito.ler().config.conectores, pastas(), existsSync(join(pasta, 'fora.txt'))]).toEqual([[], [], false]);
    const x = await c.abrirArquivo(pacote());
    c.desistir();
    await expect(c.instalar(x.id, { chave: ['k'] })).rejects.toThrow('de novo');
  });

  it('ao abrir, varre só o que sobrou de uma instalação que não terminou', async () => {
    const deposito = new Deposito();
    const um = montar(deposito);
    const id = await um.c.instalar((await um.c.abrirArquivo(pacote())).id, { chave: ['k'] });
    await um.aberto(id);
    um.c.fechar();
    const [boa] = pastas();
    mkdirSync(join(pasta, 'extensoes', 'sobra-12345678')); writeFileSync(join(pasta, 'extensoes', 'sobra-12345678', 'a'), 'x');
    const dois = montar(deposito);
    await dois.cofre.abrir();
    dois.c.abrir();
    await espera(() => pastas().length === 1);
    expect(pastas()).toEqual([boa]);
    expect(await dois.usar(id, 'ambiente')).toContain('"CHAVE_DELA":"k"');
  }, 30_000);
});

describe('como o programa abre', () => {
  it('sem Node no PC, vale o do aplicativo; com ele, o de fora da extensão continua sendo o da pessoa', () => {
    expect(comoAbrir('node', ['a.js'], '')).toEqual({ programa: process.execPath, args: ['a.js'], comoNode: true });
    expect(comoAbrir('node', ['a.js'], join(process.execPath, '..'), true)).toEqual({ programa: process.execPath, args: ['a.js'], comoNode: true });
    expect(comoAbrir('node', ['a.js'], join(process.execPath, '..'))).not.toHaveProperty('comoNode');
    expect(() => comoAbrir('npx', ['a'], '')).toThrow('Node.js');
    expect(() => comoAbrir(`server${sep}x`, [], '', true)).toThrow('Não achei o programa');
  });
});

describe('pela tela', () => {
  it('o arquivo só entra com o token, e o erro volta em português', async () => {
    const web = join(pasta, 'web'); mkdirSync(web); writeFileSync(join(web, 'index.html'), '<p>oi');
    const app = new Aplicativo({ deposito: new DepositoEmArquivo(join(pasta, 'dados.json')), cofre: new Cofre(join(pasta, 'chaves')), token: 't'.repeat(40), pastaWeb: web, pastaDados: pasta, versao: '9', pastasPlugins: [] });
    const porta = await app.iniciar(0);
    fechar.push(() => app.fechar());
    const pedir = async (caminho: string, corpo: BodyInit, token = 't'.repeat(40)) => { const r = await fetch(`http://127.0.0.1:${porta}${caminho}`, { method: 'POST', body: corpo, headers: { authorization: `Bearer ${token}`, origin: `http://127.0.0.1:${porta}` } }); return { status: r.status, ...(await r.json() as Record<string, unknown>) } as Record<string, unknown>; };
    expect(await pedir('/api/extensao', pacote() as BodyInit, 'x')).toMatchObject({ status: 401 });
    expect(await pedir('/api/extensao', 'oi')).toEqual({ status: 400, erro: 'Este arquivo não é uma extensão. Elas terminam em .mcpb ou .dxt.' });
    const x = await pedir('/api/extensao', pacote() as BodyInit);
    expect(x).toMatchObject({ status: 200, nome: 'Notas' });
    expect(await pedir('/api/extensao/instalar', JSON.stringify({ id: x.id, valores: {} }))).toEqual({ status: 400, erro: 'Falta preencher "Chave".' });
    expect(await pedir('/api/extensao/instalar', JSON.stringify({ id: x.id, valores: { chave: ['k'] } }))).toEqual({ status: 200, conector: 'notas' });
  }, 30_000);
});
