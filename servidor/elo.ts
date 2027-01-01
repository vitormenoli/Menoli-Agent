import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { lerRespostaDada } from '../nucleo/perguntas';
import type { Assistente } from '../nucleo/assistente';
import { conferirImagens } from '../nucleo/anexos';
import { compromisso, deTexto, ErroDoElo, iguais, MAX_CELULARES, MAX_CORPO, numeroBonito, numeroDosDois, Par, paraTexto, PAREAR_VALE_MS, podePeloElo, PORTA_DO_ELO, provaDoCelular, provaDoPc, segredoDosDois, SEM_ELO, sorteio, Tubo, VERSAO_DO_ELO, type Bytes, type ConfigElo, type EstadoElo } from '../nucleo/elo';
import { MAX_RECADO } from '../nucleo/recados';
import { semConversa } from '../nucleo/erro';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { Args } from '../nucleo/esquema';
import type { DoServidor } from '../nucleo/protocolo';
import type { Cofre } from './cofre';
import { ipPublico } from './rede';

const GUARDADO = 'elo';
const MAX_CONVITE = 4096;
const PULSO_MS = 15_000;
/** Sem ninguém ouvindo por este tempo, a visita acaba. */
const SUMIU_MS = 60_000;
/** O que aconteceu enquanto o celular trocava de rede ainda chega. */
const ESPERA_MS = 10 * 60_000;
const MAX_ESPERANDO = 80;
const MAX_ERROS_POR_MINUTO = 20;
/** O resto é da tela do PC: retrato com os ajustes, vozes, arquivos de backup. */
const PARA_O_CELULAR = new Set<DoServidor['tipo']>(['estado', 'trecho', 'fontes', 'fotos', 'opinioes', 'etapas', 'passo', 'resposta', 'calado', 'juntou', 'confirmacao', 'confirmacao_fim', 'aviso', 'conversa_limpa']);

interface Guardado { id: string; nome: string; segredo: string }
interface Visita { id: string; tubo: Tubo; entrada: Promise<unknown>; saida: ServerResponse | null; fila: Promise<unknown>; pulso: NodeJS.Timeout | null; fim: NodeJS.Timeout | null }
interface Conversa { assistente: Assistente; /** Pedidos já recebidos: o celular repete quando a resposta se perde no caminho. */ vistos: string[]; visita: Visita | null; esperando: Array<{ m: DoServidor; ate: number }> }
interface Pareando {
  ate: number;
  relogio: NodeJS.Timeout;
  tentativas: number;
  convite: { id: string; nome: string; par: Par; publica: Bytes; nonce: Bytes; numero: string; desde: number; segredo: Bytes | null; responder: ((aceito: boolean) => void) | null; decidido: Promise<boolean> } | null;
}

/** As ferramentas do app que valem para quem fala de longe. */
export class RegistroDoElo extends Registro {
  constructor(private readonly base: Registro, private readonly config: () => ConfigElo) { super(); }
  private pode(nome: string): boolean { return podePeloElo(nome, this.config()); }
  override obter(nome: string): Ferramenta | undefined { return this.pode(nome) ? this.base.obter(nome) : undefined; }
  override todas(): Ferramenta[] { return this.base.todas().filter((f) => this.pode(f.nome)); }
  override porFrase(texto: string): { acao: string; args: Args } | null { const p = this.base.porFrase(texto); return p && this.pode(p.acao) ? p : null; }
}

/** Endereços deste PC na rede de casa. A rede de máquina virtual fica de fora: o celular não chega nela. */
export function enderecosDaCasa(redes = networkInterfaces()): string[] {
  return Object.entries(redes).filter(([nome]) => !/vethernet|virtualbox|vmware|docker|wsl|^br-|^veth|loopback/i.test(nome))
    .flatMap(([, lista]) => lista ?? []).filter((r) => r.family === 'IPv4' && !r.internal && !ipPublico(r.address) && !r.address.startsWith('169.254.')).map((r) => r.address);
}

