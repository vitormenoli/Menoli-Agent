import type { GuardaDeAcoes } from '../nucleo/acoesFeitas';
import { cortarFrase } from '../nucleo/mini';
import { randomInt } from 'node:crypto';
import { MAX_IMAGEM } from '../nucleo/anexos';
import type { Assistente } from '../nucleo/assistente';
import { AJUDA_NO_CELULAR, CODIGO_VALE_MS, codigoBonito, MAX_ERROS_DO_CODIGO, MAX_SEGUNDOS_DE_AUDIO, MENSAGEM_VELHA_MS, pareceToken, partirTexto, podeNoCelular, SEM_CELULAR, type ConfigCelular, type EstadoCelular } from '../nucleo/celular';
import { Deposito } from '../nucleo/deposito';
import { semConversa } from '../nucleo/erro';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { Args } from '../nucleo/esquema';
import type { Fonte } from '../nucleo/internet';
import type { DoServidor } from '../nucleo/protocolo';
import type { Imagem } from '../nucleo/provedores/tipos';
import { novoId, type Dados } from '../nucleo/tipos';
import { lerRecado } from '../nucleo/recados';
import type { Cofre } from './cofre';
import { ErroTelegram, Telegram, type DeQuem, type MensagemDoTelegram, type Novidade } from './telegram';

/** Onde a chave do bot e o número de quem está conectado ficam, cifrados com as outras chaves. */
const CHAVE = 'telegram';
const DONO = 'telegram-dono';
const ESPERAS_MS = [2000, 5000, 15_000, 30_000, 60_000];
const MAX_FILA = 10;
const MAX_AUDIO = 5 * 1024 * 1024;
/** O "digitando" do Telegram some sozinho depois de uns segundos. */
const DIGITANDO_MS = 4500;

interface Dono { id: number; nome: string }

const limpo = (t: string | undefined): string => (t ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u2069]/g, '').trim();
const nomeDe = (p: DeQuem): string => ([limpo(p.first_name), limpo(p.last_name)].filter(Boolean).join(' ') || limpo(p.username) || 'Sem nome').slice(0, 60);

/** Os mesmos dados do app, mas o modo autônomo e o "Permitir tudo" não passam para o celular: eles valem para quem está na frente do PC. */
export class DepositoDoCelular extends Deposito {
  constructor(private readonly base: Deposito) { super(undefined, base.lembrancas); }
  override ler(): Readonly<Dados> { const d = this.base.ler(); return { ...d, config: { ...d.config, autonomo: '' } }; }
  override mudar(fn: (d: Dados) => void): void { this.base.mudar(fn); }
  override acoes(): GuardaDeAcoes | undefined { return this.base.acoes(); }
}

/** As ferramentas do app, só as que estão na lista do celular. */
export class RegistroDoCelular extends Registro {
  constructor(private readonly base: Registro, private readonly config: () => ConfigCelular) { super(); }
  private pode(nome: string): boolean { return podeNoCelular(nome, this.config()); }
  override obter(nome: string): Ferramenta | undefined { return this.pode(nome) ? this.base.obter(nome) : undefined; }
  override todas(): Ferramenta[] { return this.base.todas().filter((f) => this.pode(f.nome)); }
  override porFrase(texto: string): { acao: string; args: Args } | null { const p = this.base.porFrase(texto); return p && this.pode(p.acao) ? p : null; }
}

export interface PartesDoCelular {
  cofre: Pick<Cofre, 'obter' | 'definir'>;
  config(): ConfigCelular;
  /** Liga ou desliga na configuração, depois de um clique no PC. */
  ligar(sim: boolean): Promise<void>;
  mudou(): void;
  /** Uma conversa separada da que está na tela do PC. */
  assistente(emitir: (m: DoServidor) => void): Assistente;
  ouvir(ogg: Buffer, sinal: AbortSignal): Promise<string>;
  endereco?: string;
  agora?: () => number;
  esperas?: readonly number[];
}

