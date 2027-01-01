import { describe, expect, it } from 'vitest';
import { acharMomentos, RespostaPerdida, arrumar, duraOs, emendar, escolherCortes, frasesDe, interpretarCortes, legendaDoCorte, lerHora, lerMomentos, lerTrecho, montarRecorte, naOrigem, nivelar, noCorte, pedacosDe, tituloLimpo, type Momento } from '../nucleo/cortes';
import type { Ouvida } from '../nucleo/ouvidas';
import type { Provedor } from '../nucleo/provedores/tipos';

/** Cada frase vira palavras de 0,4 s. `pausa`: o silêncio depois dela. */
function fala(frases: ReadonlyArray<string | readonly [string, number]>, de = 0): Ouvida[] {
  const r: Ouvida[] = [];
  let t = de;
  for (const f of frases) {
    const [texto, pausa] = typeof f === 'string' ? [f, 0.3] : f;
    for (const p of texto.split(' ')) { r.push([p, t, t + 0.35]); t += 0.4; }
    t += pausa;
  }
  return r;
}
const comPalavras = (n: number, fim = '.'): string => `${Array.from({ length: n }, (_, i) => `palavra${i}`).join(' ')}${fim}`;
const momento = (de: number, ate: number, nota: number): Momento => ({ de, ate, nota, titulo: `T${de}`, descricao: '' });

describe('as frases do vídeo', () => {
  it('fecham no ponto, na pausa comprida e quando a pessoa não para de falar', () => {
    const f = frasesDe(fala(['Oi, gente.', ['Hoje eu vou', 1.5], 'mostrar uma coisa.']));
    expect(f.map((x) => x.texto)).toEqual(['Oi, gente.', 'Hoje eu vou', 'mostrar uma coisa.']);
    expect(f[0]).toMatchObject({ de: 0, ate: 0.75 });
    const direto = frasesDe(fala([comPalavras(100, '')]));
    expect(direto.length).toBeGreaterThan(1);
    expect(direto.every((x) => x.palavras.length <= 40)).toBe(true);
    expect(direto.flatMap((x) => x.palavras)).toHaveLength(100);
  });
});

