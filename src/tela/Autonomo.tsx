import { useEffect, useState } from 'react';
import { autonomoLigado, horaDe, textosDoAutonomo, TOTAL_FAZ, TOTAL_LIMITE, TOTAL_RISCO, tudoLiberado } from '../../nucleo/autonomo';
import { configurar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Escolha } from './Pecas';

const daqui = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();
const semHora = (autonomo: string) => !autonomo || autonomo === 'sempre' || tudoLiberado({ autonomo });

/** Ligado? E até que horas? A tela confere sozinha quando o tempo acaba. */
function useAutonomo(): { ligado: boolean; tudo: boolean; total: boolean; ate: string } {
  const autonomo = useEstado((s) => s.retrato?.config.autonomo ?? '');
  const [, conferir] = useState(0);
  useEffect(() => {
    if (semHora(autonomo)) return;
    const r = setTimeout(() => conferir((n) => n + 1), Math.max(0, new Date(autonomo).getTime() - Date.now()) + 50);
    return () => clearTimeout(r);
  }, [autonomo]);
  const ligado = autonomoLigado({ autonomo }, new Date());
  return { ligado, tudo: autonomo === 'tudo', total: autonomo === 'total', ate: ligado && !semHora(autonomo) ? horaDe(new Date(autonomo)) : '' };
}

/** Fica sempre à vista enquanto ele age sem perguntar. Um clique desliga; ligar é na tela que explica. */
export function BotaoAutonomo() {
  const { ligado, tudo, total, ate } = useAutonomo();
  const nome = total ? 'Acesso total' : tudo ? 'Permitir tudo' : 'Modo autônomo';
  const dica = ligado ? `${nome} ligado${ate ? ` até ${ate}` : ''}. Clique para desligar` : 'Modo autônomo';
  return (
    <button className={`autonomo${ligado ? ' ligado' : ''}${tudo ? ' tudo' : total ? ' total' : ''}`} aria-label={dica} aria-pressed={ligado} title={dica} onClick={() => (ligado ? configurar({ autonomo: '' }) : useEstado.setState({ janela: 'config', aba: 'permissoes' }))}>
      <Icone n="raio" />{ligado && <span>{tudo || total ? nome : `Autônomo${ate && ` até ${ate}`}`}</span>}{total && <Icone n="fechar" />}
    </button>
  );
}

const NOMES = { tudo: 'Permitir tudo', total: 'Acesso total' };

export function EscolherAutonomo() {
  const { ligado, tudo, total, ate } = useAutonomo();
  const [confirmar, setConfirmar] = useState<'' | 'tudo' | 'total'>('');
  const agora = total ? 'total' : tudo ? 'tudo' : '';
  const separado = useEstado((s) => s.retrato!.semCensura.estado !== 'desligado');
  // O "Acesso total" solta o terminal e o mouse, que o celular não tem.
  const noCelular = useEstado((s) => s.retrato!.aparelho !== undefined);
  const t = textosDoAutonomo(noCelular);
  const mudar = (v: string) => {
    if (v === 'tudo' || v === 'total') return setConfirmar(v === agora ? '' : v);
    setConfirmar('');
    configurar({ autonomo: v === 'tempo' ? daqui(1) : v });
  };
  return (
    <div className="campo"><span>Quando eu pergunto antes de fazer</span>
      <Escolha nome="Quando eu pergunto antes de fazer" valor={confirmar || agora || (!ligado ? '' : ate ? 'tempo' : 'sempre')} opcoes={[['', 'Pergunto'], ['tempo', ate ? `Autônomo até ${ate}` : 'Autônomo por 1 hora'], ['sempre', 'Autônomo'], ['tudo', 'Permitir tudo'], ...(noCelular ? [] : [['total', 'Acesso total'] as const])]} aoMudar={mudar} />
      {confirmar && (
        <div key={confirmar} className={`alerta permitir-tudo${confirmar === 'total' ? ' total' : ''}`} role="group" aria-label={`Ligar o ${NOMES[confirmar]}`}>
          {(confirmar === 'total' ? [TOTAL_FAZ, TOTAL_RISCO, TOTAL_LIMITE] : [t.tudoFaz, t.tudoLimite]).map((x) => <p key={x}>{x}</p>)}
          <span className="junto"><button className="principal" onClick={() => { configurar({ autonomo: confirmar }); setConfirmar(''); }}>{confirmar === 'total' ? 'Ligar o Acesso total' : 'Permitir tudo'}</button><button autoFocus onClick={() => setConfirmar('')}>Cancelar</button></span>
        </div>
      )}
      {confirmar ? null : total ? <><small>{TOTAL_FAZ}</small><small>{TOTAL_RISCO}</small><small>{TOTAL_LIMITE}</small></> : tudo ? <><small>{t.tudoFaz}</small><small>{t.tudoLimite}</small></> : <><small>{t.autonomoFaz}</small><small>{t.autonomoPergunta}</small></>}
      <small>{agora ? `Para desligar, diga "desliga o ${NOMES[agora].toLowerCase()}" ou clique no raio, no alto.` : separado ? 'O autônomo não vale no modo sem censura, que está ligado agora.' : 'Também dá para dizer "ativa o modo autônomo por 2 horas" ou "ativa o permitir tudo".'}</small>
    </div>
  );
}
