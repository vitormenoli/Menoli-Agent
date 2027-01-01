import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';

/** Saiu uma versão, ela está chegando, está pronta, ou acabou de entrar. */
export function FaixaDaVersao() {
  const nova = useEstado((s) => s.retrato?.versaoNova);
  const entrou = useEstado((s) => s.retrato?.atualizou);
  const mandar = (fazer: 'dispensar' | 'baixar' | 'cancelar' | 'instalar') => () => enviar({ tipo: 'versao', fazer });
  const mudou = (pagina: string) => <a href={pagina} target="_blank" rel="noreferrer">O que mudou</a>;
  const fechar = (nome: string) => <button className="so-icone" aria-label={nome} title={nome} onClick={mandar('dispensar')}><Icone n="fechar" /></button>;
  if (entrou) return <div className="sem-censura versao-nova" role="status"><span><b>Atualizei para a versão {entrou.versao}</b></span>{mudou(entrou.pagina)}{fechar('Fechar')}</div>;
  if (!nova) return null;
  const p = nova.passo;
  const noNavegador = nova.baixar && <a className={p ? '' : 'principal'} href={nova.baixar} target="_blank" rel="noreferrer">{p ? 'Baixar no navegador' : 'Baixar'}</a>;
  if (p?.fase === 'baixando') {
    const quanto = Math.floor(p.quanto * 100);
    return (
      <div className="sem-censura versao-nova">
        <span><b>Baixando a versão {nova.versao}</b>{quanto}%</span>
        <progress value={p.quanto} max={1} aria-label={`Baixando a versão ${nova.versao}`} />
        <button onClick={mandar('cancelar')}>Cancelar</button>
      </div>
    );
  }
  return (
    <div className="sem-censura versao-nova" role="status">
      <span><b>{p?.fase === 'pronta' ? `A versão ${nova.versao} está pronta` : p?.fase === 'falhou' ? `A versão ${nova.versao} não chegou` : `Saiu a versão ${nova.versao}`}</b>{p?.fase === 'falhou' ? p.motivo : p?.fase === 'pronta' && p.abre ? 'Eu fecho, e você arrasta o novo para Aplicativos' : ''}</span>
      {p?.fase === 'falhou' ? noNavegador : mudou(nova.pagina)}
      {!p ? noNavegador
        : p.fase === 'pronta' ? <button className="principal" title={p.abre ? 'Fecha o Menoli e abre o instalador' : 'Fecha, troca e abre de novo em alguns segundos'} onClick={mandar('instalar')}>{p.abre ? 'Abrir o instalador' : 'Reabrir'}</button>
          : <button className="principal" title="Baixa do GitHub e confere. Quem manda reabrir é você" onClick={mandar('baixar')}>{p.fase === 'falhou' ? 'Tentar de novo' : 'Atualizar'}</button>}
      {fechar('Não mostrar mais esta versão')}
    </div>
  );
}
