import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AUMENTAR, cabe, cabeDito, DURACOES, escolherModelo, escolherModeloDeVideo, fazVideo, FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MODELOS_DE_IMAGEM, MODELOS_DE_VIDEO, modeloDeVideo, recomendado, recomendadoDeVideo, usoDito, type Criacao, type Duracao, type EstadoDoEstudio, type Forma, type ModeloDoEstudio, type PedidoDaTela, type TrabalhoDoEstudio } from '../../nucleo/atelie';
import { avisoDaNuvem } from '../../nucleo/ferramentas/atelie';
import { configurar, enviar, useEstado } from '../estado';
import { prepararImagem } from '../imagem';
import { Icone } from './Icones';
import { Campo, Escolha, gigas, Texto } from './Pecas';

type Aba = 'criar' | 'modelos';
const abrir = (atelie: Aba | ''): void => useEstado.setState({ atelie, ...(atelie ? { previa: null, acompanhar: '' } : {}) });
const VIVOS = new Set<TrabalhoDoEstudio['estado']>(['fila', 'esperando', 'rodando']);
const endereco = (id: string): string => `/estudio/${id}`;
const tempo = (s: number): string => (s < 55 ? `${Math.max(5, Math.round(s / 5) * 5)} segundos` : s < 90 ? '1 minuto' : `${Math.round(s / 60)} minutos`);

export function BotaoEstudio() {
  const atelie = useEstado((s) => s.retrato?.atelie);
  const visto = useEstado((s) => s.atelie);
  if (!atelie?.existe) return null;
  const agora = atelie.trabalhos.find((t) => VIVOS.has(t.estado)), criando = agora !== undefined, nome = agora ? `Estúdio: criando ${fazVideo(agora.fazer) ? 'um vídeo' : 'uma imagem'}` : 'Estúdio: criar imagens e vídeos';
  return <button className={`botao-estudio${criando ? ' criando' : ''}`} aria-label={nome} title={nome} aria-pressed={visto !== ''} onClick={() => abrir(visto ? '' : 'criar')}><Icone n="arte" /></button>;
}

