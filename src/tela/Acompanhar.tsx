import { useEffect, useMemo, useRef, useState } from 'react';
import { aberta, ESTADOS_DO_QUADRO, quadro, type Tarefa } from '../../nucleo/andamento';
import { comAPessoa } from '../../nucleo/objetivos';
import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';
import { NavegadorNaTela } from './NavegadorNaTela';
import { novos } from '../../nucleo/ronda';
import { oQueVem } from '../../nucleo/sozinho';
import { MeusPaineis } from './MeusPaineis';
import { Miniapps } from './Miniapps';
import { Objetivos } from './Objetivos';
import { Ronda } from './Ronda';
import { Estudar } from './Estudar';
import { Live } from './Live';
import { Etapas } from './Pecas';
import { Fora } from './Fora';
import { Sozinho } from './Sozinho';
import { SuaLista } from './SuaLista';
import { Texto } from './Texto';

const DE: Record<NonNullable<Tarefa['por']>, string> = { terminal: 'Pelo terminal', celular: 'Pelo celular', pc: 'Pelo celular' };
const abrir = (ver: 'tarefas' | 'objetivos' | 'ronda' | 'paineis' | 'miniapps' | 'estudar' | 'live' | 'navegador' | ''): void => useEstado.setState({ acompanhar: ver, ...(ver === 'estudar' ? { baralhoAberto: '', estudo: null } : {}), ...(ver ? { previa: null, atelie: '' } : {}) });

/** "42 s", "3 min", "1 h 20 min". */
function quanto(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60);
  return s < 60 ? `${s} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** Quantas coisas estão vivas agora, para o botão do topo. */
export function BotaoAcompanhar() {
  const retrato = useEstado((s) => s.retrato)!;
  const visto = useEstado((s) => s.acompanhar);
  const tarefas = useMemo(() => quadro(retrato), [retrato]);
  const vivas = tarefas.filter((t) => aberta(t.estado)).length, espera = tarefas.some((t) => t.estado === 'esperando');
  const nome = vivas ? `Acompanhar: ${vivas} ${vivas === 1 ? 'tarefa aberta' : 'tarefas abertas'}` : 'Acompanhar o que eu estou fazendo';
  return <button className={`acompanhar-botao${espera ? ' espera' : ''}`} aria-label={nome} title={nome} aria-pressed={visto !== ''} onClick={() => abrir(visto ? '' : 'tarefas')}><Icone n="quadro" />{vivas > 0 && <b>{vivas}</b>}</button>;
}

function parar(t: Tarefa): void {
  if (t.tipo === 'pedido') enviar({ tipo: 'quadro', fazer: 'parar', id: t.id });
  else if (t.tipo === 'agente') enviar({ tipo: 'agente', fazer: 'parar', id: t.alvo! });
  else if (t.tipo === 'codigo') enviar({ tipo: 'cancelar_servico', id: t.id });
  else if (t.tipo === 'comando') enviar({ tipo: 'parar_comando', numero: Number(t.alvo) });
  else if (t.tipo === 'imagem') enviar({ tipo: 'atelie', fazer: 'parar', id: t.id });
}

function Linha({ t, agora }: { t: Tarefa; agora: number }) {
  const [vendo, setVendo] = useState(false);
  const viva = aberta(t.estado), inicio = Date.parse(t.inicio), fim = t.fim ? Date.parse(t.fim) : agora;
  const quem = [t.quem, t.por && DE[t.por], t.fundo && 'Em segundo plano'].filter(Boolean).join(', ');
  const tempo = Number.isNaN(inicio) ? '' : viva && !t.fim ? quanto(agora - inicio) : `levou ${quanto(fim - inicio)}, às ${new Date(fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  const daConversa = t.fundo || (t.conversa && !viva);
  return (
    <li className={`tarefa ${t.estado}`}>
      <i className="marca-da-tarefa" aria-hidden="true" />
      <div>
        <h4 title={t.titulo}>{t.titulo}</h4>
        {t.agora && viva && <p className="agora">{t.agora}</p>}
        <p className="de-quem">{[quem, tempo].filter(Boolean).join(' · ')}</p>
        {viva && t.etapas && <Etapas lista={t.etapas} andando={t.estado === 'andamento'} />}
        {vendo && t.resultado && <div className="resultado-da-tarefa"><Texto texto={t.resultado} /></div>}
        <p className="botoes">
          {viva && t.navegador && <button onClick={() => abrir('navegador')}>Ver o navegador</button>}
          {t.tipo === 'imagem' && <button onClick={() => useEstado.setState({ atelie: 'criar', acompanhar: '', previa: null })}>Abrir no Estúdio</button>}
          {t.resultado && <button aria-expanded={vendo} onClick={() => setVendo(!vendo)}>{vendo ? 'Esconder' : t.estado === 'erro' ? 'Ver o erro' : 'Ver o resultado'}</button>}
          {t.estado === 'analise' && t.tipo === 'agente' && <button onClick={() => enviar({ tipo: 'quadro', fazer: 'olhei', id: t.id })}>Já olhei</button>}
          {daConversa && <button onClick={() => enviar(t.fundo ? { tipo: 'fundo', fazer: 'abrir', id: t.fundo } : { tipo: 'conversa', fazer: 'abrir', id: t.conversa! })}>Abrir a conversa</button>}
          {viva && !t.fim && t.tipo !== 'corte' && <button className="para" onClick={() => parar(t)}>Parar</button>}
        </p>
      </div>
    </li>
  );
}

function Tarefas({ sozinho }: { sozinho: boolean }) {
  const retrato = useEstado((s) => s.retrato)!;
  const tarefas = useMemo(() => quadro(retrato), [retrato]);
  const vivas = tarefas.some((t) => aberta(t.estado) && !t.fim);
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    setAgora(Date.now());
    if (!vivas) return;
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [vivas]);
  const aLista = <><Fora /><Sozinho aberto={sozinho} />{!tarefas.length && <p className="nada-agora">Nada em andamento. O que você pedir aparece aqui enquanto eu faço, com cada etapa.</p>}</>;
  const temSozinho = sozinho || retrato.sozinho?.espera !== undefined || (retrato.sozinho !== undefined && oQueVem(retrato, new Date()).length > 0);
  if (!tarefas.length && !retrato.fora && !temSozinho && !(retrato.adiantar && (retrato.adiantar.ligado || retrato.tarefas.some((t) => !t.feita)))) return <div className="nada-no-quadro"><p>Nada em andamento.</p><p>O que você pedir aparece aqui enquanto eu faço, com cada etapa. Os agentes, os comandos do terminal e o que ficar em segundo plano também.</p></div>;
  return (
    <div className="quadro">
      {aLista}
      {ESTADOS_DO_QUADRO.map(({ estado, nome }) => {
        const daqui = tarefas.filter((t) => t.estado === estado);
        return daqui.length > 0 && <section key={estado} aria-label={nome}><h3>{nome}<span>{daqui.length}</span></h3><ul>{daqui.map((t) => <Linha key={t.id} t={t} agora={agora} />)}</ul></section>;
      })}
      {tarefas.some((t) => !aberta(t.estado)) && <button className="link limpar-quadro" onClick={() => enviar({ tipo: 'quadro', fazer: 'limpar' })}>Limpar o que terminou</button>}
      <SuaLista />
    </div>
  );
}

