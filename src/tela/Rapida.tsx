import { fecharRapida, useEstado } from '../estado';
import { Janela } from './Pecas';
import { Texto } from './Texto';

/** A pergunta ao lado da conversa. Fecha com Esc, e nada dela fica guardado. */
export function QuadroDaRapida() {
  const r = useEstado((s) => s.rapida);
  if (!r) return null;
  return (
    <Janela titulo="Pergunta rápida" estreita curta aoFechar={fecharRapida}>
      <div className="rolar rapida" aria-busy={!r.fim}>
        <p className="dica">{r.pergunta}</p>
        <div className="resposta" aria-live="polite">{r.texto ? <Texto texto={r.texto} /> : <p>Pensando...</p>}</div>
        {r.fim && !r.erro && <p className="dica">{r.por ? `${r.por}. ` : ''}Esta resposta não entra na conversa.</p>}
      </div>
    </Janela>
  );
}
