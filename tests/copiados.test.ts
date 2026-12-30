import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Copiados, falouDoCopiado, interpretarCopiados, MAX_COPIADO, pareceSegredo } from '../nucleo/copiados';
import { ferramentasDeCopiados } from '../nucleo/ferramentas/copiados';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { VigiaDeCopia } from '../servidor/copiados';

const agora = new Date('2026-12-30T12:00:00Z');
// Montadas em pedaços, para nenhuma ferramenta confundir este arquivo com um vazamento.
const falsa = (...p: string[]) => p.join('');

describe('o que parece segredo', () => {
  it.each([
    falsa('sk', '-proj-', 'abcDEF1234567890abcd'), falsa('AI', 'za', 'SyA1234567890abcdefghijk'), falsa('gh', 'p_', 'abcdefghijklmnop1234'),
    'senha: gatinho', 'Minha senha é: Gatinho', 'password=abc', 'DB_PASSWORD=abc', 'token: abc', 'Tr0ub4dor&3', 'Abc123!x', '123456', '482 913', 'G-482913', '482-913', 'AB12CD',
    'Seu código de verificação é 482913. Não passe para ninguém.', '4111 1111 1111 1111', 'cartão 4111111111111111 validade 12/30', 'postgres://eu:segredo@servidor/banco',
    'https://site.com/entrar?token=abc123', 'ABCD-EFGH-1234', 'casa pato lua mesa rio sol flor gato pedra vento chuva folha', 'a3f5c9d8e7b6a5f4c3d2e1f0a9b8c7d6',
  ])('"%s" fica de fora', (t) => expect(pareceSegredo(t)).toBe(true));
  it.each([
    'Oi, tudo bem?', 'Reunião às 15:30 no dia 12/01/2027', 'O vídeo passou de 12.500 visualizações', 'https://www.youtube.com/watch?v=7GpdDoyLETY', 'pessoa@exemplo.com', 'C:\\Projetos\\site2\\index.html',
    'const total = itens.reduce((a, b) => a + b, 0);', 'Como criar uma senha forte', 'npm install', 'Menoli', 'R$ 1.500,00', 'O código do projeto mudou bastante em 2026/12',
  ])('"%s" pode', (t) => expect(pareceSegredo(t)).toBe(false));
});

describe('a lista', () => {
  it('guarda 30, sem repetir, e limpa', () => {
    const c = new Copiados();
    for (let i = 0; i < 40; i++) c.guardar(`texto comum ${'a'.repeat(i + 1)}`, agora);
    expect(c.quantos).toBe(30);
    c.guardar(c.pegar(3)!.texto, agora);
    expect(c.quantos).toBe(30);
    expect(c.guardar('x '.repeat(MAX_COPIADO), agora)).toBe(false);
    expect(c.guardar('  ', agora)).toBe(false);
    expect(c.guardar('senha: x', agora)).toBe(false);
    expect(c.limpar()).toBe(30);
    expect(c.resumo()).toEqual([]);
  });
});

it.each([
  ['o que eu copiei', 'ver_copiados'], ['mostra o histórico do copiar', 'ver_copiados'], ['limpa o que eu copiei', 'limpar_copiados'], ['Apaga tudo que eu copiei', 'limpar_copiados'], ['copia o 2 de novo', 'copiar_de_novo'],
])('"%s"', (t, acao) => expect(interpretar(t, agora)).toMatchObject({ acao }));
it('ligar por voz vira ajuste', () => {
  expect(interpretarCopiados('liga o histórico do copiar')).toEqual({ acao: 'ajustar', args: { opcao: 'historico_do_copiar', valor: 'sim' } });
  expect(interpretarCopiados('para de guardar o que eu copio')).toMatchObject({ args: { valor: 'não' } });
  expect(configPadrao().guardarCopiados).toBe(false);
  expect(interpretarCopiados('resume o que eu copiei')).toBeNull();
  expect(falouDoCopiado('resume o que eu copiei')).toBe(true);
  expect(falouDoCopiado('que horas são')).toBe(false);
});

