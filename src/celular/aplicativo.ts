import { lerRespostaDada } from '../../nucleo/perguntas';
import { conferirImagens } from '../../nucleo/anexos';
import { Assistente } from '../../nucleo/assistente';
import { GRAVADOR_PARADO } from '../../nucleo/captura';
import { SEM_CELULAR } from '../../nucleo/celular';
import { paraOPc, SEM_ELO, trocaDeLado } from '../../nucleo/elo';
import { juntarConfig } from '../../nucleo/config';
import { falarContagem } from '../../nucleo/copia';
import { ferramentasDoCriador } from '../../nucleo/criador';
import { SEM_DIARIO } from '../../nucleo/diario';
import { SEM_DITADO } from '../../nucleo/ditado';
import { ferramentasDoAparelho, interpretarAparelho } from '../../nucleo/ferramentas/aparelho';
import type { Painel } from '../../nucleo/ferramentas/ajustes';
import { ferramentasDeCopia } from '../../nucleo/ferramentas/copias';
import { ferramentasDoDia } from '../../nucleo/ferramentas/dia';
import { ferramentasDeForma } from '../../nucleo/ferramentas/formas';
import { Andamento, mexerNoQuadro, quadro } from '../../nucleo/andamento';
import { ferramentaDeAcompanhar } from '../../nucleo/ferramentas/acompanhar';
import { ferramentasDeObjetivos } from '../../nucleo/ferramentas/objetivos';
import { objetivosParaTela } from '../../nucleo/objetivos';
import { ferramentasDePessoas, mexerNasPessoas } from '../../nucleo/ferramentas/pessoas';
import { ferramentasDeCartoes } from '../../nucleo/ferramentas/cartoes';
import { MesaDeEstudo } from '../../nucleo/estudo';
import { pedacoPara } from '../../nucleo/reuniao';
import { ferramentasDasRegras, mexerNasRegras, regrasNaTela } from '../../nucleo/ferramentas/regras';
import { ferramentasDePaineis } from '../../nucleo/ferramentas/paineis';
import { DA_JANELA, ExtratoNaMao } from '../../nucleo/extrato';
import { abrirPainel, paineisNaTela } from '../../nucleo/paineis';
import { CuidarDosPaineis } from '../../nucleo/cuidarDosPaineis';
import { CuidarDoFoco, focoParaTela } from '../../nucleo/foco';
import { ferramentasDeFoco } from '../../nucleo/ferramentas/foco';
import { ferramentaDeEtapas } from '../../nucleo/ferramentas/etapas';
import { ferramentaDePerguntas } from '../../nucleo/ferramentas/perguntas';
import { ferramentasDeHabilidades, mexerNasHabilidades } from '../../nucleo/ferramentas/habilidades';
import { ferramentasDeConsulta } from '../../nucleo/ferramentas/consultas';
import { ferramentasDaInternet } from '../../nucleo/ferramentas/internet';
import { ferramentasDeLimites } from '../../nucleo/ferramentas/limites';
import { ferramentasDaMaozinha } from '../../nucleo/ferramentas/maozinha';
import { Conversas } from '../../nucleo/conversas';
import { ferramentasDeConversas } from '../../nucleo/ferramentas/conversas';
import { ferramentasDeMemoria } from '../../nucleo/ferramentas/memoria';
import { mexerNasConversas } from '../../nucleo/telaDeConversas';
import { ferramentasDosProjetos, mexerNosProjetos } from '../../nucleo/ferramentas/projetos';
import { ConversasNoAparelho } from './conversas';
import { ferramentaDeOpiniao } from '../../nucleo/ferramentas/opinioes';
import { ferramentasDeVersao } from '../../nucleo/ferramentas/versao';
import { contarVersao, Versoes } from '../../nucleo/versao';
import { ErroFerramenta, Registro } from '../../nucleo/ferramentas/registro';
import { ferramentasDeRotinas } from '../../nucleo/ferramentas/rotinas';
import { ferramentasDeTela } from '../../nucleo/ferramentas/tela';
import { paraTela } from '../../nucleo/habilidades';
import { BUSCADORES_COM_CHAVE, NOMES_BUSCADORES, type Achado, type Buscador } from '../../nucleo/internet';
import { ModoJogo } from '../../nucleo/jogo';
import { Aprendiz } from '../../nucleo/aprender';
import { INTERPRETE_PARADO } from '../../nucleo/interprete';
import { Legenda } from '../../nucleo/legenda';
import { resumirMemoria } from '../../nucleo/lembrancas';
import { ContaDasIas } from '../../nucleo/gastoComIa';
import { Limites, textoDoAviso } from '../../nucleo/limites';
import { lerPagina } from '../../nucleo/pagina';
import { buscarNaWikipedia, buscarNoBrave, buscarNoTavily, pedirJson, QUEM_PEDE } from '../../nucleo/pesquisa';
import type { DoCliente, DoServidor, EsteCelular, PermissaoDoCelular, Retrato } from '../../nucleo/protocolo';
import { CATALOGO as TODOS, provedorPorId } from '../../nucleo/provedores/catalogo';
import { criarDaApi } from '../../nucleo/provedores/criar';
import { ErroProvedor, type Provedor } from '../../nucleo/provedores/tipos';
import { Reuniao } from '../../nucleo/reuniao';
import type { Config } from '../../nucleo/tipos';
import { PALETAS } from '../cena/paletas';
import { ajustesDoCelular, type VozInstalada } from './ajustes';
import { AparelhoDaPonte } from './aparelho';
import { cuidarDosAvisos, esquecerMostrados } from './avisos';
import { CopiasNoAparelho } from './copias';
import { DepositoNoAparelho, Escritor } from './guarda';
import { MaoDoCelular } from './mao';
import { MeuPc } from './pc';
import type { Ponte } from './ponte';
import { baixarPagina, fetchDoAparelho, lugarDaChave } from './rede';

