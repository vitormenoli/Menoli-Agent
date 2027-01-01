import { GastoComIa } from './GastoComIa';
import { LETRA_DO_APP } from '../../nucleo/ajustes';
import { ENDERECO_DO_ESCRITORIO, enderecoDoEscritorio } from '../../nucleo/escritorio';
import { MEMORIA_MB, PACOTES, pacoteDaVoz, VOZ_LEVE_PADRAO, VOZES, type Pacote, type PacoteId } from '../../nucleo/vozes';
import { LETRA_DA_LEGENDA, VOLTA_DOS_MONITORES } from '../../nucleo/legenda';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { SUGESTOES_SEM_CENSURA, vozQueSai } from '../../nucleo/semCensura';
import { acessoTotal, tudoLiberado } from '../../nucleo/autonomo';
import { minutosDitos } from '../../nucleo/captura';
import { EscolherAutonomo } from './Autonomo';
import { ehModeloDeVoz, PROVEDOR_VOZ_GOOGLE, VOZES_GOOGLE } from '../../nucleo/vozGoogle';
import { MINUTOS_POR_CONVERSA, PROVEDOR_AO_VIVO } from '../../nucleo/aoVivo';
import { ehDireto, JEITOS, MAX_JEITO } from '../../nucleo/personalidades';
import { BUSCADORES_COM_CHAVE, NOMES_BUSCADORES, ONDE_PEGAR_CHAVE } from '../../nucleo/internet';
import { separarAtivacao } from '../../nucleo/texto';
import type { ResumoProvedor } from '../../nucleo/protocolo';
import { FORMAS, nuvemDe } from '../../nucleo/formas';
import type { Desenho, Nivel, Tema } from '../../nucleo/tipos';
import { PALETAS } from '../cena/paletas';
import { acao, configurar, enviar, useEstado } from '../estado';
import { pegarToken } from '../ligacao';
import { reconhecedor, type ControleDeVoz } from '../voz/controle';
import { pedirFala, pegarPrevia, tocarSom, type Som } from '../voz/fala';
import { EscolherModelo } from './EscolherModelo';
import { Memoria } from './Memoria';
import { Celular } from './Celular';
import { Conectores } from './Conectores';
import { Equipe } from './Equipe';
import { Habilidades } from './Habilidades';
import { Icone } from './Icones';
import { OpcoesDaMao } from './Mao';
import { Bloco } from './Texto';
import { Campo, Chave, Escolha, Janela, Lista, Medidor, megas, Texto } from './Pecas';
import { Regras } from './Regras';
import { OndeRoda } from './OndeRoda';
import { Servidor } from './Servidor';
import { AtalhosDoTeclado } from './Teclas';
import { EsteCelular, VozDoCelular } from './EsteCelular';
import { MeuPcAba } from './MeuPc';
import { ChaveDoYoutube } from './Live';
import { useVozes } from './vozes';

const Controle = createContext<ControleDeVoz | null>(null);
export const ComVoz = Controle.Provider;
const useVoz = (): ControleDeVoz => useContext(Controle)!;

const COBRANCA = {
  pago: 'Pago: cada conversa é cobrada na sua conta desse serviço.',
  depende: 'Pode ser grátis ou pago, conforme o modelo e a sua conta.',
  assinatura: 'Usa a assinatura que você já tem e gasta do limite dela.',
  local: 'Local: roda no seu PC, sem custo por uso.',
};
const NA_ORDEM_DO_CELULAR = ['nuvem', 'roteador', 'local', 'agente'];
const LOCAL_NO_CELULAR = 'Local: roda no seu PC, sem custo por uso. O celular precisa estar na mesma rede, então troque o endereço pelo do PC, como http://192.168.0.10:11434.';
const GRUPOS = { local: 'No seu PC', agente: 'Agentes que você já usa', roteador: 'Roteadores', nuvem: 'Na nuvem' };

function ChaveDoProvedor({ p }: { p: ResumoProvedor }) {
  const demo = useEstado((s) => s.retrato!.demonstracao);
  const [chave, setChave] = useState('');
  if (demo) return <p className="dica">Na demonstração não dá para colocar chave. Isso só existe no app instalado.</p>;
  if (p.chaveDoAmbiente) return <p className="dica">A chave está vindo de uma variável de ambiente.</p>;
  return (
    <Campo nome={p.chave === 'opcional' ? 'Chave (se o servidor pedir)' : 'Chave de API'} dica={p.ondeChave ? <a href={p.ondeChave} target="_blank" rel="noreferrer">Onde pegar a chave</a> : undefined}>
      <span className="junto">
        <input type="password" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} placeholder={p.temChave ? 'Guardada. Cole outra para trocar' : 'Cole aqui'} />
        <button type="button" disabled={!chave.trim()} onClick={() => { enviar({ tipo: 'chave', provedor: p.id, chave }); setChave(''); }}>Guardar</button>
        {p.temChave && <button type="button" onClick={() => enviar({ tipo: 'chave', provedor: p.id, chave: '' })}>Apagar</button>}
      </span>
    </Campo>
  );
}

export function AjusteProvedor({ p }: { p: ResumoProvedor }) {
  const modelos = useEstado((s) => s.modelos[p.id]);
  const teste = useEstado((s) => s.testes[p.id]);
  const demo = useEstado((s) => s.retrato!.demonstracao);
  const noCelular = useEstado((s) => s.retrato!.aparelho !== undefined);
  const salvar = (v: { modelo?: string; url?: string }) => configurar({ provedores: { [p.id]: v } });
  const buscar = () => {
    useEstado.setState((s) => ({ modelos: { ...s.modelos, [p.id]: { lista: modelos?.lista ?? [], carregando: true } } }));
    enviar({ tipo: 'modelos', provedor: p.id });
  };
  const quantos = modelos?.lista.filter(Boolean).length ?? 0;
  const pronto = p.chave !== 'obrigatoria' || p.temChave || demo;
  useEffect(() => { if (pronto && p.instalado && !modelos) buscar(); }, [p.id, pronto]);
  return (
    <div className="ajuste">
      <p className={`cobranca ${p.cobranca}`}>{noCelular && p.cobranca === 'local' ? LOCAL_NO_CELULAR : COBRANCA[p.cobranca]}</p>
      <p className="dica">{p.dica}{p.grupo !== 'local' && p.grupo !== 'agente' && ' O que você conversar é enviado para esse serviço.'}</p>
      {!p.instalado && <p className="alerta">Não achei este programa no PC. Instale e faça login nele antes.</p>}
      {p.urlEditavel && <Campo nome="Endereço" dica={p.temChave ? 'Se mudar o servidor, a chave guardada é apagada.' : `http só vale para ${noCelular ? 'a rede de casa' : 'este PC e para a rede de casa'}.`}><Texto valor={p.url} aoSalvar={(url) => salvar({ url })} spellCheck={false} /></Campo>}
      {p.chave !== 'nao' && <ChaveDoProvedor p={p} />}
      <Campo nome="Modelo" dica={modelos?.erro ? <em className="ruim">{modelos.erro}</em> : modelos?.carregando ? 'Buscando a lista…' : quantos ? `${quantos === 1 ? '1 modelo disponível' : `${quantos} modelos disponíveis`}.` : undefined}>
        <EscolherModelo key={p.id} valor={p.modelo} lista={modelos?.lista ?? []} vazio={p.grupo === 'agente' ? 'Padrão do programa' : 'Escolha um modelo'} aoMudar={(modelo) => salvar({ modelo })} />
      </Campo>
      <div className="testar">
        <button type="button" disabled={!pronto} onClick={() => { useEstado.setState((s) => ({ testes: { ...s.testes, [p.id]: { texto: 'Testando…' } } })); enviar({ tipo: 'testar', provedor: p.id }); }}>Testar conexão</button>
        <button type="button" disabled={!pronto || modelos?.carregando} onClick={buscar}>Atualizar modelos</button>
        {teste && <span className={teste.ok === false ? 'ruim' : teste.ok ? 'bom' : ''} role="status">{teste.texto}</span>}
      </div>
    </div>
  );
}

const DICA_DE_PENSAR = {
  rapido: 'Responde mais rápido e gasta menos. Em conta e código, pode errar mais.',
  normal: 'Para um pedido só, comece com "pensa com calma".',
  muito: 'Acerta mais em pedido difícil, mas demora e gasta mais do limite da IA.',
};

function QuantoPensar() {
  const { pensar } = useEstado((s) => s.retrato!.config);
  return (
    <div className="jeito">
      <b>Quanto pensar antes de responder</b>
      <Escolha nome="Quanto pensar antes de responder" valor={pensar} opcoes={[['rapido', 'Pouco'], ['normal', 'Normal'], ['muito', 'Bastante']]} aoMudar={(v) => configurar({ pensar: v })} />
      <p className="dica">{DICA_DE_PENSAR[pensar]} Nem todo modelo tem essa opção.</p>
    </div>
  );
}

function JeitoDeFalar() {
  const c = useEstado((s) => s.retrato!.config);
  return (
    <div className="jeito">
      <b>Jeito de falar</b>
      <Escolha nome="Jeito de falar" valor={c.jeito === 'padrao' && c.direto ? 'direto' : c.jeito} opcoes={JEITOS.map((j) => [j.id, j.nome] as const)} aoMudar={(jeito) => configurar({ jeito, ...(jeito === 'direto' ? {} : { direto: false }) })} />
      {c.jeito === 'meu' && <Campo nome="Descreva o jeito" dica={`Até ${MAX_JEITO} letras. Exemplo: como um narrador de futebol, animado e curto.`}><Texto valor={c.jeitoMeu} maxLength={MAX_JEITO} aoSalvar={(jeitoMeu) => configurar({ jeitoMeu })} /></Campo>}
      <p className="dica">Muda só o tom das palavras. O que eu posso fazer e o que eu pergunto antes continuam iguais.</p>
    </div>
  );
}

