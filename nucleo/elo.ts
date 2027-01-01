/**
 * O elo entre o Menoli do celular e o do PC, na mesma rede e sem servidor nenhum no meio.
 *
 * Conectar é uma vez só: os dois trocam chaves públicas e mostram o mesmo número de 6 dígitos. Quem está no meio do caminho
 * precisaria adivinhar esse número antes de ver o do outro lado, porque o PC se compromete com o dele primeiro. A pessoa confere e clica no PC.
 * Depois, cada visita prova que tem o segredo combinado, e tudo que passa vai cifrado: a rede de casa não precisa ser de confiança.
 */
import { DO_CELULAR } from './celular';
import { normalizar } from './texto';

export type Bytes = Uint8Array<ArrayBuffer>;
const s = globalThis.crypto.subtle;
const CURVA = { name: 'ECDH', namedCurve: 'P-256' } as const;
const NONCE = 32;

export const PORTA_DO_ELO = 4730;
export const VERSAO_DO_ELO = 1;
export const PAREAR_VALE_MS = 3 * 60_000;
export const MAX_CELULARES = 5;
/** Uma foto cabe; um vídeo, não. */
export const MAX_CORPO = 12 * 1024 * 1024;

export class ErroDoElo extends Error { constructor(readonly motivo: 'forma' | 'recusado' | 'repetida') { super(motivo); this.name = 'ErroDoElo'; } }

export const paraTexto = (b: Uint8Array): string => {
  let t = '';
  for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(t);
};
export function deTexto(t: unknown, tamanho?: number): Bytes {
  if (typeof t !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(t)) throw new ErroDoElo('forma');
  let b: Bytes;
  try { b = Uint8Array.from(atob(t), (c) => c.charCodeAt(0)); } catch { throw new ErroDoElo('forma'); }
  if (tamanho !== undefined && b.length !== tamanho) throw new ErroDoElo('forma');
  return b;
}
const junta = (...p: Uint8Array[]): Bytes => {
  const tudo = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { tudo.set(x, i); i += x.length; }
  return tudo;
};
const letras = (t: string): Bytes => new TextEncoder().encode(t) as Bytes;
export const sorteio = (n = NONCE): Bytes => crypto.getRandomValues(new Uint8Array(n));