export class Celular {
  readonly conversa: Assistente;
  private readonly agora: () => number;
  private dono: Dono | null = null;
  private api: Telegram | null = null;
  private estadoAtual: EstadoCelular = { ...SEM_CELULAR };
  private ligacao: AbortController | null = null;
  private desde = 0;
  private pareando: { codigo: string; ate: number; erros: number; respostas: number; quem: Dono | null } | null = null;
  private fim: NodeJS.Timeout | null = null;
  private entrada: Promise<void> = Promise.resolve();
  private naFila = 0;
  /** Muda quando a pessoa manda parar: o que estava na fila não roda mais. */
  private vez = 0;
  private saida: Promise<unknown> = Promise.resolve();
  private fontes = new Map<string, Fonte[]>();
  private cartoes = new Map<string, { texto: string; mensagem: Promise<number | null>; resposta?: boolean; /** As opções, quando é uma pergunta. */ opcoes?: string[]; escolheu?: string }>();

  constructor(private readonly o: PartesDoCelular) {
    this.agora = o.agora ?? Date.now;
    this.conversa = o.assistente((m) => this.emitir(m));
  }

  /** Lê o que está guardado e liga, se a pessoa deixou ligado. */
  abrir(): void {
    const token = this.o.cofre.obter(CHAVE, '');
    this.api = token && pareceToken(token) ? new Telegram(token, this.o.endereco) : null;
    try {
      const d = JSON.parse(this.o.cofre.obter(DONO, '') ?? 'null') as Partial<Dono> | null;
      this.dono = d && Number.isSafeInteger(d.id) && typeof d.nome === 'string' ? { id: d.id!, nome: d.nome.slice(0, 60) } : null;
    } catch { this.dono = null; }
    this.ajustar();
  }

  estado(): EstadoCelular {
    const p = this.pareando;
    return { ...this.estadoAtual, dono: this.dono?.nome ?? '', codigo: p && !p.quem ? codigoBonito(p.codigo) : '', ate: p?.ate ?? 0, pedido: p?.quem?.nome ?? '' };
  }

  get nomeDoDono(): string { return this.pronto ? this.dono!.nome : ''; }
  private get pronto(): boolean { return this.api !== null && this.dono !== null && this.o.config().ligado; }

  /** Liga ou desliga a conversa com o Telegram, conforme o que está guardado e o que a pessoa escolheu. */
  ajustar(): void {
    const quer = this.api !== null && (this.pareando !== null || this.pronto);
    if (!quer) {
      this.cortar();
      this.situar(!this.api ? 'sem_bot' : this.dono ? 'desligado' : 'sem_celular');
    } else if (!this.ligacao) {
      this.ligacao = new AbortController();
      this.situar('conectando');
      void this.escutar(this.api!, this.ligacao.signal);
    }
    this.o.mudou();
  }

  private situar(situacao: EstadoCelular['situacao'], erro = ''): void {
    if (this.estadoAtual.situacao === situacao && this.estadoAtual.erro === erro) return;
    this.estadoAtual = { ...this.estadoAtual, situacao, erro };
    this.o.mudou();
  }

  private cortar(): void {
    this.ligacao?.abort();
    this.ligacao = null;
    this.vez++;
    this.conversa.cancelar();
    this.cartoes.clear();
  }

  /** Cada chamada abaixo vem de um clique na tela do PC. */
  async guardarBot(cru: string): Promise<void> {
    const token = cru.trim();
    if (!pareceToken(token)) throw new ErroFerramenta('Isso não parece o código do BotFather. Ele é assim: números, dois pontos e um texto comprido.');
    const api = new Telegram(token, this.o.endereco);
    let bot = '';
    try { bot = limpo((await api.eu(AbortSignal.timeout(20_000))).username).slice(0, 64); } catch (e) {
      throw new ErroFerramenta(e instanceof ErroTelegram && [401, 404].includes(e.codigo) ? 'O Telegram não aceitou esse código. Copie de novo no BotFather.' : 'Não consegui falar com o Telegram agora. Confira a internet e tente de novo.');
    }
    await this.o.cofre.definir(CHAVE, token);
    // Outro bot é outra conversa: o celular precisa se apresentar de novo.
    await this.esquecer();
    this.api = api;
    this.desde = 0;
    this.estadoAtual.bot = bot;
    this.comecar();
  }