export function Cerebro({ simples }: { simples?: boolean }) {
  const r = useEstado((s) => s.retrato)!;
  const [visto, setVisto] = useState(r.config.cerebro);
  const p = r.provedores.find((x) => x.id === visto);
  const usando = r.config.cerebro === visto;
  const detalhe = useRef<HTMLDivElement>(null);
  // Em tela estreita o detalhe fica embaixo da lista: quem escolhe precisa ver que algo abriu.
  const escolher = (id: string) => { setVisto(id); if (matchMedia('(max-width: 720px)').matches) requestAnimationFrame(() => detalhe.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };
  return (
    <>
    <div className="cerebros">
      <div className="lista-prov">
        <button aria-current={visto === 'comandos'} onClick={() => escolher('comandos')}><b>Só comandos</b><span>sem IA</span></button>
        {(Object.keys(GRUPOS) as Array<keyof typeof GRUPOS>).filter((g) => r.provedores.some((x) => x.grupo === g)).sort((a, b) => (r.aparelho ? NA_ORDEM_DO_CELULAR.indexOf(a) - NA_ORDEM_DO_CELULAR.indexOf(b) : 0)).map((g) => (
          <div key={g}><h3>{GRUPOS[g]}</h3>
            {r.provedores.filter((x) => x.grupo === g).map((x) => <button key={x.id} aria-current={visto === x.id} onClick={() => escolher(x.id)}><b>{x.nome}</b>{r.config.cerebro === x.id ? <span className="bom">em uso</span> : r.config.opiniao === x.id ? <span>2ª opinião</span> : r.config.reserva.includes(x.id) ? <span>reserva</span> : x.grupo === 'agente' && x.instalado ? <span>instalado</span> : null}</button>)}
          </div>
        ))}
      </div>
      <div className="detalhe" ref={detalhe}>
        <h3>{p?.nome ?? 'Só comandos'}</h3>
        {p ? <AjusteProvedor key={p.id} p={p} /> : <p className="dica">Funciona sem internet e sem conta: {r.aparelho ? 'aplicativos, tarefas, lembretes, alarmes, agenda e notas' : 'programas, sites, tarefas, lembretes, agenda, notas, arquivos e estado do PC'}. Para conversar livremente, escolha uma IA.</p>}
        <div className="usar">
          {usando ? <p className="bom">É o cérebro em uso.</p> : <button className="principal" onClick={() => configurar({ cerebro: visto })}>Usar {p?.nome ?? 'só comandos'}</button>}
          {!simples && r.config.cerebro !== 'comandos' && <Chave nome="Modo direto" dica="Sem rodeio, sem sermão e com opinião franca. Vale para qualquer IA." ligada={ehDireto(r.config)} aoMudar={(direto) => configurar({ direto, ...(!direto && r.config.jeito === 'direto' ? { jeito: 'padrao' } : {}) })} />}
          {!simples && r.config.cerebro !== 'comandos' && <QuantoPensar />}
          {!simples && r.config.cerebro !== 'comandos' && <JeitoDeFalar />}
          {p && !simples && !usando && <Chave nome="Usar como reserva" dica="Entra se o principal falhar. A conversa também vai para ele." ligada={r.config.reserva.includes(p.id)} aoMudar={(v) => configurar({ reserva: v ? [...r.config.reserva, p.id] : r.config.reserva.filter((x) => x !== p.id) })} />}
          {p && !simples && !usando && r.config.cerebro !== 'comandos' && <Chave nome="Dar a segunda opinião" dica='Só quando você pedir, como em "segunda opinião: vale a pena?". As duas respondem e eu comparo.' ligada={r.config.opiniao === p.id} aoMudar={(v) => configurar({ opiniao: v ? p.id : '' })} />}
        </div>
      </div>
    </div>
    {!simples && <GastoComIa />}
    </>
  );
}

/** Lista os microfones. Os nomes só aparecem depois que o navegador libera o microfone. */
function EscolherMicrofone({ escolhido, nome, aoMudar }: { escolhido: string; nome: string; aoMudar: (id: string, nome: string) => void }) {
  const [lista, setLista] = useState<MediaDeviceInfo[]>([]);
  const [erro, setErro] = useState('');
  const emUso = useEstado((s) => s.atento ? s.microfone : '');
  const ler = () => navigator.mediaDevices?.enumerateDevices().then((d) => setLista(d.filter((x) => x.kind === 'audioinput' && x.deviceId && !/^(?:default|communications)$/.test(x.deviceId))), () => undefined);
  useEffect(() => {
    void ler();
    navigator.mediaDevices?.addEventListener('devicechange', ler);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', ler);
  }, [emUso]);
  const liberar = () => navigator.mediaDevices.getUserMedia({ audio: true }).then((f) => { f.getTracks().forEach((t) => t.stop()); setErro(''); return ler(); }).catch(() => setErro('O navegador bloqueou o microfone. Libere no cadeado da barra de endereço.'));
  const semNomes = !lista.some((x) => x.label);
  const valor = escolhido && !lista.some((x) => x.deviceId === escolhido) ? lista.find((x) => nome && x.label === nome)?.deviceId ?? escolhido : escolhido;
  return (
    <div className="campo"><span>Microfone</span>
      {semNomes
        ? <button onClick={() => void liberar()}>Liberar o microfone para escolher</button>
        : <select aria-label="Microfone" value={valor} onChange={(e) => aoMudar(e.target.value, lista.find((x) => x.deviceId === e.target.value)?.label ?? '')}><option value="">Padrão do sistema</option>{valor && !lista.some((x) => x.deviceId === valor) && <option value={valor}>O escolhido (desligado)</option>}{lista.map((x) => <option key={x.deviceId} value={x.deviceId}>{x.label}</option>)}</select>}
      {emUso && <span className="uso-mic"><Medidor /><small>Ouvindo agora: {emUso}</small></span>}
      {erro && <small className="ruim">{erro}</small>}
    </div>
  );
}


/** Baixa uma vez os modelos que fazem o app ouvir e falar sozinho. */
function BaixarVozes() {
  const z = useEstado((s) => s.retrato!.vozes);
  if (z.instaladas && z.etapa === 'parado') return null;
  const pct = z.total ? Math.min(100, Math.round((z.feito / z.total) * 100)) : 0;
  return (
    <div className="baixar">
      <b>Ouvir e falar sem depender de outro programa</b>
      {z.etapa === 'parado' ? <>
        <p>Baixo os modelos de voz uma vez, cerca de {megas(z.total)}. Depois disso tudo roda no seu PC, sem internet.</p>
        <button className="principal" onClick={() => enviar({ tipo: 'vozes', fazer: 'baixar' })}>{z.parcial ? `Continuar: faltam ${megas(z.total - z.parcial)}` : 'Baixar as vozes'}</button>
        <small>Vai para {z.pasta}. Os arquivos vêm da página oficial do sherpa-onnx no GitHub.</small>
      </> : <>
        <progress max={100} value={pct} aria-label="Andamento do download" />
        <p>{z.etapa === 'baixando' ? `Baixando: ${megas(z.feito)} de ${megas(z.total)}` : 'Abrindo o pacote. Isso leva alguns minutos.'}</p>
        <button onClick={() => enviar({ tipo: 'vozes', fazer: 'cancelar' })}>Cancelar</button>
      </>}
      {z.erro && <small className="ruim">{z.erro}</small>}
    </div>
  );
}

const VEZES = 5;

/** A pessoa fala o nome algumas vezes, e o app guarda como o reconhecedor escreve o nome na voz dela. */
function EnsinarNome() {
  const nome = useEstado((s) => s.retrato!.config.nome);
  const grafias = useEstado((s) => s.retrato!.config.voz.grafias);
  const controle = useVoz();
  const [ouvidas, setOuvidas] = useState<string[] | null>(null);
  const [erro, setErro] = useState('');
  const parar = useRef<() => void>(() => undefined);
  useEffect(() => () => parar.current(), []);
  const comecar = async () => {
    setErro(''); setOuvidas([]);
    const lista: string[] = [];
    try {
      const fim = await controle.ensinar((t) => {
        // Uma frase inteira não é o nome: guardar isso faria qualquer conversa chamar.
        if (t.split(/\s+/).length > 4) return setErro(`Ouvi "${t}". Fale só o nome.`);
        setErro('');
        lista.push(t);
        setOuvidas([...lista]);
        if (lista.length < VEZES) return;
        parar.current();
        const novas = lista.filter((x) => !separarAtivacao(x, nome).chamou);
        if (novas.length) configurar({ voz: { grafias: [...new Set([...grafias, ...novas])] } });
      });
      parar.current = () => { fim(); parar.current = () => undefined; };
    } catch (e) { setOuvidas(null); setErro(e instanceof Error ? e.message : 'Não consegui usar o microfone.'); }
  };
  const certas = ouvidas?.filter((x) => separarAtivacao(x, nome, grafias).chamou).length ?? 0;
  const acabou = ouvidas?.length === VEZES;
  return (
    <div className="campo"><span>Ensinar meu nome</span>
      {ouvidas === null || acabou ? <button onClick={() => void comecar()}>{acabou ? 'Ensinar de novo' : `Falar "${nome}" ${VEZES} vezes`}</button> : <><p>Diga "{nome}", espere aparecer aqui e repita: {ouvidas.length} de {VEZES}</p><button onClick={() => { parar.current(); setOuvidas(null); }}>Cancelar</button></>}
      {ouvidas && ouvidas.length > 0 && <small>Ouvi: {ouvidas.join(' · ')}</small>}
      {acabou && <small>Agora reconheço {certas} de {VEZES}.</small>}
      {grafias.length > 0 && <small>Também atendo por: {grafias.join(', ')}. <button className="link" onClick={() => configurar({ voz: { grafias: [] } })}>Esquecer</button></small>}
      {erro && <small className="ruim">{erro}</small>}
    </div>
  );
}

/** Lista as vozes do servidor local. Sem lista, dá para escrever o nome da voz. */
function EscolherVozLocal({ url, valor, aoMudar }: { url: string; valor: string; aoMudar: (v: string) => void }) {
  const [vozes, setVozes] = useState<Array<{ id: string; nome: string }>>([]);
  const [ouvindo, setOuvindo] = useState('');
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    fetch('/api/vozes', { method: 'POST', headers: { authorization: `Bearer ${pegarToken()}` } }).then((r) => r.json()).then((j: { vozes?: typeof vozes }) => { if (vivo) setVozes(j.vozes ?? []); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [url]);
  const provar = async (id: string) => {
    setOuvindo(id); setErro('');
    try {
      tocarSom(await pedirFala(pegarToken(), 'Oi! Eu posso falar assim. O que você acha desta voz?', null, undefined, id), () => undefined);
    } catch (e) { setErro(e instanceof Error ? e.message : 'A voz falhou.'); }
    setOuvindo('');
  };
  if (!vozes.length) return <Campo nome="Nome da voz"><Texto valor={valor} aoSalvar={aoMudar} /></Campo>;
  return (
    <div className="campo"><span>Voz</span>
      <ul className="vozes" role="radiogroup" aria-label="Voz">
        {[...(vozes.some((v) => v.id === valor) ? [] : [{ id: valor, nome: valor }]), ...vozes].map((v) => (
          <li key={v.id}><label><input type="radio" name="voz-local" checked={v.id === valor} onChange={() => aoMudar(v.id)} />{v.nome}</label><button disabled={Boolean(ouvindo)} aria-label={`Ouvir ${v.nome}`} onClick={() => void provar(v.id)}>{ouvindo === v.id ? 'Gerando…' : 'Ouvir'}</button></li>
        ))}
      </ul>
      {erro && <small className="ruim">{erro}</small>}
    </div>
  );
}

/** Todas as vozes embutidas, com prévia gravada: dá para ouvir antes de baixar qualquer coisa. */
const memoriaDaVoz = (id: number): string => {
  const p = PACOTES.find((x) => x.id === pacoteDaVoz(id));
  return p?.placa ? `Usa cerca de ${(MEMORIA_MB[p.id] / 1000).toFixed(1).replace('.', ',')} GB da placa de vídeo. OBS, editor de vídeo, render e jogo em tela cheia têm preferência, e a voz volta depois.` : 'Usa a memória do PC, não a da placa de vídeo.';
};

function Tom() {
  const c = useEstado((s) => s.retrato!.config.voz);
  const [tom, setTom] = useState(c.tom);
  const [erro, setErro] = useState('');
  const parar = useRef<() => void>(() => undefined);
  useEffect(() => { setTom(c.tom); }, [c.tom]);
  useEffect(() => () => parar.current(), []);
  const ouvir = async () => {
    parar.current();
    setErro('');
    try { const som = await pegarPrevia(c.vozEmbutida, { ...c, tom }); parar.current = tocarSom(som, () => undefined, c.volume).parar; } catch (e) { setErro(e instanceof Error ? e.message : 'A prévia falhou.'); }
  };
  const nome = Math.abs(tom) < 0.01 ? 'normal' : `${Math.abs(tom).toFixed(1).replace('.', ',')} ${tom < 0 ? 'mais grosso' : 'mais fino'}`;
  return (
    <div className="campo"><label htmlFor="tom">Tom: {nome}</label>
      <input id="tom" type="range" min={-4} max={4} step={0.5} value={tom} onChange={(e) => { const t = Number(e.target.value); setTom(t); configurar({ voz: { tom: t } }); }} />
      {c.falar === 'embutido' && <span className="junto"><button onClick={() => void ouvir()}>Ouvir como fica</button>{tom !== 0 && <button onClick={() => { setTom(0); configurar({ voz: { tom: 0 } }); }}>Tom normal</button>}</span>}
      <small>Trocar de voz volta o tom para o normal.</small>
      {erro && <small className="ruim">{erro}</small>}
    </div>
  );
}

function LojaDeVozes() {
  const r = useEstado((s) => s.retrato)!;
  const atual = r.config.voz.vozEmbutida;
  const { vozes: leves, estudio } = r;
  const [tocando, setTocando] = useState('');
  const [erro, setErro] = useState('');
  const [remover, setRemover] = useState('');
  const parar = useRef<() => void>(() => undefined);
  useEffect(() => () => parar.current(), []);
  const tocar = async (chave: string, pegar: () => Promise<Som>) => {
    parar.current();
    setErro(''); setTocando(chave);
    let vale = true;
    parar.current = () => { vale = false; };
    try {
      const som = await pegar();
      if (!vale) return;
      const t = tocarSom(som, () => { if (vale) setTocando(''); }, r.config.voz.volume);
      parar.current = () => { vale = false; t.parar(); setTocando(''); };
    } catch (e) { if (vale) { setErro(e instanceof Error ? e.message : 'A voz falhou.'); setTocando(''); } }
  };
  const lista = (pacote: PacoteId | 'leve', pronta: boolean) => (
    <ul className="vozes" role="radiogroup" aria-label={pacote === 'leve' ? 'Vozes leves' : `Vozes do ${PACOTES.find((p) => p.id === pacote)!.nome}`}>
      {VOZES.filter((v) => v.pacote === pacote).map((v) => (
        <li key={v.id}>
          <label><input type="radio" name="voz-embutida" disabled={!pronta} checked={v.id === atual} onChange={() => { configurar({ voz: { vozEmbutida: v.id, tom: 0 } }); void tocar(`p${v.id}`, () => pegarPrevia(v.id, null)); }} />{v.nome}</label>
          {pronta && <button aria-label={`Testar ${v.nome} com o meu nome`} onClick={() => void tocar(`t${v.id}`, () => pedirFala(pegarToken(), `Oi, eu sou ${r.config.nome}. Como posso te ajudar?`, v.id === atual ? r.config.voz : null, undefined, String(v.id)))}>{tocando === `t${v.id}` ? 'Falando…' : 'Testar'}</button>}
          <button aria-label={`${tocando === `p${v.id}` ? 'Parar' : 'Ouvir'} a prévia de ${v.nome}`} onClick={() => { if (tocando === `p${v.id}`) parar.current(); else void tocar(`p${v.id}`, () => pegarPrevia(v.id, r.config.voz)); }}>{tocando === `p${v.id}` ? 'Parar' : 'Prévia'}</button>
        </li>
      ))}
    </ul>
  );
  const baixando = PACOTES.some((p) => estudio[p.id] && estudio[p.id]!.etapa !== 'parado');
  const pacote = (p: Pacote) => {
    const e = estudio[p.id];
    if (!e?.total) return null;
    const pedir = (fazer: 'baixar' | 'cancelar' | 'remover') => enviar({ tipo: 'vozes', fazer, pacote: p.id });
    return (
      <section className="loja" key={p.id}>
        <h4>{p.nome}{p.recomendado && <em>Recomendado</em>}</h4>
        <p>{p.dica}</p>
        {lista(p.id, e.instaladas)}
        {e.etapa !== 'parado' ? <div className="baixar">
          <progress max={100} value={Math.min(100, Math.round((e.feito / e.total) * 100))} aria-label={`Andamento do download do ${p.nome}`} />
          <p>{e.etapa === 'baixando' ? `Baixando: ${megas(e.feito)} de ${megas(e.total)}` : 'Conferindo o arquivo.'}</p>
          <button onClick={() => pedir('cancelar')}>Pausar</button>
        </div> : !e.instaladas ? <span className="junto">
          <button className={p.recomendado ? 'principal' : ''} disabled={baixando} onClick={() => pedir('baixar')}>{e.parcial ? `Continuar: faltam ${megas(e.total - e.parcial)}` : `Baixar, ${megas(e.total)}`}</button>
          {e.parcial > 0 && <button disabled={baixando} onClick={() => pedir('remover')}>Descartar</button>}
        </span>
          : remover === p.id ? <span className="junto"><button className="perigo" disabled={baixando} onClick={() => { setRemover(''); pedir('remover'); }}>Apagar {megas(e.total)} do PC</button><button onClick={() => setRemover('')}>Manter</button></span>
            : <button disabled={baixando} title={baixando ? 'Espere o download terminar' : ''} onClick={() => setRemover(p.id)}>Remover</button>}
        {e.erro && <small className="ruim">{e.erro}</small>}
        <small>Licença {p.licenca}.</small>
      </section>
    );
  };
  return (
    <div className="campo"><span>Voz</span>
      {PACOTES.some((p) => estudio[p.id]?.total) && <p className="dica">Cada modelo abaixo é um download à parte, e a prévia toca antes de baixar. Os que usam a placa de vídeo ocupam cerca de 3 GB dela e largam depois de 10 minutos parados. Com OBS, Blender ou editor de vídeo aberto, a Voz {VOZ_LEVE_PADRAO} assume.</p>}
      {PACOTES.map(pacote)}
      <section className="loja">
        <h4>Vozes leves</h4>
        <p>Vêm com o primeiro download e rodam no processador, em qualquer PC.</p>
        {lista('leve', leves.instaladas)}
      </section>
      {erro && <small className="ruim">{erro}</small>}
    </div>
  );
}

/** A voz e a chave do Google ficam juntas aqui. É a mesma chave do cérebro Gemini, mas a lista só tem modelos de voz. */
function VozDoGoogle() {
  const r = useEstado((s) => s.retrato)!;
  const v = r.config.voz;
  const p = r.provedores.find((x) => x.id === PROVEDOR_VOZ_GOOGLE)!;
  const [modelos, setModelos] = useState<string[]>([]);
  const [tocando, setTocando] = useState('');
  const [erro, setErro] = useState('');
  const parar = useRef<() => void>(() => undefined);
  const falando = v.falar === 'google';
  const mudar = (x: Partial<typeof v>) => configurar({ voz: x });
  useEffect(() => () => parar.current(), []);
  useEffect(() => {
    if (!falando || !p.temChave) return;
    let vivo = true;
    fetch('/api/vozes-google', { method: 'POST', headers: { authorization: `Bearer ${pegarToken()}` } }).then(async (x) => {
      const j = (await x.json()) as { modelos?: string[]; erro?: string };
      if (vivo) { setModelos((j.modelos ?? []).filter(ehModeloDeVoz)); setErro(x.ok ? '' : j.erro ?? 'Não consegui a lista de modelos.'); }
    }).catch(() => { if (vivo) setErro('Não consegui a lista de modelos.'); });
    return () => { vivo = false; };
  }, [falando, p.temChave]);
  const ouvir = async () => {
    parar.current();
    setErro(''); setTocando(v.vozGoogle);
    const corte = new AbortController();
    parar.current = () => { corte.abort(); setTocando(''); };
    try {
      const som = await pedirFala(pegarToken(), `Oi, eu sou ${r.config.nome}. Como posso te ajudar?`, v, corte.signal, v.vozGoogle);
      if (corte.signal.aborted) return;
      const t = tocarSom(som, () => { if (!corte.signal.aborted) setTocando(''); }, v.volume);
      parar.current = () => { corte.abort(); t.parar(); setTocando(''); };
    } catch (e) { if (!corte.signal.aborted) { setErro(e instanceof Error ? e.message : 'A voz falhou.'); setTocando(''); } }
  };
  return (
    <fieldset><legend>Google</legend>
      <p className="dica">Uma chave só para as duas opções abaixo. É a mesma do Google Gemini na aba Cérebro.</p>
      <ChaveDoProvedor p={p} />
      <div className="campo"><span>Falar com a voz do Google</span>
        {!falando ? <>
          <small>O texto de tudo que eu falar vai para o Google. No uso grátis, ele pode usar esse texto para melhorar os produtos dele.</small>
          <button disabled={!p.temChave} onClick={() => mudar({ falar: 'google', tom: 0 })}>Usar a voz do Google</button>
          {!p.temChave && <small>Guarde a chave primeiro.</small>}
        </> : <>
          <Campo nome="Voz"><span className="junto">
            <select value={v.vozGoogle} onChange={(e) => { parar.current(); mudar({ vozGoogle: e.target.value, tom: 0 }); }}>{VOZES_GOOGLE.map((x) => <option key={x.id} value={x.id}>{x.id}, {x.jeito}</option>)}</select>
            <button disabled={!p.temChave} onClick={() => { if (tocando) parar.current(); else void ouvir(); }}>{tocando ? 'Parar' : 'Ouvir'}</button>
          </span></Campo>
          <Campo nome="Modelo de voz" dica="A lista só mostra modelos de voz.">
            <select value={v.modeloGoogle} onChange={(e) => mudar({ modeloGoogle: e.target.value })}>{[...new Set([v.modeloGoogle, ...modelos])].map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </Campo>
          <small>O texto de tudo que eu falar, e cada prévia, vai para o Google e gasta da sua cota. Se ele falhar, eu continuo com a voz do PC e aviso uma vez.</small>
          {!p.temChave && <small className="ruim">Falta a chave. Até lá, falo com a voz do PC.</small>}
        </>}
        {erro && <small className="ruim">{erro}</small>}
      </div>
      {v.ouvir === 'embutido' ? <AoVivo /> : <small className="dica">Para conversar ao vivo com o Google, escolha "Embutido" em "Como eu te ouço".</small>}
    </fieldset>
  );
}

/** Desligada por padrão. Ligar é sempre aqui, depois de ler para onde a voz vai. */
function AoVivo() {
  const r = useEstado((s) => s.retrato)!;
  const v = r.config.voz;
  const [lendo, setLendo] = useState(false);
  const temChave = r.provedores.find((p) => p.id === PROVEDOR_AO_VIVO)?.temChave;
  const mudar = (x: Partial<typeof v>) => configurar({ voz: x });
  return (
    <div className="campo"><span>Conversa ao vivo (bidirecional)</span>
      <small>Você e ele falam como em uma ligação, com o Gemini Live 1. No uso grátis, o Google dá 20 pedidos por dia. É opcional: sem isto, a escuta deste PC continua igual.</small>
      {v.aoVivo ? <>
        <Escolha nome="Limite por dia" valor={String(v.aoVivoMinutos)} aoMudar={(m) => mudar({ aoVivoMinutos: Number(m) })} opcoes={(['10', '30', '60', '120'] as const).map((m) => [m, `${m} min por dia`])} />
        <small>Começa quando você diz "{r.config.nome}" ou usa o botão, e fecha depois de uns 12 segundos de silêncio ou {MINUTOS_POR_CONVERSA} minutos. Comandos simples, como "volume 40%", continuam neste PC.</small>
        {!temChave && <small className="ruim">Falta a chave do Google. Até lá, uso a voz deste PC.</small>}
        <button onClick={() => mudar({ aoVivo: false })}>Desligar</button>
      </> : lendo ? <>
        <ul className="dica">
          <li>Durante a conversa, tudo que o microfone pegar vai para o Google, inclusive outras pessoas por perto. "Só a minha voz" não filtra lá.</li>
          <li>Vão junto o que você pediu para eu lembrar e o resultado das ações.</li>
          <li>No uso grátis, o Google pode usar o que recebe para melhorar os produtos dele. No pago, a conta é sua.</li>
          <li>Ações continuam pedindo a sua confirmação na tela.</li>
        </ul>
        <span className="junto"><button className="principal" onClick={() => { setLendo(false); mudar({ aoVivo: true }); }}>Ligar e mandar minha voz</button><button onClick={() => setLendo(false)}>Agora não</button></span>
      </> : <button disabled={!temChave} onClick={() => setLendo(true)}>Ligar conversa ao vivo</button>}
      {!v.aoVivo && !temChave && <small>Guarde a chave do Google primeiro.</small>}
    </div>
  );
}

export function Voz({ simples }: { simples?: boolean }) {
  return useEstado((s) => s.retrato!.aparelho !== undefined) ? <VozDoCelular {...(simples ? { simples } : {})} /> : <VozNoPc {...(simples ? { simples } : {})} />;
}

function VozNoPc({ simples }: { simples?: boolean }) {
  const r = useEstado((s) => s.retrato)!;
  const v = r.config.voz;
  const vozes = useVozes();
  const [aparelho, setAparelho] = useState('');
  const [chave, setChave] = useState('');
  const mudar = (x: Partial<typeof v>) => configurar({ voz: x });
  const R = reconhecedor();
  useEffect(() => {
    if (v.ouvir !== 'aparelho') return;
    if (!R?.available) return setAparelho('sem-suporte');
    R.available({ langs: ['pt-BR'], processLocally: true }).then(setAparelho, () => setAparelho('sem-suporte'));
  }, [v.ouvir]);
  const noApp = Boolean(window.menoliApp);
  const embutido = v.ouvir === 'embutido' || v.falar === 'embutido';
  const pausa = v.falar === 'local' || v.falar === 'embutido' || v.falar === 'google';
  const cerebroNuvem = r.provedores.find((x) => x.id === r.config.cerebro && x.grupo !== 'local');
  const local = v.ouvir === 'local' || v.falar === 'local';
  return (
    <div className="grade">
      {!r.demonstracao && <BaixarVozes />}
      <div className="campo"><span>Como eu te ouço</span>
        <Escolha nome="Como eu te ouço" valor={v.ouvir} aoMudar={(ouvir) => mudar({ ouvir })} opcoes={[['desligado', 'Só texto'], ...(r.demonstracao ? [] : [['embutido', 'Embutido'] as const]), ...(noApp ? [] : [['navegador', 'Navegador'] as const, ['aparelho', 'No aparelho'] as const]), ...(r.demonstracao ? [] : [['local', 'Servidor local'] as const])]} />
        <small>
          {v.ouvir === 'desligado' && 'O microfone fica desligado.'}
          {v.ouvir === 'embutido' && 'Funciona sozinho e sem internet. O som não sai do seu PC.'}
          {v.ouvir === 'navegador' && 'Fácil e bom, mas o navegador pode mandar o som da sua voz para o serviço dele (no Chrome, o Google; no Edge, a Microsoft).'}
          {v.ouvir === 'aparelho' && (aparelho === 'available' ? 'O português está instalado. O som não sai do seu PC.' : aparelho === 'sem-suporte' || aparelho === 'unavailable' ? 'Este navegador ainda não oferece o português no aparelho.' : 'O reconhecimento roda no seu PC. Antes, o navegador precisa baixar o pacote de português.')}
          {v.ouvir === 'local' && 'O som vai só para o servidor de voz que você configurar abaixo.'}
        </small>
        {v.ouvir === 'aparelho' && aparelho === 'downloadable' && <button onClick={() => { setAparelho('downloading'); void R!.install!({ langs: ['pt-BR'], processLocally: true }).then((ok) => setAparelho(ok ? 'available' : 'unavailable')); }}>Baixar o português</button>}
        {!R && (v.ouvir === 'navegador' || v.ouvir === 'aparelho') && <small className="ruim">Este navegador não reconhece voz. Use o Chrome ou o Edge.</small>}
      </div>
      {(v.ouvir === 'local' || v.ouvir === 'embutido') && <EscolherMicrofone escolhido={v.microfone} nome={v.microfoneNome} aoMudar={(microfone, microfoneNome) => mudar({ microfone, microfoneNome })} />}
      {(v.ouvir === 'navegador' || v.ouvir === 'aparelho') && <small className="dica">Neste modo vale o microfone escolhido no próprio navegador, nas configurações do site.</small>}
      {v.ouvir !== 'desligado' && <Chave nome={`Ficar ouvindo o nome "${r.config.nome}"`} dica="O microfone fica aberto enquanto esta janela existir. Sem isto, use o botão do microfone." ligada={v.sempreOuvindo} aoMudar={(sempreOuvindo) => mudar({ sempreOuvindo })} />}
      {v.ouvir !== 'desligado' && v.sempreOuvindo && <Chave nome="Atender mesmo sem eu falar o nome" dica={`Tudo que o microfone ouvir vira pedido, até conversa e TV${cerebroNuvem ? `, e vai para ${cerebroNuvem.nome}, gastando do seu limite` : ''}. Quando não for com ele, ele fica quieto. Combina com "Só a minha voz".`} ligada={v.semNome} aoMudar={(semNome) => mudar({ semNome })} />}
      {v.ouvir !== 'desligado' && !simples && <div className="campo"><span>Esperar eu terminar de falar</span>
        <Escolha nome="Esperar eu terminar de falar" valor={v.paciencia} aoMudar={(paciencia) => mudar({ paciencia })} opcoes={[['rapida', 'Pouco'], ['normal', 'Normal'], ['calma', 'Bastante']]} />
        <small>Se ele corta sua frase no meio, escolha Bastante. Ou diga "não me corta".</small></div>}
      {(v.ouvir === 'local' || v.ouvir === 'embutido') && !simples && <EnsinarNome />}
      {v.ouvir === 'embutido' && !simples && !r.demonstracao && <SoMinhaVoz />}
      <div className="campo"><span>Como eu falo</span>
        <Escolha nome="Como eu falo" valor={v.falar} aoMudar={(falar) => mudar({ falar })} opcoes={[['desligado', 'Só texto'], ...(r.demonstracao ? [] : [['embutido', 'Embutida'] as const]), ['navegador', noApp ? 'Do sistema' : 'Navegador'], ...(r.demonstracao ? [] : [['google', 'Google'] as const, ['local', 'Servidor local'] as const])]} />
      </div>
      {v.falar !== 'desligado' && v.ouvir !== 'desligado' && (
        <div className="campo"><span>Me interromper com</span>
          <Escolha nome="Me interromper com" valor={pausa ? v.interromper : 'nome'} aoMudar={(interromper) => mudar({ interromper })} opcoes={[...(pausa ? [['fala', 'Qualquer fala'] as const] : []), ['nome', 'Só o nome ou "para"']]} />
          <small>{pausa ? 'Com qualquer fala, eu pauso na hora e continuo se for só barulho.' : 'Para me interromper com qualquer fala, use a voz embutida: a do navegador não pode ser pausada direito.'}</small>
        </div>
      )}
      {!simples && !r.demonstracao && <VozDoGoogle />}
      {v.falar === 'embutido' && !simples && <LojaDeVozes />}
      {v.falar === 'navegador' && (
        <Campo nome="Voz" dica={vozes.length ? 'Vozes com "Online" ou "Google" no nome são geradas na internet.' : 'Nenhuma voz em português foi encontrada neste navegador.'}>
          <select value={v.vozNavegador} onChange={(e) => mudar({ vozNavegador: e.target.value })}><option value="">Escolher sozinho</option>{vozes.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name}</option>)}</select>
        </Campo>
      )}
      {v.falar === 'embutido' && v.vozEmbutida > 10 && !simples && <Chave nome="Deixar a voz sempre pronta" dica={`Responde sem esperar. ${memoriaDaVoz(v.vozEmbutida)}`} ligada={v.semprePronta} aoMudar={(semprePronta) => mudar({ semprePronta })} />}
      {v.falar !== 'desligado' && !simples && <Tom />}
      {v.falar !== 'desligado' && !simples && <Campo nome={`Velocidade: ${v.velocidade.toFixed(2).replace('.', ',')}`}><input type="range" min={0.6} max={1.8} step={0.05} value={v.velocidade} onChange={(e) => mudar({ velocidade: Number(e.target.value) })} /></Campo>}
      {v.falar !== 'desligado' && !simples && <Campo nome={`Volume: ${Math.round(v.volume * 100)}%`} dica={v.falar === 'navegador' ? 'A voz do navegador não passa de 100%.' : ''}><input type="range" min={0.05} max={1.5} step={0.05} value={v.volume} onChange={(e) => mudar({ volume: Number(e.target.value) })} /></Campo>}
      {embutido && !simples && <Campo nome="Pasta dos modelos de voz" dica={`Vazio usa a pasta de dados. Agora: ${r.vozes.pasta}`}><Texto valor={v.pastaModelos} aoSalvar={(pastaModelos) => mudar({ pastaModelos })} spellCheck={false} /></Campo>}
      {local && (
        <fieldset><legend>Servidor de voz local</legend>
          <p className="dica">Serve qualquer programa no padrão da OpenAI, como whisper.cpp ou Kokoro-FastAPI. O guia de voz do projeto mostra os comandos.</p>
          <Campo nome="Endereço"><Texto valor={v.urlLocal} aoSalvar={(urlLocal) => mudar({ urlLocal })} spellCheck={false} /></Campo>
          <Campo nome="Modelo para ouvir"><Texto valor={v.modeloOuvir} aoSalvar={(modeloOuvir) => mudar({ modeloOuvir })} /></Campo>
          <Campo nome="Modelo para falar"><Texto valor={v.modeloFalar} aoSalvar={(modeloFalar) => mudar({ modeloFalar })} /></Campo>
          {v.falar === 'local' && <EscolherVozLocal url={v.urlLocal} valor={v.vozLocal} aoMudar={(vozLocal) => mudar({ vozLocal })} />}
          <Campo nome="Chave (se o servidor pedir)"><span className="junto"><input type="password" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} /><button disabled={!chave.trim()} onClick={() => { enviar({ tipo: 'chave', provedor: 'voz', chave }); setChave(''); }}>Guardar</button></span></Campo>
        </fieldset>
      )}
    </div>
  );
}

