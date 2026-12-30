import { useEffect, useState } from 'react';
import { AUTONOMO_FAZ, AUTONOMO_PERGUNTA, autonomoLigado, horaDe } from '../../nucleo/autonomo';
import { configurar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Escolha } from './Pecas';

const daqui = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();

/** Ligado? E até que horas? A tela confere sozinha quando o tempo acaba. */
function useAutonomo(): { ligado: boolean; ate: string } {
  const autonomo = useEstado((s) => s.retrato?.config.autonomo ?? '');
  const [, conferir] = useState(0);
  useEffect(() => {
    if (!autonomo || autonomo === 'sempre') return;
    const r = setTimeout(() => conferir((n) => n + 1), Math.max(0, new Date(autonomo).getTime() - Date.now()) + 50);
    return () => clearTimeout(r);
  }, [autonomo]);
  const ligado = autonomoLigado({ autonomo }, new Date());
  return { ligado, ate: ligado && autonomo !== 'sempre' ? horaDe(new Date(autonomo)) : '' };
}

/** Fica sempre à vista enquanto ele age sem perguntar. Um clique desliga; ligar é na tela que explica. */
export function BotaoAutonomo() {
  const { ligado, ate } = useAutonomo();
  const dica = ligado ? `Modo autônomo ligado${ate ? ` até ${ate}` : ''}. Clique para desligar` : 'Modo autônomo';
  return (
    <button className={`autonomo${ligado ? ' ligado' : ''}`} aria-label={dica} aria-pressed={ligado} title={dica} onClick={() => (ligado ? configurar({ autonomo: '' }) : useEstado.setState({ janela: 'config', aba: 'permissoes' }))}>
      <Icone n="raio" />{ligado && <span>Autônomo{ate && ` até ${ate}`}</span>}
    </button>
  );
}

export function EscolherAutonomo() {
  const { ligado, ate } = useAutonomo();
  const separado = useEstado((s) => s.retrato!.semCensura.estado !== 'desligado');
  return (
    <div className="campo"><span>Modo autônomo</span>
      <Escolha nome="Modo autônomo" valor={!ligado ? '' : ate ? 'tempo' : 'sempre'} opcoes={[['', 'Desligado'], ['tempo', ate ? `Até ${ate}` : 'Por 1 hora'], ['sempre', 'Até eu desligar']]} aoMudar={(v) => configurar({ autonomo: v === 'tempo' ? daqui(1) : v })} />
      <small>{AUTONOMO_FAZ}</small>
      <small>{AUTONOMO_PERGUNTA}</small>
      <small>{separado ? 'Não vale no modo sem censura, que está ligado agora.' : 'Também dá para dizer "ativa o modo autônomo por 2 horas" ou "desliga o modo autônomo".'}</small>
    </div>
  );
}
