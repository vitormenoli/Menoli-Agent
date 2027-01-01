import { existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { conferirImagens } from '../nucleo/anexos';
import { duracaoDe, ehFeminino, escolherModelo, FAZERES, formaDaFoto, FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MAX_LETRA, medidasDoVideo, modeloDeImagem, modeloDeSom, modeloDeVideo, modeloDoEstudio, ONDE_FICA, oQueE, oQueSai, temPartida, tipoDo, tipoDoModelo, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio } from '../nucleo/atelie';
import { caprichar } from '../nucleo/caprichar';
import { escreverCenas, MAX_ESTILO } from '../nucleo/cenas';
import { ferramentasDoEstudio, type Atelie, type Partida } from '../nucleo/ferramentas/atelie';
import { ErroFerramenta, type Contexto, type Ferramenta } from '../nucleo/ferramentas/registro';
import { ferramentaDeSom } from '../nucleo/ferramentas/som';
import { contarCortes, ferramentaDeCortes, quantosCortes } from '../nucleo/ferramentas/cortes';
import { ferramentaDeConversao } from '../nucleo/ferramentas/conversao';
import { contarFala, ferramentaDeFala, ficouPronto, tituloDaFala } from '../nucleo/ferramentas/fala';
import { acharPeloAssunto, escreverTextos, IDIOMAS, lerFazer, MAX_IDIOMAS, traduzirLinhas, type PedidoDeFala } from '../nucleo/falado';
import { escreverNotas } from '../nucleo/notas';
import { ALTURAS, contarConvertido, lerTamanho, MAX_JUNTAR, montarConversao, tituloDaConversao, ErroDeConversao, type PedidoDeConversao } from '../nucleo/conversao';
import { acharMomentos, frasesDe, lerHora, lerQuadro, CORTES_DE_COSTUME, MAX_CORTES, MAX_TRECHO_S, type PedidoDeCortes } from '../nucleo/cortes';
import { pedacoPara } from '../nucleo/reuniao';
import { ehSom, VIDEOS, type Foto } from '../nucleo/midia';
import { MAX_FUNDOS, separarFundos } from '../nucleo/filmagem';
import { caberNaNarracao, MAX_PESSOAS } from '../nucleo/narracao';
import { normalizar } from '../nucleo/texto';
import { EH_MUSICA, lerTrilha, VOLUMES } from '../nucleo/trilha';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import type { Provedor } from '../nucleo/provedores/tipos';
import type { Config } from '../nucleo/tipos';
import { EstudioDoPc, type OpcoesDoEstudio } from './atelie';
import { Escutas } from './escutas';
import { COLADA, type ImagensDaConversa } from './ferramentas/imagens';
import type { MidiaDoPc } from './midia';
import type { MusicasDoPc } from './musicas';
import type { VideosDoPc } from './videos';

type Pedido = Extract<DoCliente, { tipo: 'atelie' }>;
/** A tela mostra o andamento, e mais do que isto por segundo ninguém vê. */
const MOSTRAR_MS = 250;

export interface PartesDoEstudio {
  config(): Readonly<Config>;
  usar(modelo: ModeloDoEstudioId): Promise<void>;
  pastaDados: string;
  saida: OpcoesDoEstudio['saida'];
  pc: OpcoesDoEstudio['pc'];
  nuvem: boolean;
  midia: Pick<MidiaDoPc, 'achar' | 'editar' | 'emMp4' | 'filmar' | 'misturar' | 'escutar' | 'recortar' | 'converter'>;
  videos: VideosDoPc;
  /** A escuta do PC já foi baixada. */
  temEscuta(): boolean;
  /** O que ele ouve de um vídeo pode ficar guardado neste PC. */
  podeGuardar(): boolean;
  musicas: Pick<MusicasDoPc, 'listar' | 'achar'>;
  imagens: ImagensDaConversa;
  lixeira(caminhos: string[]): Promise<void>;
  /** No programa padrão da pessoa. */
  abrir(caminho: string): Promise<void>;
  emitir(m: DoServidor): void;
  /** O quadro de tarefas e o resto do retrato. */
  mudou(): void;
  /** Um arquivo novo no disco. `solto`: nenhum pedido da conversa está esperando por ele. */
  salvou(caminho: string): void;
  lembrar(t: TrabalhoDoEstudio, caminhos: string[]): void;
  /** A IA em uso, para escrever a descrição. Nulo quando não há nenhuma. */
  ia(): Provedor | null;
  /** Essa IA roda na internet, e então lê muito mais de uma vez. */
  iaDeFora(): boolean;
  placa: Pick<OpcoesDoEstudio, 'liberar' | 'devolver'>;
  narrar?: NonNullable<Atelie['narrar']> & NonNullable<OpcoesDoEstudio['narrar']>;
  /** Só nos testes. */
  motor?: Partial<Pick<OpcoesDoEstudio, 'medir' | 'abrir' | 'modelos' | 'motor' | 'motorDeSom' | 'agora'>>;
}

/** Na tela quem escolhe a música é a pessoa, com um clique, como em uma janela de abrir arquivo. Na conversa valem as pastas liberadas. */
const DA_PESSOA = { acessoArquivos: 'pc' as const, pastasBusca: [] };
/** A legenda de uma narração vai junto com ela. */
const comALegenda = (c: string): string[] => { const srt = c.replace(/\.(?:wav|mp4)$/i, '.srt'); return srt !== c && existsSync(srt) ? [c, srt] : [c]; };

/** Uma foto que a pessoa escolheu no computador. A tela já refez em JPEG. */
const imagemDaTela = (v: unknown): { dados: string } | undefined => conferirImagens([Object(v).dados])?.[0];

/** O Estúdio inteiro: o que trabalha, as ferramentas da conversa e o que a tela manda. */
export class Estudio {
  readonly trabalho: EstudioDoPc;
  readonly ferramentas: Ferramenta[];
  private readonly escutas: Escutas;
  private relogio: NodeJS.Timeout | undefined;
  private vivos = '';
  /** Um quadro de cada vídeo que acabou de sair, para a conversa. */
  private readonly minis = new Map<string, string>();

  constructor(private readonly o: PartesDoEstudio) {
    const escutas = this.escutas = new Escutas({ pasta: join(o.pastaDados, 'escutas'), pode: () => o.podeGuardar(), ouvir: (c, trecho, sinal, andou) => o.midia.escutar(c, trecho, sinal, andou) });
    /** Quanto a IA em uso lê de uma vez. */
    const comIa = <T>(fazer: (ia: Provedor, max: number) => Promise<T>): Promise<T> | null => { const ia = o.ia(); return ia && fazer(ia, pedacoPara(o.iaDeFora())); };
    this.trabalho = new EstudioDoPc({
      pasta: () => o.config().atelie.pasta || join(o.pastaDados, 'estudio'), saida: o.saida, mudou: () => this.mostrar(), salvou: (c, mini) => this.salvou(c, mini), descartar: (c) => o.lixeira([c]), emMp4: (avi, sinal) => o.midia.emMp4(avi, sinal), filmar: (p, sinal, andou) => o.midia.filmar(p, sinal, andou), misturar: (p, bytes, sinal) => o.midia.misturar(p, bytes, sinal), musicas: () => o.musicas.listar(DA_PESSOA), sozinho: (t, c, cenas) => void this.contarSozinho(t, c, cenas),
      escutar: escutas.ouvir, ouvidos: () => escutas.quantas(), recortar: (c, r, sinal, andou) => o.midia.recortar(c, r, sinal, andou), converter: (c, p, destino, sinal, andou) => o.midia.converter(c, p, destino, sinal, andou), temEscuta: () => o.temEscuta(), videos: () => o.videos.listar(DA_PESSOA),
      acharMomentos: async (frases, quantos, assunto, sinal, andou) => comIa((ia, max) => acharMomentos(ia, frases, { quantos, assunto, max }, sinal, andou)),
      daFala: {
        notas: (frases, sinal, andou) => comIa((ia, max) => escreverNotas(ia, frases, max, sinal, andou)),
        textos: (frases, dura, sinal, andou) => comIa((ia, max) => escreverTextos(ia, frases, dura, max, sinal, andou)),
        traduzir: (linhas, idioma, sinal, andou) => comIa((ia) => traduzirLinhas(ia, linhas, idioma, sinal, andou)),
        procurar: (frases, procura, sinal, andou) => comIa((ia, max) => acharPeloAssunto(ia, frases, procura, max, sinal, andou)),
      },
      escreverCenas: async (partes, p, sinal) => { const ia = o.ia(); if (!ia) throw new Error('sem IA'); return escreverCenas(ia, partes, { forma: p.forma, estilo: p.cenas!.estilo, soIngles: modeloDeImagem(p.cenas!.modelo)?.soIngles === true }, sinal); },
      pc: o.pc, nuvem: o.nuvem, tempos: join(o.pastaDados, 'estudio-tempos.json'), ...o.placa, ...(o.narrar ? { narrar: o.narrar } : {}), ...o.motor,
    });
    const e = this.trabalho;
    const para: Atelie = {
      existe: e.existe, nuvem: o.nuvem, medir: async () => { await e.medir(); return e.aMaquina; }, instalados: () => e.instalados(), preferido: () => { const { modelo: imagem, video, musica, efeito } = o.config().atelie; return { imagem, video, musica, efeito }; }, usar: (id) => o.usar(id),
      partida: (qual, ctx, para) => this.partida(qual, ctx, para), pedir: (p, colada) => e.pedir(p, colada ? { colada: Buffer.from(colada, 'base64') } : {}), quantoLeva: (id, vezes) => e.quantoLeva(id, vezes), foto: (c) => this.foto(c), lixeira: (cs) => o.lixeira(cs.flatMap(comALegenda)), ...(o.narrar ? { narrar: o.narrar } : {}), fundos: (dito, ctx) => this.fundos(dito, ctx), trilha: (dito) => this.trilha(dito),
      mostrar: (ver) => { void e.olhar(); o.emitir({ tipo: 'abrir_atelie', ver }); }, pararTudo: () => e.pararTudo(), semIa: () => o.ia() === null,
    };
    const dosVideos = { temEscuta: () => o.temEscuta(), achar: async (dito: string, som = false) => { const caminho = await o.videos.achar(dito, o.config(), som); return { caminho, nome: basename(caminho) }; }, ultimos: async (quantos: number, som: boolean) => (await o.videos.ultimos(quantos, som, o.config())).map((caminho) => ({ caminho, nome: basename(caminho) })) };
    this.ferramentas = [...ferramentasDoEstudio(para), ferramentaDeSom(para), ferramentaDeCortes(para, dosVideos), ferramentaDeConversao(para, dosVideos), ferramentaDeFala(para, {
      ...dosVideos, frases: async (c) => { const g = await escutas.guardada(c); return g && frasesDe(g.palavras); },
      async *todas() { for await (const g of escutas.todas()) if (await o.videos.pode(g.caminho, o.config())) yield { nome: basename(g.caminho), frases: frasesDe(g.palavras) }; },
      peloAssunto: async (frases, procura, sinal) => comIa((ia, max) => acharPeloAssunto(ia, frases, procura, max, sinal)),
    })];
  }

  /** Muda várias vezes por segundo. O quadro só precisa saber quando algo começa, anda de verdade ou acaba. */
  private mostrar(): void {
    this.relogio ??= setTimeout(() => {
      this.relogio = undefined;
      const atelie = this.trabalho.estado();
      this.o.emitir({ tipo: 'atelie', atelie });
      const vivos = atelie.trabalhos.map((t) => `${t.id}${t.estado}${t.agora}${Math.round(t.feito * 20)}`).join();
      if (vivos !== this.vivos) { this.vivos = vivos; this.o.mudou(); }
    }, MOSTRAR_MS);
    this.relogio.unref();
  }

  private salvou(caminho: string, mini?: string): void {
    if (mini) {
      this.minis.set(caminho, mini);
      if (this.minis.size > 20) this.minis.delete(this.minis.keys().next().value!);
    }
    this.o.salvou(caminho);
  }

  private async partida(qual: string, ctx: Contexto, para?: ModeloDoEstudioId): Promise<Partida> {
    const coladas = ctx.coladas?.() ?? { imagens: [], agora: false };
    const pediu = COLADA.exec(qual);
    if (pediu || (!qual && coladas.agora)) {
      const i = coladas.imagens[Number(pediu?.[1] ?? 1) - 1];
      if (!i) throw new ErroFerramenta('Não tem nenhuma imagem colada nesta conversa. Peça para a pessoa colar de novo ou dizer o caminho.');
      return para ? this.noQuadro({ colada: i.dados }, para) : { colada: i.dados };
    }
    const config = this.o.config();
    const caminho = qual ? await this.o.midia.achar(qual, 'imagem', config) : await this.o.imagens.ultima(config);
    return para ? this.noQuadro({ caminho }, para) : this.doDisco(caminho);
  }
  /** O vídeo fica do jeito da foto, e ela entra já no tamanho dele: o programa esticaria uma foto de outra proporção. */
  private async noQuadro(de: Partida, para: ModeloDoEstudioId): Promise<Partida> {
    const foto = 'caminho' in de ? de.caminho : Buffer.from(de.colada, 'base64'), sinal = AbortSignal.timeout(60_000);
    const { visto } = await this.o.midia.editar(foto, { mudancas: [], formato: 'jpg' }, sinal);
    const forma = formaDaFoto(visto.largura, visto.altura), { largura, altura } = medidasDoVideo(modeloDeVideo(para)!, forma);
    const { pronta } = await this.o.midia.editar(foto, { mudancas: [{ o: 'proporcao', l: largura, a: altura }, { o: 'largura', px: largura }], formato: 'png' }, sinal);
    return { colada: pronta.toString('base64'), forma };
  }
  /** O programa só lê PNG e JPEG, e não sabe que a foto do celular veio deitada. A janela sabe. */
  private async doDisco(caminho: string): Promise<Partida> {
    const fim = extname(caminho).toLowerCase();
    if (fim === '.png') return { caminho };
    const pronta = await this.o.midia.editar(caminho, { mudancas: [], formato: 'png' }, AbortSignal.timeout(30_000)).then((r) => r.pronta, (e: unknown) => { if (fim === '.jpg' || fim === '.jpeg') return null; throw e; });
    return pronta ? { colada: pronta.toString('base64') } : { caminho };
  }

  /** As imagens de fundo de uma narração em vídeo, pelo nome, coladas na conversa ou as últimas que ele criou. */
  private async fundos(dito: string, ctx: Contexto): Promise<Partida[]> {
    const quantas = /^(?:com )?(?:as )?(?:minhas )?(?:(\d{1,2}) )?ultimas?(?: (\d{1,2}))?(?: (?:imagens|fotos))?/.exec(normalizar(dito));
    if (quantas) {
      const r = (await this.trabalho.ultimasImagens(Math.min(MAX_FUNDOS, Number(quantas[1] ?? quantas[2] ?? (/^(?:a )?ultima\b/.test(normalizar(dito)) ? 1 : 4))))).map((caminho) => ({ caminho }));
      if (!r.length) throw new ErroFerramenta('Ainda não criei nenhuma imagem. Crie no Estúdio ou diga o nome de um arquivo.');
      return r;
    }
    return Promise.all(separarFundos(dito).slice(0, MAX_FUNDOS).map(async (qual) => {
      const colada = COLADA.exec(qual);
      if (!colada) return { caminho: await this.o.midia.achar(qual, 'imagem', this.o.config()) };
      const i = (ctx.coladas?.() ?? { imagens: [] }).imagens[Number(colada[1] ?? 1) - 1];
      if (!i) throw new ErroFerramenta('Não tem essa imagem colada nesta conversa.');
      return { colada: i.dados };
    }));
  }

  /** A música que toca atrás: pelo nome, ou a última que ele criou. */
  private async trilha(dito: string): Promise<NonNullable<PedidoDoEstudio['trilha']>> {
    const { qual, volume } = lerTrilha(dito);
    return { ...await this.o.musicas.achar(qual, this.o.config()), volume };
  }

  private async foto(caminho: string): Promise<Foto | null> {
    const mini = this.minis.get(caminho);
    if (mini) return { nome: basename(caminho), mini, abrir: true, ...(/\.gif$/i.test(caminho) ? {} : { video: true as const }) };
    if (ehSom(caminho)) return { nome: basename(caminho), mini: '', abrir: true, som: this.trabalho.enderecoDe(caminho) };
    if (!/\.(?:png|jpe?g|webp)$/i.test(caminho)) return null;
    const { visto } = await this.o.midia.editar(caminho, { mudancas: [], formato: 'jpg' }, AbortSignal.timeout(15_000));
    const pequena = visto.imagens[1] ?? visto.imagens[0];
    return pequena ? { nome: basename(caminho), mini: pequena.dados, abrir: true } : null;
  }

  /** Ninguém estava esperando: o que ficou pronto chega sozinho na conversa, sem falar por cima de nada. */
  private async contarSozinho(t: TrabalhoDoEstudio, caminhos: string[], cenas: string[]): Promise<void> {
    if (t.estado === 'erro') return this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: t.agora, falar: false, tom: 'erro' });
    this.o.lembrar(t, [...caminhos, ...cenas]);
    if (t.cortes?.length) return this.contarOsCortes(t, caminhos);
    if (t.fala) return this.contarAFala(t);
    if (t.convertido) return this.contarAConversao(t, caminhos);
    const um = caminhos.length === 1, n = cenas.length, desenhei = n ? ` ${n === 1 ? 'A cena que eu desenhei também ficou' : `As ${n} cenas que eu desenhei também ficaram`} em Imagens.` : '', fim = t.agora ? ` ${t.agora}` : '', ficou = `${oQueE(oQueSai(t))} ficou ${ehFeminino(oQueSai(t)) ? 'pronta' : 'pronto'}`;
    const pronta = um ? `${ficou}. Está na pasta Menoli, dentro de ${ONDE_FICA[tipoDo(oQueSai(t))]}.${desenhei}${fim}` : 'As imagens ficaram prontas. Estão na pasta Menoli, dentro de Imagens.';
    if (t.daTela) return this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: pronta, falar: false, tom: 'ok' });
    const fotos = (await Promise.all(caminhos.map((c) => this.foto(c).catch(() => null)))).filter((f) => f !== null);
    this.o.emitir({ tipo: 'resposta', id: t.id, texto: `${um ? ficou : `As ${caminhos.length} imagens ficaram prontas`}: ${t.titulo}${desenhei || fim ? `\n\n${`${desenhei}${fim}`.trim()}` : ''}`, fala: ' ' });
    if (fotos.length) this.o.emitir({ tipo: 'fotos', id: t.id, fotos });
    this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: pronta, falar: true, tom: 'ok' });
  }

  private async contarOsCortes(t: TrabalhoDoEstudio, caminhos: string[]): Promise<void> {
    const pronto = quantosCortes(caminhos.length), fim = t.agora ? ` ${t.agora}` : '';
    if (!t.daTela) {
      const fotos = (await Promise.all(caminhos.map((c) => this.foto(c).catch(() => null)))).filter((f) => f !== null);
      this.o.emitir({ tipo: 'resposta', id: t.id, texto: `${pronto}: ${t.titulo}\n\n${contarCortes(t)}${fim && `\n\n${t.agora}`}`, fala: ' ' });
      if (fotos.length) this.o.emitir({ tipo: 'fotos', id: t.id, fotos });
    }
    this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: `${pronto}. ${caminhos.length === 1 ? 'Está' : 'Estão'} na pasta Menoli, dentro de Vídeos.${fim}`, falar: !t.daTela, tom: 'ok' });
  }

  /** O que foi dito em um vídeo ou áudio, para estudar. Nulo quando o que a pessoa disse é outra coisa. */
  async fala(dito: string, ctx: Contexto): Promise<{ titulo: string; texto: string; frases: ReturnType<typeof frasesDe> } | null> {
    if (!VIDEOS.includes(extname(dito).toLowerCase()) && !ehSom(dito.trim()) && !/^(?:a |o )?(?:meu |minha )?[uú]ltim[oa] (?:v[ií]deo|[aá]udio|grava[cç][aã]o|podcast)$/i.test(dito.trim())) return null;
    const caminho = await this.o.videos.achar(dito, this.o.config(), true), titulo = basename(caminho);
    if (!await this.escutas.guardada(caminho) && !this.o.temEscuta()) throw new ErroFerramenta('Para isso eu preciso ouvir o arquivo, e a escuta ainda não foi baixada. Baixe em Configurações, na aba Voz.');
    ctx.contar?.(`Ouvindo ${titulo}`);
    const e = await this.escutas.ouvir(caminho, {}, ctx.sinal, (feito) => ctx.contar?.(`Ouvindo ${titulo}: ${Math.round(feito * 100)}%`));
    if (!e?.palavras.length) throw new ErroFerramenta(`Não ouvi ninguém falando em ${titulo}.`);
    return { titulo, texto: '', frases: frasesDe(e.palavras) };
  }

  private contarAFala(t: TrabalhoDoEstudio): void {
    const fala = t.fala!, pronto = ficouPronto(fala);
    if (!t.daTela) this.o.emitir({ tipo: 'resposta', id: t.id, texto: [pronto, contarFala(fala), t.agora].filter(Boolean).join('\n\n'), fala: ' ' });
    this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: `${pronto}.${t.agora ? ` ${t.agora}` : ''}`, falar: !t.daTela, tom: 'ok' });
  }

  private async contarAConversao(t: TrabalhoDoEstudio, caminhos: string[]): Promise<void> {
    const texto = contarConvertido(t.convertido!), fotos = t.daTela ? [] : (await Promise.all(caminhos.map((c) => this.foto(c).catch(() => null)))).filter((f) => f !== null);
    if (!t.daTela) this.o.emitir({ tipo: 'resposta', id: t.id, texto, fala: ' ' });
    if (fotos.length) this.o.emitir({ tipo: 'fotos', id: t.id, fotos });
    this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: `${t.convertido!.nome} ficou pronto.`, falar: !t.daTela, tom: 'ok' });
  }

  /** Uma janela que passa vídeo para MP4 acabou de abrir. */
  janelaAbriu(): void { this.trabalho.janelaAbriu(); }

  /** O que a pessoa clicou na tela do Estúdio. */
  async atender(m: Pedido): Promise<void> {
    const e = this.trabalho;
    if (m.fazer === 'olhar') return e.olhar();
    if (m.fazer === 'esquecer') { await this.escutas.esquecer(); return e.olhar(); }
    if (m.fazer === 'abrir' || m.fazer === 'pasta') {
      const caminho = e.caminhoDe(String(m.id));
      if (!caminho || !existsSync(caminho)) throw new ErroFerramenta('Não achei mais esse arquivo.');
      return this.o.abrir(m.fazer === 'pasta' ? dirname(caminho) : caminho);
    }
    if (m.fazer === 'parar' || m.fazer === 'ja' || m.fazer === 'tirar') {
      const id = String(m.id);
      return m.fazer === 'parar' ? e.parar(id) : m.fazer === 'ja' ? e.forcar(id) : e.tirar(id);
    }
    if (m.fazer === 'criar') return this.criarDaTela(m.pedido);
    const modelo = modeloDoEstudio(String(m.modelo));
    if (!modelo) return;
    if (m.fazer === 'cancelar') return e.instaladores[modelo.id].cancelar();
    if (m.fazer === 'remover') { if (!e.remover(modelo.id)) throw new ErroFerramenta(`O ${modelo.nome} está trabalhando agora. Espere ou pare antes.`); return; }
    // Baixou agora, então já passa a usar: a pessoa acabou de pedir isso.
    if (await e.instaladores[modelo.id].instalar()) {
      if (modelo.id !== 'aumentar') await this.o.usar(modelo.id);
      this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: `O ${modelo.nome} está pronto para usar.`, falar: false, tom: 'ok' });
    }
  }

  /** Da galeria vem só o endereço sorteado: a tela não escolhe caminho nenhum do disco. */
  private fundosDaTela(cru: unknown): Partida[] {
    return (Array.isArray(cru) ? cru.slice(0, MAX_FUNDOS) : []).map((f: unknown) => {
      const caminho = typeof f === 'string' ? this.trabalho.caminhoDe(f) : undefined, colada = caminho ? undefined : imagemDaTela(f);
      if (!caminho && !colada) throw new ErroFerramenta('Não achei mais uma das imagens de fundo. Escolha de novo.');
      return caminho ? { caminho } : { colada: colada!.dados };
    });
  }

  private trilhaDaTela(cru: unknown): NonNullable<PedidoDoEstudio['trilha']> {
    const t = Object(cru) as Record<string, unknown>, caminho = typeof t.de === 'string' ? this.trabalho.caminhoDe(t.de) : undefined;
    if (!caminho || !EH_MUSICA.test(caminho) || !existsSync(caminho)) throw new ErroFerramenta('Não achei mais essa música. Escolha de novo.');
    return { caminho, nome: basename(caminho), volume: VOLUMES.find(([v]) => v === t.volume)?.[0] ?? 'media' };
  }

  private cenasDaTela(cru: unknown): NonNullable<PedidoDoEstudio['cenas']> {
    const c = Object(cru) as Record<string, unknown>, quantas = Math.trunc(Number(c.quantas)) || 0, m = escolherModelo('', this.o.config().atelie.modelo, this.trabalho.instalados(), false);
    if (!this.o.ia()) throw new ErroFerramenta('Para desenhar as cenas eu preciso de uma IA ligada, em Configurações.');
    if (!m) throw new ErroFerramenta('Falta baixar um modelo de imagem para eu desenhar as cenas.');
    return { modelo: m.id, estilo: typeof c.estilo === 'string' ? c.estilo.trim().slice(0, MAX_ESTILO) : '', ...(quantas > 0 ? { quantas } : {}) };
  }

  private videoDaTela(cru: unknown, som = false): string {
    const caminho = typeof cru === 'string' ? this.trabalho.caminhoDe(cru) : undefined;
    if (!caminho || !(VIDEOS.includes(extname(caminho).toLowerCase()) || (som && ehSom(caminho))) || !existsSync(caminho)) throw new ErroFerramenta('Não achei mais esse arquivo. Escolha de novo.');
    return caminho;
  }
  private falaDaTela(cru: unknown): PedidoDeFala {
    const c = Object(cru) as Record<string, unknown>, caminho = this.videoDaTela(c.de, true), fazer = lerFazer(c.fazer), procura = typeof c.procura === 'string' ? c.procura.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    const idiomas = fazer === 'achar' || fazer === 'notas' || !Array.isArray(c.idiomas) ? [] : IDIOMAS.map(([id]) => id).filter((id) => (c.idiomas as unknown[]).includes(id)).slice(0, MAX_IDIOMAS);
    if (fazer === 'achar' && !procura) throw new ErroFerramenta('Escreva o que eu procuro na fala.');
    return { fazer, caminho, nome: basename(caminho), idiomas, ...(fazer === 'achar' ? { procura } : {}) };
  }
  private conversaoDaTela(cru: unknown): PedidoDeConversao {
    const c = Object(cru) as Record<string, unknown>, caminho = this.videoDaTela(c.de, true), nome = basename(caminho), mais = (Array.isArray(c.mais) ? c.mais.slice(0, MAX_JUNTAR) : []).map((x) => this.videoDaTela(x, true)).map((m) => ({ caminho: m, nome: basename(m) })), escrito = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 20) : '');
    const t = c.trecho ? Object(c.trecho) as Record<string, unknown> : null, [de, ate] = [escrito(t?.de), escrito(t?.ate)].map((x) => (x ? lerHora(x) : undefined)), tamanho = escrito(c.tamanho), ateMb = lerTamanho(tamanho);
    if (de === null || ate === null) throw new ErroFerramenta('Escreva o começo e o fim do trecho, como 3:20 e 4:10.');
    if (tamanho && tamanho !== 'menor' && !ateMb) throw new ErroFerramenta('Escreva o tamanho em MB, como 20.');
    try { return { caminho, nome, ...(mais.length ? { mais } : {}), ...montarConversao(nome, { para: escrito(c.para), ateMb, menor: tamanho === 'menor', altura: ALTURAS.find((a) => a === c.altura) ?? null, semSom: c.semSom === true, ...(de !== undefined ? { de } : {}), ...(ate !== undefined ? { ate } : {}) }, mais.map((m) => m.nome)) }; } catch (e) { throw e instanceof ErroDeConversao ? new ErroFerramenta(e.message) : e; }
  }
  private cortesDaTela(cru: unknown): PedidoDeCortes {
    const c = Object(cru) as Record<string, unknown>, caminho = this.videoDaTela(c.de), escrito = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const t = c.trecho ? Object(c.trecho) as Record<string, unknown> : null, de = t && lerHora(escrito(t.de, 20)), ate = t && lerHora(escrito(t.ate, 20)), titulo = escrito(c.titulo, 100), assunto = escrito(c.assunto, 500);
    if (t && (de === null || ate === null)) throw new ErroFerramenta('Escreva o começo e o fim do trecho, como 3:20 e 4:10.');
    if (t && ate! <= de!) throw new ErroFerramenta('O fim do trecho precisa vir depois do começo.');
    if (t && ate! - de! > MAX_TRECHO_S) throw new ErroFerramenta(`Um corte vai até ${MAX_TRECHO_S / 60} minutos.`);
    if (!t && !this.o.ia()) throw new ErroFerramenta('Para escolher os melhores momentos eu preciso de uma IA ligada, em Configurações. Sem ela, diga o trecho.');
    return { caminho, quantos: t ? 1 : Math.min(MAX_CORTES, Math.max(1, Math.trunc(Number(c.quantos)) || CORTES_DE_COSTUME)), quadro: lerQuadro(c.quadro), ...(t ? { de: de!, ate: ate!, ...(titulo ? { titulo } : {}) } : assunto ? { assunto } : {}), ...(c.comPausas === true ? { comPausas: true as const } : {}) };
  }

  private async criarDaTela(cru: unknown): Promise<void> {
    const p = Object(cru) as Record<string, unknown>;
    const fazer = FAZERES.find((x) => x === p.fazer);
    if (fazer === 'narracao') {
      const { texto } = caberNaNarracao(typeof p.descricao === 'string' ? p.descricao.trim() : '');
      if (!texto) throw new ErroFerramenta('Escreva ou cole o que eu vou narrar.');
      const vozes = Array.isArray(p.vozes) ? p.vozes.slice(0, MAX_PESSOAS).map((v) => (typeof v === 'number' ? v : null)) : [];
      this.trabalho.pedir({ daTela: true, fazer, modelo: 'vozes', titulo: texto.slice(0, 120), descricao: texto, forma: FORMAS_DE_IMAGEM.find((f) => f.id === p.forma)?.id ?? 'em_pe', quantas: 1, vozes, ...(p.trilha ? { trilha: this.trilhaDaTela(p.trilha) } : {}), ...(p.filme === true ? { filme: true as const, ...(p.cenas ? { cenas: this.cenasDaTela(p.cenas) } : { fundos: this.fundosDaTela(p.fundos) }) } : {}) });
      return;
    }
    if (fazer === 'cortes') {
      const cortes = this.cortesDaTela(p.cortes);
      this.trabalho.pedir({ daTela: true, fazer, modelo: 'escuta', titulo: `${cortes.quantos === 1 ? 'Corte' : `${cortes.quantos} cortes`} de ${basename(cortes.caminho)}`, descricao: '', forma: FORMAS_DE_IMAGEM.find((f) => f.id === p.forma)?.id ?? 'em_pe', quantas: 1, cortes });
      return;
    }
    if (fazer === 'converter') {
      const conversao = this.conversaoDaTela(p.conversao);
      this.trabalho.pedir({ daTela: true, fazer, modelo: 'conversor', titulo: tituloDaConversao(conversao), descricao: '', forma: 'deitada', quantas: 1, conversao });
      return;
    }
    if (fazer === 'fala') {
      const fala = this.falaDaTela(p.fala);
      this.trabalho.pedir({ daTela: true, fazer, modelo: 'escuta', titulo: tituloDaFala(fala), descricao: '', forma: 'deitada', quantas: 1, fala });
      return;
    }
    const modelo = modeloDoEstudio(String(p.modelo));
    if (!fazer || !modelo) return;
    const video = modeloDeVideo(modelo.id), som = modeloDeSom(modelo.id);
    if ((fazer === 'aumentar') !== (modelo.id === 'aumentar') || tipoDo(fazer) !== tipoDoModelo(modelo.id) || (som && som.faz !== fazer)) return;
    const escrito = typeof p.descricao === 'string' ? p.descricao.trim().slice(0, MAX_DESCRICAO) : '';
    if (fazer !== 'aumentar' && !escrito) throw new ErroFerramenta(fazer === 'animar' ? 'Escreva o que se mexe na foto.' : fazer === 'musica' ? 'Escreva como você quer a música.' : fazer === 'efeito' ? 'Escreva que som você quer.' : video ? 'Escreva como você quer o vídeo.' : 'Escreva como você quer a imagem.');
    if (fazer === 'mudar' && !modeloDeImagem(modelo.id)!.edita) throw new ErroFerramenta(`O ${modelo.nome} não muda imagens prontas. Escolha outro.`);
    if (fazer === 'animar' && !video!.anima) throw new ErroFerramenta(`O ${modelo.nome} não parte de uma foto. Escolha outro.`);
    let partida: Partida | null = null;
    if (temPartida(fazer)) {
      // Da galeria vem só o endereço sorteado: a tela não escolhe caminho nenhum do disco.
      const daqui = typeof p.de === 'string' ? this.trabalho.caminhoDe(p.de) : undefined;
      const colada = imagemDaTela(p.colada);
      partida = daqui ? { caminho: daqui } : colada ? { colada: colada.dados } : null;
      if (!partida) throw new ErroFerramenta('Escolha a imagem de partida.');
      if (video) partida = await this.noQuadro(partida, modelo.id);
    }
    const letra = som?.canta && typeof p.letra === 'string' ? p.letra.trim().slice(0, MAX_LETRA) : '';
    const pedido: PedidoDoEstudio = {
      daTela: true, fazer, modelo: modelo.id, titulo: escrito || 'Aumentar a imagem', descricao: escrito, forma: partida?.forma ?? FORMAS_DE_IMAGEM.find((f) => f.id === p.forma)?.id ?? 'quadrada', quantas: fazer === 'criar' ? Math.min(MAX_DE_UMA_VEZ, Math.max(1, Math.trunc(Number(p.quantas)) || 1)) : 1, ...(video ? { segundos: duracaoDe(p.segundos) } : som ? { segundos: Number(p.segundos) } : {}), ...(letra ? { letra } : {}),
      ...(partida && 'caminho' in partida ? { origem: partida.caminho } : {}),
    };
    const ia = p.caprichar === true && fazer !== 'aumentar' ? this.o.ia() : null;
    this.trabalho.pedir(pedido, {
      ...(partida && 'colada' in partida ? { colada: Buffer.from(partida.colada, 'base64') } : {}),
      // Se a IA não responder, vai o que a pessoa escreveu.
      ...(ia ? { descrever: () => caprichar(ia, pedido).catch(() => escrito) } : {}),
    });
  }

  fechar(): void { clearTimeout(this.relogio); this.trabalho.fechar(); }
}
