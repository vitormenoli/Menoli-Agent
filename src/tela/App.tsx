import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties } from 'react';
import { semMarcas } from '../../nucleo/conectores/recursos';
import { citar, enterManda, lerColagem, MAX_ANEXOS, MAX_ESCRITO, trechoCitado } from '../../nucleo/anexos';
import { Cena } from '../cena/Cena';
import { pedeSegundoPlano } from '../../nucleo/palco';
import { comecoParecido, ordemDeFala } from '../../nucleo/texto';
import type { Desenho } from '../../nucleo/tipos';
import { tempoDaMarca } from '../../nucleo/gravacao';
import { falarHora } from '../../nucleo/foco';
import { partes, temForma } from '../../nucleo/marcas';
import { daBolinha } from '../../nucleo/limites';
import { Voltar } from './Voltar';
import { Escolha } from './Escolha';
import { FALTOU_A_PERGUNTA, pedidoRapido, SEM_ANEXO } from '../../nucleo/rapida';
import { QuadroDaRapida } from './Rapida';
import { DiferencaNaTela, JanelaDeMudancas, VerMudancas } from './Mudancas';
import { acao, aprovarPlano, configurar, conversaNova, dizer, enviar, estadoVisual, mudarPlano, perguntarRapido, recado, useEstado, type Enviado, type Janela } from '../estado';
import { cuidarDaFila, juntar, MAX_NA_FILA, porNaFila, tirarDaFila, trabalhando } from '../fila';
import type { ControleDeVoz } from '../voz/controle';
import { BotaoAutonomo } from './Autonomo';
import { FaixaHabilidade } from './Habilidades';
import { Citar } from './Citar';
import { Configuracoes } from './Configuracoes';
import { Entregas } from './Entregas';
import { semParar } from '../aoVivo';
import { Acompanhar, BotaoAcompanhar } from './Acompanhar';
import { BotaoEstudio, Estudio } from './Estudio';
import { Paginas, PreviaAoLado } from './Previa';
import { Icone } from './Icones';
import { PainelCelular } from './EsteCelular';
import { ComQuem } from './MeuPc';
import { PainelDia, PainelPc, PainelRegistro } from './Paineis';
import { PrimeiraVez } from './PrimeiraVez';
import { ACEITA, Anexos, Arquivos, useArquivos } from './Anexos';
import { pegarToken } from '../ligacao';
import { JanelaDeConversas, Temporaria } from './Conversas';
import { JanelaDoHistorico } from './Historico';
import { Fila, MenuDoCampo, NoFundo, useMenuDoCampo } from './Atalhos';
import { Etapas, Fontes, Fotos, Medidor, Opcoes, Opinioes, Recados, Veu } from './Pecas';
import { useSeguir } from './seguir';
import { NoProjeto } from './Projetos';
import { Espera } from './Socorro';
import { FaixaDaVersao } from './FaixaDaVersao';
import { FaixaDoRepetido } from './Repetido';
import { FaixaDeFora, useEstouAqui } from './Fora';
import { Teleprompter } from './Teleprompter';
import { JanelaDoTeclado, MAC } from './Teclas';
import { copiarTexto, Texto } from './Texto';
import { LETRA_DO_APP } from '../../nucleo/ajustes';
import { fazDaTecla, pedidoDeAntes } from '../../nucleo/teclado';
import { Aprender, FaixaAprender } from './Aprender';
import { PedidoDeInterprete, TelaDoInterprete } from './Interprete';
import { FaixaLegenda, LegendaNaPagina, PedidoDeLegenda } from './Legenda';
import { BolinhaDosLimites } from './Limites';
import { FaixaMao, PedidoDaMao } from './Mao';
import { FaixaReuniao, Reuniao } from './Reuniao';
import { FaixaChamada, ResumoDaChamada } from './Chamada';
import { Comparado } from './Comparacao';
import { Fechado } from './Fechamento';
import { comecarChamada, ordemDaChamada } from '../chamada';

/** O que o aviso da câmera quer dizer agora. */
const NA_CAMERA = (c: { etapa: string; motivo: string }): string => (c.etapa === 'ligada' ? 'Câmera ligada: vejo você quando o assunto é você ou o que você mostra.' : c.etapa === 'abrindo' ? 'Abrindo a câmera.' : c.motivo);
const NOMES = { dormindo: 'Em espera', ouvindo: 'Ouvindo', pensando: 'Pensando', falando: 'Falando', trabalhando: 'Trabalhando', erro: 'Algo deu errado' };

function Palco() {
  const caixa = useRef<HTMLDivElement>(null);
  const cena = useRef<Cena | null>(null);
  const [semVideo, setSemVideo] = useState(false);
  const config = useEstado((s) => s.retrato?.config);
  // O retrato chega inteiro a cada mudança: o texto diz se os desenhos mudaram de verdade.
  const desenhosTexto = useEstado((s) => JSON.stringify(s.retrato?.desenhos ?? []));
  const desenhos = useMemo(() => JSON.parse(desenhosTexto) as Desenho[], [desenhosTexto]);
  const estado = useEstado(estadoVisual);
  useEffect(() => {
    try { cena.current = new Cena(caixa.current!); } catch { setSemVideo(true); }
    return () => { cena.current?.fechar(); cena.current = null; };
  }, []);
  useEffect(() => {
    if (!config) return;
    // Sem placa de vídeo livre, o núcleo simples entra no lugar e o resto da tela continua.
    try { cena.current?.configurar(config, desenhos); } catch { cena.current?.fechar(); cena.current = null; setSemVideo(true); }
  }, [config?.tema, config?.corpo, config?.forma, desenhos, config?.qualidade, config?.tamanho, config?.brilho]);
  useEffect(() => { cena.current?.mostrar(estado); }, [estado]);
  const jogando = useEstado((s) => s.retrato?.jogo.ligado === true);
  // Parada de verdade: nenhum quadro novo sai da placa de vídeo. O desenho simples fica no lugar.
  useEffect(() => { cena.current?.pausar(jogando); }, [jogando]);
  // O erro some sozinho depois de um instante.
  const erroAte = useEstado((s) => s.erroAte);
  useEffect(() => {
    if (!erroAte) return;
    const t = setTimeout(() => useEstado.setState({ erroAte: 0 }), Math.max(0, erroAte - Date.now()));
    return () => clearTimeout(t);
  }, [erroAte]);
  return <div className={jogando ? 'palco parado' : 'palco'} ref={caixa}>{(semVideo || jogando) && <div className={`nucleo-simples ${estado}`} />}</div>;
}

