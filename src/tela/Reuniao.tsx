import { useEffect, useState } from 'react';
import { tempoDaMarca } from '../../nucleo/gravacao';
import { MAX_NOME, type TarefaDaReuniao } from '../../nucleo/reuniao';
import { SEM_CENSURA } from '../../nucleo/semCensura';
import { enviar, useEstado } from '../estado';
import { comecarReuniao, continuarReuniao, temSomDoPc } from '../voz/reuniao';
import { Chave, Janela } from './Pecas';

const descartar = () => enviar({ tipo: 'reuniao', fazer: 'descartar' });

function Tempo({ tempo, desde }: { tempo: number; desde: number }) {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    if (!desde) return;
    setAgora(Date.now());
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [desde]);
  return <time>{tempoDaMarca(tempo + (desde ? Math.max(0, agora - desde) : 0))}</time>;
}

/** Enquanto anota, diz há quanto tempo e a última frase. Depois, guarda o lugar da tela que a pessoa fechou sem salvar. */
export function FaixaReuniao({ escondida, aoConferir }: { escondida: boolean; aoConferir: () => void }) {
  const r = useEstado((s) => s.retrato?.reuniao);
  if (!r || r.etapa === 'parado' || r.etapa === 'pedido') return null;
  if (r.etapa === 'revisar') return escondida ? (
    <div className="gravando" role="region" aria-label="Reunião para conferir"><span><b>Reunião anotada</b> Falta salvar ou descartar</span><button onClick={aoConferir}>Conferir</button></div>
  ) : null;
  const fechando = r.etapa === 'fechando';
  return (
    <div className="gravando ditando reuniao" role="region" aria-label="Anotando a reunião">
      {r.etapa === 'anotando' && <i />}
      <span><b>{fechando ? 'Terminando de escrever' : r.etapa === 'pausada' ? 'Reunião pausada' : 'Anotando a reunião'}</b><Tempo tempo={r.tempo} desde={r.desde} />{r.aviso || r.ultima || (fechando ? '' : 'Ninguém falou ainda')}</span>
      {!fechando && <>
        <button onClick={() => (r.etapa === 'pausada' ? void continuarReuniao() : enviar({ tipo: 'reuniao', fazer: 'pausar' }))}>{r.etapa === 'pausada' ? 'Continuar' : 'Pausar'}</button>
        <button onClick={() => enviar({ tipo: 'reuniao', fazer: 'terminar' })}>Terminar</button>
      </>}
    </div>
  );
}

/** O foco fica no não: um Enter que já estava a caminho não pode começar. */
function Pedido() {
  const r = useEstado((s) => s.retrato!.reuniao);
  const mutado = useEstado((s) => s.retrato!.config.voz.mutado);
  const temPc = temSomDoPc();
  const [mic, setMic] = useState(r.mic || !temPc);
  const [pc, setPc] = useState(r.pc && temPc);
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');
  const nada = !pc && (!mic || mutado);
  const comecar = async () => { setAbrindo(true); setErro(await comecarReuniao(mic, pc)); setAbrindo(false); };
  return (
    <div className="veu forte" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); descartar(); } }}>
      <section className="confirmar pedir-reuniao" role="dialog" aria-modal="true" aria-labelledby="reu-t">
        <h2 id="reu-t">Anotar esta reunião</h2>
        <p className="aprender-texto">Eu escrevo o que for falado, aqui no seu PC. O som não é guardado, só o texto. No fim você decide se salva.</p>
        <Chave nome="O seu microfone" dica={mutado ? 'Está no mudo. Só anoto a sua voz quando você ligar.' : 'Aparece no texto como "Você".'} ligada={mic} aoMudar={setMic} />
        {temPc ? <Chave nome="O som do PC" dica={'A voz dos outros na ligação, mas também música e vídeos. Aparece como "Outros".'} ligada={pc} aoMudar={setPc} />
          : <p className="aprender-texto">Aqui eu só consigo ouvir o microfone. O som do PC funciona no aplicativo para Windows.</p>}
        <p className="motivo">Avise as outras pessoas de que você está anotando.</p>
        {(erro || nada) && <p className="motivo ruim" role="alert">{erro || 'Ligue pelo menos um dos dois.'}</p>}
        <footer><button autoFocus onClick={descartar}>Agora não</button><button className="principal" disabled={nada || abrindo} onClick={() => void comecar()}>{abrindo ? 'Abrindo o som' : 'Começar'}</button></footer>
      </section>
    </div>
  );
}

const detalhes = (t: TarefaDaReuniao) => [t.quem, t.prazo].filter(Boolean).join(', ');

