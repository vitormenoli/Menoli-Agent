import { describe, expect, it } from 'vitest';
import { decidirInterrupcao, ehSoBarulho } from '../nucleo/interrupcao';
import { DetectorDeFala } from '../src/voz/audio';
import { voltarParaPausa } from '../src/voz/fala';

const dito = 'Seu PC está tranquilo: processador em vinte por cento e doze gigas livres. Quer que eu te lembre de gravar às três da tarde?';
const decidir = (ouvido: string, extra: Partial<Parameters<typeof decidirInterrupcao>[0]> = {}) =>
  decidirInterrupcao({ ouvido, dito, nome: 'Menoli', modo: 'fala', agora: new Date(2026, 11, 30, 12), ...extra });

describe('interromper enquanto ele fala', () => {
  it.each(['', '...', 'Hum', 'Hmm.', 'Ahã', 'Aham, sei', 'É', 'Tá', 'tá, ok', 'Hahaha', 'casa', 'Obrigado.', 'Legendas pela comunidade Amara.org', 'processador em vinte por cento', 'quer que eu te lembre de gravar'])('ignora "%s"', (t) => expect(decidir(t)).toBe('ignorar'));
  it.each(['para', 'Para, para!', 'chega', 'não', 'Menoli, para', 'pode parar', 'Pode parar, por favor.', 'para de falar', 'tá bom, chega', 'Tá bom. Chega!', 'não, para', 'Menoli, pode parar', 'já deu, valeu'])('para com "%s"', (t) => expect(decidir(t)).toBe('parar'));
  it.each(['espera', 'espera aí', 'calma', 'Menoli', 'peraí, deixa eu falar', 'Só um minutinho', 'não, espera'])('para e escuta com "%s"', (t) => expect(decidir(t)).toBe('esperar'));
  it.each(['que horas são?', 'abre a calculadora', 'Menoli, que horas são?', 'e amanhã, vai chover em Londrina?'])('atende "%s"', (t) => expect(decidir(t)).toBe('atender'));
  it.each(['não para', 'Não para não', 'Não pare!', 'não para de falar', 'pode continuar', 'Menoli, não para', 'continua'])('continua com "%s"', (t) => expect(decidir(t)).toBe('ignorar'));
  it.each(['para amanhã, que horas eu gravo?', 'cancela o lembrete de gravar', 'para o vídeo de terça eu preciso de uma thumb'])('não confunde "%s" com ordem de parar', (t) => expect(decidir(t)).toBe('atender'));
  it('fala bem mais baixa que o normal não interrompe, a não ser com o nome', () => {
    expect(decidir('a gente vai jantar fora hoje', { baixo: true })).toBe('ignorar');
    expect(decidir('Menoli, a gente vai jantar fora hoje', { baixo: true })).toBe('atender');
  });
  it('no modo "só o nome", outra fala não interrompe', () => {
    expect(decidir('e amanhã, vai chover em Londrina?', { modo: 'nome' })).toBe('ignorar');
    expect(decidir('para', { modo: 'nome' })).toBe('parar');
  });
});

describe('janela aberta depois de uma resposta', () => {
  it.each(['Hum', 'hmm...', 'cof cof', '[tosse]', 'Obrigado por assistir!', 'Legendas pela comunidade Amara.org', 'ahã', 'ah', '...'])('ignora "%s"', (t) => expect(ehSoBarulho(t, false)).toBe(true));
  it.each(['sim', 'Não.', 'isso', 'ok', 'é', 'tá', 'hum, abre o Discord'])('aceita "%s"', (t) => expect(ehSoBarulho(t, false)).toBe(false));
  it('"ahã" responde uma pergunta', () => expect(ehSoBarulho('ahã', true)).toBe(false));
});

describe('detector de fala', () => {
  const taxa = 48_000;
  const bloco = (v: number) => new Float32Array(2048).fill(v);
  const rodar = (d: DetectorDeFala, v: number, ms: number) => { for (let i = 0; i < Math.round((ms * taxa) / 1000 / 2048); i++) d.receber(bloco(v)); };
  it('avisa o começo em até 200 ms e entrega a fala no fim', () => {
    let comecou = 0; let blocos = 0; let recebidos = 0;
    const d = new DetectorDeFala(taxa, () => { blocos++; }, () => { comecou = recebidos; });
    rodar(d, 0.001, 1000);
    while (!comecou && recebidos < 20) { recebidos++; d.receber(bloco(0.2)); }
    expect((comecou * 2048 * 1000) / taxa).toBeLessThanOrEqual(200);
    rodar(d, 0.2, 600); rodar(d, 0.001, 1200);
    expect(blocos).toBe(1);
  });
  it('estalo curto é descartado, para a voz voltar', () => {
    let fala = 0; let fora = 0;
    const d = new DetectorDeFala(taxa, () => { fala++; }, () => undefined, () => { fora++; });
    rodar(d, 0.001, 1000); rodar(d, 0.3, 130); rodar(d, 0.001, 1500);
    expect([fala, fora]).toEqual([0, 1]);
  });
});

it('volta para a pausa anterior, e não para o meio da palavra', () => {
  const taxa = 1000;
  const som = new Float32Array(5000).fill(0.3).fill(0, 2000, 2200);
  const p = voltarParaPausa(som, taxa, 3);
  expect(p).toBeGreaterThanOrEqual(2);
  expect(p).toBeLessThanOrEqual(2.2);
});
