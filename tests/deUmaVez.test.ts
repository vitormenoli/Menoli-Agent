import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor, PedidoConfirmacao } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { lerDeUmaVez, mudarDeUmaVez, rodarDeUmaVez } from '../servidor/deUmaVez';

describe('que pasta dá para liberar', () => {
  let casa: string;
  beforeEach(() => { casa = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-ler-'))); for (const p of ['Documentos/site/src', 'Documentos/site-novo']) mkdirSync(join(casa, p), { recursive: true }); for (const f of ['Documentos/nota.txt', 'Documentos/site/a.ts', 'Documentos/site/src/b.ts', 'Documentos/site-novo/c.ts']) writeFileSync(join(casa, f), 'x'); });
  afterEach(() => rmSync(casa, { recursive: true, force: true }));
  const de = (alvo: string, trabalho?: string) => lerDeUmaVez(join(casa, alvo), trabalho && join(casa, trabalho), casa);
  const pasta = async (...a: Parameters<typeof de>) => (await de(...a)).oferta?.chave.replace('ler|', '') ?? null;

  it('a do arquivo, ou a do projeto quando ele está dentro', async () => {
    expect(await pasta('Documentos/site/src/b.ts')).toBe(join(casa, 'Documentos/site/src'));
    expect(await pasta('Documentos/site/src/b.ts', 'Documentos/site')).toBe(join(casa, 'Documentos/site'));
    expect(await pasta('Documentos/site-novo/c.ts', 'Documentos/site')).toBe(join(casa, 'Documentos/site-novo'));
    expect(await pasta('Documentos/site')).toBe(join(casa, 'Documentos/site'));
  });
  it('nunca a pasta inteira da pessoa, Documentos ou o disco', async () => {
    expect(await pasta('Documentos/nota.txt')).toBeNull();
    expect(await pasta('Documentos/nota.txt', 'Documentos')).toBeNull();
    expect(await pasta('Documentos')).toBeNull();
    expect((await lerDeUmaVez(casa, undefined, casa)).oferta).toBeNull();
    expect((await lerDeUmaVez(parse(casa).root, undefined, casa)).oferta).toBeNull();
  });
  it('uma pasta de nome parecido não entra junto', async () => {
    const site = join(casa, 'Documentos/site');
    expect((await de('Documentos/site/src/b.ts')).cabe(`ler|${site}`)).toBe(true);
    expect((await de('Documentos/site-novo/c.ts')).cabe(`ler|${site}`)).toBe(false);
    expect((await de('Documentos/nota.txt')).cabe(`ler|${site}`)).toBe(false);
  });
  it('quem pode mudar também pode ler, e quem só lê não muda', async () => {
    const [site, alvo] = [join(casa, 'Documentos/site'), join(casa, 'Documentos/site/src/novo.ts')];
    const m = await mudarDeUmaVez(alvo, undefined, casa);
    const src = join(site, 'src');
    expect(m.oferta).toMatchObject({ chave: `mudar|${src}`, botao: 'Mudar o que precisar desta pasta' });
    expect([m.cabe(`mudar|${site}`), m.cabe(`ler|${site}`), (await lerDeUmaVez(alvo, site, casa)).cabe(`mudar|${site}`)]).toEqual([true, false, true]);
  });
  it('no projeto aberto, o código entra junto, e o que outros programas leem sozinhos não', async () => {
    const site = join(casa, 'Documentos/site');
    const no = (arquivo: string, trabalho: string | undefined = site) => mudarDeUmaVez(join(casa, arquivo), trabalho, casa);
    const js = await no('Documentos/site/src/novo.js');
    expect(js.oferta).toMatchObject({ chave: `codigo|${site}`, botao: 'Mudar o que precisar deste projeto', dica: expect.stringContaining('.js e .py') as string });
    expect([js.comAviso, js.cabe(`codigo|${site}`), js.cabe(`mudar|${site}`)]).toEqual([true, true, false]);
    const ts = await no('Documentos/site/src/novo.ts');
    expect([ts.comAviso, ts.cabe(`codigo|${site}`), ts.cabe(`mudar|${site}`)]).toEqual([undefined, true, true]);
    expect((await lerDeUmaVez(join(site, 'src/novo.js'), site, casa)).cabe(`codigo|${site}`)).toBe(true);
    // O aviso destes vale sempre: sem `comAviso`, o clique de antes não passa por cima dele.
    for (const a of ['deploy.bat', 'deploy.ps1', 'instala.sh', 'package.json', '.git/hooks/pre-commit.js', '.vscode/x.js']) expect((await no(`Documentos/site/${a}`)).comAviso, a).toBeUndefined();
    // Fora do projeto aberto, um .js continua perguntando.
    for (const x of [await no('Documentos/site-novo/c.js'), await mudarDeUmaVez(join(site, 'src/novo.js'), undefined, casa)]) expect([x.comAviso, x.cabe(`codigo|${site}`)]).toEqual([undefined, false]);
  });
  it('um projeto direto na pasta de usuário vale quando está aberto e tem cara de código', async () => {
    for (const p of ['loja', 'solta', 'Downloads', '.config']) mkdirSync(join(casa, p));
    for (const p of ['loja', 'Downloads', '.config']) writeFileSync(join(casa, p, 'package.json'), '{}');
    const oferta = async (p: string, trabalho: string | undefined = p) => (await de(`${p}/a.ts`, trabalho)).oferta !== null;
    expect([await oferta('loja'), await oferta('solta'), await oferta('Downloads'), await oferta('.config')]).toEqual([true, false, false, false]);
    expect((await de('loja/a.ts')).oferta).toBeNull();
  });
  it('um comando só vale igual, no mesmo terminal e na mesma pasta', () => {
    const r = (c = 'npm test', t = 'sh', p = '/site', pode = true) => rodarDeUmaVez(c, t, p, pode);
    const { chave } = r().oferta!;
    expect(r().cabe(chave)).toBe(true);
    for (const x of [r('npm test '), r('npm test && rm -r x'), r('npm test', 'bash'), r('npm test', 'sh', '/outra'), r('npm test', 'sh', '/site', false)]) expect(x.cabe(chave)).toBe(false);
    expect(r('npm test', 'sh', '/site', false).oferta).toBeNull();
  });
});

describe('no pedido', () => {
  const leu = vi.fn();
  let deposito: Deposito; let cartoes: PedidoConfirmacao[]; let roda: (n: number) => Passo; let n: number; let assistente: Assistente; let responde: (p: PedidoConfirmacao) => [boolean, boolean];
  const ler = (...quais: string[]) => (k: number): Passo => (k <= quais.length ? { texto: '', chamadas: [{ id: `c${k}`, nome: 'ler_arquivo', args: { caminho: quais[k - 1]! } }] } : { texto: 'Li.', chamadas: [] });
  const montar = (extra = {}) => {
    const f: Ferramenta = { nome: 'ler_arquivo', titulo: 'Ler arquivo', descricao: '', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, parametros: esquema({ caminho: { type: 'string', description: '' } }, ['caminho']),
      deUmaVez: async (a) => { const c = String(a.caminho); return { oferta: c.startsWith('/site/') ? { chave: '/site', botao: 'Ler o que precisar desta pasta', dica: 'Vale para /site, até o fim.' } : null, cabe: (p) => c.startsWith(`${p}/`) }; }, executar: (a) => { leu(a.caminho); return { texto: 'x', externo: true }; } };
    assistente = new Assistente({ deposito, registro: new Registro([f]), nomeProvedor: (id: string) => id, prazoConfirmacaoMs: 500,
      emitir: (m: DoServidor) => { if (m.tipo === 'confirmacao') { cartoes.push(m.pedido); queueMicrotask(() => assistente.confirmar(m.pedido.id, ...responde(m.pedido))); } },
      provedor: () => ({ passo: async (p: PedidoPasso) => { const r = roda(++n); if (r.texto) p.aoTexto(r.texto); return r; } }) as never, ...extra } as never);
  };
  const pedir = async (t: string, r: (k: number) => Passo) => { n = 0; roda = r; await assistente.falar(t, t); };
  beforeEach(() => { leu.mockClear(); cartoes = []; deposito = new Deposito(); deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama' }); }); responde = () => [true, true]; montar(); });

  it('um clique vale para o resto da pasta, até a conversa acabar', async () => {
    await pedir('lê o site', ler('/site/a.ts', '/site/b.ts', '/site/c/d.ts'));
    expect(cartoes).toHaveLength(1); expect(cartoes[0]!.sempre).toMatchObject({ botao: 'Ler o que precisar desta pasta' }); expect(cartoes[0]!.sempre!.dica).toContain('/site,');
    await pedir('lê mais um', ler('/site/e.ts')); expect(cartoes).toHaveLength(1); expect(leu).toHaveBeenCalledTimes(4);
    assistente.novaConversa(); await pedir('lê de novo', ler('/site/a.ts')); expect(cartoes).toHaveLength(2);
  });
  it('outra pasta pergunta, e a grande demais nem oferece', async () => {
    await pedir('lê', ler('/site/a.ts', '/outra/b.ts')); expect(cartoes).toHaveLength(2); expect(cartoes[1]!.sempre).toBeUndefined();
    // Um sim com "sempre" em um cartão que não ofereceu vale só para ele.
    await pedir('lê a outra', ler('/outra/c.ts')); expect(cartoes).toHaveLength(3);
  });
  it('o sim comum vale uma vez, e o não não libera nada', async () => {
    responde = () => [true, false]; await pedir('lê', ler('/site/a.ts', '/site/b.ts')); expect(cartoes).toHaveLength(2);
    responde = () => [false, true]; await pedir('lê c', ler('/site/c.ts', '/site/d.ts')); expect(cartoes).toHaveLength(4); expect(leu).toHaveBeenCalledTimes(2);
  });
  it('trocou de IA, pergunta de novo: o cartão dizia para quem ia', async () => {
    await pedir('lê', ler('/site/a.ts'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'gemini' }); });
    await pedir('lê b', ler('/site/b.ts')); expect(cartoes).toHaveLength(2);
  });
  it('o comando repetido não pergunta, e o parecido, o grave e o recusado perguntam', async () => {
    const f: Ferramenta = { nome: 'rodar_comando', titulo: 'Rodar', descricao: '', grupo: 'terminal', nivel: 'confirmar', nivelMinimo: 'confirmar', sai: true, parametros: esquema({ comando: { type: 'string', description: '' } }, ['comando']),
      exigeSempre: () => 'Um comando pode mudar qualquer coisa.', deUmaVez: async (a) => rodarDeUmaVez(String(a.comando), 'sh', '/site', !String(a.comando).startsWith('rm')), executar: (a) => { leu(a.comando); return { texto: 'x', externo: true }; } };
    montar({ registro: new Registro([f]) });
    const rodar = (...quais: string[]) => (k: number): Passo => (k <= quais.length ? { texto: '', chamadas: [{ id: `c${k}`, nome: 'rodar_comando', args: { comando: quais[k - 1]! } }] } : { texto: 'Rodei.', chamadas: [] });
    await pedir('testa', rodar('npm test', 'npm test')); expect(cartoes).toHaveLength(1); expect(cartoes[0]).toMatchObject({ motivo: expect.stringContaining('qualquer coisa') as string, sempre: { botao: 'Não perguntar mais por este comando' } });
    await pedir('testa de novo', rodar('npm test')); expect(cartoes).toHaveLength(1); expect(leu).toHaveBeenCalledTimes(3);
    await pedir('outro', rodar('npm test -- --watch')); expect(cartoes).toHaveLength(2);
    await pedir('apaga', rodar('rm x', 'rm x')); expect(cartoes).toHaveLength(4); expect(cartoes[3]!.sempre).toBeUndefined();
    assistente.novaConversa(); await pedir('testa', rodar('npm test')); expect(cartoes).toHaveLength(5);
    // "Permitir tudo" ainda pergunta em cada comando, então a oferta também vale lá.
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { autonomo: 'tudo' }); });
    await pedir('compila', rodar('npm run build', 'npm run build')); expect(cartoes).toHaveLength(6); expect(cartoes[5]!.sempre).toBeDefined();
  });
  it('um motivo próprio para perguntar continua valendo na pasta liberada', async () => {
    const f: Ferramenta = { nome: 'editar_arquivo', titulo: 'Editar', descricao: '', grupo: 'arquivos', nivel: 'confirmar', parametros: esquema({ caminho: { type: 'string', description: '' } }, ['caminho']),
      exige: (a) => (String(a.caminho).endsWith('.bat') ? 'Esse tipo de arquivo roda quando é aberto.' : null), deUmaVez: async () => ({ oferta: { chave: 'mudar|/site', botao: 'Mudar', dica: '' }, cabe: (c) => c === 'mudar|/site' }), executar: (a) => { leu(a.caminho); return { texto: 'x', externo: true }; } };
    montar({ registro: new Registro([f]) });
    const mudar = (...quais: string[]) => (k: number): Passo => (k <= quais.length ? { texto: '', chamadas: [{ id: `c${k}`, nome: 'editar_arquivo', args: { caminho: quais[k - 1]! } }] } : { texto: 'Mudei.', chamadas: [] });
    await pedir('muda', mudar('a.ts', 'b.ts', 'c.bat', 'd.ts')); expect(cartoes.map((c) => Boolean(c.sempre))).toEqual([true, false]); expect(leu).toHaveBeenCalledTimes(4);
  });
  it('de longe, pelo celular, não oferece', async () => {
    montar({ remoto: { instrucao: () => '', ajuda: '' } }); await pedir('lê', ler('/site/a.ts', '/site/b.ts'));
    expect(cartoes).toHaveLength(2); expect(cartoes.some((c) => c.sempre)).toBe(false);
  });
});