describe('o que a IA escolhe', () => {
  const resposta = '```json\n{"cortes":[{"inicio":2,"fim":3,"nota":90,"titulo":"\\"O erro que todo mundo comete\\" 😱 #shorts","descricao":"Olha isso. #dev #ia #codigo"},{"inicio":9,"fim":4,"nota":1},{"inicio":1,"fim":99,"nota":"40","titulo":"Fim"},{"inicio":5,"fi';
  it('é lido mesmo com cerca, número errado e resposta cortada', () => {
    expect(lerMomentos(resposta, 6)).toEqual([
      { de: 1, ate: 2, nota: 90, titulo: 'O erro que todo mundo comete', descricao: 'Olha isso. #dev #ia #codigo' },
      { de: 0, ate: 5, nota: 40, titulo: 'Fim', descricao: '' },
    ]);
    expect(lerMomentos('não sei', 6)).toEqual([]);
    expect(tituloLimpo('a'.repeat(30) + ' ' + 'b'.repeat(60))).toBe(`${'a'.repeat(30)}…`);
  });
  it('vai em partes, com o número certo de cada linha, e uma parte que falha não derruba as outras', async () => {
    const pedidos: string[] = [];
    const ia = { id: 'x', listarModelos: async () => [], passo: async (p: { sistema: string; mensagens: Array<{ texto: string }> }) => { pedidos.push(`${p.sistema}\n${p.mensagens[0]!.texto}`); if (pedidos.length === 1) throw new Error('caiu'); const n = Number(/\n(\d+) \[/.exec(p.mensagens[0]!.texto)![1]); return { texto: p.sistema.startsWith('Você escolhe') ? `{"cortes":[{"inicio":${n},"fim":${n + 1},"nota":70,"titulo":"x"}]}` : `{"inicio":${n + 2},"fim":${n + 3},"titulo":"x"}` }; } } as unknown as Provedor;
    const frases = frasesDe(fala(Array.from({ length: 30 }, () => comPalavras(10))));
    const andou: number[] = [], r = await acharMomentos(ia, frases, { quantos: 2, assunto: 'as partes engraçadas', max: 1200 }, new AbortController().signal, (f) => andou.push(f));
    expect(pedidos.length).toBeGreaterThan(2);
    const escolhas = pedidos.filter((x) => x.startsWith('Você escolhe'));
    expect(r).toHaveLength(escolhas.length - 1);
    expect(pedidos.length - escolhas.length).toBe(2);
    expect(r[0]!.de).toBeGreaterThan(0);
    expect(pedidos[0]).toContain('A pessoa quer: as partes engraçadas');
    expect(andou.at(-1)).toBe(1);
    const morta = { ...ia, passo: async () => { throw new Error('caiu'); } } as unknown as Provedor;
    await expect(acharMomentos(morta, frases, { quantos: 2, max: 9000 }, new AbortController().signal)).rejects.toThrow('caiu');
  });
});

describe('com uma IA pequena', () => {
  const frases = frasesDe(fala(Array.from({ length: 30 }, () => comPalavras(10))));
  const comIa = (...respostas: string[]): { ia: Provedor; pedidos: string[] } => { const pedidos: string[] = []; return { pedidos, ia: { id: 'x', listarModelos: async () => [], passo: async (p: { mensagens: Array<{ texto: string }> }) => { pedidos.push(p.mensagens[0]!.texto); return { texto: respostas[pedidos.length - 1] ?? 'não sei' }; } } as unknown as Provedor }; };
  const achar = (ia: Provedor, quantos = 1): Promise<Momento[]> => acharMomentos(ia, frases, { quantos, max: 20_000 }, new AbortController().signal);
  it('a resposta sem sentido ganha mais uma chance, e depois é dito que ela se perdeu', async () => {
    const um = comIa('O vídeo fala de cópias.', '{"cortes":[{"inicio":3,"fim":8,"nota":80,"titulo":"A"}]}');
    await expect(achar(um.ia)).resolves.toMatchObject([{ de: 2, ate: 7, titulo: 'A' }]);
    expect(um.pedidos[1]).toContain('Responda só com o JSON');
    await expect(achar(comIa('nada', 'nada').ia)).rejects.toBeInstanceOf(RespostaPerdida);
    // Ler tudo e não achar nada que valha é uma resposta.
    const nenhum = comIa('{"cortes":[]}');
    await expect(achar(nenhum.ia)).resolves.toEqual([]);
    expect(nenhum.pedidos).toHaveLength(1);
  });
  it('cada escolhido é conferido de perto: um assunto só, e o título do que foi dito', async () => {
    const dois = comIa('{"cortes":[{"inicio":5,"fim":14,"nota":90,"titulo":"Ele apagou e tudo voltou"},{"inicio":16,"fim":20,"nota":70,"titulo":"B"}]}', '{"inicio":6,"fim":11,"titulo":"Copie antes de apagar","descricao":"Guarde uma cópia.<br>Sempre. &amp; confira #backup"}', '{"inicio":1,"fim":30,"titulo":"fora"}');
    await expect(achar(dois.ia, 2)).resolves.toEqual([{ de: 5, ate: 10, nota: 90, titulo: 'Copie antes de apagar', descricao: 'Guarde uma cópia. Sempre. & confira #backup' }, { de: 15, ate: 19, nota: 70, titulo: 'B', descricao: '' }]);
    // Vê um pouco em volta, sem entrar no outro corte.
    expect([...dois.pedidos[1]!.matchAll(/^(\* )?(\d+) \[/gm)].map((m) => `${m[1] ? '*' : ''}${m[2]}`)).toEqual(['3', '4', '*5', '*6', '*7', '*8', '*9', '*10', '*11', '*12', '*13', '*14', '15']);
  });
  it('a conferência que veio cortada no fim ainda vale, e a que não serviu ganha mais uma chance', async () => {
    const escolha = '{"cortes":[{"inicio":5,"fim":14,"nota":90,"titulo":"Ele apagou e tudo voltou"}]}';
    const cortada = comIa(escolha, '{"inicio":6,"fim":11,"titulo":"Copie antes","descricao":"Guarde uma cópia. #backup #dicas');
    await expect(achar(cortada.ia)).resolves.toMatchObject([{ de: 5, ate: 10, titulo: 'Copie antes', descricao: 'Guarde uma cópia. #backup #dicas' }]);
    expect(cortada.pedidos).toHaveLength(2);
    await expect(achar(comIa(escolha, '{"inicio":6,"fim":11,"titulo":"Só o título","desc').ia)).resolves.toMatchObject([{ de: 5, ate: 10, titulo: 'Só o título', descricao: '' }]);
    const segunda = comIa(escolha, 'O trecho está bom.', '{"inicio":6,"fim":12,"titulo":"Agora sim","descricao":""}');
    await expect(achar(segunda.ia)).resolves.toMatchObject([{ de: 5, ate: 11, titulo: 'Agora sim' }]);
    expect(segunda.pedidos[2]).toContain('Responda só com o JSON');
  });
  it('a marca que faz parte do assunto fica no título', () => {
    expect(tituloLimpo('O que a tag <div> faz<br/>de verdade')).toBe('O que a tag <div> faz de verdade');
  });
});

describe('a escolha dos cortes', () => {
  // Cada frase tem 10 palavras: uns 4 segundos, mais 0,3 de pausa.
  const ouvidas = fala(Array.from({ length: 40 }, () => comPalavras(10))), frases = frasesDe(ouvidas), dura = ouvidas.at(-1)![2] + 1;
  it('fica com os de nota maior, sem repetir pedaço', () => {
    const c = escolherCortes([momento(0, 5, 50), momento(3, 9, 90), momento(20, 26, 70), momento(30, 36, 60)], frases, 2, dura);
    expect(c.map((x) => x.titulo)).toEqual(['T3', 'T20']);
  });
  it('acerta o tamanho: o comprido perde o fim e o curto ganha mais um pouco', () => {
    const [longo] = escolherCortes([momento(0, 39, 90)], frases, 1, dura), [curto] = escolherCortes([momento(10, 10, 90)], frases, 1, dura);
    expect(longo!.ate - longo!.de).toBeLessThanOrEqual(90.5);
    expect(longo!.ate - longo!.de).toBeGreaterThan(80);
    expect(curto!.ate - curto!.de).toBeGreaterThanOrEqual(15);
    expect(curto!.de).toBeCloseTo(frases[10]!.de - 0.15);
  });
  it('não termina em "Três.", que é o começo da próxima ideia', () => {
    const l = frasesDe(fala([...Array.from({ length: 6 }, () => comPalavras(10)), 'E o número três.', ...Array.from({ length: 6 }, () => comPalavras(10))]));
    expect(l[6]!.texto).toMatch(/três/i);
    expect(escolherCortes([momento(1, 6, 90)], l, 1, 200)[0]!.ate).toBeLessThan(l[6]!.de);
    expect(escolherCortes([momento(1, 7, 90)], l, 1, 200)[0]!.ate).toBeGreaterThan(l[6]!.ate);
  });
  it('não entra na palavra da frase vizinha', () => {
    const [c] = escolherCortes([momento(5, 10, 90)], frases, 1, dura);
    expect(c!.de).toBeGreaterThanOrEqual(frases[4]!.ate);
    expect(c!.ate).toBeLessThan(frases[11]!.de);
    expect(c!.ate).toBeGreaterThanOrEqual(frases[10]!.ate);
  });
});

describe('as pausas', () => {
  const ouvidas = fala([['Primeira parte aqui.', 3], ['Segunda parte ali.', 0.5], 'Terceira parte.'], 10);
  it('compridas saem e sobra um respiro, as curtas ficam', () => {
    const p = pedacosDe(ouvidas, 9.9, 18, false);
    expect(p).toHaveLength(2);
    expect(p[0]![1]).toBeCloseTo(11.15 + 0.35);
    expect(p[1]![0]).toBeCloseTo(14.2 - 0.15);
    expect(pedacosDe(ouvidas, 9.9, 18, true)).toEqual([[9.9, 18]]);
    // Um trecho em que ninguém fala continua inteiro.
    expect(pedacosDe([], 5, 9, false)).toEqual([[5, 9]]);
  });
  it('o silêncio antes da primeira palavra e depois da última também sai', () => {
    const p = pedacosDe(ouvidas, 5, 30, false);
    expect(p[0]![0]).toBeCloseTo(9.85);
    expect(p.at(-1)![1]).toBeCloseTo(ouvidas.at(-1)![2] + 0.35);
  });
  it('a ida e a volta do tempo batem', () => {
    const p = pedacosDe(ouvidas, 9.9, 18, false);
    for (const t of [0, 0.5, 1.59, 1.7, 3, duraOs(p) - 0.01]) expect(noCorte(p, naOrigem(p, t))).toBeCloseTo(t, 5);
    expect(noCorte(p, 12.5)).toBeCloseTo(p[0]![1] - p[0]![0]);
    expect(naOrigem(p, 999)).toBeLessThan(p.at(-1)![1]);
  });
  it('a legenda acende na hora do corte, e não na do vídeo', () => {
    const r = montarRecorte({ de: 9.9, ate: 18, titulo: 'Oi', descricao: '' }, ouvidas, { forma: 'em_pe', quadro: 'inteiro', comPausas: false });
    const palavras = r.blocos.flatMap((b) => b.linhas.flat());
    expect(palavras.map((p) => p.texto).join(' ')).toBe('Primeira parte aqui. Segunda parte ali. Terceira parte.');
    expect(palavras[0]!.de).toBeCloseTo(0.1);
    expect(palavras[3]!.de).toBeCloseTo(1.6 + 0.15);
    expect(r.dura).toBeCloseTo(duraOs(r.pedacos));
    expect(legendaDoCorte(r.blocos)).toMatch(/^1\n00:00:00,100 --> /);
  });
});

describe('o quadro', () => {
  it('o vídeo inteiro cabe, no meio, com lugar para o título e a legenda', () => {
    const r = arrumar('em_pe', 'inteiro', 1920, 1080);
    expect(r).toMatchObject({ sobra: true, de: { x: 0, y: 0, l: 1920, a: 1080 }, em: { x: 0, l: 1080, a: 608 } });
    expect(r.titulo * 1920).toBeLessThan(r.em.y);
    expect(r.legenda * 1920).toBeGreaterThan(r.em.y + r.em.a);
    // Quase do formato: enche a tela, sem uma tira fina em volta.
    expect(arrumar('deitada', 'inteiro', 1920, 1040)).toMatchObject({ sobra: false, em: { x: 0, y: 0 } });
  });
  it('enchendo a tela, pega o lado pedido e nunca sai do vídeo', () => {
    const l = 1080 * (1080 / 1920);
    expect(arrumar('em_pe', 'esquerda', 1920, 1080).de).toEqual({ x: 0, y: 0, l, a: 1080 });
    expect(arrumar('em_pe', 'meio', 1920, 1080).de.x).toBeCloseTo((1920 - l) / 2);
    expect(arrumar('em_pe', 'direita', 1920, 1080).de.x + l).toBeCloseTo(1920);
    // Um vídeo de celular em um corte deitado perde em cima e embaixo.
    expect(arrumar('deitada', 'meio', 1080, 1920).de).toMatchObject({ x: 0, l: 1080 });
  });
});

describe('o som do corte', () => {
  const tom = (s: number, forca: number): Float32Array => Float32Array.from({ length: s * 8000 }, (_, i) => forca * Math.sin(i / 5));
  const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  it('uma gravação baixa sobe, a alta desce, e nada estoura', () => {
    const baixa = tom(4, 0.06), alta = tom(4, 0.9);
    expect(nivelar([baixa, baixa.slice()], 8000)).toBeGreaterThan(2.5);
    expect(nivelar([alta], 8000)).toBeLessThan(0.6);
    expect(Math.abs(20 * Math.log10(rms(baixa)) + 17)).toBeLessThan(1);
    const pico = tom(4, 0.05);
    pico[100] = 0.9;
    nivelar([pico], 8000);
    expect(pico.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeLessThan(0.96);
  });
  it('o silêncio não vira chiado, e quem fala pouco não é medido pelas pausas', () => {
    expect(nivelar([new Float32Array(8000)], 8000)).toBe(1);
    const fala1 = tom(4, 0.2), comPausa = new Float32Array(8 * 8000);
    comPausa.set(tom(4, 0.2));
    expect(nivelar([comPausa], 8000)).toBeCloseTo(nivelar([fala1], 8000), 1);
  });
  it('a emenda começa e termina em zero, só na beirada', () => {
    const c = new Float32Array(1000).fill(1);
    emendar([c], [500], 8000);
    expect([c[0], c[499], c[500], c[999]]).toEqual([0, 0, 0, 0]);
    expect([c[200], c[700]]).toEqual([1, 1]);
  });
});

describe('o que a pessoa fala', () => {
  it('entende o trecho', () => {
    for (const [dito, de, ate] of [['3:20 a 4:10', 200, 250], ['de 3min20 até 4min', 200, 240], ['1:02:10 - 1:03:00', 3730, 3780], ['a partir de 2:00', 120, 180]] as const) expect([dito, lerTrecho(dito)]).toEqual([dito, { de, ate }]);
    for (const dito of ['', 'o começo', 'a parte engraçada']) expect([dito, lerTrecho(dito)]).toEqual([dito, null]);
  });
  it('entende a hora de vários jeitos', () => {
    for (const [dito, s] of [['3:20', 200], ['1:02:10', 3730], ['3min20', 200], ['2 minutos e 5 segundos', 125], ['90', 90], ['45s', 45], ['1h 2min', 3720], ['2 min', 120]] as const) expect([dito, lerHora(dito)]).toEqual([dito, s]);
    for (const dito of ['3:75', 'agora', '', 'x3']) expect(lerHora(dito)).toBeNull();
  });
  it('pede cortes sem precisar de IA', () => {
    expect(interpretarCortes('Faz 3 cortes do último vídeo pra Shorts')).toEqual({ acao: 'fazer_cortes', args: { arquivo: 'último vídeo', quantos: 3, forma: 'em_pe' } });
    expect(interpretarCortes('faz uns cortes da live.mp4')).toEqual({ acao: 'fazer_cortes', args: { arquivo: 'live.mp4' } });
    expect(interpretarCortes('tira cinco shorts do vídeo Aula de React.mkv, por favor')).toEqual({ acao: 'fazer_cortes', args: { arquivo: 'Aula de React.mkv', quantos: 5 } });
    expect(interpretarCortes('corta de 3:20 a 4:10 do aula.mp4 em pé')).toEqual({ acao: 'fazer_cortes', args: { arquivo: 'aula.mp4', trecho: '3:20 a 4:10', forma: 'em_pe' } });
    expect(interpretarCortes('corta o trecho de 2min10 até 3min do último vídeo')).toEqual({ acao: 'fazer_cortes', args: { arquivo: 'último vídeo', trecho: '2min10 a 3min' } });
  });
  it('o que é outra coisa passa direto', () => {
    for (const t of ['corta os silêncios do último vídeo', 'faz um corte de cabelo', 'quero cortes de carne do açougue', 'cria um vídeo de um gato', 'faz 3 cortes', 'corta de 2 a 4 do orçamento do mês que vem', 'faz shorts da marca nova']) expect([t, interpretarCortes(t)]).toEqual([t, null]);
  });
});
