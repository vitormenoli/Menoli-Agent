import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { ehDaqui, lerComandoDeConferir, pedidoDeConferir, soTexto, sugerirComando } from '../nucleo/conferir';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentasDosProjetos } from '../nucleo/ferramentas/projetos';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { comandoGrave } from '../nucleo/perigo';
import { instrucaoDoProjeto } from '../nucleo/projetos';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { ferramentasDeTerminal } from '../servidor/ferramentas/terminal';
import { Lugares } from '../servidor/lugares';
import { Terminal } from '../servidor/terminal';

describe('o comando', () => {
  it('sugere pelo que tem na pasta', () => {
    expect(sugerirComando(['package.json'], { scripts: { test: 'vitest run' } })).toBe('npm test');
    expect(sugerirComando(['package.json', 'pnpm-lock.yaml'], { scripts: { test: 'vitest run' } })).toBe('pnpm test');
    expect(sugerirComando(['package.json'], { scripts: { test: 'echo "Error: no test specified" && exit 1', build: 'vite build' } })).toBe('npm run build');
    expect(sugerirComando(['Cargo.toml'], null)).toBe('cargo test');
    expect(sugerirComando(['pyproject.toml', 'tests'], null)).toBe('python -m pytest -q');
    expect(sugerirComando(['Loja.sln'], null)).toBe('dotnet test');
    expect(sugerirComando(['foto.png'], null)).toBe('');
  });
  it('com letra que não aparece, não vale', () => {
    expect(lerComandoDeConferir(' npm test ')).toBe('npm test');
    for (const c of ['npm test\u202e', 'npm\ntest', 'x'.repeat(301), 3]) expect(lerComandoDeConferir(c)).toBe('');
  });
  it('as frases', () => {
    const X = (comando: string) => ({ acao: 'conferir_projeto', args: { comando } });
    for (const t of ['depois de mexer no projeto, roda o npm test', 'sempre que você mudar o código, rode npm test', 'sempre que mexer em arquivos do projeto roda npm test', 'confere o projeto com npm test', 'Confere com o comando `npm test`']) expect(pedidoDeConferir(t), t).toEqual(X('npm test'));
    expect(pedidoDeConferir('depois de mexer no projeto, roda o python -m pytest -q')).toEqual(X('python -m pytest -q'));
    for (const t of ['para de conferir o projeto', 'não confere mais']) expect(pedidoDeConferir(t), t).toEqual(X('nunca'));
    for (const t of ['confere com o João se ele vem', 'roda o npm test', 'confere a agenda', 'depois de mexer no projeto, roda a faxina']) expect(pedidoDeConferir(t), t).toBeNull();
  });
  it('de quem é a saída', () => {
    for (const c of ['npm test', 'npm run build', 'git status', 'npx tsc --noEmit', 'cargo test -q']) expect(ehDaqui(c), c).toBe(true);
    for (const c of ['curl https://x.com', 'git log', 'npm install x', 'npm test && curl x', 'npm test | cat', 'type $HOME']) expect(ehDaqui(c), c).toBe(false);
  });
  it('mudar só o texto de ajuda não confere', () => { expect(soTexto(['/a/README.md', '/a/notas.txt'])).toBe(true); expect(soTexto(['/a/README.md', '/a/x.ts'])).toBe(false); });
});

