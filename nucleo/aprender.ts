import { nomeDaJanela, soAPessoaFecha, type Janela } from './ferramentas/janelas';
import { ErroFerramenta } from './ferramentas/registro';
import { interpretarVarios, SITES, type Pedido } from './intencoes';
import { MAX_PASSOS, SO_A_PESSOA } from './rotinas';
import { limparPontas, normalizar, semGentileza } from './texto';

export type EtapaDeAprender = 'parado' | 'pedido' | 'olhando' | 'revisar';
export interface EstadoAprender { etapa: EtapaDeAprender; passos: string[]; /** Janelas que ele não olhou, sem dizer quais. */ pulei: number; aviso: string }
export const SEM_APRENDER: EstadoAprender = { etapa: 'parado', passos: [], pulei: 0, aviso: '' };

/** `segredo`: senhas, banco ou a lista da pessoa. Quem lista já tira o título e o nome dela. */
export type JanelaVista = Janela & { segredo?: boolean };

interface Passo { texto: string; tipo: 'programa' | 'dentro' | 'manual'; /** Programa de onde veio. */ de: string }

export const MAX_OLHANDO = 10 * 60_000;
const MAX_PEDIDO = 2 * 60_000;
const NAVEGADOR = /^(?:chrome|msedge|firefox|brave|opera|vivaldi)$/;
const PAGINA_VAZIA = /^(?:nova guia|nova aba|new tab|pagina inicial|sem titulo|untitled|about:blank)?$/;
const SO_O_EXPLORADOR = /^(?:explorador de arquivos|file explorer|inicio|home|este computador|this pc)?$/;
/** Só tipos que abrem em um programa. Script e executável ficam de fora: o nome vem do título de uma janela. */
const DOCUMENTO = /^[*●•\s]*([\p{L}\p{N}][\p{L}\p{N} _.()-]{0,58}\.(?:docx?|xlsx?|pptx?|pdf|txt|md|csv|od[tsp]|rtf|png|jpe?g|gif|webp|psd|mp3|wav|mp4|mov|mkv))$/iu;

/** "Downloads e mais 2 guias", "Página e mais 3 páginas": o Explorador e o Edge contam as outras abas no título. */
const MAIS_ABAS = /\s(?:e (?:mais |outras? )?\d+ (?:outras? )?(?:guias?|abas?|p[áa]ginas?)|and \d+ (?:more|other) (?:tabs?|pages?))$/iu;
const partes = (titulo: string): string[] => titulo.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').split(/\s[-–—|•]\s/).map((x) => x.replace(MAIS_ABAS, '').trim()).filter(Boolean);
const artigo = (nome: string): string => (/a$/i.test(nome.split(' ')[0]!) ? 'a' : 'o');
const manual = (texto: string, de: string): Passo => ({ texto: `${SO_A_PESSOA} ${texto.replace(/[;"“”\s]+/g, ' ').trim().slice(0, 120).trim()}`, tipo: 'manual', de });

/** O Explorador pode mostrar o caminho inteiro no título. */
const PASTA = /^[A-Z]:\\(?:[\p{L}\p{N} _.()&+'-]{1,80}(?:\\[\p{L}\p{N} _.()&+'-]{1,80}){0,8})?$/iu;

