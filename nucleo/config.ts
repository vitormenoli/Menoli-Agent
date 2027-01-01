import { LETRA_DO_APP } from './ajustes';
import { GRAVADOR_PADRAO, MINUTOS_DO_VIDEO, QUALIDADES_DO_VIDEO } from './captura';
import { MAX_MONITOR } from './monitores';
import { IDS_JEITO, limparJeito } from './personalidades';
import { ehModeloDeVoz, MODELO_VOZ_GOOGLE, VOZ_GOOGLE_PADRAO, VOZES_GOOGLE } from './vozGoogle';
import { VOZ_LEVE_PADRAO, VOZES } from './vozes';
import { lerListaDeConectores } from './conectores/ligacao';
import { CATALOGO, provedorPorId } from './provedores/catalogo';
import { ENDERECO_DO_ESCRITORIO, enderecoDoEscritorio } from './escritorio';
import { ehLingua } from './interprete';
import { lerCanal, LIVE } from './live';
import { LEGENDA, LETRA_DA_LEGENDA, VOLTA_DOS_MONITORES } from './legenda';
import { ALCANCE_DA_MAO, MAO, VOLTA_DAS_CAMERAS } from './mao';
import { GASTO, gastoDoDisco } from './gastoComIa';
import { CANTOS, LIMITES } from './limites';
import { sozinhoPadrao } from './sozinho';
import { LETRA, RITMO, TELEPROMPTER } from './teleprompter';
import { PENSARES } from './pensar';
import { modeloDeImagem, modeloDeSom, modeloDeVideo, type ModeloDeSom } from './atelie';
import { enderecoGuardado } from './hospedar';
import { rondaPadrao } from './ronda';
import { juntarTeclas, TECLAS } from './teclas';
import type { Config, ConfigVoz, Dados, Nivel } from './tipos';

export const NOME_PADRAO = 'Menoli';

export function configPadrao(): Config {
  return {
    nome: NOME_PADRAO,
    primeiraVez: true,
    enderecoNuvem: '',
    tema: 'verde',
    corpo: 'nucleo', forma: 'esfera',
    tamanho: 1,
    brilho: 1,
    letra: 1,
    aprender: true,
    copias: { automatica: true, pasta: '' },
    citarCriador: true,
    avisarVersao: true,
    direto: false,
    pensar: 'normal',
    jeito: 'padrao',
    jeitoMeu: '',
    autonomo: '',
    internet: true,
    teleprompter: { ...TELEPROMPTER },
    administrador: false,
    guardarCopiados: false,
    guardarConversas: true,
    sugerirRotinas: true,
    guardarAcoes: true,
    diario: false,
    celular: { ligado: false, avisos: true, arquivos: false },
    elo: { ligado: false, tela: false },
    atelie: { pasta: '', modelo: '', video: '', musica: '', efeito: '' },
    escritorio: { endereco: ENDERECO_DO_ESCRITORIO, avisar: false },
    reuniao: { mic: true, pc: true },
    legenda: { ...LEGENDA },
    live: { ...LIVE },
    mao: { ...MAO },
    limites: { ...LIMITES },
    gasto: structuredClone(GASTO),
    teclas: { ...TECLAS },
    notificacoes: true,
    jogoSozinho: true,
    qualidade: 'normal',
    voz: {
      ouvir: 'desligado', falar: 'navegador', sempreOuvindo: false, mutado: false, semNome: false, aoVivo: false, aoVivoMinutos: 30, paciencia: 'normal', microfone: '', microfoneNome: '', interromper: 'fala', grafias: [], soMinha: false, rigor: 'normal', vozEmbutida: VOZ_LEVE_PADRAO, pastaModelos: '', vozNavegador: '', vozGoogle: VOZ_GOOGLE_PADRAO, modeloGoogle: MODELO_VOZ_GOOGLE, velocidade: 1.05, tom: 0, semprePronta: true, volume: 1,
      urlLocal: 'http://127.0.0.1:8080/v1', modeloOuvir: 'whisper-1', modeloFalar: 'tts-1', vozLocal: 'alloy',
    },
    cerebro: 'comandos',
    reserva: [],
    opiniao: '',
    provedores: {},
    niveis: {},
    acessoArquivos: 'pastas',
    pastasBusca: [],
    verTela: false, telaSempre: false, verCamera: false, cameraSempre: false, cameraNaTela: true, usarTela: false, usarNavegador: false, gravarTela: false, gravador: { ...GRAVADOR_PADRAO },
    nuncaVer: [],
    trabalhador: { agente: 'claude-code', pastas: [], modo: 'analisar' },
    plugins: [],
    conectores: [],
  };
}

