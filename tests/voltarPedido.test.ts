import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { comparar } from '../nucleo/diferenca';
import { ErroFerramenta, Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';

let mundo: string[];
let textos: Record<string, string>;
let emperra: string;
let deposito: Deposito;
let saidas: DoServidor[];
let passos: Passo[];
let vistos: PedidoPasso[];
let a: Assistente;

const nome = { type: 'string' as const, description: '' };
const pedir = (...criar: Array<string | { rodar: string }>): Passo => ({ texto: '', chamadas: criar.map((x, i) => (typeof x === 'string' ? { id: `c${i}`, nome: 'criar', args: { nome: x } } : { id: `c${i}`, nome: 'rodar', args: { nome: x.rodar } })) });
const escrever = (caminho: string, texto: string): Passo => ({ texto: '', chamadas: [{ id: 'e', nome: 'escrever', args: { nome: caminho, texto } }] });
const pronto: Passo = { texto: 'Pronto.', chamadas: [] };
const resposta = (): string => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>).texto;
const fazer = async (id: string, ...p: Passo[]): Promise<void> => { passos = [...p, pronto]; await a.falar(id, 'monta o site pra mim'); };

beforeEach(() => {
  mundo = []; textos = {}; emperra = ''; saidas = []; passos = []; vistos = [];
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'gemini' }); });
  a = new Assistente({
    deposito, agora: () => new Date(2026, 11, 31, 18, 0), nomeProvedor: (id) => id, emitir: (m) => saidas.push(m),
    registro: new Registro([
      { nome: 'criar', titulo: 'Criar arquivo', grupo: 'arquivos', nivel: 'livre', descricao: '', parametros: esquema({ nome }, ['nome']), executar: ({ nome: n }) => {
        mundo.push(String(n));
        return { texto: `Criei ${n}.`, resumo: String(n), desfazer: () => { if (emperra === n) throw new Error('O arquivo está aberto.'); mundo = mundo.filter((x) => x !== n); return `Tirei ${n}.`; } };
      } },
      {
        nome: 'escrever', titulo: 'Escrever', grupo: 'arquivos', nivel: 'livre', descricao: '', parametros: esquema({ nome, texto: nome }, ['nome', 'texto']),
        detalhe: ({ nome: n }) => `escrever em ${n}`,
        diferenca: async ({ nome: n, texto }) => { if (textos[String(n)] === undefined) throw new Error('não existe'); return comparar(String(n), textos[String(n)]!, String(texto)); },
        executar: ({ nome: n, texto }) => {
          const caminho = String(n), antes = textos[caminho] ?? null, depois = String(texto);
          textos[caminho] = depois;
          return { texto: 'Escrevi.', mudou: { caminho, ler: () => ({ antes, depois }) }, desfazer: () => { if (textos[caminho] !== depois) throw new ErroFerramenta('O arquivo mudou.'); if (antes === null) delete textos[caminho]; else textos[caminho] = antes; return `Voltei ${caminho}.`; } };
        },
      },
      { nome: 'rodar', titulo: 'Rodar comando', grupo: 'terminal', nivel: 'livre', descricao: '', parametros: esquema({ nome }, ['nome']), executar: () => ({ texto: 'Rodei.' }) },
    ]),
    provedor: async (id): Promise<Provedor> => ({ id, listarModelos: async () => [], passo: async (p) => { vistos.push(p); return passos.shift() ?? pronto; } }),
  });
});

