import { useEffect, useState } from 'react';
import { MAX_REGRAS } from '../../nucleo/regras';
import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';

const mudar = useEstado.setState;
const EXEMPLOS = ['nunca mexa na pasta Fotos', 'sempre me pergunte antes de mandar e-mail', 'não mande nada depois das 22h', 'nunca entre no site exemplo.com'];
const ROTULO = { nunca: 'Nunca', pergunte: 'Perguntar antes', pode: 'Pode sem perguntar' } as const;

/** O que a pessoa diz uma vez e vale para sempre. Aqui ela vê o que o código entendeu antes de salvar. */
export function Regras() {
  const r = useEstado((s) => s.retrato)!, entendida = useEstado((s) => s.regraEntendida), veio = useEstado((s) => s.regraParaVer);
  const [frase, setFrase] = useState(''), [apagar, setApagar] = useState('');
  const conferir = (f: string) => { setFrase(f); if (f.trim()) enviar({ tipo: 'regra', fazer: 'entender', frase: f }); };
  // Uma frase que veio da conversa já chega conferida, e espera o clique.
  useEffect(() => { if (veio) { conferir(veio); mudar({ regraParaVer: '' }); } }, [veio]);
  const e = entendida?.frase === frase && frase.trim() ? entendida : null;
  const salvar = () => { enviar({ tipo: 'regra', fazer: 'salvar', frase }); setFrase(''); mudar({ regraEntendida: null }); };
  return (
    <section className="fatos regras" id="suas-regras">
      <h3>Suas regras</h3>
      <p className="dica">Diga uma vez e vale sempre: na conversa, nos agentes, nas rotinas, no celular e no terminal. Quem confere é o aplicativo, antes de cada ação, e não a IA. "Nunca" vale até com tudo liberado.</p>
      <form className="junto" onSubmit={(ev) => { ev.preventDefault(); conferir(frase); }}>
        <input aria-label="Nova regra" value={frase} maxLength={200} placeholder={`Por exemplo: ${EXEMPLOS[0]}`} onChange={(ev) => setFrase(ev.target.value)} />
        <button disabled={!frase.trim() || r.regras.length >= MAX_REGRAS}>Conferir</button>
      </form>
      {r.regras.length >= MAX_REGRAS && <p className="alerta">A lista está cheia, com {MAX_REGRAS} regras. Apague uma para criar outra.</p>}
      <div aria-live="polite">
        {e && (e.diz ? (
          <div className="entendida">
            <p><strong>O que eu entendi:</strong> {e.diz}</p>
            {e.regra === 'pode' && <p className="alerta">Esta regra me deixa fazer isso sem perguntar. Apagar, pagar, instalar e mexer em conta continuam perguntando.</p>}
            <div className="junto"><button className="principal" onClick={salvar}>Salvar a regra</button><button onClick={() => { setFrase(''); mudar({ regraEntendida: null }); }}>Não é isso</button></div>
          </div>
        ) : <p className="alerta">{e.motivo ?? 'Essa eu não consigo garantir, então não virou regra. Diga o que eu não devo fazer, e com o quê: uma pasta, um site, um programa, um serviço ou um horário. Um gosto seu, como "fale menos", eu guardo na memória se você me disser na conversa.'}</p>)}
      </div>
      {r.regras.length === 0
        ? <p className="dica">Você ainda não tem nenhuma. Ideias: {EXEMPLOS.map((x, i) => <span key={x}>{i > 0 && ', '}<button type="button" className="link" onClick={() => conferir(x)}>{x}</button></span>)}.</p>
        : <ul>{r.regras.map((x) => (
          <li key={x.id} className={x.ligada ? '' : 'desligada'}>
            <span>{x.frase}<small>{ROTULO[x.tipo]}. {x.diz}</small><small>{x.vezes === 0 ? 'Ainda não precisou valer.' : x.vezes === 1 ? 'Valeu 1 vez.' : `Valeu ${x.vezes} vezes.`}</small></span>
            {apagar === x.id
              ? <span className="junto"><button autoFocus onClick={() => setApagar('')}>Manter</button><button onClick={() => { enviar({ tipo: 'regra', fazer: 'apagar', id: x.id }); setApagar(''); }}>Apagar a regra</button></span>
              : <span className="junto"><input type="checkbox" role="switch" aria-label={`Regra ligada: ${x.frase}`} checked={x.ligada} onChange={(ev) => enviar({ tipo: 'regra', fazer: ev.target.checked ? 'ligar' : 'desligar', id: x.id })} /><button aria-label={`Apagar a regra: ${x.frase}`} onClick={() => setApagar(x.id)}><Icone n="lixo" /></button></span>}
          </li>
        ))}</ul>}
    </section>
  );
}
