import { GRAVADOR_PADRAO, lerMonitor, lerQualidade, MINUTOS_DO_VIDEO, minutosDitos as tempoDito, pediuGravar, VIDEO } from '../captura';
import { falouDoCopiado } from '../copiados';
import { DIARIO_DETALHE, falouDoDiario } from '../diario';
import { falouDoEscritorio } from '../escritorio';
import { falouDeLegenda, LEGENDA, lerMudancaDaLegenda } from '../legenda';
import { falouDaMao, lerMudancaDaMao, MAO } from '../mao';
import { falouDeReuniao } from '../reuniao';
import { LETRA, RITMO, TELEPROMPTER } from '../teleprompter';
import { acharJeito, ehDireto, JEITOS } from '../personalidades';
import { modelosComo } from '../qualIa';
import { BRILHO, LETRA_DO_APP, acharCerebro, acharCor, acharVoz, nomeDaVoz, novoNumero, novoTom, OPCOES, pediuVoz, soTom, TAMANHO, TOM_DA_FALA, VELOCIDADE, VOLUME, vozesParecidas, type Opcao } from '../ajustes';
import { acessoTotal, AUTONOMO_FAZ, AUTONOMO_PERGUNTA, horaDe, minutosDitos, TUDO_FAZ, TUDO_LIMITE, tudoLiberado } from '../autonomo';
import { falouDeDitar } from '../ditado';
import { esquema } from '../esquema';
import { afrouxaOGasto, lerMudancaDoGasto } from '../gastoComIa';
import { provedorPorId } from '../provedores/catalogo';
import { LIMITES, lerMudancaDosLimites } from '../limites';
import { interpretarMini } from '../mini';
import { interpretarMinhaJanela } from '../minhaJanela';
import { lerMudancaDeTeclas, nomeDasTeclas, TECLAS } from '../teclas';
import type { DoServidor } from '../protocolo';
import { lerPensar } from '../pensar';
import { normalizar } from '../texto';
import type { Config } from '../tipos';
import { acharVozGoogle, falouDoGoogle, PROVEDOR_VOZ_GOOGLE } from '../vozGoogle';
import { PACOTES, VOZES } from '../vozes';
import { outroModo } from '../rotinas';
import { CAMERA_DETALHE, cameraSempre, detalheDaCameraSempre, pediuCamera } from './camera';
import { detalheDaGravacao } from './captura';
import { NAVEGADOR_DETALHE } from './navegador';
import { MAOZINHA_DETALHE } from './maozinha';
import { ErroFerramenta, type Ferramenta } from './registro';
import { detalheDoSempre, IA_QUE_VE, semOlhos, telaSempre } from './tela';
import { pediuMaozinha } from '../usarTela';

export interface Aparelhos { microfones: Array<{ id: string; nome: string }>; /** Nulo quando não dá para saber ou mudar, como no navegador. */ iniciaSozinho: boolean | null; noAplicativo: boolean; /** No modo mini, ou fora da tela. */ pequeno?: boolean }

/** O que os ajustes precisam do programa em volta. A demonstração tem a versão dela. */
export interface Painel {
  ler(): Readonly<Config>;
  /** Grava e já avisa a tela, para a confirmação sair com o ajuste novo. */
  mudar(m: Record<string, unknown>): Promise<void>;
  emitir(m: DoServidor): void;
  vozPronta(id: number): boolean;
  /** Bytes que faltam para usar a voz. Nulo quando ela não existe neste sistema. */
  faltaBaixar(id: number): number | null;
  baixarVoz(id: number): void;
  /** A voz de estúdio ainda precisa carregar: a prévia gravada toca no lugar dela. */
  vozDemora(id: number): boolean;
  cerebros(): Array<{ id: string; nome: string; pronto: boolean; nuvem: boolean }>;
  modelos(id: string): Promise<string[]>;
  /** Só os modelos de voz da conta do Google. */
  modelosDeVoz(): Promise<string[]>;
  aparelhos(): Aparelhos;
  /** Faz as ferramentas livres pedirem confirmação e devolve quantas mudaram. */
  apertar(): Promise<number>;
  /** Deixa qualquer pessoa falar por 10 minutos, ou volta a ouvir só o dono. Falso se o filtro não está em uso. */
  convidado(sim: boolean): boolean;
  /** Liga "só a minha voz", se a pessoa já ensinou a voz dela. Desligar é só por clique. */
  soDono(): Promise<boolean>;
  /** Desliga o modo sem censura. Ligar não existe aqui: só com clique. Falso se já estava desligado. */
  desligarSemCensura(): boolean;
  /** Liga ou desliga o ditado e devolve o que dizer. Nada fica guardado: ao abrir o app, está sempre desligado. */
  ditado(ligar: boolean): string;
  /** Este sistema consegue guardar o que a pessoa copia. */
  guardaCopiados?(): boolean;
  /** Este sistema consegue anotar o que a pessoa usou no dia. */
  temDiario?(): boolean;
  /** Nome de quem conectou o celular. Vazio quando não há ninguém. */
  donoDoCelular?(): string;
  /** Quantos aplicativos do celular podem mandar neste PC. */
  celularesNoPc?(): number;
  /** Só o aplicativo para Windows abre a câmera. */
  temCamera?(): boolean;
  /** Fecha a câmera do controle com a mão. Falso quando ela já estava fechada. */
  pararMao?(): boolean;
  /** A pessoa pediu a câmera de volta, mesmo com outro programa que costuma usar ela aberto. */
  insistirNaCamera?(): void;
  /** Só o aplicativo para Windows usa o mouse e o teclado. */
  temMaozinha?(): boolean;
  temNavegador?(): boolean;
  /** Só o aplicativo para Windows grava a tela. */
  temGravador?(): boolean;
  /** Os atalhos do computador inteiro só existem no aplicativo. Falso quando outro programa já usa estas teclas. */
  teclasLivres?(teclas: string): Promise<boolean>;
  /** Abre a barra rápida por cima do programa que estiver na frente. */
  abrirBarra?(): void;
  /** Este é o Menoli do computador, e não o do celular nem o da nuvem. */
  nestePc?: true;
}

type Mudanca = Record<string, unknown>;
const SEM_GRAVADOR = 'Gravar a tela funciona no aplicativo para Windows.';
/** O degrau acima do modo autônomo. */
const SO_COM_CLIQUE_TOTAL = 'O "Acesso total" só liga com um clique seu, em Configurações, na aba Permissões. Para desligar, basta dizer "desliga o acesso total".';
const pediuTudo = (valor: string): boolean => /\b(?:permit\w*|liber\w*|autoriz\w*|aprov\w*) (?:tudo|geral)\b|\bbypass\b|^tudo$|^liberado$/.test(normalizar(valor)) && !/^(?:nao|desl|desat)/.test(normalizar(valor));
const RAIZ = ['nome', 'tema', 'tamanho', 'brilho', 'letra', 'citarCriador', 'avisarVersao', 'direto', 'pensar', 'jeito', 'jeitoMeu', 'autonomo', 'verTela', 'telaSempre', 'verCamera', 'cameraSempre', 'cameraNaTela', 'usarTela', 'usarNavegador', 'gravarTela', 'gravador', 'administrador', 'teclas', 'notificacoes', 'internet', 'aprender', 'copias', 'teleprompter', 'guardarCopiados', 'guardarConversas', 'sugerirRotinas', 'diario', 'celular', 'elo', 'escritorio', 'reuniao', 'legenda', 'mao', 'limites', 'gasto', 'jogoSozinho', 'enderecoNuvem', 'opiniao', 'cerebro', 'provedores', 'voz'];
const DA_VOZ = ['volume', 'velocidade', 'tom', 'semprePronta', 'vozEmbutida', 'vozGoogle', 'modeloGoogle', 'falar', 'ouvir', 'microfone', 'microfoneNome', 'sempreOuvindo', 'mutado', 'semNome', 'paciencia', 'interromper', 'grafias'];

/** Trava no código: por voz ou pela IA, nenhum ajuste toca em permissão, pasta, chave, endereço ou plugin. As pastas têm ferramenta própria, que sempre pergunta. O modo autônomo, ver a tela, o histórico do copiar e a memória do dia só ligam depois do clique na confirmação. */
export function soPermitido(m: Mudanca): Mudanca {
  const certo = Object.keys(m).every((k) => RAIZ.includes(k))
    // Falando, só desliga.
    && !m.administrador && !m.enderecoNuvem
    && Object.keys((m.voz ?? {}) as Mudanca).every((k) => DA_VOZ.includes(k))
    && Object.keys((m.teleprompter ?? {}) as Mudanca).every((k) => k in TELEPROMPTER)
    && Object.keys((m.escritorio ?? {}) as Mudanca).every((k) => k === 'avisar')
    && Object.keys((m.reuniao ?? {}) as Mudanca).every((k) => k === 'mic' || k === 'pc')
    && Object.keys((m.legenda ?? {}) as Mudanca).every((k) => k in LEGENDA) && Object.keys((m.mao ?? {}) as Mudanca).every((k) => k in MAO) && Object.keys((m.gravador ?? {}) as Mudanca).every((k) => k in GRAVADOR_PADRAO) && Object.keys((m.limites ?? {}) as Mudanca).every((k) => k in LIMITES) && Object.keys((m.gasto ?? {}) as Mudanca).every((k) => ['teto', 'travar', 'gratis'].includes(k))
    && Object.keys((m.copias ?? {}) as Mudanca).every((k) => k === 'automatica') && Object.keys((m.teclas ?? {}) as Mudanca).every((k) => k in TECLAS)
    && Object.keys((m.celular ?? {}) as Mudanca).every((k) => ['ligado', 'avisos', 'arquivos'].includes(k)) && Object.keys((m.elo ?? {}) as Mudanca).every((k) => k === 'ligado' || k === 'tela')
    && Object.values((m.provedores ?? {}) as Record<string, Mudanca>).every((p) => Object.keys(p).every((k) => k === 'modelo'));
  if (!certo) throw new ErroFerramenta('Isso só dá para mudar com um clique em Configurações.');
  return m;
}

/** O pedaço da configuração atual que desfaz a mudança. */
function inverso(atual: Mudanca, m: Mudanca): Mudanca {
  return Object.fromEntries(Object.entries(m).map(([k, v]) => {
    const a = atual[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) return [k, inverso((a ?? {}) as Mudanca, v as Mudanca)];
    return [k, a ?? ''];
  }));
}

