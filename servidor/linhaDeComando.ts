import type { WebSocket } from 'ws';
import { lerRespostaDada } from '../nucleo/perguntas';
import type { Agentes } from '../nucleo/agentes';
import { conferirAnexos, MAX_ESCRITO, MAX_IMAGENS } from '../nucleo/anexos';
import type { Assistente } from '../nucleo/assistente';
import type { RecursoAchado } from '../nucleo/conectores/recursos';
import { emTexto, nomeDeArquivo, type Conversas, type ConversaGuardada } from '../nucleo/conversas';
import { semConversa } from '../nucleo/erro';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { Continua, DoTerminal, ParaTerminal, Quadro } from '../nucleo/linhaDeComando';
import type { DoServidor } from '../nucleo/protocolo';
import type { Imagem } from '../nucleo/provedores/tipos';
import { acharIa, acharNela, type IaPronta, type QualIa } from '../nucleo/qualIa';
import { tokenCerto } from './seguranca';

const MAX_TERMINAIS = 6;
/** Conversas fechadas que ainda sabem desfazer o que fizeram. */
const GUARDADAS = 6;
/** Quantas conversas cabem na lista do terminal. */
const NA_LISTA = 10;
/** As imagens que cada terminal ainda pode mandar de novo, trazendo o pedido com a seta. */
const IMAGENS_GUARDADAS = MAX_IMAGENS * 2;

const deOnde = (c: Readonly<ConversaGuardada> | null): Continua | null => (c ? { titulo: c.titulo, ultima: c.falas.at(-1)?.texto.slice(-1500) ?? '' } : null);

export interface PartesDosTerminais {
  token: string;
  /** Uma conversa à parte para cada terminal, com as mesmas permissões da tela. */
  assistente(emitir: (m: DoServidor) => void, pasta: () => string, conversas: Conversas, ia: () => QualIa | undefined): Assistente;
  /** A IA do aplicativo, com o modelo dela. */
  ia(): QualIa;
  /** As que já dá para usar. */
  ias(): IaPronta[];
  modelos(ia: string): Promise<string[]>;
  /** O histórico é o mesmo da janela, com outra conversa aberta. */
  conversas(): Conversas;
  projeto: {
    /** O nome do projeto em que a pasta está. */
    de(pasta: string): string;
    /** O arquivo de instruções que a pasta tem. */
    guia(pasta: string): Promise<string>;
    /** Só com o `/projeto` que a pessoa escreveu. Devolve o que dizer. */
    criar(pasta: string): Promise<string>;
  };
  agentes(): Agentes;
  /** O que os conectores têm para citar com @. */
  citaveis(busca: string): Promise<RecursoAchado[]>;
  /** Olha de novo os comandos que estas pastas trazem. */
  comandos(pastas: string[]): Promise<NonNullable<Extract<ParaTerminal, { tipo: 'pronto' }>['barras']>>;
  quem(ia: QualIa | undefined): Pick<Extract<ParaTerminal, { tipo: 'pronto' }>, 'nome' | 'ia' | 'barras'>;
  quadro(qual: Quadro, t: { busca: string; ia: QualIa | undefined; pasta: string; temporaria: boolean }): string | Promise<string>;
  copiar(texto: string): Promise<void>;
  /** A imagem que está copiada, ou a deste arquivo. */
  imagem(caminho?: string): Promise<Imagem>;
  /** Confere se a pasta existe. */
  pasta(dita: string): Promise<string>;
  /** Motivo para não atender agora, como o modo sem censura ligado. */
  impede(): string | null;
}

/** Quem está usando o comando `menoli`. */
export class Terminais {
  private readonly abertos = new Map<WebSocket, Assistente>();
  private readonly historicos = new Map<WebSocket, { conversas: Conversas; pasta: string }>();
  private readonly fechados: Assistente[] = [];
  /** A IA que cada terminal escolheu só para ele. */
  private readonly escolhas = new Map<WebSocket, QualIa>();

  constructor(private readonly p: PartesDosTerminais) {}