describe('voltar um pedido inteiro', () => {
  it('desfaz tudo que o último pedido mudou, de trás para a frente, e deixa o anterior como está', async () => {
    await fazer('p1', pedir('antigo'));
    await fazer('p2', pedir('pasta', 'index'), pedir('estilo'));
    await a.falar('p3', 'desfaz tudo');
    expect(mundo).toEqual(['antigo']);
    expect(resposta()).toBe('Desfiz 3 ações. Tirei estilo. Tirei index. Tirei pasta.');
    // De novo, é a vez do pedido de antes.
    await a.falar('p4', 'desfaz tudo que você fez');
    expect(mundo).toEqual([]);
    await a.falar('p5', 'desfaz tudo');
    expect(resposta()).toBe('Não tenho nada para desfazer.');
  });
  it('"desfaz" continua valendo só para a última ação', async () => {
    await fazer('p1', pedir('um', 'dois'));
    await a.falar('p2', 'desfaz');
    expect(mundo).toEqual(['um']);
  });
  it('mostra o que o pedido mudou em cada texto, e volta só um arquivo', async () => {
    await fazer('p1', escrever('a.ts', 'um\ndois'), escrever('b.ts', 'x'));
    await fazer('p2', escrever('a.ts', 'um\ntrês'), escrever('b.ts', 'y'), escrever('a.ts', 'um\ntrês\nquatro'));
    expect(a.diferencas('p2')).toMatchObject([{ caminho: 'a.ts', mais: 2, menos: 1 }, { caminho: 'b.ts', mais: 1, menos: 1 }]);
    const [ultima] = deposito.ler().atividades;
    expect(ultima!.dif).toEqual({ caminho: 'a.ts', mais: 1, menos: 0 });
    expect(a.diferencas(ultima!.id)).toMatchObject([{ caminho: 'a.ts', mais: 1, menos: 0 }]);
    expect(a.diferencas('p1').map((d) => d.novo)).toEqual([true, true]);
    expect(await a.desfazer('p2', 'a.ts')).toBe('Desfiz 2 ações. Voltei a.ts. Voltei a.ts.');
    expect(textos).toEqual({ 'a.ts': 'um\ndois', 'b.ts': 'y' });
    expect(a.diferencas('p2')).toMatchObject([{ caminho: 'b.ts' }]);
    expect(await a.desfazer('p2', 'a.ts')).toBe('Não tenho nada para desfazer.');
    expect(await a.desfazer('p2')).toBe('Voltei b.ts.');
    expect(a.diferencas('p2')).toEqual([]);
    expect(a.diferencas('nenhum')).toEqual([]);
  });
  it('quando não dá para voltar, diz por quê e continua valendo', async () => {
    await fazer('p1', escrever('a.ts', 'um'));
    textos['a.ts'] = 'da pessoa';
    const [x] = deposito.ler().atividades;
    expect(await a.desfazer(x!.id)).toBe('O arquivo mudou.');
    expect(x).toMatchObject({ resultado: 'ok', podeDesfazer: true });
    expect(a.diferencas('p1')).toHaveLength(1);
    textos['a.ts'] = 'um';
    expect(await a.desfazer(x!.id)).toBe('Voltei a.ts.');
    expect(textos).toEqual({});
  });
  it('o cartão leva a diferença, e sem ela segue com o texto de sempre', async () => {
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { niveis: { escrever: 'confirmar' } }); });
    const cartao = () => saidas.filter((s) => s.tipo === 'confirmacao').map((s) => (s as Extract<DoServidor, { tipo: 'confirmacao' }>).pedido).at(-1)!;
    textos['a.ts'] = 'um';
    const p = fazer('p1', escrever('a.ts', 'dois'), escrever('novo.ts', 'x'));
    await vi.waitFor(() => expect(cartao()).toBeDefined());
    expect(cartao()).toMatchObject({ detalhe: 'escrever em a.ts', diferenca: { caminho: 'a.ts', mais: 1, menos: 1 } });
    const primeiro = cartao().id;
    a.confirmar(primeiro, true);
    await vi.waitFor(() => expect(cartao().id).not.toBe(primeiro));
    expect(cartao().diferenca).toBeUndefined();
    a.confirmar(cartao().id, false);
    await p;
    expect(textos).toEqual({ 'a.ts': 'dois' });
  });
  it('com um clique, pelo pedido, e a IA fica sabendo', async () => {
    await fazer('p1', pedir('um', 'dois'));
    await fazer('p2', pedir('tres'));
    expect(a.temVolta('p1')).toBe(true);
    await a.desfazer('p1');
    expect(mundo).toEqual(['tres']);
    expect(a.temVolta('p1')).toBe(false);
    expect(await a.desfazer('p1')).toBe('Não tenho nada para desfazer.');
    await fazer('p3');
    const visto = JSON.stringify(vistos.at(-1)!.mensagens);
    expect(visto).toContain('a pessoa desfez as seguintes');
    expect(visto).toContain('- Criar arquivo: dois');
    // Contado uma vez, não repete a cada pedido.
    vistos = [];
    await fazer('p4');
    expect(JSON.stringify(vistos.at(-1)!.mensagens).split('a pessoa desfez as seguintes')).toHaveLength(2);
  });
  it('conta o que não tem volta, e não pula para um pedido mais antigo', async () => {
    await fazer('p1', pedir('um', { rodar: 'npm install' }));
    expect(await a.desfazer('p1')).toBe('Tirei um. Isto não tem como desfazer: Rodar comando.');
    await fazer('p2', pedir('dois'));
    await fazer('p3', pedir({ rodar: 'npm test' }));
    await a.falar('p4', 'desfaz tudo');
    expect(resposta()).toBe('O que eu fiz nesse pedido não tem como desfazer: Rodar comando.');
    expect(mundo).toEqual(['dois']);
  });
  it('para na primeira que não volta, e dá para tentar de novo', async () => {
    await fazer('p1', pedir('pasta', 'index', 'estilo'));
    emperra = 'index';
    expect(await a.desfazer('p1')).toBe('Tirei estilo. Parei em "Criar arquivo", que eu não consegui desfazer. O arquivo está aberto.');
    expect(mundo).toEqual(['pasta', 'index']);
    emperra = '';
    await a.falar('p2', 'desfaz tudo');
    expect(mundo).toEqual([]);
  });
  it('resume quando são muitas', async () => {
    await fazer('p1', pedir(...Array.from({ length: 9 }, (_, i) => `a${i}`)));
    expect(await a.desfazer('p1')).toMatch(/^Desfiz 9 ações\. .* E mais 3\.$/);
  });
  it('um pedido em andamento não é desfeito pela metade', async () => {
    let soltar = (): void => {};
    const espera = new Promise<void>((ok) => { soltar = ok; });
    passos = [pedir('um')];
    const original = passos.shift.bind(passos);
    passos.shift = () => { const p = original(); if (!p) soltar(); return p; };
    const indo = a.falar('p1', 'monta o site pra mim');
    await expect.poll(() => mundo.length).toBe(1);
    if (a.ocupado) expect(await a.desfazer('p1')).toContain('Me pare antes');
    await espera; await indo;
    await a.desfazer('p1');
    expect(mundo).toEqual([]);
  });
});

describe('o que a pessoa diz', () => {
  const acao = (t: string) => interpretar(t, new Date(2026, 11, 31, 18, 0));
  it.each(['desfaz tudo', 'desfaça tudo isso', 'desfaz tudo que você fez', 'desfaz tudo o que vc mudou nesse pedido', 'volta tudo', 'volta tudo atrás', 'desfaz o que você fez', 'desfaz as mudanças', 'desfaz todas as alterações que você fez', 'desfaz o último pedido', 'desfaz o pedido inteiro', 'reverte tudo'])('%s', (t) => {
    expect(acao(t)).toMatchObject({ acao: 'desfazer', args: { tudo: 'sim' } });
  });
  it.each(['desfaz', 'desfaz isso', 'volta atrás'])('só a última: %s', (t) => { expect(acao(t)).toMatchObject({ acao: 'desfazer', args: {} }); expect(JSON.stringify(acao(t))).not.toContain('tudo'); });
  it.each(['volta tudo do vídeo pro começo', 'desfaz tudo da mala', 'desfaz as malas'])('outra coisa: %s', (t) => { expect(JSON.stringify(acao(t) ?? '')).not.toContain('desfazer'); });
});