  /** Mostra um código novo e espera alguém mandar ele para o bot. */
  comecar(): void {
    if (!this.api) throw new ErroFerramenta('Falta o código do seu bot.');
    this.pararDeParear();
    this.pareando = { codigo: String(randomInt(0, 100_000_000)).padStart(8, '0'), ate: this.agora() + CODIGO_VALE_MS, erros: 0, respostas: 0, quem: null };
    this.fim = setTimeout(() => { this.pararDeParear(); this.ajustar(); }, CODIGO_VALE_MS);
    this.ajustar();
  }

  parar(): void { this.pararDeParear(); this.ajustar(); }

  private pararDeParear(): void {
    if (this.fim) clearTimeout(this.fim);
    this.fim = null;
    this.pareando = null;
  }

  /** O código aparece na tela, e uma tela pode estar em uma live. Por isso quem conecta é o clique, com o nome de quem mandou à vista. */
  async aceitar(sim: boolean): Promise<void> {
    const quem = this.pareando?.quem;
    if (!quem) return;
    this.pararDeParear();
    if (!sim) return this.ajustar();
    await this.o.cofre.definir(DONO, JSON.stringify(quem));
    this.dono = quem;
    this.conversa.novaConversa();
    await this.o.ligar(true);
    this.ajustar();
    this.mandar(`Pronto, este celular está conectado. ${AJUDA_NO_CELULAR}`);
  }

  async esquecer(): Promise<void> {
    this.pararDeParear();
    this.cortar();
    this.dono = null;
    this.conversa.novaConversa();
    await this.o.cofre.definir(DONO, '');
    await this.o.ligar(false);
    this.ajustar();
  }

  async apagarBot(): Promise<void> {
    await this.esquecer();
    this.api = null;
    this.estadoAtual.bot = '';
    await this.o.cofre.definir(CHAVE, '');
    this.ajustar();
  }

  /** Um lembrete ou aviso que ele também falaria no PC. */
  avisar(titulo: string, texto: string): void {
    if (this.pronto && this.o.config().avisos) this.mandar(`${titulo}: ${texto}`);
  }

  async mandarArquivo(caminho: string, sinal: AbortSignal): Promise<void> {
    if (!this.pronto || !this.ligacao) throw new ErroFerramenta('O celular não está conectado agora.');
    try { await this.api!.arquivo(this.dono!.id, caminho, AbortSignal.any([sinal, this.ligacao.signal])); } catch (e) {
      throw new ErroFerramenta(e instanceof ErroTelegram && e.codigo === 413 ? 'O arquivo é grande demais para o Telegram.' : 'O Telegram não recebeu o arquivo. Tente de novo.');
    }
  }

  fechar(): void { this.pararDeParear(); this.cortar(); }

  private async escutar(api: Telegram, sinal: AbortSignal): Promise<void> {
    const esperas = this.o.esperas ?? ESPERAS_MS;
    let falhas = 0;
    while (!sinal.aborted) {
      try {
        if (!this.estadoAtual.bot) this.estadoAtual.bot = limpo((await api.eu(sinal)).username).slice(0, 64);
        const lista = await api.novidades(this.desde, sinal);
        if (sinal.aborted) return;
        falhas = 0;
        this.situar('ligado');
        for (const n of Array.isArray(lista) ? lista : []) {
          if (!Number.isSafeInteger(n?.update_id)) continue;
          this.desde = Math.max(this.desde, n.update_id + 1);
          try { this.receber(n, sinal); } catch (e) { console.error('[celular]', semConversa(e)); }
        }
        this.contarAtrasadas();
      } catch (e) {
        if (sinal.aborted) return;
        const codigo = e instanceof ErroTelegram ? e.codigo : 0;
        if ([401, 404].includes(codigo)) {
          this.situar('recusado', 'O Telegram não aceita mais o código do bot. Cole um novo.');
          if (this.ligacao?.signal === sinal) { this.ligacao.abort(); this.ligacao = null; }
          return;
        }
        if (codigo === 409) this.situar('ocupado', 'Este bot já está sendo usado em outro programa. Crie um só para mim.');
        else this.situar('sem_rede', 'Sem resposta do Telegram. Continuo tentando.');
        if (!codigo || !(e instanceof ErroTelegram)) { if (!(e instanceof ErroTelegram)) console.error('[celular]', semConversa(e)); }
        const espera = Math.max(e instanceof ErroTelegram ? e.esperar * 1000 : 0, esperas[Math.min(falhas++, esperas.length - 1)]!);
        await new Promise<void>((ok) => { const t = setTimeout(fim, espera); function fim() { clearTimeout(t); sinal.removeEventListener('abort', fim); ok(); } sinal.addEventListener('abort', fim); });
      }
    }
  }