/** Só vale se as regras lerem a frase de volta exatamente do mesmo jeito. Um título estranho não pode virar outro pedido. */
function volta(frase: string, acao: string, valor: string): boolean {
  if (!/^[\p{L}\p{N} _.()&+'-]{1,60}$/u.test(valor) && !(acao === 'abrir_arquivo' && PASTA.test(valor))) return false;
  const p = interpretarVarios(frase, new Date(), false);
  return p?.length === 1 && p[0]!.acao === acao && normalizar(String(Object.values(p[0]!.args)[0] ?? '')) === normalizar(valor);
}

export function passoDaJanela(j: Janela): Passo {
  const de = nomeDaJanela(j);
  const proc = normalizar(j.processo);
  const abrir = `abre ${artigo(de)} ${de}`;
  const programa: Passo = de.length <= 40 && volta(abrir, 'abrir_programa', de) ? { texto: abrir, tipo: 'programa', de } : manual(`abrir ${de}`, de);
  const t = partes(j.titulo);
  if (NAVEGADOR.test(proc)) {
    const pagina = t.filter((x, i) => i === 0 ? !/^(?:google chrome|microsoft edge|mozilla firefox|firefox|brave|opera|vivaldi)$/i.test(x) : !/^(?:google chrome|microsoft edge|mozilla firefox|firefox|brave|opera|vivaldi|pessoal|personal)$/i.test(x)).map((x) => x.replace(/^\(\d+\+?\)\s*/, ''));
    if (PAGINA_VAZIA.test(normalizar(pagina.join(' ')))) return programa;
    const site = [pagina.at(-1)!, pagina[0]!].find((x) => Object.hasOwn(SITES, normalizar(x)));
    if (site && volta(`abre o ${site}`, 'abrir_site', site)) return { texto: `abre o ${site}`, tipo: 'dentro', de };
    return manual(`abrir no navegador a página ${pagina.join(' - ').slice(0, 80)}`, de);
  }
  if (proc === 'explorer') {
    const pasta = t[0] ?? '';
    if (SO_O_EXPLORADOR.test(normalizar(pasta))) return programa;
    return volta(`abre a pasta ${pasta}`, 'abrir_arquivo', pasta) ? { texto: `abre a pasta ${pasta}`, tipo: 'dentro', de } : manual(`abrir a pasta ${pasta}`, de);
  }
  for (const x of [t[0], t.at(-1)]) {
    const nome = DOCUMENTO.exec(x ?? '')?.[1];
    if (nome && volta(`abre o arquivo ${nome}`, 'abrir_arquivo', nome)) return { texto: `abre o arquivo ${nome}`, tipo: 'dentro', de };
  }
  return programa;
}

function passoDeFechar(j: Janela): Passo {
  const de = nomeDaJanela(j);
  const frase = `fecha ${artigo(de)} ${de}`;
  return !soAPessoaFecha(j) && volta(frase, 'fechar_programa', de) ? { texto: frase, tipo: 'programa', de } : manual(`fechar ${de}`, de);
}

interface Fontes { listar(): Promise<JanelaVista[]>; mudou(): void; agora?(): number }

/**
 * Anota uma tarefa enquanto a pessoa faz, só pela lista de janelas: qual abriu, qual veio para a frente e qual fechou.
 * Não vê teclas, cliques, área de transferência nem a imagem da tela. Tudo fica na memória até a pessoa salvar.
 */
export class Aprendiz {
  private etapa: EtapaDeAprender = 'parado';
  private passos: Passo[] = [];
  private segredos = new Set<string>();
  private aviso = '';
  private desde = 0;
  private abertas = new Map<string, { j: JanelaVista; faltou: number }>();
  private noInicio = new Set<string>();
  /** Janelas que já estavam abertas ou já vieram para a frente. */
  private jaVistas = new Set<string>();
  private ultima = '';
  private anotada = '';
  private falhas = 0;
  private lendo = false;
  /** Muda a cada começo e a cada fim, para uma leitura atrasada não entrar na sessão errada. */
  private vez = 0;

  constructor(private readonly f: Fontes) {}

  private agora(): number { return this.f.agora?.() ?? Date.now(); }
  estado(): EstadoAprender { return { etapa: this.etapa, passos: this.passos.map((p) => p.texto), pulei: this.segredos.size, aviso: this.aviso }; }

  private ir(etapa: EtapaDeAprender, aviso = ''): void {
    this.vez++;
    this.etapa = etapa;
    this.aviso = aviso;
    this.desde = this.agora();
    this.abertas.clear();
    this.noInicio.clear();
    this.jaVistas.clear();
    this.f.mudou();
  }

  /** Só mostra o cartão. Quem começa é o clique da pessoa. */
  pedir(): void {
    if (this.etapa === 'olhando') throw new ErroFerramenta('Já estou aprendendo. Diga "pronto" quando terminar.');
    if (this.etapa === 'revisar') throw new ErroFerramenta('Ainda tem uma tarefa esperando na tela. Salve ou descarte antes de começar outra.');
    this.ir('pedido');
  }

  async comecar(): Promise<void> {
    if (this.etapa !== 'pedido') return;
    const vez = this.vez;
    let lista: JanelaVista[];
    try { lista = await this.janelas(); } catch (e) {
      if (vez === this.vez) this.ir('parado');
      throw e instanceof ErroFerramenta ? e : new ErroFerramenta('Não consegui ver as janelas agora. Tente de novo.');
    }
    if (vez !== this.vez) return;
    this.passos = [];
    this.segredos.clear();
    this.falhas = 0;
    this.ir('olhando');
    for (const j of lista) { this.abertas.set(j.id, { j, faltou: 0 }); this.noInicio.add(nomeDaJanela(j)); this.jaVistas.add(j.id); }
    // O que já estava atrás do Menoli aparece sozinho quando ele sai da frente: não é um passo.
    const frente = lista.find((j) => !j.minimizada);
    this.ultima = this.anotada = frente ? marca(frente) : '';
  }

  private async janelas(): Promise<JanelaVista[]> { return (await this.f.listar()).filter((j) => !/^(?:menoli|electron)$/i.test(j.processo)); }

  async tique(): Promise<void> {
    if (this.etapa === 'pedido' && this.agora() - this.desde > MAX_PEDIDO) return this.ir('parado');
    if (this.etapa !== 'olhando' || this.lendo) return;
    if (this.agora() - this.desde > MAX_OLHANDO) return this.terminar('Parei depois de 10 minutos.');
    this.lendo = true;
    const vez = this.vez;
    try {
      const lista = await this.janelas();
      if (vez !== this.vez) return;
      this.falhas = 0;
      const antes = this.passos.length + this.segredos.size + this.passos.map((p) => p.texto).join('\n').length;
      this.comparar(lista);
      if (this.etapa === 'olhando' && antes !== this.passos.length + this.segredos.size + this.passos.map((p) => p.texto).join('\n').length) this.f.mudou();
    } catch {
      if (vez === this.vez && ++this.falhas >= 3) this.terminar('Parei porque o Windows não respondeu sobre as janelas.');
    } finally { this.lendo = false; }
  }

  private comparar(lista: JanelaVista[]): void {
    const ids = new Set(lista.map((j) => j.id));
    for (const [id, v] of this.abertas) {
      if (ids.has(id)) { v.faltou = 0; continue; }
      if (++v.faltou < 2) continue;
      this.abertas.delete(id);
      if (!v.j.segredo && !v.j.protegida && !lista.some((j) => nomeDaJanela(j) === nomeDaJanela(v.j))) this.fechou(v.j);
    }
    for (const j of lista) this.abertas.set(j.id, { j, faltou: 0 });
    const frente = lista.find((j) => !j.minimizada);
    const m = frente ? marca(frente) : '';
    // Duas leituras iguais: uma janela que só passou não conta.
    if (m !== this.ultima) { this.ultima = m; return; }
    if (!frente || m === this.anotada) return;
    const deAntes = lista.find((j) => j.id === this.anotada.split('\n')[0]);
    this.anotada = m;
    // A da frente fechou ou foi minimizada: a que estava atrás apareceu sozinha, ninguém abriu.
    const sozinha = this.jaVistas.has(frente.id) && (!deAntes || deAntes.minimizada);
    this.jaVistas.add(frente.id);
    if (sozinha) return;
    if (frente.segredo) this.segredos.add(frente.id);
    else if (!frente.protegida) this.anotar(passoDaJanela(frente));
  }

  private anotar(p: Passo): void {
    if (this.passos.some((x) => x.texto === p.texto || (p.tipo === 'programa' && x.de === p.de))) return;
    const ultimo = this.passos.at(-1);
    // "Abre o Word" e logo "abre o arquivo X": o segundo já abre o primeiro.
    if (p.tipo === 'dentro' && ultimo?.tipo === 'programa' && ultimo.de === p.de && ultimo.texto.startsWith('abre ')) this.passos.pop();
    this.passos.push(p);
    if (this.passos.length >= MAX_PASSOS) this.terminar(`Parei em ${MAX_PASSOS} passos, o máximo de uma rotina.`);
  }

  private fechou(j: Janela): void {
    const de = nomeDaJanela(j);
    // Abriu e fechou no meio da tarefa: não sobra nada para repetir.
    this.passos = this.passos.filter((p) => p.de !== de);
    if (this.noInicio.has(de)) this.anotar(passoDeFechar(j));
  }

  terminar(aviso = ''): void {
    if (this.etapa !== 'olhando') throw new ErroFerramenta('Não estou aprendendo nenhuma tarefa agora.');
    if (this.passos.length) return this.ir('revisar', aviso);
    this.ir('parado');
  }

  /** O que a pessoa escreveu na tela, no lugar do que ele anotou. */
  corrigir(passos: unknown): void {
    if (this.etapa !== 'revisar' || !Array.isArray(passos)) return;
    this.passos = passos.filter((p): p is string => typeof p === 'string').map((p) => p.replace(/[\p{Cc};]+/gu, ' ').trim().slice(0, 300)).filter(Boolean).slice(0, MAX_PASSOS).map((texto) => ({ texto, tipo: 'manual', de: '' }));
    this.f.mudou();
  }

  descartar(): void {
    if (this.etapa === 'parado') return;
    this.passos = [];
    this.segredos.clear();
    this.ir('parado');
  }
}

const marca = (j: Janela): string => `${j.id}\n${j.titulo}`;

const COMECAR = /^(?:aprend[ae]|observ[ae]|presta atencao|preste atencao)(?: (?:em mim|comigo|isso|nisso|isto|olhando|vendo|uma (?:tarefa|rotina)(?: nova)?|agora))*(?: ?(?:n?o que|como|enquanto) eu (?:vou fazer|faco|fizer|estou fazendo)(?: isso| agora| aqui)?)?$/;
/** "Aprende como eu exporto o vídeo": a tarefa vem dita, e não muda o que se faz agora. */
const COMECAR_COM = /^aprend[ae] (?:olhando )?como (?:que )?eu (?!(?:gosto|prefiro|quero|falo|penso|acho|costumo|chamo)\b)\p{L}{3,}o\b/u;
const ENSINAR = /^(?:(?:eu )?(?:vou|quero|deixa eu) )te ensinar(?: (?:uma (?:coisa|tarefa|rotina)(?: nova)?|como (?:se )?faz(?: isso)?|isso))?$/;
const ACABOU = /^(?:(?:ta |esta )?pronto|prontinho|(?:ja )?(?:terminei|acabei)|(?:e|era) (?:so )?isso|(?:pode )?para(?:r)? de (?:olhar|aprender|observar))$/;
const LARGA = /^(?:descarta|esquece|cancela|joga fora)(?: (?:isso|tudo|essa tarefa|os passos|o que (?:voce )?aprendeu))?$/;

/** Fora de hora, "pronto" e "salva como" são de outra conversa. */
export function pedidoDeAprender(texto: string, etapa: EtapaDeAprender): Pedido | null {
  const t = semGentileza(limparPontas(texto.normalize('NFC')), true);
  const n = normalizar(t);
  if (COMECAR.test(n) || COMECAR_COM.test(n) || ENSINAR.test(n)) return { acao: 'aprender_olhando', args: { fazer: 'comecar' } };
  if (etapa === 'olhando' && ACABOU.test(n)) return { acao: 'aprender_olhando', args: { fazer: 'terminar' } };
  if (etapa !== 'parado' && LARGA.test(n)) return { acao: 'aprender_olhando', args: { fazer: 'descartar' } };
  const nome = etapa === 'revisar' ? /^(?:pode )?(?:salv|guard|cham)(?:a|e|ar)\s+(?:(?:isso|essa|esta|ela|a tarefa|a rotina|de|como|com o nome(?: de)?)\s+)*(.{2,40})$/i.exec(t)?.[1] : undefined;
  return nome ? { acao: 'salvar_aprendido', args: { nome: limparPontas(nome) } } : null;
}