export function dadosVazios(): Dados {
  return { config: configPadrao(), desenhos: [], tarefas: [], lembretes: [], compromissos: [], notas: [], fatos: [], rotinas: [], repete: { vistos: [] }, foco: null, habilidades: { ligadas: [], suas: [] }, projetos: [], objetivos: [], pessoas: [], baralhos: [], miniapps: [], ronda: rondaPadrao(), regras: [], adiantar: { ligado: false }, sozinho: sozinhoPadrao(), presenca: { vista: '' }, cadernos: [], paineis: [], agentes: [], atividades: [] };
}

const texto = (v: unknown, max: number, reserva: string): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : reserva;
const um = <T extends string>(v: unknown, opcoes: readonly T[], reserva: T): T =>
  opcoes.includes(v as T) ? (v as T) : reserva;
const faixa = (v: unknown, min: number, max: number, reserva: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : reserva);
const lista = (v: unknown, reserva: string[], max = 20): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 500)))].slice(0, max) : reserva;
/** Caminho completo neste PC. Pasta de rede fica de fora. */
const CAMINHO_LOCAL = /^(?:[a-zA-Z]:[\\/]|\/(?!\/))/;
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Aceita http só neste PC ou na rede de casa; fora disso, exige https para a chave não viajar aberta. */
export function urlSegura(valor: string): string | null {
  let u: URL;
  try { u = new URL(valor); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  const h = u.hostname;
  // Só número: 10.exemplo.com é um site público qualquer.
  const ip = /^\d+\.\d+\.\d+\.\d+$/.test(h);
  const daqui = h === 'localhost' || h === '[::1]' || (ip && /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(h));
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && daqui)) return null;
  return u.toString().replace(/\/+$/, '');
}