async function mac(chave: Bytes, ...partes: Uint8Array[]): Promise<Bytes> {
  const k = await s.importKey('raw', chave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await s.sign('HMAC', k, junta(...partes)));
}
async function derivar(segredo: Bytes, sal: Bytes, para: string, tamanho = 32): Promise<Bytes> {
  const k = await s.importKey('raw', segredo, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await s.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sal, info: letras(para) }, k, tamanho * 8));
}
/** Compara sem contar, pelo tempo, onde está a diferença. */
export function iguais(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

/** Um par de chaves que vale para uma conversa e nunca é guardado. */
export class Par {
  private constructor(private readonly secreta: CryptoKey, readonly publica: Bytes) {}
  static async novo(): Promise<Par> {
    const p = await s.generateKey(CURVA, false, ['deriveBits']);
    return new Par(p.privateKey, new Uint8Array(await s.exportKey('raw', p.publicKey)));
  }
  async com(publica: Bytes): Promise<Bytes> {
    // O navegador recusa sozinho um ponto que não está na curva.
    try { return new Uint8Array(await s.deriveBits({ name: 'ECDH', public: await s.importKey('raw', publica, CURVA, false, []) }, this.secreta, 256)); } catch { throw new ErroDoElo('forma'); }
  }
}

// ---------------------------------------------------------------- conectar

export const compromisso = (nonce: Bytes, doPc: Bytes, doCelular: Bytes): Promise<Bytes> => mac(nonce, letras('compromisso'), doPc, doCelular);

/** O número que aparece nas duas telas. */
export async function numeroDosDois(doCelular: Bytes, doPc: Bytes, nCelular: Bytes, nPc: Bytes): Promise<string> {
  const r = await mac(nCelular, letras('numero'), doCelular, doPc, nPc);
  return String(new DataView(r.buffer).getUint32(0) % 1_000_000).padStart(6, '0');
}
export const numeroBonito = (n: string): string => n.replace(/^(\d{3})(\d{3})$/, '$1 $2');

/** O que os dois guardam depois do clique. */
export const segredoDosDois = (comum: Bytes, doCelular: Bytes, doPc: Bytes, nCelular: Bytes, nPc: Bytes): Promise<Bytes> => derivar(comum, junta(nCelular, nPc), `menoli-elo-1 par ${paraTexto(doCelular)} ${paraTexto(doPc)}`);

// ---------------------------------------------------------------- cada visita

export const provaDoCelular = (segredo: Bytes, publica: Bytes, nonce: Bytes): Promise<Bytes> => mac(segredo, letras('celular'), publica, nonce);
export const provaDoPc = (segredo: Bytes, doCelular: Bytes, nCelular: Bytes, doPc: Bytes, nPc: Bytes): Promise<Bytes> => mac(segredo, letras('pc'), doCelular, nCelular, doPc, nPc);

/** Um lado da conversa cifrada. Cada mensagem tem um número que só cresce: uma repetida ou fora da ordem não entra. */
export class Tubo {
  private saiu = 0;
  private entrou = 0;
  private constructor(private readonly manda: CryptoKey, private readonly recebe: CryptoKey) {}

  static async abrir(eu: 'celular' | 'pc', segredo: Bytes, comum: Bytes, nCelular: Bytes, nPc: Bytes): Promise<Tubo> {
    const sal = junta(nCelular, nPc);
    const chave = async (de: string, uso: 'encrypt' | 'decrypt') => s.importKey('raw', await derivar(junta(segredo, comum), sal, `menoli-elo-1 ${de}`), 'AES-GCM', false, [uso]);
    const [de, para] = eu === 'celular' ? ['celular', 'pc'] : ['pc', 'celular'];
    return new Tubo(await chave(de!, 'encrypt'), await chave(para!, 'decrypt'));
  }

  private static iv(n: number): Bytes { const b = new Uint8Array(12); new DataView(b.buffer).setBigUint64(4, BigInt(n)); return b; }

  async fechar(m: unknown): Promise<string> {
    const n = ++this.saiu;
    return `${n}.${paraTexto(new Uint8Array(await s.encrypt({ name: 'AES-GCM', iv: Tubo.iv(n) }, this.manda, letras(JSON.stringify(m)))))}`;
  }

  async abrir(linha: string): Promise<unknown> {
    const m = /^(\d{1,15})\.(.+)$/s.exec(linha);
    if (!m) throw new ErroDoElo('forma');
    const n = Number(m[1]);
    if (n <= this.entrou) throw new ErroDoElo('repetida');
    let claro: ArrayBuffer;
    try { claro = await s.decrypt({ name: 'AES-GCM', iv: Tubo.iv(n) }, this.recebe, deTexto(m[2])); } catch { throw new ErroDoElo('recusado'); }
    // Só depois de provado: uma mensagem falsa não pode adiantar a conta. Duas cópias ao mesmo tempo também não passam.
    if (n <= this.entrou) throw new ErroDoElo('repetida');
    this.entrou = n;
    return JSON.parse(new TextDecoder().decode(claro));
  }
}

// ---------------------------------------------------------------- o que o PC guarda e mostra

export interface ConfigElo {
  ligado: boolean;
  /** Ver a tela do PC e mexer nela pelo celular. */
  tela: boolean;
}
export interface EstadoElo {
  /** `ocupada`: outro programa usa a porta. */
  situacao: 'desligado' | 'ligado' | 'ocupada';
  /** Onde o celular acha este PC, na rede de casa. */
  enderecos: string[];
  /** Esperando um celular se apresentar, até esta hora. Zero: não está. */
  ate: number;
  /** Um celular se apresentou: a pessoa confere o número e clica. */
  pedido: { nome: string; numero: string } | null;
  celulares: Array<{ id: string; nome: string; /** Está conversando agora. */ aqui: boolean }>;
}
export const SEM_ELO: EstadoElo = { situacao: 'desligado', enderecos: [], ate: 0, pedido: null, celulares: [] };

/** O que o celular sabe do PC dele. */
export interface EstadoDoMeuPc {
  situacao: 'sem_pc' | 'procurando' | 'conferindo' | 'esperando_pc' | 'chamando' | 'ligado' | 'longe';
  nome: string;
  /** O número para comparar com o do PC, enquanto `conferindo` ou `esperando_pc`. */
  numero: string;
  /** Os que responderam na rede, enquanto não há um escolhido. */
  achados: string[];
  erro: string;
  /** O que a pessoa fala vai para o PC, não para o celular. */
  conversando: boolean;
}
export const SEM_PC: EstadoDoMeuPc = { situacao: 'sem_pc', nome: '', numero: '', achados: [], erro: '', conversando: false };

/** Quem está longe tem o PC inteiro para trabalhar, mas os ajustes dele, as chaves, os plugins e quem ele deixa entrar só mudam na frente dele. */
const NO_PC = new Set([
  'abrir_programa', 'fechar_programa', 'abrir_site', 'abrir_endereco', 'pesquisar', 'abrir_mapa', 'abrir_painel', 'listar_janelas', 'mexer_janela', 'minimizar_tudo', 'mudar_aba', 'fechar_aba', 'controlar_musica',
  'assistir_youtube', 'abrir_teleprompter', 'abrir_criado', 'abrir_arquivo', 'abrir_achado', 'buscar_arquivos', 'achar_por_assunto', 'listar_pasta', 'ler_arquivo', 'arquivos_grandes', 'arquivos_recentes', 'ver_imagem', 'assistir_video',
  'criar_arquivo', 'editar_arquivo', 'criar_pasta', 'mover_arquivo', 'copiar_arquivo', 'renomear_arquivo', 'organizar_arquivos', 'apagar_arquivo', 'editar_imagem', 'estudio', 'criar_som',
  'criar_objetivo', 'ver_objetivos', 'mudar_objetivo', 'ronda', 'o_que_aconteceu', 'adiantar_tarefa', 'trabalho_sozinho', 'anotar_valor', 'caderno', 'painel', 'criar_miniapp', 'miniapp',
  'cortar_silencios', 'medir_silencios', 'fazer_cortes', 'fala_do_video', 'converter_midia', 'mexer_pdf', 'parar_corte', 'marcar_gravacao', 'ver_marcas', 'criar_alarme', 'cronometro', 'rodar_rotina', 'parar_de_gravar', 'parar_de_ver', 'ver_limites', 'marcar_etapas', 'perguntar_com_opcoes',
]);
const NA_TELA_DO_PC = new Set(['ver_tela', 'usar_tela', 'usar_navegador', 'tirar_print']);

export const podePeloElo = (nome: string, c: Pick<ConfigElo, 'tela'>): boolean => DO_CELULAR.has(nome) || NO_PC.has(nome) || (c.tela && NA_TELA_DO_PC.has(nome));

export const AJUDA_PELO_ELO = 'Estou no seu PC. Daqui eu abro e fecho programas, arrumo janelas, controlo a música, procuro, abro e mexo em arquivos, pesquiso e cuido da sua agenda. O que precisa de autorização pergunta aí no celular. Meus ajustes, só na frente do PC.';
export const naoTemPeloElo = (nome: string): string => (NA_TELA_DO_PC.has(nome)
  ? 'Ver e mexer na tela do PC pelo celular está desligado. Para ligar, no PC, abra Configurações, aba Celular.'
  : 'Isso eu só faço com você na frente do PC.');
export const instrucaoDoElo = (c: ConfigElo): string => [
  'Esta conversa vem do aplicativo do celular da pessoa: ela pode estar longe deste computador e não ver o monitor. Tudo que você faz acontece no PC. Diga em uma frase o que aconteceu lá.',
  c.tela ? 'Se ela quiser ver a tela do PC, tire um print: a imagem aparece no celular dela.' : 'Você não vê a tela do PC nesta conversa.',
  'Daqui você não muda os seus ajustes. Se ela pedir, diga que isso é só na frente do PC.',
].join(' ');

// ---------------------------------------------------------------- frases

/** "Abre o OBS no PC" ou "no computador, tira um print". Devolve o pedido sem essa parte. */
export function paraOPc(texto: string): string | null {
  const t = texto.trim();
  const PC = '(?:no|pelo|l[aá] no) (?:meu )?(?:pc|computador|desktop|note(?:book)?)';
  const m = new RegExp(`^${PC}\\s*[,:]?\\s+(.+)$`, 'is').exec(t) ?? new RegExp(`^(.+?)[,]?\\s+${PC}\\s*([.!?]*)$`, 'is').exec(t);
  const resto = m ? `${m[1]!.trim()}${m[2] ?? ''}` : '';
  return resto.replace(/[\s.!?,]/g, '') ? resto : null;
}

/** "Quero falar com o PC", "volta para o celular". */
export function trocaDeLado(texto: string): 'pc' | 'celular' | null {
  const n = normalizar(texto).replace(/[.!?]+$/, '').trim();
  const m = /^(?:(?:quero |deixa eu )?(?:falar|conversar)(?: agora)? com|conecta(?:r)?(?: (?:com|n?o))?|vai (?:para|pra|pro)|volta(?:r)? (?:para|pra|pro)|muda(?:r)? (?:para|pra|pro)) (?:o )?(?:meu )?(pc|computador|celular|telefone)$/.exec(n);
  return m ? (/^(?:pc|computador)$/.test(m[1]!) ? 'pc' : 'celular') : null;
}
