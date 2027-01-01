import { compromisso, deTexto, iguais, numeroBonito, numeroDosDois, Par, paraTexto, PORTA_DO_ELO, provaDoCelular, provaDoPc, segredoDosDois, SEM_PC, sorteio, Tubo, type Bytes, type EstadoDoMeuPc } from '../../nucleo/elo';
import type { DoCliente, DoServidor } from '../../nucleo/protocolo';

/** O que fica guardado depois de conectar. */
interface Guardado { id: string; nome: string; endereco: string; segredo: string }
/** Só estas saem do celular para o PC. */
export type ParaOPc = Extract<DoCliente, { tipo: 'falar' | 'juntar' | 'confirmar' | 'cancelar' | 'nova_conversa' }>;

const RESPONDE_MS = 1500;
const PRAZO_MS = 10_000;
const JUNTOS = 24;
const ESPERAS_MS = [1000, 3000, 10_000, 30_000];
/** O PC manda um sinal a cada 15 segundos: três perdidos, e a conexão morreu sem avisar. */
const SILENCIO_MS = 50_000;

export interface LigacoesDoPc {
  buscar: typeof fetch;
  /** Os endereços deste celular na rede, e o nome dele. */
  rede(): Promise<{ enderecos: string[]; nome: string }>;
  /** Pergunta rápido se há alguém neste endereço, sem prender a rede do celular. */
  bater(endereco: string, prazoMs: number): Promise<boolean>;
  ler(): Promise<string | null>;
  guardar(texto: string): Promise<void>;
  mudou(): void;
  entregar(m: DoServidor): void;
  esperas?: readonly number[];
}

class Resposta extends Error { constructor(readonly codigo: number) { super(String(codigo)); } }
const dormir = (ms: number, sinal: AbortSignal) => new Promise<void>((ok) => { const t = setTimeout(fim, ms); function fim() { clearTimeout(t); sinal.removeEventListener('abort', fim); ok(); } sinal.addEventListener('abort', fim); });

/** "192.168.0.10", com ou sem porta. Nada de caminho, usuário ou https: do outro lado só existe um Menoli. */
export function lerEndereco(cru: string): string | null {
  const m = /^(?:http:\/\/)?([a-z0-9.-]{1,253}|\[[0-9a-f:]+\])(?::(\d{1,5}))?\/?$/i.exec(cru.trim());
  const porta = Number(m?.[2] ?? PORTA_DO_ELO);
  return m && porta > 0 && porta < 65_536 ? `${m[1]!.toLowerCase()}:${porta}` : null;
}

/** O lado do celular: acha o PC na rede de casa, conecta uma vez e depois conversa com ele. */
export class MeuPc {
  private estadoAtual: EstadoDoMeuPc = { ...SEM_PC };
  private guardado: Guardado | null = null;
  private tubo: { visita: string; tubo: Tubo } | null = null;
  private vida: AbortController | null = null;
  private tentativa: AbortController | null = null;
  private envio: Promise<unknown> = Promise.resolve();
  private confere: (() => void) | null = null;
  private acordar: (() => void) | null = null;
  /** Cartões que vieram do PC: a resposta deles volta para lá. */
  private readonly cartoes = new Set<string>();

  constructor(private readonly l: LigacoesDoPc) {}

  estado(): EstadoDoMeuPc { return { ...this.estadoAtual, achados: [...this.estadoAtual.achados] }; }
  get tem(): boolean { return this.guardado !== null; }
  get conversando(): boolean { return this.estadoAtual.conversando; }
  ehDoPc(id: string): boolean { return this.cartoes.has(id); }

  private situar(m: Partial<EstadoDoMeuPc>): void { this.estadoAtual = { ...this.estadoAtual, ...m }; this.l.mudou(); }

  async abrir(): Promise<void> {
    try {
      const g = JSON.parse(await this.l.ler() ?? 'null') as Guardado | null;
      if (g && [g.id, g.nome, g.endereco, g.segredo].every((x) => typeof x === 'string') && lerEndereco(g.endereco)) this.guardado = g;
    } catch { this.guardado = null; }
    if (this.guardado) { this.situar({ nome: this.guardado.nome }); this.chamar(); }
  }
  /** O aplicativo voltou para a frente: uma conexão parada há um tempo pode ter morrido. */
  voltou(): void { if (this.guardado) this.chamar(); }
  fechar(): void { this.vida?.abort(); this.vida = null; this.tentativa?.abort(); }

