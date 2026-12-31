import { useState } from 'react';
import { ALCANCE_DA_MAO, VOLTA_DAS_CAMERAS } from '../../nucleo/mao';
import { configurar, enviar, useEstado } from '../estado';
import { megas } from './Pecas';

const parar = () => enviar({ tipo: 'mao', fazer: 'parar' });

/** Enquanto a câmera está ligada, dentro do aplicativo. Fora dele, quem avisa é a janelinha da câmera. */
export function FaixaMao() {
  const etapa = useEstado((s) => s.retrato?.mao.etapa);
  if (etapa !== 'ligada' && etapa !== 'abrindo') return null;
  return (
    <div className="gravando ditando legendando" role="region" aria-label="Controlar com a mão">
      <i /><span><b>{etapa === 'abrindo' ? 'Abrindo a câmera' : 'Câmera ligada'}</b>{etapa === 'abrindo' ? 'Só um instante' : 'Feche a mão para pegar uma janela'}</span>
      <button onClick={parar}>Desligar</button>
    </div>
  );
}

/** Os mesmos desenhos do cursor que aparece na tela. */
function Bolinha({ como }: { como: 'aberta' | 'fechada' | 'duas' }) {
  return (
    <svg viewBox="0 0 44 28" width="44" height="28" aria-hidden="true">
      {como === 'aberta' && <circle cx="22" cy="14" r="10" fill="none" stroke="currentColor" strokeWidth="3" />}
      {como === 'fechada' && <circle cx="22" cy="14" r="8" fill="currentColor" />}
      {como === 'duas' && <><circle cx="10" cy="14" r="7" fill="currentColor" /><circle cx="34" cy="14" r="7" fill="currentColor" /></>}
    </svg>
  );
}

function Baixar() {
  const z = useEstado((s) => s.retrato!.mao.modelo);
  return z.etapa === 'parado'
    ? <button className="principal" onClick={() => enviar({ tipo: 'mao', fazer: 'baixar' })}>{z.parcial ? 'Continuar o download' : `Baixar o modelo (${megas(z.total)})`}</button>
    : <button onClick={() => enviar({ tipo: 'mao', fazer: 'cancelar' })}>Cancelar, {megas(z.feito)} de {megas(z.total)}</button>;
}

/** O foco fica no não: um Enter que já estava a caminho não pode abrir a câmera. */
function Pedido() {
  const z = useEstado((s) => s.retrato!.mao.modelo);
  const [clicou, setClicou] = useState(false);
  return (
    <div className="veu forte" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); parar(); } }}>
      <section className="confirmar pedir-reuniao" role="dialog" aria-modal="true" aria-labelledby="mao-t">
        <h2 id="mao-t">Controlar com a mão</h2>
        <p className="aprender-texto">Eu olho a sua mão pela câmera e mostro um cursor na tela. A imagem fica neste PC, não é gravada e nenhuma IA vê.</p>
        <ul className="gestos">
          <li><Bolinha como="aberta" /><span><b>Mão aberta</b>Só aponta</span></li>
          <li><Bolinha como="fechada" /><span><b>Mão fechada</b>Pega a janela e leva. Abriu, soltou. Em cima de mim, gira o núcleo</span></li>
          <li><Bolinha como="duas" /><span><b>As duas fechadas</b>Mudam o tamanho</span></li>
        </ul>
        {!z.instaladas && <p className="aprender-texto">Na primeira vez, eu preciso baixar o modelo que enxerga a mão. Ele é do Google e roda sem internet.</p>}
        {z.erro && <p className="motivo ruim" role="alert">{z.erro}</p>}
        {/* O botão do lado troca no download. A chave nova traz o foco de volta para o não. */}
        <footer><button key={`${z.etapa} ${z.instaladas}`} autoFocus onClick={parar}>Agora não</button>
          {z.instaladas ? <button className="principal" disabled={clicou} onClick={() => { setClicou(true); enviar({ tipo: 'mao', fazer: 'comecar' }); }}>Ligar a câmera</button> : <Baixar />}</footer>
      </section>
    </div>
  );
}

export function PedidoDaMao() {
  const etapa = useEstado((s) => s.retrato?.mao.etapa);
  const cartao = useEstado((s) => s.confirmacao !== null);
  return etapa === 'pedido' && !cartao ? <Pedido /> : null;
}

export function OpcoesDaMao() {
  const { mao: c } = useEstado((s) => s.retrato!.config);
  const { tem, modelo } = useEstado((s) => s.retrato!.mao);
  if (!tem) return <div className="campo"><span>Controlar com a mão</span><small>Funciona no aplicativo para Windows, com uma webcam.</small></div>;
  return (
    <div className="campo opcoes-legenda"><span>Controlar com a mão</span>
      <label>Velocidade do cursor: {Math.round(c.alcance * 100)}%<input type="range" min={ALCANCE_DA_MAO.min} max={ALCANCE_DA_MAO.max} step={0.1} value={c.alcance} onChange={(e) => configurar({ mao: { alcance: Number(e.target.value) } })} /></label>
      <p className="botoes"><button type="button" onClick={() => configurar({ mao: { camera: (c.camera + 1) % VOLTA_DAS_CAMERAS } })}>Usar outra câmera</button>
        {c.camera > 0 && <button type="button" onClick={() => configurar({ mao: { camera: 0 } })}>Voltar para a primeira</button>}
        {modelo.instaladas && <button type="button" onClick={() => enviar({ tipo: 'mao', fazer: 'remover' })}>Apagar o modelo ({megas(modelo.total)})</button>}</p>
      <small>Experimental. Diga "quero controlar com a mão" e eu mostro um cartão: a câmera só liga no seu clique. Dá para mudar falando: "mão mais rápida", "usa a outra câmera", "desliga a câmera".</small></div>
  );
}
