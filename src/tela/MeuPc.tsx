import { useEffect, useRef, useState } from 'react';
import type { EstadoDoMeuPc } from '../../nucleo/elo';
import { configurar, enviar, useEstado } from '../estado';
import { Chave } from './Pecas';

const pc = (fazer: 'comecar' | 'parar' | 'aceitar' | 'recusar') => enviar({ tipo: 'elo', fazer });
const eu = (fazer: 'procurar' | 'parar' | 'confere' | 'esquecer' | 'conversar' | 'voltar' | 'chamar') => enviar({ tipo: 'meu_pc', fazer });

// ---------------------------------------------------------------- no PC

/** O número está nas duas telas. Quem conecta é o clique, com o nome do celular à vista. */
function Chegou({ nome, numero }: { nome: string; numero: string }) {
  const nao = useRef<HTMLButtonElement>(null);
  useEffect(() => { nao.current?.focus(); }, [numero]);
  return (
    <section className="fatos conectar" role="alertdialog" aria-labelledby="elo-t" aria-describedby="elo-d"><h3 id="elo-t">Este é o seu celular?</h3>
      <p id="elo-d"><b>{nome}</b> quer mandar neste PC. Confira se o número é o mesmo na tela dele:</p>
      <output className="numero-do-par">{numero}</output>
      <p className="dica">Número diferente, ou não foi você? Recuse.</p>
      <span className="junto"><button ref={nao} onClick={() => pc('recusar')}>Recusar</button><button className="principal" onClick={() => pc('aceitar')}>É igual, conectar</button></span>
    </section>
  );
}

