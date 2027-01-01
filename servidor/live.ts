import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { ChatDaLive, lerPagina, resumoDaLive, type CanalDaLive, type EtapaDaLive, type LiveNaTela } from '../nucleo/live';
import { videoDoYoutube } from '../nucleo/midia';
import { QUEM_PEDE } from '../nucleo/pesquisa';

const API = 'https://www.googleapis.com/youtube/v3';
export const ENDERECO_DO_YOUTUBE = 'https://www.googleapis.com';
const PRAZO_MS = 15_000;
/** O YouTube dá 10 mil pontos por dia de graça. Cada olhada no chat gasta 5, e cada olhada no vídeo gasta 1. */
const PONTOS_DO_CHAT = 5, PONTOS_DO_VIDEO = 1, PONTOS_DA_BUSCA = 1;
/** Mais espaçado conforme gasta, para uma live de seis horas caber no dia. */
export const ritmo = (gastos: number): number => (gastos < 5000 ? 8_000 : gastos < 8000 ? 12_000 : 20_000);
const ESPERA_MAX = 60_000, DESISTE_MS = 15 * 60_000;
/** De quantas em quantas olhadas confere quem está assistindo e o título. */
const A_CADA = 12;

type Motivo = 'chave' | 'desligada' | 'restrita' | 'cota' | 'acabou' | 'fechado' | 'pagina' | 'passa';
class ErroDoYoutube extends Error { constructor(readonly motivo: Motivo, texto: string) { super(texto); } }

const DITOS: Record<Exclude<Motivo, 'passa' | 'pagina'>, string> = {
  chave: 'O YouTube não aceitou a chave. Confira se ela foi copiada inteira, em Configurações, na aba Internet.',
  desligada: 'A chave funciona, mas a YouTube Data API v3 não está ativada no projeto dela. Ative no Google Cloud, espere uns minutos e tente de novo.',
  restrita: 'Essa chave está restrita e não deixa usar o YouTube daqui. No Google Cloud, libere a YouTube Data API v3 nela.',
  cota: 'O limite gratuito do YouTube para essa chave acabou por hoje. Ele volta amanhã.',
  acabou: 'Essa live já acabou.',
  fechado: 'O chat dessa live está desligado ou é só para alguns. Sem chat aberto eu não consigo ler.',
};

/** Por que o YouTube disse não. O texto dele não vai para a tela: pode trazer pedaço da chave ou do projeto. */
function porque(status: number, cru: unknown): ErroDoYoutube {
  const e = Object(Object(cru).error) as { message?: unknown; errors?: unknown; details?: unknown };
  const motivos = [...(Array.isArray(e.errors) ? e.errors : []), ...(Array.isArray(e.details) ? e.details : [])].map((x) => String(Object(x).reason ?? '')).join(' ');
  const qual: Motivo = /liveChatEnded/.test(motivos) ? 'acabou' : /liveChatDisabled|liveChatNotFound/.test(motivos) ? 'fechado' : /quotaExceeded|dailyLimitExceeded/i.test(motivos) ? 'cota'
    : /accessNotConfigured|SERVICE_DISABLED/.test(motivos) ? 'desligada' : /_BLOCKED|ipRefererBlocked/.test(motivos) ? 'restrita' : /keyInvalid|API_KEY_INVALID|keyExpired/.test(motivos) || /api key/i.test(String(e.message ?? '')) ? 'chave'
      : /pageToken|invalidPageToken/i.test(motivos) ? 'pagina' : /rateLimit|RATE_LIMIT/i.test(motivos) || status === 429 || status >= 500 ? 'passa' : status === 401 ? 'chave' : status === 403 || status === 404 ? 'fechado' : 'passa';
  return new ErroDoYoutube(qual, qual === 'passa' || qual === 'pagina' ? `O YouTube respondeu com o erro ${status}.` : DITOS[qual]);
}

interface Fontes {
  chave(): string | undefined;
  /** Como o público chama quem está na live. */
  nomes(): string[];
  mudou(): void;
  aviso(texto: string, tom: 'info' | 'erro', falar: boolean): void;
  buscar?: typeof fetch;
  agora?(): number;
}
interface DoVideo { titulo: string; canal: string; idDoCanal: string; chat: string; assistindo?: number; estado: string; acabou: boolean }

/** Lê o chat de uma live pela API oficial do YouTube, só com a chave da pessoa. Não entra na conta de ninguém e não escreve nada lá. */
export class LiveDoYoutube {
  chat: ChatDaLive | null = null;
  private video = '';
  private titulo = '';
  private canal = '';
  private idDoCanal = '';
  private idDoChat = '';
  private pagina = '';
  private etapa: EtapaDaLive = 'entrando';
  private erro = '';
  private assistindo: number | undefined;
  private gastos = 0;
  private olhadas = 0;
  private falhas = 0;
  private semSinalDesde = 0;
  private corte = new AbortController();
  private relogio: NodeJS.Timeout | undefined;