function Relogio() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t); }, []);
  return (
    <time className="relogio">
      <b>{agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>
      <span>{agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
    </time>
  );
}

function Legenda() {
  const falas = useEstado((s) => s.falas);
  const parcial = useEstado((s) => s.parcial);
  const ouviu = useEstado((s) => s.ouviu);
  const passo = useEstado((s) => s.passo);
  const servidor = useEstado((s) => s.servidor);
  const nome = useEstado((s) => s.retrato?.config.nome ?? 'Menoli');
  const carregandoVoz = useEstado((s) => s.carregandoVoz);
  const microfoneMudo = useEstado((s) => s.microfoneMudo);
  const caixa = useRef<HTMLDivElement>(null);
  const era = ouviu ? comecoParecido(ouviu, nome) : '';
  const ensinar = () => {
    const grafias = useEstado.getState().retrato?.config.voz.grafias ?? [];
    configurar({ voz: { grafias: [...new Set([...grafias, era])].slice(-12) } });
    useEstado.setState({ ouviu: '' });
    recado('Aprendi', `Agora também atendo por "${era}".`, 'ok');
  };
  const pergunta = falas.findLast((f) => f.de === 'voce');
  const ultima = falas.at(-1);
  const resposta = ultima?.de === 'assistente' ? ultima : undefined;
  const fontes = useEstado((s) => (resposta ? s.fontes[resposta.id] : undefined));
  const fotos = useEstado((s) => (resposta ? s.fotos[resposta.id] : undefined));
  const opinioes = useEstado((s) => (resposta ? s.opinioes[resposta.id] : undefined));
  const etapas = useEstado((s) => (resposta ? s.etapas[resposta.id] : undefined));
  const paginas = useEstado((s) => (resposta ? s.paginas[resposta.id] : undefined));
  const entregas = useEstado((s) => (resposta ? s.entregas[resposta.id] : undefined));
  const comparou = useEstado((s) => resposta !== undefined && (s.comparacoes[resposta.id] ?? s.fechamentos[resposta.id]) !== undefined);
  const comForma = useMemo(() => resposta !== undefined && /[#`|>*•\d_-]/.test(resposta.texto) && temForma(partes(resposta.texto)), [resposta?.texto]);
  const andando = resposta?.pronta === false && servidor !== 'dormindo';
  const { solta, aoRolar } = useSeguir(caixa, resposta?.texto, resposta?.id);
  // Pronta, ela volta para o começo, a não ser que a pessoa já esteja lendo em outro ponto.
  useEffect(() => {
    if (!resposta?.pronta || solta.current) return;
    caixa.current?.scrollTo({ top: 0 });
    // Uma resposta que chega inteira ainda vai ter o tamanho medido, e isso levaria para o fim de novo.
    solta.current = true;
  }, [resposta?.id, resposta?.pronta]);
  return (
    <div className="legenda">
      {parcial ? <p className="ouvido">{parcial}…</p> : ouviu ? <p className="ouvido">Ouvi: {ouviu}{era && <button className="link" onClick={ensinar}>Eu chamei você</button>}</p> : pergunta && <p className="ouvido">{semMarcas(pergunta.texto) || 'Texto colado'}</p>}
      {resposta ? (
        <div className={`resposta${resposta.erro ? ' com-erro' : ''}${resposta.texto.length > 260 || resposta.plano || comForma || opinioes || comparou || etapas || paginas || entregas?.length ? ' longa' : ''}`} ref={caixa} onScroll={aoRolar} role="status">
          <Fotos lista={fotos} />
          <Etapas lista={etapas} andando={andando} />
          <Texto texto={resposta.texto} />
          <Paginas lista={paginas} />
          <Entregas lista={entregas} />
          <Opinioes lista={opinioes} />
          <Comparado id={resposta.id} />
          <Fechado id={resposta.id} />
          <Fontes lista={fontes} texto={resposta.texto} />
          {resposta.plano && resposta.pronta && servidor === 'dormindo' && <p className="do-plano"><button className="principal" onClick={() => aprovarPlano(resposta.plano)}>{resposta.plano === 'revisao' ? 'Corrigir' : 'Pode fazer'}</button>{resposta.plano === true && <button onClick={mudarPlano}>Mudar o plano</button>}</p>}
          {resposta.escolher && resposta.pronta && servidor === 'dormindo' && <Opcoes key={resposta.id} {...resposta.escolher} />}
          {etapas && andando && <p className="passo">{passo || 'Pensando'}<i /></p>}
        </div>
      ) : servidor !== 'dormindo' ? <p className="passo">{passo || 'Pensando'}<i /></p>
        : !pergunta && !parcial && !microfoneMudo && <div className="resposta vazia">Oi, eu sou o {nome}. O que vamos fazer?</div>}
      {microfoneMudo && servidor === 'dormindo' && <div className="mic-mudo" role="status"><b>Seu microfone está no mudo</b>{microfoneMudo}. Ligue o som nele para eu te ouvir.</div>}
      {carregandoVoz && <p className="autor" role="status">Carregando a voz…</p>}
      {resposta?.pronta && <div className="depois"><VerMudancas id={resposta.id} /><Voltar id={resposta.id} /></div>}
      {resposta?.por && <p className="autor">{resposta.por}{resposta.custo ? `, US$ ${resposta.custo.toFixed(4)}` : ''}</p>}
    </div>
  );
}

/** Só existe quando ele ouve de algum jeito. */
const useMutado = (): boolean => useEstado((s) => (s.retrato?.config.voz.mutado === true || s.chamada?.mudo === true) && s.retrato?.config.voz.ouvir !== 'desligado');

const NO_CELULAR = ['Resumo do meu dia', 'Abre o YouTube', 'Me lembra de beber água daqui a 1 hora', 'Como está a bateria?'];
const NA_NUVEM = ['Resumo do meu dia', 'Como está o servidor?', 'Todo dia às 8 me dá bom dia com as notícias', 'Cria um site simples na pasta de trabalho'];
const SUGESTOES = ['Resumo do meu dia', 'Como está meu PC?', 'Me lembra de gravar daqui a 1 minuto', 'Pede pro Claude revisar o site'];

/** Fica na tela enquanto o modo gravação está ligado, com o tempo que vai para as marcas. */
/** Aceso enquanto a tela é gravada, com o tempo. Um clique para e salva. */
function AvisoDoVideo() {
  const g = useEstado((s) => s.retrato!.gravador);
  const [agora, setAgora] = useState(Date.now);
  const gravando = g.etapa === 'gravando';
  useEffect(() => {
    if (!gravando) return;
    setAgora(Date.now());
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [gravando]);
  if (g.etapa === 'parado') return null;
  const ouve = [g.som ? 'o som do PC' : '', g.microfone ? 'o microfone' : ''].filter(Boolean).join(' e ');
  const texto = `Gravando a sua tela${ouve ? `, com ${ouve}` : ', sem som'}. Clique para parar e salvar`;
  return <button className={`olhando filmando${gravando ? '' : ' esperando'}`} disabled={g.etapa === 'salvando'} aria-label={texto} title={texto} onClick={() => enviar({ tipo: 'parar_de_gravar' })}><i />{gravando ? <time>{tempoDaMarca(agora - g.desde)}</time> : g.etapa === 'abrindo' ? 'Abrindo' : 'Salvando'}</button>;
}

function FaixaGravacao() {
  const g = useEstado((s) => s.retrato?.gravacao);
  const ligada = g && !g.fim;
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    if (!ligada) return;
    setAgora(Date.now());
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [ligada]);
  if (!ligada) return null;
  return (
    <div className="gravando" role="region" aria-label="Modo gravação">
      <i /><span><b>Modo gravação</b><time>{tempoDaMarca(agora - new Date(g.inicio).getTime())}</time>{g.marcas.length > 0 && (g.marcas.length === 1 ? '1 marca' : `${g.marcas.length} marcas`)}</span>
      <button onClick={() => acao('marcar_gravacao', {})}>Marcar</button>
      <button onClick={() => dizer('terminei de gravar')}>Terminar</button>
    </div>
  );
}

/** Tudo que ele ouve vai para outro programa: a faixa diz qual e, quando não escreve, o motivo. */
function FaixaDitado() {
  const d = useEstado((s) => s.retrato?.ditado);
  if (!d?.ligado) return null;
  return (
    <div className="gravando ditando" role="region" aria-label="Ditado">
      <i /><span role="status"><b>Ditado ligado</b>{d.aviso || (d.programa ? `Escrevendo em ${d.programa}` : 'Clique onde quer escrever')}</span>
      <button onClick={() => acao('ajustar', { opcao: 'ditado', valor: 'desligar' })}>Parar</button>
    </div>
  );
}

function FaixaCorte() {
  const corte = useEstado((s) => s.retrato?.corte);
  if (!corte) return null;
  return (
    <div className="lendo" role="region" aria-label="Corte de silêncios">
      <span><b>{corte.nome}</b>Cortando os silêncios, {Math.round(corte.feito * 100)}%</span>
      <button onClick={() => dizer('para o corte')}>Parar</button>
      <i style={{ transform: `scaleX(${corte.feito})` }} />
    </div>
  );
}

/** O núcleo está parado: sem esta faixa pareceria um defeito. */
function FaixaJogo() {
  const jogo = useEstado((s) => s.retrato?.jogo);
  const gravando = useEstado((s) => Boolean(s.retrato?.gravacao && !s.retrato.gravacao.fim));
  if (!jogo?.ligado || gravando) return null;
  return (
    <div className="gravando jogando" role="region" aria-label="Modo jogo">
      <span><b>Modo jogo</b> {jogo.avisos ? `${jogo.avisos === 1 ? '1 aviso guardado' : `${jogo.avisos} avisos guardados`}` : jogo.porque === 'tela_cheia' ? 'Vi um jogo em tela cheia' : 'Me chame pelo nome'}</span>
      <button onClick={() => dizer('sai do modo jogo')}>Sair</button>
    </div>
  );
}

function FaixaFoco() {
  const foco = useEstado((s) => s.retrato?.foco);
  const [agora, setAgora] = useState(() => Date.now());
  const ligado = Boolean(foco);
  useEffect(() => { if (!ligado) return; setAgora(Date.now()); const t = setInterval(() => setAgora(Date.now()), 5000); return () => clearInterval(t); }, [ligado, foco?.ate]);
  if (!foco) return null;
  const inicio = Date.parse(foco.desde), fim = Date.parse(foco.ate), falta = Math.max(0, Math.ceil((fim - agora) / 60_000));
  return (
    <div className="gravando em-foco" role="region" aria-label="Modo foco" style={{ '--feito': Math.min(1, Math.max(0, (agora - inicio) / (fim - inicio))) } as CSSProperties}>
      <span><b>Foco</b>{foco.assunto && <em>{foco.assunto}</em>}<time>{falta === 1 ? 'falta 1 min' : falta < 60 ? `faltam ${falta} min` : `até ${falarHora(foco.ate)}`}</time>{foco.avisos > 0 && <small>{foco.avisos === 1 ? '1 aviso guardado' : `${foco.avisos} avisos guardados`}</small>}</span>
      <button title="Mais 10 minutos" onClick={() => acao('foco', { fazer: 'mais', minutos: 10 })}>+10 min</button>
      <button onClick={() => dizer('sai do foco')}>Encerrar</button>
    </div>
  );
}

function FaixaLeitura({ voz }: { voz: ControleDeVoz }) {
  const l = useEstado((s) => s.leitura);
  const noCelular = useEstado((s) => s.retrato?.aparelho !== undefined);
  if (!l) return null;
  return (
    <div className="lendo" role="region" aria-label="Leitura em voz alta">
      <span><b>{l.titulo}</b>{l.fora && !l.lendo ? `Com esta voz, o texto sai do seu ${noCelular ? 'celular' : 'PC'}.` : `${l.lendo ? 'Lendo' : 'Em pausa'}, ${Math.min(100, Math.round((l.feito / l.total) * 100))}%`}</span>
      <button onClick={() => (l.lendo ? voz.pausarLeitura() : voz.continuarLeitura(true))}>{l.lendo ? 'Pausar' : l.fora ? 'Ler assim mesmo' : 'Continuar'}</button>
      <button onClick={() => voz.pararLeitura()}>Parar</button>
      <i style={{ transform: `scaleX(${l.feito / l.total})` }} />
    </div>
  );
}

/** Enquanto o som do microfone sai do PC, isto fica na tela, com o tempo do dia. */
function FaixaAoVivo({ aoEncerrar }: { aoEncerrar: () => void }) {
  const a = useEstado((s) => s.aoVivo);
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    if (!a) return;
    setAgora(Date.now());
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [a]);
  if (!a) return null;
  const s = Math.floor(a.hoje + Math.max(0, agora - a.desde) / 1000);
  return (
    <div className="sem-censura">
      <span><b role="status">Sua voz está indo para o Google</b>Hoje: {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')} de {a.limite / 60} min</span>
      <button onClick={aoEncerrar}>Encerrar</button>
    </div>
  );
}

/** Sem mouse nem teclado de verdade, o Enter pula linha e quem manda é o botão. */
const CELULAR = matchMedia('(hover: none) and (pointer: coarse)');

function Comando({ voz }: { voz: ControleDeVoz }) {
  const [texto, setTexto] = useState('');
  const estado = useEstado(estadoVisual);
  const escutando = useEstado((s) => s.escutando);
  const noCelular = useEstado((s) => s.retrato?.aparelho !== undefined);
  const semFalas = useEstado((s) => s.falas.length === 0);
  const nuvem = useEstado((s) => s.retrato?.nuvem === true);
  const iaNoPc = useEstado((s) => s.retrato?.config.cerebro === 'ollama' && !s.retrato.aparelho);
  const nome = useEstado((s) => s.retrato?.config.nome ?? 'Menoli');
  const sempre = useEstado((s) => s.retrato?.config.voz.sempreOuvindo && s.retrato.config.voz.ouvir !== 'desligado');
  const semNome = useEstado((s) => s.retrato?.config.voz.semNome);
  const emChamada = useEstado((s) => s.chamada !== null);
  const mutado = useMutado();
  const podeDitar = useEstado((s) => s.retrato?.ditado.pode === true && !s.retrato.ditado.ligado);
  const podeChamar = useEstado((s) => s.retrato !== null && !s.retrato.aparelho && !s.retrato.nuvem && !s.retrato.demonstracao && s.retrato.config.voz.ouvir !== 'desligado' && !s.chamada);
  const avisoVoz = useEstado((s) => s.avisoVoz);
  const [anexos, setAnexos] = useState<string[]>([]);
  const [aviso, setAviso] = useState('');
  const campo = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(0);
  const [soltando, setSoltando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const token = useMemo(() => (__DEMO__ ? 'demo' : pegarToken()), []);
  const arquivos = useArquivos(token, anexos.length, (t) => setAnexos((l) => [...l, t]), setAviso);
  const podeMandar = texto.trim() !== '' || anexos.some((a) => trechoCitado(a) === null) || arquivos.prontos.length > 0;
  // O campo cresce com o texto, e de novo quando um painel abre do lado e ele fica mais estreito. O limite de altura fica no estilo.
  const crescer = () => { const c = campo.current!; c.style.height = 'auto'; c.style.height = `${c.scrollHeight}px`; };
  useLayoutEffect(crescer, [texto]);
  useEffect(() => {
    let antes = 0;
    const olho = new ResizeObserver(([c]) => { const agora = c!.contentRect.width; if (agora !== antes) { antes = agora; crescer(); } });
    olho.observe(campo.current!);
    return () => olho.disconnect();
  }, []);
  const pedir = (escrito: string, junto: string[] = [], vistos: Enviado[] = []) => {
    const { leitura } = useEstado.getState();
    if (!leitura) voz.falante.calar();
    if (!voz.pedir(escrito, false, junto, vistos) && leitura) voz.falante.calar();
  };
  const trocar = (novo: string, onde: number) => {
    setTexto(novo); setCursor(onde);
    requestAnimationFrame(() => { campo.current?.focus(); campo.current?.setSelectionRange(onde, onde); });
  };
  const menu = useMenuDoCampo(texto, cursor, trocar, (t) => mandarOuEsperar(t));
  const mandando = useRef(pedir);
  mandando.current = pedir;
  useEffect(() => { const largar = cuidarDaFila((x) => mandando.current(x.texto, x.anexos, x.vistos)); return largar; }, []);
  /** Escrever não interrompe: o pedido novo espera a vez dele. Falar por cima continua interrompendo. */
  const mandarOuEsperar = (escrito: string, junto: string[] = [], vistos: Enviado[] = []): boolean => {
    const s = useEstado.getState();
    const rapida = s.retrato?.aparelho === undefined ? pedidoRapido(escrito) : null;
    if (rapida !== null) {
      if (junto.length || vistos.length || !rapida) { setAviso(rapida ? SEM_ANEXO : FALTOU_A_PERGUNTA); return false; }
      perguntarRapido(rapida);
      return true;
    }
    if (!junto.length && !vistos.length && ordemDaChamada(escrito, '')) { voz.falante.calar(); return true; }
    if (!trabalhando(s) || s.leitura) { pedir(escrito, junto, vistos); return true; }
    if (!junto.length && !vistos.length && ordemDeFala(escrito) === 'parar') { voz.interromper(); return true; }
    if (!junto.length && !vistos.length && pedeSegundoPlano(escrito)) { voz.paraOFundo(); return true; }
    if (!junto.length && !vistos.length && semParar(escrito)) return true;
    if (porNaFila(escrito, junto, vistos)) return true;
    setAviso(`Já tem ${MAX_NA_FILA} pedidos na fila. Tire um ou espere eu terminar.`);
    return false;
  };
  const deAntes = useRef<number | null>(null);
  /** Como em um terminal: com o campo vazio, a seta para cima traz o que já foi pedido. */
  const seta = (e: React.KeyboardEvent): boolean => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return false;
    const pedidos = useEstado.getState().falas.flatMap((f) => (f.de === 'voce' && f.texto ? [f.texto] : []));
    const r = pedidoDeAntes(pedidos, texto, deAntes.current, e.key === 'ArrowUp' ? 'cima' : 'baixo');
    if (!r) return false;
    e.preventDefault();
    deAntes.current = r.onde;
    trocar(r.texto, r.texto.length);
    return true;
  };
  const mandar = () => {
    if (!podeMandar) return;
    // Sem conexão a mensagem se perderia: o que foi escrito continua no campo.
    if (useEstado.getState().ligado !== 'sim') return setAviso('Estou sem conexão com o programa. Tente de novo em instantes.');
    if (arquivos.andando) return setAviso('Ainda estou vendo o que você mandou. Espere só um pouco.');
    if (!mandarOuEsperar(texto, anexos, arquivos.prontos)) return;
    setTexto(''); setAnexos([]); arquivos.limpar(); setAviso('');
  };
  // "Lê o que eu colei" também vale falando, com o texto ainda no campo ou já mandado.
  useEffect(() => {
    const { colado } = useEstado.getState();
    if (anexos.length) useEstado.setState({ colado: { texto: anexos.map((a) => trechoCitado(a) ?? a).join('\n\n'), aqui: true } });
    else if (colado?.aqui) useEstado.setState({ colado: { ...colado, aqui: false } });
  }, [anexos]);
  // "Corrigir" devolve o último pedido para cá.
  const rascunho = useEstado((s) => s.rascunho);
  useEffect(() => {
    if (!rascunho) return;
    setTexto(rascunho.texto); setAnexos(rascunho.anexos);
    useEstado.setState({ rascunho: null });
    // Depois que a janela da conversa fecha: enquanto ela está aberta, o campo não recebe o foco.
    setTimeout(() => campo.current?.focus());
  }, [rascunho]);
  const citado = useEstado((s) => s.citado);
  useEffect(() => {
    if (!citado) return;
    const novo = citar(citado);
    if (anexos.length >= MAX_ANEXOS && !anexos.includes(novo)) setAviso(`Já tem ${MAX_ANEXOS} anexos, que é o limite. Tire um para responder a este trecho.`);
    else if (!anexos.includes(novo)) setAnexos([...anexos, novo]);
    useEstado.setState({ citado: '' });
    setTimeout(() => campo.current?.focus());
  }, [citado]);
  const colar = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    // O Word e o Excel copiam o texto e uma foto dele: quando tem texto, é o texto que vale.
    if (e.clipboardData.files.length && !e.clipboardData.getData('text/plain').trim()) { e.preventDefault(); return arquivos.receber(e.clipboardData.files); }
    const r = lerColagem(e.clipboardData.getData('text/plain'), anexos.length);
    setAviso(r && 'erro' in r ? r.erro : '');
    if (!r) return;
    e.preventDefault();
    if ('anexo' in r) setAnexos([...anexos, r.anexo]);
  };
  const tirar = (i: number) => { setAnexos(anexos.filter((_, k) => k !== i)); setAviso(''); campo.current?.focus(); };
  const virarTexto = (i: number) => {
    const onde = campo.current?.selectionStart ?? texto.length;
    setTexto(texto.slice(0, onde) + anexos[i]! + texto.slice(onde));
    tirar(i);
  };
  const receber = useRef(arquivos.receber);
  receber.current = arquivos.receber;
  useEffect(() => {
    const temArquivo = (e: DragEvent) => e.dataTransfer?.types.includes('Files') === true;
    const livre = () => useEstado.getState().janela === 'nenhuma' && !useEstado.getState().confirmacao;
    const passar = (e: DragEvent) => { if (!temArquivo(e)) return; e.preventDefault(); setSoltando(livre()); };
    const sair = (e: DragEvent) => { if (!e.relatedTarget) setSoltando(false); };
    // Sem isto, soltar um arquivo na janela abriria ele no lugar do app.
    const soltar = (e: DragEvent) => { if (!temArquivo(e)) return; e.preventDefault(); setSoltando(false); if (livre()) receber.current(e.dataTransfer!.files); campo.current?.focus(); };
    addEventListener('dragover', passar); addEventListener('dragleave', sair); addEventListener('drop', soltar);
    return () => { removeEventListener('dragover', passar); removeEventListener('dragleave', sair); removeEventListener('drop', soltar); };
  }, []);
  const ocupado = estado === 'pensando' || estado === 'trabalhando' || estado === 'falando';
  const podeIrAtras = useEstado((s) => s.servidor !== 'dormindo' && !s.aoVivo && s.retrato?.fundo !== undefined && !s.retrato.temporaria && s.retrato.semCensura.estado === 'desligado');
  const podeLevar = useRef(podeIrAtras);
  podeLevar.current = podeIrAtras;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const digitando = e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      const faz = fazDaTecla(e, { mac: MAC, digitando });
      const s = useEstado.getState();
      if (!faz || (faz === 'parar' && s.janela !== 'nenhuma') || (faz === 'mutar' && s.retrato?.config.voz.ouvir === 'desligado')) return;
      // Com um cartão aberto, só a voz. Trocar de conversa ali responderia por ele.
      if (s.confirmacao && faz !== 'falar' && faz !== 'mutar') return;
      if (faz === 'parar') return voz.interromper();
      const letra = faz === 'maior' || faz === 'menor' || faz === 'normal';
      if (letra && !window.menoliApp?.letra) return;
      e.preventDefault();
      if (letra) { const antes = s.retrato?.config.letra ?? 1; return configurar({ letra: faz === 'normal' ? 1 : Math.min(LETRA_DO_APP.max, Math.max(LETRA_DO_APP.min, Math.round((antes + (faz === 'maior' ? 0.1 : -0.1)) * 10) / 10)) }); }
      if (e.repeat) return;
      const abrir = (janela: Janela, mais: Partial<ReturnType<typeof useEstado.getState>> = {}) => useEstado.setState({ ...mais, janela: s.janela === janela ? 'nenhuma' : janela });
      if (faz === 'escrever') campo.current?.focus();
      else if (faz === 'falar') voz.alternar();
      else if (faz === 'mutar') voz.mutar(!s.retrato?.config.voz.mutado);
      else if (faz === 'nova') { conversaNova(); useEstado.setState({ janela: 'nenhuma' }); setTimeout(() => campo.current?.focus()); }
      else if (faz === 'conversas') abrir('conversa', { procurar: true });
      else if (faz === 'achar') { if (s.falas.length) useEstado.setState({ janela: 'conversa', achar: s.achar + 1 }); }
      else if (faz === 'ajustes') abrir('config');
      else if (faz === 'teclado') abrir('teclado');
      else if (faz === 'atras') { if (podeLevar.current) voz.paraOFundo(); }
      else { const f = s.falas.findLast((x) => x.de === 'assistente' && x.texto && !x.erro); if (f) recado(copiarTexto(f.texto) ? 'Copiei a última resposta' : 'Não copiei', f.texto.slice(0, 80)); }
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, [voz]);
  return (
    <div className="comando">
      {noCelular && <ComQuem />}
      <NoProjeto />
      <Temporaria />
      {semFalas && <div className="sugestoes">{(noCelular ? NO_CELULAR : nuvem ? NA_NUVEM : SUGESTOES).map((s) => <button key={s} onClick={() => { voz.falante.calar(); dizer(s); }}>{s}</button>)}</div>}
      {avisoVoz && <p className="aviso-voz" role="alert">{avisoVoz}<button aria-label="Fechar aviso" onClick={() => useEstado.setState({ avisoVoz: '' })}><Icone n="fechar" /></button></p>}
      {aviso && <p className="aviso-voz" role="alert">{aviso}<button aria-label="Fechar aviso" onClick={() => setAviso('')}><Icone n="fechar" /></button></p>}
      {anexos.length > 0 && <Anexos lista={anexos} escrito={texto.length} aoTirar={tirar} aoVirarTexto={virarTexto} />}
      {arquivos.lista.length > 0 && <Arquivos lista={arquivos.lista} aoTirar={arquivos.tirar} />}
      <NoFundo />
      <Fila aoTirar={(x) => tirarDaFila(x.id)} aoJuntar={juntar}
        aoEditar={(x) => { tirarDaFila(x.id); setAnexos([...anexos, ...x.anexos]); const novo = [texto.trim(), x.texto].filter(Boolean).join('\n\n'); trocar(novo, novo.length); }}
        aoMandar={(x) => { tirarDaFila(x.id); useEstado.setState({ filaParada: '' }); pedir(x.texto, x.anexos, x.vistos); }} />
      {soltando && <div className="soltar"><b>Solte aqui</b><span>Imagem, vídeo, áudio ou texto</span></div>}
      {menu.janela}
      <form onSubmit={(e) => { e.preventDefault(); mandar(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); campo.current?.focus(); } }}>
        <MenuDoCampo m={menu} />
        <input ref={seletor} type="file" hidden multiple accept={nuvem ? undefined : ACEITA} onChange={(e) => { arquivos.receber(e.target.files ?? []); e.target.value = ''; campo.current?.focus(); }} />
        <button type="button" className={`mic${escutando ? ' ativo' : ''}${mutado ? ' mutado' : ''}`} aria-label={escutando ? 'Parar de ouvir' : mutado ? 'Voltar a ouvir' : 'Falar'} aria-pressed={escutando} title={mutado ? `Microfone mutado. Clique para ${sempre ? 'ligar' : 'ligar e falar'}` : 'Falar (Ctrl+Espaço)'} onClick={() => (mutado ? voz.desmutar() : voz.alternar())}><Icone n={mutado ? 'semMic' : 'mic'} /></button>
        <textarea ref={campo} rows={1} value={texto} onChange={(e) => { setTexto(e.target.value); setCursor(e.target.selectionStart); if (iaNoPc && e.target.value.length < 2000) enviar({ tipo: 'rascunho', texto: e.target.value }); }} onSelect={(e) => setCursor(e.currentTarget.selectionStart)} {...menu.campo} onPaste={colar} maxLength={MAX_ESCRITO} enterKeyHint={CELULAR.matches ? 'enter' : 'send'}
          onKeyDown={(e) => { if (menu.tecla(e) || seta(e)) return; if (enterManda(e.nativeEvent, CELULAR.matches)) { e.preventDefault(); mandar(); } }} aria-label={`Mensagem para ${nome}`} placeholder={escutando ? 'Pode falar…' : mutado ? 'Microfone mutado. Escreva aqui' : emChamada || sempre ? (emChamada || semNome ? 'É só falar ou escrever' : `Diga "${nome}" ou escreva`) : `Peça algo para ${nome}`} />
        <button type="button" className="clipe" aria-label="Mandar imagem ou vídeo" title="Mandar imagem, vídeo, áudio ou texto. Também dá para colar ou arrastar" onClick={() => seletor.current?.click()}><Icone n="clipe" /></button>
        {podeChamar && <button type="button" className="clipe" aria-label="Conversar por voz" title="Chamada por voz: eu fico ouvindo, e você não precisa dizer o meu nome" onClick={() => comecarChamada()}><Icone n="chamada" /></button>}
        {podeDitar && <button type="button" className="clipe" aria-label="Ditar em outro programa" title="Ditar: eu escrevo o que você falar no programa que estiver na frente" onClick={() => acao('ajustar', { opcao: 'ditado', valor: 'ligar' })}><Icone n="ditar" /></button>}
        {podeIrAtras && <button type="button" className="clipe" aria-label="Continuar em segundo plano" title="Continuar em segundo plano: eu termino este pedido e você já pode pedir outra coisa" onClick={() => voz.paraOFundo()}><Icone n="atras" /></button>}
        {ocupado && podeMandar && estado !== 'falando' && <button className="enviar" aria-label="Pôr na fila" title="Mando quando terminar este"><Icone n="enviar" /></button>}
        {ocupado
          ? <button type="button" className="enviar" aria-label="Interromper" title="Interromper (Esc)" onClick={() => voz.interromper()}><Icone n="parar" /></button>
          : <button className="enviar" aria-label="Enviar" disabled={!podeMandar}><Icone n="enviar" /></button>}
      </form>
    </div>
  );
}

