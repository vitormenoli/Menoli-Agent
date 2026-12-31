import { useEffect, useState } from 'react';
import { autonomoLigado, horaDe, textosDoAutonomo } from '../../nucleo/autonomo';
import { configurar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Escolha } from './Pecas';

const daqui = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();
const semHora = (autonomo: string) => !autonomo || autonomo === 'sempre' || autonomo === 'tudo';

/** Ligado? E até que horas? A tela confere sozinha quando o tempo acaba. */
function useAutonomo(): { ligado: boolean; tudo: boolean; ate: string } {
  const autonomo = useEstado((s) => s.retrato?.config.autonomo ?? '');
  const [, conferir] = useState(0);
  useEffect(() => {
    if (semHora(autonomo)) return;
    const r = setTimeout(() => conferir((n) => n + 1), Math.max(0, new Date(autonomo).getTime() - Date.now()) + 50);
    return () => clearTimeout(r);
  }, [autonomo]);
  const ligado = autonomoLigado({ autonomo }, new Date());
  return { ligado, tudo: autonomo === 'tudo', ate: ligado && !semHora(autonomo) ? horaDe(new Date(autonomo)) : '' };
}

/** Fica sempre à vista enquanto ele age sem perguntar. Um clique desliga; ligar é na tela que explica. */
export function BotaoAutonomo() {
  const { ligado, tudo, ate } = useAutonomo();
  const nome = tudo ? 'Permitir tudo' : 'Modo autônomo';
  const dica = ligado ? `${nome} ligado${ate ? ` até ${ate}` : ''}. Clique para desligar` : 'Modo autônomo';
  return (
    <button className={`autonomo${ligado ? ' ligado' : ''}${tudo ? ' tudo' : ''}`} aria-label={dica} aria-pressed={ligado} title={dica} onClick={() => (ligado ? configurar({ autonomo: '' }) : useEstado.setState({ janela: 'config', aba: 'permissoes' }))}>
      <Icone n="raio" />{ligado && <span>{tudo ? 'Permitir tudo' : `Autônomo${ate && ` até ${ate}`}`}</span>}
    </button>
  );
}

export function EscolherAutonomo() {
  const { ligado, tudo, ate } = useAutonomo();
  const [confirmar, setConfirmar] = useState(false);
  const separado = useEstado((s) => s.retrato!.semCensura.estado !== 'desligado');
  const t = textosDoAutonomo(useEstado((s) => s.retrato!.aparelho !== undefined));
  const mudar = (v: string) => {
    setConfirmar(v === 'tudo' && !tudo);
    if (v !== 'tudo') configurar({ autonomo: v === 'tempo' ? daqui(1) : v });
  };
  return (
    <div className="campo"><span>Quando eu pergunto antes de fazer</span>
      <Escolha nome="Quando eu pergunto antes de fazer" valor={confirmar || tudo ? 'tudo' : !ligado ? '' : ate ? 'tempo' : 'sempre'} opcoes={[['', 'Pergunto'], ['tempo', ate ? `Autônomo até ${ate}` : 'Autônomo por 1 hora'], ['sempre', 'Autônomo'], ['tudo', 'Permitir tudo']]} aoMudar={mudar} />
      {confirmar && !tudo && (
        <div className="alerta permitir-tudo" role="group" aria-label="Ligar o Permitir tudo">
          <p>{t.tudoFaz}</p>
          <p>{t.tudoLimite}</p>
          <span className="junto"><button className="principal" onClick={() => { configurar({ autonomo: 'tudo' }); setConfirmar(false); }}>Permitir tudo</button><button onClick={() => setConfirmar(false)}>Cancelar</button></span>
        </div>
      )}
      {tudo ? <><small>{t.tudoFaz}</small><small>{t.tudoLimite}</small></> : !confirmar && <><small>{t.autonomoFaz}</small><small>{t.autonomoPergunta}</small></>}
      <small>{tudo ? 'Para desligar, diga "desliga o permitir tudo" ou clique no raio, no alto.' : separado ? 'O autônomo não vale no modo sem censura, que está ligado agora.' : 'Também dá para dizer "ativa o modo autônomo por 2 horas" ou "ativa o permitir tudo".'}</small>
    </div>
  );
}