export interface PartesDoElo {
  cofre: Pick<Cofre, 'obter' | 'definir'>;
  config(): ConfigElo;
  ligar(sim: boolean): Promise<void>;
  mudou(): void;
  /** O nome que aparece no celular. */
  nome: string;
  assistente(emitir: (m: DoServidor) => void): Assistente;
  porta?: number;
  /** Só nos testes: `127.0.0.1` em vez da rede. */
  onde?: string;
  agora?: () => number;
}

class Recusa extends Error { constructor(readonly codigo: number) { super(String(codigo)); } }

/**
 * A porta por onde o aplicativo do celular entra. Só existe com a chave ligada na tela do PC, e nada passa por ela sem o segredo combinado no clique:
 * antes disso ela só sabe dizer que é um Menoli e, durante três minutos depois de "Conectar um celular", mostrar um número.
 */
export class Elo {
  private readonly agora: () => number;
  private servidor: Server | null = null;
  private situacao: EstadoElo['situacao'] = 'desligado';
  private celulares: Guardado[] = [];
  private readonly conversas = new Map<string, Conversa>();
  private pareando: Pareando | null = null;
  private erros: number[] = [];
  private enderecos: string[] = [];

  constructor(private readonly o: PartesDoElo) { this.agora = o.agora ?? (() => Date.now()); }

  abrir(): void {
    try {
      const lista = JSON.parse(this.o.cofre.obter(GUARDADO, '') ?? '[]') as Guardado[];
      this.celulares = Array.isArray(lista) ? lista.filter((c) => typeof c?.id === 'string' && typeof c.nome === 'string' && typeof c.segredo === 'string').slice(0, MAX_CELULARES) : [];
    } catch { this.celulares = []; }
    this.ajustar();
  }

  estado(): EstadoElo {
    const p = this.pareando;
    return {
      ...SEM_ELO, situacao: this.situacao, enderecos: this.enderecos, ate: p?.ate ?? 0,
      pedido: p?.convite?.numero ? { nome: p.convite.nome, numero: numeroBonito(p.convite.numero) } : null,
      celulares: this.celulares.map(({ id, nome }) => ({ id, nome, aqui: Boolean(this.conversas.get(id)?.visita?.saida) })),
    };
  }

  /** Abre ou fecha a porta, conforme o que a pessoa escolheu. */
  ajustar(): void {
    const quer = this.o.config().ligado || this.pareando !== null;
    if (!quer) this.cortar(); else if (!this.servidor) this.escutar();
    this.o.mudou();
  }

  private escutar(): void {
    const s = createServer({ headersTimeout: 10_000, requestTimeout: 60_000, maxHeaderSize: 8192 }, (q, r) => {
      this.atender(q, r, () => this.servidor === s).catch((e: unknown) => {
        const codigo = e instanceof Recusa ? e.codigo : e instanceof ErroDoElo ? (e.motivo === 'forma' ? 400 : 403) : e instanceof SyntaxError ? 400 : 500;
        if (codigo === 500) console.error('[elo]', semConversa(e));
        if (codigo === 403) this.erros.push(this.agora());
        if (r.headersSent) r.end(); else r.writeHead(codigo, { 'content-type': 'application/json', connection: 'close' }).end('{}');
      });
    });
    s.maxConnections = 40;
    s.on('error', (e: NodeJS.ErrnoException) => {
      if (this.servidor !== s) return;
      this.servidor = null;
      this.situacao = 'ocupada';
      if (e.code !== 'EADDRINUSE') console.error('[elo]', semConversa(e));
      this.o.mudou();
    });
    s.on('listening', () => { if (this.servidor !== s) return; this.situacao = 'ligado'; this.enderecos = enderecosDaCasa(); this.o.mudou(); });
    this.servidor = s;
    s.listen(this.o.porta ?? PORTA_DO_ELO, this.o.onde ?? '0.0.0.0');
  }

