import { describe, expect, it } from 'vitest';
import { apertar, comoUmSo, contarConvertido, ehLeve, interpretarConversao, jaJunto, lerAltura, lerPedaco, lerTamanho, lerUltimos, montarConversao, nomeDoConvertido, planejar, tituloDaConversao, type Conversao, type Original } from '../nucleo/conversao';
import { interpretar } from '../nucleo/intencoes';

const MB = 1_000_000;
const video = (m: Partial<Original> = {}): Original => ({ dura: 600, bytes: 300 * MB, largura: 1920, altura: 1080, fps: 30, video: 'avc', som: 'aac', canais: 2, ...m });
const audio = (m: Partial<Original> = {}): Original => ({ dura: 180, bytes: 30 * MB, largura: 0, altura: 0, fps: 30, video: null, som: 'pcm-s16', canais: 2, ...m });
const c = (m: Partial<Conversao> = {}): Conversao => ({ para: 'mp4', ...m });
/** Quanto o plano daria, em MB. */
const pesa = (o: Original, x: Conversao, aperto = 1): number => { const p = planejar(o, x, aperto), v = p.video, s = p.som; return (((v && v !== 'copiar' ? v.taxa : 0) + (s && s !== 'copiar' ? s.taxa : 0)) * o.dura) / 8 / MB; };

