import { useEffect, useState } from 'react';
import { emDolar, nomeDoMes, pedidosDitos, tokensDe, TETO_MAXIMO, type GastoDaIa } from '../../nucleo/gastoComIa';
import { provedorPorId } from '../../nucleo/provedores/catalogo';
import { configurar, enviar, useEstado } from '../estado';
import { NoTempo } from './MeusPaineis';
import { Campo, Chave, Texto } from './Pecas';

const numero = (t: string): number => Number(t.trim().replace(/^(?:US)?\$ ?/i, '').replace(',', '.'));
const VALOR: Record<GastoDaIa['jeito'], (usd: number) => string> = {
  cobrado: emDolar, estimado: emDolar, assinatura: () => 'Assinatura', gratis: () => 'De graça', local: () => 'Sem custo', 'sem-preco': () => 'Falta o preço',
};
const DETALHE: Partial<Record<GastoDaIa['jeito'], (usd: number) => string>> = {
  cobrado: () => 'Valor informado pelo serviço.', estimado: () => 'Estimado pela tabela de preços.', local: () => 'Roda aqui.',
  assinatura: (usd) => (usd > 0 ? `Na API, sairia por ${emDolar(usd)}.` : ''),
};

function PrecoDaIa({ x, nome }: { x: GastoDaIa; nome: string }) {
  const precos = useEstado((s) => s.retrato!.config.gasto.precos);
  const [v, setV] = useState({ entrada: '', saida: '' });
  const [entrada, saida] = [numero(v.entrada), numero(v.saida)], certo = v.entrada.trim() !== '' && v.saida.trim() !== '' && entrada >= 0 && saida >= 0;
  const campo = (k: 'entrada' | 'saida', rotulo: string) => <input inputMode="decimal" size={7} placeholder={rotulo} aria-label={`Preço de ${rotulo} de ${nome}, em dólar por milhão de tokens`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;
  return (
    <form className="preco-da-ia" onSubmit={(e) => { e.preventDefault(); if (certo) configurar({ gasto: { precos: { ...precos, [`${x.provedor}/${x.modelo}`]: { entrada, saida } } } }); }}>
      <small>Dólar por milhão de tokens:</small>{campo('entrada', 'entrada')}{campo('saida', 'saída')}<button type="submit" disabled={!certo}>Guardar</button>
    </form>
  );
}

function LinhaDaIa({ x }: { x: GastoDaIa }) {
  const { config } = useEstado((s) => s.retrato!), { gratis, precos } = config.gasto;
  const p = provedorPorId(x.provedor), nome = p?.nome ?? x.provedor, chave = `${x.provedor}/${x.modelo}`, meu = precos[chave];
  const depende = p?.cobranca === 'depende' && x.jeito !== 'cobrado';
  return (
    <li>
      <span><b>{nome}</b>{x.modelo && <small>{x.modelo}</small>}</span>
      <b className="valor">{VALOR[x.jeito](x.usd)}</b>
      <small>{pedidosDitos(x.pedidos)}, {tokensDe(x)}. {meu && x.jeito === 'estimado' ? 'Pelo preço que você escreveu.' : DETALHE[x.jeito]?.(x.usd)?.replace('US$ ', 'US$\u00a0')}{' '}
        {depende && <button type="button" className="link" onClick={() => configurar({ gasto: { gratis: x.jeito === 'gratis' ? gratis.filter((g) => g !== x.provedor) : [...gratis, x.provedor] } })}>{x.jeito === 'gratis' ? 'Contar como paga' : 'Minha chave é grátis'}</button>}
        {meu && <button type="button" className="link" onClick={() => configurar({ gasto: { precos: Object.fromEntries(Object.entries(precos).filter(([k]) => k !== chave)) } })}>Tirar o meu preço</button>}
      </small>
      {x.jeito === 'sem-preco' && <PrecoDaIa x={x} nome={nome} />}
    </li>
  );
}

/** Quanto as IAs usaram no mês, e o teto do que pode ser cobrado. */
export function GastoComIa() {
  const { gasto: g, config } = useEstado((s) => s.retrato!), { teto, travar } = config.gasto;
  useEffect(() => { enviar({ tipo: 'olhar_gasto' }); }, []);
  const mes = nomeDoMes(g.mes), cobram = g.ias.some((x) => x.jeito === 'cobrado' || x.jeito === 'estimado'), parte = teto ? g.total / teto : 0;
  const dia = (i: number): string => `${i + 1}/${Number(g.mes.slice(5))}`;
  return (
    <section className="gasto-ia" aria-label="Gasto com IA">
      <h3>Gasto com IA em {mes}</h3>
      {!g.ias.length ? <p className="dica">Ainda não usei nenhuma IA neste mês. Quando usar, mostro aqui quanto cada uma gastou.</p> : (
        <>
          <p className="total-do-gasto"><b>{emDolar(g.total)}</b><span>{cobram ? 'em IA cobrada por uso' : 'nenhuma IA cobrou por uso'}{g.passado > 0 && `. No mês passado: ${emDolar(g.passado)}`}{g.desde && `. Conto desde ${Number(g.desde.slice(8))}/${Number(g.desde.slice(5, 7))}`}</span></p>
          {teto > 0 && <div className={`medida-do-teto${parte >= 1 ? ' fim' : parte >= 0.8 ? ' alto' : ''}`}><i role="presentation"><em style={{ width: `${Math.min(100, parte * 100)}%` }} /></i><small>{Math.floor(parte * 100)}% do teto de {emDolar(teto)}{parte >= 1 ? travar ? '. A IA paga está parada até o dia 1º' : '. Não começo nada sozinho com ela até o dia 1º' : ''}</small></div>}
          {g.total > 0 && g.dias.length > 1 && <NoTempo titulo={`Gasto por dia em ${mes}`} tipo="colunas" pontos={g.dias.map((valor, i) => ({ nome: dia(i), cheio: dia(i), valor, dito: emDolar(valor) }))} />}
          <ul className="ias-do-gasto">{g.ias.map((x) => <LinhaDaIa key={`${x.provedor} ${x.modelo}`} x={x} />)}</ul>
        </>
      )}
      <Campo nome="Teto por mês, em dólar" dica={`Vazio: sem teto. Aviso em 80%. No teto, ${travar ? 'a IA que cobra por uso para' : 'deixo de começar trabalhos sozinho com a IA que cobra por uso'}.`}>
        <Texto valor={teto ? String(teto).replace('.', ',') : ''} inputMode="decimal" placeholder="Sem teto" maxLength={9} aoSalvar={(t) => { const n = t.trim() ? numero(t) : 0; if (n >= 0 && n <= TETO_MAXIMO) configurar({ gasto: { teto: n } }); }} />
      </Campo>
      {teto > 0 && <Chave nome="Parar a IA paga no teto" dica="Nem para responder você eu uso a IA que cobra por uso, até o mês virar. Se houver uma reserva que não cobra, ela assume." ligada={travar} aoMudar={(v) => configurar({ gasto: { travar: v } })} />}
      <p className="dica">Conto o texto que vai e volta das IAs: conversas, agentes, ronda e objetivos. Imagem, voz e pesquisa pagas não entram, nem uma resposta que você parou no meio. Os preços vêm da lista pública do OpenRouter, sem mandar nada seu, e a fatura do serviço é a que vale.</p>
    </section>
  );
}
