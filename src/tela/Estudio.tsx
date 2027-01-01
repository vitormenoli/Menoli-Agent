import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AUMENTAR, CABE, cabe, escolherModelo, FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MODELOS_DE_IMAGEM, recomendado, USOS, type EstadoDoEstudio, type Forma, type ModeloDoEstudio, type PedidoDaTela, type TrabalhoDoEstudio } from '../../nucleo/atelie';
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
  const criando = atelie.trabalhos.some((t) => VIVOS.has(t.estado)), nome = criando ? 'Estúdio: criando uma imagem' : 'Estúdio: criar imagens';
  return <button className={`botao-estudio${criando ? ' criando' : ''}`} aria-label={nome} title={nome} aria-pressed={visto !== ''} onClick={() => abrir(visto ? '' : 'criar')}><Icone n="arte" /></button>;
}

/** O que está nascendo agora: a imagem se formando, quanto falta e como parar. */
function Nascendo({ t, atelie, atras }: { t: TrabalhoDoEstudio; atelie: EstadoDoEstudio; atras: number }) {
  const porImagem = atelie.tempos[t.modelo], falta = porImagem && t.estado === 'rodando' && t.feito > 0 ? porImagem * (1 - t.feito) : 0;
  return (
    <div className="nascendo">
      {t.previa ? <img src={endereco(t.previa)} alt="A imagem ainda se formando" /> : <div className="sem-previa" aria-hidden="true" />}
      <div className="quanto-falta" role="status">
        <p><b>{t.agora}</b>{t.estado === 'rodando' && t.feito > 0 && ` ${Math.round(t.feito * 100)}%`}{falta > 4 && `, faltam uns ${tempo(falta)}`}</p>
        {t.estado === 'rodando' && <progress max={100} value={t.feito > 0 ? Math.round(t.feito * 100) : undefined} aria-label="Andamento da imagem" />}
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

interface Partida { de?: string; colada?: PedidoDaTela['colada']; mini: string }

function Criar({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const temIa = config.cerebro !== 'comandos';
  const [texto, setTexto] = useState(''), [forma, setForma] = useState<Forma>('quadrada'), [quantas, setQuantas] = useState('1'), [caprichar, setCaprichar] = useState(true);
  const [vista, setVista] = useState(''), [partida, setPartida] = useState<Partida | null>(null), [erro, setErro] = useState('');
  /** No servidor, a primeira criação depois de abrir o Estúdio avisa que demora e espera o sim. */
  const [ciente, setCiente] = useState(!nuvem), [espera, setEspera] = useState<{ pedido: PedidoDaTela; partida: Partida | null } | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null);
  const instalados = MODELOS_DE_IMAGEM.filter((m) => atelie.modelos[m.id]?.instaladas), daqui = instalados.filter((m) => !partida || m.edita);
  const ficha = escolherModelo('', config.atelie.modelo, daqui.map((m) => m.id), partida !== null), modelo = ficha?.id;
  const vivos = atelie.trabalhos.filter((t) => VIVOS.has(t.estado)), agora = vivos.find((t) => t.estado !== 'fila') ?? vivos[0];
  const falhou = atelie.trabalhos.filter((t) => t.estado === 'erro').at(-1);
  const foto = atelie.galeria.find((g) => g.id === vista) ?? (agora ? undefined : atelie.galeria[0]);
  const podeMudar = instalados.some((m) => m.edita), podeAumentar = atelie.modelos.aumentar?.instaladas === true;
  const pedir = (fazer: PedidoDaTela['fazer'], qual: PedidoDaTela['modelo'], de?: Partida) => {
    setVista('');
    const pedido: PedidoDaTela = { fazer, modelo: qual, descricao: texto.trim(), forma, quantas: Number(quantas), caprichar: caprichar && temIa, ...(de?.de ? { de: de.de } : {}), ...(de?.colada ? { colada: de.colada } : {}) };
    if (ciente) enviar({ tipo: 'atelie', fazer: 'criar', pedido }); else setEspera({ pedido, partida });
  };
  const mudar = (p: Partida) => { setPartida(p); campo.current?.focus(); };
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
          <img key={foto.id} src={endereco(foto.id)} alt={foto.nome} />
          <p className="junto">
            {podeMudar && <button onClick={() => mudar({ de: foto.id, mini: endereco(foto.id) })}>Mudar esta</button>}
            <button onClick={() => (podeAumentar ? pedir('aumentar', 'aumentar', { de: foto.id, mini: '' }) : abrir('modelos'))}>Aumentar 4 vezes</button>
            {nuvem ? <a href={endereco(foto.id)} download={foto.nome}>Baixar</a> : <><button onClick={() => enviar({ tipo: 'atelie', fazer: 'abrir', id: foto.id })}>Abrir</button><button onClick={() => enviar({ tipo: 'atelie', fazer: 'pasta', id: foto.id })}>Abrir a pasta</button></>}
          </p>
        </> : <div className="nada-no-quadro"><p>{instalados.length ? 'O que você vai criar?' : 'Falta baixar um modelo'}</p><p>{instalados.length ? `A imagem é feita ${nuvem ? 'no seu servidor' : 'neste PC'}, sem pagar por uso. Escreva embaixo ou peça na conversa: "cria uma imagem de um gato astronauta".` : `É ele que desenha, ${nuvem ? 'no seu servidor' : 'neste PC'} e sem pagar por uso. Tem do mais leve ao melhor, e eu mostro qual roda bem aqui.`}</p>{!instalados.length && <button className="principal" onClick={() => abrir('modelos')}>Ver os modelos</button>}</div>}
      </div>
      {espera && <div className="aviso-da-nuvem" role="alert">
        <p>{avisoDaNuvem(atelie.maquina, atelie.tempos[espera.pedido.modelo])}</p>
        <span className="junto"><button className="principal" onClick={() => { enviar({ tipo: 'atelie', fazer: 'criar', pedido: espera.pedido }); setCiente(true); setEspera(null); }}>Criar assim mesmo</button><button autoFocus onClick={() => { setTexto(espera.pedido.descricao); setPartida(espera.partida); setEspera(null); }}>Agora não</button></span>
      </div>}
      {falhou && <p className="falhou" role="alert"><span>{falhou.agora}</span><button onClick={() => enviar({ tipo: 'atelie', fazer: 'tirar', id: falhou.id })}>Ok</button></p>}
      {(atelie.galeria.length > 1 || (agora && atelie.galeria.length > 0)) && <ul className="galeria" aria-label="Imagens criadas">
        {agora && <li><button className="a-que-nasce" aria-pressed={!foto} onClick={() => setVista('')} title="A que está sendo criada"><i aria-hidden="true" /><span>Criando</span></button></li>}
        {atelie.galeria.map((g) => <li key={g.id}><button aria-pressed={foto?.id === g.id} aria-label={g.nome} title={g.nome} onClick={() => setVista(g.id)}><img src={endereco(g.id)} alt="" loading="lazy" decoding="async" /></button></li>)}
      </ul>}
      {instalados.length > 0 && <form onSubmit={(e) => { e.preventDefault(); if (modelo && texto.trim()) { pedir(partida ? 'mudar' : 'criar', modelo, partida ?? undefined); setTexto(''); setPartida(null); } }}>
        {partida && <p className="de-partida"><img src={partida.mini} alt="" /><span>Mudando esta imagem</span><button type="button" aria-label="Criar do zero" title="Criar do zero" onClick={() => setPartida(null)}><Icone n="fechar" /></button></p>}
        <textarea ref={campo} rows={3} maxLength={MAX_DESCRICAO} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} aria-label={partida ? 'O que mudar na imagem' : 'Descrição da imagem'} placeholder={partida ? 'Troca o fundo por uma praia no fim da tarde' : 'Um gato laranja de óculos lendo jornal na padaria, foto com luz da manhã'} />
        <div className="ajustes-da-imagem">
          {!partida && <><Escolha nome="Formato" valor={forma} opcoes={FORMAS_DE_IMAGEM.map((f) => [f.id, f.nome] as const)} aoMudar={setForma} />
            <label>Quantas <select value={quantas} onChange={(e) => setQuantas(e.target.value)}>{Array.from({ length: MAX_DE_UMA_VEZ }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label></>}
          {daqui.length > 1 && <label>Modelo <select value={modelo ?? ''} onChange={(e) => configurar({ atelie: { modelo: e.target.value } })}>{daqui.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>}
          {temIa && <label title="A IA em uso escreve uma descrição mais completa a partir da sua. Vai só o texto."><input type="checkbox" checked={caprichar} onChange={(e) => setCaprichar(e.target.checked)} /> A IA capricha na descrição</label>}
        </div>
        <div className="enviar-imagem">
          <small>{ficha ? [leva ? `Leva uns ${tempo(leva * (partida ? 1 : Number(quantas)))}.` : '', ficha.uso === 'livre' ? '' : USOS[ficha.uso]].filter(Boolean).join(' ') : 'Nenhum modelo baixado muda fotos. Os que mudam dizem isso na aba Modelos.'}</small>
          {podeMudar && !partida && <button type="button" onClick={() => arquivo.current?.click()}>Mudar uma foto</button>}
          <button className="principal" disabled={!modelo || !texto.trim()}>{partida ? 'Mudar' : vivos.length ? 'Pôr na fila' : 'Criar'}</button>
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
    return <span className="junto">{m.id !== 'aumentar' && (usando ? <b className="em-uso">Em uso</b> : <button onClick={() => configurar({ atelie: { modelo: m.id } })}>Usar este</button>)}<button disabled={baixando} onClick={() => setApagar(true)}>Remover</button></span>;
  };
  return (
    <li className={`modelo-do-estudio ${vai}`}>
      <h4>{m.nome}{melhor && <em>Recomendado para esta máquina</em>}</h4>
      <p>{m.dica}</p>
      <p className="cabe">{CABE[vai]}</p>
      {botoes()}
      {semDisco && <small className="ruim">Falta espaço no disco: tem {gigas(atelie.livre)} livres.</small>}
      {e.erro && <small className="ruim">{e.erro}</small>}
      <small>{USOS[m.uso]} <a href={m.link} target="_blank" rel="noreferrer">{m.licenca}</a></small>
    </li>
  );
}

function Modelos({ atelie }: { atelie: EstadoDoEstudio }) {
  const config = useEstado((s) => s.retrato!.config), nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const { maquina } = atelie, melhor = recomendado(maquina), baixando = Object.values(atelie.modelos).some((e) => e && e.etapa !== 'parado');
  const emUso = escolherModelo('', config.atelie.modelo, MODELOS_DE_IMAGEM.filter((m) => atelie.modelos[m.id]?.instaladas).map((m) => m.id), false)?.id;
  const linha = (m: ModeloDoEstudio) => <Modelo key={m.id} m={m} atelie={atelie} melhor={m.id === melhor} usando={m.id === emUso} baixando={baixando} />;
  return (
    <div className="quadro modelos-do-estudio">
      <p className="a-maquina">{[maquina.placa ? `${maquina.placa}${maquina.placaMb ? `, ${Math.round(maquina.placaMb / 1024)} GB` : ''}` : 'Sem placa de vídeo', maquina.ramMb ? `${Math.round(maquina.ramMb / 1024)} GB de memória` : '', atelie.livre ? `${gigas(atelie.livre)} livres no disco` : ''].filter(Boolean).join(' · ')}</p>
      {nuvem && <p className="aviso-da-nuvem">Estes são os números do seu servidor. Servidor comum não tem placa de vídeo: criar demora muito mais, e se não der é porque a máquina é fraca para isso. No PC, com placa de vídeo, sai em segundos ou poucos minutos.</p>}
      <section aria-label="Para criar"><h3>Para criar, do mais simples ao melhor</h3><ul>{MODELOS_DE_IMAGEM.map(linha)}</ul></section>
      <section aria-label="Para aumentar"><h3>Para aumentar</h3><ul>{linha(AUMENTAR)}</ul></section>
      <Campo nome="Pasta dos modelos" dica="Eles são grandes. Se o disco do sistema estiver cheio, ponha o caminho de uma pasta em outro disco antes de baixar. O que já foi baixado não muda de lugar sozinho.">
        <Texto valor={config.atelie.pasta} aoSalvar={(pasta) => configurar({ atelie: { pasta: pasta.trim().replace(/^"|"$/g, '') } })} placeholder={atelie.pasta} spellCheck={false} disabled={baixando} />
      </Campo>
    </div>
  );
}

/** Criar e mudar imagens com um modelo que roda na própria máquina, ao lado da conversa. */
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