const NIVEIS: ReadonlyArray<readonly [Nivel, string]> = [['livre', 'Livre'], ['confirmar', 'Pergunta antes'], ['bloqueada', 'Bloqueada']];
const TITULOS: Record<string, string> = { ajustes: 'Meus ajustes', dia: 'Seu dia', pc: 'Computador', tela: 'Sua tela', arquivos: 'Arquivos', terminal: 'Terminal', agentes: 'Agentes', memoria: 'Memória e notas', plugins: 'Plugins', conectores: 'Conectores' };

function ChaveDeBusca({ quem, tem }: { quem: (typeof BUSCADORES_COM_CHAVE)[number]; tem: boolean }) {
  const [chave, setChave] = useState('');
  return (
    <Campo nome={`Chave do ${NOMES_BUSCADORES[quem]} (opcional)`} dica={<a href={ONDE_PEGAR_CHAVE[quem]} target="_blank" rel="noreferrer">Onde pegar a chave</a>}>
      <span className="junto">
        <input type="password" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} placeholder={tem ? 'Guardada. Cole outra para trocar' : 'Cole aqui'} />
        <button type="button" disabled={!chave.trim()} onClick={() => { enviar({ tipo: 'chave', provedor: quem, chave }); setChave(''); }}>Guardar</button>
        {tem && <button type="button" onClick={() => enviar({ tipo: 'chave', provedor: quem, chave: '' })}>Apagar</button>}
      </span>
    </Campo>
  );
}