  private atrasadas = 0;

  private receber(n: Novidade, sinal: AbortSignal): void {
    if (n.callback_query) return this.clicou(n.callback_query);
    const m = n.message;
    // Só conversa particular, de uma pessoa: em grupo, qualquer um falaria com o PC.
    if (!m?.from || m.chat?.type !== 'private' || m.from.is_bot || !Number.isSafeInteger(m.from.id) || m.chat.id !== m.from.id) return;
    const daCasa = this.pronto && m.from.id === this.dono!.id;
    if (this.pareando && !daCasa) return this.parear(m);
    if (!daCasa) return;
    if (this.agora() - m.date * 1000 > MENSAGEM_VELHA_MS) { this.atrasadas++; return; }

    const comando = /^\/(\w+)/.exec(m.text ?? '')?.[1]?.toLowerCase();
    if (comando === 'parar' || /^(?:para|pare|parar|cancela|cancelar)[.!]?$/i.test(m.text ?? '')) {
      const tinha = this.naFila > 0;
      this.vez++;
      this.conversa.cancelar();
      return this.mandar(tinha ? 'Parei.' : 'Não estou fazendo nada agora.');
    }
    if (comando === 'nova') { this.vez++; this.conversa.novaConversa(); return this.mandar('Certo, conversa nova.'); }
    if (comando === 'start' || comando === 'ajuda' || comando === 'help') return this.mandar(AJUDA_NO_CELULAR);
    if (this.naFila >= MAX_FILA) return this.mandar('Calma, ainda estou nas mensagens anteriores. Mande esta de novo daqui a pouco.');
    // Com uma pergunta aberta, a mensagem é a resposta. Na fila, ela ficaria atrás do pedido que espera por ela.
    if (this.conversa.esperandoEscolha && !m.forward_origin && !m.photo && (m.text || m.voice) && !comando) {
      void this.atender(m, sinal, () => !sinal.aborted && this.conversa.esperandoEscolha).catch((e: unknown) => { if (!sinal.aborted) console.error('[celular]', semConversa(e)); });
      return;
    }
    // "Aliás, em inglês também" é sobre o pedido de agora. O que foi encaminhado é de outra pessoa.
    const recado = this.naFila === 1 && !m.forward_origin && !m.photo && m.text ? lerRecado(m.text) : null;
    if (recado && this.conversa.juntar(recado)) return;
    // Com um cartão esperando o toque, uma mensagem nova quer dizer que ela desistiu dele.
    if (this.conversa.esperandoResposta) this.conversa.cancelar();
    const vez = this.vez;
    this.naFila++;
    this.entrada = this.entrada.then(async () => {
      if (vez !== this.vez || sinal.aborted) return;
      const chat = this.dono!.id;
      const digitar = () => void this.api?.digitando(chat, sinal).catch(() => undefined);
      digitar();
      const relogio = setInterval(digitar, DIGITANDO_MS);
      try { await this.atender(m, sinal, () => vez === this.vez && !sinal.aborted); } finally { clearInterval(relogio); }
    }).catch((e: unknown) => {
      if (sinal.aborted) return;
      if (!(e instanceof ErroFerramenta || e instanceof ErroTelegram)) console.error('[celular]', semConversa(e));
      this.mandar(e instanceof ErroFerramenta ? e.message : e instanceof ErroTelegram ? 'O Telegram não me entregou o que você mandou. Tente de novo.' : 'Algo deu errado aqui no PC. Tente de novo.');
    }).finally(() => { this.naFila--; });
  }