describe('como converter', () => {
  it('não mexe no que já abre em tudo', () => {
    expect(planejar(video(), c())).toEqual({ video: 'copiar', som: 'copiar' });
    expect(planejar(video({ som: 'opus' }), c())).toEqual({ video: 'copiar', som: { taxa: 160_000, canais: 2 } });
    expect(planejar(video(), c({ semSom: true, mesmo: true }))).toEqual({ video: 'copiar', som: null });
    expect(planejar(video(), c({ de: 10, ate: 20, mesmo: true }))).toEqual({ video: 'copiar', som: 'copiar' });
  });
  it('refaz o que não abre em tudo, sem crescer à toa', () => {
    const p = planejar(video({ video: 'vp9', som: 'opus' }), c()).video;
    expect(p).toMatchObject({ largura: 1920, altura: 1080, fps: 30 });
    expect((p as { taxa: number }).taxa).toBeLessThanOrEqual(300 * 8 * MB / 600 * 1.5);
    expect((p as { taxa: number }).taxa).toBeGreaterThan(1_500_000);
  });
  it.each([[20, 60], [20, 600], [16, 180], [18, 800], [8, 30], [500, 7200]])('cabe em %d MB com %d segundos', (ateMb, dura) => {
    const o = video({ dura, bytes: dura * MB });
    expect(pesa(o, c({ ateMb }))).toBeLessThanOrEqual(ateMb);
    expect(pesa(o, c({ ateMb }))).toBeGreaterThan(ateMb * 0.3);
  });
  it('diminui a imagem antes de encher de quadradinhos', () => {
    const lado = (dura: number) => (planejar(video({ dura, bytes: dura * MB }), c({ ateMb: 20 })).video as { altura: number }).altura;
    expect(lado(30)).toBe(1080);
    expect([lado(60), lado(180), lado(600)]).toEqual([720, 540, 240]);
    // Em pé, quem diminui é a largura.
    expect(planejar(video({ largura: 1080, altura: 1920, dura: 180, bytes: 180 * MB }), c({ ateMb: 20 })).video).toMatchObject({ largura: 540, altura: 960 });
  });
  it('a 60 quadros, prefere 30 a uma imagem pequena', () => {
    expect(planejar(video({ dura: 50, fps: 60, bytes: 100 * MB }), c({ ateMb: 20 })).video).toMatchObject({ altura: 1080, fps: 30 });
    expect(planejar(video({ dura: 15, fps: 60, bytes: 100 * MB }), c({ ateMb: 20 })).video).toMatchObject({ altura: 1080, fps: 60 });
  });
  it('diz quanto cabe quando não cabe', () => {
    expect(() => planejar(video({ dura: 7200, bytes: 2000 * MB }), c({ ateMb: 20 }))).toThrow(/Em 20 MB cabem no máximo uns 16:\d\d de vídeo, e isso tem 2:00:00/);
    expect(() => planejar(audio({ dura: 36_000, bytes: 900 * MB }), c({ para: 'mp3', ateMb: 20 }))).toThrow(/cabem no máximo uns 1:20:00 de som/);
  });
  it('o que já cabe fica como está', () => {
    expect(() => planejar(video({ bytes: 10 * MB }), c({ ateMb: 20, mesmo: true }))).toThrow('já cabe');
    expect(planejar(video({ bytes: 10 * MB }), c({ ateMb: 20 }))).toEqual({ video: 'copiar', som: 'copiar' });
    expect(planejar(video({ bytes: 10 * MB, video: 'hevc' }), c({ ateMb: 20, mesmo: true })).video).not.toBe('copiar');
    // Uma imagem menor foi pedida: não é só copiar.
    expect(planejar(video({ dura: 60, bytes: 10 * MB }), c({ ateMb: 20, altura: 720, mesmo: true })).video).toMatchObject({ altura: 720 });
  });
  it('"menor" pesa perto da metade, e "em 720p" muda só a imagem', () => {
    const o = video({ bytes: 600 * MB });
    expect(pesa(o, c({ menor: true }))).toBeLessThan(600 * 0.55);
    expect(planejar(o, c({ altura: 720 }))).toMatchObject({ video: { largura: 1280, altura: 720 }, som: 'copiar' });
    expect(planejar(video({ altura: 480, largura: 854 }), c({ altura: 1080 }))).toEqual({ video: 'copiar', som: 'copiar' });
  });
  it('o som de um vídeo, e de um áudio', () => {
    expect(planejar(video(), c({ para: 'mp3' }))).toEqual({ video: null, som: { taxa: 192_000, canais: 2 } });
    expect(planejar(video(), c({ para: 'm4a' }))).toEqual({ video: null, som: 'copiar' });
    expect(planejar(audio({ canais: 1 }), c({ para: 'ogg' }))).toEqual({ video: null, som: { taxa: 96_000, canais: 1 } });
    expect(planejar(audio(), c({ para: 'wav' }))).toEqual({ video: null, som: { taxa: 0, canais: 2 } });
    expect(planejar(audio({ dura: 3600, bytes: 300 * MB }), c({ para: 'mp3', ateMb: 20 }))).toEqual({ video: null, som: { taxa: 40_000, canais: 1 } });
    expect(() => planejar(video({ som: null, canais: 0 }), c({ para: 'mp3' }))).toThrow('não tem som');
    expect(() => planejar(audio(), c())).toThrow('só tem som');
  });
  it('GIF curto e pequeno', () => {
    expect(planejar(video(), c({ para: 'gif', de: 10, ate: 15 }))).toEqual({ video: { largura: 480, altura: 270, fps: 12, taxa: 0 }, som: null });
    expect(planejar(video({ largura: 1080, altura: 1920 }), c({ para: 'gif', de: 10, ate: 15 })).video).toMatchObject({ largura: 270, altura: 480 });
    expect(() => planejar(video(), c({ para: 'gif' }))).toThrow('até 30 segundos');
    expect((planejar(video(), c({ para: 'gif', de: 0, ate: 5 }), 0.5).video as { largura: number }).largura).toBeLessThan(400);
  });
  it('o trecho tem que existir', () => {
    expect(() => planejar(video({ dura: 60 }), c({ de: 90, ate: 100 }))).toThrow('não chega em 1:30');
    // O limite vale para o trecho, e não para o vídeo inteiro.
    expect(planejar(video({ bytes: 3000 * MB }), c({ ateMb: 20, de: 0, ate: 30 })).video).toMatchObject({ altura: 1080 });
  });
  it('a próxima tentativa sempre aperta', () => {
    expect(apertar(1, 22 * MB, 20)).toBeLessThan(0.9);
    expect(apertar(1, 20.01 * MB, 20)).toBeLessThanOrEqual(0.95);
    expect(pesa(video(), c({ ateMb: 20 }), 0.8)).toBeLessThan(pesa(video(), c({ ateMb: 20 })));
  });
});