/** O que está nascendo agora: a imagem ou o vídeo se formando, quanto falta e como parar. */
function Nascendo({ t, atelie, atras }: { t: TrabalhoDoEstudio; atelie: EstadoDoEstudio; atras: number }) {
  const leva = atelie.tempos[t.modelo], falta = leva && t.estado === 'rodando' && t.feito > 0 ? leva * t.vezes * (1 - t.feito) : 0, oque = fazVideo(t.fazer) ? 'O vídeo' : 'A imagem';
  return (
    <div className="nascendo">
      {t.previa ? <img src={endereco(t.previa)} alt={`${oque} ainda se formando`} /> : <div className="sem-previa" aria-hidden="true" />}
      <div className="quanto-falta" role="status">
        <p><b>{t.agora}</b>{t.estado === 'rodando' && t.feito > 0 && ` ${Math.round(t.feito * 100)}%`}{falta > 4 && `, faltam uns ${tempo(falta)}`}</p>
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
  // O que acabou de sair toca mudo: a pessoa pode estar gravando. Quando é ela que escolhe, vem com som.
  return c.tipo === 'video' ? <video key={c.id} src={endereco(c.id)} controls autoPlay loop playsInline muted={!escolhida} aria-label={c.nome} /> : <img key={c.id} src={endereco(c.id)} alt={c.nome} />;
}

interface Partida { de?: string; colada?: PedidoDaTela['colada']; mini: string }

function Criar({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const temIa = config.cerebro !== 'comandos';
  const [tipo, setTipo] = useState<'imagem' | 'video'>('imagem'), video = tipo === 'video';
  const [texto, setTexto] = useState(''), [forma, setForma] = useState<Forma>('quadrada'), [formaDoVideo, setFormaDoVideo] = useState<Forma>('deitada'), [segundos, setSegundos] = useState<Duracao>(5), [quantas, setQuantas] = useState('1'), [caprichar, setCaprichar] = useState(true);
  const [vista, setVista] = useState(''), [partida, setPartida] = useState<Partida | null>(null), [erro, setErro] = useState('');
  /** No servidor, a primeira criação depois de abrir o Estúdio avisa que demora e espera o sim. */
  const [ciente, setCiente] = useState(!nuvem), [espera, setEspera] = useState<{ pedido: PedidoDaTela; partida: Partida | null } | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null);
  const deImagem = MODELOS_DE_IMAGEM.filter((m) => atelie.modelos[m.id]?.instaladas), deVideo = MODELOS_DE_VIDEO.filter((m) => atelie.modelos[m.id]?.instaladas);
  const instalados: ModeloDoEstudio[] = video ? deVideo : deImagem, daqui = video ? deVideo.filter((m) => !partida || m.anima) : deImagem.filter((m) => !partida || m.edita), ids = daqui.map((m) => m.id);
  const ficha = video ? escolherModeloDeVideo('', config.atelie.video, ids, partida !== null) : escolherModelo('', config.atelie.modelo, ids, partida !== null), modelo = ficha?.id;
  const vivos = atelie.trabalhos.filter((t) => VIVOS.has(t.estado)), agora = vivos.find((t) => t.estado !== 'fila') ?? vivos[0];
  const falhou = atelie.trabalhos.filter((t) => t.estado === 'erro').at(-1);
  const foto = atelie.galeria.find((g) => g.id === vista) ?? (agora ? undefined : atelie.galeria[0]);
  const podeMudar = deImagem.some((m) => m.edita), podeAnimar = deVideo.some((m) => m.anima), podeAumentar = atelie.modelos.aumentar?.instaladas === true;
  const pedir = (fazer: PedidoDaTela['fazer'], qual: PedidoDaTela['modelo'], de?: Partida) => {
    setVista('');
    const pedido: PedidoDaTela = { fazer, modelo: qual, descricao: texto.trim(), forma: video ? formaDoVideo : forma, quantas: video ? 1 : Number(quantas), ...(video ? { segundos } : {}), caprichar: caprichar && temIa, ...(de?.de ? { de: de.de } : {}), ...(de?.colada ? { colada: de.colada } : {}) };
    if (ciente) enviar({ tipo: 'atelie', fazer: 'criar', pedido }); else setEspera({ pedido, partida });
  };
  const mudar = (p: Partida, para = tipo) => { setTipo(para); setPartida(p); campo.current?.focus(); };
  const escolher = async (f: File | undefined) => {
    if (!f) return;
    setErro('');
    try { const i = await prepararImagem(f); mudar({ colada: { tipo: 'image/jpeg', dados: i.dados }, mini: i.mini }); } catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui abrir essa imagem.'); }
  };
  const leva = modelo && atelie.tempos[modelo];
  return (
    <div className="criar-imagem">
      <div className="palco-do-estudio">
        {agora && !foto ? <Nascendo t={agora} atelie={atelie} atras={vivos.length - 1} /> : foto ? <>
          <Pronta c={foto} escolhida={foto.id === vista} />
          <p className="junto">
            {foto.tipo !== 'video' && <>
              {podeMudar && <button onClick={() => mudar({ de: foto.id, mini: endereco(foto.id) }, 'imagem')}>Mudar esta</button>}
              <button onClick={() => (podeAnimar ? mudar({ de: foto.id, mini: endereco(foto.id) }, 'video') : abrir('modelos'))}>Dar movimento</button>
              <button onClick={() => (podeAumentar ? pedir('aumentar', 'aumentar', { de: foto.id, mini: '' }) : abrir('modelos'))}>Aumentar 4 vezes</button>
            </>}
            {nuvem ? <a href={endereco(foto.id)} download={foto.nome}>Baixar</a> : <><button onClick={() => enviar({ tipo: 'atelie', fazer: 'abrir', id: foto.id })}>Abrir</button><button onClick={() => enviar({ tipo: 'atelie', fazer: 'pasta', id: foto.id })}>Abrir a pasta</button></>}
          </p>
        </> : <div className="nada-no-quadro"><p>{deImagem.length + deVideo.length ? 'O que você vai criar?' : 'Falta baixar um modelo'}</p><p>{deImagem.length + deVideo.length ? `Tudo é feito ${nuvem ? 'no seu servidor' : 'neste PC'}, sem pagar por uso. Escreva embaixo ou peça na conversa: "cria ${video ? 'um vídeo' : 'uma imagem'} de um gato astronauta".` : `É ele que cria, ${nuvem ? 'no seu servidor' : 'neste PC'} e sem pagar por uso. Tem do mais leve ao melhor, para imagem e para vídeo, e eu mostro qual roda bem aqui.`}</p>{!(deImagem.length + deVideo.length) && <button className="principal" onClick={() => abrir('modelos')}>Ver os modelos</button>}</div>}
      </div>
      {espera && <div className="aviso-da-nuvem" role="alert">
        <p>{avisoDaNuvem(atelie.maquina, atelie.tempos[espera.pedido.modelo], fazVideo(espera.pedido.fazer))}</p>
        <span className="junto"><button className="principal" onClick={() => { enviar({ tipo: 'atelie', fazer: 'criar', pedido: espera.pedido }); setCiente(true); setEspera(null); }}>Criar assim mesmo</button><button autoFocus onClick={() => { setTexto(espera.pedido.descricao); setPartida(espera.partida); setEspera(null); }}>Agora não</button></span>
      </div>}
      {falhou && <p className="falhou" role="alert"><span>{falhou.agora}</span><button onClick={() => enviar({ tipo: 'atelie', fazer: 'tirar', id: falhou.id })}>Ok</button></p>}
      {(atelie.galeria.length > 1 || (agora && atelie.galeria.length > 0)) && <ul className="galeria" aria-label="O que já foi criado">
        {agora && <li><button className="a-que-nasce" aria-pressed={!foto} onClick={() => setVista('')} title="O que está sendo criado"><i aria-hidden="true" /><span>Criando</span></button></li>}
        {atelie.galeria.map((g) => <li key={g.id}><button className={g.tipo} aria-pressed={foto?.id === g.id} aria-label={g.nome} title={g.nome} onClick={() => setVista(g.id)}>{g.tipo === 'video' ? <video src={`${endereco(g.id)}#t=0.5`} preload="metadata" muted tabIndex={-1} aria-hidden="true" /> : <img src={endereco(g.id)} alt="" loading="lazy" decoding="async" />}</button></li>)}
      </ul>}
      {deImagem.length + deVideo.length > 0 && <form onSubmit={(e) => { e.preventDefault(); if (modelo && texto.trim()) { pedir(video ? (partida ? 'animar' : 'video') : partida ? 'mudar' : 'criar', modelo, partida ?? undefined); setTexto(''); setPartida(null); } }}>
        {partida && <p className="de-partida"><img src={partida.mini} alt="" /><span>{video ? 'Dando movimento a esta imagem' : 'Mudando esta imagem'}</span><button type="button" aria-label="Criar do zero" title="Criar do zero" onClick={() => setPartida(null)}><Icone n="fechar" /></button></p>}
        <textarea ref={campo} rows={3} maxLength={MAX_DESCRICAO} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} aria-label={video ? (partida ? 'O que se mexe na foto' : 'Descrição do vídeo') : partida ? 'O que mudar na imagem' : 'Descrição da imagem'} placeholder={video ? (partida ? 'O cabelo balança com o vento e a câmera chega mais perto' : 'Um barco de papel descendo a rua na chuva, câmera baixa acompanhando') : partida ? 'Troca o fundo por uma praia no fim da tarde' : 'Um gato laranja de óculos lendo jornal na padaria, foto com luz da manhã'} />
        <div className="ajustes-da-imagem">
          <Escolha nome="O que criar" valor={tipo} opcoes={[['imagem', 'Imagem'], ['video', 'Vídeo']] as const} aoMudar={setTipo} />
          {!partida && <Escolha nome="Formato" valor={video ? formaDoVideo : forma} opcoes={FORMAS_DE_IMAGEM.map((f) => [f.id, f.nome] as const)} aoMudar={video ? setFormaDoVideo : setForma} />}
          {video ? <label>Duração <select value={segundos} onChange={(e) => setSegundos(Number(e.target.value) as Duracao)}>{DURACOES.map((d) => <option key={d} value={d}>{d} segundos</option>)}</select></label>
            : !partida && <label>Quantas <select value={quantas} onChange={(e) => setQuantas(e.target.value)}>{Array.from({ length: MAX_DE_UMA_VEZ }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label>}
          {daqui.length > 1 && <label>Modelo <select value={modelo ?? ''} onChange={(e) => configurar({ atelie: video ? { video: e.target.value } : { modelo: e.target.value } })}>{daqui.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>}
          {temIa && <label title="A IA em uso escreve uma descrição mais completa a partir da sua. Vai só o texto."><input type="checkbox" checked={caprichar} onChange={(e) => setCaprichar(e.target.checked)} /> A IA capricha na descrição</label>}
        </div>
        <div className="enviar-imagem">
          <small>{ficha ? [leva ? `Leva uns ${tempo(leva * (video ? segundos : partida ? 1 : Number(quantas)))}.` : '', modeloDeVideo(ficha.id)?.som ? 'Sai com som.' : '', ficha.uso === 'livre' ? '' : usoDito(ficha)].filter(Boolean).join(' ') : !instalados.length ? `Falta baixar um modelo de ${video ? 'vídeo' : 'imagem'}.` : `Nenhum modelo baixado ${video ? 'parte de uma foto' : 'muda fotos'}. Os que fazem isso dizem na aba Modelos.`}</small>
          {!ficha && <button type="button" onClick={() => abrir('modelos')}>Ver os modelos</button>}
          {(video ? podeAnimar : podeMudar) && !partida && <button type="button" onClick={() => arquivo.current?.click()}>{video ? 'Partir de uma foto' : 'Mudar uma foto'}</button>}
          <button className="principal" disabled={!modelo || !texto.trim()}>{partida && !video ? 'Mudar' : vivos.length ? 'Pôr na fila' : 'Criar'}</button>
        </div>
        {erro && <small className="ruim" role="alert">{erro}</small>}
        <input ref={arquivo} type="file" accept="image/*" hidden onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ''; }} />
      </form>}
    </div>
  );
}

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
    return <span className="junto">{m.id !== 'aumentar' && (usando ? <b className="em-uso">Em uso</b> : <button onClick={() => configurar({ atelie: modeloDeVideo(m.id) ? { video: m.id } : { modelo: m.id } })}>Usar este</button>)}<button disabled={baixando} onClick={() => setApagar(true)}>Remover</button></span>;
  };
  return (
    <li className={`modelo-do-estudio ${vai}`}>
      <h4>{m.nome}{melhor && <em>Recomendado para esta máquina</em>}</h4>
      <p>{m.dica}</p>
      <p className="cabe">{cabeDito(m, atelie.maquina)}</p>
      {botoes()}
      {semDisco && <small className="ruim">Falta espaço no disco: tem {gigas(atelie.livre)} livres.</small>}
      {e.erro && <small className="ruim">{e.erro}</small>}
      <small>{usoDito(m)} <a href={m.link} target="_blank" rel="noreferrer">{m.licenca}</a></small>
    </li>
  );
}