/** O que ele está fazendo, ao lado da conversa: as tarefas, o que leva dias, ou o navegador dele ao vivo. */
export function Acompanhar({ ver }: { ver: 'tarefas' | 'objetivos' | 'ronda' | 'paineis' | 'miniapps' | 'estudar' | 'sozinho' | 'live' | 'navegador' }) {
  const navegador = useEstado((s) => s.retrato?.navegador);
  const ronda = useEstado((s) => s.retrato!.ronda);
  const temMiniapps = useEstado((s) => s.retrato!.miniapps !== undefined);
  const live = useEstado((s) => s.retrato!.live);
  const noAr = live?.live?.etapa === 'lendo', perguntas = live?.live?.perguntas.filter((q) => !q.feita).length ?? 0;
  const achou = ronda ? novos(ronda).length : 0;
  const qual = (ver === 'navegador' && !navegador?.existe) || (ver === 'ronda' && !ronda) || (ver === 'miniapps' && !temMiniapps) || (ver === 'live' && !live) || ver === 'sozinho' ? 'tarefas' : ver;
  const esperam = useEstado((s) => s.retrato!.objetivos.lista.some((o) => o.estado === 'andando' && comAPessoa(o).length > 0));
  const estudar = useEstado((s) => s.retrato!.baralhos.reduce((n, b) => n + b.hoje, 0));
  const abas = useRef<HTMLDivElement>(null);
  // Em tela estreita as abas rolam, e a aberta precisa estar à vista.
  useEffect(() => { abas.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [qual]);
  return (
    <section className="previa acompanhar" aria-label="Acompanhar">
      <header>
        <div role="tablist" aria-label="O que acompanhar" ref={abas}>
          <button role="tab" aria-selected={qual === 'tarefas'} onClick={() => abrir('tarefas')}>Tarefas</button>
          <button role="tab" aria-selected={qual === 'objetivos'} onClick={() => abrir('objetivos')}>Objetivos{esperam && <i className="espera" aria-label="esperando você" />}</button>
          {ronda && <button role="tab" aria-selected={qual === 'ronda'} onClick={() => abrir('ronda')}>Ronda{achou > 0 && <i className="espera" aria-label={achou === 1 ? 'uma coisa nova' : `${achou} coisas novas`} />}</button>}
          <button role="tab" aria-selected={qual === 'paineis'} onClick={() => abrir('paineis')}>Painéis</button>
          {temMiniapps && <button role="tab" aria-selected={qual === 'miniapps'} onClick={() => abrir('miniapps')}>Miniapps</button>}
          <button role="tab" aria-selected={qual === 'estudar'} onClick={() => abrir('estudar')}>Estudar{estudar > 0 && <i className="espera" aria-label={`${estudar} para hoje`} />}</button>
          {live && (live.live || qual === 'live') && <button role="tab" aria-selected={qual === 'live'} onClick={() => abrir('live')}>Live{noAr && <i aria-label={perguntas ? `lendo o chat, ${perguntas} em aberto` : 'lendo o chat'} />}</button>}
          {navegador?.existe && <button role="tab" aria-selected={qual === 'navegador'} onClick={() => abrir('navegador')}>Navegador{navegador.usando && <i aria-label="em uso" />}</button>}
        </div>
        <button aria-label="Fechar" title="Fechar" onClick={() => abrir('')}><Icone n="fechar" /></button>
      </header>
      {qual === 'tarefas' ? <Tarefas sozinho={ver === 'sozinho'} /> : qual === 'objetivos' ? <Objetivos /> : qual === 'ronda' ? <Ronda /> : qual === 'paineis' ? <MeusPaineis /> : qual === 'miniapps' ? <Miniapps /> : qual === 'estudar' ? <Estudar /> : qual === 'live' ? <Live /> : <NavegadorNaTela />}
    </section>
  );
}
