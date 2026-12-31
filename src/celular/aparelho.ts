import { acharAplicativo, type Aparelho, type EstadoDoAparelho } from '../../nucleo/ferramentas/aparelho';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import { normalizar } from '../../nucleo/texto';
import { ErroDaPonte, type Ponte } from './ponte';

interface App { nome: string; pacote: string }
/** O iPhone não conta o que está instalado: abre pelo endereço que cada aplicativo registrou. */
const DO_IPHONE: App[] = ([
  ['WhatsApp', 'whatsapp://'], ['Instagram', 'instagram://app'], ['YouTube', 'youtube://'], ['TikTok', 'snssdk1233://'], ['Facebook', 'fb://'], ['Messenger', 'fb-messenger://'], ['X', 'twitter://'], ['Threads', 'barcelona://'], ['Telegram', 'tg://'], ['Discord', 'discord://'],
  ['Spotify', 'spotify://'], ['Netflix', 'nflx://'], ['Twitch', 'twitch://'], ['Gmail', 'googlegmail://'], ['Google Maps', 'comgooglemaps://'], ['Waze', 'waze://'], ['Uber', 'uber://'], ['iFood', 'ifood://'], ['Chrome', 'googlechrome://'], ['ChatGPT', 'chatgpt://'], ['Claude', 'claude://'],
  ['Mapas', 'maps://'], ['Música', 'music://'], ['Fotos', 'photos-redirect://'], ['Calendário', 'calshow://'], ['Mensagens', 'sms:'], ['Mail', 'message://'], ['Atalhos', 'shortcuts://'], ['Notas', 'mobilenotes://'], ['Lembretes', 'x-apple-reminderkit://'], ['App Store', 'itms-apps://'], ['Arquivos', 'shareddocuments://'], ['Podcasts', 'podcasts://'], ['Livros', 'ibooks://'], ['FaceTime', 'facetime://'],
] as const).map(([nome, pacote]) => ({ nome, pacote }));

const NAO: Record<string, string> = {
  sem_permissao: 'Falta uma permissão. Abra Configurações, na aba Este celular, e eu mostro onde fica.', nao_existe: 'Este celular não tem isso.', ocupado: 'Outro aplicativo está usando isso agora.',
};

/** O que o celular sabe fazer, pela ponte. Quando ele diz que não, o motivo vira uma frase que ajuda. */
export class AparelhoDaPonte implements Aparelho {
  private apps: App[] | null = null;

  constructor(private readonly ponte: Ponte, readonly sistema: 'android' | 'iphone') { ponte.em('apps_mudaram', () => { this.apps = null; }); }

  private async usar<T = null>(f: string, a: Record<string, unknown> = {}, nao: Record<string, string> = {}): Promise<T> {
    try { return await this.ponte.pedir<T>(f, a); } catch (e) {
      if (e instanceof ErroDaPonte) throw new ErroFerramenta(nao[e.motivo] ?? NAO[e.motivo] ?? 'O celular não deixou eu fazer isso.');
      throw e;
    }
  }

  async abrirAplicativo(nome: string): Promise<string> {
    const lista = this.sistema === 'iphone' ? DO_IPHONE : this.apps ??= await this.usar<App[]>('apps');
    const a = acharAplicativo(nome, lista);
    const naoTem = this.sistema === 'iphone' ? `Não consegui abrir "${nome}". No iPhone eu só abro os aplicativos mais conhecidos.` : `Não achei o aplicativo "${nome}" neste celular.`;
    if (!a) throw new ErroFerramenta(naoTem);
    await this.usar('abrir_app', { pacote: a.pacote }, { nao_existe: naoTem });
    return a.nome;
  }

  async abrirEndereco(url: string): Promise<void> { await this.usar('abrir', { url }, { nao_existe: 'Nenhum aplicativo deste celular abre isso.' }); }
  estado(): Promise<EstadoDoAparelho> { return this.usar<EstadoDoAparelho>('estado'); }
  async lanterna(ligar: boolean): Promise<void> { await this.usar('lanterna', { ligar }, { nao_existe: 'Este celular não tem lanterna.', ocupado: 'A câmera está em uso, então a lanterna não liga.' }); }
  async volume(valor: number): Promise<void> { await this.usar('volume', { valor }); }
  async midia(fazer: 'tocar' | 'pausar' | 'proxima' | 'anterior'): Promise<void> { await this.usar('midia', { fazer }); }
  async alarme(a: { hora: number; minuto: number; texto: string; dias: number[] }): Promise<void> { await this.usar('alarme', a, { nao_existe: 'Não achei um relógio com alarme neste celular.' }); }
  async cronometro(segundos: number, texto: string): Promise<void> { await this.usar('cronometro', { segundos, texto }, { nao_existe: 'Não achei um relógio com contagem neste celular.' }); }
  async painel(qual: string): Promise<void> { await this.usar('painel', { qual }); }
  /** Quando o atalho acaba, o aplicativo Atalhos devolve a pessoa para cá. */
  async atalho(nome: string, texto: string): Promise<void> {
    const volta = ['x-success', 'x-cancel', 'x-error'].map((q) => `${q}=menoli%3A%2F%2F`).join('&');
    await this.usar('abrir_app', { pacote: `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(nome)}${texto ? `&input=text&text=${encodeURIComponent(texto)}` : ''}&${volta}` }, { nao_existe: 'Não achei o aplicativo Atalhos neste iPhone. Ele é da Apple e dá para baixar de novo na App Store.' });
  }
  async compartilhar(texto: string): Promise<void> { await this.usar('compartilhar', { texto }); }
}

/** O sistema escreve do jeito dele; aqui fica só o que a pessoa conhece. */
export const ehBanco = (pacote: string): boolean => BANCO.test(normalizar(pacote));
const BANCO = /(?:^|[._])(?:nu|nubank|itau\w*|bradesco\w*|santander\w*|bb|caixa|inter|intermedium|c6bank|neon|next|picpay|pagbank|pagseguro|mercadopago|will(?:bank)?|sicredi\w*|sicoob\w*|btg\w*|xp|rico|binance|coinbase|metamask|paypal|wise|walletnfcrel|spay|samsungpay|authenticator2?|authy|bitwarden|onepassword|agilebits|lastpass|dashlane|keepass\w*|govbr|carteira\w*)(?:[._]|$)/;