/** O que o aplicativo conta do celular ao abrir. */
export interface Sobre extends EsteCelular { app: string; ouvido: boolean }

/** No celular não existem programas de terminal: ficam as IAs que respondem por um endereço. */
const CATALOGO = TODOS.filter((p) => p.grupo !== 'agente');
const LIMITES = 'limites.json';
const GASTO = 'gasto.json';
/** O segredo combinado com o PC. Não entra no backup, porque não serve em outro celular. */
const MEU_PC = 'meu-pc.json';
const ENDERECO_DO_BUSCADOR: Record<string, string> = { tavily: 'https://api.tavily.com', brave: 'https://api.search.brave.com' };

const origem = (u: string): string => { try { return new URL(u).origin; } catch { return u; } };
const texto = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;

/** Um backup do PC traz ajustes que aqui não existem. Eles viram o equivalente do celular. */
export function paraOCelular(c: Config): Config {
  const existe = (id: string) => CATALOGO.some((p) => p.id === id);
  return {
    ...c,
    cerebro: c.cerebro === 'comandos' || existe(c.cerebro) ? c.cerebro : 'comandos', reserva: c.reserva.filter(existe), opiniao: existe(c.opiniao) ? c.opiniao : '',
    voz: { ...c.voz, ouvir: c.voz.ouvir === 'desligado' ? 'desligado' : 'navegador', falar: c.voz.falar === 'desligado' ? 'desligado' : 'navegador', aoVivo: false, soMinha: false, semprePronta: false },
    autonomo: c.autonomo === 'total' ? '' : c.autonomo, administrador: false, celular: { ...c.celular, ligado: false }, elo: { ligado: false, tela: false }, escritorio: { ...c.escritorio, avisar: false },
    jogoSozinho: false, guardarCopiados: false, diario: false, telaSempre: false, verCamera: false, cameraSempre: false, cameraNaTela: false, gravarTela: false, plugins: [], conectores: [],
  };
}

const ajudaDo = (sobre: EsteCelular): string => `Posso ${sobre.mao === 'nao_existe' ? 'abrir seus aplicativos mais conhecidos' : 'abrir seus aplicativos, olhar a tela e tocar nela por você'}, criar tarefas, lembretes, alarmes e compromissos, guardar notas, pesquisar na internet, deixar uma mensagem pronta no WhatsApp, traçar um caminho no mapa, ligar a lanterna, ${sobre.sistema === 'iphone' ? '' : 'mudar o volume, controlar a música '}e contar como está a bateria. Por exemplo: "me lembra de gravar às três da tarde", "abre o YouTube" ou "resumo do meu dia". Também mudo minha voz, minha cor e meu nome. Com uma IA ligada, também converso sobre qualquer coisa.`;

export interface Ligacoes {
  ponte: Ponte;
  sobre: Sobre;
  deposito: DepositoNoAparelho;
  entregar(m: DoServidor): void;
  vozes(): VozInstalada[];
}

/** O que no PC é o servidor, aqui mora na própria página: o celular inteiro cabe em um aplicativo só. */
export class AplicativoDoCelular {
  private sobre: Sobre;
  /** De quem é cada chave guardada. A chave em si a página nunca lê. */
  private readonly chaves = new Map<string, string>();
  private readonly limites = new Limites();
  private readonly guardaLimites: Escritor;
  private readonly conta: ContaDasIas;
  private readonly guardaConta: Escritor;
  private readonly aparelho: AparelhoDaPonte;
  private readonly mao: MaoDoCelular;
  private readonly copias: CopiasNoAparelho;
  private readonly conversas: Conversas;
  private readonly mesa: MesaDeEstudo;
  private readonly registro: Registro;
  readonly assistente: Assistente;
  private readonly paineis: CuidarDosPaineis;
  private readonly extrato = new ExtratoNaMao();
  private readonly pc: MeuPc;
  private naFrente = true;
  private pendente = false;
  private fila: Promise<unknown> = Promise.resolve();
  private conferirAvisos: () => void = () => undefined;
  private relogios: Array<ReturnType<typeof setInterval>> = [];
  private readonly versoes: Versoes;
  private readonly foco: CuidarDoFoco;
  private readonly andamento = new Andamento({ mudou: () => this.mandar() });
  // Existem só no PC. Aqui ficam parados, para a tela ler o mesmo retrato.
  private readonly parados = { jogo: new ModoJogo(() => undefined), aprender: new Aprendiz({ listar: async () => [], mudou: () => undefined }), reuniao: new Reuniao({ mudou: () => undefined }), legenda: new Legenda({ mudou: () => undefined, escreveu: () => undefined }) };

