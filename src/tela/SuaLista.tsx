import { POR_DIA } from '../../nucleo/adiantar';
import type { Tarefa } from '../../nucleo/tipos';
import { acao, dizer, recado, useEstado } from '../estado';
import { Icone } from './Icones';
import { Chave } from './Pecas';
import { Texto } from './Texto';

const mexer = (fazer: string, t?: Tarefa): void => acao('adiantar_tarefa', { fazer, ...(t ? { tarefa: t.texto } : {}) });

/** Abre o que ele deixou pronto de uma tarefa. */
export const lerAdiantado = (id: string): void => useEstado.setState({ adiantoAberto: id, acompanhar: 'tarefas', previa: null, atelie: '', janela: 'nenhuma' });

/** O botão ao lado de cada tarefa. Nulo onde ele não trabalha sozinho, como no telefone. */
export function DeixaComigo({ t }: { t: Tarefa }) {
  const a = useEstado((s) => s.retrato!.adiantar);
  if (!a || t.feita) return null;
  if (a.fazendo === t.id || a.fila.includes(t.id)) return <i className="adiantando" role="img" aria-label={a.fazendo === t.id ? 'Estou adiantando esta' : 'Na fila'} title={a.fazendo === t.id ? 'Estou adiantando esta' : 'Na fila'} />;
  if (t.adianto?.estado === 'pronto') return <button className="adiantei" title="Ler o que eu já deixei pronto" onClick={() => lerAdiantado(t.id)}>Adiantei</button>;
  return <button className="deixa" aria-label={`Deixa comigo: ${t.texto}`} title="Deixa comigo: eu adianto o que der" onClick={() => mexer('uma', t)}><Icone n="raio" /></button>;
}

function Uma({ t }: { t: Tarefa }) {
  const a = useEstado((s) => s.retrato!.adiantar)!, aberto = useEstado((s) => s.adiantoAberto === t.id);
  const x = t.adianto, fazendo = a.fazendo === t.id, espera = a.fila.includes(t.id);
  const falta = t.deFora && !x ? 'Entrou na lista por causa de algo que eu li. Só mexo nela se você pedir.' : x?.estado === 'nao' ? `Daqui eu não consigo ajudar nesta. ${x.texto}`.trim() : x?.estado === 'erro' ? `Não deu certo. ${x.texto}`.trim() : '';
  return (
    <li className={`tarefa ${fazendo ? 'andamento' : x?.estado === 'pronto' ? 'analise' : ''}`}>
      <i className="marca-da-tarefa" aria-hidden="true" />
      <div>
        <h4 title={t.texto}>{t.texto}</h4>
        {(fazendo || espera) && <p className="agora" role="status">{fazendo ? 'Estou adiantando' : 'Na fila'}</p>}
        {falta && !fazendo && !espera && <p className="de-quem">{falta}</p>}
        {aberto && x?.estado === 'pronto' && <div className="resultado-da-tarefa"><Texto texto={x.texto} /></div>}
        <p className="botoes">
          {fazendo || espera ? <button className="para" onClick={() => mexer('parar', t)}>{fazendo ? 'Parar' : 'Tirar da fila'}</button>
          : x?.estado === 'pronto' ? <>
            <button aria-expanded={aberto} onClick={() => useEstado.setState({ adiantoAberto: aberto ? '' : t.id })}>{aberto ? 'Esconder' : 'Ver o que eu adiantei'}</button>
            {aberto && <>
              <button onClick={() => void navigator.clipboard.writeText(x.texto).then(() => recado('Copiado', 'O texto está na área de transferência.', 'ok'), () => recado('Copiar', 'O navegador não deixou copiar.', 'erro'))}>Copiar</button>
              <button onClick={() => { dizer(`Lê o que você adiantou da tarefa "${t.texto}" e continua comigo daí`); if (matchMedia('(max-width: 1080px)').matches) useEstado.setState({ acompanhar: '' }); }}>Continuar na conversa</button>
              <button onClick={() => mexer('uma', t)}>Fazer de novo</button>
              <button className="para" onClick={() => mexer('tirar', t)}>Jogar fora</button>
            </>}
            <button onClick={() => acao('concluir_tarefa', { texto: t.texto })}>Concluir</button>
          </> : <button onClick={() => mexer('uma', t)}>{x ? 'Tentar de novo' : 'Deixa comigo'}</button>}
        </p>
      </div>
    </li>
  );
}

/** As tarefas da pessoa, com o que ele já adiantou. */
export function SuaLista() {
  const r = useEstado((s) => s.retrato)!, a = r.adiantar;
  const abertas = r.tarefas.filter((t) => !t.feita);
  if (!a || (!abertas.length && !a.ligado)) return null;
  const ordem = (t: Tarefa): number => (t.adianto?.estado === 'pronto' ? 0 : a.fazendo === t.id ? 1 : a.fila.includes(t.id) ? 2 : t.adianto ? 4 : 3);
  return (
    <section id="sua-lista" aria-label="Sua lista">
      <h3>Sua lista<span>{abertas.length}</span></h3>
      <Chave nome="Adiantar a lista sozinho" dica={`Quando você fica meia hora sem mexer aqui, eu pego uma tarefa por vez e deixo pronta a parte que dá: pesquisa, texto, comparação. Até ${POR_DIA} por dia. Eu não mando, não compro e não concluo nada, e cada uma gasta um pouco do uso da sua IA.`} ligada={a.ligado} aoMudar={(v) => mexer(v ? 'ligar' : 'desligar')} />
      <ul>{[...abertas].sort((x, y) => ordem(x) - ordem(y)).slice(0, 40).map((t) => <Uma key={t.id} t={t} />)}</ul>
    </section>
  );
}