function Resumo() {
  const r = useEstado((s) => s.retrato!.reuniao.resumo!);
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [feitas, setFeitas] = useState<number[]>([]);
  const trocar = (i: number) => setMarcadas((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i]));
  return (
    <section className="resumo-reuniao">
      <p>{r.frase}</p>
      <h3>Decisões</h3>
      {r.decisoes.length ? <ul>{r.decisoes.map((d, i) => <li key={i}>{d}</li>)}</ul> : <p className="dica">Nenhuma decisão foi dita.</p>}
      <h3>Tarefas</h3>
      {r.tarefas.length ? <>
        <ul className="caixinhas">{r.tarefas.map((t, i) => (
          <li key={i}><label><input type="checkbox" disabled={feitas.includes(i)} checked={feitas.includes(i) || marcadas.includes(i)} onChange={() => trocar(i)} /><span>{t.texto}{detalhes(t) && <small>{detalhes(t)}</small>}</span></label></li>
        ))}</ul>
        <button type="button" disabled={!marcadas.length} onClick={() => { enviar({ tipo: 'reuniao', fazer: 'tarefas', quais: marcadas }); setFeitas([...feitas, ...marcadas]); setMarcadas([]); }}>Criar as marcadas na minha lista</button>
      </> : <p className="dica">Nenhuma tarefa foi dita.</p>}
      {r.duvidas.length > 0 && <><h3>Dúvidas em aberto</h3><ul>{r.duvidas.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
      <p className="dica">Feito pela IA a partir do texto abaixo. Confira antes de usar.</p>
    </section>
  );
}

/** Para onde o texto vai, antes do clique. */
function useDestino(): { id: string; dica: string } | null {
  const { config, semCensura, provedores } = useEstado((s) => s.retrato!);
  if (semCensura.estado === 'ligado') return { id: SEM_CENSURA, dica: 'O modelo sem censura roda neste PC: o texto não sai daqui.' };
  const p = provedores.find((x) => x.id === config.cerebro);
  if (!p || p.id === 'comandos') return null;
  // O endereço de uma IA local pode ter sido trocado pelo de outro computador.
  const url = config.provedores[p.id]?.url || p.url;
  return { id: p.id, dica: p.grupo === 'local' && /^https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?:[:/]|$)/i.test(url) ? `${p.nome} roda neste PC: o texto não sai daqui.` : `O texto inteiro da reunião sai deste PC e vai para: ${p.nome}.` };
}

function Revisar({ aoEsconder }: { aoEsconder: () => void }) {
  const r = useEstado((s) => s.retrato!.reuniao);
  const texto = useEstado((s) => s.textoDaReuniao);
  const destino = useDestino();
  const [nome, setNome] = useState(r.nome);
  const [certeza, setCerteza] = useState(false);
  useEffect(() => { enviar({ tipo: 'reuniao', fazer: 'texto' }); }, []);
  const guardarNome = () => { if (nome.trim() && nome !== r.nome) enviar({ tipo: 'reuniao', fazer: 'renomear', nome }); };
  return (
    <Janela titulo="Reunião anotada" aoFechar={aoEsconder}>
      <form className="rolar aprendidos revisar-reuniao" onSubmit={(e) => { e.preventDefault(); if (nome.trim() && !r.resumindo) enviar({ tipo: 'reuniao', fazer: 'salvar', nome }); }}>
        {r.aviso && <p className="motivo">{r.aviso}</p>}
        <label className="campo"><span>Nome</span><input value={nome} maxLength={MAX_NOME} onChange={(e) => setNome(e.target.value)} onBlur={guardarNome} /></label>
        {r.resumo ? <Resumo /> : destino ? (
          <div className="campo"><button type="button" disabled={r.resumindo !== ''} onClick={() => enviar({ tipo: 'reuniao', fazer: 'resumir', para: destino.id })}>{r.resumindo || 'Resumir com a IA'}</button><small>{destino.dica}</small></div>
        ) : <p className="dica">Para eu resumir, escolha uma IA em Configurações, na aba Cérebro.</p>}
        <h3>O que foi falado</h3>
        <pre tabIndex={0} aria-label="Texto da reunião">{texto || 'Carregando o texto…'}</pre>
        <p className="dica">Pode ter erro de nome e de número, porque eu escrevi de ouvido. Salvar cria um arquivo na pasta Reuniões.</p>
        <footer>
          {certeza ? <><span className="motivo">O texto some e não volta.</span><button type="button" autoFocus onClick={() => setCerteza(false)}>Ficar com ele</button><button type="button" onClick={descartar}>Descartar mesmo</button></>
            : <button type="button" onClick={() => setCerteza(true)}>Descartar</button>}
          {!certeza && <button type="submit" className="principal" disabled={!nome.trim() || r.resumindo !== ''}>Salvar</button>}
        </footer>
      </form>
    </Janela>
  );
}

export function Reuniao({ escondida, esconder }: { escondida: boolean; esconder: (sim: boolean) => void }) {
  const etapa = useEstado((s) => s.retrato?.reuniao.etapa);
  const cartao = useEstado((s) => s.confirmacao !== null);
  useEffect(() => { if (etapa !== 'revisar') { esconder(false); useEstado.setState({ textoDaReuniao: '' }); } }, [etapa, esconder]);
  // O cartão de aprovar fica por cima: uma janela aberta aqui taparia ele.
  if (cartao) return null;
  if (etapa === 'pedido') return <Pedido />;
  return etapa === 'revisar' && !escondida ? <Revisar aoEsconder={() => esconder(true)} /> : null;
}
