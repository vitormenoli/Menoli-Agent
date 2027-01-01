import { Input, MATROSKA, MP4, QTFF, UrlSource, WEBM } from 'mediabunny';

/** Abre um vídeo do disco pelo endereço dele, lendo só os pedaços que forem usados. */
export const abrirVideo = (onde: string): Input => new Input({ source: new UrlSource(onde, { maxCacheSize: 32 * 1024 * 1024, getRetryDelay: (vezes) => (vezes < 3 ? 0.5 : null) }), formats: [MP4, QTFF, MATROSKA, WEBM] });
export const NAO_ABRIU = 'Não consegui abrir esse vídeo. Converta para MP4 e tente de novo.';
