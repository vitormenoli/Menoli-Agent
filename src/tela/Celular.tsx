import { useEffect, useRef, useState } from 'react';
import type { SituacaoCelular } from '../../nucleo/celular';
import { configurar, enviar, useEstado } from '../estado';
import { AplicativoDoCelular } from './MeuPc';
import { Campo, Chave } from './Pecas';

const DITO: Record<SituacaoCelular, string> = {
  sem_bot: '', sem_celular: 'Bot guardado. Falta conectar o seu celular.', desligado: 'Desligado: mensagens que chegarem agora não são lidas.', conectando: 'Falando com o Telegram...',
  ligado: 'Ligado. Pode mandar mensagem.', sem_rede: '', recusado: '', ocupado: '',
};

function Bot({ trocar }: { trocar?: boolean }) {
  const demo = useEstado((s) => s.retrato!.demonstracao);
  const [codigo, setCodigo] = useState('');
  if (demo) return <button className="principal" onClick={() => enviar({ tipo: 'celular', fazer: 'comecar' })}>Simular a conexão</button>;
  return (
    <Campo nome={trocar ? 'Trocar de bot' : 'Código do bot'} dica={trocar ? 'O celular precisa ser conectado de novo.' : 'Trate como senha: quem tiver esse código controla o bot. Em uma live ou gravação, tire a tela do ar antes de colar.'}>
      <span className="junto">
        <input type="password" autoComplete="off" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Cole aqui" />
        <button type="button" disabled={!codigo.trim()} onClick={() => { enviar({ tipo: 'celular', fazer: 'bot', codigo }); setCodigo(''); }}>Guardar</button>
      </span>
    </Campo>
  );
}

/** O código é público para quem vê a tela, então a pessoa confere o nome antes de deixar entrar. */
function Pedido({ nome }: { nome: string }) {
  const nao = useRef<HTMLButtonElement>(null);
  useEffect(() => { nao.current?.focus(); }, [nome]);
  return (
    <section className="fatos conectar" role="alertdialog" aria-labelledby="cel-t" aria-describedby="cel-d"><h3 id="cel-t">Este é o seu celular?</h3>
      <p id="cel-d">Quem mandou o código foi <b>{nome}</b>. Se for você, essa conta do Telegram vai poder falar comigo de qualquer lugar.</p>
      <span className="junto"><button ref={nao} onClick={() => enviar({ tipo: 'celular', fazer: 'recusar' })}>Não sou eu</button><button className="principal" onClick={() => enviar({ tipo: 'celular', fazer: 'aceitar' })}>Sou eu, conectar</button></span>
    </section>
  );
}

function Codigo({ codigo, bot, ate }: { codigo: string; bot: string; ate: number }) {
  const [, tique] = useState(0);
  useEffect(() => { const t = setInterval(() => tique((n) => n + 1), 10_000); return () => clearInterval(t); }, []);
  const minutos = Math.max(1, Math.ceil((ate - Date.now()) / 60_000));
  return (
    <section className="fatos conectar"><h3>Conectar o celular</h3>
      <p>No Telegram do celular, procure {bot ? <a href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a> : 'o seu bot'}, toque em Começar e mande este código:</p>
      <output className="numero-do-par">{codigo}</output>
      <p className="dica">Vale por {minutos === 1 ? '1 minuto' : `${minutos} minutos`}. Depois eu mostro aqui quem mandou, e você confirma.</p>
      <span className="junto"><button onClick={() => enviar({ tipo: 'celular', fazer: 'parar' })}>Cancelar</button></span>
    </section>
  );
}

export function Celular() {
  const { celular: e, demonstracao, config: { celular: c } } = useEstado((s) => s.retrato)!;
  const mudar = (v: Partial<typeof c>) => configurar({ celular: v });
  const semBot = e.situacao === 'sem_bot';
  return (
    <div className="grade">
      <h3>Pelo aplicativo do Menoli</h3>
      <AplicativoDoCelular />
      <h3>Pelo Telegram</h3>
      <p className="dica">Fale comigo de qualquer lugar pelo Telegram: texto, áudio ou foto. Eu respondo daqui, com o PC ligado e o aplicativo aberto, nem que seja na bandeja.</p>
      {e.erro && <p className="alerta" role="status">{e.erro}</p>}
      {e.pedido ? <Pedido nome={e.pedido} /> : e.codigo ? <Codigo codigo={e.codigo} bot={e.bot} ate={e.ate} /> : semBot ? <>
        <ol className="instrucoes">
          <li>No Telegram, abra a conversa com o <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a>, a conta oficial de bots, e mande <code>/newbot</code>.</li>
          <li>Escolha um nome e um @ para o seu bot. Só você vai usar.</li>
          <li>Copie o código que ele devolver e cole abaixo.</li>
        </ol>
        <Bot />
      </> : <>
        <section className="fatos"><h3>{e.dono || 'Nenhum celular conectado'}</h3>
          {DITO[e.situacao] && <p className="dica">{DITO[e.situacao]}{e.bot && ` O seu bot é @${e.bot}.`}</p>}
          <span className="junto">
            <button className={e.dono ? undefined : 'principal'} onClick={() => enviar({ tipo: 'celular', fazer: 'comecar' })}>{e.dono ? 'Conectar outro celular' : 'Conectar o celular'}</button>
            {e.dono && <button onClick={() => enviar({ tipo: 'celular', fazer: 'esquecer' })}>Desconectar</button>}
          </span>
        </section>
        {e.dono && <>
          <Chave nome="Responder pelo celular" dica="Desligado, as mensagens não são lidas." ligada={c.ligado} aoMudar={(ligado) => mudar({ ligado })} />
          <Chave nome="Mandar lembretes e avisos" dica="O que eu falaria em voz alta, como um render que terminou, vai também para lá." ligada={c.avisos} aoMudar={(avisos) => mudar({ avisos })} />
          <Chave nome="Pedir arquivos deste PC" dica="Procurar, ler e receber arquivos das pastas liberadas. Cada arquivo lido ou enviado ainda espera o seu toque no celular." ligada={c.arquivos} aoMudar={(arquivos) => mudar({ arquivos })} />
        </>}
        {!demonstracao && <Bot trocar />}
        <span className="junto"><button onClick={() => enviar({ tipo: 'celular', fazer: 'apagar_bot' })}>Apagar o código do bot deste PC</button></span>
      </>}
      <p className="dica">As mensagens passam pelos servidores do Telegram, e conversa com bot não tem a criptografia de ponta a ponta. Não mande senhas por lá. Pelo Telegram eu não abro programas, não mexo em janelas, não mostro a tela e não mudo ajustes, nem com o "Permitir tudo" ligado.</p>
    </div>
  );
}