function Confirmacao() {
  const p = useEstado((s) => s.confirmacao);
  const quantos = useEstado((s) => s.esperando.length);
  const nao = useRef<HTMLButtonElement>(null);
  const desde = useRef(0);
  useEffect(() => { desde.current = Date.now(); nao.current?.focus(); }, [p?.id]);
  if (!p) return null;
  if (p.escolha) return <Escolha key={p.id} p={p} quantos={quantos} />;
  // Um cartão pode entrar no lugar do outro bem na hora do clique: o sim só vale depois de dar tempo de ler.
  const responder = (aceita: boolean, sempre = false) => { if (!aceita || Date.now() - desde.current > 700) enviar({ tipo: 'confirmar', id: p.id, aceita, ...(sempre ? { sempre: true as const } : {}) }); };
  return (
    <Veu aoSair={() => responder(false)}>
      <section className={`confirmar${p.diferenca ? ' larga' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="conf-t" aria-describedby="conf-d">
        <h2 id="conf-t">{p.titulo}?</h2>
        {p.conversa && <p className="onde">Na conversa em segundo plano "{p.conversa}"</p>}
        {p.onde && <p className="onde">No seu PC, {p.onde}</p>}
        {p.motivo && <p className="motivo">{p.motivo}</p>}
        {p.diferenca ? <div id="conf-d" className="conf-dif"><p className="onde">{p.diferenca.caminho}</p><DiferencaNaTela d={p.diferenca} /></div> : <pre id="conf-d">{p.detalhe}</pre>}
        {p.sempre && <p className="sempre"><button onClick={() => responder(true, true)}>{p.sempre.botao}</button><small>{p.sempre.dica}</small></p>}
        <footer>
          {quantos > 0 && <small className="mais">{quantos === 1 ? 'Mais 1 pedido depois deste' : `Mais ${quantos} pedidos depois deste`}</small>}
          <button ref={nao} onClick={() => responder(false)}>Não</button>
          <button className="principal" onClick={() => responder(true)}>{p.botao ?? 'Autorizar uma vez'}</button>
        </footer>
        {!p.agente && !p.conversa && <i className="prazo" key={p.id} style={{ animationDuration: `${p.prazo ?? 120}s` }} />}
      </section>
    </Veu>
  );
}

export function App({ voz }: { voz: ControleDeVoz }) {
  const roteiro = useEstado((s) => s.teleprompter !== null);
  const retrato = useEstado((s) => s.retrato);
  const ligado = useEstado((s) => s.ligado);
  const estado = useEstado(estadoVisual);
  const janela = useEstado((s) => s.janela);
  const esperandoNome = useEstado((s) => s.atento) && estado === 'dormindo';
  const emChamada = useEstado((s) => s.chamada !== null);
  const gasto = useEstado((s) => s.gasto);
  const microfoneMudo = useEstado((s) => s.microfoneMudo);
  const mutado = useMutado();
  const previa = useEstado((s) => s.previa);
  const paginasDoPdf = useEstado((s) => s.paginasDoPdf);
  const acompanhar = useEstado((s) => s.acompanhar);
  const atelie = useEstado((s) => s.atelie);
  const [gaveta, setGaveta] = useState(false);
  const [passosEscondidos, esconderPassos] = useState(false);
  const [reuniaoEscondida, esconderReuniao] = useState(false);
  const tema = retrato?.config.tema ?? 'verde';
  useEffect(() => { document.documentElement.dataset.tema = tema; }, [tema]);
  useEstouAqui();
  useEffect(() => { if (retrato) document.title = retrato.config.nome; }, [retrato?.config.nome]);
  const letra = retrato?.config.letra;
  useEffect(() => { if (letra) window.menoliApp?.letra?.(letra); }, [letra]);

  if (ligado === 'sem-token') return (
    <main className="fora"><h1>Esta janela perdeu a chave de acesso</h1><p>O assistente só atende a janela aberta por ele. No terminal, dentro da pasta do projeto, rode de novo:</p><code>npm start</code></main>
  );
  const cerebro = retrato && (retrato.config.cerebro === 'comandos' ? null : retrato.provedores.find((p) => p.id === retrato.config.cerebro));
  const mudo = retrato?.config.voz.falar === 'desligado';
  const ouve = retrato !== null && retrato.config.voz.ouvir !== 'desligado';
  const parado = estado === 'dormindo';
  const temBolinha = retrato !== null && retrato.config.limites.mostrar && daBolinha(retrato.limites, retrato.config.cerebro) !== null;
  return (
    <>
      {/* Com o teleprompter aberto, o núcleo sai para a placa de vídeo ficar livre. */}
      {!roteiro && <Palco />}
      {!retrato && <Espera />}
      {retrato && (
        <div className={`tela${previa || acompanhar || atelie ? ' com-previa' : ''}${gaveta ? ' com-gaveta' : ''}${temBolinha ? ` bolinha-${retrato.config.limites.canto}` : ''}`}>
          <header className="topo">
            <div className="marca"><h1>{retrato.config.nome}</h1><p className={`estado ${esperandoNome ? 'atento' : mutado && parado ? 'mutado' : estado}`}>{ligado === 'caiu' ? 'Reconectando' : mutado && parado ? 'Microfone mutado' : microfoneMudo && parado ? 'Microfone no mudo' : esperandoNome ? (emChamada ? 'Em chamada' : 'Ouvindo o nome') : NOMES[estado]}{(esperandoNome || estado === 'ouvindo') && <Medidor />}</p></div>
            <Relogio />
            <nav>
              <button className="cerebro" onClick={() => useEstado.setState({ janela: 'config', aba: 'cerebro' })} title="Trocar o cérebro" aria-label="Trocar o cérebro">
                <i className={retrato.semCensura.estado === 'ligado' ? 'local' : cerebro?.cobranca ?? 'local'} />{retrato.demonstracao ? 'Cérebro simulado' : retrato.semCensura.estado === 'ligado' ? 'Modelo local' : cerebro?.nome ?? 'Só comandos'}{gasto > 0 && <span>US$ {gasto.toFixed(3)}</span>}
              </button>
              <BotaoAutonomo />
              {retrato.config.verTela && retrato.config.telaSempre && !retrato.demonstracao && retrato.semCensura.estado === 'desligado' && (
                <button className="olhando" aria-label="Vejo a sua tela quando o assunto é ela. Clique para desligar" title="Vejo a sua tela quando o assunto é ela. Clique para desligar" onClick={() => enviar({ tipo: 'parar_de_ver' })}><Icone n="olho" /></button>
              )}
              {retrato.camera.etapa !== 'desligada' && (
                <button className={`olhando${retrato.camera.etapa === 'ligada' ? '' : ' esperando'}`} aria-label={`${NA_CAMERA(retrato.camera)} Clique para desligar`} title={`${NA_CAMERA(retrato.camera)} Clique para desligar`} onClick={() => configurar({ cameraSempre: false })}><Icone n="camera" /></button>
              )}
              <AvisoDoVideo />
              {ouve && <button className={mutado ? 'mutado' : ''} aria-label={mutado ? 'Ligar o microfone' : 'Mutar o microfone'} aria-pressed={mutado} title={`${mutado ? 'Ligar o microfone' : 'Mutar o microfone'} (Ctrl+Shift+M)`} onClick={() => voz.mutar(!mutado)}><Icone n={mutado ? 'semMic' : 'mic'} /></button>}
              <button aria-label={mudo ? 'Ligar a voz' : 'Desligar a voz'} title={mudo ? 'Ligar a voz' : 'Desligar a voz'} onClick={() => { voz.falante.calar(); enviar({ tipo: 'configurar', config: { voz: { falar: mudo ? (retrato.vozes.instaladas ? 'embutido' : 'navegador') : 'desligado' } } }); }}><Icone n={mudo ? 'mudo' : 'som'} /></button>
              <BotaoEstudio />
              <BotaoAcompanhar />
              <button aria-label="Conversas" title="Conversas" onClick={() => useEstado.setState({ janela: 'conversa' })}><Icone n="conversa" /></button>
              {window.menoliApp?.mini && <button aria-label="Modo mini" title="Modo mini: fico pequeno no canto da tela" onClick={() => window.menoliApp!.mini!('mini')}><Icone n="mini" /></button>}
              <button aria-label="Configurações" title="Configurações" onClick={() => useEstado.setState({ janela: 'config' })}><Icone n="ajustes" /></button>
              <button className="so-celular" aria-label="Painéis" aria-expanded={gaveta} onClick={() => setGaveta(!gaveta)}><Icone n="painel" /></button>
            </nav>
          </header>
          <div className="faixas">
          {retrato.tela.ate > 0 && (
            <div className="sem-censura vendo-tela" role="status">
              <span><b>Vendo sua tela a cada pedido</b>até {new Date(retrato.tela.ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}, com {retrato.provedores.find((p) => p.id === retrato.tela.ia)?.nome ?? retrato.tela.ia}</span>
              <button onClick={() => enviar({ tipo: 'parar_de_ver' })}>Parar</button>
            </div>
          )}
          {retrato.semCensura.estado !== 'desligado' && (
            <div className="sem-censura" role="status">
              <span><b>{retrato.semCensura.estado === 'ligando' ? 'Ligando o modo sem censura' : 'Modo sem censura ligado'}</b>{retrato.semCensura.modelo}, só neste PC</span>
              <button onClick={() => { voz.falante.calar(); enviar({ tipo: 'sem_censura', ligar: false }); }}>Desligar</button>
            </div>
          )}
          {!retrato.config.primeiraVez && <><FaixaDaVersao /><FaixaDeFora /><FaixaDoRepetido /></>}
          <FaixaChamada voz={voz} /><ResumoDaChamada />
          <FaixaAoVivo aoEncerrar={() => voz.encerrarAoVivo()} /><FaixaLeitura voz={voz} /><FaixaCorte /><FaixaGravacao /><FaixaJogo /><FaixaFoco /><FaixaDitado /><FaixaLegenda /><FaixaMao /><FaixaHabilidade /><FaixaAprender escondida={passosEscondidos} aoConferir={() => esconderPassos(false)} /><FaixaReuniao escondida={reuniaoEscondida} aoConferir={() => esconderReuniao(false)} /></div>
          <aside className="lado esquerdo"><PainelDia /></aside>
          <main className="centro"><Legenda /><Comando voz={voz} /></main>
          {atelie ? <Estudio ver={atelie} /> : acompanhar ? <Acompanhar ver={acompanhar} /> : previa && <PreviaAoLado p={previa} />}
          <aside className="lado direito">{retrato.aparelho ? <PainelCelular /> : <PainelPc />}<PainelRegistro /></aside>
          <BolinhaDosLimites />
          {retrato.demonstracao && <p className="faixa-demo">Demonstração: cérebro e PC simulados. <a href="../#baixar">Baixe o aplicativo</a> para usar de verdade.</p>}
        </div>
      )}
      {janela === 'config' && <Configuracoes />}
      {janela === 'conversa' && <JanelaDeConversas />}
      {janela === 'historico' && <JanelaDoHistorico />}
      {janela === 'teclado' && <JanelaDoTeclado />}
      <JanelaDeMudancas />
      {paginasDoPdf?.()}
      <QuadroDaRapida />
      {roteiro && <Teleprompter />}
      {retrato?.config.primeiraVez && <PrimeiraVez />}
      <Aprender escondida={passosEscondidos} esconder={esconderPassos} />
      <Reuniao escondida={reuniaoEscondida} esconder={esconderReuniao} />
      <Citar /><PedidoDeLegenda /><LegendaNaPagina /><PedidoDeInterprete /><TelaDoInterprete /><PedidoDaMao />
      <Confirmacao />
      <Recados />
    </>
  );
}