/** Junta uma mudança vinda da tela com a configuração atual, aceitando só valores conhecidos. */
export function juntarConfig(atual: Config, mudanca: unknown): Config {
  const m = objeto(mudanca);
  const v = objeto(m.voz);
  const t = objeto(m.trabalhador);
  const k = objeto(m.copias);
  const tp = objeto(m.teleprompter);
  const cel = objeto(m.celular);
  const elo = objeto(m.elo);
  const atelie = objeto(m.atelie);
  const deSom = (faz: ModeloDeSom['faz']): string => (atelie[faz] === '' || modeloDeSom(String(atelie[faz]))?.faz === faz ? String(atelie[faz]) : atual.atelie[faz]);
  const leg = objeto(m.legenda);
  const mao = objeto(m.mao);
  const gr = objeto(m.gravador);
  const sim = (v: unknown, antes: boolean): boolean => (typeof v === 'boolean' ? v : antes);
  const a = atual.voz;
  const voz: ConfigVoz = {
    ouvir: um(v.ouvir, ['embutido', 'navegador', 'aparelho', 'local', 'desligado'], a.ouvir),
    falar: um(v.falar, ['embutido', 'navegador', 'google', 'local', 'desligado'], a.falar),
    sempreOuvindo: typeof v.sempreOuvindo === 'boolean' ? v.sempreOuvindo : a.sempreOuvindo,
    mutado: typeof v.mutado === 'boolean' ? v.mutado : a.mutado,
    semNome: typeof v.semNome === 'boolean' ? v.semNome : a.semNome,
    aoVivo: typeof v.aoVivo === 'boolean' ? v.aoVivo : a.aoVivo,
    aoVivoMinutos: Math.round(faixa(v.aoVivoMinutos, 5, 240, a.aoVivoMinutos)),
    paciencia: um(v.paciencia, ['rapida', 'normal', 'calma'], a.paciencia),
    microfone: texto(v.microfone, 200, a.microfone),
    microfoneNome: texto(v.microfoneNome, 200, a.microfoneNome),
    interromper: um(v.interromper, ['fala', 'nome'], a.interromper),
    grafias: lista(v.grafias, a.grafias, 12).map((g) => g.slice(0, 40)),
    soMinha: typeof v.soMinha === 'boolean' ? v.soMinha : a.soMinha,
    rigor: um(v.rigor, ['solto', 'normal', 'rigoroso'], a.rigor),
    vozEmbutida: typeof v.vozEmbutida === 'number' && Number.isInteger(v.vozEmbutida) ? Math.min(VOZES.length, Math.max(1, v.vozEmbutida)) : a.vozEmbutida,
    pastaModelos: typeof v.pastaModelos === 'string' && (v.pastaModelos === '' || CAMINHO_LOCAL.test(v.pastaModelos)) ? texto(v.pastaModelos, 300, '') : a.pastaModelos,
    vozNavegador: texto(v.vozNavegador, 200, a.vozNavegador),
    vozGoogle: um(v.vozGoogle, VOZES_GOOGLE.map((x) => x.id), a.vozGoogle),
    modeloGoogle: typeof v.modeloGoogle === 'string' && ehModeloDeVoz(v.modeloGoogle) ? v.modeloGoogle : a.modeloGoogle,
    tom: typeof v.tom === 'number' && Number.isFinite(v.tom) ? faixa(v.tom, -4, 4, a.tom) : typeof v.vozEmbutida === 'number' && v.vozEmbutida !== a.vozEmbutida ? 0 : a.tom,
    semprePronta: typeof v.semprePronta === 'boolean' ? v.semprePronta : a.semprePronta,
    velocidade: typeof v.velocidade === 'number' && Number.isFinite(v.velocidade) ? Math.min(1.8, Math.max(0.6, v.velocidade)) : a.velocidade,
    volume: faixa(v.volume, 0.05, 1.5, a.volume),
    urlLocal: typeof v.urlLocal === 'string' ? urlSegura(v.urlLocal) ?? a.urlLocal : a.urlLocal,
    modeloOuvir: texto(v.modeloOuvir, 120, a.modeloOuvir),
    modeloFalar: texto(v.modeloFalar, 120, a.modeloFalar),
    vozLocal: texto(v.vozLocal, 120, a.vozLocal),
  };

  const provedores = { ...atual.provedores };
  for (const [id, cru] of Object.entries(objeto(m.provedores))) {
    const p = provedorPorId(id);
    if (!p) continue;
    const c = objeto(cru);
    const antes = provedores[id] ?? { modelo: '', url: p.url };
    const url = p.urlEditavel && typeof c.url === 'string' ? urlSegura(c.url) ?? antes.url : antes.url;
    provedores[id] = { modelo: texto(c.modelo, 200, antes.modelo), url };
  }

  const niveis = { ...atual.niveis };
  for (const [nome, nivel] of Object.entries(objeto(m.niveis))) {
    if (/^[a-z0-9_]{1,64}$/.test(nome)) niveis[nome] = um<Nivel>(nivel, ['livre', 'confirmar', 'bloqueada'], niveis[nome] ?? 'confirmar');
  }

  const ids = CATALOGO.map((p) => p.id);
  const cerebro = um(m.cerebro, ['comandos', ...ids], atual.cerebro);
  const nomeNovo = typeof m.nome === 'string' && m.nome.trim() !== atual.nome;
  if (nomeNovo && !Array.isArray(v.grafias)) voz.grafias = [];
  const nome = texto(m.nome, 24, atual.nome).replace(/[^\p{L}\p{N} '-]/gu, '').trim();
  return {
    nome: nome.length >= 2 ? nome : atual.nome,
    primeiraVez: typeof m.primeiraVez === 'boolean' ? m.primeiraVez : atual.primeiraVez,
    enderecoNuvem: enderecoGuardado(m.enderecoNuvem) ?? atual.enderecoNuvem,
    tema: um(m.tema, ['verde', 'ambar', 'oceano', 'violeta', 'claro'], atual.tema),
    tamanho: faixa(m.tamanho, 0.6, 1.4, atual.tamanho),
    brilho: faixa(m.brilho, 0.2, 1.6, atual.brilho),
    letra: faixa(m.letra, LETRA_DO_APP.min, LETRA_DO_APP.max, atual.letra),
    aprender: typeof m.aprender === 'boolean' ? m.aprender : atual.aprender,
    copias: { automatica: typeof k.automatica === 'boolean' ? k.automatica : atual.copias.automatica, pasta: typeof k.pasta === 'string' && (k.pasta === '' || CAMINHO_LOCAL.test(k.pasta)) ? texto(k.pasta, 300, '') : atual.copias.pasta },
    citarCriador: typeof m.citarCriador === 'boolean' ? m.citarCriador : atual.citarCriador,
    avisarVersao: typeof m.avisarVersao === 'boolean' ? m.avisarVersao : atual.avisarVersao,
    jeito: um(m.jeito, IDS_JEITO, atual.jeito),
    jeitoMeu: typeof m.jeitoMeu === 'string' ? limparJeito(m.jeitoMeu) : atual.jeitoMeu,
    direto: typeof m.direto === 'boolean' ? m.direto : atual.direto,
    pensar: um(m.pensar, PENSARES, atual.pensar),
    autonomo: m.autonomo === '' || m.autonomo === 'sempre' || m.autonomo === 'tudo' || m.autonomo === 'total' || (typeof m.autonomo === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(m.autonomo) && !Number.isNaN(Date.parse(m.autonomo))) ? m.autonomo : atual.autonomo,
    internet: typeof m.internet === 'boolean' ? m.internet : atual.internet,
    administrador: sim(m.administrador, atual.administrador),
    guardarCopiados: sim(m.guardarCopiados, atual.guardarCopiados),
    guardarConversas: sim(m.guardarConversas, atual.guardarConversas),
    sugerirRotinas: sim(m.sugerirRotinas, atual.sugerirRotinas),
    guardarAcoes: sim(m.guardarAcoes, atual.guardarAcoes),
    diario: sim(m.diario, atual.diario),
    celular: { ligado: sim(cel.ligado, atual.celular.ligado), avisos: sim(cel.avisos, atual.celular.avisos), arquivos: sim(cel.arquivos, atual.celular.arquivos) },
    elo: { ligado: sim(elo.ligado, atual.elo.ligado), tela: sim(elo.tela, atual.elo.tela) },
    atelie: { pasta: typeof atelie.pasta === 'string' && (atelie.pasta === '' || CAMINHO_LOCAL.test(atelie.pasta)) ? texto(atelie.pasta, 300, '') : atual.atelie.pasta, modelo: atelie.modelo === '' || modeloDeImagem(String(atelie.modelo)) ? String(atelie.modelo) : atual.atelie.modelo, video: atelie.video === '' || modeloDeVideo(String(atelie.video)) ? String(atelie.video) : atual.atelie.video, musica: deSom('musica'), efeito: deSom('efeito') },
    escritorio: { endereco: enderecoDoEscritorio(objeto(m.escritorio).endereco) ?? atual.escritorio.endereco, avisar: sim(objeto(m.escritorio).avisar, atual.escritorio.avisar) },
    live: { naTela: sim(objeto(m.live).naTela, atual.live.naTela), canal: objeto(m.live).canal === null ? null : lerCanal(objeto(m.live).canal) ?? atual.live.canal },
    reuniao: { mic: sim(objeto(m.reuniao).mic, atual.reuniao.mic), pc: sim(objeto(m.reuniao).pc, atual.reuniao.pc) },
    legenda: {
      fonte: leg.fonte === 'pc' || leg.fonte === 'mic' ? leg.fonte : atual.legenda.fonte, traduzir: sim(leg.traduzir, atual.legenda.traduzir),
      tamanho: faixa(leg.tamanho, LETRA_DA_LEGENDA.min, LETRA_DA_LEGENDA.max, atual.legenda.tamanho), lugar: leg.lugar === 'baixo' || leg.lugar === 'cima' ? leg.lugar : atual.legenda.lugar,
      monitor: Math.round(faixa(leg.monitor, 0, VOLTA_DOS_MONITORES - 1, atual.legenda.monitor)), outra: ehLingua(leg.outra) ? leg.outra : atual.legenda.outra,
    },
    mao: { alcance: faixa(mao.alcance, ALCANCE_DA_MAO.min, ALCANCE_DA_MAO.max, atual.mao.alcance), camera: Math.round(faixa(mao.camera, 0, VOLTA_DAS_CAMERAS - 1, atual.mao.camera)) },
    limites: { mostrar: sim(objeto(m.limites).mostrar, atual.limites.mostrar), canto: um(objeto(m.limites).canto, CANTOS, atual.limites.canto) },
    gasto: gastoDoDisco(m.gasto, atual.gasto),
    teclas: juntarTeclas(objeto(m.teclas), atual.teclas),
    notificacoes: typeof m.notificacoes === 'boolean' ? m.notificacoes : atual.notificacoes,
    jogoSozinho: sim(m.jogoSozinho, atual.jogoSozinho),
    teleprompter: {
      velocidade: faixa(tp.velocidade, RITMO.min, RITMO.max, atual.teleprompter.velocidade), tamanho: faixa(tp.tamanho, LETRA.min, LETRA.max, atual.teleprompter.tamanho),
      espelhar: sim(tp.espelhar, atual.teleprompter.espelhar), seguirVoz: sim(tp.seguirVoz, atual.teleprompter.seguirVoz),
    },
    corpo: um(m.corpo, ['nucleo', 'avatar'], atual.corpo),
    forma: typeof m.forma === 'string' && /^[a-z0-9-]{1,40}$/.test(m.forma) ? m.forma : atual.forma,
    qualidade: um(m.qualidade, ['leve', 'normal', 'alta'], atual.qualidade),
    voz,
    cerebro,
    reserva: lista(m.reserva, atual.reserva).filter((id) => ids.includes(id) && id !== cerebro),
    opiniao: um(m.opiniao, ['', ...ids], atual.opiniao),
    provedores,
    niveis,
    acessoArquivos: um(m.acessoArquivos, ['pastas', 'pc'], atual.acessoArquivos),
    pastasBusca: lista(m.pastasBusca, atual.pastasBusca),
    verTela: sim(m.verTela, atual.verTela),
    // Desligar ver a tela leva junto o "sempre": ligar de novo não pode trazer ele de volta calado.
    telaSempre: sim(m.verTela, atual.verTela) && sim(m.telaSempre, atual.telaSempre),
    verCamera: sim(m.verCamera, atual.verCamera),
    cameraSempre: sim(m.verCamera, atual.verCamera) && sim(m.cameraSempre, atual.cameraSempre),
    cameraNaTela: sim(m.cameraNaTela, atual.cameraNaTela),
    usarTela: sim(m.usarTela, atual.usarTela),
    usarNavegador: sim(m.usarNavegador, atual.usarNavegador),
    gravarTela: sim(m.gravarTela, atual.gravarTela),
    gravador: {
      som: sim(gr.som, atual.gravador.som), microfone: sim(gr.microfone, atual.gravador.microfone), qualidade: um(gr.qualidade, QUALIDADES_DO_VIDEO, atual.gravador.qualidade),
      monitor: gr.monitor === 'principal' ? 'principal' : typeof gr.monitor === 'number' ? Math.round(faixa(gr.monitor, 0, MAX_MONITOR, 0)) : atual.gravador.monitor, minutos: Math.round(faixa(gr.minutos, MINUTOS_DO_VIDEO.min, MINUTOS_DO_VIDEO.max, atual.gravador.minutos)),
    },
    nuncaVer: lista(m.nuncaVer, atual.nuncaVer),
    trabalhador: {
      agente: um(t.agente, ['claude-code', 'opencode'], atual.trabalhador.agente),
      pastas: lista(t.pastas, atual.trabalhador.pastas),
      modo: um(t.modo, ['analisar', 'editar'], atual.trabalhador.modo),
    },
    plugins: lista(m.plugins, atual.plugins).filter((p) => /^[a-z0-9-]{1,40}$/.test(p)),
    conectores: lerListaDeConectores(m.conectores, atual.conectores),
  };
}
