import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { Registro } from '../nucleo/ferramentas/registro';
import { lerEstadoMini, quemAparece } from '../nucleo/mini';
import type { DoServidor } from '../nucleo/protocolo';
import { ErroProvedor, type PedidoPasso } from '../nucleo/provedores/tipos';
import { avisoDeSilencio, fimDaChamada, interpretarChamada, lerFalasDaChamada, MAX_DA_CHAMADA_MS, novaChamada, resumirChamada, SILENCIO_DA_CHAMADA_MS, tempoDaChamada, transcricaoDaChamada, valeResumir, type FalaDaChamada } from '../nucleo/chamada';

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

it('"pode desligar" responde a pergunta dele, quando ele perguntou disso', () => {
  expect(interpretarChamada('pode desligar', 'Menoli', true, 'Quer que eu desligue o monitor?')).toBeNull();
  expect(interpretarChamada('pode desligar', 'Menoli', true, 'Desliguei a luz. Mais alguma coisa?')).toBe('encerrar');
  expect(interpretarChamada('encerra a chamada', 'Menoli', true, 'Quer que eu desligue o monitor?')).toBe('encerrar');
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

describe('no servidor', () => {
  const montar = (cerebro: string, resposta = '{"frase":"Papo sobre o título.","decisoes":[],"tarefas":[],"duvidas":[]}') => {
    const deposito = new Deposito(), saidas: DoServidor[] = [], usadas: string[] = [], pedidos: PedidoPasso[] = [];
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro, reserva: ['ollama'] }); });
    const ia = (id: string) => ({ passo: async (p: PedidoPasso) => { usadas.push(id); pedidos.push(p); if (resposta === 'cai') throw new ErroProvedor('rede', 'Sem conexão.'); return { texto: resposta, chamadas: [] }; } });
    const assistente = new Assistente({ deposito, registro: new Registro([]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id, provedor: ia, semCensura: () => ia('so-local') } as never);
    return { assistente, saidas, usadas, pedidos, deposito };
  };
  const papo = [v('preciso decidir o título do vídeo'), a('Que tal um novo?'), v('pode ser, fica esse título')];
  it('usa a IA da conversa, sem ferramentas e sem criar nada', async () => {
    const { assistente, usadas, pedidos, deposito } = montar('gemini');
    expect(await assistente.resumirChamada(papo, false)).toMatchObject({ resumo: { frase: 'Papo sobre o título.' } });
    expect(usadas).toEqual(['gemini']); expect(pedidos[0]!.ferramentas).toEqual([]);
    expect(deposito.ler().tarefas).toEqual([]);
  });
  it('se ela cai, não manda para outra', async () => {
    const { assistente, usadas } = montar('gemini', 'cai');
    expect(await assistente.resumirChamada(papo, false)).toEqual({ sem: 'falhou', texto: 'Sem conexão.' });
    expect(new Set(usadas)).toEqual(new Set(['gemini']));
  });
  it('sem IA, diz o que falta', async () => { const { assistente, usadas } = montar('comandos'); expect(await assistente.resumirChamada(papo, false)).toMatchObject({ sem: 'ia' }); expect(usadas).toEqual([]); });
  it('o que foi dito no modo sem censura nunca vai para a outra IA', async () => {
    const { assistente, usadas } = montar('gemini');
    expect(await assistente.resumirChamada(papo, true)).toMatchObject({ sem: 'modo' });
    expect(usadas).toEqual([]);
  });
  it('do terminal ou do Telegram, a frase responde o motivo', async () => {
    const { assistente, saidas, usadas } = montar('gemini');
    await assistente.falar('a', 'modo chamada');
    expect(saidas.findLast((s) => s.tipo === 'resposta')).toMatchObject({ texto: expect.stringContaining('janela do aplicativo') });
    expect(usadas).toEqual([]);
  });
  it('recusa o que não é fala', () => { expect(lerFalasDaChamada([{ de: 'sistema', texto: 'x' }, { de: 'voce', texto: ' ' }, null, { de: 'voce', texto: 'oi' }])).toEqual([v('oi')]); expect(lerFalasDaChamada('x')).toEqual([]); });
});

describe('o aviso e a janelinha', () => {
  const c = novaChamada(1000), fim = 1000 + SILENCIO_DA_CHAMADA_MS;
  it('quinze segundos antes, e só em silêncio', () => {
    expect([avisoDeSilencio(c, false, fim - 15_001), avisoDeSilencio(c, false, fim - 15_000), avisoDeSilencio(c, false, fim - 1), avisoDeSilencio(c, true, fim - 5000)]).toEqual([0, 15, 1, 0]);
  });
  it('a janelinha aparece com a grande escondida', () => {
    const e = lerEstadoMini({ chamada: { desde: 5, mudo: 'sim', ultima: 9 } });
    expect(e.chamada).toEqual({ desde: 5, mudo: false, ultima: 9 });
    expect(quemAparece('sumida', e).mini).toBe(true);
    expect(quemAparece('grande', e).mini).toBe(false);
  });
});