describe('o que foi pedido', () => {
  it.each([['20 MB', 20], ['20mb', 20], ['até 1,5 giga', 1500], ['500 kb', 0.5], ['discord', 20], ['Discord Nitro', 500], ['pro zap', 16], ['WhatsApp', 16], ['e-mail', 18], ['10', 10], ['10 MB no discord', 10], ['menor', null], ['', null], ['0', null]])('tamanho %j', (dito, mb) => { expect(lerTamanho(dito)).toBe(mb); });
  it.each([['720p', 720], ['1080', 1080], ['4k', 2160], ['full hd', 1080], ['HD', 720], ['grande', null], ['99999', null]])('altura %j', (dito, lado) => { expect(lerAltura(dito)).toBe(lado); });
  it.each([['0:10 a 0:30', { de: 10, ate: 30 }], ['de 1:20 até 2:00', { de: 80, ate: 120 }], ['a partir de 1:20', { de: 80 }], ['até 0:30', { ate: 30 }], ['os primeiros 10 segundos', { ate: 10 }], ['sem os primeiros 5 segundos', { de: 5 }], ['0:30 a 0:10', null], ['a parte boa', null]])('trecho %j', (dito, t) => { expect(lerPedaco(dito)).toEqual(t); });
  it('junta e recusa o que não faz sentido', () => {
    expect(montarConversao('live.mkv', {})).toEqual({ para: 'mp4' });
    expect(montarConversao('aula.MP4', { ateMb: 20 })).toEqual({ para: 'mp4', ateMb: 20, mesmo: true });
    expect(montarConversao('audio.opus', { menor: true })).toEqual({ para: 'ogg', menor: true, mesmo: true });
    expect(montarConversao('musica.wav', { ateMb: 5 })).toEqual({ para: 'mp3', ateMb: 5 });
    expect(() => montarConversao('musica.mp3', {})).toThrow('já é MP3');
    expect(() => montarConversao('musica.mp3', { para: 'mp4' })).toThrow('só tem som');
    expect(() => montarConversao('aula.mp4', { para: 'mp3', semSom: true })).toThrow('não sobraria');
    expect(() => montarConversao('aula.mp4', { para: 'wav', ateMb: 5 })).toThrow('WAV');
    expect(() => montarConversao('aula.mp4', { de: 20, ate: 10 })).toThrow('depois do começo');
  });
  it('nomes e frases', () => {
    const p = { caminho: '', nome: 'aula.mp4', mesmo: true as const };
    expect(tituloDaConversao({ ...p, para: 'mp4', ateMb: 20 })).toBe('Deixar aula.mp4 com até 20 MB');
    expect(tituloDaConversao({ ...p, para: 'mp4', menor: true, altura: 720 })).toBe('Diminuir aula.mp4, em 720p');
    expect(tituloDaConversao({ ...p, para: 'mp4', semSom: true })).toBe('aula.mp4 sem som');
    expect(tituloDaConversao({ caminho: '', nome: 'aula.mp4', para: 'gif', de: 10, ate: 15 })).toBe('Converter aula.mp4 para GIF de 0:10 a 0:15');
    expect(nomeDoConvertido('aula', { para: 'mp4', de: 10, ate: 20, ateMb: 20 })).toBe('aula - trecho - menor');
    expect(nomeDoConvertido('aula', { para: 'mp3' })).toBe('aula');
    expect(contarConvertido({ nome: 'aula - menor.mp4', para: 'mp4', antes: 250 * 1024 * 1024, depois: 18.94 * 1024 * 1024, dura: 62, largura: 1280, altura: 720, nota: '' })).toBe('**aula - menor.mp4**: 19 MB, 1280x720, 1:02. O original tem 250 MB e continua igual. Está na pasta Menoli, dentro de Vídeos.');
  });
  it('só espera a gravação acabar quando pesa', () => {
    expect([c(), c({ semSom: true }), c({ para: 'mp3', ateMb: 5 })].map(ehLeve)).toEqual([true, true, true]);
    expect([c({ ateMb: 20 }), c({ menor: true }), c({ altura: 720 }), c({ para: 'gif' })].map(ehLeve)).toEqual([false, false, false, false]);
  });
});

