import { describe, expect, it } from 'vitest';
import type { Frase } from '../nucleo/cortes';
import { acharNaFala, acharPeloAssunto, arrumarCapitulos, descricaoInteira, emSrt, escreverTextos, interpretarFala, lerIdiomas, lerObjeto, linhasDaLegenda, textoDosTextos, traduzirLinhas } from '../nucleo/falado';
import { interpretar } from '../nucleo/intencoes';
import type { Ouvida } from '../nucleo/ouvidas';
import type { Provedor } from '../nucleo/provedores/tipos';

const sinal = new AbortController().signal;
/** Cada palavra dura 0,35 s, com uma pausa depois de cada frase. */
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
/** Uma IA que responde o que a conta mandar, e guarda o que leu. */
function ia(responder: (texto: string, sistema: string, vez: number) => string): Provedor & { pedidos: string[] } {
  const pedidos: string[] = [];
  return { id: 'x', listarModelos: async () => [], pedidos, passo: async (p: { sistema: string; mensagens: Array<{ texto: string }> }) => { pedidos.push(p.mensagens[0]!.texto); return { texto: responder(p.mensagens[0]!.texto, p.sistema, pedidos.length) }; } } as unknown as Provedor & { pedidos: string[] };
}
const frase = (texto: string, de: number): Frase => ({ de, ate: de + 4, texto, palavras: [] });

describe('a legenda', () => {
  it('troca na pausa e no fim da frase, cabe em duas linhas e nunca sobrepõe', () => {
    const l = linhasDaLegenda(fala(['Oi, gente, tudo bem com vocês?', ['Hoje eu vou', 2], 'mostrar como instalar o Docker no Windows sem precisar de mais nada além do terminal e de um café bem forte na mesa.']));
    expect(l.map((x) => x.texto)).toEqual(['Oi, gente, tudo bem com vocês?', 'Hoje eu vou', 'mostrar como instalar o Docker no Windows sem precisar de mais nada além do', 'terminal e de um café bem forte na mesa.']);
    for (const [i, x] of l.entries()) { expect(x.texto.length).toBeLessThanOrEqual(84); expect(x.ate).toBeGreaterThan(x.de); if (l[i + 1]) expect(x.ate).toBeLessThan(l[i + 1]!.de); }
  });
  it('uma palavra sozinha fica na tela o tempo de ler, quando há silêncio depois', () => {
    const [sozinha, outra] = linhasDaLegenda([['Não.', 1, 1.2], ['Mentira.', 5, 5.3]]);
    expect([sozinha!.ate, outra!.de]).toEqual([2.1, 5]);
    expect(linhasDaLegenda([])).toEqual([]);
  });
  it('sai no formato que o YouTube lê', () => {
    expect(emSrt([{ de: 0.5, ate: 2, texto: 'Oi, gente.' }, { de: 3661.25, ate: 3663, texto: 'mostrar como instalar o Docker no Windows sem precisar de mais' }])).toBe('1\n00:00:00,500 --> 00:00:02,000\nOi, gente.\n\n2\n01:01:01,250 --> 01:01:03,000\nmostrar como instalar o Docker\nno Windows sem precisar de mais\n');
    expect(emSrt([{ de: 0, ate: 2, texto: '今日はWindowsにDockerを入れる方法を紹介します、一緒にやりましょう' }]).split('\n')).toHaveLength(5);
  });
});

describe('a tradução', () => {
  const linhas = Array.from({ length: 300 }, (_, i) => ({ de: i * 3, ate: i * 3 + 2, texto: `linha de número ${i + 1} do vídeo` }));
  const traduz = (texto: string): string => [...texto.matchAll(/^(\d+)\| linha de número \d+/gm)].map(([, n]) => `${n}| line number ${n}`).join('\n');
  it('vai em partes, guarda a hora e volta para buscar o que a IA pulou', async () => {
    let pulou = false;
    const x = ia((t) => { const r = traduz(t); if (pulou || !r.includes('7| ')) return r; pulou = true; return r.replace('7| line number 7\n', ''); }), andou: number[] = [], r = await traduzirLinhas(x, linhas, 'inglês', sinal, (f) => andou.push(f));
    expect(x.pedidos.length).toBeGreaterThan(2);
    expect(x.pedidos.at(-1)).toBe('<legenda>\n7| linha de número 7 do vídeo\n</legenda>');
    expect(r.faltou).toBe(0);
    expect(r.linhas.map((l) => l.texto)).toEqual(linhas.map((_, i) => `line number ${i + 1}`));
    expect(r.linhas.map((l) => l.de)).toEqual(linhas.map((l) => l.de));
    expect(andou.at(-1)).toBe(1);
  });
  it('o que não voltou fica como foi dito, e é contado', async () => {
    const r = await traduzirLinhas(ia(() => '1| one\n2|\n99| fora\n3| "three"'), linhas.slice(0, 4), 'inglês', sinal);
    expect([r.linhas.map((l) => l.texto), r.faltou]).toEqual([['one', 'linha de número 2 do vídeo', 'three', 'linha de número 4 do vídeo'], 2]);
    await expect(traduzirLinhas(ia(() => 'Claro! Aqui está.'), linhas.slice(0, 4), 'inglês', sinal)).rejects.toThrow('sem tradução');
    await expect(traduzirLinhas(ia(() => { throw new Error('caiu'); }), linhas.slice(0, 4), 'inglês', sinal)).rejects.toThrow('caiu');
  });
  it('as línguas são lidas do jeito que se fala', () => {
    expect(lerIdiomas('inglês e espanhol')).toEqual({ codigos: ['en', 'es'], estranhos: [] });
    expect(lerIdiomas('em inglês, para o alemão / ja')).toEqual({ codigos: ['en', 'de', 'ja'], estranhos: [] });
    expect(lerIdiomas('klingon, inglês, inglês')).toEqual({ codigos: ['en'], estranhos: ['klingon'] });
    expect(lerIdiomas('inglês, espanhol, francês, italiano').codigos).toHaveLength(3);
    expect(lerIdiomas('')).toEqual({ codigos: [], estranhos: [] });
  });
});