function Internet() {
  const { config, busca, demonstracao, aparelho, live } = useEstado((s) => s.retrato)!;
  return (
    <>
      <Chave nome="Usar a internet" dica='Pesquisar na web e ler páginas para te responder. Também dá para falar: "desliga a internet" ou "pode usar a internet".' ligada={config.internet} aoMudar={(internet) => configurar({ internet })} />
      {config.internet && !demonstracao && (
        <>
          <p className="dica">{config.cerebro === 'comandos' ? 'Sem uma IA ligada, eu só abro a pesquisa no seu navegador.'
            : `Quem pesquisa agora: ${NOMES_BUSCADORES[busca.quem]}. As palavras pesquisadas vão para esse serviço.${busca.quem === 'claude-code' ? ' Gasta um pouco do limite do seu plano.' : busca.quem === 'duckduckgo' ? ' Não precisa de chave: eu abro a página dele escondida, sem login e sem cookie. Se ele pedir para provar que é uma pessoa, eu paro e fico com a Wikipédia por 15 minutos.' : busca.quem === 'wikipedia' ? ` Ela não tem notícias nem preços. Para pesquisar na web inteira, ${aparelho ? '' : 'use o Claude Code como cérebro ou '}cole uma chave abaixo.` : ''}`}</p>
          {BUSCADORES_COM_CHAVE.map((q) => <ChaveDeBusca key={q} quem={q} tem={busca.chaves.includes(q)} />)}
        </>
      )}
      {live && !demonstracao && <Campo nome="Chave do YouTube, para ler o chat das suas lives (opcional)" dica={<button type="button" className="link" onClick={() => useEstado.setState({ janela: 'nenhuma', acompanhar: 'live', atelie: '', previa: null })}>{live.chave ? 'Abrir o chat da live' : 'Como pegar a chave, de graça'}</button>}><ChaveDoYoutube tem={live.chave} /></Campo>}
    </>
  );
}