describe('as frases, sem IA', () => {
  it.each([
    ['converte o video.mkv pra mp4', { arquivo: 'video.mkv', para: 'mp4' }],
    ['Converte a Live de ontem.mkv para MP4, por favor', { arquivo: 'Live de ontem.mkv', para: 'mp4' }],
    ['passa o audio.ogg para mp3', { arquivo: 'audio.ogg', para: 'mp3' }],
    ['transforma o último vídeo em gif', { arquivo: 'último vídeo', para: 'gif' }],
    ['extrai o áudio do aula.mp4', { arquivo: 'aula.mp4', para: 'mp3' }],
    ['extrai o mp3 do último vídeo', { arquivo: 'último vídeo', para: 'mp3' }],
    ['tira o áudio do aula.mp4 em wav', { arquivo: 'aula.mp4', para: 'wav' }],
    ['tira o som do aula.mp4', { arquivo: 'aula.mp4', sem_som: true }],
    ['deixa o aula.mp4 sem som', { arquivo: 'aula.mp4', sem_som: true }],
    ['deixa o video.mp4 com menos de 10 MB', { arquivo: 'video.mp4', tamanho: '10 mb' }],
    ['deixa o último vídeo com menos de 20 MB pro Discord', { arquivo: 'último vídeo', tamanho: '20 mb' }],
    ['deixa o último vídeo com no máximo 20 megas', { arquivo: 'último vídeo', tamanho: '20 megas' }],
    ['diminui o último vídeo pra caber no discord', { arquivo: 'último vídeo', tamanho: 'discord' }],
    ['comprime o aula.mp4 pro WhatsApp', { arquivo: 'aula.mp4', tamanho: 'whatsapp' }],
    ['diminui o tamanho do aula.mp4', { arquivo: 'aula.mp4', tamanho: 'menor' }],
    ['comprime o vídeo aula.mp4', { arquivo: 'aula.mp4', tamanho: 'menor' }],
    ['coloca o aula.mp4 em 720p', { arquivo: 'aula.mp4', altura: '720p' }],
    ['deixa o aula.mp4 mais leve', { arquivo: 'aula.mp4', tamanho: 'menor' }],
    ['faz um gif do jogo.mp4 de 0:10 a 0:15', { arquivo: 'jogo.mp4', para: 'gif', trecho: '0:10 a 0:15' }],
    ['converte o live.mkv pra mp4 em 720p com até 50 mb', { arquivo: 'live.mkv', para: 'mp4', altura: '720p', tamanho: '50 mb' }],
  ])('%s', (dito, args) => {
    expect(interpretarConversao(dito)).toEqual({ acao: 'converter_midia', args });
    expect(interpretar(dito, new Date(2027, 0, 1, 12))).toEqual({ acao: 'converter_midia', args });
  });
  it.each(['converte 10 dólares para reais', 'converte a foto.png para jpg', 'diminui o volume do video.mp4', 'deixa o aula.mp4 com 10 minutos', 'coloca o video.mp4 no navegador', 'passa o video.mp4 para a pasta Aulas', 'converte o relatorio.docx pra pdf', 'diminui o brilho', 'faz um gif de um gato', 'coloca o aula.mp4', 'tira o som', 'deixa o monitor em 1080p', 'converte a.mkv e b.mkv pra mp4', 'extrai o texto do aula.pdf', 'transforma esse vídeo em um podcast', 'coloca o último vídeo pro Discord'])('não é com ele: %s', (dito) => { expect(interpretarConversao(dito)).toBeNull(); });
});

