import { useEffect, useState } from 'react';
import { MAX_PASSOS } from '../../nucleo/rotinas';
import { acao, enviar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Janela } from './Pecas';

const descartar = () => enviar({ tipo: 'aprender', fazer: 'descartar' });

/** Enquanto ele olha as janelas, mostra o último passo. Depois, guarda o lugar da lista que a pessoa fechou sem salvar. */
export function FaixaAprender({ escondida, aoConferir }: { escondida: boolean; aoConferir: () => void }) {
  const a = useEstado((s) => s.retrato?.aprender);
  if (a?.etapa === 'revisar' && escondida) return (
    <div className="gravando" role="region" aria-label="Passos para conferir">
      <span><b>Tarefa aprendida</b> Falta conferir e salvar</span><button onClick={aoConferir}>Conferir</button><button onClick={descartar}>Descartar</button>
    </div>
  );
  if (a?.etapa !== 'olhando') return null;
  return (
    <div className="gravando ditando" role="region" aria-label="Aprendendo uma tarefa">
      <i /><span role="status"><b>Aprendendo</b>{a.passos.at(-1) ?? 'Pode fazer a tarefa'}</span>
      <button onClick={() => enviar({ tipo: 'aprender', fazer: 'terminar' })}>Pronto</button>
      <button onClick={descartar}>Cancelar</button>
    </div>
  );
}

/** O foco fica no não: um Enter que já estava a caminho não pode começar. */
function Pedido() {
  return (
    <div className="veu forte" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); descartar(); } }}>
      <section className="confirmar" role="dialog" aria-modal="true" aria-labelledby="apr-t">
        <h2 id="apr-t">Aprender o que você vai fazer</h2>
        <p className="aprender-texto">Faça a tarefa uma vez. Eu anoto os programas, sites e arquivos que você abrir ou fechar, e no fim você confere a lista.</p>
        <p className="aprender-texto">Não vejo o que você digita, onde clica nem o que copia, e não tiro fotos da tela. Janelas de senha, de banco e da sua lista de "nunca olhar" ficam de fora.</p>
        <footer><button autoFocus onClick={descartar}>Agora não</button><button className="principal" onClick={() => enviar({ tipo: 'aprender', fazer: 'comecar' })}>Começar</button></footer>
      </section>
    </div>
  );
}

function Revisar({ aoEsconder }: { aoEsconder: () => void }) {
  const a = useEstado((s) => s.retrato!.aprender);
  const [passos, setPassos] = useState(a.passos);
  const [nome, setNome] = useState('');
  const mudar = (novos: string[]) => { setPassos(novos); enviar({ tipo: 'aprender', fazer: 'corrigir', passos: novos }); };
  const cheios = passos.filter((p) => p.trim());
  return (
    <Janela titulo="Confira os passos" estreita aoFechar={aoEsconder}>
      <form className="rolar aprendidos" onSubmit={(e) => { e.preventDefault(); if (!nome.trim() || !cheios.length) return; mudar(cheios); acao('salvar_aprendido', { nome: nome.trim() }); }}>
        {a.aviso && <p className="motivo">{a.aviso}</p>}
        <p className="dica">Corrija o que quiser, do jeito que você pediria. O que começa com "faça você:" eu não sei repetir: na hora eu mostro e espero você fazer.</p>
        <ol>
          {passos.map((p, i) => (
            <li key={i}>
              <input aria-label={`Passo ${i + 1}`} value={p} maxLength={300} onChange={(e) => setPassos(passos.map((x, k) => (k === i ? e.target.value : x)))} onBlur={() => mudar(passos)} />
              <button type="button" aria-label={`Subir o passo ${i + 1}`} disabled={!i} onClick={() => { const n = [...passos]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; mudar(n); }}><Icone n="subir" /></button>
              <button type="button" aria-label={`Tirar o passo ${i + 1}`} onClick={() => mudar(passos.filter((_, k) => k !== i))}><Icone n="fechar" /></button>
            </li>
          ))}
        </ol>
        <button type="button" disabled={passos.length >= MAX_PASSOS} onClick={() => setPassos([...passos, ''])}>Mais um passo</button>
        {a.pulei > 0 && <p className="dica">{a.pulei === 1 ? 'Uma janela ficou de fora' : `${a.pulei} janelas ficaram de fora`}, por ser de senha, de banco ou da sua lista.</p>}
        <label className="campo"><span>Nome da rotina</span><input value={nome} maxLength={40} placeholder="modo edição" onChange={(e) => setNome(e.target.value)} /></label>
        <footer><button type="button" onClick={descartar}>Descartar</button><button type="submit" className="principal" disabled={!nome.trim() || !cheios.length}>Salvar rotina</button></footer>
      </form>
    </Janela>
  );
}

export function Aprender({ escondida, esconder }: { escondida: boolean; esconder: (sim: boolean) => void }) {
  const etapa = useEstado((s) => s.retrato?.aprender.etapa);
  const cartao = useEstado((s) => s.confirmacao !== null);
  useEffect(() => { if (etapa !== 'revisar') esconder(false); }, [etapa, esconder]);
  // O cartão de aprovar fica por cima: uma janela aberta aqui taparia ele.
  if (cartao) return null;
  if (etapa === 'pedido') return <Pedido />;
  return etapa === 'revisar' && !escondida ? <Revisar aoEsconder={() => esconder(true)} /> : null;
}