  constructor(private readonly l: Ligacoes) {
    const { ponte, deposito } = l;
    this.sobre = l.sobre;
    this.guardaLimites = new Escritor(ponte, LIMITES, () => this.limites.paraGuardar(), 5000);
    this.guardaConta = new Escritor(ponte, GASTO, () => this.conta.paraGuardar(), 5000);
    this.conta = new ContaDasIas({
      config: () => this.cfg.gasto, nome: (id) => provedorPorId(id)?.nome ?? id, mudou: () => { this.guardaConta.mudou(); this.mandar(); },
      avisar: (texto, fim) => this.emitir({ tipo: 'aviso', titulo: 'Gasto com IA', texto, falar: false, tom: fim ? 'erro' : 'info' }),
      buscar: (url, sinal) => fetchDoAparelho(ponte, true)(url, { signal: sinal }),
    });
    this.aparelho = new AparelhoDaPonte(ponte, l.sobre.sistema);
    this.copias = new CopiasNoAparelho(ponte, deposito, l.sobre.app, () => this.mandar());
    this.mesa = new MesaDeEstudo(deposito);
    this.conversas = new Conversas(new ConversasNoAparelho(ponte), () => this.cfg.guardarConversas);
    let temporaria = false;
    this.conversas.eventos.em('apagou', (id) => this.andamento.esquecer(id));
    this.conversas.eventos.em('mudou', () => { this.emitir({ tipo: 'conversas_mudaram' }); if (this.conversas.temporaria !== temporaria) { temporaria = this.conversas.temporaria; this.mandar(); } });
    this.mao = new MaoDoCelular(ponte, {
      cfg: () => this.cfg, estado: () => this.sobre.mao, lembrar: () => void this.configurar({ usarTela: true }), parar: (t) => this.assistente.interromper(t),
      corpo: () => { const { forma, tema } = this.cfg; return { forma, pecas: deposito.ler().desenhos.find((d) => d.id === forma)?.pecas ?? '', cor: PALETAS[tema].base }; },
    });
    const temMao = l.sobre.mao !== 'nao_existe';
    this.versoes = new Versoes({
      atual: l.sobre.app, sistema: l.sobre.sistema, ligado: () => this.cfg.avisarVersao, mudou: () => this.mandar(),
      pegar: (url, sinal) => pedirJson(this.buscar(), url, sinal, { headers: { 'user-agent': QUEM_PEDE, accept: 'application/vnd.github+json' } }),
      dispensada: () => deposito.ler().versaoDispensada, dispensar: (v) => { deposito.mudar((d) => { if (v) d.versaoDispensada = v; else delete d.versaoDispensada; }); },
    });
    this.foco = new CuidarDoFoco({ deposito, emitir: (m) => this.emitir(m), mudou: () => this.mandar(), veJanelas: false });
    this.registro = new Registro([
      ...ferramentasDoDia(), ...ferramentasDeMemoria(), ...ferramentasDeConversas(this.conversas, (busca) => this.emitir({ tipo: 'mostrar_conversas', busca })), ...ferramentasDosProjetos({ deposito, mostrar: () => this.emitir({ tipo: 'mostrar_conversas', busca: '' }) }), ...ferramentasDeCopia(this.copias), ...ferramentasDeForma(), ferramentaDeOpiniao,
      ferramentaDeAcompanhar({ tarefas: () => this.tarefas().filter((t) => t.id !== this.assistente.pedidoDeAgora?.id), mostrar: (ver) => this.emitir({ tipo: 'acompanhar', ver }), navegador: () => false }),
      ...ferramentasDeObjetivos({ deposito, comIa: () => this.cfg.cerebro !== 'comandos', mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'objetivos' }) }),
      ...ferramentasDeCartoes({ deposito, mesa: this.mesa, ia: () => { const id = this.cfg.cerebro; return id === 'comandos' ? null : { ia: this.criar(id), max: pedacoPara(provedorPorId(id)?.grupo !== 'local') }; }, mostrar: (baralho) => this.emitir({ tipo: 'acompanhar', ver: 'estudar', painel: baralho ?? '' }) }),
      ...ferramentasDePessoas({ deposito, mostrar: (id) => this.emitir({ tipo: 'mostrar_pessoas', ...(id ? { id } : {}) }) }),
      ...ferramentasDasRegras({ deposito, ferramentas: () => this.registro.todas(), mostrar: (frase = '') => this.emitir({ tipo: 'mostrar_regras', frase }) }),
      ...ferramentasDeFoco({ deposito, foco: this.foco }),
      ...ferramentasDePaineis({ deposito, mostrar: (painel, quando) => this.emitir({ tipo: 'acompanhar', ver: 'paineis', painel, ...(quando ? { quando } : {}) }), extrato: async (_dito, agora) => this.extrato.ler(agora), avisar: (titulo, texto) => this.emitir({ tipo: 'aviso', titulo, texto, falar: false, tom: 'ok' }), atualizar: (b) => this.paineis.atualizar(b.filter((x) => x.fonte.de !== 'ia')) }),
      ferramentaDeEtapas(), ferramentaDePerguntas(), ...ferramentasDeHabilidades({ deposito, mostrar: () => this.emitir({ tipo: 'mostrar', aba: 'habilidades' }) }),
      ...ferramentasDeRotinas({ deposito, comIa: () => this.cfg.cerebro !== 'comandos', comando: (t) => this.assistente.comando(t) }),
      ...ferramentasDeConsulta({ ligada: () => this.cfg.internet, pegar: (url, sinal) => pedirJson(this.buscar(), url, sinal, { headers: { 'user-agent': QUEM_PEDE } }) }),
      ...ferramentasDeVersao(this.versoes, (url) => this.aparelho.abrirEndereco(url)),
      ...ferramentasDaInternet({
        ligada: () => this.cfg.internet, comIa: () => this.cfg.cerebro !== 'comandos',
        buscar: (termo, sinal) => this.pesquisar(termo, sinal), ler: async (url, sinal, max) => lerPagina(await baixarPagina(ponte, url, sinal), max),
        abrirPesquisa: (termo) => this.aparelho.abrirEndereco(`https://www.google.com/search?q=${encodeURIComponent(termo)}`),
      }),
      ...ferramentasDoCriador(async (url, sinal) => new TextDecoder().decode((await baixarPagina(ponte, url, sinal)).dados)),
      ...ferramentasDeLimites({ lista: () => this.limites.lista(), olhar: async () => undefined, cerebro: () => this.cfg.cerebro, prontas: () => this.cerebros().filter((c) => c.pronto && c.nuvem), gasto: () => ({ resumo: this.conta.resumo(), config: this.cfg.gasto }), verPrecos: () => this.conta.verPrecos() }),
      ...ajustesDoCelular(this.painel(temMao), temMao, l.vozes),
      ...ferramentasDoAparelho(this.aparelho),
      ...(temMao ? [...ferramentasDaMaozinha(this.mao), ...ferramentasDeTela(this.mao).filter((f) => f.nome === 'ver_tela')] : []),
    ]);
    // No telefone a IA não trabalha sozinha: só a cotação e o tempo, com o painel aberto.
    this.paineis = new CuidarDosPaineis({ deposito, registro: this.registro, emitir: () => undefined, mudou: () => this.mandar(), provedor: async (id) => this.criar(id), nomeProvedor: (id) => provedorPorId(id)?.nome ?? id, comIa: () => false, livre: () => false });
    this.assistente = new Assistente({
      deposito, registro: this.registro, emitir: (m) => { this.anotarNoQuadro(m); this.emitir(m); }, conversas: this.conversas, projetos: { guia: async () => null, mudou: () => this.mandar() }, trocouHabilidade: () => this.mandar(),
      provedor: async (id) => this.criar(id), nomeProvedor: (id) => provedorPorId(id)?.nome ?? id, cerebros: () => this.cerebros(),
      aparelho: { sistema: l.sobre.sistema, ajuda: ajudaDo(l.sobre), comando: (t, agora) => interpretarAparelho(t, agora, l.sobre.sistema) },
    });
    this.pc = new MeuPc({
      buscar: this.buscar(), rede: () => ponte.pedir('rede_local'), mudou: () => this.mandar(), entregar: (m) => this.emitir(m),
      bater: async (endereco, espera) => {
        const r = await fetchDoAparelho(ponte, false, espera)(`http://${endereco}/elo`, { signal: AbortSignal.timeout(espera) });
        return r.status === 200 && typeof (await r.json() as { menoli?: unknown }).menoli === 'number';
      },
      ler: () => ponte.pedir('ler', { nome: MEU_PC }), guardar: async (t) => { await ponte.pedir(t ? 'guardar' : 'apagar', { nome: MEU_PC, ...(t ? { texto: t } : {}) }); },
    });
  }

  private get cfg(): Readonly<Config> { return this.l.deposito.ler().config; }

  async abrir(): Promise<void> {
    const { ponte, deposito } = this.l;
    for (const c of await ponte.pedir<Array<{ id: string; origem: string }>>('chaves')) this.chaves.set(c.id, c.origem);
    this.limites.abrir(await ponte.pedir<string | null>('ler', { nome: LIMITES }) ?? '[]', (id) => CATALOGO.some((p) => p.id === id));
    this.conta.abrir(await ponte.pedir<string | null>('ler', { nome: GASTO }) ?? '');
    deposito.mudar((d) => { d.config = paraOCelular(d.config); });
    await this.verMostrados();
    this.conferirAvisos = cuidarDosAvisos(ponte, deposito);
    deposito.eventos.em('mudou', () => this.mandar());
    deposito.lembrancas.eventos.em('mudou', () => this.mandar());
    ponte.em('saiu', () => { this.naFrente = false; void deposito.salvar(); });
    ponte.em('voltou', () => void this.voltou());
    this.mandar();
    void this.pc.abrir();
    void this.mandarEstado();
    void this.copias.reler().then(() => this.copias.diaria()).catch((e: unknown) => console.error('[backup]', e instanceof Error ? e.message : e));
    this.relogios = [setInterval(() => { if (this.naFrente) { this.assistente.tique(); this.foco.tique(); } }, 2000), setInterval(() => { if (this.naFrente) this.versoes.tique(); }, 60_000), setInterval(() => { if (this.naFrente) void this.mandarEstado(); }, 10_000)];
  }
  fechar(): void { this.relogios.forEach(clearInterval); this.pc.fechar(); }

  private async verMostrados(): Promise<void> {
    esquecerMostrados(this.l.deposito, await this.l.ponte.pedir<string[]>('avisados').catch(() => []), new Date());
  }

  /** Pode ter ficado horas fora: o que o sistema já mostrou não se repete, e as permissões podem ter mudado. */
  private async voltou(): Promise<void> {
    await this.verMostrados();
    this.naFrente = true;
    this.conferirAvisos();
    this.pc.voltou();
    await this.rever();
    void this.mandarEstado();
    void this.copias.diaria().catch(() => undefined);
  }
  private async rever(): Promise<void> {
    try { this.sobre = await this.l.ponte.pedir<Sobre>('sobre'); } catch { return; }
    this.mandar();
  }

  private tarefas() { return quadro(this.retrato()); }
  private anotarNoQuadro(m: DoServidor): void {
    const a = this.assistente as Assistente | undefined;
    if (a) this.andamento.ouvir(m, { cena: 'celular', pedido: a.pedidoDeAgora, parou: a.parou, passageira: a.semCensura || a.temporaria, conversa: this.conversas.aberta?.id, parar: () => a.cancelar() });
  }

  /** Longe da tela dele, a resposta chega por notificação e a pergunta traz ele de volta. */
  private emitir(m: DoServidor): void {
    if (m.tipo === 'aviso' && m.falar && !m.urgente && this.foco.atual) return this.foco.guardar(`${m.titulo}: ${m.texto}`);
    this.l.entregar(m);
    if (this.naFrente) return;
    if (m.tipo === 'confirmacao') void this.l.ponte.pedir('voltar_app').catch(() => undefined);
    const aviso = m.tipo === 'resposta' ? { titulo: this.cfg.nome, texto: m.fala ?? m.texto } : m.tipo === 'aviso' ? { titulo: m.titulo, texto: m.texto } : null;
    if (aviso?.texto) void this.l.ponte.pedir('notificar', { titulo: aviso.titulo, texto: aviso.texto.slice(0, 400) }).catch(() => undefined);
  }

  // ---------------------------------------------------------------- IA, internet e chaves

  private temChave(id: string, url: string): boolean { return this.chaves.get(id) === origem(url); }
  private readonly buscar = (): typeof fetch => fetchDoAparelho(this.l.ponte);

  private criar(id: string): Provedor {
    return this.conta.envolver(criarDaApi(id, this.cfg, {
      chave: (qual, url) => (this.temChave(qual, url) ? lugarDaChave(qual) : undefined), buscar: this.buscar(),
      aoLimite: (novos) => {
        if (!novos.length) return;
        for (const a of this.limites.anotar(novos)) this.emitir({ tipo: 'aviso', titulo: 'Limite de uso', texto: textoDoAviso(a, provedorPorId(a.limite.provedor)?.nome ?? a.limite.provedor, Date.now()), falar: false, tom: a.nivel === 'fim' ? 'erro' : 'info' });
        this.guardaLimites.mudou();
        this.mandar();
      },
    }), this.cfg.provedores[id]?.modelo ?? '');
  }

  private buscadores(): Buscador[] { return BUSCADORES_COM_CHAVE.filter((b) => this.temChave(b, ENDERECO_DO_BUSCADOR[b]!)); }

  private async pesquisar(termo: string, sinal: AbortSignal): Promise<{ quem: Buscador; achados: Achado[]; falhou?: string }> {
    const [quem] = this.buscadores();
    let falhou = '';
    if (quem) {
      try { return { quem, achados: await (quem === 'tavily' ? buscarNoTavily : buscarNoBrave)(termo, lugarDaChave(quem), sinal, this.buscar()) }; } catch (e) {
        if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
        falhou = `${NOMES_BUSCADORES[quem]} ${e instanceof ErroFerramenta ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'demorou demais' : 'não respondeu'}.`;
      }
    }
    try { return { quem: 'wikipedia', achados: await buscarNaWikipedia(termo, sinal, this.buscar()), ...(falhou ? { falhou } : {}) }; } catch {
      throw new ErroFerramenta(sinal.aborted ? 'Cancelado.' : `${falhou ? `${falhou} ` : ''}Não consegui pesquisar agora. Confira a sua internet.`);
    }
  }

  private cerebros() {
    return this.provedores().map((p) => ({ id: p.id, nome: p.nome, nuvem: p.grupo !== 'local', pronto: p.chave === 'obrigatoria' ? p.temChave : Boolean(p.modelo) }));
  }
  private provedores(): Retrato['provedores'] {
    return CATALOGO.map((p) => {
      const meu = this.cfg.provedores[p.id];
      const url = meu?.url || p.url;
      return { ...p, url, modelo: meu?.modelo ?? '', temChave: this.temChave(p.id, url), chaveDoAmbiente: false, instalado: true };
    });
  }

  private async guardarChave(id: string, valor: string): Promise<void> {
    const url = ENDERECO_DO_BUSCADOR[id] ?? (this.cfg.provedores[id]?.url || provedorPorId(id)!.url);
    if (valor && !url) throw new ErroFerramenta('Coloque o endereço antes da chave.');
    await this.l.ponte.pedir('chave', { id, origem: origem(url), valor });
    if (valor) this.chaves.set(id, origem(url)); else this.chaves.delete(id);
  }

  // ---------------------------------------------------------------- ajustes

  private painel(temMaozinha: boolean): Painel {
    return {
      ler: () => this.cfg, mudar: async (m) => { await this.configurar(m, true); this.emitir({ tipo: 'retrato', retrato: this.retrato() }); }, emitir: (m) => this.emitir(m),
      vozPronta: () => false, vozDemora: () => false, faltaBaixar: () => null, baixarVoz: () => undefined, modelosDeVoz: async () => [],
      cerebros: () => this.cerebros(), modelos: (id) => this.criar(id).listarModelos(AbortSignal.timeout(15_000)).catch(() => []),
      convidado: () => false, soDono: async () => false, desligarSemCensura: () => false, ditado: () => 'Ditar em outro programa só funciona no app do PC.',
      aparelhos: () => ({ microfones: [], iniciaSozinho: null, noAplicativo: true }), temMaozinha: () => temMaozinha,
      apertar: async () => {
        const soltas = this.registro.todas().filter((f) => !f.soLeitura && f.grupo !== 'ajustes' && this.registro.nivelDe(f, this.cfg) === 'livre');
        if (soltas.length) await this.configurar({ niveis: Object.fromEntries(soltas.map((f) => [f.nome, 'confirmar'])) });
        return soltas.length;
      },
    };
  }

  private configurar(mudanca: unknown, noPedido = false): Promise<void> {
    const vez = this.fila.then(async () => {
      const { deposito } = this.l;
      const antes = this.cfg;
      const depois = paraOCelular(juntarConfig(antes, mudanca));
      // Chave digitada para um endereço não pode ir parar em outro.
      for (const id of [...this.chaves.keys()]) {
        const item = provedorPorId(id);
        if (item && !this.temChave(id, depois.provedores[id]?.url || item.url)) await this.guardarChave(id, '');
      }
      deposito.mudar((d) => { d.config = paraOCelular(juntarConfig(d.config, mudanca)); });
      this.conta.conferirTeto();
      if (depois.cerebro !== antes.cerebro) { if (noPedido) this.assistente.esquecerConversa(); else this.assistente.novaConversa(this.assistente.temporaria); }
    });
    this.fila = vez.catch((e: unknown) => console.error('[ajustes]', e instanceof Error ? e.message : e));
    return vez;
  }

  // ---------------------------------------------------------------- a tela

  receber(m: DoCliente): void { void this.atender(m).catch((e: unknown) => console.error('[pedido]', m.tipo, e instanceof Error ? e.message : e)); }

  private async atender(m: DoCliente): Promise<void> {
    const { deposito } = this.l;
    const avisar = (titulo: string, t: string, tom: 'info' | 'ok' | 'erro') => this.emitir({ tipo: 'aviso', titulo, texto: t, falar: false, tom });
    switch (m.tipo) {
      case 'falar': return this.falar(m);
      case 'juntar': if (this.pc.conversando) return this.pc.mandar(m); return this.emitir({ tipo: 'juntar_fim', vez: m.vez, deu: this.assistente.juntar(m.texto), texto: m.texto });
      case 'confirmar': if (this.pc.ehDoPc(m.id)) this.pc.mandar(m); else this.assistente.confirmar(m.id, m.aceita, false, lerRespostaDada(m)); return;
      case 'cancelar': if (this.pc.estado().situacao === 'ligado') this.pc.mandar(m); return this.assistente.cancelar();
      case 'nova_conversa': if (this.pc.conversando) this.pc.mandar(m); return this.assistente.novaConversa(m.temporaria === true);
      case 'projeto':
        if (m.fazer === 'entrar' || m.fazer === 'levar') this.pc.conversar(false);
        return mexerNosProjetos({ deposito, assistente: this.assistente, responder: (r) => this.emitir(r), emitir: (r) => this.emitir(r) }, m, new Date());
      case 'cartoes': { const r = this.mesa.atender(m); if (r) this.emitir(r); return this.mandar(); }
      case 'pessoa': { const r = mexerNasPessoas(this.l.deposito, m, new Date()); if (r) this.emitir(r); return this.mandar(); }
      case 'regra': { const r = await mexerNasRegras({ deposito: this.l.deposito, ferramentas: () => this.registro.todas() }, m, new Date()); if (r) this.emitir(r); return this.mandar(); }
      case 'conversas': case 'conversa':
        // As conversas guardadas são as daqui: abrir uma delas é voltar a falar com o celular.
        if (m.tipo === 'conversa' && m.fazer === 'abrir') this.pc.conversar(false);
        return mexerNasConversas(m, {
          conversas: this.conversas, assistente: this.assistente, nome: this.cfg.nome, responder: (r) => this.emitir(r), emitir: (r) => this.emitir(r),
          salvar: (nome, conteudo) => this.l.ponte.pedir('salvar_arquivo', { nome, tipo: 'text/markdown', texto: conteudo }),
        });
      case 'meu_pc': return this.mexerNoPc(m);
      case 'painel': { const d = this.l.deposito.ler(), p = d.paineis.find((x) => x.id === m.id); if (p) this.paineis.abriu(p); return this.emitir({ tipo: 'painel', id: m.id, painel: abrirPainel(d, m.id, m.quando ?? '', new Date(), this.paineis.buscando) }); }
      case 'quadro': return mexerNoQuadro(this.andamento, m, () => this.tarefas());
      case 'habilidade': {
        if (m.fazer === 'soltar') this.assistente.soltarHabilidade();
        const r = mexerNasHabilidades(deposito, m, new Date());
        if (r) this.emitir(r);
        return this.mandar();
      }
      case 'extrato': this.extrato.receber(m.nome, m.conteudo); await this.assistente.acaoDoPainel('caderno', { caderno: 'Gastos', fazer: 'importar', texto: DA_JANELA }); return;
      case 'acao': await this.assistente.acaoDoPainel(m.nome, m.args); return;
      case 'desfazer': return avisar('Desfazer', await this.assistente.desfazer(m.id, m.caminho), 'info');
      case 'diferencas': return this.emitir({ tipo: 'diferencas', id: m.id, arquivos: this.assistente.diferencas(m.id) });
      case 'configurar': return this.configurar(m.config);
      case 'procurar_memoria': return this.emitir({ tipo: 'lembrancas', busca: m.busca, itens: deposito.lembrancas.buscar(m.busca, 40) });
      case 'chave': {
        const item = provedorPorId(m.provedor);
        if (!texto(m.chave, 1000) || !((BUSCADORES_COM_CHAVE as readonly string[]).includes(m.provedor) || item && item.grupo !== 'agente' && item.chave !== 'nao')) return;
        try {
          await this.guardarChave(m.provedor, m.chave.trim());
          avisar('Chave', m.chave ? 'Chave guardada neste celular.' : 'Chave apagada.', 'ok');
        } catch (e) { avisar('Chave', e instanceof ErroFerramenta ? e.message : 'Não consegui guardar a chave.', 'erro'); }
        return this.mandar();
      }
      case 'modelos': case 'testar': return this.testar(m.tipo, m.provedor);
      case 'versao':
        if (m.fazer === 'dispensar') return this.versoes.dispensar();
        return void this.versoes.perguntar().then((v) => { const a = contarVersao(v); avisar(a.titulo, a.texto, a.tom); });
      case 'copia':
        try {
          if (m.fazer === 'criar') { const { copia, onde } = await this.copias.fazer(); return avisar('Backup feito', `${falarContagem(copia.contagem)}. ${onde}`, 'ok'); }
          if (m.fazer === 'baixar') { await this.l.ponte.pedir('salvar_arquivo', { nome: m.nome, tipo: 'application/json', texto: await this.copias.baixar(m.nome) }); return; }
          const feito = await (m.nome ? this.copias.voltar(m.nome, m.modo) : this.copias.voltarDeArquivo(m.conteudo ?? '', m.modo));
          await this.configurar({});
          return avisar('Backup restaurado', feito, 'ok');
        } catch (e) { return avisar('Backup', e instanceof ErroFerramenta ? e.message : 'Não deu certo. Nada foi mudado.', 'erro'); }
      case 'permitir': return this.permitir(m.qual);
      default:
    }
  }

  /** Com o PC escolhido, a conversa inteira vai para ele. Sem escolher, só o que a pessoa disser que é lá: "abre o OBS no PC". */
  private async falar(m: Extract<DoCliente, { tipo: 'falar' }>): Promise<void> {
    if (this.pc.tem && !m.solto) {
      const lado = trocaDeLado(m.texto);
      if (lado) {
        this.pc.conversar(lado === 'pc');
        return this.l.entregar({ tipo: 'resposta', id: m.id, texto: lado === 'pc' ? 'Certo, agora o que você falar vai para o seu PC.' : 'Pronto, voltei para o celular.' });
      }
      const la = this.pc.conversando ? m.texto : paraOPc(m.texto);
      if (la !== null) return this.pc.mandar({ ...m, texto: la });
    }
    return this.assistente.falar(m.id, m.texto, m.solto === true, m.anexos, conferirImagens(m.imagens) ?? []);
  }

  private async mexerNoPc(m: Extract<DoCliente, { tipo: 'meu_pc' }>): Promise<void> {
    switch (m.fazer) {
      case 'procurar': await this.pc.procurar(); return;
      case 'conectar': if (texto(m.endereco)) await this.pc.conectar(m.endereco); return;
      case 'confere': return this.pc.conferiu();
      case 'parar': return this.pc.parar();
      case 'esquecer': return this.pc.esquecer();
      case 'conversar': return this.pc.conversar(true);
      case 'voltar': return this.pc.conversar(false);
      case 'chamar': return this.pc.chamar();
      default:
    }
  }

  private async permitir(qual: PermissaoDoCelular): Promise<void> {
    try { await this.l.ponte.pedir('pedir_permissao', { qual }); } catch { this.emitir({ tipo: 'aviso', titulo: 'Permissão', texto: 'O celular não abriu essa tela. Procure por Menoli nos ajustes dele.', falar: false, tom: 'erro' }); }
    await this.rever();
  }

  private async testar(tipo: 'modelos' | 'testar', provedor: string): Promise<void> {
    if (!CATALOGO.some((p) => p.id === provedor)) return;
    try {
      const p = this.criar(provedor);
      if (tipo === 'modelos') return this.emitir({ tipo, provedor, modelos: await p.listarModelos(AbortSignal.timeout(20_000)) });
      const antes = Date.now();
      const r = await p.passo({ sistema: 'Responda só com a palavra: pronto', mensagens: [{ papel: 'usuario', texto: 'Teste de conexão.' }], ferramentas: [], sinal: AbortSignal.timeout(90_000), aoTexto: () => undefined });
      this.emitir({ tipo: 'teste', provedor, ok: true, texto: `Funcionou em ${((Date.now() - antes) / 1000).toFixed(1).replace('.', ',')} s: "${r.texto.trim().slice(0, 80)}"` });
    } catch (e) {
      const erro = e instanceof ErroProvedor ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'Demorou demais para responder.' : 'Não consegui conectar.';
      this.emitir(tipo === 'modelos' ? { tipo, provedor, modelos: [], erro } : { tipo: 'teste', provedor, ok: false, texto: erro });
    }
  }

  private async mandarEstado(): Promise<void> {
    const e = await this.l.ponte.pedir<Awaited<ReturnType<AparelhoDaPonte['estado']>>>('estado').catch(() => null);
    if (e) this.l.entregar({ tipo: 'pc', pc: { cpu: 0, ramUsada: e.ramUsada, ramTotal: e.ramTotal, gpu: null, ligadoHa: e.ligadoHa, discos: [{ nome: 'Armazenamento', livre: e.discoLivre, total: e.discoTotal }], bateria: { nivel: e.bateria, carregando: e.carregando, rede: e.rede } } });
  }

  private mandar(): void {
    if (this.pendente) return;
    this.pendente = true;
    queueMicrotask(() => { this.pendente = false; this.l.entregar({ tipo: 'retrato', retrato: this.retrato() }); });
  }

  private retrato(): Retrato {
    const { foco, ...d } = structuredClone(this.l.deposito.ler());
    const { app, ouvido: _, ...aparelho } = this.sobre;
    const semModelo = { instaladas: false, pasta: '', etapa: 'parado' as const, feito: 0, total: 0, parcial: 0 };
    const chaves = this.buscadores();
    return {
      versao: app, ...(this.versoes.estado() ? { versaoNova: this.versoes.estado()! } : {}), demonstracao: false, aparelho, ...d, baralhos: this.mesa.resumos(), ...focoParaTela(foco), regras: regrasNaTela({ deposito: this.l.deposito, ferramentas: () => this.registro.todas() }), atividades: d.atividades.slice(0, 60), gravacao: null, copias: this.copias.lista,
      memoria: structuredClone(resumirMemoria(this.l.deposito.lembrancas.todas())), habilidades: paraTela(d.habilidades, this.assistente.emUso), limites: this.limites.lista(), gasto: this.conta.resumo(), teclas: null, provedores: this.provedores(),
      ferramentas: this.registro.todas().map((f) => ({ nome: f.nome, titulo: f.titulo, descricao: f.descricao, grupo: f.grupo, nivel: this.registro.nivelDe(f, d.config), piso: f.nivelMinimo ?? 'livre' })),
      busca: { quem: chaves[0] ?? 'wikipedia', chaves },
      tela: { ate: 0, ia: '' }, camera: { etapa: 'desligada', motivo: '' }, gravador: { ...GRAVADOR_PARADO, existe: false }, ditado: SEM_DITADO, semCensura: { modelo: '', estado: 'desligado' }, celular: SEM_CELULAR, elo: SEM_ELO, meuPc: this.pc.estado(),
      dono: { modelo: semModelo, temPerfil: false, aprendendo: null, convidadoAte: 0 }, mao: { etapa: 'parado', tem: false, modelo: semModelo }, corte: null, copiados: { existe: false, itens: [] }, diario: SEM_DIARIO,
      aprender: this.parados.aprender.estado(), reuniao: this.parados.reuniao.estado(), legenda: this.parados.legenda.estado(), interprete: INTERPRETE_PARADO, jogo: { ...this.parados.jogo.estado(), percebe: false },
      andamento: this.andamento.estado(), projeto: this.assistente.emProjeto, ...(this.assistente.temporaria ? { temporaria: true as const } : {}), servicos: [], comandos: [], comandoMenoli: { existe: false, ligado: false }, administrador: { existe: false, aberto: false }, plugins: [], conectores: {}, agentes: [], equipe: { agentes: [], trabalhos: [] }, objetivos: { lista: objetivosParaTela(d.objetivos), andando: [], avanca: false }, ronda: undefined, adiantar: undefined, sozinho: undefined, paineis: paineisNaTela(d), pastaDados: '', vozes: semModelo, estudio: {},
    };
  }
}