describe('juntar em um só', () => {
  it('conta os vários como um: soma o tempo, e a imagem é do tamanho da primeira', () => {
    const um = comoUmSo([video({ dura: 60, bytes: 30 * MB }), video({ dura: 30, bytes: 60 * MB, largura: 1080, altura: 1920, fps: 60.2, som: null, canais: 0 })]);
    expect(um).toEqual({ dura: 90, bytes: 180 * MB, largura: 1920, altura: 1080, fps: 60, video: 'juntos', som: 'juntos', canais: 2 });
    // Para caber em um tamanho, vale o que eles pesam de verdade.
    expect(comoUmSo([video({ dura: 60, bytes: 30 * MB }), video({ dura: 30, bytes: 60 * MB })], true).bytes).toBe(90 * MB);
    // Nunca é só copiar: cada um pode ter um formato.
    expect(planejar(um, c())).toMatchObject({ video: { largura: 1920, altura: 1080, fps: 60 }, som: { canais: 2 } });
    expect(pesa(um, c({ ateMb: 20 }))).toBeLessThanOrEqual(20);
    expect(comoUmSo([video({ fps: 120 }), video()]).fps).toBe(60);
    expect(planejar(comoUmSo([video({ som: null }), video({ som: null })]), c())).toMatchObject({ som: null });
  });
  it('só áudios também, e os dois misturados não', () => {
    expect(planejar(comoUmSo([audio(), audio({ canais: 1, som: 'mp3' })]), c({ para: 'mp3' }))).toEqual({ video: null, som: { taxa: 192_000, canais: 2 } });
    expect(() => comoUmSo([video(), audio()])).toThrow('Junte só vídeos, ou só áudios.');
  });
  it('recusa antes de abrir o que não dá', () => {
    expect(montarConversao('a.mp4', {}, ['b.mkv'])).toEqual({ para: 'mp4' });
    expect(montarConversao('a.mp3', {}, ['b.wav'])).toEqual({ para: 'mp3' });
    expect(montarConversao('a.mp4', { para: 'mp3' }, ['b.mkv'])).toEqual({ para: 'mp3' });
    expect(() => montarConversao('a.mp4', {}, ['b.mp3'])).toThrow('Junte só vídeos, ou só áudios.');
    expect(() => montarConversao('a.mp4', { para: 'gif' }, ['b.mp4'])).toThrow('Junte em MP4');
    expect(() => montarConversao('a.mp4', { de: 10 }, ['b.mp4'])).toThrow('Apare cada um antes');
    expect(() => montarConversao('a.mp4', {}, Array<string>(20).fill('b.mp4'))).toThrow('até 20');
    expect(montarConversao('a.mp4', {}, Array<string>(19).fill('b.mp4'))).toEqual({ para: 'mp4' });
  });
  it('nomes e frases', () => {
    const p = { caminho: '', nome: 'intro.mp4', para: 'mp4' as const }, mais = [{ caminho: '', nome: 'aula.mkv' }];
    expect(tituloDaConversao({ ...p, mais })).toBe('Juntar intro.mp4 e aula.mkv');
    expect(tituloDaConversao({ ...p, mais: [...mais, ...mais], ateMb: 16, semSom: true })).toBe('Juntar 3 vídeos, a partir de intro.mp4, com até 16 MB, sem som');
    expect([nomeDoConvertido('intro', p, true), nomeDoConvertido('intro', { ...p, ateMb: 16 }, true)]).toEqual(['intro - junto', 'intro - junto - menor']);
    expect(['intro - junto.mp4', 'intro - junto (2).mp4', 'tudo junto.mp4', 'intro.mp4'].map(jaJunto)).toEqual([true, true, false, false]);
    expect(contarConvertido({ nome: 'intro - junto.mp4', para: 'mp4', antes: 9, depois: 2048, dura: 10, largura: 640, altura: 360, juntou: 3, nota: '' })).toBe('**intro - junto.mp4**: 2 KB, 640x360, 0:10. Juntei 3, e eles continuam iguais. Está na pasta Menoli, dentro de Vídeos.');
  });
  it.each([['últimos 3 vídeos', { quantos: 3, som: false }], ['os dois últimos áudios', { quantos: 2, som: true }], ['minhas últimas 4 gravações', { quantos: 4, som: false }], ['último vídeo', null], ['últimos 1 vídeos', null], ['últimos 50 vídeos', null], ['vídeos', null]])('%s', (dito, u) => { expect(lerUltimos(dito)).toEqual(u); });
  it.each([
    ['junta o intro.mp4 com o aula.mkv', { arquivo: 'intro.mp4', juntar: 'aula.mkv' }],
    ['junta o intro.mp4, o meio da aula.webm e o final.mkv em um só', { arquivo: 'intro.mp4', juntar: 'meio da aula.webm; final.mkv' }],
    ['Une os vídeos parte 1.mp4 e parte 2.mp4, por favor', { arquivo: 'parte 1.mp4', juntar: 'parte 2.mp4' }],
    ['emenda o a.wav com o b.mp3 em mp3', { arquivo: 'a.wav', juntar: 'b.mp3', para: 'mp3' }],
    ['junta os últimos 3 vídeos em um só', { arquivo: 'últimos 3 vídeos' }],
    ['junta os dois últimos áudios em mp3', { arquivo: 'dois últimos áudios', para: 'mp3' }],
  ])('%s', (dito, args) => {
    expect(interpretarConversao(dito)).toEqual({ acao: 'converter_midia', args });
    expect(interpretar(dito, new Date(2027, 0, 1, 12))).toEqual({ acao: 'converter_midia', args });
  });
  it.each(['junta os pdfs a.pdf e b.pdf', 'junta o aula.mp4', 'junta as fotos a.png e b.png', 'junta o intro.mp4 com a música', 'junta tudo', 'cola o texto', 'junta o a.mp4 com o b.pdf', 'une as duas listas'])('não é com ele: %s', (dito) => { expect(interpretarConversao(dito)).toBeNull(); });
});