  conectar(s: WebSocket): void {
    const mandar = (m: ParaTerminal): void => { if (s.readyState === s.OPEN) s.send(JSON.stringify(m)); };
    const recusar = (porque: string): void => { mandar({ tipo: 'recusado', porque }); s.close(4403, 'recusado'); };
    const prazo = setTimeout(() => s.close(4401, 'sem token'), 5000);
    let entrou = false;
    /** A IA do aplicativo quando o pedido começou. */
    let doApp: QualIa | null = null;
    const imagens = new Map<number, Promise<Imagem | null>>();
    /** Quantas vezes a pessoa mandou parar: um pedido que ainda espera a imagem também para. */
    let paradas = 0;
    s.on('error', () => s.terminate());
    s.on('close', () => {
      clearTimeout(prazo);
      const a = this.abertos.get(s);
      if (!a) return;
      this.abertos.delete(s);
      a.despedir();
      this.historicos.get(s)?.conversas.soltar();
      this.historicos.delete(s);
      this.escolhas.delete(s);
      this.fechados.unshift(a);
      this.fechados.length = Math.min(this.fechados.length, GUARDADAS);
    });
    const receber = async (cru: string): Promise<void> => {
      let m: DoTerminal | null;
      try { m = JSON.parse(cru) as DoTerminal; } catch { m = null; }
      if (!m || typeof m !== 'object') return s.close(4400, 'mensagem inválida');
      if (!entrou) {
        if (m.tipo !== 'entrar' || !tokenCerto(this.p.token, m.token)) return s.close(4401, 'token errado');
        entrou = true;
        clearTimeout(prazo);
        if (this.abertos.size >= MAX_TERMINAIS) return recusar(`Já tem ${MAX_TERMINAIS} terminais conversando com o Menoli. Feche algum.`);
        // Uma pasta do sistema não vira pasta de trabalho, mas a conversa funciona de qualquer lugar.
        const pasta = typeof m.pasta === 'string' && m.pasta.length <= 1000 ? await this.p.pasta(m.pasta).catch(() => '') : '';
        if (s.readyState !== s.OPEN) return;
        if (typeof m.modelo === 'string' && m.modelo.trim()) {
          const qual = await acharIa(m.modelo.slice(0, 200), this.p.ia().cerebro, this.p.ias(), this.p.modelos);
          if (s.readyState !== s.OPEN) return;
          if ('porque' in qual) return recusar(qual.porque);
          if (qual.cerebro) this.escolhas.set(s, qual);
        }
        const conversas = this.p.conversas();
        const a = this.p.assistente((m) => {
          if (m.tipo === 'resposta') {
            // "Usa o Claude" é pedido para o aplicativo inteiro, e vale também aqui.
            const agora = this.p.ia(), escolhida = this.escolhas.get(s);
            if (escolhida && doApp && (agora.cerebro !== doApp.cerebro || agora.modelo !== doApp.modelo)) { this.escolhas.delete(s); if (agora.cerebro !== escolhida.cerebro) a.esquecerConversa(); }
            const arquivos = a.diferencas(m.id).map(({ caminho, mais, menos, novo }) => ({ caminho, mais, menos, ...(novo ? { novo } : {}) }));
            if (arquivos.length) mandar({ tipo: 'mudou', id: m.id, arquivos });
          }
          mandar(m);
        }, () => pasta, conversas, () => this.escolhas.get(s));
        this.abertos.set(s, a);
        this.historicos.set(s, { conversas, pasta });
        const ultima = m.continuar === true ? (await conversas.listar({ pasta })).sort((x, y) => y.mudadaEm.localeCompare(x.mudadaEm))[0] : undefined;
        const continua = ultima && !this.p.impede() ? await a.retomar(ultima.id) : null;
        const projeto = pasta ? this.p.projeto.de(pasta) : '';
        const guia = pasta && !projeto ? await this.p.projeto.guia(pasta) : '';
        const daPasta = await this.p.comandos(a.pastasDosComandos);
        const { barras: deConector = [], ...quem } = this.p.quem(this.escolhas.get(s));
        const barras = [...deConector, ...daPasta].filter((b, i, todas) => todas.findIndex((x) => x.barra === b.barra) === i);
        return mandar({ tipo: 'pronto', ...quem, ...(barras.length ? { barras } : {}), ...(projeto ? { projeto } : {}), ...(guia ? { guia } : {}), ...(m.continuar === true ? { continua: deOnde(continua) } : {}) });
      }
      const a = this.abertos.get(s);
      if (!a) return;
      if (m.tipo === 'rapida') {
        if (typeof m.id !== 'string' || m.id.length > 64 || typeof m.texto !== 'string' || m.texto.length > MAX_ESCRITO) return;
        const impede = this.p.impede();
        return impede ? mandar({ tipo: 'rapida', id: m.id, texto: impede, fim: true, erro: true }) : a.perguntaRapida(m.id, m.texto, mandar);
      }
      if (m.tipo === 'parar_rapida') return a.pararRapida();
      if (m.tipo === 'citaveis') {
        const busca = typeof m.busca === 'string' ? m.busca.slice(0, 120) : '';
        return mandar({ tipo: 'citaveis', busca, recursos: this.p.impede() ? [] : await this.p.citaveis(busca).catch(() => []) });
      }
      if (m.tipo === 'juntar') { if (typeof m.vez === 'number' && typeof m.texto === 'string') mandar({ tipo: 'juntar_fim', vez: m.vez, deu: a.juntar(m.texto), texto: m.texto }); return; }
      if (m.tipo === 'falar') {
        if (typeof m.id !== 'string' || m.id.length > 64) return;
        const anexos = conferirAnexos(m.anexos);
        if (typeof m.texto !== 'string' || m.texto.length > MAX_ESCRITO || !anexos) return mandar({ tipo: 'resposta', id: m.id, texto: 'Essa mensagem passou do limite de tamanho, então eu não li.', erro: true });
        const impede = this.p.impede();
        if (impede) return mandar({ tipo: 'resposta', id: m.id, texto: impede, erro: true });
        const quais = Array.isArray(m.imagens) ? m.imagens : [];
        if (quais.length > MAX_IMAGENS) return mandar({ tipo: 'resposta', id: m.id, texto: `Cabem até ${MAX_IMAGENS} imagens em um pedido.`, erro: true });
        const antes = paradas;
        const vao = quais.length ? await Promise.all(quais.map((n) => imagens.get(n) ?? null)) : [];
        const prontas = vao.filter((x) => x !== null);
        if (prontas.length < vao.length) return mandar({ tipo: 'resposta', id: m.id, texto: 'Uma das imagens não está mais aqui. Cole de novo e mande outra vez.', erro: true });
        doApp = this.p.ia();
        if (m.texto.trimStart().startsWith('/')) await this.p.comandos(a.pastasDosComandos);
        if (paradas !== antes) return;
        return a.falar(m.id, m.texto, false, anexos, prontas);
      }
      if (m.tipo === 'confirmar' && typeof m.id === 'string') return a.confirmar(m.id, m.aceita === true, m.sempre === true, lerRespostaDada(m));
      if (m.tipo === 'mudancas' && typeof m.id === 'string') return mandar({ tipo: 'diferencas', id: m.id, arquivos: a.diferencas(m.id) });
      if (m.tipo === 'voltar') {
        const meus = (this.historicos.get(s)!.conversas.aberta?.falas ?? []).filter((f) => f.de === 'voce' && !f.agente && f.id);
        if (m.id === undefined) return mandar({ tipo: 'pedidos', pedidos: meus.slice(-NA_LISTA).reverse().map((f) => ({ id: f.id!, texto: f.texto.slice(0, 200), ...(a.temVolta(f.id!) ? { desfaz: true as const } : {}) })) });
        const onde = meus.findIndex((f) => f.id === m.id);
        if (onde < 0) return mandar({ tipo: 'voltou', texto: 'Não achei esse pedido nesta conversa.' });
        const pedido = meus[onde]!.texto;
        const ditas: string[] = [];
        // Do mais novo para o mais antigo: cada um volta para o que o anterior tinha deixado.
        if (m.desfazer === true) for (const f of meus.slice(onde).reverse()) if (a.temVolta(f.id!)) ditas.push(await a.desfazerPedido(f.id));
        const inteira = this.historicos.get(s)!.conversas.guardada;
        try { await a.continuarDe(String(m.id), true); } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; return mandar({ tipo: 'voltou', texto: e.message }); }
        return mandar({ tipo: 'voltou', texto: [...ditas, `Voltei para antes desse pedido.${inteira ? ' A conversa inteira continua no histórico.' : ''}`].join('\n'), pedido });
      }
      if (m.tipo === 'ver_imagem') {
        if (!Number.isInteger(m.n)) return;
        const vindo = this.p.imagem(typeof m.caminho === 'string' ? m.caminho.slice(0, 1000) : undefined);
        imagens.set(m.n, vindo.catch(() => null));
        for (const velha of [...imagens.keys()].slice(0, -IMAGENS_GUARDADAS)) imagens.delete(velha);
        const porque = await vindo.then(() => '', (e: unknown) => (e instanceof ErroFerramenta ? e.message : 'Não consegui abrir essa imagem.'));
        return mandar({ tipo: 'imagem', n: m.n, ...(porque ? { porque } : {}) });
      }
      if (m.tipo === 'parar') { paradas += 1; return a.cancelar(); }
      if (m.tipo === 'nova') return a.novaConversa(m.temporaria === true);
      if (m.tipo === 'conversas') {
        const { pasta, conversas } = this.historicos.get(s)!;
        const busca = typeof m.busca === 'string' ? m.busca.slice(0, 200) : '';
        const daqui = !busca && m.todas !== true && pasta ? await conversas.listar({ pasta }) : [];
        const lista = daqui.length ? daqui : await conversas.listar({ busca });
        // A busca já vem com a melhor na frente. Sem ela, a mais nova é a que a pessoa procura.
        if (!busca) lista.sort((x, y) => y.mudadaEm.localeCompare(x.mudadaEm));
        return mandar({ tipo: 'achadas', conversas: lista.slice(0, NA_LISTA), ...(daqui.length ? {} : { todas: true as const }) });
      }
      if (m.tipo === 'abrir') return mandar({ tipo: 'aberta', continua: typeof m.id === 'string' && !this.p.impede() ? deOnde(await a.retomar(m.id)) : null });
      if (m.tipo === 'projeto') {
        const { pasta } = this.historicos.get(s)!;
        const ja = pasta ? this.p.projeto.de(pasta) : '';
        const texto = !pasta ? 'Esta pasta não pode ser de um projeto.' : ja ? `Esta pasta já é do projeto "${ja}".` : await this.p.projeto.criar(pasta).catch((e: unknown) => { if (e instanceof ErroFerramenta) return e.message; throw e; });
        return mandar({ tipo: 'projeto', texto });
      }
      if (m.tipo === 'modelo') {
        const trocar = (qual: QualIa): void => {
          const antes = (this.escolhas.get(s) ?? this.p.ia()).cerebro;
          if (qual.cerebro) this.escolhas.set(s, qual); else this.escolhas.delete(s);
          const outra = antes !== (qual.cerebro || this.p.ia().cerebro);
          // O que foi dito para uma IA não vai sozinho para outra.
          const recomeca = outra && (this.historicos.get(s)!.conversas.aberta?.falas.length ?? 0) > 0;
          if (outra) a.novaConversa(a.temporaria);
          const { ia } = this.p.quem(this.escolhas.get(s));
          mandar({ tipo: 'trocou_ia', texto: `${qual.cerebro ? `Agora uso ${ia}, só neste terminal.` : `Voltei para a IA do aplicativo: ${ia}.`}${recomeca ? ' A conversa começou de novo, e a anterior está em /conversas.' : ''}` });
        };
        if (a.ocupado) return mandar({ tipo: 'trocou_ia', texto: 'Espere eu terminar este pedido para trocar de IA.' });
        const ias = this.p.ias();
        const ia = ias.find((x) => x.id === m.ia);
        if (typeof m.dito === 'string') {
          const dito = m.dito.slice(0, 200);
          const qual = ia ? acharNela(ia, await this.p.modelos(ia.id), dito) : await acharIa(dito, (this.escolhas.get(s) ?? this.p.ia()).cerebro, ias, this.p.modelos);
          return 'porque' in qual ? mandar({ tipo: 'trocou_ia', texto: qual.porque }) : trocar(qual);
        }
        if (!ia) return mandar({ tipo: 'ias', agora: this.p.quem(this.escolhas.get(s)).ia, ias });
        const modelos = await this.p.modelos(ia.id);
        if (m.modelo === undefined) return mandar({ tipo: 'modelos_da_ia', ia, modelos });
        return m.modelo === '' || modelos.includes(m.modelo) ? trocar({ cerebro: ia.id, modelo: m.modelo }) : mandar({ tipo: 'trocou_ia', texto: `${ia.nome} não tem esse modelo.` });
      }
      if (m.tipo === 'mostrar') return mandar({ tipo: 'mostrou', texto: await this.p.quadro(m.quadro, { busca: typeof m.busca === 'string' ? m.busca.slice(0, 200) : '', ia: this.escolhas.get(s), pasta: this.historicos.get(s)!.pasta, temporaria: a.temporaria }) });
      if (m.tipo === 'copiar') {
        const ultima = this.historicos.get(s)!.conversas.aberta?.falas.findLast((f) => f.de !== 'voce');
        if (!ultima) return mandar({ tipo: 'mostrou', texto: 'Ainda não respondi nada nesta conversa.' });
        return mandar({ tipo: 'mostrou', texto: await this.p.copiar(ultima.texto).then(() => 'Copiei a última resposta.', () => 'Não consegui copiar agora. Tente de novo.') });
      }
      if (m.tipo === 'inteira') {
        const c = this.historicos.get(s)!.conversas.aberta;
        return mandar({ tipo: 'inteira', arquivo: c ? `${nomeDeArquivo(c.titulo)}.md` : '', texto: c?.falas.length ? emTexto(c, this.p.quem(undefined).nome) : '' });
      }
      if (m.tipo === 'agentes') {
        const { trabalhos, lista } = this.p.agentes();
        mandar({ tipo: 'agentes', agentes: lista().map((x) => { const t = trabalhos.find((y) => y.agente === x.id); return { nome: x.nome, faz: x.faz, estado: t?.estado ?? '', andamento: t?.andamento ?? '', pedido: t?.pedido ?? '' }; }) });
      }
    };
    s.on('message', (cru, binario) => { receber(binario ? '' : cru.toString()).catch((e: unknown) => console.error('[terminal]', semConversa(e))); });
  }

  /** A IA do aplicativo mudou: quem usa a dele recomeça, porque o que foi dito para uma IA não vai sozinho para outra. */
  trocouDeIa(): void {
    for (const [s, a] of this.abertos) {
      if (this.escolhas.has(s)) continue;
      const falou = (this.historicos.get(s)?.conversas.aberta?.falas.length ?? 0) > 0;
      // No meio de um pedido, foi ele que pediu a troca, e a resposta já conta.
      if (a.ocupado) { a.esquecerConversa(); continue; }
      a.novaConversa(a.temporaria);
      if (falou && s.readyState === s.OPEN) s.send(JSON.stringify({ tipo: 'aviso', titulo: 'Menoli', texto: `A IA do aplicativo agora é ${this.p.quem(undefined).ia}, então esta conversa começou de novo. A anterior está em /conversas.`, falar: false, tom: 'info' } satisfies ParaTerminal));
    }
  }

  quemDesfaz(id: string): Assistente | null { return [...this.abertos.values(), ...this.fechados].find((a) => a.temVolta(id)) ?? null; }

  /** Interrompe o que os terminais pediram, sem fechar as conversas. */
  parar(): void { for (const a of this.abertos.values()) a.cancelar(); }

  fechar(): void { for (const s of [...this.abertos.keys()]) s.close(1001, 'fechando'); }
}
