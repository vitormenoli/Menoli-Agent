import { describe, expect, it } from 'vitest';
import { fimDaChamada, interpretarChamada, MAX_DA_CHAMADA_MS, novaChamada, resumirChamada, SILENCIO_DA_CHAMADA_MS, tempoDaChamada, transcricaoDaChamada, valeResumir, type FalaDaChamada } from '../nucleo/chamada';

const fora = (t: string) => interpretarChamada(t, 'Menoli', false), dentro = (t: string) => interpretarChamada(t, 'Menoli', true);
const v = (texto: string): FalaDaChamada => ({ de: 'voce', texto }), a = (texto: string): FalaDaChamada => ({ de: 'assistente', texto });

describe('as frases', () => {
  it.each(['vamos conversar', 'Menoli, vamos conversar', 'vamos conversar um pouco, Menoli', 'bora conversar', 'quero conversar por voz', 'modo chamada', 'liga o modo chamada', 'modo conversa', 'abre uma chamada de voz', 'vamos bater um papo'])('"%s" começa', (t) => { expect(fora(t)).toBe('comecar'); });
  it.each(['vamos conversar sobre o vídeo de amanhã', 'anota a chamada', 'grava a chamada', 'resume a última chamada', 'me lembra da chamada com o João às 15h', 'quero conversar com o João', 'pode desligar', 'tchau', 'desliga o modo jogo', 'como eu faço uma chamada de voz no WhatsApp'])('"%s" não começa', (t) => { expect(fora(t)).toBeNull(); });
  it.each(['pode desligar', 'pode desligar, obrigado', 'encerra a chamada', 'Menoli, encerra a chamada', 'termina a conversa', 'tchau', 'tchau, Menoli', 'até mais', 'é isso, obrigado', 'era só isso, valeu', 'sai do modo chamada'])('"%s" encerra, com ela aberta', (t) => { expect(dentro(t)).toBe('encerrar'); });
  it.each(['pode desligar o computador', 'pode desligar a luz da sala', 'desliga o PC às 22h', 'termina o texto que eu comecei', 'até amanhã eu preciso entregar o roteiro', 'é isso que eu quero', 'encerra o processo do Chrome', 'fecha o Chrome', 'vamos conversar'])('"%s" não encerra', (t) => { expect(dentro(t)).toBeNull(); });
  it('o mudo', () => { expect(dentro('fica no mudo')).toBe('mudo'); expect(dentro('muta o microfone')).toBe('mudo'); expect(dentro('muta o som do PC')).toBeNull(); expect(fora('fica no mudo')).toBeNull(); });
  it('um nome estranho não quebra a leitura', () => { expect(interpretarChamada('vamos conversar', 'A.I. (nova)', false)).toBe('comecar'); });
});

describe('quando acaba sozinha', () => {
  const c = novaChamada(1000);
  it('três minutos sem ninguém falar', () => {
    expect(fimDaChamada(c, false, 1000 + SILENCIO_DA_CHAMADA_MS - 1)).toBeNull();
    expect(fimDaChamada(c, false, 1000 + SILENCIO_DA_CHAMADA_MS)).toBe('silencio');
    expect(fimDaChamada({ ...c, ultima: 60_000 }, false, 1000 + SILENCIO_DA_CHAMADA_MS)).toBeNull();
  });
  it('ele trabalhando ou falando não é silêncio, e o limite vale até assim', () => {
    expect(fimDaChamada(c, true, 1000 + 2 * SILENCIO_DA_CHAMADA_MS)).toBeNull();
    expect(fimDaChamada(c, true, 1000 + MAX_DA_CHAMADA_MS)).toBe('tempo');
  });
  it('no mudo esquecido também acaba', () => { expect(fimDaChamada({ ...c, mudo: true }, false, 1000 + SILENCIO_DA_CHAMADA_MS)).toBe('silencio'); });
  it('o relógio', () => { expect([0, 65_000, 3_729_000, -5].map(tempoDaChamada)).toEqual(['0:00', '1:05', '1:02:09', '0:00']); });
});

describe('o resumo', () => {
  const falas = [v('preciso decidir o título do vídeo de quinta'), a('Que tal "Como usar IA local"?'), v('gostei, fica esse título então'), a('Certo.'), v('amanhã eu tenho que gravar a abertura')];
  it('só quando houve conversa', () => {
    expect(valeResumir(falas)).toBe(true);
    expect(valeResumir([v('que horas são'), a('Dez horas.'), v('tchau')])).toBe(false);
    expect(valeResumir([v('oi'), v('tudo bem'), v('valeu')])).toBe(false);
  });
  it('cada fala em uma linha, sem quebra no meio', () => {
    expect(transcricaoDaChamada([v('um\n\ndois'), a(' '), a('x'.repeat(5000))], 'Menoli').split('\n')).toEqual(['Você: um dois', `Menoli: ${'x'.repeat(1500)}…`]);
  });
  it('usa as regras da chamada, e tira o que ninguém disse', async () => {
    const vistos: string[] = [];
    const r = await resumirChamada(falas, 'Menoli', 7000, async (s, t) => {
      vistos.push(s, t);
      return JSON.stringify({ frase: 'Título do vídeo de quinta.', decisoes: ['Fica o título Como usar IA local', 'Comprar câmera nova'], tarefas: [{ texto: 'Gravar a abertura', quem: 'Marcos', prazo: 'amanhã' }], duvidas: [] });
    });
    expect(vistos[0]).toContain('o assistente Menoli'); expect(vistos[1]).toContain('Você: gostei');
    expect(r).toEqual({ frase: 'Título do vídeo de quinta.', decisoes: ['Fica o título Como usar IA local'], tarefas: [{ texto: 'Gravar a abertura', quem: '', prazo: 'amanhã' }], duvidas: [] });
  });
  it('comprida demais: fica com o fim', async () => {
    const muitas = Array.from({ length: 400 }, (_, i) => v(`fala número ${i} ${'palavra '.repeat(30)}`)), textos: string[] = [];
    await resumirChamada(muitas, 'Menoli', 7000, async (_s, t) => { textos.push(t); return '{"frase":"Papo.","decisoes":[],"tarefas":[],"duvidas":[]}'; });
    expect(textos.length).toBeLessThanOrEqual(8);
    expect(textos.join()).toContain('fala número 399 '); expect(textos.join()).not.toContain('fala número 0 ');
  });
});