function ComoAdministrador() {
  const ligado = useEstado((s) => s.retrato!.config.administrador);
  const { existe, aberto } = useEstado((s) => s.retrato!.administrador);
  const [confirmar, setConfirmar] = useState(false);
  if (!existe) return null;
  return (
    <div className="campo"><span>Comandos como administrador</span>
      <Chave nome="Rodar como administrador quando o comando exigir" ligada={ligado || confirmar} aoMudar={(sim) => { setConfirmar(sim && !ligado); if (!sim) configurar({ administrador: false }); }} />
      {confirmar && (
        <div className="alerta permitir-tudo total" role="group" aria-label="Ligar os comandos como administrador">
          <p>Um comando como administrador muda qualquer coisa no Windows: programas, serviços, contas e arquivos do sistema. O que ele estraga pode não ter volta.</p>
          <p>O Windows mostra o aviso dele na primeira vez que eu precisar, com o nome Windows PowerShell. Quem aceita é você, e vale até você encerrar ou fechar o Menoli.</p>
          <p>Com o "Acesso total" ligado, depois desse aviso eu não pergunto mais nada. Se alguém me enganar com um site ou arquivo, o estrago é maior.</p>
          <span className="junto"><button className="principal" onClick={() => { configurar({ administrador: true }); setConfirmar(false); }}>Ligar</button><button autoFocus onClick={() => setConfirmar(false)}>Cancelar</button></span>
        </div>
      )}
      {!confirmar && <small>{ligado ? `O Windows pergunta uma vez a cada vez que você abre o Menoli. ${aberto ? 'Agora está aberto: para encerrar, use o painel Terminal.' : 'Agora está fechado.'}` : 'Desligado, eu rodo comandos só com a sua conta comum.'}</small>}
    </div>
  );
}

function Permissoes() {
  const r = useEstado((s) => s.retrato)!;
  return (
    <div className="grade">
      <EscolherAutonomo />
      <ComoAdministrador />
      <Regras />
      <Internet />
      <p className="dica">{tudoLiberado(r.config) ? `Com o "${acessoTotal(r.config) ? 'Acesso total' : 'Permitir tudo'}" ligado, só vale aqui o que você marcar como bloqueado.` : 'Aqui você decide ação por ação.'} Com o modo autônomo desligado, depois que eu leio algo de fora, como um arquivo, tudo que muda alguma coisa passa a pedir confirmação até a conversa recomeçar.</p>
      {Object.keys(TITULOS).map((g) => {
        const lista = r.ferramentas.filter((f) => f.grupo === g);
        return lista.length > 0 && (
          <section key={g} className="permissoes"><h3>{g === 'pc' && r.aparelho ? 'Celular' : TITULOS[g]}</h3>
            {lista.map((f) => <div key={f.nome} title={f.descricao}><span>{f.titulo}</span><Escolha nome={f.titulo} valor={f.nivel} opcoes={f.piso === 'confirmar' ? NIVEIS.slice(1) : NIVEIS} aoMudar={(n) => configurar({ niveis: { [f.nome]: n } })} /></div>)}
          </section>
        );
      })}
    </div>
  );
}

function EscritorioDosAgentes() {
  const e = useEstado((s) => s.retrato!.config.escritorio);
  const [recusado, setRecusado] = useState(false);
  const salvar = (valor: string) => {
    const endereco = enderecoDoEscritorio(valor);
    setRecusado(!endereco);
    if (endereco) configurar({ escritorio: { endereco } });
  };
  return (
    <>
      <Campo nome="Endereço do Escritório 3D" dica={recusado ? <em className="ruim">Só vale um endereço deste PC, como {ENDERECO_DO_ESCRITORIO}. O de antes continua valendo.</em> : 'Pergunte "quem está trabalhando no escritório?" ou "alguém está esperando por mim?". Só funciona com ele aberto neste PC.'}>
        <Texto valor={e.endereco} aoSalvar={salvar} spellCheck={false} />
      </Campo>
      <Chave nome="Avisar dos agentes do escritório" dica="Quando um agente terminar, parar com erro ou ficar esperando a sua resposta. No modo gravação e no modo jogo, o aviso espera." ligada={e.avisar} aoMudar={(avisar) => configurar({ escritorio: { avisar } })} />
    </>
  );
}

function ComandoNoTerminal() {
  const c = useEstado((s) => s.retrato!.comandoMenoli);
  if (!c.existe) return null;
  return (
    <div className="campo"><span>Menoli no terminal</span>
      <Chave nome="Usar o comando menoli" ligada={c.ligado} aoMudar={(ligar) => enviar({ tipo: 'comando_menoli', ligar })} />
      <small>Abra um terminal em qualquer pasta e escreva <code>menoli</code> para conversar, ou <code>menoli "faz tal coisa"</code> para um pedido só. Eu trabalho na pasta em que você está, com as mesmas permissões daqui, e este aplicativo precisa estar aberto. Muda só a sua conta, e desligar tira.</small>
      {c.falta && <><p className="alerta">O seu terminal ainda não olha a pasta do comando. Cole esta linha nele uma vez e abra outro terminal:</p><Bloco texto={c.falta} /></>}
    </div>
  );
}