  constructor(private readonly f: Fontes) {}

  private agora(): number { return this.f.agora?.() ?? Date.now(); }
  get ligada(): boolean { return this.chat !== null; }
  get lendo(): boolean { return this.ligada && this.etapa !== 'acabou'; }
  get assunto(): string { return this.titulo; }
  /** Quem está ao vivo, pelo nome do canal. */
  get dono(): string { return this.canal; }
  get deQuem(): CanalDaLive | null { return this.ligada && this.idDoCanal && this.canal ? { id: this.idDoCanal, nome: this.canal } : null; }

  estado(): LiveNaTela | null {
    return this.chat && { video: this.video, titulo: this.titulo, etapa: this.etapa, ...(this.deQuem ? { canal: this.deQuem } : {}), ...(this.erro ? { erro: this.erro } : {}), ...(this.assistindo === undefined ? {} : { assistindo: this.assistindo }), ...this.chat.estado() };
  }

  private async pedir(caminho: string, q: Record<string, string>, pontos: number, sinal: AbortSignal): Promise<unknown> {
    const chave = this.f.chave();
    if (!chave) throw new ErroDoYoutube('chave', 'Falta a chave do YouTube.');
    this.gastos += pontos;
    // A chave vai no cabeçalho: no endereço ela poderia aparecer em um registro.
    const r = await (this.f.buscar ?? fetch)(`${API}/${caminho}?${new URLSearchParams(q).toString()}`, { headers: { 'x-goog-api-key': chave, 'user-agent': QUEM_PEDE }, redirect: 'error', signal: AbortSignal.any([sinal, AbortSignal.timeout(PRAZO_MS)]) });
    const j = await r.json().catch(() => null) as unknown;
    if (!r.ok) throw porque(r.status, j);
    return j;
  }

  private async olharVideo(id: string, sinal: AbortSignal): Promise<DoVideo | null> {
    const j = Object(await this.pedir('videos', { part: 'snippet,liveStreamingDetails', id, fields: 'items(snippet(title,channelId,channelTitle,liveBroadcastContent),liveStreamingDetails(activeLiveChatId,concurrentViewers,actualStartTime,actualEndTime))' }, PONTOS_DO_VIDEO, sinal)) as { items?: unknown };
    const [item] = Array.isArray(j.items) ? j.items as unknown[] : [];
    if (!item) return null;
    const s = Object(Object(item).snippet) as Record<string, unknown>, d = Object(Object(item).liveStreamingDetails) as Record<string, unknown>, n = Number(d.concurrentViewers);
    return { titulo: String(s.title ?? '').slice(0, 200), canal: String(s.channelTitle ?? '').slice(0, 100), idDoCanal: typeof s.channelId === 'string' ? s.channelId : '', chat: typeof d.activeLiveChatId === 'string' ? d.activeLiveChatId : '', estado: String(s.liveBroadcastContent ?? 'none'), acabou: typeof d.actualEndTime === 'string', ...(d.concurrentViewers !== undefined && Number.isFinite(n) ? { assistindo: n } : {}) };
  }

  /** A live que está no ar agora no canal. A busca do YouTube tem um limite só dela, de 100 por dia. */
  async entrarNoCanal(c: CanalDaLive, sinal: AbortSignal): Promise<void> {
    let j: unknown;
    try { j = await this.pedir('search', { part: 'id', channelId: c.id, eventType: 'live', type: 'video', order: 'date', maxResults: '1', fields: 'items(id(videoId))' }, PONTOS_DA_BUSCA, sinal); } catch (e) { throw this.paraPessoa(e, sinal); }
    const itens = Object(j).items as unknown, id = Object(Object(Array.isArray(itens) ? itens[0] : null).id).videoId as unknown;
    if (typeof id !== 'string') throw new ErroFerramenta(`Não achei nenhuma live pública no ar em ${c.nome}. Se ela acabou de começar, o YouTube demora um pouco para mostrar: espere um minuto ou mande o link.`);
    await this.entrar(`https://www.youtube.com/watch?v=${id}`, sinal);
  }