it('texto grande e estranho não trava o programa', () => {
  const antes = performance.now();
  for (const t of [`senha${' '.repeat(49_000)}x`, 'token '.repeat(8000), '1 '.repeat(24_000), 'a://b:'.repeat(8000)]) pareceSegredo(t);
  expect(performance.now() - antes).toBeLessThan(2000);
});

describe('ferramentas', () => {
  const montar = (ligado = true) => {
    const copiados = new Copiados();
    copiados.guardar('primeiro texto comum', agora);
    copiados.guardar('segundo texto comum', agora);
    const copiou: string[] = [];
    let mostrou = 0;
    const fs = ferramentasDeCopiados({ copiados, existe: true, mostrar: () => { mostrou++; }, copiar: async (t) => { copiou.push(t); } });
    const usar = async (nome: string, args = {}, pedido = 'resume o que eu copiei', origem = 'ia') => fs.find((f) => f.nome === nome)!.executar(args, {
      deposito: { ler: () => ({ config: juntarConfig(configPadrao(), { guardarCopiados: ligado }) }) }, agora: () => agora, sinal: new AbortController().signal, origem, pedido, conversa: 1,
    } as unknown as Contexto);
    return { usar, copiou, copiados, mostrou: () => mostrou };
  };
  it('a lista só aparece na tela', async () => {
    const m = montar();
    expect(JSON.stringify(await m.usar('ver_copiados'))).not.toContain('comum');
    expect(m.mostrou()).toBe(1);
  });
  it('a IA pega um item, como conteúdo de fora, e só quando pediram', async () => {
    const m = montar();
    await expect(m.usar('pegar_copiado', {}, 'que horas são')).rejects.toThrow('não pediu');
    const r = await m.usar('pegar_copiado');
    expect(r).toMatchObject({ externo: true, texto: 'segundo texto comum' });
    expect(r.resumo).not.toContain('comum');
    await expect(m.usar('pegar_copiado', { numero: 2 })).rejects.toThrow('um item por pedido');
    await expect(m.usar('pegar_copiado', { numero: 2 }, 'agora resume o segundo que eu copiei')).resolves.toMatchObject({ texto: 'primeiro texto comum' });
  });
  it('copia de novo, limpa e, desligado, não entrega nada', async () => {
    const m = montar();
    await m.usar('copiar_de_novo', { numero: 2 });
    expect(m.copiou).toEqual(['primeiro texto comum']);
    await m.usar('limpar_copiados');
    await expect(m.usar('pegar_copiado')).rejects.toThrow('vazio');
    await expect(montar(false).usar('pegar_copiado')).rejects.toThrow('desligado');
  });
});

describe('vigia', () => {
  const montar = (sistema: NodeJS.Platform) => {
    const abertos: Array<EventEmitter & { stdout: PassThrough; morto: boolean }> = [];
    const ouviu: string[] = [];
    const v = new VigiaDeCopia((t) => ouviu.push(t), sistema, (() => {
      const p = Object.assign(new EventEmitter(), { stdout: new PassThrough(), morto: false, kill() { this.morto = true; return true; } });
      abertos.push(p);
      return p;
    }) as never);
    return { v, abertos, ouviu };
  };
  it('abre um processo só quando liga, entrega o texto e fecha ao desligar', async () => {
    const { v, abertos, ouviu } = montar('win32');
    v.ligar(false);
    expect(abertos).toHaveLength(0);
    v.ligar(true); v.ligar(true);
    expect(abertos).toHaveLength(1);
    abertos[0]!.stdout.write(`${Buffer.from('coração\nduas linhas').toString('base64')}\r\n`);
    await new Promise((ok) => setTimeout(ok, 20));
    expect(ouviu).toEqual(['coração\nduas linhas']);
    v.ligar(false);
    expect(abertos[0]!.morto).toBe(true);
    abertos[0]!.stdout.write(`${Buffer.from('depois').toString('base64')}\r\n`);
    await new Promise((ok) => setTimeout(ok, 20));
    expect(ouviu).toHaveLength(1);
  });
  it('fora do Windows não existe', () => { const { v, abertos } = montar('linux'); v.ligar(true); expect(v.existe).toBe(false); expect(abertos).toHaveLength(0); });
});