function OpcoesDaReuniao() {
  const r = useEstado((s) => s.retrato!.config.reuniao);
  return (
    <div className="campo"><span>Anotar reunião</span>
      <Chave nome="Já vir com o meu microfone ligado" ligada={r.mic} aoMudar={(mic) => configurar({ reuniao: { mic } })} />
      <Chave nome="Já vir com o som do PC ligado" ligada={r.pc} aoMudar={(pc) => configurar({ reuniao: { pc } })} />
      <small>Diga "começa a reunião" e eu mostro um cartão. Só começo depois do seu clique. O som nunca é guardado, e o texto vai para a pasta Reuniões quando você salvar.</small></div>
  );
}

function ArquivosEAgentes() {
  const c = useEstado((s) => s.retrato!.config);
  const nuvem = useEstado((s) => s.retrato!.nuvem === true);
  const agentes = useEstado((s) => s.retrato!.agentes);
  const t = c.trabalhador;
  return (
    <div className="grade">
      <p className="dica">Também dá para mudar falando: "libera a pasta Downloads", "usa o OpenCode como agente padrão". Eu sempre mostro o caminho e espero o seu clique.</p>
      <div className="campo"><span>Onde eu mexo em arquivos</span><Escolha nome="Onde eu mexo em arquivos" valor={c.acessoArquivos} opcoes={[['pastas', 'Só nas pastas escolhidas'], ['pc', 'PC inteiro']]} aoMudar={(acessoArquivos) => configurar({ acessoArquivos })} />
        {tudoLiberado(c) && <small>O "{acessoTotal(c) ? 'Acesso total' : 'Permitir tudo'}" está ligado: até você desligar, vale o PC inteiro.</small>}
        <small>{c.acessoArquivos === 'pc' ? 'Fico fora do Windows, dos programas instalados, das senhas e dos perfis.' : 'Fora delas eu não enxergo nada.'} Nunca substituo um arquivo, e apagar vai sempre para a Lixeira. O que pede confirmação você escolhe em Permissões.</small></div>
      {c.acessoArquivos === 'pastas' && <Lista titulo="Pastas liberadas" dica="Onde eu procuro, crio, movo e abro arquivos. Nunca abro programas." valor={c.pastasBusca} aoMudar={(pastasBusca) => configurar({ pastasBusca })} />}
      <Lista titulo="Pastas de trabalho dos agentes" dica="Onde o Claude Code ou o OpenCode podem trabalhar. A primeira é a padrão. Os hooks e servidores MCP da pasta ficam desligados." valor={t.pastas} aoMudar={(pastas) => configurar({ trabalhador: { pastas } })} />
      <div className="campo"><span>Agente padrão</span><Escolha nome="Agente padrão" valor={t.agente} opcoes={[['claude-code', 'Claude Code'], ['opencode', 'OpenCode']]} aoMudar={(agente) => configurar({ trabalhador: { agente } })} />
        {agentes.map((a) => <small key={a.id}>{a.nome}: {a.caminho ? <code>{a.caminho}</code> : `não está instalado ${nuvem ? 'neste servidor' : 'neste PC'}`}</small>)}</div>
      <div className="campo"><span>O que o agente pode fazer</span><Escolha nome="O que o agente pode fazer" valor={t.modo} opcoes={[['analisar', 'Só analisar'], ['editar', 'Editar arquivos']]} aoMudar={(modo) => configurar({ trabalhador: { modo } })} />
        <small>{t.modo === 'editar' ? 'Ele cria e muda arquivos na pasta sem perguntar de novo. Tenha uma cópia, como o git. Comandos fora das permissões dele são negados.' : 'Ele lê o projeto e devolve um relatório, sem mudar nada.'}</small></div>
      <ComandoNoTerminal />
      {!nuvem && <><OpcoesDaReuniao /><EscritorioDosAgentes /></>}
    </div>
  );
}

function OpcoesDaLegenda() {
  const l = useEstado((s) => s.retrato!.config.legenda);
  const mudar = (legenda: Partial<typeof l>) => configurar({ legenda });
  const noApp = window.menoliApp !== undefined;
  return (
    <div className="campo opcoes-legenda"><span>Legenda ao vivo</span>
      <Escolha nome="Posição da legenda" valor={l.lugar} opcoes={[['baixo', 'Embaixo'], ['cima', 'Em cima']]} aoMudar={(lugar) => mudar({ lugar })} />
      <label>Letra: {Math.round(l.tamanho * 100)}%<input type="range" min={LETRA_DA_LEGENDA.min} max={LETRA_DA_LEGENDA.max} step={0.1} value={l.tamanho} onChange={(e) => mudar({ tamanho: Number(e.target.value) })} /></label>
      <Chave nome="Já vir com a tradução ligada" ligada={l.traduzir} aoMudar={(traduzir) => mudar({ traduzir })} />
      {noApp && <p className="botoes"><button type="button" onClick={() => mudar({ monitor: (l.monitor + 1) % VOLTA_DOS_MONITORES })}>Passar para outro monitor</button>{l.monitor > 0 && <button type="button" onClick={() => mudar({ monitor: 0 })}>Voltar para o principal</button>}</p>}
      <small>Diga "liga a legenda" e eu mostro um cartão. Escrevo na tela o que o PC está tocando ou o que o microfone ouve, sem guardar nada. Dá para mudar falando: "legenda em cima", "legenda maior", "legenda no outro monitor".</small></div>
  );
}

/** O print não tem opção nenhuma: fica no PC e só sai quando a pessoa pede. */
function OpcoesDoGravador() {
  const c = useEstado((s) => s.retrato!.config);
  const existe = useEstado((s) => s.retrato!.gravador.existe);
  if (!existe) return null;
  const { gravador: g } = c;
  const mudar = (gravador: Partial<typeof g>) => configurar({ gravador });
  return (
    <>
      <h3>Prints e gravação da tela</h3>
      <p className="dica">Diga "tira um print", "print do outro monitor", "print do Discord" ou "grava a tela". Os prints ficam em Imagens, na pasta Menoli, e os vídeos em Vídeos, na pasta Menoli. Nada disso vai para a IA sozinho.</p>
      <Chave nome="Gravar a tela sem perguntar" dica='Só quando você pedir. Tudo que aparecer entra no vídeo, inclusive mensagens e senhas. Um aviso fica aceso no alto da janela, e "para de gravar" encerra.' ligada={c.gravarTela} aoMudar={(gravarTela) => configurar({ gravarTela })} />
      <Chave nome="Gravar o som do PC" dica="Entra tudo que tocar no computador, inclusive chamadas." ligada={g.som} aoMudar={(som) => mudar({ som })} />
      <Chave nome="Gravar o microfone" dica="Entra a sua voz, mesmo com a minha escuta no mudo." ligada={g.microfone} aoMudar={(microfone) => mudar({ microfone })} />
      <Campo nome="Monitor" dica="Contando da esquerda para a direita.">
        <select value={g.monitor} onChange={(e) => mudar({ monitor: e.target.value === 'principal' ? 'principal' : Number(e.target.value) })}>
          <option value={0}>O que eu estiver usando</option>
          <option value="principal">O principal do Windows</option>
          {Array.from({ length: Math.max(4, Number(g.monitor) || 0) }, (_, i) => <option key={i} value={i + 1}>Monitor {i + 1}</option>)}
        </select>
      </Campo>
      <Campo nome="Qualidade do vídeo" dica="A alta pesa mais no PC e deixa o arquivo maior.">
        <Escolha nome="Qualidade do vídeo" valor={g.qualidade} opcoes={[['leve', 'Leve'], ['normal', 'Normal'], ['alta', 'Alta']]} aoMudar={(qualidade) => mudar({ qualidade })} />
      </Campo>
      <Campo nome="Parar sozinho depois de">
        <select value={g.minutos} onChange={(e) => mudar({ minutos: Number(e.target.value) })}>
          {[...new Set([5, 10, 15, 30, 60, 120, 240, g.minutos])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{minutosDitos(m)}</option>)}
        </select>
      </Campo>
    </>
  );
}

function BotoesDoNavegador() {
  const [certeza, setCerteza] = useState(false);
  if (certeza) return <p className="botoes"><span className="motivo">Saio de todas as contas abertas no meu navegador e apago os dados dos sites de lá. O Chrome e o Edge não mudam.</span><button type="button" autoFocus onClick={() => setCerteza(false)}>Deixar como está</button><button type="button" onClick={() => { acao('mostrar_navegador', { fazer: 'limpar' }); setCerteza(false); }}>Sair e limpar</button></p>;
  return <p className="botoes"><button type="button" onClick={() => acao('mostrar_navegador', { fazer: 'abrir' })}>Abrir o meu navegador</button><button type="button" onClick={() => setCerteza(true)}>Sair das contas e limpar</button></p>;
}