  conversar(sim: boolean): void {
    if (!this.guardado) return;
    this.situar({ conversando: sim });
    if (sim) this.chamar();
  }

  // ---------------------------------------------------------------- achar

  async procurar(): Promise<string[]> {
    const vez = this.novaTentativa();
    this.situar({ situacao: 'procurando', achados: [], erro: '' });
    const achados = await this.varrer(vez.signal).catch(() => null);
    if (vez.signal.aborted) return [];
    this.situar({ situacao: this.guardado ? 'longe' : 'sem_pc', achados: achados ?? [], erro: achados === null ? 'O celular não está em uma rede Wi-Fi.' : achados.length ? '' : 'Não achei nenhum PC. Confira se o celular está no mesmo Wi-Fi e se, no PC, a janela "Conectar um celular" está aberta.' });
    return achados ?? [];
  }

  private async varrer(sinal: AbortSignal): Promise<string[] | null> {
    const { enderecos } = await this.l.rede();
    const casas = [...new Set(enderecos.filter((e) => /^(?:10|172|192)\.\d+\.\d+\.\d+$/.test(e)).map((e) => e.slice(0, e.lastIndexOf('.'))))].slice(0, 2);
    if (!casas.length) return null;
    const fila = casas.flatMap((c) => Array.from({ length: 254 }, (_, i) => `${c}.${i + 1}`)).filter((e) => !enderecos.includes(e));
    const achados: string[] = [];
    await Promise.all(Array.from({ length: JUNTOS }, async () => {
      for (let e = fila.shift(); e && !sinal.aborted; e = fila.shift()) if (await this.l.bater(`${e}:${PORTA_DO_ELO}`, RESPONDE_MS).catch(() => false)) achados.push(e);
    }));
    return achados.sort();
  }

  // ---------------------------------------------------------------- conectar

  private novaTentativa(): AbortController {
    this.tentativa?.abort();
    this.confere = null;
    return (this.tentativa = new AbortController());
  }

