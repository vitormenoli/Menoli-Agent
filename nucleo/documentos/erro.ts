/** O que a pessoa consegue resolver, com o motivo já escrito para ela. O resto vira "não consegui". */
export class ErroDeDocumento extends Error {}
/** O PDF é só a foto das páginas. Quem tiver como mostrar imagens à IA ainda pode ler. */
export class PdfSoDeFotos extends ErroDeDocumento {}
