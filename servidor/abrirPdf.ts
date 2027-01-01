/** A biblioteca de PDF é grande e quase nunca é usada, então mora em um arquivo só dela e abre quando alguém pede. O endereço é a partir daqui: no pacote, os dois ficam lado a lado. */
export const abrirPdf = (): Promise<typeof import('./pdf')> => import('./pdf.js');
