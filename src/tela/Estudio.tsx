import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUMENTAR, cabe, cabeDito, duracaoDita, DURACOES, DURACOES_DO_SOM, escolherModelo, escolherModeloDeSom, escolherModeloDeVideo, FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MAX_LETRA, melhorParaTexto, MODELOS_DE_IMAGEM, pedeTexto, MODELOS_DE_SOM, MODELOS_DE_VIDEO, modeloDeSom, modeloDeVideo, oQueE, oQueSai, recomendado, recomendadoDeSom, recomendadoDeVideo, tipoDo, usoDito, type Criacao, type Duracao, type EstadoDoEstudio, type Forma, type ModeloDoEstudio, type PedidoDaTela, type TrabalhoDoEstudio } from '../../nucleo/atelie';
import { MAX_ESTILO, quantasCenas } from '../../nucleo/cenas';
import { avisoDaNuvem } from '../../nucleo/ferramentas/atelie';
import { quantoDura } from '../../nucleo/leitura';
import { MAX_FILME_S, MAX_FUNDOS } from '../../nucleo/filmagem';
import { escolherVozes, lerRoteiro, MAX_NARRACAO } from '../../nucleo/narracao';
import { VOLUMES, type Volume } from '../../nucleo/trilha';
import { PACOTES, VOZES } from '../../nucleo/vozes';
import { configurar, enviar, useEstado } from '../estado';
import { prepararImagem } from '../imagem';
import { PedirCortes, TextoDoCorte } from './CortesDoEstudio';
import { ConversaoPronta, PedirConversao } from './ConversaoDoEstudio';
import { FalaPronta, PedirFala } from './FalaDoEstudio';
import { Icone } from './Icones';
import { Campo, Escolha, gigas, Texto } from './Pecas';

type Aba = 'criar' | 'modelos';
const abrir = (atelie: Aba | ''): void => useEstado.setState({ atelie, ...(atelie ? { previa: null, acompanhar: '' } : {}) });
const VIVOS = new Set<TrabalhoDoEstudio['estado']>(['fila', 'esperando', 'rodando']);
const endereco = (id: string): string => `/estudio/${id}`;
const tempo = (s: number): string => (s < 55 ? `${Math.max(5, Math.round(s / 5) * 5)} segundos` : s < 90 ? '1 minuto' : `${Math.round(s / 60)} minutos`);
const faltaUns = (s: number): string => (s >= 55 && s < 90 ? 'falta 1 minuto' : `faltam uns ${tempo(s)}`);

const UM: Partial<Record<PedidoDaTela['fazer'], string>> = { video: 'um vídeo', animar: 'um vídeo', musica: 'uma música', efeito: 'um efeito sonoro', narracao: 'uma narração', cortes: 'cortes de um vídeo', fala: 'o texto de um vídeo', converter: 'um arquivo convertido' };

export function BotaoEstudio() {
  const atelie = useEstado((s) => s.retrato?.atelie);
  const visto = useEstado((s) => s.atelie);
  if (!atelie?.existe) return null;
  const agora = atelie.trabalhos.find((t) => VIVOS.has(t.estado)), criando = agora !== undefined, nome = agora ? `Estúdio: criando ${UM[oQueSai(agora)] ?? 'uma imagem'}` : 'Estúdio: criar imagens, vídeos e sons';
  return <button className={`botao-estudio${criando ? ' criando' : ''}`} aria-label={nome} title={nome} aria-pressed={visto !== ''} onClick={() => abrir(visto ? '' : 'criar')}><Icone n="arte" /></button>;
}

/** O que está nascendo agora: a imagem ou o vídeo se formando, ou o som, quanto falta e como parar. */
function Nascendo({ t, atelie, atras }: { t: TrabalhoDoEstudio; atelie: EstadoDoEstudio; atras: number }) {
  const tudo = t.leva ?? (t.filme && t.agora === 'Montando o vídeo' ? 0 : (atelie.tempos[t.modelo] ?? 0) * t.vezes + (atelie.aMais[t.modelo] ?? 0)), falta = t.estado === 'rodando' && t.feito > 0 ? tudo * (1 - t.feito) : 0;
  return (
    <div className="nascendo">
      {t.previa ? <img src={endereco(t.previa)} alt={`${oQueE(oQueSai(t))} ainda se formando`} /> : <div className="sem-previa" aria-hidden="true" />}
      <div className="quanto-falta" role="status">
        <p><b>{t.agora}</b>{t.estado === 'rodando' && t.feito > 0 && ` ${Math.round(t.feito * 100)}%`}{falta > 4 && `, ${faltaUns(falta)}`}</p>
        {t.estado === 'rodando' && <progress max={100} value={t.feito > 0 ? Math.round(t.feito * 100) : undefined} aria-label="Andamento" />}
        <p className="pedido-do-estudio" title={t.titulo}>{t.titulo}</p>
        <span className="junto">
          {t.estado === 'esperando' && <button onClick={() => enviar({ tipo: 'atelie', fazer: 'ja', id: t.id })}>Criar assim mesmo</button>}
          <button onClick={() => enviar({ tipo: 'atelie', fazer: 'parar', id: t.id })}>Parar</button>
          {atras > 0 && <small>{atras === 1 ? 'Mais 1 na fila' : `Mais ${atras} na fila`}</small>}
        </span>
      </div>
    </div>
  );
}