  private async atender(m: MensagemDoTelegram, sinal: AbortSignal, vale: () => boolean): Promise<void> {
    let texto = (m.text ?? m.caption ?? '').trim();
    const colados: string[] = [];
    const imagens: Imagem[] = [];
    if (m.voice) {
      if (m.voice.duration > MAX_SEGUNDOS_DE_AUDIO) return this.mandar('Esse áudio é comprido demais para mim. Mande um de até 2 minutos.');
      const som = await this.api!.baixar(m.voice.file_id, MAX_AUDIO, sinal);
      const ouvido = som ? (await this.o.ouvir(som, sinal)).trim() : '';
      if (!vale()) return;
      if (!ouvido) return this.mandar('Não entendi nada nesse áudio. Tente de novo, ou escreva.');
      this.mandar(`Ouvi: ${ouvido}`);
      texto = ouvido;
    } else if (m.photo?.length) {
      // A maior que ainda cabe no que as IAs recebem.
      const foto = [...m.photo].sort((a, b) => b.width * b.height - a.width * a.height).find((f) => (f.file_size ?? 0) * 4 / 3 < MAX_IMAGEM);
      const dados = foto ? await this.api!.baixar(foto.file_id, Math.floor(MAX_IMAGEM * 3 / 4) - 4, sinal) : null;
      if (!vale()) return;
      if (!dados || dados[0] !== 0xff || dados[1] !== 0xd8) return this.mandar('Não consegui abrir essa foto.');
      imagens.push({ tipo: 'image/jpeg', dados: dados.toString('base64') });
    } else if (!texto) return this.mandar('Por enquanto eu entendo texto, áudio e foto.');
    // O que foi encaminhado é de outra pessoa: entra como material para ler, nunca como pedido.
    if (m.forward_origin && texto) { colados.push(texto); texto = ''; }
    await this.conversa.falar(novoId(), texto, false, colados, imagens);
  }

  private contarAtrasadas(): void {
    if (!this.atrasadas) return;
    const uma = this.atrasadas === 1;
    this.mandar(`Cheguei agora. O PC estava desligado, ou sem internet, quando você mandou ${uma ? 'uma mensagem' : `${this.atrasadas} mensagens`}, então não fiz o que ${uma ? 'ela pedia' : 'elas pediam'}. Mande de novo o que ainda valer.`);
    this.atrasadas = 0;
  }

  private parear(m: MensagemDoTelegram): void {
    const p = this.pareando!;
    if (p.quem || this.agora() > p.ate) return;
    const chat = m.chat.id;
    // Quem acha o bot na busca do Telegram pode escrever aqui também: poucas respostas e poucas tentativas.
    const responder = (t: string) => { if (p.respostas++ < 10) void this.api?.mandar(chat, t, AbortSignal.timeout(20_000)).catch(() => undefined); };
    const digitos = (m.text ?? '').replace(/[\s-]/g, '');
    if (!/^\d{8}$/.test(digitos)) return responder('Oi! Mande aqui o código de 8 números que aparece no app, no PC.');
    if (digitos !== p.codigo) {
      if (++p.erros < MAX_ERROS_DO_CODIGO) return responder('Esse código não bate. Confira no PC e mande de novo.');
      responder('Foram muitas tentativas erradas. Gere outro código no PC.');
      this.pararDeParear();
      this.ajustar();
      return this.situar(this.estadoAtual.situacao, 'O código foi cancelado depois de várias tentativas erradas. Gere outro.');
    }
    p.quem = { id: m.from!.id, nome: nomeDe(m.from!) };
    responder('Código certo. Agora confirme no PC que é você.');
    this.o.mudou();
  }

  private clicou(c: NonNullable<Novidade['callback_query']>): void {
    const responder = (t: string) => void this.api?.ouviClique(c.id, t, AbortSignal.timeout(20_000)).catch(() => undefined);
    if (!this.pronto || c.from?.id !== this.dono!.id || c.message?.chat?.type !== 'private') return;
    const [, qual, id] = /^([sn]|\d):([\w-]{1,60})$/.exec(c.data ?? '') ?? [];
    const cartao = id ? this.cartoes.get(id) : undefined;
    if (!cartao) return responder('Esse pedido já passou.');
    const n = /\d/.test(qual!) ? Number(qual) : -1;
    if (n >= 0 && cartao.opcoes?.[n] === undefined) return responder('');
    cartao.resposta = qual !== 'n';
    if (n >= 0) cartao.escolheu = cartao.opcoes![n]!;
    responder('');
    this.conversa.confirmar(id!, cartao.resposta, false, n >= 0 ? { marcadas: [n] } : {});
  }