  /** Entra em uma live e faz a primeira leitura: quando volta, as perguntas que já estavam lá estão na tela. */
  async entrar(link: string, sinal?: AbortSignal): Promise<void> {
    const id = videoDoYoutube(link);
    if (!id) throw new ErroFerramenta('Esse endereço não é de uma live do YouTube. Copie o link da página da live.');
    if (this.ligada && this.video === id && this.etapa !== 'acabou') return;
    const corte = new AbortController(), ate = sinal ? AbortSignal.any([sinal, corte.signal]) : corte.signal;
    let v: DoVideo | null;
    try { v = await this.olharVideo(id, ate); } catch (e) { throw this.paraPessoa(e, ate); }
    if (!v) throw new ErroFerramenta('Não achei essa live. Ela pode estar privada: eu só leio live pública ou não listada.');
    if (!v.chat) throw new ErroFerramenta(v.acabou ? DITOS.acabou : v.estado === 'none' ? 'Esse vídeo não é uma live, ou ela ainda não começou.' : DITOS.fechado);
    this.sair();
    this.corte = corte;
    this.chat = new ChatDaLive([...this.f.nomes(), v.canal]);
    this.video = id;
    this.titulo = v.titulo;
    this.canal = v.canal;
    this.idDoCanal = v.idDoCanal;
    this.idDoChat = v.chat;
    this.assistindo = v.assistindo;
    this.f.mudou();
    await this.olhar();
    // Chave ou chat que não serve: não fica uma live morta na tela.
    if (this.erro && this.etapa === 'acabou') { const erro = this.erro; this.sair(); throw new ErroFerramenta(erro); }
  }

  private paraPessoa(e: unknown, sinal: AbortSignal): Error {
    if (sinal.aborted) return e as Error;
    if (e instanceof ErroDoYoutube) return new ErroFerramenta(e.message);
    return new ErroFerramenta('Não consegui falar com o YouTube. Confira a internet e tente de novo.');
  }

  private async olhar(): Promise<void> {
    const { chat, corte } = this;
    if (!chat) return;
    let espera = ritmo(this.gastos);
    try {
      const p = lerPagina(await this.pedir('liveChat/messages', { part: 'id,snippet,authorDetails', liveChatId: this.idDoChat, maxResults: '500', ...(this.pagina ? { pageToken: this.pagina } : {}) }, PONTOS_DO_CHAT, corte.signal), this.agora());
      if (corte.signal.aborted) return;
      chat.receber(p);
      if (p.proxima) this.pagina = p.proxima;
      this.falhas = this.semSinalDesde = 0;
      this.erro = '';
      this.etapa = 'lendo';
      if (p.acabou) return this.acabar();
      espera = Math.max(espera, p.espera);
      if (++this.olhadas % A_CADA === 0) {
        const v = await this.olharVideo(this.video, corte.signal).catch(() => null);
        if (corte.signal.aborted) return;
        if (v) { this.assistindo = v.assistindo; if (v.titulo) this.titulo = v.titulo; if (v.acabou) return this.acabar(); }
      }
    } catch (e) {
      if (corte.signal.aborted) return;
      const motivo = e instanceof ErroDoYoutube ? e.motivo : 'passa';
      if (motivo === 'acabou') return this.acabar();
      if (motivo === 'pagina') this.pagina = '';
      else if (motivo !== 'passa') return this.acabar((e as Error).message);
      this.semSinalDesde ||= this.agora();
      if (this.agora() - this.semSinalDesde > DESISTE_MS) return this.acabar('Faz 15 minutos que o YouTube não responde, então parei de ler o chat.');
      // Uma falha só é comum e passa sozinha: a tela só avisa quando repete.
      if (++this.falhas > 1) { this.etapa = 'sem_sinal'; this.erro = 'O YouTube não respondeu. Estou tentando de novo.'; }
      espera = Math.min(ESPERA_MAX, 5000 * 2 ** Math.min(this.falhas, 5));
    }
    this.f.mudou();
    this.relogio = setTimeout(() => void this.olhar(), espera);
    this.relogio.unref();
  }

  /** As perguntas ficam na tela até a pessoa fechar: é agora que ela quer o resumo. */
  private acabar(erro = ''): void {
    const chegouALer = this.olhadas > 0 || this.etapa === 'lendo';
    clearTimeout(this.relogio);
    this.corte.abort();
    this.etapa = 'acabou';
    this.erro = erro;
    this.f.mudou();
    if (!chegouALer) return;
    this.f.aviso(erro || `A live acabou. Foram ${resumoDaLive(this.chat!.numeros())}. Diga "resume o chat" para eu contar o que mais falaram.`, erro ? 'erro' : 'info', false);
  }

  /** Solta tudo. Devolve se havia uma live. */
  sair(): boolean {
    const havia = this.ligada;
    clearTimeout(this.relogio);
    this.corte.abort();
    this.chat = null;
    this.video = this.titulo = this.canal = this.idDoCanal = this.idDoChat = this.pagina = this.erro = '';
    this.etapa = 'entrando';
    this.assistindo = undefined;
    this.olhadas = this.falhas = this.semSinalDesde = 0;
    if (havia) this.f.mudou();
    return havia;
  }
}