function TelaAba() {
  const c = useEstado((s) => s.retrato!.config);
  const ia = useEstado((s) => s.retrato!.provedores.find((p) => p.id === s.retrato!.config.cerebro));
  const temCamera = useEstado((s) => s.retrato!.mao.tem);
  const camera = useEstado((s) => s.retrato!.camera);
  const noApp = window.menoliApp !== undefined;
  return (
    <div className="grade">
      <Chave nome="Deixar eu ver sua tela" dica={`${c.verTela && c.telaSempre ? 'Olho quando o assunto é a tela.' : 'Só fotografo quando você pede, e pergunto antes, a não ser com o "Permitir tudo" ligado.'} A foto não é guardada neste PC.`} ligada={c.verTela} aoMudar={(verTela) => configurar({ verTela })} />
      {c.verTela && <Chave nome="Ver sempre, sem perguntar" dica='Fale do que está na tela, como "o que é isso aqui?", e eu já olho. Entre um pedido e outro, não fotografo nada.' ligada={c.telaSempre} aoMudar={(telaSempre) => configurar({ telaSempre })} />}
      {(c.verTela || c.verCamera || c.usarTela || (noApp && c.usarNavegador)) && <p className="alerta">{ia?.grupo === 'local' ? `A foto vai para ${ia.nome}, no endereço que você configurou.` : `A foto vai para ${ia?.nome ?? 'a IA em uso'}, pela internet. Tudo que aparecer nela vai junto.`}</p>}
      <p className="dica">Peça "olha esse erro na minha tela" ou "acompanha minha tela", que vale por 10 minutos. "Para de ver a tela" encerra.</p>
      {temCamera && <Chave nome="Deixar eu olhar pela câmera" dica={c.cameraSempre ? 'Olho quando o assunto é você ou o que você mostra. A foto não é guardada neste PC.' : 'Peça "o que eu estou segurando?". Abro uma janelinha com a imagem, tiro uma foto e fecho. A foto não é guardada neste PC.'} ligada={c.verCamera} aoMudar={(verCamera) => configurar({ verCamera })} />}
      {temCamera && c.verCamera && <Chave nome="Deixar a câmera sempre ligada" dica={camera.etapa === 'esperando' ? camera.motivo : 'Fale de você ou do que está mostrando, e eu já vejo. Um aviso fica aceso no alto da janela. Nada é gravado, e entre um pedido e outro nenhuma imagem sai deste PC. Quando o OBS abrir, deixo a câmera para ele.'} ligada={c.cameraSempre} aoMudar={(cameraSempre) => configurar({ cameraSempre })} />}
      {temCamera && c.verCamera && c.cameraSempre && <Chave nome="Mostrar a minha imagem no canto da tela" dica="Como um espelho, por cima dos outros programas. Arraste para mudar de lugar. Ela some no modo jogo e enquanto a mãozinha usa a tela." ligada={c.cameraNaTela} aoMudar={(cameraNaTela) => configurar({ cameraNaTela })} />}
      {temCamera && <Chave nome="Deixar eu usar o mouse e o teclado" dica='Peça "clica em Salvar" ou "abre o YouTube e pausa o vídeo". Minha mãozinha aparece na tela e você vê tudo. Esc para na hora. Antes de enviar, apagar, instalar, comprar ou dar permissão, eu pergunto. Senha, cartão e captcha são sempre com você.' ligada={c.usarTela} aoMudar={(usarTela) => configurar({ usarTela })} />}
      {noApp && <Chave nome="Deixar eu usar o meu navegador" dica='Peça "no seu navegador, compara o preço desse teclado em três lojas". Abro uma janela só minha, e o seu mouse continua livre. Antes de enviar, comprar, baixar ou dar permissão, eu pergunto. Banco, senha, cartão e captcha são sempre com você.' ligada={c.usarNavegador} aoMudar={(usarNavegador) => configurar({ usarNavegador })} />}
      {noApp && <BotoesDoNavegador />}
      <OpcoesDoGravador />
      <OpcoesDaLegenda />
      <OpcoesDaMao />
      <Lista titulo="Nunca olhar" dica="Se uma destas janelas estiver aberta na tela, eu não fotografo. Senhas, bancos e navegação privada já entram quando dá para reconhecer pelo título. Alguns navegadores não mostram isso no título, então minimize antes." exemplo="Parte do título ou nome do programa" botao="Incluir" valor={c.nuncaVer} aoMudar={(nuncaVer) => configurar({ nuncaVer })} />
    </div>
  );
}

function PluginsAba() {
  const r = useEstado((s) => s.retrato)!;
  const ligar = (id: string, v: boolean) => configurar({ plugins: v ? [...r.config.plugins, id] : r.config.plugins.filter((x) => x !== id) });
  return (
    <div className="grade">
      <p className="dica">Plugins são pequenos programas que ensinam coisas novas. Eles rodam com o mesmo acesso que este app tem ao seu PC, então só ligue os que você escreveu ou confia. Coloque os seus em <code>{r.pastaDados}/plugins</code>.</p>
      {r.demonstracao && <p className="nada">Plugins só existem no app instalado.</p>}
      {r.plugins.map((p) => <div key={p.id}><Chave nome={p.nome} dica={`${p.descricao}${p.origem === 'exemplo' ? ' (exemplo do projeto)' : ''}`} ligada={p.ligado} aoMudar={(v) => ligar(p.id, v)} />{p.erro && <p className="ruim">{p.erro}</p>}</div>)}
    </div>
  );
}

/** Prévia parada da forma, desenhada com os mesmos pontos do corpo na tela. */
function MiniForma({ id, desenhos, cor }: { id: string; desenhos: Desenho[]; cor: string }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const pecas = desenhos.find((d) => d.id === id)?.pecas;
  useEffect(() => {
    const c = tela.current?.getContext('2d');
    if (!c) return;
    const nitido = 2;
    const lado = 64 * nitido;
    c.canvas.width = c.canvas.height = lado;
    const { pos, dir, cor: cores, frente } = nuvemDe(id, desenhos, 1500);
    const [a, b] = frente ? [0.3, 0.08] : [0.55, 0.45];
    for (let i = 0; i < pos.length / 3; i++) {
      const [x, y, z] = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
      const x1 = x * Math.cos(a) + z * Math.sin(a);
      const z1 = z * Math.cos(a) - x * Math.sin(a);
      const y1 = y * Math.cos(b) - z1 * Math.sin(b);
      const z2 = z1 * Math.cos(b) + y * Math.sin(b);
      const luz = dir[i * 4 + 3]!;
      c.globalAlpha = Math.min(1, 0.16 + Math.max(0, z2) * 0.3 + luz * 0.5);
      c.fillStyle = cores[i * 4 + 3] ? `rgb(${[0, 1, 2].map((k) => Math.round(cores[i * 4 + k]! ** (1 / 2.2) * 255)).join(' ')})` : cor;
      c.fillRect((x1 / 4.1 + 0.5) * lado, (0.5 - y1 / 4.1) * lado, 1.1 * nitido, 1.1 * nitido);
    }
  }, [id, pecas, cor]);
  return <canvas ref={tela} aria-hidden="true" />;
}

function EscolherForma({ simples }: { simples?: boolean }) {
  const c = useEstado((s) => s.retrato!.config);
  const desenhos = useEstado((s) => s.retrato!.desenhos);
  const agora = c.corpo === 'avatar' ? 'personagem' : c.forma;
  const usar = (id: string) => configurar(id === 'personagem' ? { corpo: 'avatar' } : { corpo: 'nucleo', forma: id });
  const itens = [...FORMAS.map((f) => ({ id: f.id, nome: f.nome, dele: false })), ...(simples ? [] : desenhos.map((d) => ({ id: d.id, nome: d.nome, dele: true })))];
  return (
    <div className="campo"><span>Forma</span>
      <div className="formas" role="radiogroup" aria-label="Forma">
        {itens.map((f) => (
          <div key={f.id}>
            <button role="radio" aria-checked={agora === f.id} onClick={() => usar(f.id)}><MiniForma id={f.id} desenhos={desenhos} cor={PALETAS[c.tema].base} />{f.nome}</button>
            {f.dele && <button className="tirar" aria-label={`Apagar o desenho ${f.nome}`} onClick={() => acao('apagar_desenho', { nome: f.id })}><Icone n="lixo" /></button>}
          </div>
        ))}
      </div>
      {!simples && <small>Diga "vira um gato" ou peça o que quiser, como "vira um dragão": com uma IA ligada, eu mesmo me desenho e guardo aqui.</small>}
    </div>
  );
}

const TEMAS: ReadonlyArray<readonly [Tema, string]> = [['verde', 'Verde'], ['ambar', 'Âmbar'], ['oceano', 'Oceano'], ['violeta', 'Violeta'], ['claro', 'Claro']];
function Versao() {
  const { versao, config, demonstracao } = useEstado((s) => s.retrato)!;
  if (demonstracao) return null;
  return (
    <>
      <Chave nome="Avisar quando sair versão nova" dica={`Olho no GitHub duas vezes por dia, sem mandar nada seu, e mostro no alto da tela. Só baixo e troco com o seu clique. Você está na ${versao}.`} ligada={config.avisarVersao} aoMudar={(avisarVersao) => configurar({ avisarVersao })} />
      <div className="campo"><span className="botoes"><button type="button" onClick={() => enviar({ tipo: 'versao', fazer: 'olhar' })}>Procurar versão nova agora</button></span></div>
    </>
  );
}

export function Aparencia({ simples }: { simples?: boolean }) {
  const c = useEstado((s) => s.retrato!.config);
  const percebeJogo = useEstado((s) => s.retrato!.jogo.percebe);
  return (
    <div className="grade">
      <Campo nome="Meu nome" dica="É por ele que você me chama. Nomes de duas ou mais sílabas são mais fáceis de ouvir."><Texto valor={c.nome} aoSalvar={(nome) => configurar({ nome })} maxLength={24} /></Campo>
      <div className="campo"><span>Cor</span><div className="temas" role="radiogroup" aria-label="Cor">{TEMAS.map(([id, nome]) => <button key={id} role="radio" aria-checked={c.tema === id} onClick={() => configurar({ tema: id })} style={{ '--c': PALETAS[id].base, '--f': PALETAS[id].fundo } as React.CSSProperties}><i />{nome}</button>)}</div></div>
      <EscolherForma simples={simples} />
      {!simples && <Campo nome={`Tamanho: ${Math.round(c.tamanho * 100)}%`}><input type="range" min={0.6} max={1.4} step={0.05} value={c.tamanho} onChange={(e) => configurar({ tamanho: Number(e.target.value) })} /></Campo>}
      {!simples && <Campo nome={`Brilho: ${Math.round(c.brilho * 100)}%`}><input type="range" min={0.2} max={1.6} step={0.05} value={c.brilho} onChange={(e) => configurar({ brilho: Number(e.target.value) })} /></Campo>}
      {window.menoliApp?.letra && <Campo nome={`Tamanho das letras: ${Math.round(c.letra * 100)}%`} dica="Muda tudo nesta janela. Também com Ctrl e +, Ctrl e -, ou dizendo &quot;aumenta a letra da tela&quot;."><input type="range" min={LETRA_DO_APP.min} max={LETRA_DO_APP.max} step={0.1} value={c.letra} onChange={(e) => configurar({ letra: Number(e.target.value) })} /></Campo>}
      {!simples && <div className="campo"><span>Qualidade</span><Escolha nome="Qualidade" valor={c.qualidade} opcoes={[['leve', 'Leve'], ['normal', 'Normal'], ['alta', 'Alta']]} aoMudar={(qualidade) => configurar({ qualidade })} /><small>A leve quase não usa a placa de vídeo. Se a tela engasgar, eu diminuo sozinho.</small></div>}
      {!simples && <AtalhosDoTeclado />}
      {!simples && percebeJogo && <Chave nome="Entrar sozinho no modo jogo" dica="Com um jogo em tela cheia, a animação para, a voz pesada sai da placa de vídeo e os avisos esperam o fim. Lembretes continuam. Desligado, só entra quando você fala &quot;modo jogo&quot;." ligada={c.jogoSozinho} aoMudar={(jogoSozinho) => configurar({ jogoSozinho })} />}
      {!simples && <Chave nome="Mostrar os limites de uso" dica="Uma bolinha no canto com quanto você já usou da sessão e da semana da IA. Aparece quando uma das suas IAs informar o limite." ligada={c.limites.mostrar} aoMudar={(mostrar) => configurar({ limites: { mostrar } })} />}
      {!simples && c.limites.mostrar && <div className="campo"><span>Canto dos limites</span><Escolha nome="Canto dos limites" valor={c.limites.canto} opcoes={[['cima-esquerda', 'Em cima, à esquerda'], ['cima-direita', 'Em cima, à direita'], ['baixo-esquerda', 'Embaixo, à esquerda'], ['baixo-direita', 'Embaixo, à direita']]} aoMudar={(canto) => configurar({ limites: { canto } })} /></div>}
      {!simples && <Versao />}
    </div>
  );
}