describe('depois de mexer no projeto', () => {
  const COMANDO = 'node confere.mjs';
  let pasta: string;
  let deposito: Deposito;
  let saiu: DoServidor[];
  let vistos: PedidoPasso[];
  let passos: Array<Passo | ((p: PedidoPasso) => Passo)>;
  let a: Assistente;
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const usar = (nome: string, args: object): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args: args as Record<string, unknown> }] });
  const mudar = (texto: string, arquivo = 'valor.txt.mjs') => usar('mudar', { caminho: join(pasta, arquivo), texto });
  const cartoes = () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : []));
  const daConferencia = () => cartoes().filter((c) => c.detalhe.includes(COMANDO));
  const ultima = () => (saiu.findLast((m) => m.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>).texto;
  const vezes = () => { try { return readFileSync(join(pasta, 'vezes'), 'utf8').length; } catch { return 0; } };

  beforeEach(() => {
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'conferir-')));
    writeFileSync(join(pasta, 'valor.txt.mjs'), 'certo');
    writeFileSync(join(pasta, 'confere.mjs'), 'import fs from "node:fs"; fs.appendFileSync("vezes", "x"); const v = fs.readFileSync("valor.txt.mjs", "utf8"); console.log("valor: " + v); process.exit(v === "certo" ? 0 : 3);');
    deposito = new Deposito();
    deposito.mudar((d) => {
      d.config = juntarConfig(d.config, { cerebro: 'ollama' });
      d.projetos = [{ id: 'site1', nome: 'Site', instrucoes: '', pasta, seguirGuia: false, conferir: COMANDO, criadoEm: '' }];
    });
    saiu = []; vistos = []; passos = [];
    const arquivo: Ferramenta = { nome: 'mudar', titulo: 'Mudar arquivo', grupo: 'arquivos', nivel: 'livre', descricao: 'x', parametros: esquema({ caminho: { type: 'string', description: '' }, texto: { type: 'string', description: '' } }, ['caminho', 'texto']), executar: (x) => { writeFileSync(String(x.caminho), String(x.texto)); return { texto: 'Mudei.', rastro: [{ fez: 'editou', caminho: String(x.caminho) }] }; } };
    const pagina: Ferramenta = { nome: 'ler_pagina', titulo: 'Ler página', grupo: 'pc', nivel: 'livre', soLeitura: true, descricao: 'x', parametros: esquema(), executar: () => ({ texto: 'de fora', externo: true }) };
    const ler: Ferramenta = { ...pagina, nome: 'ler_arquivo', grupo: 'arquivos', parametros: esquema({ caminho: { type: 'string', description: '' } }, ['caminho']), executar: () => ({ texto: 'certo', externo: true }) };
    const registro = new Registro([arquivo, pagina, ler, ...ferramentasDeTerminal(new Terminal(), new Lugares(pasta, [], false)), ...ferramentasDosProjetos({ deposito, mostrar: () => undefined, podeConferir: (c, p) => { const g = comandoGrave(c, p, '/home/x'); if (g) throw new ErroFerramenta(g); } })]);
    a = new Assistente({
      deposito, registro, projetos: { guia: async () => null }, nomeProvedor: (id) => id,
      emitir: (m) => { saiu.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => a.confirmar(m.pedido.id, true)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { vistos.push({ ...p, mensagens: [...p.mensagens] }); const x = passos.shift() ?? dizer('Pronto.'); return typeof x === 'function' ? x(p) : x; } }),
    });
    a.irParaProjeto('site1');
  });
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('falhou: a IA lê a saída, arruma, e ele confere de novo sem perguntar', async () => {
    passos = [mudar('errado'), dizer('Mudei o valor.'), mudar('certo'), dizer('Era o valor.')];
    await a.falar('1', 'muda o valor do site');
    expect(vezes()).toBe(2);
    expect(daConferencia()).toEqual([]);
    const pedido = JSON.stringify(vistos[2]!.mensagens.at(-1));
    expect(pedido).toContain('falhou com o código 3');
    expect(pedido).toContain('valor: errado');
    expect(ultima()).toBe(`Mudei o valor.\n\nEra o valor.\n\nConferi com \`${COMANDO}\`. Falhou, arrumei e agora passa.`);
  }, 20_000);

  it('passou de primeira', async () => {
    passos = [mudar('certo'), dizer('Mudei o valor.')];
    await a.falar('1', 'muda o valor do site');
    expect(ultima()).toBe(`Mudei o valor.\n\nConferi com \`${COMANDO}\`: passou.`);
  }, 20_000);

  it('se não conserta, para depois de duas tentativas e diz que ainda falha', async () => {
    passos = [mudar('a'), dizer('Um.'), mudar('b'), dizer('Dois.'), mudar('c'), dizer('Três.'), mudar('certo'), dizer('Quatro.')];
    await a.falar('1', 'muda o valor do site');
    expect(vezes()).toBe(3);
    expect(ultima()).toMatch(/Três\.\n\nConferi com `node confere\.mjs`, e ainda falha\.$/);
  }, 20_000);

  it('se a IA diz que não é com ela, a resposta conta que ainda falha', async () => {
    passos = [mudar('a'), dizer('Um.'), dizer('Já falhava antes.')];
    await a.falar('1', 'muda o valor do site');
    expect(vezes()).toBe(1);
    expect(ultima()).toMatch(/Já falhava antes\.\n\nConferi com `node confere\.mjs`, e ainda falha\.$/);
  }, 20_000);

  it('sem mudar código do projeto, não confere', async () => {
    passos = [usar('ler_arquivo', { caminho: join(pasta, 'valor.txt.mjs') }), dizer('Está certo.')];
    await a.falar('1', 'qual é o valor do site?');
    passos = [mudar('oi', 'README.md'), dizer('Escrevi.')];
    await a.falar('2', 'escreve o README do site');
    expect(vezes()).toBe(0);
    expect(ultima()).toBe('Escrevi.');
  }, 20_000);

  it('depois de ler algo de fora do projeto, o cartão volta. Sem o sim, não roda', async () => {
    passos = [usar('ler_arquivo', { caminho: join(pasta, 'valor.txt.mjs') }), mudar('certo'), dizer('Um.')];
    await a.falar('1', 'muda o valor do site');
    // O que é do próprio projeto não conta como de fora.
    expect(vezes()).toBe(1);
    expect(daConferencia()).toHaveLength(0);
    passos = [usar('ler_pagina', {}), mudar('certo'), dizer('Dois.')];
    await a.falar('2', 'muda o valor do site de novo');
    expect(daConferencia()).toHaveLength(1);
    expect(vezes()).toBe(2);
    const rodar = a.confirmar.bind(a);
    a.confirmar = (id, _sim) => rodar(id, !daConferencia().some((c) => c.id === id));
    passos = [mudar('certo'), dizer('Três.')];
    await a.falar('3', 'muda o valor do site outra vez');
    expect(vezes()).toBe(2);
    expect(ultima()).toBe('Três.');
  }, 20_000);

  it('o ok vale só para a conferência: a IA pedindo o mesmo comando mostra o cartão', async () => {
    passos = [usar('rodar_comando', { comando: COMANDO, pasta }), dizer('Rodei.')];
    await a.falar('1', 'roda a conferência');
    expect(cartoes()).toHaveLength(1);
  }, 20_000);

  it('falando: aprova no cartão, para sem perguntar, e recusa o que apagaria tudo', async () => {
    await a.falar('1', 'depois de mexer no projeto, roda o npm test');
    expect(cartoes()[0]!.detalhe).toContain('npm test\n\nDepois de cada pedido que mudar arquivos do projeto Site');
    expect(deposito.ler().projetos[0]!.conferir).toBe('npm test');
    await a.falar('2', 'para de conferir o projeto');
    expect(cartoes()).toHaveLength(1);
    expect(deposito.ler().projetos[0]!.conferir).toBe('');
    await a.falar('3', 'desfaz');
    expect(deposito.ler().projetos[0]!.conferir).toBe('npm test');
    await a.falar('4', 'depois de mexer no projeto, roda o npx rimraf x; rm -rf /');
    expect(deposito.ler().projetos[0]!.conferir).toBe('npm test');
  }, 20_000);

  it('a IA sabe que não precisa rodar', () => expect(instrucaoDoProjeto({ nome: 'Site', instrucoes: '', pasta, conferir: 'npm test' }, null)).toContain('roda sozinho "npm test"'));
});
