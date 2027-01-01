import { existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { conferirImagens } from '../nucleo/anexos';
import { FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, modeloDeImagem, modeloDoEstudio, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio } from '../nucleo/atelie';
import { capricharNaImagem } from '../nucleo/caprichar';
import { ferramentasDoEstudio, type Partida } from '../nucleo/ferramentas/atelie';
import { ErroFerramenta, type Contexto, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { Foto } from '../nucleo/midia';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import type { Provedor } from '../nucleo/provedores/tipos';
import type { Config } from '../nucleo/tipos';
import { EstudioDoPc, type OpcoesDoEstudio } from './atelie';
import { COLADA, type ImagensDaConversa } from './ferramentas/imagens';
import type { MidiaDoPc } from './midia';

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
  midia: Pick<MidiaDoPc, 'achar' | 'editar'>;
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
  placa: Pick<OpcoesDoEstudio, 'liberar' | 'devolver'>;
  /** Só nos testes. */
  motor?: Partial<Pick<OpcoesDoEstudio, 'medir' | 'abrir' | 'modelos' | 'motor' | 'agora'>>;
}

/** O Estúdio inteiro: o que trabalha, as ferramentas da conversa e o que a tela manda. */
export class Estudio {
  readonly trabalho: EstudioDoPc;
  readonly ferramentas: Ferramenta[];
  private relogio: NodeJS.Timeout | undefined;
  private vivos = '';

  constructor(private readonly o: PartesDoEstudio) {
    this.trabalho = new EstudioDoPc({
      pasta: () => o.config().atelie.pasta || join(o.pastaDados, 'estudio'), saida: o.saida, mudou: () => this.mostrar(), salvou: (c) => o.salvou(c), sozinho: (t, c) => void this.contarSozinho(t, c),
      pc: o.pc, nuvem: o.nuvem, tempos: join(o.pastaDados, 'estudio-tempos.json'), ...o.placa, ...o.motor,
    });
    const e = this.trabalho;
    this.ferramentas = ferramentasDoEstudio({
      existe: e.existe, nuvem: o.nuvem, medir: async () => { await e.medir(); return e.aMaquina; }, instalados: () => e.instalados(), preferido: () => o.config().atelie.modelo, usar: (id) => o.usar(id),
      partida: (qual, ctx) => this.partida(qual, ctx), pedir: (p, colada) => e.pedir(p, colada ? { colada: Buffer.from(colada, 'base64') } : {}), quantoLeva: (id) => e.quantoLeva(id), foto: (c) => this.foto(c), lixeira: o.lixeira,
      mostrar: (ver) => { void e.olhar(); o.emitir({ tipo: 'abrir_atelie', ver }); }, pararTudo: () => e.pararTudo(), semIa: () => o.ia() === null,
    });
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

  private async partida(qual: string, ctx: Contexto): Promise<Partida> {
    const coladas = ctx.coladas?.() ?? { imagens: [], agora: false };
    const pediu = COLADA.exec(qual);
    if (pediu || (!qual && coladas.agora)) {
      const i = coladas.imagens[Number(pediu?.[1] ?? 1) - 1];
      if (!i) throw new ErroFerramenta('Não tem nenhuma imagem colada nesta conversa. Peça para a pessoa colar de novo ou dizer o caminho.');
      return { colada: i.dados };
    }
    const config = this.o.config();
    return this.doDisco(qual ? await this.o.midia.achar(qual, 'imagem', config) : await this.o.imagens.ultima(config));
  }
  /** O programa só lê PNG e JPEG, e não sabe que a foto do celular veio deitada. A janela sabe. */
  private async doDisco(caminho: string): Promise<Partida> {
    const fim = extname(caminho).toLowerCase();
    if (fim === '.png') return { caminho };
    const pronta = await this.o.midia.editar(caminho, { mudancas: [], formato: 'png' }, AbortSignal.timeout(30_000)).then((r) => r.pronta, (e: unknown) => { if (fim === '.jpg' || fim === '.jpeg') return null; throw e; });
    return pronta ? { colada: pronta.toString('base64') } : { caminho };
  }

  private async foto(caminho: string): Promise<Foto | null> {
    const { visto } = await this.o.midia.editar(caminho, { mudancas: [], formato: 'jpg' }, AbortSignal.timeout(15_000));
    const mini = visto.imagens[1] ?? visto.imagens[0];
    return mini ? { nome: basename(caminho), mini: mini.dados, abrir: true } : null;
  }

  /** Ninguém estava esperando: a imagem chega sozinha na conversa, sem falar por cima de nada. */
  private async contarSozinho(t: TrabalhoDoEstudio, caminhos: string[]): Promise<void> {
    if (t.estado === 'erro') return this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: t.agora, falar: false, tom: 'erro' });
    this.o.lembrar(t, caminhos);
    const um = caminhos.length === 1, pronta = um ? 'A imagem ficou pronta. Está na pasta Menoli, dentro de Imagens.' : 'As imagens ficaram prontas. Estão na pasta Menoli, dentro de Imagens.';
    if (t.daTela) return this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: pronta, falar: false, tom: 'ok' });
    const fotos = (await Promise.all(caminhos.map((c) => this.foto(c).catch(() => null)))).filter((f) => f !== null);
    this.o.emitir({ tipo: 'resposta', id: t.id, texto: `${um ? 'A imagem ficou pronta' : `As ${caminhos.length} imagens ficaram prontas`}: ${t.titulo}`, fala: ' ' });
    if (fotos.length) this.o.emitir({ tipo: 'fotos', id: t.id, fotos });
    this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: pronta, falar: true, tom: 'ok' });
  }

  /** O que a pessoa clicou na tela do Estúdio. */
  async atender(m: Pedido): Promise<void> {
    const e = this.trabalho;
    if (m.fazer === 'olhar') return e.olhar();
    if (m.fazer === 'abrir' || m.fazer === 'pasta') {
      const caminho = e.caminhoDe(String(m.id));
      if (!caminho || !existsSync(caminho)) throw new ErroFerramenta('Não achei mais essa imagem.');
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
    if (m.fazer === 'remover') { if (!e.remover(modelo.id)) throw new ErroFerramenta(`O ${modelo.nome} está criando uma imagem agora. Espere ou pare antes.`); return; }
    // Baixou agora, então já passa a usar: a pessoa acabou de pedir isso.
    if (await e.instaladores[modelo.id].instalar()) {
      if (modelo.id !== 'aumentar') await this.o.usar(modelo.id);
      this.o.emitir({ tipo: 'aviso', titulo: 'Estúdio', texto: `O ${modelo.nome} está pronto para usar.`, falar: false, tom: 'ok' });
    }
  }

  private async criarDaTela(cru: unknown): Promise<void> {
    const p = Object(cru) as Record<string, unknown>;
    const fazer = (['criar', 'mudar', 'aumentar'] as const).find((x) => x === p.fazer), modelo = modeloDoEstudio(String(p.modelo));
    if (!fazer || !modelo || (fazer === 'aumentar') !== (modelo.id === 'aumentar')) return;
    const escrito = typeof p.descricao === 'string' ? p.descricao.trim().slice(0, MAX_DESCRICAO) : '';
    if (fazer !== 'aumentar' && !escrito) throw new ErroFerramenta('Escreva como você quer a imagem.');
    if (fazer === 'mudar' && !modeloDeImagem(modelo.id)!.edita) throw new ErroFerramenta(`O ${modelo.nome} não muda imagens prontas. Escolha outro.`);
    let partida: Partida | null = null;
    if (fazer !== 'criar') {
      // Da galeria vem só o endereço sorteado: a tela não escolhe caminho nenhum do disco.
      const daqui = typeof p.de === 'string' ? this.trabalho.caminhoDe(p.de) : undefined;
      const colada = conferirImagens(p.colada === undefined ? undefined : [p.colada])?.[0];
      partida = daqui ? { caminho: daqui } : colada ? { colada: colada.dados } : null;
      if (!partida) throw new ErroFerramenta('Escolha a imagem de partida.');
    }
    const pedido: PedidoDoEstudio = {
      daTela: true, fazer, modelo: modelo.id, titulo: escrito || 'Aumentar a imagem', descricao: escrito, forma: FORMAS_DE_IMAGEM.find((f) => f.id === p.forma)?.id ?? 'quadrada', quantas: fazer === 'criar' ? Math.min(MAX_DE_UMA_VEZ, Math.max(1, Math.trunc(Number(p.quantas)) || 1)) : 1,
      ...(partida && 'caminho' in partida ? { origem: partida.caminho } : {}),
    };
    const ia = p.caprichar === true && fazer !== 'aumentar' ? this.o.ia() : null;
    this.trabalho.pedir(pedido, {
      ...(partida && 'colada' in partida ? { colada: Buffer.from(partida.colada, 'base64') } : {}),
      // Se a IA não responder, vai o que a pessoa escreveu.
      ...(ia ? { descrever: () => capricharNaImagem(ia, pedido).catch(() => escrito) } : {}),
    });
  }

  fechar(): void { clearTimeout(this.relogio); this.trabalho.fechar(); }
}