function Esperando({ enderecos, ate }: { enderecos: string[]; ate: number }) {
  const [, tique] = useState(0);
  useEffect(() => { const t = setInterval(() => tique((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const minutos = Math.max(1, Math.ceil((ate - Date.now()) / 60_000));
  return (
    <section className="fatos conectar"><h3>Conectar um celular</h3>
      <ol className="instrucoes">
        <li>Deixe o celular no mesmo Wi-Fi deste PC.</li>
        <li>No Menoli do celular, abra Configurações, aba "Meu PC", e toque em "Procurar o meu PC".</li>
        <li>Se ele não achar, digite lá {enderecos.length > 1 ? 'um destes endereços' : 'este endereço'}: {enderecos.length ? enderecos.map((e, i) => <span key={e}>{i > 0 && ' ou '}<code>{e}</code></span>) : 'o deste PC na rede'}.</li>
      </ol>
      <p className="dica">Vale por {minutos === 1 ? '1 minuto' : `${minutos} minutos`}. Se o Windows perguntar se o Menoli pode usar a rede, permita em redes privadas.</p>
      <span className="junto"><button onClick={() => pc('parar')}>Cancelar</button></span>
    </section>
  );
}

/** Na aba Celular do PC, antes do Telegram. */
export function AplicativoDoCelular() {
  const { elo: e, config: { elo: c } } = useEstado((s) => s.retrato)!;
  return (
    <>
      <p className="dica">Com o Menoli instalado no celular, você manda neste PC pelo Wi-Fi: abre programas, arruma janelas, pega arquivos. A conversa vai cifrada direto de um para o outro, sem passar por servidor nenhum.</p>
      {e.situacao === 'ocupada' && <p className="alerta" role="status">Outro programa está usando a porta do Menoli. Feche outra cópia dele e tente de novo.</p>}
      {e.pedido ? <Chegou {...e.pedido} /> : e.ate > 0 ? <Esperando enderecos={e.enderecos} ate={e.ate} /> : <>
        {e.celulares.length > 0 && <section className="fatos"><h3>Celulares conectados</h3>
          <ul className="pastas">{e.celulares.map((x) => <li key={x.id}><span>{x.nome}{x.aqui && <small className="bom"> aberto agora</small>}</span><button onClick={() => enviar({ tipo: 'elo', fazer: 'esquecer', id: x.id })}>Desconectar</button></li>)}</ul>
        </section>}
        <span className="junto"><button className={e.celulares.length ? undefined : 'principal'} onClick={() => pc('comecar')}>{e.celulares.length ? 'Conectar outro celular' : 'Conectar um celular'}</button></span>
        {e.celulares.length > 0 && <>
          <Chave nome="Deixar o celular mandar neste PC" dica="Desligado, a porta fecha e ninguém entra. Os celulares continuam guardados." ligada={c.ligado} aoMudar={(ligado) => configurar({ elo: { ligado } })} />
          <Chave nome="Ver a tela e mexer nela pelo celular" dica='Para pedir "tira um print do PC" ou "clica em exportar" de longe. Cada vez ainda espera o seu toque no celular.' ligada={c.tela} aoMudar={(tela) => configurar({ elo: { tela } })} />
          <p className="dica">O que precisa de autorização pergunta no celular, mesmo com o "Permitir tudo" ligado aqui. Meus ajustes, chaves e plugins só mudam na frente do PC.</p>
        </>}
      </>}
    </>
  );
}

// ---------------------------------------------------------------- no celular

const DITO: Record<EstadoDoMeuPc['situacao'], string> = {
  sem_pc: '', procurando: 'Procurando na rede. Leva uns 15 segundos.', conferindo: '', esperando_pc: '', chamando: 'Chamando o PC...', ligado: 'Conectado.', longe: 'O PC não está respondendo. Ele precisa estar ligado, com o Menoli aberto e na mesma rede.',
};

function Achar({ e }: { e: EstadoDoMeuPc }) {
  const [endereco, setEndereco] = useState('');
  return (
    <>
      <ol className="instrucoes">
        <li>No PC, abra o Menoli, Configurações, aba Celular, e clique em "Conectar um celular".</li>
        <li>Deixe este celular no mesmo Wi-Fi do PC.</li>
        <li>Toque no botão abaixo.</li>
      </ol>
      <span className="junto"><button className="principal" disabled={e.situacao === 'procurando'} onClick={() => eu('procurar')}>Procurar o meu PC</button>{e.situacao === 'procurando' && <button onClick={() => eu('parar')}>Parar</button>}</span>
      {e.achados.length > 0 && <div className="campo"><span>Achei</span><span className="junto">{e.achados.map((a) => <button key={a} onClick={() => enviar({ tipo: 'meu_pc', fazer: 'conectar', endereco: a })}>Conectar em {a}</button>)}</span></div>}
      <form className="campo" onSubmit={(x) => { x.preventDefault(); if (endereco.trim()) enviar({ tipo: 'meu_pc', fazer: 'conectar', endereco }); }}>
        <span>Ou digite o endereço que aparece no PC</span>
        <span className="junto"><input value={endereco} onChange={(x) => setEndereco(x.target.value)} placeholder="192.168.0.10" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Endereço do PC" /><button disabled={!endereco.trim() || e.situacao === 'procurando'}>Conectar</button></span>
      </form>
    </>
  );
}

export function MeuPcAba() {
  const e = useEstado((s) => s.retrato!.meuPc)!;
  return (
    <div className="grade">
      <p className="dica">Mande no seu PC daqui: "abre o OBS no PC", "pausa a música no PC". A conversa vai cifrada direto para ele, pelo seu Wi-Fi.</p>
      {e.erro && <p className="alerta" role="status">{e.erro}</p>}
      {e.situacao === 'conferindo' || e.situacao === 'esperando_pc' ? (
        <section className="fatos conectar"><h3>O número é igual no PC?</h3>
          <output className="numero-do-par">{e.numero}</output>
          <p className="dica">{e.situacao === 'conferindo' ? 'Olhe as duas telas. Se forem diferentes, cancele: alguém está no meio do caminho.' : 'Agora clique em "É igual, conectar" no PC.'}</p>
          <span className="junto"><button onClick={() => eu('parar')}>Cancelar</button>{e.situacao === 'conferindo' && <button className="principal" onClick={() => eu('confere')}>É igual</button>}</span>
        </section>
      ) : e.nome ? (
        <section className="fatos"><h3>{e.nome}</h3>
          <p className={e.situacao === 'ligado' ? 'dica bom' : 'dica'} role="status">{DITO[e.situacao]}</p>
          <Chave nome="Mandar tudo para o PC" dica='Ligado, o que você falar vai para ele. Desligado, só o que terminar com "no PC".' ligada={e.conversando} aoMudar={(sim) => eu(sim ? 'conversar' : 'voltar')} />
          <span className="junto">{e.situacao === 'longe' && <button className="principal" onClick={() => eu('chamar')}>Tentar agora</button>}<button onClick={() => eu('esquecer')}>Desconectar</button></span>
        </section>
      ) : <>{DITO[e.situacao] && <p className="dica" role="status">{DITO[e.situacao]}</p>}<Achar e={e} /></>}
    </div>
  );
}

/** Em cima do campo de escrever: com quem a pessoa está falando. */
export function ComQuem() {
  const e = useEstado((s) => s.retrato?.meuPc);
  if (!e?.nome) return null;
  const vivo = e.situacao === 'ligado';
  return (
    <div className="com-quem" role="group" aria-label="Com quem você fala">
      <button aria-pressed={!e.conversando} onClick={() => eu('voltar')}>Este celular</button>
      <button aria-pressed={e.conversando} onClick={() => eu('conversar')}><i className={vivo ? 'vivo' : ''} aria-hidden="true" />{e.nome}<span className="so-leitor">{vivo ? ', conectado' : ', sem resposta'}</span></button>
    </div>
  );
}