  get porta(): number { const a = this.servidor?.address(); return a && typeof a === 'object' ? a.port : 0; }

  /** `agora`: o programa está fechando. Senão, a última resposta ("não é meu celular") ainda sai antes de a conexão cair. */
  private cortar(agora = false): void {
    this.pararDeParear();
    for (const id of [...this.conversas.keys()]) this.largar(id);
    const s = this.servidor;
    this.servidor = null;
    s?.close();
    if (agora) s?.closeAllConnections(); else setTimeout(() => s?.closeAllConnections(), 500).unref();
    this.situacao = 'desligado';
  }

  // ---------------------------------------------------------------- cliques no PC

  comecar(): void {
    this.pararDeParear();
    this.pareando = { ate: this.agora() + PAREAR_VALE_MS, tentativas: 0, convite: null, relogio: setTimeout(() => { this.pararDeParear(); this.ajustar(); }, PAREAR_VALE_MS) };
    this.ajustar();
  }
  parar(): void { this.pararDeParear(); this.ajustar(); }

  private pararDeParear(): void {
    if (!this.pareando) return;
    clearTimeout(this.pareando.relogio);
    this.pareando.convite?.responder?.(false);
    this.pareando = null;
  }

  async aceitar(sim: boolean): Promise<void> {
    const c = this.pareando?.convite;
    if (!c?.numero || !c.segredo) return;
    if (!sim) { this.pararDeParear(); return this.ajustar(); }
    const novo: Guardado = { id: c.id, nome: c.nome, segredo: paraTexto(c.segredo) };
    await this.guardar([novo, ...this.celulares].slice(0, MAX_CELULARES));
    await this.o.ligar(true);
    c.responder?.(true);
    c.responder = null;
    this.pararDeParear();
    this.ajustar();
  }

  async esquecer(id: string): Promise<void> {
    if (!this.celulares.some((c) => c.id === id)) return;
    await this.guardar(this.celulares.filter((c) => c.id !== id));
    if (!this.celulares.length) await this.o.ligar(false);
    this.ajustar();
  }

  private async guardar(lista: Guardado[]): Promise<void> {
    // Quem sai deixa de valer já. Gravar demora no Windows, e nesse meio tempo ele tentaria voltar.
    const saem = this.celulares.filter((c) => !lista.some((x) => x.id === c.id));
    this.celulares = this.celulares.filter((c) => !saem.includes(c));
    for (const c of saem) this.largar(c.id);
    await this.o.cofre.definir(GUARDADO, lista.length ? JSON.stringify(lista) : '');
    this.celulares = lista;
  }

  /** Um lembrete ou aviso que ele também falaria no PC: só para quem está com o aplicativo aberto. */
  avisar(m: Extract<DoServidor, { tipo: 'aviso' }>): void { for (const c of this.conversas.values()) if (c.visita?.saida) this.mandar(c, m); }

  /** O registro de atividades do PC mostra tudo, então ele também desfaz o que veio daqui. */
  donoDaVolta(id: string): Assistente | undefined { return [...this.conversas.values()].find((c) => c.assistente.temVolta(id))?.assistente; }

  fechar(): void { this.cortar(true); }

  // ---------------------------------------------------------------- o que chega

