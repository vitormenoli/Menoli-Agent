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
import { leituraDe } from '../servidor/leituras';

describe('que pasta dá para liberar', () => {
  let casa: string;
  beforeEach(() => { casa = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-ler-'))); for (const p of ['Documentos/site/src', 'Documentos/site-novo']) mkdirSync(join(casa, p), { recursive: true }); for (const f of ['Documentos/nota.txt', 'Documentos/site/a.ts', 'Documentos/site/src/b.ts', 'Documentos/site-novo/c.ts']) writeFileSync(join(casa, f), 'x'); });
  afterEach(() => rmSync(casa, { recursive: true, force: true }));
  const de = (alvo: string, trabalho?: string) => leituraDe(join(casa, alvo), trabalho && join(casa, trabalho), casa);

  it('a do arquivo, ou a do projeto quando ele está dentro', async () => {
    expect((await de('Documentos/site/src/b.ts')).pasta).toBe(join(casa, 'Documentos/site/src'));
    expect((await de('Documentos/site/src/b.ts', 'Documentos/site')).pasta).toBe(join(casa, 'Documentos/site'));
    expect((await de('Documentos/site-novo/c.ts', 'Documentos/site')).pasta).toBe(join(casa, 'Documentos/site-novo'));
    expect((await de('Documentos/site')).pasta).toBe(join(casa, 'Documentos/site'));
  });
  it('nunca a pasta inteira da pessoa, Documentos ou o disco', async () => {
    expect((await de('Documentos/nota.txt')).pasta).toBeNull();
    expect((await de('Documentos/nota.txt', 'Documentos')).pasta).toBeNull();
    expect((await de('Documentos')).pasta).toBeNull();
    expect((await leituraDe(casa, undefined, casa)).pasta).toBeNull();
    expect((await leituraDe(parse(casa).root, undefined, casa)).pasta).toBeNull();
  });
  it('uma pasta de nome parecido não entra junto', async () => {
    const site = join(casa, 'Documentos/site');
    expect((await de('Documentos/site/src/b.ts')).dentro(site)).toBe(true);
    expect((await de('Documentos/site-novo/c.ts')).dentro(site)).toBe(false);
    expect((await de('Documentos/nota.txt')).dentro(site)).toBe(false);
  });
});

describe('no pedido', () => {
  const leu = vi.fn();
  let deposito: Deposito; let cartoes: PedidoConfirmacao[]; let roda: (n: number) => Passo; let n: number; let assistente: Assistente; let responde: (p: PedidoConfirmacao) => [boolean, boolean];
  const ler = (...quais: string[]) => (k: number): Passo => (k <= quais.length ? { texto: '', chamadas: [{ id: `c${k}`, nome: 'ler_arquivo', args: { caminho: quais[k - 1]! } }] } : { texto: 'Li.', chamadas: [] });
  const montar = (extra = {}) => {
    const f: Ferramenta = { nome: 'ler_arquivo', titulo: 'Ler arquivo', descricao: '', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, parametros: esquema({ caminho: { type: 'string', description: '' } }, ['caminho']),
      leitura: async (a) => { const c = String(a.caminho); return { pasta: c.startsWith('/site/') ? '/site' : null, dentro: (p) => c.startsWith(`${p}/`) }; }, executar: (a) => { leu(a.caminho); return { texto: 'x', externo: true }; } };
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
  it('de longe, pelo celular, não oferece', async () => {
    montar({ remoto: { instrucao: () => '', ajuda: '' } }); await pedir('lê', ler('/site/a.ts', '/site/b.ts'));
    expect(cartoes).toHaveLength(2); expect(cartoes.some((c) => c.sempre)).toBe(false);
  });
});
