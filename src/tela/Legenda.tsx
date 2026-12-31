import { useEffect, useState } from 'react';
import type { FonteDaLegenda } from '../../nucleo/legenda';
import '../legenda/legenda.css';
import { enviar, useEstado } from '../estado';
import { comecarLegenda } from '../voz/legenda';
import { temSomDoPc } from '../voz/somDoPc';
import { Chave, Escolha, useDestino } from './Pecas';

const parar = () => enviar({ tipo: 'legenda', fazer: 'parar' });
const SAI = 'Cada frase';

/** Enquanto a legenda está ligada: de onde vem o som, a tradução e o botão de parar. */
export function FaixaLegenda() {
  const l = useEstado((s) => s.retrato?.legenda);
  const mudo = useEstado((s) => s.retrato?.config.voz.mutado === true);
  if (l?.etapa !== 'ligada') return null;
  return <Ligada fonte={l.fonte} traduzindo={l.traduzindo} aviso={l.aviso || (l.fonte === 'mic' && mudo ? 'O microfone está no mudo' : '')} />;
}

function Ligada({ fonte, traduzindo, aviso }: { fonte: FonteDaLegenda; traduzindo: boolean; aviso: string }) {
  const destino = useDestino(SAI);
  return (
    <div className="gravando ditando legendando" role="region" aria-label="Legenda ao vivo">
      <i /><span><b>Legenda ligada</b>{aviso || `${fonte === 'pc' ? 'Ouvindo o som do PC' : 'Ouvindo o microfone'}${traduzindo ? ', traduzindo' : ''}`}</span>
      {traduzindo ? <button onClick={() => enviar({ tipo: 'legenda', fazer: 'traduzir', sim: false, para: '' })}>Sem tradução</button>
        : destino && <button title={destino.dica} onClick={() => enviar({ tipo: 'legenda', fazer: 'traduzir', sim: true, para: destino.id })}>Traduzir</button>}
      <button onClick={parar}>Parar</button>
    </div>
  );
}

/** O foco fica no não: um Enter que já estava a caminho não pode começar. */
function Pedido() {
  const l = useEstado((s) => s.retrato!.legenda);
  const mutado = useEstado((s) => s.retrato!.config.voz.mutado);
  const destino = useDestino(SAI);
  const temPc = temSomDoPc();
  const [fonte, setFonte] = useState<FonteDaLegenda>(temPc ? l.fonte : 'mic');
  const [traduzir, setTraduzir] = useState(l.traduzindo);
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');
  const semMic = fonte === 'mic' && mutado;
  const comecar = async () => { setAbrindo(true); setErro(await comecarLegenda(fonte, traduzir && destino !== null, destino?.id ?? '')); setAbrindo(false); };
  return (
    <div className="veu forte" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); parar(); } }}>
      <section className="confirmar pedir-reuniao" role="dialog" aria-modal="true" aria-labelledby="leg-t">
        <h2 id="leg-t">Legenda ao vivo</h2>
        <p className="aprender-texto">Eu escrevo na tela o que for falado, por cima dos outros programas. Escuto aqui no seu PC e não guardo nada: nem o som, nem o texto.</p>
        {temPc ? <Escolha nome="O que ouvir" valor={fonte} opcoes={[['pc', 'O som do PC'], ['mic', 'O microfone']]} aoMudar={setFonte} />
          : <p className="aprender-texto">Aqui eu só consigo ouvir o microfone. O som do PC funciona no aplicativo para Windows.</p>}
        <Chave nome="Traduzir para o português" ligada={traduzir && destino !== null} aoMudar={setTraduzir}
          dica={destino ? `${destino.dica}${destino.fica ? '' : ' São muitos pedidos por minuto, que gastam do seu limite.'} Cada frase aparece com um pequeno atraso.` : 'Para traduzir eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.'} />
        {(erro || semMic) && <p className="motivo ruim" role="alert">{erro || 'O microfone está no mudo. Ligue ele no alto da tela.'}</p>}
        <footer><button autoFocus onClick={parar}>Agora não</button><button className="principal" disabled={semMic || abrindo} onClick={() => void comecar()}>{abrindo ? 'Abrindo o som' : 'Começar'}</button></footer>
      </section>
    </div>
  );
}

export function PedidoDeLegenda() {
  const etapa = useEstado((s) => s.retrato?.legenda.etapa);
  const cartao = useEstado((s) => s.confirmacao !== null);
  return etapa === 'pedido' && !cartao ? <Pedido /> : null;
}

/** No navegador não há como escrever por cima dos outros programas, então a legenda aparece nesta página. */
export function LegendaNaPagina() {
  const ligada = useEstado((s) => s.retrato?.legenda.etapa === 'ligada');
  const t = useEstado((s) => s.textoDaLegenda);
  const c = useEstado((s) => s.retrato?.config.legenda);
  const [largura, setLargura] = useState(innerWidth);
  useEffect(() => { const f = () => setLargura(innerWidth); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  if (window.menoliApp || !ligada || !c || !(t.falas.length || t.parcial || t.original)) return null;
  const linhas = [...t.falas, ...(t.parcial ? [t.parcial] : [])];
  return (
    <div className={`legenda-na-pagina ${c.lugar}`} style={{ '--escala': Math.max(0.6, Math.min(1.2, largura / 1500)) * c.tamanho } as React.CSSProperties}>
      <div className="legenda-tela"><p className="original">{t.original}</p><div className="falas">{linhas.map((x, i) => <p key={linhas.length - i}>{x}</p>)}</div></div>
    </div>
  );
}
