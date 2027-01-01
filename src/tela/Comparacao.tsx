import { useEffect, useState } from 'react';
import { lojaDe, maisBarata, precoDito, type OpcaoComparada } from '../../nucleo/comparar';
import { mesmoEndereco } from '../../nucleo/internet';
import { acao, useEstado } from '../estado';

/** Ler a loja leva alguns segundos. Se não der, o aviso aparece e o botão volta. */
function Avisar({ o }: { o: OpcaoComparada }) {
  const pode = useEstado((s) => s.retrato?.vigiadas !== undefined && !s.retrato.aparelho);
  const ja = useEstado((s) => s.retrato?.vigiadas?.some((p) => p.proxima && mesmoEndereco(p.url) === mesmoEndereco(o.url)) === true);
  const avisos = useEstado((s) => s.recados.length);
  const [indo, setIndo] = useState(false);
  useEffect(() => { setIndo(false); }, [ja, avisos]);
  useEffect(() => { if (!indo) return; const t = setTimeout(() => setIndo(false), 25_000); return () => clearTimeout(t); }, [indo]);
  if (ja) return <small role="status">De olho no preço</small>;
  return pode && o.preco ? <button disabled={indo} onClick={() => { setIndo(true); acao('vigiar_pagina', { url: o.url, espera: 'preco' }); }}>{indo ? 'Lendo a loja...' : 'Avisar quando baixar'}</button> : null;
}

/** As opções lado a lado, com o preço que o aplicativo leu em cada loja. */
export function Comparado({ id }: { id: string }) {
  const c = useEstado((s) => s.comparacoes[id]);
  if (!c) return null;
  const barata = maisBarata(c.opcoes);
  const quando = c.quando ? new Date(c.quando) : null, hoje = quando?.toDateString() === new Date().toDateString();
  return (
    <section className="comparado" aria-label={`Comparação: ${c.titulo}`}>
      <h4>{c.titulo}</h4>
      <ul>
        {c.opcoes.map((o, i) => {
          const p = precoDito(o);
          return (
            <li key={i} className={o === barata ? 'mais-barata' : undefined}>
              <div className="quem"><b>{o.nome}</b>{o.nome === c.escolha && <em>Minha escolha</em>}<a href={o.url} target="_blank" rel="noreferrer" title={o.url}>{lojaDe(o.url)}</a></div>
              <div className={`quanto${o.preco ? '' : ' sem-conferir'}`}><b>{p.valor}</b>{o === barata && <em>Menor preço</em>}<small>{p.nota}</small></div>
              {(o.bom.length > 0 || o.ruim.length > 0) && <ul className="pontos">{o.bom.map((t, j) => <li key={`b${j}`} className="favor"><span className="so-leitor">A favor: </span>{t}</li>)}{o.ruim.map((t, j) => <li key={`r${j}`} className="contra"><span className="so-leitor">Contra: </span>{t}</li>)}</ul>}
              <Avisar o={o} />
            </li>
          );
        })}
      </ul>
      <p className="dica">{quando && `Preços de ${hoje ? 'hoje' : quando.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}, às ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. `}Frete e cupom não entram na conta. Quem compra é você.</p>
    </section>
  );
}