/** Aprende a voz de quem usa e, se a pessoa quiser, ignora as outras. */
function SoMinhaVoz() {
  const { dono: d, config } = useEstado((s) => s.retrato)!;
  const controle = useVoz();
  const [erro, setErro] = useState('');
  const parar = useRef<() => void>(() => undefined);
  const aprendendo = d.aprendendo !== null;
  useEffect(() => () => { parar.current(); }, []);
  useEffect(() => { if (!aprendendo) parar.current(); }, [aprendendo]);
  const comecar = async () => {
    setErro('');
    try {
      const fim = await controle.ensinar(() => undefined);
      parar.current = () => { parar.current = () => undefined; fim(); enviar({ tipo: 'dono', fazer: 'parar' }); };
      enviar({ tipo: 'dono', fazer: 'comecar' });
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui usar o microfone.'); }
  };
  const z = d.modelo;
  if (!z.instaladas) return (
    <div className="campo"><span>Só a minha voz</span>
      {z.etapa === 'parado'
        ? <button onClick={() => enviar({ tipo: 'dono', fazer: 'baixar' })}>{z.parcial ? 'Continuar o download' : `Baixar o modelo (${megas(z.total)})`}</button>
        : <button onClick={() => enviar({ tipo: 'dono', fazer: 'cancelar' })}>Cancelar, {megas(z.feito)} de {megas(z.total)}</button>}
      <small>Para eu reconhecer a sua voz e ignorar as outras. Tudo é comparado neste PC.</small>
      {z.erro && <small className="ruim">{z.erro}</small>}
    </div>
  );
  return (
    <>
      <Chave nome="Só a minha voz" dica={d.temPerfil ? 'Ignoro outras pessoas e a TV. É um filtro, não uma tranca: uma gravação sua ou uma voz parecida pode passar, então ações sensíveis continuam pedindo confirmação.' : 'Primeiro me ensine a sua voz, aqui embaixo.'} ligada={config.voz.soMinha && d.temPerfil} aoMudar={(soMinha) => { if (d.temPerfil) configurar({ voz: { soMinha } }); }} />
      <div className="campo"><span>Ensinar minha voz</span>
        {d.aprendendo ? <>
          <p role="status">Leia em voz alta, {d.aprendendo.feitas + 1} de 5: <b>{d.aprendendo.frase}</b></p>
          {d.aprendendo.recado && <small className="ruim">{d.aprendendo.recado}</small>}
          <button onClick={() => parar.current()}>Cancelar</button>
        </> : <span className="junto">
          <button onClick={() => void comecar()}>{d.temPerfil ? 'Ensinar de novo' : 'Ler 5 frases'}</button>
          {d.temPerfil && <button onClick={() => enviar({ tipo: 'dono', fazer: 'esquecer' })}>Apagar minha voz</button>}
        </span>}
        {!d.aprendendo && <small>{d.temPerfil ? 'Guardo só uma medida da voz, nunca o som. Ela fica neste PC e não vai para nenhuma IA.' : 'Use o microfone de sempre, em um lugar sem outras vozes.'}</small>}
        {erro && <small className="ruim">{erro}</small>}
      </div>
      {d.temPerfil && config.voz.soMinha && (
        <div className="campo"><span>Exigência</span>
          <Escolha nome="Exigência" valor={config.voz.rigor} aoMudar={(rigor) => configurar({ voz: { rigor } })} opcoes={[['solto', 'Baixa'], ['normal', 'Normal'], ['rigoroso', 'Alta']]} />
          <small>{d.convidadoAte ? `Ouvindo qualquer pessoa até ${new Date(d.convidadoAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : 'Se eu ignorar você, baixe. Para outra pessoa falar por 10 minutos, diga "escuta o convidado".'}</small>
        </div>
      )}
    </>
  );
}

function SemCensura() {
  const r = useEstado((s) => s.retrato)!;
  const lista = useEstado((s) => s.semCensura);
  const [escolhido, setEscolhido] = useState('');
  const [maior, setMaior] = useState(false);
  const { estado, modelo } = r.semCensura;
  const buscar = () => { useEstado.setState({ semCensura: null }); enviar({ tipo: 'modelos_sem_censura' }); };
  useEffect(() => { if (!r.demonstracao) buscar(); }, []);
  const atual = escolhido || lista?.modelos[0]?.nome || '';
  const impede = vozQueSai(r.config.voz);
  if (r.demonstracao) return <p className="dica">Este modo só existe no aplicativo instalado, porque a conversa roda em um modelo do seu PC.</p>;
  if (estado !== 'desligado') return (
    <div className="grade">
      <h3>{estado === 'ligando' ? 'Carregando o modelo' : 'Ligado'}</h3>
      <p className="dica">{modelo}. {estado === 'ligando' ? 'Da primeira vez pode levar um minuto.' : 'A conversa fica só neste PC e some quando você desligar. Tudo que muda algo no PC pergunta antes.'}</p>
      <button onClick={() => enviar({ tipo: 'sem_censura', ligar: false })}>{estado === 'ligando' ? 'Cancelar' : 'Desligar'}</button>
    </div>
  );
  return (
    <div className="grade">
      <p className="dica">Conversa com um modelo do seu Ollama que não recusa assuntos. Nada vai para a nuvem, e ele não lê nem guarda nada na sua memória. O modo desliga quando o app fecha.</p>
      <p className="dica">Vale só para a conversa: apagar, enviar, instalar e tudo que muda algo no PC continua perguntando antes.</p>
      {!lista ? <p className="dica">Procurando modelos no Ollama…</p> : lista.erro ? <p className="alerta">{lista.erro}</p> : lista.modelos.length > 0 && (
        <Campo nome="Modelo" dica={lista.modelos.find((m) => m.nome === atual)?.ferramentas === false ? 'Este só conversa: não abre programas nem usa ferramentas.' : 'Quanto maior, melhor a resposta e mais memória da placa ele usa.'}>
          <select value={atual} onChange={(e) => setEscolhido(e.target.value)}>{lista.modelos.map((m) => <option key={m.nome} value={m.nome}>{m.nome} ({(m.bytes / 1e9).toFixed(1).replace('.', ',')} GB)</option>)}</select>
        </Campo>
      )}
      {lista && !lista.erro && !lista.modelos.length && (
        <>
          <p>Você ainda não tem um modelo deste tipo. Para baixar um, rode o comando no terminal:</p>
          {SUGESTOES_SEM_CENSURA.map((s) => <Campo key={s.nome} nome={`${s.nome}, ${s.tamanho}`} dica={`${s.placa}. Licença ${s.licenca}.`}><input readOnly value={s.comando} onFocus={(e) => e.target.select()} /></Campo>)}
        </>
      )}
      {impede && <p className="alerta">{impede}</p>}
      <p className="alerta">O modelo pode dizer coisas erradas, ofensivas ou perigosas. Você responde pelo uso. Não vale para nada ilegal nem para conteúdo sexual com menores.</p>
      <Chave nome="Tenho 18 anos ou mais" dica="Precisa confirmar a cada vez que ligar." ligada={maior} aoMudar={setMaior} />
      <div className="testar">
        <button className="principal" disabled={!maior || !atual || Boolean(impede)} onClick={() => enviar({ tipo: 'sem_censura', ligar: true, modelo: atual, maior: true })}>Ligar</button>
        <button onClick={buscar}>Procurar de novo</button>
      </div>
    </div>
  );
}

const ABAS = { cerebro: ['Cérebro', Cerebro], voz: ['Voz', Voz], aparencia: ['Aparência', Aparencia], permissoes: ['Permissões', Permissoes], agentes: ['Arquivos e agentes', ArquivosEAgentes], equipe: ['Seus agentes', Equipe], conectores: ['Conectores', Conectores], tela: ['Tela', TelaAba], plugins: ['Plugins', PluginsAba], memoria: ['Memória', Memoria], habilidades: ['Habilidades', Habilidades], celular: ['Celular', Celular], onde: ['PC ou nuvem', OndeRoda], livre: ['Sem censura', SemCensura] } as const;
/** O que é do computador não aparece no celular. */
const NO_CELULAR = { cerebro: ABAS.cerebro, voz: ABAS.voz, aparencia: ABAS.aparencia, permissoes: ABAS.permissoes, aparelho: ['Este celular', EsteCelular], meu_pc: ['Meu PC', MeuPcAba], memoria: ABAS.memoria, habilidades: ABAS.habilidades } as const;

/** A demonstração não está em um PC nem em um servidor. */
const { onde: _ondeDemo, ...NA_DEMONSTRACAO } = ABAS;
/** Em um servidor não há tela nem câmera, e aparece quem pode entrar. */
const { tela: _tela, livre: _livre, onde: _onde, ...COMUNS } = ABAS;
const NA_NUVEM = { ...COMUNS, servidor: ['Servidor', Servidor] } as const;

export function Configuracoes() {
  const aba = useEstado((s) => s.aba);
  const noCelular = useEstado((s) => s.retrato?.aparelho !== undefined);
  const nuvem = useEstado((s) => s.retrato?.nuvem === true);
  const demonstracao = useEstado((s) => s.retrato?.demonstracao === true);
  const abas: Partial<Record<string, readonly [string, React.ComponentType]>> = noCelular ? NO_CELULAR : nuvem ? NA_NUVEM : demonstracao ? NA_DEMONSTRACAO : ABAS;
  const Conteudo = (abas[aba] ?? ABAS.cerebro)[1];
  return (
    <Janela titulo="Configurações">
      <div className="config">
        <nav>{Object.entries(abas).map(([id, a]) => <button key={id} aria-current={aba === id} onClick={() => useEstado.setState({ aba: id })}>{a![0]}</button>)}</nav>
        <div className="rolar" key={aba}><Conteudo /></div>
      </div>
    </Janela>
  );
}