function Modelos({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const { maquina } = atelie, melhores: unknown[] = [recomendado(maquina), recomendadoDeVideo(maquina)], baixando = Object.values(atelie.modelos).some((e) => e && e.etapa !== 'parado');
  const tem = [...MODELOS_DE_IMAGEM, ...MODELOS_DE_VIDEO].filter((m) => atelie.modelos[m.id]?.instaladas).map((m) => m.id);
  const emUso: unknown[] = [escolherModelo('', config.atelie.modelo, tem, false)?.id, escolherModeloDeVideo('', config.atelie.video, tem, false)?.id];
  const linha = (m: ModeloDoEstudio) => <Modelo key={m.id} m={m} atelie={atelie} melhor={melhores.includes(m.id)} usando={emUso.includes(m.id)} baixando={baixando} />;
  return (
    <div className="quadro modelos-do-estudio">
      <p className="a-maquina">{[maquina.placa ? `${maquina.placa}${maquina.placaMb ? `, ${Math.round(maquina.placaMb / 1024)} GB` : ''}` : 'Sem placa de vídeo', maquina.ramMb ? `${Math.round(maquina.ramMb / 1024)} GB de memória` : '', atelie.livre ? `${gigas(atelie.livre)} livres no disco` : ''].filter(Boolean).join(' · ')}</p>
      {nuvem && <p className="aviso-da-nuvem">Estes são os números do seu servidor. Servidor comum não tem placa de vídeo: criar demora muito mais, e se não der é porque a máquina é fraca para isso. No PC, com placa de vídeo, uma imagem sai em segundos e um vídeo em alguns minutos.</p>}
      <section aria-label="Para criar imagens"><h3>Para criar imagens, do mais simples ao melhor</h3><ul>{MODELOS_DE_IMAGEM.map(linha)}</ul></section>
      <section aria-label="Para criar vídeos"><h3>Para criar vídeos, do mais simples ao melhor</h3><ul>{MODELOS_DE_VIDEO.map(linha)}</ul></section>
      <section aria-label="Para aumentar imagens"><h3>Para aumentar imagens</h3><ul>{linha(AUMENTAR)}</ul></section>
      <Campo nome="Pasta dos modelos" dica="Eles são grandes. Se o disco do sistema estiver cheio, ponha o caminho de uma pasta em outro disco antes de baixar. O que já foi baixado não muda de lugar sozinho.">
        <Texto valor={config.atelie.pasta} aoSalvar={(pasta) => configurar({ atelie: { pasta: pasta.trim().replace(/^"|"$/g, '') } })} placeholder={atelie.pasta} spellCheck={false} disabled={baixando} />
      </Campo>
    </div>
  );
}

/** Criar imagens e vídeos com um modelo que roda na própria máquina, ao lado da conversa. */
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
