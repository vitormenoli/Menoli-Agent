import { useEffect, useRef, useState } from 'react';
import { conversaEmTexto, conviteNaLingua, LINGUAS, nomeDaLingua, type CodigoDeLingua, type FalaTraduzida } from '../../nucleo/interprete';
import { configurar, enviar, recado, useEstado } from '../estado';
import { calarInterprete, comecarInterprete, interpretaAqui, repetirTraducao } from '../voz/interprete';
import { Chave, useDestino, Veu } from './Pecas';

const parar = () => enviar({ tipo: 'interprete', fazer: 'parar' });
/** De quem fala sem parar, só o fim cabe na linha. */
const MAX_OUVINDO = 110;
const comMaiuscula = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** O foco fica no não: um Enter que já estava a caminho não pode começar. */
function Pedido() {
  const pedida = useEstado((s) => s.retrato!.interprete.lingua);
  const mutado = useEstado((s) => s.retrato!.config.voz.mutado);
  const destino = useDestino('O que vocês disserem, em texto,');
  const [lingua, setLingua] = useState<CodigoDeLingua>(pedida);
  const [comVoz, setComVoz] = useState(true);
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => { setLingua(pedida); }, [pedida]);
  const nao = mutado ? 'O microfone está no mudo. Ligue ele no alto da tela.' : destino ? '' : 'Para traduzir eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.';
  const comecar = async () => { setAbrindo(true); setErro(await comecarInterprete(lingua, comVoz, destino!.id)); setAbrindo(false); };
  return (
    <Veu aoSair={parar}>
      <section className="confirmar pedir-interprete" role="dialog" aria-modal="true" aria-labelledby="int-t">
        <h2 id="int-t">Intérprete</h2>
        <p className="aprender-texto">Você fala português, a outra pessoa fala a língua dela, e eu digo a tradução em voz alta para cada um. Escuto aqui no seu PC e não guardo nada: nem o som, nem o texto. Posso ouvir um número errado, então confira preço e horário na tela.</p>
        <label className="lingua-da-outra"><span>A outra pessoa fala</span>
          <select value={lingua} onChange={(e) => setLingua(e.target.value as CodigoDeLingua)}>{LINGUAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select>
        </label>
        <Chave nome="Falar a tradução em voz alta" ligada={comVoz} aoMudar={setComVoz} dica="Desligada, a tradução aparece só na tela." />
        {destino && <p className="aprender-texto">{destino.dica}</p>}
        {(erro || nao) && <p className="motivo ruim" role="alert">{erro || nao}</p>}
        <footer><button autoFocus onClick={parar}>Agora não</button><button className="principal" disabled={nao !== '' || abrindo} onClick={() => void comecar()}>{abrindo ? 'Abrindo o microfone' : 'Começar'}</button></footer>
      </section>
    </Veu>
  );
}

export function PedidoDeInterprete() {
  const etapa = useEstado((s) => s.retrato?.interprete.etapa);
  const cartao = useEstado((s) => s.confirmacao !== null);
  return etapa === 'pedido' && !cartao ? <Pedido /> : null;
}

/** Cada um lê só a sua coluna: a da esquerda está sempre em português, e a da direita sempre na outra língua. */
function Linha({ f, lingua, ultima }: { f: FalaTraduzida; lingua: CodigoDeLingua; ultima: boolean }) {
  const daqui = f.lado === 'voce';
  const dita = <p className="dita" lang={daqui ? 'pt-BR' : lingua}>{f.original}</p>;
  const traduzida = f.falhou ? <p className="dita"><button onClick={() => enviar({ tipo: 'interprete', fazer: 'tentar', id: f.id })}>Não traduzi. Tentar de novo</button></p>
    : <p className="traduzida" lang={daqui ? lingua : 'pt-BR'}>{f.traducao || <i aria-label="Traduzindo" />}</p>;
  return (
    <li className={ultima ? 'ultima' : undefined}>
      <div>{daqui ? dita : traduzida}</div><div>{daqui ? traduzida : dita}</div>
      <button className="era-outra" title="Traduzir de novo, no outro sentido" onClick={() => enviar({ tipo: 'interprete', fazer: 'trocar', id: f.id })}>{daqui ? `Isso era ${nomeDaLingua(lingua)}` : 'Isso era português'}</button>
    </li>
  );
}

