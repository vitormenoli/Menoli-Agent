import { useEffect, useState } from 'react';
import { PROVEDOR_YOUTUBE, type LiveNaTela, type PerguntaDaLive } from '../../nucleo/live';
import { configurar, dizer, enviar, useEstado } from '../estado';

const agir = (fazer: string, mais: { link?: string; qual?: number } = {}): void => enviar({ tipo: 'acao', nome: 'chat_da_live', args: { fazer, ...mais } });
/** Vai pela conversa: assim ele fala em voz alta e fica escrito. */
const pedir = (texto: string): void => { dizer(texto); if (matchMedia('(max-width: 1080px)').matches) useEstado.setState({ acompanhar: '' }); };
const plural = (n: number, um: string, varios: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const SITUACAO: Record<LiveNaTela['etapa'], string> = { entrando: 'Entrando na live', lendo: 'Lendo o chat', sem_sinal: 'Sem resposta do YouTube', acabou: 'A live acabou' };
const quem = (q: PerguntaDaLive): string => (q.vezes > 1 ? `${q.quem[0]} e mais ${plural(q.vezes - 1, 'pessoa', 'pessoas')}` : q.quem[0] ?? '');

/** A chave é da pessoa e fica cifrada neste PC. Serve aqui e em Configurações, na aba Internet. */
export function ChaveDoYoutube({ tem }: { tem: boolean }) {
  const [chave, setChave] = useState('');
  return (
    <span className="junto">
      <input type="password" autoComplete="off" aria-label="Chave do YouTube" value={chave} onChange={(e) => setChave(e.target.value)} placeholder={tem ? 'Guardada. Cole outra para trocar' : 'Cole a chave aqui'} />
      <button type="button" disabled={!chave.trim()} onClick={() => { enviar({ tipo: 'chave', provedor: PROVEDOR_YOUTUBE, chave }); setChave(''); }}>Guardar</button>
      {tem && <button type="button" onClick={() => enviar({ tipo: 'chave', provedor: PROVEDOR_YOUTUBE, chave: '' })}>Apagar</button>}
    </span>
  );
}

function ComoPegarAChave() {
  return (
    <section aria-label="A chave do YouTube">
      <h3>Antes, uma chave do YouTube</h3>
      <p className="dica">É de graça e dá para umas seis horas de live por dia. Só precisa fazer uma vez.</p>
      <ol className="passos-da-chave">
        <li>Abra a <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">YouTube Data API v3</a>, crie um projeto se o Google pedir e clique em Ativar.</li>
        <li>Em <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Credenciais</a>, clique em Criar credenciais e em Chave de API. Se ele perguntar, restrinja à YouTube Data API v3.</li>
        <li>Cole a chave aqui. Se você já estiver ao vivo, tire esta tela do ar antes.</li>
      </ol>
      <ChaveDoYoutube tem={false} />
    </section>
  );
}

function Entrar({ outra }: { outra?: boolean }) {
  const canal = useEstado((s) => s.retrato!.config.live.canal);
  const [link, setLink] = useState('');
  const [indo, setIndo] = useState(false);
  // Quando dá certo esta parte some. Quando não dá, o aviso diz o motivo e o botão volta.
  useEffect(() => { if (!indo) return; const t = setTimeout(() => setIndo(false), 6000); return () => clearTimeout(t); }, [indo]);
  return <>
    {canal && <p className="botoes minha-live"><button className="principal" disabled={indo} onClick={() => { setIndo(true); pedir('Entra na minha live'); }}>{indo ? 'Procurando' : `Entrar na live de ${canal.nome}`}</button><button className="discreto" onClick={() => configurar({ live: { canal: null } })}>Esquecer o canal</button></p>}
    <form className="entrar-na-live" onSubmit={(e) => { e.preventDefault(); if (!link.trim()) return; setIndo(true); agir('entrar', { link: link.trim() }); }}>
      <label htmlFor="link-da-live">{outra || canal ? 'Entrar em outra live, pelo link' : 'Link da live'}</label>
      <span className="junto"><input id="link-da-live" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtube.com/live/..." autoComplete="off" /><button className={canal ? undefined : 'principal'} disabled={!link.trim() || indo}>{indo ? 'Entrando' : 'Entrar'}</button></span>
    </form>
  </>;
}

function Pergunta({ q }: { q: PerguntaDaLive }) {
  return (
    <li>
      <p>{q.texto}</p>
      <small>{q.valor && <b>{q.valor}</b>}{quem(q)}</small>
      <div className="botoes">
        {q.feita ? <button onClick={() => agir('feita', { qual: q.n })}>Voltar para a lista</button> : <>
          <button onClick={() => pedir(`Lê a pergunta ${q.n} do chat`)}>Ler</button>
          <button onClick={() => pedir(`Responde a pergunta ${q.n} do chat`)}>Responder</button>
          <button className="discreto" onClick={() => agir('tirar', { qual: q.n })}>Tirar</button>
        </>}
      </div>
    </li>
  );
}

/** O chat da live: a pergunta da vez, as outras em ordem e quem apoiou. */
export function Live() {
  const { chave, live } = useEstado((s) => s.retrato!.live) ?? { chave: false, live: null }, { naTela, canal } = useEstado((s) => s.retrato!.config.live), porCima = Boolean(window.menoliApp?.contarLegenda);
  if (!live) {
    return (
      <div className="quadro da-live">
        <section aria-label="Chat da live">
          <h3>Chat da live</h3>
          <p>Eu leio o chat da sua live do YouTube, separo as perguntas, junto as repetidas e respondo em voz alta quando você pedir. Não escrevo nada no chat.</p>
          {chave && <Entrar />}
        </section>
        {!chave && <ComoPegarAChave />}
      </div>
    );
  }
  const atual = live.perguntas.find((q) => q.n === live.atual), abertas = live.perguntas.filter((q) => !q.feita && q !== atual), feitas = live.perguntas.filter((q) => q.feita);
  return (
    <div className="quadro da-live">
      <div className="live-de-agora">
        <h3>{live.titulo || 'Live do YouTube'}</h3>
        <p role="status"><span className={`na-live-${live.etapa}`}>{SITUACAO[live.etapa]}</span>{live.assistindo !== undefined && live.etapa !== 'acabou' && <span>{live.assistindo.toLocaleString('pt-BR')} assistindo</span>}<span>{plural(live.mensagens, 'mensagem', 'mensagens')} de {plural(live.pessoas, 'pessoa', 'pessoas')}</span></p>
        {live.erro && <p className="erro-da-live">{live.erro}</p>}
      </div>
      {atual && (
        <section className="na-vez" aria-label="A pergunta da vez">
          <p>{atual.texto}</p>
          <small>{atual.valor && <b>{atual.valor}</b>}{quem(atual)}</small>
          <div className="botoes"><button onClick={() => pedir(`Responde a pergunta ${atual.n} do chat`)}>Responder por mim</button><button onClick={() => agir('feita', { qual: atual.n })}>Já respondi</button></div>
        </section>
      )}
      <p className="botoes">
        <button className="principal" disabled={!abertas.length} onClick={() => pedir('Próxima pergunta do chat')}>Próxima pergunta</button>
        <button disabled={!live.mensagens} onClick={() => pedir('Resume o chat')}>Resumir o chat</button>
        {porCima && (live.etapa !== 'acabou' || live.erro) && <button aria-pressed={naTela} title="Quem assiste lê a pergunta por cima dos seus programas. A letra e o lugar são os da legenda." onClick={() => configurar({ live: { naTela: !naTela } })}>{naTela ? 'Tirar a pergunta da tela' : 'Mostrar a pergunta na tela'}</button>}
        {live.canal && live.canal.id !== canal?.id && <button title={'Da próxima vez, diga só "entra na minha live", sem link.'} onClick={() => configurar({ live: { canal: live.canal } })}>Este canal é meu</button>}
        <button onClick={() => agir('sair')}>{live.etapa === 'acabou' ? 'Fechar' : 'Sair da live'}</button>
      </p>
      <section aria-label="Perguntas">
        <h3>Perguntas<span>{abertas.length}</span></h3>
        {abertas.length ? <ul className="perguntas-da-live">{abertas.slice(0, 40).map((q) => <Pergunta key={q.n} q={q} />)}</ul> : <p className="dica">{live.etapa === 'acabou' ? 'Nenhuma ficou em aberto.' : 'Nenhuma em aberto agora. As novas aparecem aqui sozinhas.'}</p>}
      </section>
      {live.apoios.length > 0 && <section aria-label="Apoios"><h3>Apoios<span>{live.apoios.length}</span></h3><ul className="apoios-da-live">{live.apoios.slice(0, 20).map((a) => <li key={a.id}><b>{a.quem}</b> {a.valor ? `mandou ${a.valor}` : 'virou ou renovou membro'}{a.texto && <p>{a.texto}</p>}</li>)}</ul></section>}
      {feitas.length > 0 && <details className="ja-respondidas"><summary>Já respondidas ({feitas.length})</summary><ul className="perguntas-da-live">{feitas.map((q) => <Pergunta key={q.n} q={q} />)}</ul></details>}
      {live.etapa === 'acabou' && <Entrar outra />}
    </div>
  );
}