  /** `aberta`: a porta por onde este pedido entrou continua aberta. */
  private async atender(q: IncomingMessage, r: ServerResponse, aberta: () => boolean): Promise<void> {
    const de = q.socket.remoteAddress ?? '';
    // Um site aberto no navegador sempre diz de onde vem; o aplicativo, nunca. E ninguém de fora da casa entra, nem com a porta aberta no roteador.
    if (q.headers.origin !== undefined || q.headers['sec-fetch-site'] !== undefined || ipPublico(de)) throw new Recusa(404);
    const caminho = q.url ?? '';
    // Com a porta já fechada, esta é a última resposta: sem dizer isso, o celular faria o próximo pedido por uma conexão que vai cair.
    const responder = (dados: unknown) => r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(aberta() ? {} : { connection: 'close' }) }).end(JSON.stringify(dados));
    if (q.method === 'GET' && caminho === '/elo') return void responder({ menoli: VERSAO_DO_ELO });
    if (q.method !== 'POST') throw new Recusa(404);
    const umMinuto = this.agora() - 60_000;
    this.erros = this.erros.filter((t) => t > umMinuto);
    // Só na entrada: quem erra de fora não pode calar quem já está dentro.
    if (this.erros.length >= MAX_ERROS_POR_MINUTO && !['/elo/mandar', '/elo/ouvir'].includes(caminho)) throw new Recusa(429);
    switch (caminho) {
      case '/elo/convite': return void responder(await this.convite(await corpo(q, MAX_CONVITE)));
      case '/elo/numero': return void responder(await this.numero(await corpo(q, MAX_CONVITE)));
      case '/elo/decisao': return void responder(await this.decisao(await corpo(q, MAX_CONVITE), r));
      case '/elo/entrar': return void responder(await this.entrar(await corpo(q, MAX_CONVITE)));
      // Quem não tem visita aberta não ocupa a memória do PC com um pedido grande.
      case '/elo/mandar': { this.daVisita(q.headers['x-menoli-visita']); await this.receber(await corpo(q, MAX_CORPO)); return void responder({}); }
      case '/elo/ouvir': return this.ouvir(await corpo(q, MAX_CONVITE), r);
      default: throw new Recusa(404);
    }
  }

  // Conectar, em três passos. O PC se compromete com o número dele antes de conhecer o do celular, então ninguém no meio consegue escolher um que bata.

  private async convite(m: Record<string, unknown>): Promise<unknown> {
    const p = this.pareando;
    if (!p) throw new Recusa(409);
    // Um celular que caiu no meio do caminho, antes de haver um número na tela, não prende a vez.
    const antes = p.convite;
    if ((antes && (antes.numero || this.agora() - antes.desde < 8000)) || ++p.tentativas > 5) throw new Recusa(423);
    const publica = deTexto(m.publica, 65);
    const nome = (typeof m.nome === 'string' ? m.nome : '').replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u2069]/g, '').trim().slice(0, 40) || 'Celular sem nome';
    let responder!: (aceito: boolean) => void;
    const decidido = new Promise<boolean>((ok) => { responder = ok; });
    const convite = { id: paraTexto(sorteio(12)), nome, par: await Par.novo(), publica, nonce: sorteio(), numero: '', desde: this.agora(), segredo: null, responder, decidido };
    if (this.pareando !== p || p.convite !== antes || antes?.numero) throw new Recusa(423);
    p.convite = convite;
    return { id: convite.id, nome: this.o.nome, publica: paraTexto(convite.par.publica), compromisso: paraTexto(await compromisso(convite.nonce, convite.par.publica, publica)) };
  }

  private async numero(m: Record<string, unknown>): Promise<unknown> {
    const c = this.pareando?.convite;
    if (!c || m.id !== c.id || c.numero) throw new Recusa(409);
    const doCelular = deTexto(m.nonce, 32);
    c.numero = await numeroDosDois(c.publica, c.par.publica, doCelular, c.nonce);
    c.segredo = await segredoDosDois(await c.par.com(c.publica), c.publica, c.par.publica, doCelular, c.nonce);
    this.o.mudou();
    return { nonce: paraTexto(c.nonce) };
  }

  private async decisao(m: Record<string, unknown>, r: ServerResponse): Promise<unknown> {
    const p = this.pareando, c = p?.convite;
    if (!p || !c || m.id !== c.id || !c.numero) throw new Recusa(409);
    // O celular desistiu ou fechou: o pedido sai da tela do PC.
    const largou = new Promise<boolean>((ok) => r.on('close', () => { if (!r.writableEnded) ok(false); }));
    const aceito = await Promise.race([c.decidido, largou]);
    if (!aceito && this.pareando === p && p.convite === c) { p.convite = null; this.o.mudou(); }
    return { aceito };
  }

  // Cada visita.

  private async entrar(m: Record<string, unknown>): Promise<unknown> {
    const quem = this.celulares.find((c) => c.id === m.id);
    if (!quem || !this.o.config().ligado) throw new ErroDoElo('recusado');
    const segredo = deTexto(quem.segredo), publica = deTexto(m.publica, 65), nonce = deTexto(m.nonce, 32);
    if (!iguais(await provaDoCelular(segredo, publica, nonce), deTexto(m.prova, 32))) throw new ErroDoElo('recusado');
    const par = await Par.novo(), meu = sorteio();
    const tubo = await Tubo.abrir('pc', segredo, await par.com(publica), nonce, meu);
    if (!this.celulares.includes(quem)) throw new ErroDoElo('recusado');
    const conversa = this.conversas.get(quem.id) ?? this.nova(quem.id);
    this.encerrar(conversa);
    const visita: Visita = { id: paraTexto(sorteio(18)), tubo, entrada: Promise.resolve(), fila: Promise.resolve(), saida: null, pulso: null, fim: null };
    conversa.visita = visita;
    this.contarSumico(conversa, visita);
    return { visita: visita.id, publica: paraTexto(par.publica), nonce: paraTexto(meu), prova: paraTexto(await provaDoPc(segredo, publica, nonce, par.publica, meu)) };
  }

  private nova(id: string): Conversa {
    const c: Conversa = { assistente: this.o.assistente((m) => { if (PARA_O_CELULAR.has(m.tipo)) this.mandar(c, m); }), visita: null, esperando: [], vistos: [] };
    this.conversas.set(id, c);
    return c;
  }

  private daVisita(id: unknown): { conversa: Conversa; visita: Visita } {
    for (const conversa of this.conversas.values()) if (conversa.visita && conversa.visita.id === id) return { conversa, visita: conversa.visita };
    // Não é um ataque: o PC reiniciou, ou a visita venceu. O celular entra de novo.
    throw new Recusa(410);
  }

  /** Uma de cada vez, na ordem: a conta das mensagens só cresce. */
  private abrirLinha(v: Visita, linha: unknown): Promise<unknown> {
    if (typeof linha !== 'string') throw new ErroDoElo('forma');
    const vez = v.entrada.then(() => v.tubo.abrir(linha));
    v.entrada = vez.catch(() => undefined);
    return vez;
  }

  private async receber(corpo: Record<string, unknown>): Promise<void> {
    const { conversa, visita } = this.daVisita(corpo.visita);
    const { assistente } = conversa;
    const m = await this.abrirLinha(visita, corpo.linha) as Record<string, unknown>;
    if (typeof m !== 'object' || m === null) throw new ErroDoElo('forma');
    const curto = (v: unknown, max = 100): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
    switch (m.tipo) {
      case 'falar': {
        if (!curto(m.id) || typeof m.texto !== 'string' || m.texto.length > 20_000) throw new ErroDoElo('forma');
        if (conversa.vistos.includes(m.id)) return;
        conversa.vistos = [...conversa.vistos.slice(-49), m.id];
        const anexos = Array.isArray(m.anexos) ? m.anexos.filter((a): a is string => typeof a === 'string').slice(0, 5).map((a) => a.slice(0, 200_000)) : [];
        void assistente.falar(m.id, m.texto, false, anexos, conferirImagens(m.imagens) ?? []).catch((e: unknown) => console.error('[elo]', semConversa(e)));
        return;
      }
      case 'juntar': if (typeof m.vez === 'number' && curto(m.texto, MAX_RECADO)) this.mandar(conversa, { tipo: 'juntar_fim', vez: m.vez, deu: assistente.juntar(m.texto), texto: m.texto }); return;
      case 'confirmar': if (curto(m.id)) assistente.confirmar(m.id, m.aceita === true, false, lerRespostaDada(m)); return;
      case 'cancelar': assistente.cancelar(); return;
      case 'nova_conversa': assistente.novaConversa(m.temporaria === true); return;
      default: throw new ErroDoElo('forma');
    }
  }

  private async ouvir(corpo: Record<string, unknown>, r: ServerResponse): Promise<void> {
    const { conversa, visita } = this.daVisita(corpo.visita);
    // Só quem tem o segredo escreve esta linha, e ela vale uma vez.
    if ((await this.abrirLinha(visita, corpo.linha) as { tipo?: unknown } | null)?.tipo !== 'ouvir') throw new ErroDoElo('forma');
    if (conversa.visita !== visita) throw new Recusa(410);
    visita.saida?.end();
    // Com text/plain, o iPhone segura a resposta até juntar 512 bytes, para adivinhar o tipo dela, e a conexão nunca abria.
    r.writeHead(200, { 'content-type': 'application/x-ndjson', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
    r.write('\n');
    r.on('error', () => undefined);
    visita.saida = r;
    if (visita.fim) { clearTimeout(visita.fim); visita.fim = null; }
    if (visita.pulso) clearInterval(visita.pulso);
    visita.pulso = setInterval(() => r.write('\n'), PULSO_MS);
    r.on('close', () => {
      if (visita.saida !== r) return;
      visita.saida = null;
      if (visita.pulso) clearInterval(visita.pulso);
      this.contarSumico(conversa, visita);
      this.o.mudou();
    });
    const agora = this.agora();
    for (const { m, ate } of conversa.esperando.splice(0)) if (ate > agora) this.mandar(conversa, m);
    this.o.mudou();
  }

  private contarSumico(c: Conversa, v: Visita): void {
    v.fim = setTimeout(() => { if (c.visita === v) this.encerrar(c); }, SUMIU_MS);
    v.fim.unref();
  }

  private mandar(c: Conversa, m: DoServidor): void {
    const v = c.visita;
    if (!v?.saida) {
      // Pedaço de frase e "estou pensando" não servem depois.
      if (m.tipo === 'resposta' || m.tipo === 'confirmacao' || m.tipo === 'confirmacao_fim' || m.tipo === 'fotos' || m.tipo === 'fontes') c.esperando = [...c.esperando.slice(1 - MAX_ESPERANDO), { m, ate: this.agora() + ESPERA_MS }];
      return;
    }
    const { saida } = v;
    v.fila = v.fila.then(async () => { const linha = await v.tubo.fechar(m); if (v.saida === saida) saida.write(`${linha}\n`); }).catch((e: unknown) => console.error('[elo]', semConversa(e)));
  }

  private encerrar(c: Conversa): void {
    const v = c.visita;
    c.visita = null;
    if (!v) return;
    if (v.pulso) clearInterval(v.pulso);
    if (v.fim) clearTimeout(v.fim);
    const { saida } = v;
    v.saida = null;
    saida?.end();
  }

  private largar(id: string): void {
    const c = this.conversas.get(id);
    if (!c) return;
    this.conversas.delete(id);
    c.assistente.cancelar();
    this.encerrar(c);
  }
}

async function corpo(q: IncomingMessage, maximo: number): Promise<Record<string, unknown>> {
  if (Number(q.headers['content-length'] ?? 0) > maximo) throw new Recusa(413);
  const partes: Buffer[] = [];
  let total = 0;
  for await (const p of q as AsyncIterable<Buffer>) {
    total += p.length;
    if (total > maximo) throw new Recusa(413);
    partes.push(p);
  }
  const m: unknown = JSON.parse(Buffer.concat(partes).toString('utf8'));
  if (typeof m !== 'object' || m === null || Array.isArray(m)) throw new ErroDoElo('forma');
  return m as Record<string, unknown>;
}
