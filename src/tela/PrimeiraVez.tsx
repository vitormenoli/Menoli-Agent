import { useState } from 'react';
import { configurar, useEstado } from '../estado';
import { Aparencia, Cerebro, Voz } from './Configuracoes';

const PASSOS = [
  ['Vamos nos conhecer', 'Escolha meu nome e a minha cara. Tudo pode ser mudado depois.', Aparencia],
  ['Quem pensa por mim?', 'Posso funcionar só com comandos, com uma IA no seu PC ou com a conta que você já tem.', Cerebro],
  ['Vamos conversar por voz?', 'O microfone só liga se você quiser. Dá para usar tudo por texto.', Voz],
] as const;

export function PrimeiraVez() {
  const [n, setN] = useState(0);
  const nome = useEstado((s) => s.retrato!.config.nome);
  const noCelular = useEstado((s) => s.retrato!.aparelho !== undefined);
  const noPc = useEstado((s) => !s.retrato!.aparelho && !s.retrato!.nuvem && !s.retrato!.demonstracao);
  const [titulo, sub, Conteudo] = PASSOS[n]!;
  const fim = n === PASSOS.length - 1;
  return (
    <div className="veu">
      <section className="primeira" role="dialog" aria-modal="true" aria-labelledby="pv-t">
        <header><h2 id="pv-t">{titulo}</h2><p>{noCelular && Conteudo === Cerebro ? 'Posso funcionar só com comandos ou com uma IA na internet. O Google Gemini tem uso grátis: é só criar a chave.' : sub}</p></header>
        <div className="rolar" key={n}><Conteudo simples />{noPc && n === 0 && <p className="dica">Eu rodo neste PC. Se um dia quiser que eu fique ligado o dia todo, veja Configurações, na aba PC ou nuvem.</p>}</div>
        <footer>
          <span aria-label={`Passo ${n + 1} de ${PASSOS.length}`}>{PASSOS.map((_, i) => <i key={i} className={i <= n ? 'feito' : ''} />)}</span>
          {n > 0 && <button onClick={() => setN(n - 1)}>Voltar</button>}
          <button className="principal" onClick={() => (fim ? configurar({ primeiraVez: false }) : setN(n + 1))}>{fim ? `Começar com ${nome}` : 'Continuar'}</button>
        </footer>
      </section>
    </div>
  );
}