  private async postar<T>(endereco: string, caminho: string, corpo: unknown, sinal: AbortSignal, prazoMs: number | null = PRAZO_MS, visita?: string): Promise<T> {
    const r = await this.l.buscar(`http://${endereco}/elo/${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(visita ? { 'x-menoli-visita': visita } : {}) }, body: JSON.stringify(corpo), signal: prazoMs === null ? sinal : AbortSignal.any([sinal, AbortSignal.timeout(prazoMs)]) });
    if (r.status !== 200) { void r.body?.cancel(); throw new Resposta(r.status); }
    return await r.json() as T;
  }

  async conectar(cru: string): Promise<void> {
    const endereco = lerEndereco(cru);
    if (!endereco) return this.situar({ erro: 'Digite o endereço que aparece no PC, como 192.168.0.10.' });
    const vez = this.novaTentativa();
    const { signal } = vez;
    this.situar({ situacao: 'procurando', erro: '', numero: '' });
    try {
      const { nome } = await this.l.rede();
      const par = await Par.novo(), nonce = sorteio();
      const c = await this.postar<{ id: string; nome: string; publica: string; compromisso: string }>(endereco, 'convite', { publica: paraTexto(par.publica), nome }, signal);
      const doPc = deTexto(c.publica, 65);
      const r = await this.postar<{ nonce: string }>(endereco, 'numero', { id: c.id, nonce: paraTexto(nonce) }, signal);
      const nPc = deTexto(r.nonce, 32);
      if (!iguais(await compromisso(nPc, doPc, par.publica), deTexto(c.compromisso, 32))) throw new Resposta(-1);
      const numero = numeroBonito(await numeroDosDois(par.publica, doPc, nonce, nPc));
      const conferido = new Promise<void>((ok) => { this.confere = ok; });
      const nomeDoPc = String(c.nome).replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u2069]/g, '').trim().slice(0, 40) || 'Meu PC';
      this.situar({ situacao: 'conferindo', numero, achados: [] });
      // As duas telas confirmam: quem estivesse no meio poderia responder "sim" no lugar do PC.
      const [{ aceito }] = await Promise.all([this.postar<{ aceito: boolean }>(endereco, 'decisao', { id: c.id }, signal, null).then((d) => { if (!d.aceito) throw new Resposta(0); return d; }), conferido]);
      if (signal.aborted || !aceito) return;
      const guardado: Guardado = { id: c.id, nome: nomeDoPc, endereco, segredo: paraTexto(await segredoDosDois(await par.com(doPc), par.publica, doPc, nonce, nPc)) };
      await this.l.guardar(JSON.stringify(guardado));
      this.guardado = guardado;
      this.situar({ situacao: 'chamando', nome: nomeDoPc, numero: '', conversando: true });
      this.recomecar();
    } catch (e) {
      if (signal.aborted) return;
      const codigo = e instanceof Resposta ? e.codigo : null;
      vez.abort();
      this.situar({
        situacao: this.guardado ? 'longe' : 'sem_pc', numero: '',
        erro: codigo === 0 ? 'O PC não confirmou. Se os números eram diferentes, não conecte nesta rede.' : codigo === -1 ? 'A conexão foi mexida no caminho, então parei. Não conecte nesta rede.'
          : codigo === 409 ? 'No PC, abra Configurações, aba Celular, e clique em "Conectar um celular". Depois tente de novo.' : codigo === 423 || codigo === 429 ? 'O PC já está conectando outro celular. Feche lá e tente de novo.' : 'Não consegui falar com esse PC. Confira o endereço e se os dois estão no mesmo Wi-Fi.',
      });
    }
  }

  /** A pessoa olhou as duas telas e os números são iguais. */
  conferiu(): void { if (this.estadoAtual.situacao !== 'conferindo') return; this.situar({ situacao: 'esperando_pc' }); this.confere?.(); }

  parar(): void { this.novaTentativa(); this.situar({ situacao: this.guardado ? 'longe' : 'sem_pc', numero: '', achados: [], erro: '' }); if (this.guardado) this.chamar(); }

  async esquecer(): Promise<void> {
    this.fechar();
    this.tubo = null;
    this.guardado = null;
    this.cartoes.clear();
    this.estadoAtual = { ...SEM_PC };
    await this.l.guardar('');
    this.l.mudou();
  }

  // ---------------------------------------------------------------- conversar

  /** Tenta agora, sem esperar a próxima vez. */
  chamar(): void { if (this.vida) this.acordar?.(); else this.recomecar(); }

  private recomecar(): void {
    this.vida?.abort();
    this.tubo = null;
    if (!this.guardado) return;
    const vida = (this.vida = new AbortController());
    void this.viver(this.guardado, vida.signal);
  }

  private async viver(g: Guardado, sinal: AbortSignal): Promise<void> {
    const esperas = this.l.esperas ?? ESPERAS_MS;
    let falhas = 0;
    while (!sinal.aborted) {
      try {
        if (this.estadoAtual.situacao !== 'ligado') this.situar({ situacao: 'chamando' });
        const meu = await this.entrar(g, sinal);
        await this.ouvir(g, meu, sinal, () => { falhas = 0; this.tubo = meu; this.situar({ situacao: 'ligado', erro: '' }); });
      } catch (e) {
        if (sinal.aborted) return;
        this.tubo = null;
        if (e instanceof Resposta && e.codigo === 403) {
          this.situar({ situacao: 'longe', conversando: false, erro: 'O PC não reconhece mais este celular. Conecte de novo.' });
          this.vida = null;
          return;
        }
        this.situar({ situacao: 'longe', erro: '' });
        // Outro número na mesma casa: o roteador trocou o endereço do PC.
        if (falhas === 1 && await this.mudouDeEndereco(g, sinal)) continue;
      }
      if (sinal.aborted) return;
      const cochilo = new AbortController();
      this.acordar = () => cochilo.abort();
      await dormir(esperas[Math.min(falhas++, esperas.length - 1)]!, AbortSignal.any([sinal, cochilo.signal]));
      this.acordar = null;
    }
  }

  private async mudouDeEndereco(g: Guardado, sinal: AbortSignal): Promise<boolean> {
    for (const e of await this.varrer(sinal).catch(() => null) ?? []) {
      const endereco = `${e}:${PORTA_DO_ELO}`;
      if (endereco === g.endereco || sinal.aborted) continue;
      try { await this.entrar({ ...g, endereco }, sinal); } catch { continue; }
      g.endereco = endereco;
      await this.l.guardar(JSON.stringify(g));
      return true;
    }
    return false;
  }

  private async entrar(g: Guardado, sinal: AbortSignal): Promise<{ visita: string; tubo: Tubo }> {
    const segredo: Bytes = deTexto(g.segredo, 32);
    const par = await Par.novo(), nonce = sorteio();
    const r = await this.postar<{ visita: string; publica: string; nonce: string; prova: string }>(g.endereco, 'entrar', { id: g.id, publica: paraTexto(par.publica), nonce: paraTexto(nonce), prova: paraTexto(await provaDoCelular(segredo, par.publica, nonce)) }, sinal);
    const doPc = deTexto(r.publica, 65), nPc = deTexto(r.nonce, 32);
    // Sem o segredo ninguém se passa pelo PC, nem com o endereço dele.
    if (!iguais(await provaDoPc(segredo, par.publica, nonce, doPc, nPc), deTexto(r.prova, 32))) throw new Resposta(-1);
    return { visita: String(r.visita), tubo: await Tubo.abrir('celular', segredo, await par.com(doPc), nonce, nPc) };
  }

  private async ouvir(g: Guardado, meu: { visita: string; tubo: Tubo }, sinal: AbortSignal, abriu: () => void): Promise<void> {
    const corte = new AbortController();
    const junto = AbortSignal.any([sinal, corte.signal]);
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const vivo = () => { clearTimeout(relogio); relogio = setTimeout(() => corte.abort(), SILENCIO_MS); };
    vivo();
    try {
      const r = await this.l.buscar(`http://${g.endereco}/elo/ouvir`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visita: meu.visita, linha: await meu.tubo.fechar({ tipo: 'ouvir' }) }), signal: junto });
      if (r.status !== 200 || !r.body) throw new Resposta(r.status);
      abriu();
      const leitor = r.body.getReader();
      const ler = new TextDecoder();
      let resto = '';
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) return;
        vivo();
        const linhas = (resto + ler.decode(value, { stream: true })).split('\n');
        resto = linhas.pop()!;
        for (const linha of linhas) if (linha) this.chegou(await meu.tubo.abrir(linha) as DoServidor);
      }
    } finally { clearTimeout(relogio); if (this.tubo === meu) this.tubo = null; }
  }

  private chegou(m: DoServidor): void {
    if (m.tipo === 'confirmacao') this.cartoes.add(m.pedido.id);
    if (m.tipo === 'confirmacao_fim') this.cartoes.delete(m.id);
    this.l.entregar(m.tipo === 'resposta' ? { ...m, por: m.por ? `${m.por}, no PC` : 'No PC' } : m.tipo === 'confirmacao' ? { ...m, pedido: { ...m.pedido, onde: this.guardado?.nome ?? 'PC' } } : m);
  }

  /** Uma de cada vez, para chegarem na ordem. Se a conexão caiu, espera um pouco por ela. */
  mandar(m: ParaOPc): void {
    this.envio = this.envio.then(async () => {
      for (let n = 0; n < 2; n++) {
        if (!this.tubo) { this.chamar(); await this.esperarLigar(); }
        const { tubo: meu, guardado: g, vida } = this;
        if (!meu || !g || !vida) break;
        try { await this.postar(g.endereco, 'mandar', { visita: meu.visita, linha: await meu.tubo.fechar(m) }, vida.signal, m.tipo === 'falar' ? 60_000 : PRAZO_MS, meu.visita); return; } catch { if (this.tubo === meu) this.recomecar(); }
      }
      if (m.tipo === 'falar') this.l.entregar({ tipo: 'resposta', id: m.id, erro: true, texto: 'O seu PC não respondeu. Confira se ele está ligado, com o Menoli aberto e na mesma rede.' });
      if (m.tipo === 'confirmar') { this.cartoes.delete(m.id); this.l.entregar({ tipo: 'confirmacao_fim', id: m.id }); }
    }).catch((e: unknown) => console.error('[meu pc]', e instanceof Error ? e.message : e));
  }

  private async esperarLigar(ms = 8000): Promise<void> { for (const fim = Date.now() + ms; !this.tubo && this.vida && Date.now() < fim;) await new Promise((ok) => setTimeout(ok, 50)); }
}
