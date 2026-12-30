import { Component, useEffect, useState, type ReactNode } from 'react';
import { useEstado } from '../estado';

/** Enquanto o assistente não responde, a janela conta o que está acontecendo em vez de ficar vazia. */
export function Espera() {
  const [segundos, setSegundos] = useState(0);
  const caiu = useEstado((s) => s.ligado === 'caiu');
  useEffect(() => { const t = setInterval(() => setSegundos((s) => s + 1), 1000); return () => clearInterval(t); }, []);
  if (segundos < 1) return null;
  return (
    <main className="fora por-cima" role="status">
      <h1>{segundos < 10 ? 'Já estou acordando' : 'Estou demorando para responder'}</h1>
      <p>{segundos < 10 ? 'Isso leva alguns segundos.' : caiu ? 'Sigo tentando religar sozinho. Se não voltar, feche o Menoli de vez e abra de novo.' : 'O computador pode estar ocupado. Se não voltar, feche o Menoli de vez e abra de novo.'}</p>
      {segundos >= 10 && <Botoes />}
    </main>
  );
}

function Botoes() {
  return (
    <div className="botoes">
      <button className="principal" onClick={() => location.reload()}>Tentar de novo</button>
      {window.menoliApp && <button onClick={() => window.menoliApp!.sair()}>Fechar de vez</button>}
    </div>
  );
}

const CHAVE = 'menoli-tela-caiu';
/** Um erro ao desenhar apagaria a janela inteira. A primeira vez recarrega sozinha; se repetir logo, avisa. */
export class Socorro extends Component<{ children: ReactNode }, { caiu: boolean }> {
  override state = { caiu: false };
  static getDerivedStateFromError() { return { caiu: true }; }
  override componentDidCatch(e: unknown): void {
    window.menoliApp?.contarErro(e instanceof Error ? `${e.name}: ${e.message}` : 'erro ao desenhar');
    const antes = Number(sessionStorage.getItem(CHAVE) ?? 0);
    sessionStorage.setItem(CHAVE, String(Date.now()));
    if (Date.now() - antes > 60_000) location.reload();
  }
  override render() {
    if (!this.state.caiu) return this.props.children;
    return <main className="fora" role="alert"><h1>A tela travou</h1><p>Suas conversas e tarefas estão salvas. Tente de novo, ou feche o Menoli e abra outra vez.</p><Botoes /></main>;
  }
}