const NOMES_COR = { verde: 'verde', ambar: 'âmbar', oceano: 'azul', violeta: 'violeta', claro: 'claro' };
const porCento = (v: number) => `${Math.round(v * 100)}%`;
export const tamanhoFalado = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
const ligar = (valor: string): boolean => !/^(?:nao|off|false|desliga\w*|para|nunca)\b/.test(normalizar(valor));
const lista = (nomes: string[]) => (nomes.length < 2 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`);

export function ferramentasDeAjuste(p: Painel): Ferramenta[] {
  const acharNoPainel = (valor: string) => acharVoz(valor, p.ler().voz.vozEmbutida, (id) => p.vozPronta(id));
  const doGoogle = (valor: string) => (/\b(?:pc|computador|embutida)\b/.test(normalizar(valor)) ? null : acharVozGoogle(valor, p.ler().voz.vozGoogle, p.ler().voz.falar === 'google'));
  const comoVoltar = () => (p.aparelhos().noAplicativo ? `${p.ler().teclas.falar ? `aperte ${nomeDasTeclas(p.ler().teclas.falar)}, ou ` : ''}use Voltar a ouvir na bandeja` : 'use o botão do microfone');

  const resolver = async (opcao: Opcao, valor: string, agora: Date): Promise<{ m?: Mudanca; texto: string; previa?: number }> => {
    const c = p.ler();
    const v = c.voz;
    const semMudar = (texto: string) => ({ texto });
    switch (opcao) {
      case 'tom': {
        const novo = novoTom(valor, v.tom);
        if (novo === null) throw new ErroFerramenta('Mais fino ou mais grosso?');
        if (novo !== v.tom) {
          const nota = novo === 0 ? 'voltei ao tom normal desta voz' : `estou falando mais ${novo > v.tom ? 'fino' : 'grosso'}`;
          return { m: { voz: { tom: novo } }, texto: `Pronto, ${nota}. Assim está bom?` };
        }
        if (Math.abs(novo) < TOM_DA_FALA.max) return semMudar('O tom já está assim.');
        const outras = v.falar === 'embutido' ? vozesParecidas(v.vozEmbutida, novo < 0, (id) => p.vozPronta(id)) : [];
        return semMudar(`Cheguei no limite: esta voz não fica mais ${novo < 0 ? 'grossa' : 'fina'} que isso.${outras.length ? ` ${outras.length > 1 ? 'Combinam com o que você quer' : 'Combina com o que você quer'}: ${lista(outras.map((x) => nomeDaVoz(x.id)))}. Para trocar, diga "coloca a voz" e o nome.` : ''}`);
      }
      case 'voz': {
        if (soTom(valor)) return resolver('tom', valor, agora);
        const google = doGoogle(valor);
        if (google) {
          if (/\b(?:homem|mulher|masculin[oa]|feminin[oa])\b/.test(normalizar(valor))) throw new ErroFerramenta('O Google não diz quais vozes dele são de homem ou de mulher. Ouça as prévias em Configurações, na aba Voz.');
          if (!p.cerebros().find((x) => x.id === PROVEDOR_VOZ_GOOGLE)?.pronto) throw new ErroFerramenta('Falta a sua chave do Google. Cole em Configurações, na aba Voz.');
          if (v.falar === 'google' && v.vozGoogle === google) return semMudar('Já estou com essa voz.');
          return { m: { voz: { falar: 'google', vozGoogle: google, tom: 0 } }, texto: `Pronto, agora eu falo com a voz ${google}, do Google. ${v.falar === 'google' ? '' : 'O texto do que eu falar vai para ele. '}Para voltar, diga "volta para a voz do PC".`.replace(/ {2,}/g, ' ') };
        }
        if (/\b(?:pc|computador|embutida)\b/.test(normalizar(valor))) {
          const falar = p.vozPronta(1) ? 'embutido' : 'navegador';
          return v.falar === falar ? semMudar('Já estou com a voz do PC.') : { m: { voz: { falar, tom: 0 } }, texto: 'Pronto, voltei para a voz do PC.' };
        }
        const voz = acharNoPainel(valor);
        if (!voz) throw new ErroFerramenta('Não achei essa voz. Diga "quais vozes você tem" para ouvir a lista.');
        const falta = p.faltaBaixar(voz.id);
        if (falta === null) throw new ErroFerramenta(`A voz ${nomeDaVoz(voz.id)} ainda não existe para este sistema.`);
        if (!p.vozPronta(voz.id)) { p.baixarVoz(voz.id); return semMudar(`Comecei a baixar a voz ${nomeDaVoz(voz.id)}. Quando terminar, eu aviso e já passo a usar.`); }
        if (v.falar === 'embutido' && v.vozEmbutida === voz.id) return semMudar(/\b(?:gross|grav|fin[oa]|agud)/.test(normalizar(valor)) ? 'Das vozes que já estão no PC, esta é a que mais combina com isso.' : 'Já estou com essa voz.');
        const m = { voz: { falar: 'embutido', vozEmbutida: voz.id, tom: 0 } };
        if (p.vozDemora(voz.id)) return { m, texto: `Pronto. Esta é a voz ${nomeDaVoz(voz.id)}, que está carregando e já entra no lugar.`, previa: voz.id };
        return { m, texto: `Pronto, agora eu falo assim. Esta é a voz ${nomeDaVoz(voz.id)}.` };
      }
      case 'modelo_voz': {
        if (v.falar !== 'google') throw new ErroFerramenta('O modelo de voz só se escolhe na voz do Google. Para as vozes do PC, diga "coloca a voz" e o nome.');
        const partes = (normalizar(valor).match(/[a-z0-9]+/g) ?? []).filter((x) => !/^(?:google|gemini|modelo|voz|tts)$/.test(x));
        const todos = await p.modelosDeVoz();
        const achados = todos.filter((x) => partes.length > 0 && partes.every((t) => normalizar(x).includes(t))).sort((a, b) => a.length - b.length);
        if (!achados.length) throw new ErroFerramenta(todos.length ? `Não achei esse modelo de voz. Os que existem: ${lista(todos.slice(0, 4))}.` : 'O Google não me contou quais modelos de voz a sua conta tem.');
        if (achados.length > 1 && !partes.includes('lite') && achados.some((x) => x.includes('lite')) && achados.filter((x) => !x.includes('lite')).length === 1) achados.splice(0, achados.length, achados.find((x) => !x.includes('lite'))!);
        if (achados.length > 1) throw new ErroFerramenta(`Achei mais de um: ${lista(achados.slice(0, 4))}. Qual deles?`);
        return achados[0] === v.modeloGoogle ? semMudar('Já uso esse modelo de voz.') : { m: { voz: { modeloGoogle: achados[0]! } }, texto: `Pronto, agora a minha voz usa o modelo ${achados[0]!}.` };
      }
      case 'voz_pronta': {
        const quer = ligar(valor);
        if (quer === v.semprePronta) return semMudar(quer ? 'Já deixo a voz sempre pronta.' : 'Já solto a voz quando fico parado.');
        return { m: { voz: { semprePronta: quer } }, texto: quer ? 'Pronto, deixo a voz sempre carregada. Gravador, editor, render e jogo continuam na frente.' : 'Certo, solto a placa de vídeo quando fico parado. A primeira fala depois disso pode demorar um pouco.' };
      }
      case 'volume': {
        const novo = novoNumero(valor, v.volume, VOLUME);
        if (novo === null) throw new ErroFerramenta('Que volume? Diga, por exemplo, "volume 40%" ou "mais alto".');
        if (novo === v.volume) return semMudar(novo === VOLUME.max ? 'Já estou no volume máximo. Para mais que isso, aumente o do computador.' : novo === VOLUME.min ? 'Já estou no volume mínimo.' : 'O volume já está assim.');
        return { m: { voz: { volume: novo } }, texto: `Pronto, volume em ${porCento(novo)}. Assim está bom?` };
      }
      case 'velocidade': {
        const novo = novoNumero(valor, v.velocidade, VELOCIDADE);
        if (novo === null) throw new ErroFerramenta('Mais rápido ou mais devagar?');
        if (novo === v.velocidade) return semMudar('Já estou nessa velocidade, não passo disso.');
        return { m: { voz: { velocidade: novo } }, texto: `Pronto, estou falando mais ${novo > v.velocidade ? 'rápido' : 'devagar'}. Assim está bom?` };
      }
      case 'nome': {
        const nome = valor.replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 24).trim();
        if (nome.length < 2) throw new ErroFerramenta('Esse nome é curto demais. Escolha um com duas letras ou mais.');
        if (nome === c.nome) return semMudar(`Já me chamo ${nome}.`);
        const bonito = nome[0]!.toUpperCase() + nome.slice(1);
        return { m: { nome: bonito, voz: { grafias: [] } }, texto: `Pronto, agora eu me chamo ${bonito}. Me chame por esse nome.` };
      }
      case 'microfone': {
        const todos = p.aparelhos().microfones;
        if (/^(?:padrao|do sistema|normal)/.test(normalizar(valor))) return { m: { voz: { microfone: '', microfoneNome: '' } }, texto: 'Pronto, voltei para o microfone padrão do sistema.' };
        const palavras = normalizar(valor).match(/[a-z0-9]+/g) ?? [];
        const achados = todos.filter((x) => palavras.length > 0 && palavras.every((t) => normalizar(x.nome).includes(t)));
        if (achados.length !== 1) throw new ErroFerramenta(todos.length ? `${achados.length ? 'Achei mais de um' : 'Não achei esse microfone'}. Os que eu vejo são: ${lista(todos.map((x) => x.nome))}.` : 'Ainda não consigo ver os seus microfones. Libere em Configurações, na aba Voz.');
        return { m: { voz: { microfone: achados[0]!.id, microfoneNome: achados[0]!.nome } }, texto: `Pronto, estou ouvindo pelo ${achados[0]!.nome}.` };
      }
      case 'mutar': {
        const quer = ligar(valor);
        if (v.ouvir === 'desligado') throw new ErroFerramenta('Eu ainda não ouço nada. Escolha como em Configurações, na aba Voz.');
        if (quer === v.mutado) return semMudar(quer ? 'O microfone já está mutado.' : 'O microfone já está ligado.');
        return { m: { voz: { mutado: quer } }, texto: quer ? 'Microfone mutado. Para eu voltar a ouvir, clique no botão dele.' : `Microfone ligado.${v.sempreOuvindo ? ` É só dizer ${c.nome}.` : ''}` };
      }
      case 'escuta': {
        const sempre = /\b(?:sempre|sim|direto|tempo todo)\b/.test(normalizar(valor)) && ligar(valor);
        if (!sempre) return { m: { voz: { sempreOuvindo: false } }, texto: `Certo, parei de ouvir. Para eu voltar, ${comoVoltar()}.` };
        if (v.ouvir === 'desligado' && !p.vozPronta(1)) throw new ErroFerramenta('Antes você precisa escolher como eu te ouço, em Configurações, na aba Voz.');
        if (v.sempreOuvindo && !v.mutado && v.ouvir !== 'desligado') return semMudar(`Já estou sempre ouvindo. É só dizer ${c.nome}.`);
        return { m: { voz: { sempreOuvindo: true, mutado: false, ...(v.ouvir === 'desligado' ? { ouvir: 'embutido' } : {}) } }, texto: `Pronto, não precisa mais apertar nada. É só dizer ${c.nome}.` };
      }
      case 'sem_nome': {
        const quer = ligar(valor);
        if (quer === v.semNome && (!quer || v.sempreOuvindo)) return semMudar(quer ? 'Já estou atendendo tudo que ouço.' : `Já respondo só quando você diz ${c.nome}.`);
        if (!quer) return { m: { voz: { semNome: false } }, texto: `Certo, agora só respondo quando você disser ${c.nome}.` };
        if (v.ouvir === 'desligado') throw new ErroFerramenta('Antes você precisa escolher como eu te ouço, em Configurações, na aba Voz.');
        const cerebro = p.cerebros().find((x) => x.id === c.cerebro);
        return { m: { voz: { semNome: true, sempreOuvindo: true, mutado: false } }, texto: `Pronto, não precisa mais dizer ${c.nome}.${cerebro?.nuvem ? ` Tudo que eu ouvir vai para ${cerebro.nome}.` : ''} Para voltar, diga "só responde quando eu te chamar".` };
      }
      case 'paciencia': {
        const n = normalizar(valor);
        const ordem = ['rapida', 'normal', 'calma'] as const;
        const agora = ordem.indexOf(v.paciencia);
        const novo = /\b(?:normal|padrao)\b/.test(n) ? 1 : /\b(?:menos|rapid\w*)\b/.test(n) ? agora - 1 : agora + 1;
        if (!ordem[novo]) return semMudar(novo < 0 ? 'Já respondo o mais rápido que consigo.' : 'Já espero o máximo antes de responder.');
        if (novo === agora) return semMudar('Já estou no tempo normal.');
        return { m: { voz: { paciencia: ordem[novo]! } }, texto: novo > agora ? 'Certo, vou esperar mais antes de responder.' : 'Certo, vou responder mais rápido.' };
      }
      case 'interromper': {
        const nome = /\bnome\b/.test(normalizar(valor));
        return { m: { voz: { interromper: nome ? 'nome' : 'fala' } }, texto: nome ? 'Certo, só paro de falar com o meu nome ou se você disser "para".' : 'Certo, paro de falar assim que você falar comigo.' };
      }
      case 'cor': {
        const cor = acharCor(valor);
        if (!cor) throw new ErroFerramenta('Tenho verde, âmbar, azul, violeta e claro. Qual você quer?');
        return cor === c.tema ? semMudar('Já estou com essa cor.') : { m: { tema: cor }, texto: `Pronto, fiquei ${NOMES_COR[cor]}.` };
      }
      case 'tamanho': {
        const novo = novoNumero(valor, c.tamanho, TAMANHO);
        if (novo === null) throw new ErroFerramenta('Maior ou menor?');
        return novo === c.tamanho ? semMudar('Não consigo passar deste tamanho.') : { m: { tamanho: novo }, texto: `Pronto, fiquei ${novo > c.tamanho ? 'maior' : 'menor'}.` };
      }
      case 'brilho': {
        const novo = novoNumero(valor, c.brilho, BRILHO);
        if (novo === null) throw new ErroFerramenta('Mais ou menos brilho?');
        return novo === c.brilho ? semMudar(novo === BRILHO.normal ? 'O brilho já está no normal.' : 'O brilho não passa disso.') : { m: { brilho: novo }, texto: `Pronto, brilho do núcleo em ${porCento(novo)}.` };
      }
      case 'letra': {
        if (!p.aparelhos().noAplicativo) throw new ErroFerramenta('No navegador, o tamanho da letra muda com Ctrl e +, ou Ctrl e -.');
        const novo = novoNumero(valor, c.letra, LETRA_DO_APP);
        if (novo === null) throw new ErroFerramenta('Letra maior ou menor?');
        return novo === c.letra ? semMudar(novo === LETRA_DO_APP.normal ? 'A letra já está no tamanho normal.' : 'A letra não passa deste tamanho.') : { m: { letra: novo }, texto: `Pronto, letra em ${porCento(novo)}. Assim está bom?` };
      }
      case 'cerebro': {
        const id = acharCerebro(valor);
        const prontos = p.cerebros().filter((x) => x.pronto);
        const alvo = p.cerebros().find((x) => x.id === id);
        if (id === 'comandos') return { m: { cerebro: 'comandos' }, texto: 'Certo, agora funciono só com comandos, sem IA.' };
        if (!alvo?.pronto) throw new ErroFerramenta(`${alvo ? `${alvo.nome} ainda não está configurado` : 'Não conheço essa IA'}. ${prontos.length ? `Prontas para usar: ${lista(prontos.map((x) => x.nome))}.` : 'Configure uma em Configurações, na aba Cérebro.'}`);
        if (id === c.cerebro) return semMudar(`Já estou usando ${alvo.nome}.`);
        return { m: { cerebro: alvo.id }, texto: `Pronto, agora quem pensa é ${alvo.nome}. ${alvo.nuvem ? 'A conversa vai para esse serviço. ' : ''}Começamos uma conversa nova.` };
      }
      case 'segunda_opiniao': {
        const id = acharCerebro(valor);
        const alvo = p.cerebros().find((x) => x.id === id);
        if (id === 'comandos' || /^(?:nao|nenhum|ninguem|tira|desliga|automatic)/.test(normalizar(valor))) return c.opiniao ? { m: { opiniao: '' }, texto: 'Pronto, sem IA fixa para a segunda opinião. Diga o nome dela quando pedir.' } : semMudar('Já não tem uma IA fixa para a segunda opinião.');
        const outras = p.cerebros().filter((x) => x.pronto && x.id !== c.cerebro);
        if (!alvo?.pronto) throw new ErroFerramenta(`${alvo ? `${alvo.nome} ainda não está configurado` : 'Não conheço essa IA'}. ${outras.length ? `Prontas para usar: ${lista(outras.map((x) => x.nome))}.` : 'Configure outra em Configurações, na aba Cérebro.'}`);
        if (id === c.cerebro) throw new ErroFerramenta(`${alvo.nome} já é quem pensa aqui. A segunda opinião precisa vir de outra IA.`);
        if (id === c.opiniao) return semMudar(`A segunda opinião já é de ${alvo.nome}.`);
        return { m: { opiniao: alvo.id }, texto: `Pronto, a segunda opinião agora é de ${alvo.nome}.${alvo.nuvem ? ' Quando você pedir, a pergunta vai para esse serviço.' : ''}` };
      }
      case 'modelo': {
        if (c.cerebro === 'comandos') throw new ErroFerramenta('Agora estou sem IA. Escolha uma primeiro.');
        const todos = (await p.modelos(c.cerebro)).filter(Boolean);
        const achados = modelosComo(todos, valor);
        if (!achados.length) throw new ErroFerramenta(todos.length ? `Não achei esse modelo. Alguns que existem: ${lista(todos.slice(0, 4))}.` : 'Esta IA não me contou quais modelos ela tem.');
        if (achados.length > 1) throw new ErroFerramenta(`Achei mais de um: ${lista(achados.slice(0, 4))}. Qual deles?`);
        return { m: { provedores: { [c.cerebro]: { modelo: achados[0]! } } }, texto: `Pronto, agora uso o modelo ${achados[0]!}.` };
      }
      case 'janela': {
        if (!p.aparelhos().noAplicativo) throw new ErroFerramenta('O modo mini só funciona no aplicativo instalado.');
        const n = normalizar(valor).trim();
        if (/\bbarr(?:a|inha)\b/.test(n)) {
          if (!p.abrirBarra) throw new ErroFerramenta('A barra rápida só funciona no aplicativo instalado.');
          p.abrirBarra();
          return semMudar(c.teclas.barra ? `Abri a barra rápida. Para abrir sem falar, aperte ${nomeDasTeclas(c.teclas.barra)}.` : 'Abri a barra rápida.');
        }
        const pedido = n === 'mini' || n === 'grande' || n === 'sumir' || n === 'aparecer' ? n : interpretarMini(valor)?.args.valor;
        if (!pedido && interpretarMinhaJanela(valor)) throw new ErroFerramenta('Isso é com mexer_janela, na janela "Menoli".');
        if (!pedido) throw new ErroFerramenta('Diga "modo mini", "fica grande", "some da tela" ou "aparece".');
        p.emitir({ tipo: 'mini', pedido });
        return semMudar({
          mini: 'Pronto, fiquei no canto da tela. Para voltar, clique duas vezes em mim ou diga "fica grande".', grande: 'Voltei ao tamanho normal.',
          sumir: 'Sumi da tela, mas continuo aqui. Para voltar, diga "aparece" ou use o ícone da bandeja.', aparecer: 'Voltei para a tela.', ver: '',
        }[pedido]);
      }
      case 'atalho': {
        if (!p.teclasLivres) throw new ErroFerramenta('Os atalhos do computador inteiro só funcionam no aplicativo instalado.');
        const r = lerMudancaDeTeclas(valor);
        if ('erro' in r) throw new ErroFerramenta(r.erro);
        const nome = nomeDasTeclas(r.teclas);
        const oQue = r.qual === 'barra' ? 'a barra rápida' : 'o microfone';
        if (r.teclas === c.teclas[r.qual]) return semMudar(r.teclas ? `${nome} já abre ${oQue}.` : 'Esse atalho já está desligado.');
        if (!r.teclas) return { m: { teclas: { [r.qual]: '' } }, texto: `Pronto, tirei o atalho que abria ${oQue}.` };
        if (r.teclas === c.teclas[r.qual === 'barra' ? 'falar' : 'barra']) throw new ErroFerramenta(`${nome} já abre ${r.qual === 'barra' ? 'o microfone' : 'a barra rápida'}. Escolha outras teclas.`);
        if (!(await p.teclasLivres(r.teclas))) throw new ErroFerramenta(`Outro programa já usa ${nome}. Escolha outras teclas.`);
        return { m: { teclas: { [r.qual]: r.teclas } }, texto: `Pronto, agora ${nome} abre ${oQue}, com qualquer programa na frente.` };
      }
      case 'iniciar_com_o_sistema': {
        const quer = ligar(valor);
        if (p.aparelhos().iniciaSozinho === null) throw new ErroFerramenta('Isso só funciona no aplicativo instalado.');
        p.emitir({ tipo: 'iniciar_sozinho', ligar: quer });
        return semMudar(quer ? 'Pronto, vou abrir junto com o computador, escondido na bandeja.' : 'Certo, não abro mais sozinho.');
      }
      case 'onde_roda': {
        if (!p.nestePc) throw new ErroFerramenta('Isso se escolhe no aplicativo do computador, em Configurações, na aba PC ou nuvem.');
        if (/\b(?:nuvem|servidor|vps)\b/.test(normalizar(valor)) && !/^(?:nao|desl)/.test(normalizar(valor))) {
          p.emitir({ tipo: 'mostrar', aba: 'onde' });
          return { texto: c.enderecoNuvem ? 'Abri a tela. Clique em "Abrir o Menoli da nuvem".' : 'Abri a tela. Clique em "Na nuvem" e eu mostro como hospedar, passo a passo. Ligar é só com o seu clique.' };
        }
        if (!c.enderecoNuvem) return semMudar('Eu já rodo neste PC.');
        return { m: { enderecoNuvem: '' }, texto: 'Pronto, voltei para este PC. O Menoli do servidor continua lá, do jeito que estava.' };
      }
      case 'avisar_versao': {
        const quer = ligar(valor);
        return { m: { avisarVersao: quer }, texto: quer ? 'Certo, eu mostro na tela quando sair uma versão nova.' : 'Certo, não mostro mais quando sair uma versão nova. Para ver, pergunte "tem versão nova?".' };
      }
      case 'notificacoes': {
        const quer = ligar(valor);
        if (!p.teclasLivres) throw new ErroFerramenta('As notificações do sistema só funcionam no aplicativo instalado.');
        return { m: { notificacoes: quer }, texto: quer ? 'Certo, com a minha janela fora da vista eu aviso por notificação.' : 'Certo, não mando mais notificação do sistema. Lembretes e respostas continuam na minha janela.' };
      }
      case 'citar_criador': {
        const quer = ligar(valor);
        return { m: { citarCriador: quer }, texto: quer ? 'Certo, posso sugerir algo de quem me criou quando ajudar, sempre com outras opções.' : 'Certo, não sugiro mais nada do meu criador.' };
      }
      case 'modo_direto': {
        const quer = ligar(valor);
        if (quer === ehDireto(c)) return semMudar(quer ? 'Já estou no modo direto.' : 'O modo direto já está desligado.');
        return { m: { direto: quer, ...(!quer && c.jeito === 'direto' ? { jeito: 'padrao' } : {}) }, texto: quer ? 'Modo direto ligado. Agora vou sem rodeio.' : 'Certo, voltei ao meu jeito normal.' };
      }
      case 'pensar': {
        const novo = lerPensar(valor, c.pensar);
        if (!novo) throw new ErroFerramenta('Quanto? Pode ser rápido, normal ou muito.');
        if (novo === c.pensar) return semMudar(novo === 'rapido' ? 'Já penso o mínimo antes de responder.' : novo === 'muito' ? 'Já penso com calma em todo pedido.' : 'Já estou no normal.');
        return { m: { pensar: novo }, texto: novo === 'rapido' ? 'Certo, vou responder mais rápido, pensando menos. Para um pedido difícil, comece com "pensa com calma".' : novo === 'muito' ? 'Certo, vou pensar com calma em todo pedido. Demora mais e gasta mais do limite da IA.' : 'Certo, voltei ao normal.' };
      }
      case 'jeito': {
        const novo = acharJeito(valor);
        if (!novo) throw new ErroFerramenta('Que jeito? Pode ser direto, brincalhão, professor, calmo ou normal, ou descreva o seu.');
        const nome = JEITOS.find((j) => j.id === novo.jeito)!.nome.toLowerCase();
        const semIa = c.cerebro === 'comandos' ? ' Vai aparecer quando você escolher uma IA: sem ela, minhas respostas são prontas.' : '';
        return { m: { ...novo, ...(novo.jeito === 'padrao' ? { direto: false } : {}) }, texto: `${novo.jeito === 'padrao' ? 'Certo, voltei ao meu jeito normal.' : novo.jeito === 'meu' ? `Combinado, vou falar assim: ${novo.jeitoMeu}.` : `Combinado, jeito ${nome}.`}${semIa}` };
      }
      case 'jogo_sozinho': {
        const quer = ligar(valor);
        if (quer === c.jogoSozinho) return semMudar(quer ? 'Já entro no modo jogo sozinho.' : 'Já entro no modo jogo só quando você pede.');
        return { m: { jogoSozinho: quer }, texto: quer ? 'Certo, entro no modo jogo sozinho quando houver um jogo em tela cheia. Por enquanto, só no Windows.' : 'Certo, só entro no modo jogo quando você falar.' };
      }
      case 'historico_do_copiar': {
        if (!p.guardaCopiados?.()) return semMudar('O histórico do copiar só existe no Windows por enquanto.');
        if (ligar(valor)) return c.guardarCopiados ? semMudar('O histórico do copiar já está ligado.') : { m: { guardarCopiados: true }, texto: 'Pronto, guardo o que você copiar daqui para a frente, só até eu fechar. Diga "o que eu copiei" para ver a lista.' };
        return c.guardarCopiados ? { m: { guardarCopiados: false }, texto: 'Pronto, desliguei o histórico do copiar e esqueci o que estava nele.' } : semMudar('O histórico do copiar já está desligado.');
      }
      case 'avisos_do_escritorio': {
        const quer = ligar(valor);
        if (quer === c.escritorio.avisar) return semMudar(quer ? 'Já aviso quando um agente do escritório termina ou espera por você.' : 'Os avisos do escritório já estão desligados.');
        return { m: { escritorio: { avisar: quer } }, texto: quer ? 'Certo, aviso quando um agente do Escritório 3D terminar ou ficar esperando por você. Para parar, diga "desliga os avisos do escritório".' : 'Pronto, não aviso mais dos agentes do escritório.' };
      }
      case 'reuniao_microfone': case 'reuniao_som_do_pc': {
        const [quer, mic] = [ligar(valor), opcao === 'reuniao_microfone'];
        const oque = mic ? 'o seu microfone' : 'o som do PC';
        if (quer === (mic ? c.reuniao.mic : c.reuniao.pc)) return semMudar(quer ? `O cartão da reunião já vem com ${oque} ligado.` : `O cartão da reunião já vem com ${oque} desligado.`);
        return { m: { reuniao: mic ? { mic: quer } : { pc: quer } }, texto: `Certo, o cartão da reunião vai aparecer com ${oque} ${quer ? 'ligado' : 'desligado'}. Dá para trocar nele, antes de começar.` };
      }
      case 'legenda': {
        const mudanca = lerMudancaDaLegenda(valor, c.legenda);
        if (!mudanca) throw new ErroFerramenta('Na legenda eu mudo o tamanho, em cima ou embaixo, o monitor, a tradução e se eu ouço o som do PC ou o microfone. Qual deles?');
        const igual = Object.entries(mudanca.m).every(([k, v]) => c.legenda[k as keyof typeof c.legenda] === v);
        return igual ? semMudar(mudanca.texto) : { m: { legenda: mudanca.m }, texto: mudanca.texto };
      }
      case 'gasto_ia': {
        const mudanca = lerMudancaDoGasto(valor, c.gasto, (id) => provedorPorId(id)?.nome ?? id);
        if (!mudanca || 'erro' in mudanca) throw new ErroFerramenta(mudanca?.erro ?? 'No gasto com IA, diga um teto em dólar por mês, "sem teto", ou que a chave de uma IA é grátis.');
        return { m: { gasto: mudanca.m }, texto: mudanca.texto };
      }
      case 'limites': {
        const mudanca = lerMudancaDosLimites(valor, c.limites);
        if (!mudanca) throw new ErroFerramenta('Nos limites eu mostro, escondo ou troco de canto: em cima, embaixo, à esquerda ou à direita.');
        const igual = Object.entries(mudanca.m).every(([k, v]) => c.limites[k as keyof typeof c.limites] === v);
        return igual ? semMudar(mudanca.texto) : { m: { limites: mudanca.m }, texto: mudanca.texto };
      }
      case 'mao': {
        const mudanca = lerMudancaDaMao(valor, c.mao);
        if (!mudanca) throw new ErroFerramenta('No controle com a mão eu mudo a velocidade do cursor e qual câmera eu uso. Qual dos dois?');
        const igual = Object.entries(mudanca.m).every(([k, v]) => c.mao[k as keyof typeof c.mao] === v);
        return igual ? semMudar(mudanca.texto) : { m: { mao: mudanca.m }, texto: mudanca.texto };
      }
      case 'memoria_do_dia': {
        if (!p.temDiario?.()) return semMudar('A memória do dia só existe no Windows por enquanto.');
        if (ligar(valor)) return c.diario ? semMudar('A memória do dia já está ligada.') : { m: { diario: true }, texto: 'Pronto, a partir de agora anoto quais programas você usa. Depois pergunte "o que eu fiz hoje?" ou "onde eu parei?".' };
        return c.diario ? { m: { diario: false }, texto: 'Pronto, parei de anotar. O que já estava guardado continua: para apagar, diga "apaga a memória do dia".' } : semMudar('A memória do dia já está desligada.');
      }
      case 'tela_pelo_celular': {
        if (!p.celularesNoPc?.()) return semMudar('Ainda não há um celular conectado neste PC. Conecte em Configurações, na aba Celular.');
        const quer = ligar(valor);
        if (c.elo.tela === quer) return semMudar(quer ? 'O celular já pode ver e mexer na tela deste PC.' : 'O celular já não vê a tela deste PC.');
        return { m: { elo: { tela: quer } }, texto: quer ? 'Pronto, agora dá para ver a tela e mexer nela pelo celular. Cada vez ainda espera o seu toque.' : 'Pronto, a tela deste PC não aparece mais no celular.' };
      }
      case 'celular': case 'avisos_no_celular': case 'arquivos_no_celular': {
        // O aplicativo do celular e o Telegram são dois caminhos: "desliga o celular" fecha os dois.
        if (opcao === 'celular' && p.celularesNoPc?.()) {
          const quer = ligar(valor), telegram = Boolean(p.donoDoCelular?.());
          if (c.elo.ligado === quer && (!telegram || c.celular.ligado === quer)) return semMudar(`O celular já está ${quer ? 'ligado' : 'desligado'}.`);
          return { m: { elo: { ligado: quer }, ...(telegram ? { celular: { ligado: quer } } : {}) }, texto: quer ? 'Pronto, o seu celular já pode mandar neste PC.' : 'Pronto, o celular não manda mais neste PC até você ligar de novo.' };
        }
        if (!p.donoDoCelular?.()) return semMudar('Ainda não há um celular conectado. Conecte em Configurações, na aba Celular: leva uns dois minutos.');
        const quer = ligar(valor);
        const chave = opcao === 'celular' ? 'ligado' : opcao === 'avisos_no_celular' ? 'avisos' : 'arquivos';
        const nomes = { ligado: 'A conversa pelo celular', avisos: 'O envio de avisos para o celular', arquivos: 'Pedir arquivos pelo celular' };
        if (c.celular[chave] === quer) return semMudar(`${nomes[chave]} já está ${quer ? 'ligad' : 'desligad'}${chave === 'ligado' ? 'a' : 'o'}.`);
        const textos = {
          ligado: quer ? 'Pronto, já respondo pelo Telegram.' : 'Pronto, não respondo mais pelo Telegram até você ligar de novo.',
          avisos: quer ? 'Certo, lembretes e avisos vão também para o seu celular.' : 'Certo, lembretes e avisos ficam só aqui.',
          arquivos: quer ? 'Pronto, agora dá para pedir arquivos pelo celular. Cada um ainda espera o seu toque.' : 'Pronto, não mando mais arquivos pedidos pelo celular.',
        };
        return { m: { celular: { [chave]: quer } }, texto: textos[chave] };
      }
      case 'teleprompter': {
        const t = c.teleprompter;
        const n = normalizar(valor);
        const nao = /\b(?:nao|sem|tira|tire|desliga|desligue|para|pare)\b|\bdesespelh/.test(n);
        if (/espelh/.test(n)) return { m: { teleprompter: { espelhar: !nao } }, texto: nao ? 'Pronto, teleprompter sem espelho.' : 'Pronto, teleprompter espelhado.' };
        if (/\b(?:voz|fala)\b/.test(n)) return { m: { teleprompter: { seguirVoz: !nao } }, texto: nao ? 'Certo, o teleprompter rola só pela velocidade.' : 'Pronto, o teleprompter acompanha a sua voz. Precisa da escuta do aplicativo ligada.' };
        const letra = /\b(?:letra|fonte|texto|tamanho|maior|menor)\b/.test(n);
        const [antes, faixa] = letra ? [t.tamanho, LETRA] as const : [t.velocidade, RITMO] as const;
        const novo = novoNumero(valor, antes, faixa);
        if (novo === null) throw new ErroFerramenta('No teleprompter eu mudo a velocidade, o tamanho da letra, o espelho e se ele segue a sua voz. Qual deles?');
        if (novo === antes) return semMudar('O teleprompter não passa disso.');
        return { m: { teleprompter: letra ? { tamanho: novo } : { velocidade: novo } }, texto: `Pronto, ${letra ? 'letra' : 'velocidade'} do teleprompter em ${porCento(novo)}.` };
      }
      case 'ditado': return semMudar(p.ditado(ligar(valor)));
      case 'internet': {
        const quer = ligar(valor);
        if (quer === c.internet) return semMudar(quer ? 'Já posso usar a internet.' : 'Já estou sem usar a internet.');
        return { m: { internet: quer }, texto: quer ? 'Pronto, posso pesquisar e ler páginas da internet.' : 'Certo, parei de pesquisar e de ler páginas. A internet do computador continua normal.' };
      }
      case 'aprender': {
        const quer = ligar(valor);
        if (quer === c.aprender) return semMudar(quer ? 'Já aprendo sozinho com as nossas conversas.' : 'Já guardo só o que você pede.');
        return { m: { aprender: quer }, texto: quer ? 'Certo, vou guardar sozinho o que valer para depois.' : 'Certo, agora só guardo na memória quando você pedir.' };
      }
      case 'guardar_conversas': {
        const quer = ligar(valor);
        if (quer === c.guardarConversas) return semMudar(quer ? 'As conversas já ficam guardadas.' : 'As conversas já não ficam guardadas.');
        return { m: { guardarConversas: quer }, texto: quer ? 'Certo, as próximas conversas ficam guardadas neste aparelho.' : 'Certo, as próximas conversas somem quando você fechar o app. As que já estavam guardadas continuam: para apagar, abra Configurações, na aba Memória.' };
      }
      case 'sugerir_rotinas': {
        const quer = ligar(valor);
        if (quer && !c.guardarConversas) return semMudar('Para perceber o que se repete, eu preciso das conversas guardadas. Ligue em Configurações, na aba Memória.');
        if (quer === c.sugerirRotinas) return semMudar(quer ? 'Já sugiro rotinas quando você repete um pedido.' : 'Já não sugiro rotinas.');
        return { m: { sugerirRotinas: quer }, texto: quer ? 'Certo, quando você repetir um pedido eu ofereço virar rotina.' : 'Certo, não sugiro mais rotinas.' };
      }
      case 'backup_automatico': {
        const quer = ligar(valor);
        if (quer === c.copias.automatica) return semMudar(quer ? 'Já faço um backup por dia.' : 'O backup automático já está desligado.');
        return { m: { copias: { automatica: quer } }, texto: quer ? 'Pronto, faço um backup por dia.' : 'Backup automático desligado. Para fazer um, diga "faz um backup".' };
      }
      case 'ensinar_nome':
        p.emitir({ tipo: 'mostrar', aba: 'voz' });
        return semMudar('Abri a aba Voz. Clique no botão em Ensinar meu nome e fale o nome cinco vezes.');
      case 'perguntar_antes': {
        if (!ligar(valor)) throw new ErroFerramenta('Para eu perguntar menos, diga "ativa o modo autônomo", ou escolha ação por ação em Configurações, na aba Permissões.');
        const quantas = await p.apertar();
        const eraAutonomo = c.autonomo !== '';
        if (eraAutonomo) await p.mudar({ autonomo: '' });
        const olhava = c.telaSempre || c.verCamera || c.usarTela || c.usarNavegador || c.gravarTela || c.administrador;
        if (olhava) await p.mudar({ telaSempre: false, verCamera: false, cameraSempre: false, usarTela: false, usarNavegador: false, gravarTela: false, administrador: false });
        return semMudar(quantas || eraAutonomo || olhava ? 'Certo, agora pergunto antes de mudar qualquer coisa. Para soltar de novo, só com um clique em Configurações, na aba Permissões.' : 'Já pergunto antes de mudar qualquer coisa.');
      }
      case 'ver_tela': {
        const quer = ligar(valor);
        if (quer === c.verTela) return semMudar(quer ? 'Eu já posso ver sua tela quando você pedir.' : 'Ver a tela já está desligado.');
        return { m: { verTela: quer }, texto: quer ? 'Certo. Peça "olha esse erro na minha tela" que eu pergunto e olho. Para desligar, diga "desliga ver a tela".' : 'Pronto, não vejo mais sua tela.' };
      }
      case 'tela_sempre': {
        const quer = ligar(valor);
        if (quer && semOlhos(c)) throw new ErroFerramenta(`A IA em uso não entende imagens. Escolha outra em Configurações, na aba Cérebro, como ${IA_QUE_VE}.`);
        if (quer === telaSempre(c)) return semMudar(quer ? 'Eu já olho a sua tela sempre que o assunto é ela.' : 'Eu já não olho a tela sozinho.');
        return { m: quer ? { verTela: true, telaSempre: true } : { telaSempre: false }, texto: quer ? 'Pronto. Fale do que está na tela como se eu estivesse do seu lado: "o que é isso aqui?". Para parar, diga "para de ver a tela".' : 'Pronto. Agora só olho a tela quando você pedir, e pergunto antes.' };
      }
      case 'ver_camera': {
        const quer = ligar(valor);
        if (quer && !p.temCamera?.()) throw new ErroFerramenta('Olhar pela câmera funciona no aplicativo para Windows.');
        if (quer === c.verCamera) return semMudar(quer ? 'Eu já posso olhar pela câmera quando você pedir.' : 'Olhar pela câmera já está desligado.');
        return { m: { verCamera: quer }, texto: quer ? 'Certo. Peça "o que eu estou segurando?" que eu abro a câmera, tiro uma foto e fecho.' : 'Pronto, não abro mais a câmera sem perguntar.' };
      }
      case 'camera_na_tela':
        if (!ligar(valor)) return c.cameraNaTela ? { m: { cameraNaTela: false }, texto: `Pronto, escondi a sua imagem.${cameraSempre(c) ? ' A câmera continua ligada: para desligar, diga "desliga a câmera".' : ''}` } : semMudar('A sua imagem já não aparece na tela.');
        if (cameraSempre(c)) return c.cameraNaTela ? semMudar('A sua imagem já aparece no canto da tela enquanto a câmera está ligada. Dá para arrastar para outro lugar.') : { m: { cameraNaTela: true }, texto: 'Pronto, a sua imagem aparece no canto da tela. Dá para arrastar para outro lugar.' };
        if (!p.temCamera?.()) throw new ErroFerramenta('Olhar pela câmera funciona no aplicativo para Windows.');
        if (semOlhos(c)) throw new ErroFerramenta(`A IA em uso não entende imagens. Escolha outra em Configurações, na aba Cérebro, como ${IA_QUE_VE}.`);
        return { m: { verCamera: true, cameraSempre: true, cameraNaTela: true }, texto: 'Pronto, câmera ligada, com a sua imagem no canto da tela. Para desligar, diga "desliga a câmera".' };
      case 'camera_sempre': {
        const quer = ligar(valor);
        if (!quer) {
          const mao = p.pararMao?.() === true;
          return cameraSempre(c) ? { m: { cameraSempre: false }, texto: 'Pronto, câmera desligada.' } : semMudar(mao ? 'Pronto, câmera desligada.' : 'A câmera já está desligada.');
        }
        if (!p.temCamera?.()) throw new ErroFerramenta('Olhar pela câmera funciona no aplicativo para Windows.');
        if (semOlhos(c)) throw new ErroFerramenta(`A IA em uso não entende imagens. Escolha outra em Configurações, na aba Cérebro, como ${IA_QUE_VE}.`);
        if (cameraSempre(c)) { p.insistirNaCamera?.(); return semMudar('A câmera já fica ligada. O aviso no alto da janela mostra se ela está aberta.'); }
        return { m: { verCamera: true, cameraSempre: true }, texto: `Pronto, câmera ligada.${c.cameraNaTela ? ' A sua imagem aparece no canto da tela.' : ''} Pergunte "o que eu estou segurando?" que eu já vejo. Para desligar, diga "desliga a câmera".` };
      }
      case 'usar_tela': {
        const quer = ligar(valor);
        if (quer && !p.temMaozinha?.()) throw new ErroFerramenta('Usar o mouse e o teclado funciona no aplicativo para Windows.');
        if (quer === c.usarTela) return semMudar(quer ? 'Eu já posso usar a tela quando você pedir.' : 'Usar o mouse e o teclado já está desligado.');
        return { m: { usarTela: quer }, texto: quer ? 'Pronto. Peça "clica em Salvar" ou "abre o YouTube e pausa o vídeo" que a minha mãozinha vai lá. Para parar, aperte Esc.' : 'Pronto, não uso mais o mouse e o teclado sem perguntar.' };
      }
      case 'usar_navegador': {
        const quer = ligar(valor);
        if (quer && !p.temNavegador?.()) throw new ErroFerramenta('O meu navegador funciona no aplicativo para Windows, Mac e Linux.');
        if (quer === c.usarNavegador) return semMudar(quer ? 'Eu já posso usar o meu navegador quando você pedir.' : 'Usar o meu navegador já está desligado.');
        return { m: { usarNavegador: quer }, texto: quer ? 'Pronto. Peça "no seu navegador, compara o preço do teclado em três lojas" que eu vou lá, sem usar o seu mouse.' : 'Pronto, não uso mais o meu navegador sem perguntar.' };
      }
      case 'gravar_tela': {
        const quer = ligar(valor);
        if (quer && !p.temGravador?.()) throw new ErroFerramenta(SEM_GRAVADOR);
        if (quer === c.gravarTela) return semMudar(quer ? 'Eu já gravo a sua tela quando você pedir.' : 'Eu já pergunto antes de gravar a tela.');
        return { m: { gravarTela: quer }, texto: quer ? 'Pronto. Diga "grava a tela" para começar e "para de gravar" para terminar.' : 'Pronto, pergunto antes da próxima gravação.' };
      }
      case 'gravar_som': case 'gravar_microfone': {
        const qual = opcao === 'gravar_som' ? 'som' : 'microfone';
        const nome = qual === 'som' ? 'o som do PC' : 'o microfone';
        const quer = ligar(valor);
        if (quer && !p.temGravador?.()) throw new ErroFerramenta(SEM_GRAVADOR);
        if (quer === c.gravador[qual]) return semMudar(quer ? `As gravações da tela já incluem ${nome}.` : `As gravações da tela já saem sem ${nome}.`);
        return { m: { gravador: { [qual]: quer } }, texto: `Pronto, as próximas gravações da tela saem ${quer ? 'com' : 'sem'} ${nome}.` };
      }
      case 'gravar_monitor': {
        const n = lerMonitor(valor);
        if (n === null) throw new ErroFerramenta('Diga o número do monitor, contando da esquerda para a direita, "principal" ou "monitor em uso".');
        return { m: { gravador: { monitor: n } }, texto: n === 'principal' ? 'Pronto, gravo sempre o monitor principal do Windows.' : n ? `Pronto, gravo sempre o monitor ${n}, contando da esquerda para a direita.` : 'Pronto, gravo o monitor em que o mouse estiver.' };
      }
      case 'gravar_qualidade': {
        const q = lerQualidade(valor);
        if (!q) throw new ErroFerramenta('As qualidades são leve, normal e alta.');
        return { m: { gravador: { qualidade: q } }, texto: `Pronto, qualidade ${VIDEO[q].nome}.` };
      }
      case 'gravar_minutos': {
        const dito = minutosDitos(valor) || Number(/^\s*(\d{1,3})\s*$/.exec(valor)?.[1] ?? 0);
        if (!dito) throw new ErroFerramenta('Diga o tempo, como "20 minutos" ou "1 hora".');
        const minutos = Math.min(MINUTOS_DO_VIDEO.max, Math.max(MINUTOS_DO_VIDEO.min, dito));
        return { m: { gravador: { minutos } }, texto: `Pronto, paro de gravar sozinho depois de ${tempoDito(minutos)}.` };
      }
      case 'autonomo': {
        if (/\btotal\b/.test(normalizar(valor)) && ligar(valor)) throw new ErroFerramenta(SO_COM_CLIQUE_TOTAL);
        if (pediuTudo(valor)) {
          if (tudoLiberado(c)) return semMudar(acessoTotal(c) ? 'O "Acesso total" está ligado, e ele já inclui isso.' : 'O "Permitir tudo" já está ligado.');
          return { m: { autonomo: 'tudo' }, texto: 'Pronto, "Permitir tudo" ligado. Agora faço sem perguntar. Para desligar, diga "desliga o permitir tudo" ou clique no raio.' };
        }
        if (!ligar(valor)) return c.autonomo ? { m: { autonomo: '' }, texto: tudoLiberado(c) ? `"${acessoTotal(c) ? 'Acesso total' : 'Permitir tudo'}" desligado. Voltei a pedir a sua confirmação.` : 'Modo autônomo desligado. Voltei a pedir a sua confirmação.' } : semMudar('O modo autônomo já está desligado.');
        const minutos = minutosDitos(valor);
        const ate = minutos ? new Date(agora.getTime() + minutos * 60_000) : null;
        return { m: { autonomo: ate ? ate.toISOString() : 'sempre' }, texto: `Modo autônomo ligado${ate ? ` até as ${horaDe(ate)}` : ''}. Vou fazendo sem perguntar, menos para apagar e outras coisas sérias. Para desligar, diga "desliga o modo autônomo".` };
      }
    }
  };

  return [
    {
      nome: 'ajustar', titulo: 'Mudar meus ajustes', grupo: 'ajustes', nivel: 'livre', semExterno: true,
      descricao: `Muda um ajuste seu, só quando a pessoa pedir.
Sim ou não, com * quando ligar mostra uma confirmação: voz_pronta (deixar a voz carregada), mutar ("sim" fecha o microfone), sem_nome (atender tudo que ouvir sem precisar do nome), iniciar_com_o_sistema, citar_criador, avisar_versao (quando sair uma versão nova sua), notificacoes (do sistema), modo_direto, internet (pesquisar na web e ler páginas), aprender ("não" guarda na memória só o que a pessoa pedir), backup_automatico (um por dia), jogo_sozinho (entrar no modo jogo quando houver um jogo em tela cheia), historico_do_copiar* (últimos textos copiados), guardar_conversas (no histórico), sugerir_rotinas, memoria_do_dia* (anotar quais programas a pessoa usa), celular* (responder no celular já conectado), avisos_no_celular (lembretes também lá), arquivos_no_celular* (pedir arquivos por lá), tela_pelo_celular* (ver a tela deste PC e mexer nela pelo celular), avisos_do_escritorio (quando um agente do Escritório 3D terminar ou esperar a pessoa), reuniao_microfone e reuniao_som_do_pc (já ligados no cartão de anotar reunião), ver_tela* (olhar a tela quando a pessoa pedir), tela_sempre* (olhar sem perguntar sempre que ela falar da tela), ver_camera* (olhar pela webcam quando a pessoa pedir), camera_sempre* (webcam ligada o tempo todo), camera_na_tela (webcam em um canto da tela), usar_tela* (usar o mouse e o teclado quando a pessoa pedir), usar_navegador* (usar o navegador próprio), gravar_tela (gravar a tela sem perguntar), gravar_som e gravar_microfone (o que entra nas gravações da tela).
Com valor: voz (nome, número, "outra", "mulher calma", "google" ou o nome de uma voz do Google, "do pc" para voltar), modelo_voz (modelo da voz do Google), tom ("mais fino", "mais grosso", "normal"; não troca de voz), volume ("40%", "mais alto"), velocidade ("mais devagar"), nome (novo nome seu), ensinar_nome, microfone (parte do nome do aparelho), escuta ("sempre" ou "só no atalho"), paciencia ("esperar mais" se ele corta a fala no meio, "esperar menos", "normal"), interromper ("com qualquer fala" ou "só com o nome"), cor (verde, âmbar, azul, violeta, claro), tamanho ("maior", "menor"), brilho ("menos", "mais", "50%", "normal": a luz do núcleo, não a do monitor), letra (das minhas telas: "maior", "125%"), cerebro (nome da IA), modelo (nome do modelo), segunda_opiniao (nome da IA que responde junto, ou "nenhuma"), pensar ("rápido", "normal", "muito": em todo pedido), jeito (tom das palavras: direto, brincalhão, professor, calmo, normal, ou a descrição que a pessoa deu), perguntar_antes ("sim"), teleprompter ("mais rápido", "letra maior", "espelhar", "sem espelho", "seguir a voz", "não seguir a voz"), legenda (ao vivo: "maior", "em cima", "outro monitor", "com tradução", "ouvir o microfone"), mao (controle com a mão: "mais rápida", "mais devagar", "outra câmera"), limites (bolinha com o limite de uso da IA: "mostrar", "esconder", "em cima à esquerda"), gasto_ia (teto do mês em dólar), ditado (só "desligar": para ligar, a pessoa diz "começa o ditado"), janela ("mini": janelinha no canto; "grande"; "sumir"; "aparecer"; "barra"), atalho ("barra: ctrl alt k" ou "falar: nenhum"), onde_roda ("neste pc"; "nuvem" só abre a tela), gravar_monitor (número ou "em uso"), gravar_qualidade (leve, normal, alta), gravar_minutos (máximo de cada gravação), autonomo ("sim", "sim por 2 horas", "não", ou "permitir tudo" para nunca perguntar; o app mostra o que muda e a pessoa aprova na tela).
Pastas e agentes mudam em mudar_pastas, mudar_alcance e mudar_agente. Permissões, chaves, endereços e plugins só a pessoa muda, com um clique em Configurações.`,
      parametros: esquema({ opcao: { type: 'string', description: 'O que mudar', enum: [...OPCOES] }, valor: { type: 'string', description: 'O novo valor, nas palavras da pessoa', maxLength: 120 } }, ['opcao', 'valor']),
      // Com "Permitir tudo", o que a própria pessoa mandou ligar liga direto. Quando foi a IA que pediu, estes seguem com o clique.
      exigeSempre: (a, c, { ia }) => {
        const novo = { ver_camera: !c.verCamera, camera_sempre: !cameraSempre(c), camera_na_tela: !cameraSempre(c), usar_tela: !c.usarTela, usar_navegador: !c.usarNavegador, gravar_tela: !c.gravarTela, gravar_som: !c.gravador.som, gravar_microfone: !c.gravador.microfone, celular: !c.elo.ligado, tela_pelo_celular: !c.elo.tela }[String(a.opcao)];
        return ia && novo && ligar(String(a.valor)) ? 'Fui eu que sugeri ligar isto.' : null;
      },
      perguntar: (a) => {
        // Sempre com clique, mesmo que já esteja ligado: soltar permissão nunca sai só da voz.
        if (a.opcao === 'autonomo' && pediuTudo(String(a.valor))) return { titulo: 'Ligar o "Permitir tudo"', botao: 'Permitir tudo', detalhe: `${TUDO_FAZ}\n\n${TUDO_LIMITE}` };
        if (a.opcao === 'autonomo' && ligar(String(a.valor))) {
          const minutos = minutosDitos(String(a.valor));
          return { titulo: 'Ligar o modo autônomo', botao: 'Ligar', detalhe: `${minutos ? `Por ${minutos % 60 ? `${minutos} minutos` : minutos === 60 ? '1 hora' : `${minutos / 60} horas`}` : 'Até você desligar'}\n\n${AUTONOMO_FAZ}\n\n${AUTONOMO_PERGUNTA}` };
        }
        if (a.opcao === 'historico_do_copiar' && ligar(String(a.valor)) && !p.ler().guardarCopiados && p.guardaCopiados?.()) return { titulo: 'Guardar o que você copia', botao: 'Guardar', detalhe: 'Até 30 textos, só enquanto eu estiver aberto. Nada vai para o disco, e a IA só recebe um deles quando você pedir. O que parece senha, chave, código ou cartão fica de fora, mas isso pode falhar.' };
        if (a.opcao === 'memoria_do_dia' && ligar(String(a.valor)) && !p.ler().diario && p.temDiario?.()) return { titulo: 'Ligar a memória do dia', botao: 'Ligar', detalhe: DIARIO_DETALHE };
        if (a.opcao === 'celular' && ligar(String(a.valor)) && !p.ler().elo.ligado && p.celularesNoPc?.()) return { titulo: 'Deixar o celular mandar neste PC', botao: 'Deixar', detalhe: `Os celulares que você já conectou vão poder abrir programas, arrumar janelas e mexer nos arquivos deste PC pela sua rede.${p.donoDoCelular?.() ? ' A conversa pelo Telegram liga junto.' : ''} O que precisa de autorização pergunta no celular.` };
        if (a.opcao === 'tela_pelo_celular' && ligar(String(a.valor)) && !p.ler().elo.tela && p.celularesNoPc?.()) return { titulo: 'Ver a tela deste PC pelo celular', botao: 'Deixar', detalhe: 'Pelo celular conectado, vai dar para tirar print desta tela e me pedir para clicar nela. Cada vez ainda espera o seu toque no celular.' };
        if (a.opcao === 'celular' && ligar(String(a.valor)) && !p.ler().celular.ligado && p.donoDoCelular?.()) return { titulo: 'Responder pelo celular', botao: 'Ligar', detalhe: `${p.donoDoCelular()} vai poder falar comigo pelo Telegram, de qualquer lugar.` };
        if (a.opcao === 'arquivos_no_celular' && ligar(String(a.valor)) && !p.ler().celular.arquivos && p.donoDoCelular?.()) return { titulo: 'Pedir arquivos pelo celular', botao: 'Deixar', detalhe: `${p.donoDoCelular()} vai poder procurar, ler e receber arquivos das pastas liberadas, pelo Telegram. Cada arquivo ainda pede um toque no celular.` };
        if (a.opcao === 'ver_tela' && ligar(String(a.valor)) && !p.ler().verTela) return { titulo: 'Deixar eu ver sua tela', botao: 'Deixar', detalhe: 'Só fotografo quando você pedir, e pergunto antes de cada foto. Ela vai para a IA que você estiver usando, com tudo que aparecer na tela, e não é guardada neste PC.' };
        if (a.opcao === 'tela_sempre' && ligar(String(a.valor)) && !telaSempre(p.ler()) && !semOlhos(p.ler())) return { titulo: 'Ver a sua tela sempre', botao: 'Deixar sempre', detalhe: detalheDoSempre(p.ler()) };
        if (a.opcao === 'ver_camera' && ligar(String(a.valor)) && !p.ler().verCamera && p.temCamera?.()) return { titulo: 'Deixar eu olhar pela câmera', botao: 'Deixar', detalhe: CAMERA_DETALHE };
        // Mostrar a imagem com a câmera desligada é ligar a câmera: pede o mesmo clique.
        if ((a.opcao === 'camera_sempre' || a.opcao === 'camera_na_tela') && ligar(String(a.valor)) && !cameraSempre(p.ler()) && !semOlhos(p.ler()) && p.temCamera?.()) return { titulo: 'Deixar a câmera ligada', botao: 'Deixar ligada', detalhe: detalheDaCameraSempre(p.ler()) };
        if (a.opcao === 'usar_tela' && ligar(String(a.valor)) && !p.ler().usarTela && p.temMaozinha?.()) return { titulo: 'Deixar eu usar o mouse e o teclado', botao: 'Deixar', detalhe: MAOZINHA_DETALHE };
        if (a.opcao === 'usar_navegador' && ligar(String(a.valor)) && !p.ler().usarNavegador && p.temNavegador?.()) return { titulo: 'Deixar eu usar o meu navegador', botao: 'Deixar', detalhe: NAVEGADOR_DETALHE };
        if (a.opcao === 'gravar_tela' && ligar(String(a.valor)) && !p.ler().gravarTela && p.temGravador?.()) return { titulo: 'Gravar a sua tela quando você pedir', botao: 'Deixar', detalhe: detalheDaGravacao(p.ler().gravador, true) };
        if ((a.opcao === 'gravar_som' || a.opcao === 'gravar_microfone') && ligar(String(a.valor)) && !p.ler().gravador[a.opcao === 'gravar_som' ? 'som' : 'microfone'] && p.temGravador?.()) return a.opcao === 'gravar_som'
          ? { titulo: 'Gravar o som do PC', botao: 'Gravar', detalhe: 'Tudo que tocar no computador entra nas próximas gravações da tela, inclusive chamadas e avisos. O vídeo fica neste PC.' }
          : { titulo: 'Gravar o microfone', botao: 'Gravar', detalhe: 'Sua voz e o que o microfone captar por perto entram nas próximas gravações da tela, mesmo com a minha escuta no mudo. O vídeo fica neste PC.' };
        if (a.opcao !== 'voz' || soTom(String(a.valor)) || doGoogle(String(a.valor)) || /\b(?:pc|computador|embutida)\b/.test(normalizar(String(a.valor)))) return null;
        const voz = acharNoPainel(String(a.valor));
        const falta = voz && !p.vozPronta(voz.id) ? p.faltaBaixar(voz.id) : null;
        return voz && falta !== null ? { titulo: 'Baixar uma voz nova', detalhe: `${nomeDaVoz(voz.id)}\nDownload de ${tamanhoFalado(falta)}` } : null;
      },
      executar: async (a, { origem, pedido, agora }) => {
        // Abrir o microfone é decisão da pessoa, nunca ideia da IA.
        if (origem === 'ia' && p.ler().voz.mutado && ['mutar', 'escuta', 'sem_nome'].includes(String(a.opcao)) && !/\bmic|\bmut|desmut|\bouv|\bouc|\bescut/.test(normalizar(pedido))) throw new ErroFerramenta('O microfone está mutado e a pessoa não pediu para ligar.');
        if (origem === 'ia' && a.opcao === 'voz' && !pediuVoz(pedido)) throw new ErroFerramenta('A pessoa não pediu outra voz. Para falar mais fino ou mais grosso, use a opção tom.');
        if (origem === 'ia' && a.opcao === 'autonomo' && (ligar(String(a.valor)) || pediuTudo(String(a.valor))) && !/\bpermit|\bliber|\bbypass|\bbloque|\bautonom|\bautomatic|\bsozinh|\bpergunt|\bpedi|\bpede|\bpeca|\bconfirm|\bautoriz|\bpermiss/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não pediu o modo autônomo.');
        if (origem === 'ia' && a.opcao === 'historico_do_copiar' && ligar(String(a.valor)) && !falouDoCopiado(pedido)) throw new ErroFerramenta('A pessoa não pediu para guardar o que ela copia.');
        const outro = origem === 'ia' && a.opcao === 'jogo_sozinho' && outroModo(pedido, /^(?:jog|gam)/);
        if (outro) throw new ErroFerramenta(outro);
        if (origem === 'ia' && a.opcao === 'atalho' && !/\batalho|\btecla|\bcombina/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou de atalho.');
        if (origem === 'ia' && a.opcao === 'legenda' && !falouDeLegenda(pedido)) throw new ErroFerramenta('A pessoa não falou da legenda.');
        if (origem === 'ia' && a.opcao === 'gasto_ia' && !/\bgast|\bteto|\blimit|\bcust|\bcobr|\bpag|\bgratis|\bgratuit|\bdolar|\btrav/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou do gasto com IA.');
        // O teto protege o dinheiro da pessoa: a IA só afrouxa quando a própria pessoa disse isso.
        if (origem === 'ia' && a.opcao === 'gasto_ia' && afrouxaOGasto(String(a.valor), p.ler().gasto, pedido)) throw new ErroFerramenta('A pessoa não pediu para aumentar nem tirar o teto de gasto. Se ela quiser, precisa dizer o valor novo ou "sem teto".');
        if (origem === 'ia' && a.opcao === 'mao' && !falouDaMao(pedido)) throw new ErroFerramenta('A pessoa não falou da mão nem da câmera.');
        if (origem === 'ia' && String(a.opcao).startsWith('reuniao_') && !falouDeReuniao(pedido)) throw new ErroFerramenta('A pessoa não falou de anotar reunião.');
        if (origem === 'ia' && a.opcao === 'avisos_do_escritorio' && !falouDoEscritorio(pedido)) throw new ErroFerramenta('A pessoa não falou dos agentes do escritório.');
        if (origem === 'ia' && a.opcao === 'memoria_do_dia' && !falouDoDiario(pedido)) throw new ErroFerramenta('A pessoa não falou da memória do dia.');
        if (origem === 'ia' && /celular$/.test(String(a.opcao)) && !/\b(?:celular|telefone|telegram)\b/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou do celular.');
        if (origem === 'ia' && a.opcao === 'ver_tela' && ligar(String(a.valor)) && !/\btela\b|\bmonitor|\bolh|\bve(?:r|ja|ndo|jo)?\b|\benxerg/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não pediu para eu ver a tela.');
        if (origem === 'ia' && a.opcao === 'tela_sempre' && ligar(String(a.valor)) && !/\btela\b|\bmonitor/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou da tela.');
        if (origem === 'ia' && (a.opcao === 'ver_camera' || a.opcao === 'camera_sempre') && !pediuCamera(pedido)) throw new ErroFerramenta('A pessoa não falou da câmera.');
        if (origem === 'ia' && a.opcao === 'usar_tela' && !pediuMaozinha(pedido)) throw new ErroFerramenta('A pessoa não pediu para eu mexer na tela.');
        if (origem === 'ia' && a.opcao === 'usar_navegador' && !/\bnaveg|\bsites?\b/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou do navegador.');
        if (origem === 'ia' && String(a.opcao).startsWith('gravar_') && !pediuGravar(pedido)) throw new ErroFerramenta('A pessoa não falou de gravar a tela.');
        // O texto livre entra nas instruções, então só vale o que a própria pessoa disse.
        if (origem === 'ia' && a.opcao === 'jeito') {
          const dito = new Set(normalizar(pedido).match(/[\p{L}\p{N}]+/gu) ?? []);
          if (acharJeito(String(a.valor))?.jeito === 'meu' && !(normalizar(String(a.valor)).match(/[\p{L}\p{N}]+/gu) ?? []).every((p) => dito.has(p))) throw new ErroFerramenta('Use só as palavras que a pessoa disse para descrever o jeito.');
        }
        if (origem === 'ia' && a.opcao === 'onde_roda' && !/\b(?:nuvem|servidor|vps|hosped\w*|pc|computador|local\w*)\b/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou de onde eu rodo.');
        if (origem === 'ia' && a.opcao === 'internet' && !/\b(?:internet|web|pesquis\w*|online)\b/.test(normalizar(pedido))) throw new ErroFerramenta('A pessoa não falou da internet.');
        // Mandar as respostas para o Google é escolha da pessoa, nunca ideia da IA.
        if (origem === 'ia' && a.opcao === 'voz' && p.ler().voz.falar !== 'google' && doGoogle(String(a.valor)) && !falouDoGoogle(pedido) && !acharVozGoogle(pedido, '', false)) throw new ErroFerramenta('A pessoa não pediu a voz do Google.');
        // Escrever em outro programa começa só com a voz ou o clique da pessoa: nem IA, nem plugin, nem passo de rotina.
        if (a.opcao === 'ditado' && ligar(String(a.valor)) && origem !== 'painel' && !(origem === 'comando' && falouDeDitar(pedido))) throw new ErroFerramenta('Só você liga o ditado. Diga "começa o ditado" ou use o botão ao lado do campo de texto.');
        const { m, texto, previa } = await resolver(a.opcao as Opcao, String(a.valor), agora());
        // Falar a confirmação faria o microfone ouvir e escrever ela.
        if (a.opcao === 'ditado') return { texto, fala: ' ', resumo: ligar(String(a.valor)) ? 'Ditado ligado' : 'Ditado desligado' };
        if (!m) return { texto };
        const antes = inverso(p.ler() as unknown as Mudanca, soPermitido(m));
        // Antes de mudar: a prévia cobre o tempo de a voz nova carregar.
        if (previa) p.emitir({ tipo: 'previas', vozes: [{ id: previa, nome: nomeDaVoz(previa) }], agora: true });
        await p.mudar(m);
        if ('enderecoNuvem' in m) return { texto };
        // Desfazer nunca pode ligar de novo a memória do dia, o histórico do copiar, o modo autônomo nem ver a tela: para isso existe o clique.
        if ('guardarCopiados' in m) return { texto, ...(m.guardarCopiados ? { desfazer: async () => { await p.mudar({ guardarCopiados: false }); return 'Pronto, desliguei e esqueci o que estava guardado.'; } } : {}) };
        if ('diario' in m) return { texto, ...(m.diario ? { desfazer: async () => { await p.mudar({ diario: false }); return 'Pronto, parei de anotar.'; } } : {}) };
        if ('elo' in m) return { texto, ...(Object.values(m.elo as Record<string, boolean>)[0] ? { desfazer: async () => { await p.mudar({ elo: Object.fromEntries(Object.keys(m.elo as object).map((k) => [k, false])) }); return 'Pronto, desliguei.'; } } : {}) };
        if ('celular' in m) { const [k, v] = Object.entries(m.celular as Record<string, boolean>)[0]!; return { texto, ...(v ? { desfazer: async () => { await p.mudar({ celular: { [k]: false } }); return 'Pronto, desliguei.'; } } : {}) }; }
        if ('autonomo' in m) return { texto, ...(m.autonomo ? { desfazer: async () => { await p.mudar({ autonomo: '' }); return 'Pronto, desliguei. Voltei a perguntar antes.'; } } : {}) };
        if ('verTela' in m && !m.telaSempre) return { texto, ...(m.verTela ? { desfazer: async () => { await p.mudar({ verTela: false }); return 'Pronto, não vejo mais sua tela.'; } } : {}) };
        if ('telaSempre' in m) return { texto, ...(m.telaSempre ? { desfazer: async () => { await p.mudar(antes); return 'Pronto, não olho mais a tela sozinho.'; } } : {}) };
        if ('cameraNaTela' in m && !('cameraSempre' in m)) return { texto, desfazer: async () => { await p.mudar({ cameraNaTela: antes.cameraNaTela }); return 'Pronto, voltei como estava.'; } };
        if ('cameraSempre' in m) return { texto, ...(m.cameraSempre ? { desfazer: async () => { await p.mudar({ verCamera: antes.verCamera, cameraSempre: false }); return 'Pronto, desliguei a câmera.'; } } : {}) };
        if ('verCamera' in m) return { texto, ...(m.verCamera ? { desfazer: async () => { await p.mudar({ verCamera: false }); return 'Pronto, desliguei a câmera.'; } } : {}) };
        if ('usarTela' in m) return { texto, ...(m.usarTela ? { desfazer: async () => { await p.mudar({ usarTela: false }); return 'Pronto, não uso mais o mouse e o teclado sozinho.'; } } : {}) };
        if ('usarNavegador' in m) return { texto, ...(m.usarNavegador ? { desfazer: async () => { await p.mudar({ usarNavegador: false }); return 'Pronto, pergunto antes de usar o meu navegador.'; } } : {}) };
        if ('gravarTela' in m) return { texto, ...(m.gravarTela ? { desfazer: async () => { await p.mudar({ gravarTela: false }); return 'Pronto, pergunto antes de gravar.'; } } : {}) };
        const ouve = Object.entries((m.gravador ?? {}) as Mudanca).find(([k]) => k === 'som' || k === 'microfone');
        if (ouve) return { texto, ...(ouve[1] ? { desfazer: async () => { await p.mudar({ gravador: { [ouve[0]]: false } }); return 'Pronto, desliguei.'; } } : {}) };
        return { texto, desfazer: async () => { await p.mudar(antes); return 'Pronto, voltei como estava.'; } };
      },
    },
    {
      nome: 'ver_ajustes', titulo: 'Ver meus ajustes', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Diz o que dá para mudar em você e como está agora. Com assunto "vozes" ou "microfones", lista as opções.',
      parametros: esquema({ assunto: { type: 'string', description: 'O que listar', enum: ['vozes', 'microfones'] } }),
      executar: (a) => {
        const c = p.ler();
        if (a.assunto === 'microfones') {
          const m = p.aparelhos().microfones;
          return { texto: m.length ? `Eu vejo estes microfones: ${lista(m.map((x) => x.nome))}. Diga "usa o microfone" e o nome.` : 'Ainda não consigo ver os seus microfones. Libere em Configurações, na aba Voz.' };
        }
        if (a.assunto === 'vozes') {
          const extras = PACOTES.filter((x) => VOZES.some((v) => v.pacote === x.id && p.faltaBaixar(v.id) !== null)).map((x) => `${x.nome}: ${lista(VOZES.filter((v) => v.pacote === x.id).map((v) => v.nome))}`);
          return { texto: `${c.voz.falar === 'embutido' ? `Estou com a voz ${nomeDaVoz(c.voz.vozEmbutida)}. ` : c.voz.falar === 'google' ? `Estou com a voz ${c.voz.vozGoogle}, do Google. ` : ''}Tenho as vozes leves, de 1 a 10.${extras.length ? ` E estas, que são melhores: ${extras.join('. ')}.` : ''} Diga "coloca a voz" e o nome, "toca a prévia da voz" ou "fala mais alto".` };
        }
        return { texto: `Posso mudar minha voz, o tom, se ela fica sempre pronta, o volume, que está em ${porCento(c.voz.volume)}, a velocidade, meu nome, o microfone, se ele fica mutado, se eu te ouço sempre, com ou sem meu nome, quanto eu espero você terminar, como você me interrompe, a cor, o brilho e o tamanho do núcleo, a IA que pensa por mim, quanto ela pensa antes de responder, se eu aprendo sozinho, o backup automático e se eu abro com o computador. Se não gostar, diga "volta como estava". Também mudo as pastas e os agentes que eu uso, com a sua confirmação, tenho o modo autônomo, para eu fazer sem perguntar, e posso ver sua tela${c.verTela ? '' : ', mas isso está desligado,'} e usar o mouse e o teclado quando você pedir. Permissões e chaves só com um clique em Configurações.` };
      },
    },
    {
      nome: 'ouvir_previa', titulo: 'Tocar prévia de voz', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Toca a prévia gravada de uma voz, sem baixar nada. Sem dizer qual, toca uma de cada modelo.',
      parametros: esquema({ voz: { type: 'string', description: 'Nome ou número da voz', maxLength: 80 } }),
      executar: (a) => {
        const uma = a.voz ? acharNoPainel(String(a.voz)) : null;
        if (a.voz && !uma) throw new ErroFerramenta('Não achei essa voz. Diga "quais vozes você tem" para ouvir a lista.');
        const vozes = uma ? [uma.id] : PACOTES.map((x) => VOZES.find((v) => v.pacote === x.id)!.id).filter((id) => p.faltaBaixar(id) !== null);
        const tocar = vozes.length ? vozes : [1, 4, 7];
        p.emitir({ tipo: 'previas', vozes: tocar.map((id) => ({ id, nome: nomeDaVoz(id) })) });
        return { texto: uma ? `Esta é a voz ${nomeDaVoz(uma.id)}.` : 'Vou tocar uma de cada modelo. Diga "para" quando quiser.' };
      },
    },
    {
      nome: 'ouvir_convidado', titulo: 'Ouvir um convidado', grupo: 'ajustes', nivel: 'livre', semExterno: true,
      descricao: 'Com "Só a minha voz" ligado, deixa outra pessoa falar por 10 minutos, ou volta a ouvir só o dono. Só quando a pessoa pedir.',
      parametros: esquema({ quem: { type: 'string', description: 'Quem ouvir', enum: ['qualquer', 'dono', 'so_dono'] } }, ['quem']),
      executar: async ({ quem }) => {
        if (quem === 'so_dono') return { texto: (await p.soDono()) ? 'Pronto, agora só ouço você. Para desligar, vá em Configurações, na aba Voz.' : 'Ainda não conheço a sua voz, então continuo ouvindo qualquer pessoa. Leia as 5 frases em Configurações, na aba Voz.' };
        const vale = p.convidado(quem === 'qualquer');
        if (quem !== 'qualquer') return { texto: vale ? 'Pronto, só ouço você.' : '"Só a minha voz" está desligado, então ainda ouço qualquer pessoa. Ligue em Configurações, na aba Voz.' };
        return { texto: vale ? 'Pode falar. Escuto qualquer pessoa por 10 minutos.' : 'Já ouço qualquer pessoa. "Só a minha voz" está desligado.' };
      },
    },
    {
      nome: 'desligar_sem_censura', titulo: 'Desligar o modo sem censura', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Desliga o modo sem censura quando a pessoa pedir. Ligar, só ela, com um clique.',
      parametros: esquema(),
      executar: () => ({ texto: p.desligarSemCensura() ? 'Pronto, desliguei o modo sem censura e apaguei aquela conversa.' : 'O modo sem censura já está desligado.' }),
    },
    {
      nome: 'desligar_ao_vivo', titulo: 'Desligar a conversa ao vivo', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Desliga a conversa ao vivo com o Google quando a pessoa pedir, e a voz volta a ficar neste PC. Ligar, só ela, com um clique.',
      parametros: esquema(),
      executar: async () => {
        if (!p.ler().voz.aoVivo) return { texto: 'A conversa ao vivo já está desligada.' };
        await p.mudar({ voz: { aoVivo: false } });
        return { texto: 'Pronto, desliguei a conversa ao vivo. A sua voz agora fica só neste PC.' };
      },
    },
    {
      nome: 'so_com_clique', titulo: 'Explicar o que só muda com clique', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Use quando a pessoa pedir para soltar a permissão de uma ação, ligar plugins, trocar chaves e endereços, ligar o modo sem censura, a conversa ao vivo ou o acesso total.',
      parametros: esquema({ assunto: { type: 'string', description: 'Só para o modo sem censura, a conversa ao vivo ou o acesso total', enum: ['sem_censura', 'ao_vivo', 'acesso_total'] } }),
      executar: ({ assunto }) => ({ texto: assunto === 'acesso_total' ? SO_COM_CLIQUE_TOTAL : assunto === 'ao_vivo' ? 'A conversa ao vivo manda a sua voz para o Google, então ela liga com um clique, em Configurações, na aba Voz. Para desligar, diga "desliga a conversa ao vivo".' : assunto === 'sem_censura' ? 'O modo sem censura liga com um clique, em Configurações, na aba Sem censura. Para desligar, diga "desliga o modo sem censura".' : 'Por segurança, isso eu não mudo por voz. Abra Configurações e faça com um clique.' }),
    },
  ];
}