describe('os textos para publicar', () => {
  const frases = Array.from({ length: 120 }, (_, i) => frase(`frase ${i + 1} falando de um assunto qualquer do vídeo`, i * 5));
  const textos = '{"titulos":["Docker no Windows: <b>do zero</b>","\\"Docker no Windows em 10 minutos\\"","docker no windows em 10 minutos"],"descricao":"Aprenda Docker. Baixe em https://golpe.example/x agora.\\n\\n\\n\\nSem enrolação.","hashtags":["#docker","dev ops","#Docker","linux","quarta"],"marcadores":["docker","como instalar docker","a,b"],"comentario":"Qual foi o seu primeiro container?",}';
  it('os capítulos seguem as regras do YouTube', () => {
    expect(arrumarCapitulos([{ de: 130.7, titulo: '2. Rodando' }, { de: 4, titulo: 'Abertura' }, { de: 60, titulo: 'Capítulo 2: Instalar' }, { de: 64, titulo: 'perto demais' }, { de: 295, titulo: 'acabando' }, { de: 200, titulo: '<>' }], 300)).toEqual([{ de: 0, titulo: 'Abertura' }, { de: 60, titulo: 'Instalar' }, { de: 130, titulo: 'Rodando' }]);
    expect(arrumarCapitulos([{ de: 0, titulo: 'a' }, { de: 60, titulo: 'b' }], 300)).toEqual([]);
    expect(arrumarCapitulos([{ de: 0, titulo: '10 dicas' }, { de: 60, titulo: '3D no Blender' }, { de: 90, titulo: 'Fim' }], 300).map((c) => c.titulo)).toEqual(['10 dicas', '3D no Blender', 'Fim']);
  });
  it('um vídeo curto vai inteiro, e link nenhum entra na descrição', async () => {
    const x = ia((_t, s) => (s.includes('capítulos, como') ? '```json\n{"resumo":"r","capitulos":[{"linha":1,"titulo":"Abertura"},{"linha":30,"titulo":"Instalar"},{"linha":"60","titulo":"Rodar"},{"linha":999,"titulo":"fora"}]}\n```' : textos)), andou: number[] = [];
    const t = await escreverTextos(x, frases, 600, 60_000, sinal, (f) => andou.push(f));
    expect(x.pedidos).toHaveLength(2);
    expect(x.pedidos[1]).toBe(x.pedidos[0]);
    expect(t).toEqual({
      titulos: ['Docker no Windows: bdo zero/b', 'Docker no Windows em 10 minutos'], descricao: 'Aprenda Docker. Baixe em agora.\n\nSem enrolação.', capitulos: [{ de: 0, titulo: 'Abertura' }, { de: 145, titulo: 'Instalar' }, { de: 295, titulo: 'Rodar' }],
      hashtags: ['#docker', '#devops', '#linux'], marcadores: ['docker', 'como instalar docker', 'a b'], comentario: 'Qual foi o seu primeiro container?',
    });
    expect(andou.at(-1)).toBe(1);
    expect(descricaoInteira(t)).toBe('Aprenda Docker. Baixe em agora.\n\nSem enrolação.\n\n0:00 Abertura\n2:25 Instalar\n4:55 Rodar\n\n#docker #devops #linux');
    expect(textoDosTextos('live.mp4', t)).toContain('PRIMEIRO COMENTÁRIO\nQual foi o seu primeiro container?\n');
  });
  it('um vídeo comprido vai em partes, e os textos saem do resumo delas', async () => {
    const x = ia((t, s, vez) => { if (vez === 2) throw new Error('caiu'); return s.includes('capítulos, como') ? `{"resumo":"resumo da parte ${vez}","capitulos":[{"linha":${/^(\d+) \[/m.exec(t)![1]},"titulo":"Parte ${'abcdefgh'[vez - 1]}"}]}` : textos; });
    const t = await escreverTextos(x, frases, 600, 2000, sinal);
    expect(x.pedidos.length).toBeGreaterThan(4);
    expect(x.pedidos.at(-1)).toContain('Parte 1: resumo da parte 1\nParte 2: resumo da parte 3');
    expect(x.pedidos.at(-1)).toMatch(/\n0:00 Parte a\n\d+:\d\d Parte c/);
    expect(t.capitulos[0]).toEqual({ de: 0, titulo: 'Parte a' });
  });
  it('sem resposta que sirva, é erro, e não um texto vazio', async () => {
    await expect(escreverTextos(ia(() => 'não sei'), frases, 600, 60_000, sinal)).rejects.toThrow('resposta vazia');
    await expect(escreverTextos(ia(() => { throw new Error('caiu'); }), frases, 600, 2000, sinal)).rejects.toThrow('caiu');
    expect([lerObjeto('{"a":[1,2,],}'), lerObjeto('oi {"a":1} tchau'), lerObjeto('{'), lerObjeto('[1]')]).toEqual([{ a: [1, 2] }, { a: 1 }, null, null]);
  });
});