/** O que já foi feito, no tamanho que couber. */
function Pronta({ c, escolhida }: { c: Criacao; escolhida: boolean }) {
  if (c.tipo === 'som') return <div className="som-pronto"><Icone n="nota" /><p>{c.nome.replace(/\.wav$/, '')}</p><audio key={c.id} src={endereco(c.id)} controls autoPlay={escolhida} aria-label={c.nome} /></div>;
  // O que acabou de sair toca mudo: a pessoa pode estar gravando. Quando é ela que escolhe, vem com som.
  return c.tipo === 'video' ? <video key={c.id} src={endereco(c.id)} controls autoPlay loop playsInline muted={!escolhida} aria-label={c.nome} /> : <img key={c.id} src={endereco(c.id)} alt={c.nome} />;
}

/** Uma imagem de fundo do vídeo: da galeria, pelo endereço, ou do computador. */
interface Fundo { de: string | NonNullable<PedidoDaTela['colada']>; mini: string }
interface Partida { de?: string; colada?: PedidoDaTela['colada']; mini: string }

type Tipo = 'imagem' | 'video' | 'musica' | 'efeito' | 'narracao' | 'cortes' | 'fala' | 'converter';
/** O que muda no texto da tela de um tipo para o outro. */
const TEXTOS: Readonly<Record<Tipo, { nome: string; oque: string; exemplo: string; peca: string; campo: string }>> = {
  imagem: { nome: 'Imagem', oque: 'imagem', exemplo: 'Um gato laranja de óculos lendo jornal na padaria, foto com luz da manhã', peca: 'cria uma imagem de um gato astronauta', campo: 'Descrição da imagem' },
  video: { nome: 'Vídeo', oque: 'vídeo', exemplo: 'Um barco de papel descendo a rua na chuva, câmera baixa acompanhando', peca: 'cria um vídeo de um gato astronauta', campo: 'Descrição do vídeo' },
  musica: { nome: 'Música', oque: 'música', exemplo: 'Forró animado com sanfona e zabumba, clima de festa junina', peca: 'cria uma música de forró para o meu vídeo', campo: 'Descrição da música' },
  efeito: { nome: 'Efeito', oque: 'efeito sonoro', exemplo: 'Porta de madeira velha rangendo devagar em um corredor vazio', peca: 'cria um efeito sonoro de porta rangendo', campo: 'Descrição do efeito sonoro' },
  narracao: { nome: 'Narração', oque: 'narração', exemplo: 'Cole aqui o roteiro. Para duas vozes, comece cada fala com o nome:\n\nAna: Oi, gente! Hoje é sobre café.\nBeto: E eu vim só pelo pão de queijo.', peca: 'narra o roteiro.docx em áudio', campo: 'O que eu vou narrar' },
  cortes: { nome: 'Cortes', oque: 'corte', exemplo: '', peca: 'faz 3 cortes do último vídeo', campo: '' },
  fala: { nome: 'Legenda, textos e notas', oque: 'texto', exemplo: '', peca: 'prepara o último vídeo para publicar', campo: '' },
  converter: { nome: 'Converter e diminuir', oque: 'arquivo', exemplo: '', peca: 'deixa o último vídeo com menos de 20 MB', campo: '' },
};