function Conversa() {
  const e = useEstado((s) => s.retrato!.interprete);
  const c = useEstado((s) => s.interpretada);
  const falando = useEstado((s) => s.interpreteFala);
  const mudo = useEstado((s) => s.retrato!.config.voz.mutado);
  const lista = useRef<HTMLUListElement>(null);
  const colado = useRef(true);
  // Acompanha o fim, a não ser que a pessoa tenha subido para reler.
  useEffect(() => { const l = lista.current; if (l && colado.current) l.scrollTop = l.scrollHeight; }, [c.falas]);
  const nome = nomeDaLingua(e.lingua);
  const ultima = c.falas.findLast((f) => f.traducao);
  const estado = mudo ? 'O microfone está no mudo' : e.pausado ? 'Pausado' : falando ? (c.falas.length ? 'Falando a tradução' : 'Avisando a outra pessoa') : c.falando || c.ouvindo ? 'Ouvindo' : c.traduzindo ? 'Traduzindo' : 'Podem falar';
  const copiar = () => void navigator.clipboard.writeText(conversaEmTexto(c.falas, e.lingua)).then(() => recado('Copiado', 'A conversa está na área de transferência.', 'ok'), () => recado('Intérprete', 'Não consegui copiar.', 'erro'));
  return (
    <section className="interprete" role="region" aria-label={`Intérprete de português e ${nome}`}>
      <header><h2>Português</h2><h2>{comMaiuscula(nome)}</h2></header>
      <ul ref={lista} aria-live="polite" onScroll={(ev) => { const l = ev.currentTarget; colado.current = l.scrollHeight - l.scrollTop - l.clientHeight < 60; }}>
        {!c.falas.length && <li className="convite"><div><p>Fale normalmente e faça uma pausa no fim. Eu traduzo e falo para a outra pessoa.</p></div><div><p lang={e.lingua}>{conviteNaLingua(e.lingua)}</p></div></li>}
        {c.falas.map((f, i) => <Linha key={f.id} f={f} lingua={e.lingua} ultima={i === c.falas.length - 1} />)}
      </ul>
      <footer>
        <p className="agora-mesmo" data-vivo={(!e.pausado && !mudo && (falando || c.falando)) || undefined}><b role="status">{estado}</b><span>{e.aviso || (c.ouvindo.length > MAX_OUVINDO ? `…${c.ouvindo.slice(-MAX_OUVINDO)}` : c.ouvindo)}</span></p>
        <div className="comandos">
          {mudo ? <button className="principal" onClick={() => configurar({ voz: { mutado: false } })}>Ligar o microfone</button>
            : <button className="principal" onClick={() => enviar({ tipo: 'interprete', fazer: 'pausar', sim: !e.pausado })}>{e.pausado ? 'Continuar' : 'Pausar'}</button>}
          {falando ? <button onClick={calarInterprete}>Parar de falar</button> : <button disabled={!ultima || !interpretaAqui()} onClick={() => ultima && repetirTraducao(ultima)}>Repetir</button>}
          <button aria-pressed={e.comVoz} onClick={() => enviar({ tipo: 'interprete', fazer: 'voz', sim: !e.comVoz })}>{e.comVoz ? 'Voz ligada' : 'Voz desligada'}</button>
          <button disabled={!c.falas.length} onClick={copiar}>Copiar conversa</button>
          <button onClick={parar}>Encerrar</button>
        </div>
      </footer>
    </section>
  );
}

export function TelaDoInterprete() {
  return useEstado((s) => s.retrato?.interprete.etapa === 'ligado') ? <Conversa /> : null;
}