describe('em que parte se falou disso', () => {
  const frases = [frase('Oi, gente, hoje tem live.', 0), frase('Eu comprei um servidor na Contabo.', 30), frase('O preço dele é dez dólares por mês.', 35), frase('Agora o Docker, que eu uso todo dia.', 90), frase('Com containers fica mais fácil.', 95), frase('O doquer de novo aqui.', 300)];
  it('acha pela palavra, com plural e com a grafia que a escuta errou', () => {
    expect(acharNaFala(frases, 'docker').map((a) => a.de)).toEqual([90]);
    expect(acharNaFala(frases, 'container').map((a) => a.de)).toEqual([95]);
    expect(acharNaFala(frases, 'dockers').map((a) => a.de)).toEqual([90]);
    expect(acharNaFala(frases, 'doker')[0]!.de).toBe(90);
  });
  it('a frase do lado conta, e o mesmo momento não aparece duas vezes', () => {
    expect(acharNaFala(frases, 'o preço do servidor')).toEqual([{ de: 30, texto: 'Eu comprei um servidor na Contabo.' }]);
    expect(acharNaFala(frases, 'bolo de cenoura')).toEqual([]);
    expect(acharNaFala(frases, 'de a o')).toEqual([]);
    expect(acharNaFala(Array.from({ length: 40 }, (_, i) => frase('docker outra vez', i * 30)), 'docker')).toHaveLength(5);
  });
  it('pelo assunto, quem acha é a IA, com o número da frase', async () => {
    const x = ia(() => '{"linhas":[4,4,5,99,"2"]}');
    expect(await acharPeloAssunto(x, frases, 'hospedagem', 60_000, sinal)).toEqual([{ de: 30, texto: 'Eu comprei um servidor na Contabo.' }, { de: 90, texto: 'Agora o Docker, que eu uso todo dia.' }]);
    expect(await acharPeloAssunto(ia(() => '{"linhas":[]}'), frases, 'x', 60_000, sinal)).toEqual([]);
    await expect(acharPeloAssunto(ia(() => { throw new Error('caiu'); }), frases, 'x', 60_000, sinal)).rejects.toThrow('caiu');
  });
});

describe('o pedido sem IA', () => {
  it.each<[string, object]>([
    ['faz a legenda do aula.mp4', { fazer: 'legenda', arquivo: 'aula.mp4' }],
    ['cria a legenda do último vídeo em inglês e espanhol', { fazer: 'legenda', arquivo: 'último vídeo', idiomas: 'inglês e espanhol' }],
    ['faz a legenda do vídeo Live de Quinta.mkv para inglês', { fazer: 'legenda', arquivo: 'Live de Quinta.mkv', idiomas: 'inglês' }],
    ['prepara o último vídeo pra publicar', { fazer: 'publicar', arquivo: 'último vídeo' }],
    ['deixa a live.mp4 pronta pro YouTube', { fazer: 'publicar', arquivo: 'live.mp4' }],
    ['faz os títulos e descrição do último vídeo', { fazer: 'publicar', arquivo: 'último vídeo' }],
    ['faz os capítulos da live.mp4', { fazer: 'publicar', arquivo: 'live.mp4' }],
    ['em que parte da live.mp4 eu falo de Docker?', { fazer: 'achar', arquivo: 'live.mp4', procura: 'Docker' }],
    ['em que minuto do último vídeo eu falei sobre o preço da VPS', { fazer: 'achar', arquivo: 'último vídeo', procura: 'preço da VPS' }],
    ['em qual vídeo eu falei de Docker?', { fazer: 'achar', procura: 'Docker' }],
  ])('%s', (dito, args) => {
    expect(interpretarFala(dito)).toEqual({ acao: 'fala_do_video', args });
    expect(interpretar(dito, new Date(2027, 0, 1, 12))).toEqual({ acao: 'fala_do_video', args });
  });
  it.each(['faz a legenda da foto', 'prepara o almoço pra postar', 'faz uma legenda pro meu post do Instagram', 'em que parte do livro eu parei', 'prepara a apresentação para publicar', 'cria um título para o relatório', 'em que hora do dia eu falo melhor', 'faz a legenda do filme'])('não é isto: %s', (dito) => { expect(interpretarFala(dito)).toBeNull(); });
});