/** As cenas que a IA lê no texto e o Estúdio desenha. */
interface Cenas { ligado: boolean; quantas: string; estilo: string }
function CenasNovas({ cenas, aoMudar, sugere }: { cenas: Cenas; aoMudar(c: Cenas): void; sugere: number }) {
  const aqui = useRef<HTMLDivElement>(null);
  // Em janela baixa o formulário rola, e o que acabou de abrir ficaria embaixo do botão.
  useEffect(() => { aqui.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className="cenas-novas" ref={aqui}>
      <label>Quantas <select value={cenas.quantas} onChange={(e) => aoMudar({ ...cenas, quantas: e.target.value })}><option value="">Eu decido{sugere ? `: ${sugere}` : ''}</option>{Array.from({ length: MAX_FUNDOS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
      <input value={cenas.estilo} maxLength={MAX_ESTILO} onChange={(e) => aoMudar({ ...cenas, estilo: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} aria-label="Estilo e personagens das cenas" placeholder="Estilo e personagens, se quiser: desenho 3D, Caio tem 10 anos e boné vermelho" />
      <small>A IA em uso lê o texto e diz o que aparece em cada parte. Cada cena entra na hora em que é contada.</small>
    </div>
  );
}

/** As imagens que passam atrás das palavras, na ordem em que foram escolhidas. */
function Fundos({ fundos, aoMudar, galeria, aoEscolher }: { fundos: Fundo[]; aoMudar(f: Fundo[]): void; galeria: Criacao[]; aoEscolher(): void }) {
  const cheio = fundos.length >= MAX_FUNDOS, tem = new Set(fundos.map((f) => f.de)), livres = galeria.filter((g) => !tem.has(g.id)).slice(0, 24);
  return (
    <div className="fundos-do-video" role="group" aria-label="Imagens de fundo do vídeo">
      <p>{fundos.length ? `${fundos.length === 1 ? 'Uma imagem' : `${fundos.length} imagens`} atrás das palavras, nesta ordem.` : 'Sem imagem, o fundo se mexe com a voz.'}</p>
      <ul>
        {fundos.map((f, i) => <li key={i}><button type="button" className="escolhido" aria-label={`Tirar a imagem ${i + 1}`} title="Tirar" onClick={() => aoMudar(fundos.filter((_, j) => j !== i))}><img src={f.mini} alt="" /><b>{i + 1}</b></button></li>)}
        {!cheio && livres.map((g) => <li key={g.id}><button type="button" aria-label={`Usar ${g.nome}`} title={g.nome} onClick={() => aoMudar([...fundos, { de: g.id, mini: endereco(g.id) }])}><img src={endereco(g.id)} alt="" loading="lazy" decoding="async" /></button></li>)}
      </ul>
      {!cheio && <button type="button" className="do-pc" onClick={aoEscolher}>Escolher do computador</button>}
    </div>
  );
}

function Criar({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const temIa = config.cerebro !== 'comandos';
  const prontas = VOZES.filter((v) => atelie.vozes?.some((x) => x.id === v.id)), semModelo = ![...MODELOS_DE_IMAGEM, ...MODELOS_DE_VIDEO, ...MODELOS_DE_SOM].some((m) => atelie.modelos[m.id]?.instaladas);
  // Sem modelo nenhum, as vozes do aplicativo já fazem uma coisa.
  const [tipo, setTipo] = useState<Tipo>(!semModelo ? 'imagem' : prontas.length ? 'narracao' : atelie.videos?.length ? 'cortes' : 'imagem'), [quaisVozes, setQuaisVozes] = useState<Array<number | null>>([]), narra = tipo === 'narracao', corta = tipo === 'cortes', ouve = tipo === 'fala', converte = tipo === 'converter', video = tipo === 'video', faz = tipo === 'musica' || tipo === 'efeito' ? tipo : null, textos = TEXTOS[tipo];
  const [doSom, setDoSom] = useState({ musica: 60, efeito: 5 }), [letra, setLetra] = useState('');
  const [texto, setTexto] = useState(''), [forma, setForma] = useState<Forma>('quadrada'), [formaDoVideo, setFormaDoVideo] = useState<Forma>('deitada'), [segundos, setSegundos] = useState<Duracao>(5), [quantas, setQuantas] = useState('1'), [caprichar, setCaprichar] = useState(true);
  /** A narração também sai em vídeo, com as palavras na tela. */
  const [filme, setFilme] = useState<'nao' | Forma>('nao'), [fundos, setFundos] = useState<Fundo[]>([]), [cenas, setCenas] = useState<Cenas>({ ligado: false, quantas: '', estilo: '' }), varias = useRef<HTMLInputElement>(null);
  /** A música que toca atrás da narração. */
  const [trilha, setTrilha] = useState<{ de: string; volume: Volume }>({ de: '', volume: 'media' }), musicas = atelie.musicas ?? [], comTrilha = musicas.some((m) => m.id === trilha.de);
  const [vista, setVista] = useState(''), [partida, setPartida] = useState<Partida | null>(null), [erro, setErro] = useState('');
  /** No servidor, a primeira criação depois de abrir o Estúdio avisa que demora e espera o sim. */
  const [ciente, setCiente] = useState(!nuvem), [espera, setEspera] = useState<{ pedido: PedidoDaTela; partida: Partida | null } | null>(null);
  /** A parte que a pessoa achou na fala e quer cortar. */
  const [comeca, setComeca] = useState<{ video: string; de: number }>();
  const campo = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null);
  const deImagem = MODELOS_DE_IMAGEM.filter((m) => atelie.modelos[m.id]?.instaladas), deVideo = MODELOS_DE_VIDEO.filter((m) => atelie.modelos[m.id]?.instaladas), deSom = MODELOS_DE_SOM.filter((m) => atelie.modelos[m.id]?.instaladas), temModelo = !semModelo;
  const instalados: ModeloDoEstudio[] = faz ? deSom.filter((m) => m.faz === faz) : video ? deVideo : deImagem, daqui: ModeloDoEstudio[] = faz ? instalados : video ? deVideo.filter((m) => !partida || m.anima) : deImagem.filter((m) => !partida || m.edita), ids = daqui.map((m) => m.id);
  const ficha: ModeloDoEstudio | null = faz ? escolherModeloDeSom('', config.atelie[faz], ids, faz, false) : video ? escolherModeloDeVideo('', config.atelie.video, ids, partida !== null) : escolherModelo('', config.atelie.modelo, ids, partida !== null), modelo = ficha?.id;
  const som = modeloDeSom(modelo ?? ''), duracao = som ? Math.min(doSom[som.faz], som.maximo) : segundos, vezes = som ? (som.fixo ? 1 : duracao) : video ? segundos : partida ? 1 : Number(quantas);
  const roteiro = useMemo(() => (narra ? lerRoteiro(texto) : null), [narra, texto]), letras = roteiro?.trechos.reduce((n, t) => n + t.texto.length, 0) ?? 0;
  const vozes = roteiro ? escolherVozes(roteiro.pessoas, quaisVozes, config.voz.vozEmbutida, prontas) : [];
  const vivos = atelie.trabalhos.filter((t) => VIVOS.has(t.estado)), agora = vivos.find((t) => t.estado !== 'fila') ?? vivos[0];
  const falhou = atelie.trabalhos.filter((t) => t.estado === 'erro').at(-1);
  const foto = atelie.galeria.find((g) => g.id === vista) ?? (agora || ouve || converte ? undefined : atelie.galeria[0]), dita = ouve && !agora && !vista ? atelie.trabalhos.filter((t) => t.fala && t.estado === 'pronto').at(-1) : undefined, convertida = converte && !agora && !vista ? atelie.trabalhos.filter((t) => t.convertido && t.estado === 'pronto').at(-1) : undefined;
  const doCorte = foto && atelie.trabalhos.flatMap((t) => (t.cortes && t.imagens.some((i) => i.id === foto.id) ? [t.cortes[t.imagens.findIndex((i) => i.id === foto.id)]] : []))[0];
  const podeMudar = deImagem.some((m) => m.edita), podeAnimar = deVideo.some((m) => m.anima), podeAumentar = atelie.modelos.aumentar?.instaladas === true;
  const pedir = (fazer: PedidoDaTela['fazer'], qual: PedidoDaTela['modelo'], de?: Partida) => {
    setVista('');
    const pedido: PedidoDaTela = { fazer, modelo: qual, descricao: texto.trim(), forma: video ? formaDoVideo : forma, quantas: video || faz ? 1 : Number(quantas), ...(video || faz ? { segundos: duracao } : {}), ...(som?.canta && letra.trim() ? { letra: letra.trim() } : {}), caprichar: caprichar && temIa, ...(de?.de ? { de: de.de } : {}), ...(de?.colada ? { colada: de.colada } : {}) };
    if (ciente) enviar({ tipo: 'atelie', fazer: 'criar', pedido }); else setEspera({ pedido, partida });
  };
  /** Quem desenha as cenas da história: o modelo de imagem de sempre. */
  const desenhista = temIa ? escolherModelo('', config.atelie.modelo, deImagem.map((m) => m.id), false) : null, desenha = narra && filme !== 'nao' && cenas.ligado && desenhista !== null, sugere = roteiro && letras ? quantasCenas(roteiro.trechos) : 0;
  const levaAsCenas = desenha && !atelie.soFrios.includes(desenhista.id) ? (atelie.tempos[desenhista.id] ?? 0) * (Number(cenas.quantas) || sugere) + (atelie.aMais[desenhista.id] ?? 0) : 0;
  // Quem pediu de novo já leu o que deu errado antes.
  const aoPedir = () => { setVista(''); if (falhou) enviar({ tipo: 'atelie', fazer: 'tirar', id: falhou.id }); };
  const narrar = () => { setVista(''); const pedido: PedidoDaTela = { fazer: 'narracao', modelo: 'vozes', descricao: texto.trim(), forma: filme === 'nao' ? 'quadrada' : filme, quantas: 1, vozes: vozes.map((v) => v.id), ...(comTrilha ? { trilha } : {}), ...(filme === 'nao' ? {} : { filme: true as const, ...(desenha ? { cenas: { estilo: cenas.estilo.trim(), ...(cenas.quantas ? { quantas: Number(cenas.quantas) } : {}) } } : { fundos: fundos.map((f) => f.de) }) }), caprichar: false }; if (ciente || !desenha) enviar({ tipo: 'atelie', fazer: 'criar', pedido }); else setEspera({ pedido, partida: null }); };
  const porFundos = async (lista: File[]) => {
    setErro('');
    try { for (const f of lista.slice(0, MAX_FUNDOS - fundos.length)) { const i = await prepararImagem(f); setFundos((x) => [...x, { de: { tipo: 'image/jpeg', dados: i.dados }, mini: i.mini }]); } } catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui abrir essa imagem.'); }
  };
  const mudar = (p: Partida, para: Tipo = tipo) => { setTipo(para); setPartida(p); campo.current?.focus(); };
  const escolher = async (f: File | undefined) => {
    if (!f) return;
    setErro('');
    try { const i = await prepararImagem(f); mudar({ colada: { tipo: 'image/jpeg', dados: i.dados }, mini: i.mini }); } catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui abrir essa imagem.'); }
  };
  const leva = modelo && atelie.tempos[modelo] ? atelie.tempos[modelo] * vezes + (atelie.aMais[modelo] ?? 0) : 0;
  const oQueCriar = <Escolha nome="O que criar" valor={tipo} opcoes={(Object.keys(TEXTOS) as Tipo[]).filter((t) => (t !== 'cortes' && t !== 'fala' && t !== 'converter') || atelie.videos).map((t) => [t, TEXTOS[t].nome] as const)} aoMudar={(t) => { setTipo(t); setComeca(undefined); if (t === 'fala' || t === 'converter') setVista(''); if (t !== 'imagem' && t !== 'video') setPartida(null); }} />;
  const escreve = tipo === 'imagem' && ficha && pedeTexto(texto) ? melhorParaTexto(ficha, partida !== null) : null;
  return (
    <div className="criar-imagem">
      <div className="palco-do-estudio">
        {dita ? <FalaPronta t={dita} aoCortar={(deQual, de) => { setComeca({ video: deQual, de }); setTipo('cortes'); }} /> : convertida ? <ConversaoPronta t={convertida} /> : agora && !foto ? <Nascendo t={agora} atelie={atelie} atras={vivos.length - 1} /> : foto ? <>
          <Pronta c={foto} escolhida={foto.id === vista} />
          <p className="junto">
            {!foto.tipo && <>
              {podeMudar && <button onClick={() => mudar({ de: foto.id, mini: endereco(foto.id) }, 'imagem')}>Mudar esta</button>}
              <button onClick={() => (podeAnimar ? mudar({ de: foto.id, mini: endereco(foto.id) }, 'video') : abrir('modelos'))}>Dar movimento</button>
              <button onClick={() => (podeAumentar ? pedir('aumentar', 'aumentar', { de: foto.id, mini: '' }) : abrir('modelos'))}>Aumentar 4 vezes</button>
            </>}
            {nuvem ? <a href={endereco(foto.id)} download={foto.nome}>Baixar</a> : <><button onClick={() => enviar({ tipo: 'atelie', fazer: 'abrir', id: foto.id })}>Abrir</button><button onClick={() => enviar({ tipo: 'atelie', fazer: 'pasta', id: foto.id })}>Abrir a pasta</button></>}
          </p>
          {doCorte && <TextoDoCorte c={doCorte} />}
        </> : <div className="nada-no-quadro"><p>{corta ? 'De qual vídeo saem os cortes?' : ouve || converte ? 'De qual arquivo?' : narra ? 'O que eu vou narrar?' : temModelo ? 'O que você vai criar?' : 'Falta baixar um modelo'}</p><p>{converte ? `Um vídeo ou um áudio seu muda de formato, fica pequeno para caber no Discord ou no WhatsApp, vira GIF ou vira só o som. Escolha embaixo ou peça na conversa: "${textos.peca}".` : ouve ? `Eu ouço uma vez e faço a legenda, os títulos, a descrição e os capítulos para colar no YouTube, ou acho em que parte você falou de alguma coisa. Escolha embaixo ou peça na conversa: "${textos.peca}".` : corta ? `Uma live, uma aula ou uma gravação comprida vira vídeos curtos, em pé e com legenda, prontos para publicar. Escolha embaixo ou peça na conversa: "${textos.peca}".` : narra ? `Um roteiro, uma história ou uma conversa vira áudio com as minhas vozes, com a legenda do lado, sem pagar por uso. Cole o texto embaixo ou peça na conversa: "${textos.peca}".` : temModelo ? `Tudo é feito ${nuvem ? 'no seu servidor' : 'neste PC'}, sem pagar por uso. Escreva embaixo ou peça na conversa: "${textos.peca}".` : `É ele que cria, ${nuvem ? 'no seu servidor' : 'neste PC'} e sem pagar por uso. Tem do mais leve ao melhor, para imagem, vídeo, música e efeito sonoro, e eu mostro qual roda bem aqui.`}</p>{!temModelo && !narra && !corta && !ouve && !converte && <button className="principal" onClick={() => abrir('modelos')}>Ver os modelos</button>}</div>}
      </div>
      {espera && <div className="aviso-da-nuvem" role="alert">
        <p>{espera.pedido.cenas ? avisoDaNuvem(atelie.maquina, desenhista ? atelie.tempos[desenhista.id] : undefined) : avisoDaNuvem(atelie.maquina, atelie.tempos[espera.pedido.modelo], tipoDo(espera.pedido.fazer))}</p>
        <span className="junto"><button className="principal" onClick={() => { enviar({ tipo: 'atelie', fazer: 'criar', pedido: espera.pedido }); setCiente(true); setEspera(null); }}>Criar assim mesmo</button><button autoFocus onClick={() => { setTexto(espera.pedido.descricao); setLetra(espera.pedido.letra ?? ''); setPartida(espera.partida); setEspera(null); }}>Agora não</button></span>
      </div>}
      {falhou && <p className="falhou" role="alert"><span>{falhou.agora}</span><button onClick={() => enviar({ tipo: 'atelie', fazer: 'tirar', id: falhou.id })}>Ok</button></p>}
      {(atelie.galeria.length > 1 || (agora && atelie.galeria.length > 0)) && <ul className="galeria" aria-label="O que já foi criado">
        {agora && <li><button className="a-que-nasce" aria-pressed={!foto} onClick={() => setVista('')} title="O que está sendo criado"><i aria-hidden="true" /><span>Criando</span></button></li>}
        {atelie.galeria.map((g) => <li key={g.id}><button className={g.tipo} aria-pressed={foto?.id === g.id} aria-label={g.nome} title={g.nome} onClick={() => setVista(g.id)}>{g.tipo === 'som' ? <Icone n="nota" /> : g.tipo === 'video' ? <video src={`${endereco(g.id)}#t=0.5`} preload="metadata" muted tabIndex={-1} aria-hidden="true" /> : <img src={endereco(g.id)} alt="" loading="lazy" decoding="async" />}</button></li>)}
      </ul>}
      {corta && <PedirCortes atelie={atelie} temIa={temIa} naFila={vivos.length > 0} escolha={oQueCriar} aoPedir={aoPedir} comeca={comeca} />}
      {ouve && <PedirFala atelie={atelie} temIa={temIa} naFila={vivos.length > 0} escolha={oQueCriar} aoPedir={aoPedir} />}
      {converte && <PedirConversao atelie={atelie} naFila={vivos.length > 0} escolha={oQueCriar} aoPedir={aoPedir} />}
      {!corta && !ouve && !converte && (temModelo || prontas.length > 0 || atelie.videos) && <form onSubmit={(e) => { e.preventDefault(); if (narra) { if (letras && vozes.length) narrar(); return; } if (modelo && texto.trim()) { pedir(faz ?? (video ? (partida ? 'animar' : 'video') : partida ? 'mudar' : 'criar'), modelo, partida ?? undefined); setTexto(''); setLetra(''); setPartida(null); } }}>
        {partida && <p className="de-partida"><img src={partida.mini} alt="" /><span>{video ? 'Dando movimento a esta imagem' : 'Mudando esta imagem'}</span><button type="button" aria-label="Criar do zero" title="Criar do zero" onClick={() => setPartida(null)}><Icone n="fechar" /></button></p>}
        <textarea ref={campo} rows={narra ? (filme === 'nao' ? 9 : 5) : 3} maxLength={narra ? MAX_NARRACAO : MAX_DESCRICAO} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (narra ? e.ctrlKey || e.metaKey : !e.shiftKey) && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} aria-label={!partida ? textos.campo : video ? 'O que se mexe na foto' : 'O que mudar na imagem'} placeholder={!partida ? textos.exemplo : video ? 'O cabelo balança com o vento e a câmera chega mais perto' : 'Troca o fundo por uma praia no fim da tarde'} />
        {som?.canta && <textarea rows={3} maxLength={MAX_LETRA} value={letra} onChange={(e) => setLetra(e.target.value)} aria-label="Letra da música" placeholder="Letra, se for para cantar. Use uma sua. Vazio: só instrumental" />}
        <div className="ajustes-da-imagem">
          {oQueCriar}
          {narra && vozes.map((v, i) => <label key={i}>{roteiro!.pessoas[i] ?? 'Voz'} <select value={v.id} onChange={(e) => setQuaisVozes(vozes.map((x, j) => (j === i ? Number(e.target.value) : x.id)))}>{prontas.map((x) => <option key={x.id} value={x.id}>{x.nome}{PACOTES.find((p) => p.id === x.pacote) ? `, ${PACOTES.find((p) => p.id === x.pacote)!.nome}` : ''}</option>)}</select></label>)}
          {narra && <label>Sai em <select value={filme} onChange={(e) => setFilme(e.target.value as 'nao' | Forma)}><option value="nao">Áudio</option><option value="em_pe">Vídeo em pé</option><option value="deitada">Vídeo deitado</option><option value="quadrada">Vídeo quadrado</option></select></label>}
          {!partida && !faz && !narra && <Escolha nome="Formato" valor={video ? formaDoVideo : forma} opcoes={FORMAS_DE_IMAGEM.map((f) => [f.id, f.nome] as const)} aoMudar={video ? setFormaDoVideo : setForma} />}
          {faz ? <label>Duração <select value={duracao} onChange={(e) => setDoSom({ ...doSom, [faz]: Number(e.target.value) })}>{DURACOES_DO_SOM[faz].filter((d) => !som || d <= som.maximo).map((d) => <option key={d} value={d}>{duracaoDita(d)}</option>)}</select></label>
            : video ? <label>Duração <select value={segundos} onChange={(e) => setSegundos(Number(e.target.value) as Duracao)}>{DURACOES.map((d) => <option key={d} value={d}>{d} segundos</option>)}</select></label>
            : !partida && !narra && <label>Quantas <select value={quantas} onChange={(e) => setQuantas(e.target.value)}>{Array.from({ length: MAX_DE_UMA_VEZ }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label>}
          {!narra && daqui.length > 1 && <label>Modelo <select value={modelo ?? ''} onChange={(e) => configurar({ atelie: { [tipo === 'imagem' ? 'modelo' : tipo]: e.target.value } })}>{daqui.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>}
          {temIa && !narra && <label title="A IA em uso escreve uma descrição mais completa a partir da sua. Vai só o texto."><input type="checkbox" checked={caprichar} onChange={(e) => setCaprichar(e.target.checked)} /> A IA capricha na descrição</label>}
        </div>
        {narra && musicas.length > 0 && <div className="ajustes-da-imagem da-trilha">
          <label>Música de fundo <select value={comTrilha ? trilha.de : ''} onChange={(e) => setTrilha({ ...trilha, de: e.target.value })}><option value="">Nenhuma</option>{musicas.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
          {comTrilha && <label>Volume dela <select value={trilha.volume} onChange={(e) => setTrilha({ ...trilha, volume: e.target.value as Volume })}>{VOLUMES.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}</select></label>}
        </div>}
        {narra && filme !== 'nao' && temIa && (desenhista ? <label className="desenhar-cenas"><input type="checkbox" checked={cenas.ligado} onChange={(e) => setCenas({ ...cenas, ligado: e.target.checked })} /> Desenhar uma cena para cada parte do texto</label> : <p className="dica-do-texto"><span>Com um modelo de imagem baixado, eu também desenho uma cena para cada parte do texto.</span><button type="button" onClick={() => abrir('modelos')}>Ver os modelos</button></p>)}
        {desenha ? <CenasNovas cenas={cenas} aoMudar={setCenas} sugere={sugere} /> : narra && filme !== 'nao' && <Fundos fundos={fundos} aoMudar={setFundos} galeria={atelie.galeria.filter((g) => !g.tipo)} aoEscolher={() => varias.current?.click()} />}
        {escreve && cabe(escreve, atelie.maquina) !== 'nao' && <p className="dica-do-texto" role="status"><span>O {ficha!.nome} costuma errar palavras. O {escreve.nome} escreve melhor.</span><button type="button" onClick={() => (ids.includes(escreve.id) ? configurar({ atelie: { modelo: escreve.id } }) : abrir('modelos'))}>{ids.includes(escreve.id) ? `Usar o ${escreve.nome}` : 'Ver os modelos'}</button></p>}
        <div className="enviar-imagem">
          <small>{narra ? !prontas.length ? 'Falta baixar as minhas vozes, em Configurações, na aba Voz.' : letras ? `${letras < 900 ? 'Menos de 1 minuto' : `Uns ${quantoDura(letras)}`} de ${filme === 'nao' ? 'áudio' : 'vídeo'}.${filme !== 'nao' && letras > MAX_FILME_S * 15 ? desenha ? ` O vídeo vai até ${MAX_FILME_S / 60} minutos: mande um pedaço de cada vez.` : ` O vídeo vai até ${MAX_FILME_S / 60} minutos: passando disso, fica só o áudio.` : ''}${desenha && !levaAsCenas ? ' Cada cena leva alguns minutos.' : atelie.tempos.vozes || levaAsCenas ? ` Leva uns ${tempo(((atelie.tempos.vozes ?? 0) * texto.length) / 100 + levaAsCenas)}.` : ''}` : 'A voz da conversa continua igual.' : ficha ? [leva ? `Leva uns ${tempo(leva)}.` : '', modeloDeVideo(ficha.id)?.som ? 'Sai com som.' : '', ficha.uso === 'livre' ? '' : usoDito(ficha)].filter(Boolean).join(' ') : !instalados.length ? `Falta baixar um modelo de ${textos.oque}.` : `Nenhum modelo baixado ${video ? 'parte de uma foto' : 'muda fotos'}. Os que fazem isso dizem na aba Modelos.`}{!narra && ficha?.credito && <> <Credito m={ficha} /></>}</small>
          {!narra && !ficha && <button type="button" onClick={() => abrir('modelos')}>Ver os modelos</button>}
          {!faz && !narra && (video ? podeAnimar : podeMudar) && !partida && <button type="button" onClick={() => arquivo.current?.click()}>{video ? 'Partir de uma foto' : 'Mudar uma foto'}</button>}
          <button className="principal" disabled={narra ? !letras || !vozes.length : !modelo || !texto.trim()}>{partida && !video ? 'Mudar' : vivos.length ? 'Pôr na fila' : narra ? 'Narrar' : 'Criar'}</button>
        </div>
        {erro && <small className="ruim" role="alert">{erro}</small>}
        <input ref={varias} type="file" accept="image/*" multiple hidden onChange={(e) => { void porFundos([...e.target.files ?? []]); e.target.value = ''; }} />
        <input ref={arquivo} type="file" accept="image/*" hidden onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ''; }} />
      </form>}
    </div>
  );
}

/** O nome que a licença pede para mostrar onde o modelo é usado. */
const Credito = ({ m }: { m: ModeloDoEstudio }) => m.credito ? <a href={m.credito.link} target="_blank" rel="noreferrer">{m.credito.texto}</a> : null;

function Modelo({ m, atelie, melhor, usando, baixando }: { m: ModeloDoEstudio; atelie: EstadoDoEstudio; melhor: boolean; usando: boolean; baixando: boolean }) {
  const [apagar, setApagar] = useState(false);
  const e = atelie.modelos[m.id];
  if (!e) return null;
  const pedir = (fazer: 'baixar' | 'cancelar' | 'remover') => enviar({ tipo: 'atelie', fazer, modelo: m.id });
  const vai = cabe(m, atelie.maquina), semDisco = !e.instaladas && atelie.livre > 0 && atelie.livre < e.total - e.parcial;
  const botoes = (): ReactNode => {
    if (e.etapa !== 'parado') return <div className="baixando"><progress max={100} value={e.total ? Math.min(100, Math.round((e.feito / e.total) * 100)) : 0} aria-label={`Andamento do download do ${m.nome}`} /><p>{e.etapa === 'baixando' ? `${gigas(e.feito)} de ${gigas(e.total)}` : 'Conferindo o arquivo.'}</p><button onClick={() => pedir('cancelar')}>Pausar</button></div>;
    if (!e.instaladas) return <span className="junto"><button className={melhor ? 'principal' : ''} disabled={baixando || semDisco || vai === 'nao'} onClick={() => pedir('baixar')}>{e.parcial ? `Continuar: faltam ${gigas(e.total - e.parcial)}` : `Baixar, ${gigas(e.total)}`}</button>{e.parcial > 0 && <button disabled={baixando} onClick={() => pedir('remover')}>Descartar</button>}</span>;
    if (apagar) return <span className="junto"><button className="perigo" onClick={() => { setApagar(false); pedir('remover'); }}>Apagar {gigas(e.total)}</button><button onClick={() => setApagar(false)}>Manter</button></span>;
    return <span className="junto">{m.id !== 'aumentar' && (usando ? <b className="em-uso">Em uso</b> : <button onClick={() => configurar({ atelie: { [modeloDeVideo(m.id) ? 'video' : modeloDeSom(m.id)?.faz ?? 'modelo']: m.id } })}>Usar este</button>)}<button disabled={baixando} onClick={() => setApagar(true)}>Remover</button></span>;
  };
  return (
    <li className={`modelo-do-estudio ${vai}`}>
      <h4>{m.nome}{melhor && <em>Recomendado para esta máquina</em>}</h4>
      <p>{m.dica}</p>
      <p className="cabe">{cabeDito(m, atelie.maquina)}</p>
      {botoes()}
      {semDisco && <small className="ruim">Falta espaço no disco: tem {gigas(atelie.livre)} livres.</small>}
      {e.erro && <small className="ruim">{e.erro}</small>}
      <small>{usoDito(m)} <a href={m.link} target="_blank" rel="noreferrer">{m.licenca}</a>{m.credito && <>. <Credito m={m} /></>}</small>
    </li>
  );
}

function Modelos({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const { maquina } = atelie, melhores: unknown[] = [recomendado(maquina), recomendadoDeVideo(maquina), recomendadoDeSom(maquina, 'musica'), recomendadoDeSom(maquina, 'efeito')], baixando = Object.values(atelie.modelos).some((e) => e && e.etapa !== 'parado');
  const tem = [...MODELOS_DE_IMAGEM, ...MODELOS_DE_VIDEO, ...MODELOS_DE_SOM].filter((m) => atelie.modelos[m.id]?.instaladas).map((m) => m.id);
  const emUso: unknown[] = [escolherModelo('', config.atelie.modelo, tem, false)?.id, escolherModeloDeVideo('', config.atelie.video, tem, false)?.id, ...(['musica', 'efeito'] as const).map((faz) => escolherModeloDeSom('', config.atelie[faz], tem, faz, false)?.id)];
  const linha = (m: ModeloDoEstudio) => <Modelo key={m.id} m={m} atelie={atelie} melhor={melhores.includes(m.id)} usando={emUso.includes(m.id)} baixando={baixando} />;
  return (
    <div className="quadro modelos-do-estudio">
      <p className="a-maquina">{[maquina.placa ? `${maquina.placa}${maquina.placaMb ? `, ${Math.round(maquina.placaMb / 1024)} GB` : ''}` : 'Sem placa de vídeo', maquina.ramMb ? `${Math.round(maquina.ramMb / 1024)} GB de memória` : '', atelie.livre ? `${gigas(atelie.livre)} livres no disco` : ''].filter(Boolean).join(' · ')}</p>
      {nuvem && <p className="aviso-da-nuvem">Estes são os números do seu servidor. Servidor comum não tem placa de vídeo: criar demora muito mais, e se não der é porque a máquina é fraca para isso. No PC, com placa de vídeo, uma imagem sai em segundos e um vídeo em alguns minutos.</p>}
      <section aria-label="Para criar imagens"><h3>Para criar imagens, do mais simples ao melhor</h3><ul>{MODELOS_DE_IMAGEM.map(linha)}</ul></section>
      <section aria-label="Para criar vídeos"><h3>Para criar vídeos, do mais simples ao melhor</h3><ul>{MODELOS_DE_VIDEO.map(linha)}</ul></section>
      <section aria-label="Para criar músicas"><h3>Para criar músicas, do mais simples ao melhor</h3><ul>{MODELOS_DE_SOM.filter((m) => m.faz === 'musica').map(linha)}</ul></section>
      <section aria-label="Para criar efeitos sonoros"><h3>Para criar efeitos sonoros, do mais simples ao melhor</h3><ul>{MODELOS_DE_SOM.filter((m) => m.faz === 'efeito').map(linha)}</ul></section>
      <section aria-label="Para aumentar imagens"><h3>Para aumentar imagens</h3><ul>{linha(AUMENTAR)}</ul></section>
      <Campo nome="Pasta dos modelos" dica="Eles são grandes. Se o disco do sistema estiver cheio, ponha o caminho de uma pasta em outro disco antes de baixar. O que já foi baixado não muda de lugar sozinho.">
        <Texto valor={config.atelie.pasta} aoSalvar={(pasta) => configurar({ atelie: { pasta: pasta.trim().replace(/^"|"$/g, '') } })} placeholder={atelie.pasta} spellCheck={false} disabled={baixando} />
      </Campo>
    </div>
  );
}

/** Criar imagens, vídeos e sons com um modelo que roda na própria máquina, ao lado da conversa. */
export function Estudio({ ver }: { ver: Aba }) {
  const atelie = useEstado((s) => s.retrato?.atelie);
  useEffect(() => { enviar({ tipo: 'atelie', fazer: 'olhar' }); }, []);
  if (!atelie) return null;
  return (
    <section className="previa acompanhar" aria-label="Estúdio">
      <header>
        <div role="tablist" aria-label="Estúdio">
          <button role="tab" aria-selected={ver === 'criar'} onClick={() => abrir('criar')}>Criar</button>
          <button role="tab" aria-selected={ver === 'modelos'} onClick={() => abrir('modelos')}>Modelos</button>
        </div>
        <button aria-label="Fechar" title="Fechar" onClick={() => abrir('')}><Icone n="fechar" /></button>
      </header>
      {ver === 'criar' ? <Criar atelie={atelie} /> : <Modelos atelie={atelie} />}
    </section>
  );
}
