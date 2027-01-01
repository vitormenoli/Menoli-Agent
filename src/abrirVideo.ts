import { ADTS, FLAC, Input, MATROSKA, MP3, MP4, OGG, QTFF, UrlSource, WAVE, WEBM } from 'mediabunny';

/** Abre um vídeo ou um áudio do disco pelo endereço dele, lendo só os pedaços que forem usados. */
export const abrirVideo = (onde: string): Input => new Input({ source: new UrlSource(onde, { maxCacheSize: 32 * 1024 * 1024, getRetryDelay: (vezes) => (vezes < 3 ? 0.5 : null) }), formats: [MP4, QTFF, MATROSKA, WEBM, MP3, WAVE, OGG, FLAC, ADTS] });
export const NAO_ABRIU = 'Não consegui abrir esse arquivo. Converta para MP4, ou para MP3 se for só som, e tente de novo.';