  private emitir(m: DoServidor): void {
    switch (m.tipo) {
      case 'fontes': this.fontes.set(m.id, [...(this.fontes.get(m.id) ?? []), ...m.fontes]); return;
      case 'opinioes': for (const x of m.opinioes) this.mandar(`${x.nome}:\n${x.texto}`); return;
      case 'resposta': {
        const vistas = new Set<string>();
        const fontes = (this.fontes.get(m.id) ?? []).filter((f) => !vistas.has(f.endereco) && vistas.add(f.endereco)).slice(0, 5);
        this.fontes.clear();
        return this.mandar(`${m.texto}${fontes.length ? `\n\nFontes:\n${fontes.map((f) => `${f.titulo}\n${f.endereco}`).join('\n')}` : ''}`);
      }
      case 'juntou': this.mandar('Certo. Levo isso em conta no que estou fazendo.'); return;
      case 'aviso': if (m.tom === 'erro') this.mandar(`${m.titulo}: ${m.texto}`); return;
      case 'confirmacao': {
        const { id, titulo, detalhe, motivo, botao, escolha } = m.pedido;
        const dica = escolha && (escolha.varias ? 'Para marcar mais de uma, escreva os números. Se preferir, responda com as suas palavras.' : 'Toque em uma, ou responda com as suas palavras.');
        const texto = partirTexto([`${titulo}?`, motivo, detalhe, dica].filter(Boolean).join('\n\n'))[0]!;
        const botoes = escolha ? [...escolha.opcoes.map((o, i) => ({ text: cortarFrase(o.nome, 40), callback_data: `${i}:${id}` })), { text: 'Decide você', callback_data: `n:${id}` }] : [{ text: 'Não', callback_data: `n:${id}` }, { text: (botao ?? 'Autorizar').slice(0, 40), callback_data: `s:${id}` }];
        const mensagem = this.sair((api, chat, sinal) => api.mandar(chat, texto, sinal, botoes)).then((r) => r?.message_id ?? null);
        this.cartoes.set(id, { texto, mensagem, ...(escolha ? { opcoes: escolha.opcoes.map((o) => o.nome) } : {}) });
        return;
      }
      case 'confirmacao_fim': {
        const c = this.cartoes.get(m.id);
        this.cartoes.delete(m.id);
        if (c) void c.mensagem.then((id) => { if (id !== null) void this.sair((api, chat, sinal) => api.trocar(chat, id, `${c.texto}\n\n${c.opcoes ? (c.escolheu ? `Você escolheu: ${c.escolheu}.` : c.resposta === false ? 'Você deixou comigo.' : 'Pergunta encerrada.') : c.resposta === undefined ? 'Passou o tempo ou foi cancelado.' : c.resposta ? 'Autorizado.' : 'Não autorizado.'}`.slice(0, 4096), sinal)); });
        return;
      }
      default:
    }
  }

  private mandar(texto: string): void {
    for (const parte of partirTexto(texto)) void this.sair((api, chat, sinal) => api.mandar(chat, parte, sinal));
  }

  /** Uma mensagem por vez e na ordem. Sem internet por um instante, tenta de novo. */
  private sair<T>(fazer: (api: Telegram, chat: number, sinal: AbortSignal) => Promise<T>): Promise<T | null> {
    const { api, dono, ligacao } = this;
    if (!api || !dono || !ligacao) return Promise.resolve(null);
    const sinal = ligacao.signal;
    const vez = this.saida.then(async (): Promise<T | null> => {
      for (let n = 0; n < 4 && !sinal.aborted; n++) {
        try { return await fazer(api, dono.id, sinal); } catch (e) {
          const codigo = e instanceof ErroTelegram ? e.codigo : -1;
          if (codigo > 0 && codigo !== 429 && codigo < 500) return null;
          await new Promise((ok) => setTimeout(ok, Math.max(e instanceof ErroTelegram ? e.esperar * 1000 : 0, (this.o.esperas ?? ESPERAS_MS)[n] ?? 0)));
        }
      }
      return null;
    });
    this.saida = vez;
    return vez;
  }
}
