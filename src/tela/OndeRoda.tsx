import { useState, type ReactNode } from 'react';
import { GUIA_DA_NUVEM, INSTALAR_NA_NUVEM, lerEnderecoDaNuvem, SITES, type TesteDaNuvem } from '../../nucleo/hospedar';
import { configurar, useEstado } from '../estado';
import { Campo, Escolha } from './Pecas';
import { Bloco } from './Texto';

type Lugar = 'oracle' | 'vps';
const Fora = ({ para, children }: { para: string; children: ReactNode }) => <a href={para} target="_blank" rel="noreferrer">{children}</a>;
const DEU: Record<TesteDaNuvem, string> = {
  ok: 'Respondeu. É um Menoli.',
  casa: 'Esse endereço fica dentro da sua rede. Se é aí mesmo que está o seu servidor, marque a caixa e teste de novo.',
  endereco: 'Esse endereço não serve.',
  certificado: 'O certificado do https não vale, então eu não abro. Se você acabou de instalar, espere alguns minutos e teste de novo.',
  nao_e: 'O endereço respondeu, mas não é um Menoli. Confira se é o que o instalador mostrou.',
  fora: 'Não respondeu. Veja se o servidor está ligado e se as portas TCP 80 e 443 estão liberadas.',
};

function OQueMuda() {
  return <>
    <ul className="instrucoes" style={{ listStyle: 'disc' }}>
      <li>Ele fica ligado o dia inteiro em um servidor seu, mesmo com este PC desligado.</li>
      <li>Pode demorar mais para responder. Você precisa da chave de uma IA da internet.</li>
      <li>Ele não vê a sua tela e não mexe nos programas deste PC: trabalha com os arquivos do servidor.</li>
      <li>As permissões são iguais: ele pede autorização do mesmo jeito.</li>
      <li>A memória não passa sozinha. Para levar, faça um backup na aba Memória e restaure no servidor.</li>
    </ul>
    <p className="dica">A versão da nuvem ainda está em teste.</p>
  </>;
}

function OndeHospedar({ lugar, aoMudar }: { lugar: Lugar; aoMudar: (l: Lugar) => void }) {
  return <>
    <Escolha nome="Onde hospedar" valor={lugar} aoMudar={aoMudar} opcoes={[['oracle', 'De graça'], ['vps', 'Pago']]} />
    {lugar === 'oracle' ? <>
      <ol className="instrucoes">
        <li>Crie a conta no <Fora para={SITES.oracle}>plano gratuito da Oracle</Fora>, com 2 processadores Arm e 12 GB de memória. Ela pede um cartão para conferir quem você é.</li>
        <li>Crie uma máquina <strong>VM.Standard.A1.Flex</strong> com Ubuntu 24.04. Se disser que não há vaga, tente em outro horário.</li>
        <li>Na rede da máquina, em <strong>Security List</strong>, libere a entrada nas portas TCP 80 e 443.</li>
        <li>Entre na máquina por SSH, com a chave que a Oracle te deu.</li>
      </ol>
      <p className="dica">A Oracle pode recolher uma máquina gratuita que passa 7 dias quase parada: faça cópias e guarde fora dela. O plano gratuito da Render não serve, porque dorme depois de 15 minutos sem uso.</p>
    </> : <>
      <ol className="instrucoes">
        <li>Contrate qualquer VPS com Ubuntu ou Debian e 2 GB de memória ou mais, como as da <Fora para={SITES.contabo}>Contabo</Fora>. Para projetos e agentes juntos, 4 GB ou mais.</li>
        <li>No Terminal deste PC, entre com <code>ssh root@IP</code>, trocando <code>IP</code> pelo número que a empresa mandou.</li>
        <li>Se o painel da VPS tiver um firewall, libere as portas TCP 80 e 443.</li>
      </ol>
      <p className="dica">Já usa o <Fora para={SITES.coolify}>Coolify</Fora>? O instalador reconhece, e os seus sites continuam iguais.</p>
    </>}
  </>;
}

const PASSOS = ['O que muda', 'Onde hospedar', 'Instalar no servidor', 'O endereço do servidor', 'Confirmar'] as const;

/** Nada é guardado nem enviado antes do último botão. */
function Assistente({ aoSair }: { aoSair: () => void }) {
  const [n, setN] = useState(0);
  const [lugar, setLugar] = useState<Lugar>('oracle');
  const [texto, setTexto] = useState('');
  const [casa, setCasa] = useState(false);
  const [deu, setDeu] = useState<TesteDaNuvem | 'testando' | null>(null);
  const testar = window.menoliApp?.nuvem?.testar;
  const lido = lerEnderecoDaNuvem(texto);
  const url = 'url' in lido ? lido.url : '';
  const perguntaCasa = ('casa' in lido && lido.casa) || deu === 'casa' || casa;
  // No navegador não há como testar: a pessoa confere abrindo o endereço.
  const pronto = url !== '' && (testar ? deu === 'ok' : !perguntaCasa || casa);
  const conferir = async (): Promise<void> => { setDeu('testando'); setDeu(await testar!(url, casa).catch(() => 'fora' as const)); };
  return (
    <section className="grade" aria-label="Usar na nuvem">
      <h3>{PASSOS[n]}</h3>
      <p className="dica">Passo {n + 1} de {PASSOS.length}. Nada muda até você confirmar no fim.</p>
      {n === 0 && <OQueMuda />}
      {n === 1 && <OndeHospedar lugar={lugar} aoMudar={setLugar} />}
      {n === 2 && <>
        <p>Cole este comando no servidor:</p>
        <Bloco texto={INSTALAR_NA_NUVEM} />
        <p className="dica">Leva de 3 a 10 minutos. No fim ele mostra um endereço com um código. Abra no navegador, crie a sua senha lá e coloque a chave da sua IA na aba Cérebro. <Fora para={GUIA_DA_NUVEM}>Ver o guia completo</Fora></p>
      </>}
      {n === 3 && <>
        <Campo nome="Endereço do servidor" dica="A senha não entra aqui: você digita na página do servidor.">
          <input value={texto} disabled={deu === 'testando'} placeholder="https://ia.meusite.com.br" maxLength={300} spellCheck={false} autoComplete="off" onChange={(e) => { setTexto(e.target.value); setDeu(null); setCasa(false); }} />
        </Campo>
        {texto.trim() !== '' && 'erro' in lido && <p className="alerta" role="status">{lido.erro}</p>}
        {perguntaCasa && <label className="junto"><input type="checkbox" checked={casa} disabled={deu === 'testando'} onChange={(e) => { setCasa(e.target.checked); setDeu(null); }} /> Esse servidor fica na minha rede</label>}
        {testar && <span className="junto"><button onClick={() => void conferir()} disabled={!url || deu === 'testando'}>{deu === 'testando' ? 'Testando' : 'Testar'}</button></span>}
        {deu && deu !== 'testando' && <p className={deu === 'ok' ? 'dica' : 'alerta'} role="status">{DEU[deu]}</p>}
      </>}
      {n === 4 && <>
        <p>O seu Menoli da nuvem é <strong>{url}</strong>.</p>
        <p className="dica">Ele abre em uma janela separada, sem acesso a este PC. O Menoli deste PC continua aqui, com a memória dele. Voltar é um clique e não apaga nada no servidor.</p>
      </>}
      <span className="junto">
        <button onClick={aoSair}>Cancelar</button>
        {n > 0 && <button onClick={() => setN(n - 1)}>Voltar</button>}
        {n < PASSOS.length - 1
          ? <button className="principal" disabled={n === 3 && !pronto} onClick={() => setN(n + 1)}>Continuar</button>
          : <button className="principal" onClick={() => { configurar({ enderecoNuvem: url }); aoSair(); }}>Usar na nuvem</button>}
      </span>
    </section>
  );
}

export function OndeRoda() {
  const endereco = useEstado((s) => s.retrato!.config.enderecoNuvem);
  const [abrindo, setAbrindo] = useState(false);
  const abrir = window.menoliApp?.nuvem?.abrir;
  const naNuvem = endereco !== '' || abrindo;
  return (
    <div className="grade">
      <h3>Onde o Menoli roda</h3>
      <Escolha nome="Onde o Menoli roda" valor={naNuvem ? 'nuvem' : 'pc'} opcoes={[['pc', 'Neste PC'], ['nuvem', 'Na nuvem']]}
        aoMudar={(v) => { if (v === 'nuvem') return setAbrindo(endereco === ''); setAbrindo(false); if (endereco) configurar({ enderecoNuvem: '' }); }} />
      {endereco ? <section className="grade">
        <h3>Menoli da nuvem</h3>
        <p className="dica">{endereco}</p>
        <span className="junto">{abrir ? <button className="principal" onClick={abrir}>Abrir o Menoli da nuvem</button> : <Fora para={endereco}>Abrir o Menoli da nuvem</Fora>}</span>
        <p className="dica">São dois Menolis: o da nuvem, que abre em uma janela separada, e este aqui, que continua funcionando com a memória dele. Para falar por voz com o da nuvem, <Fora para={endereco}>abra no navegador</Fora>. Voltar para "Neste PC" não apaga nada no servidor.</p>
      </section> : abrindo ? <Assistente aoSair={() => setAbrindo(false)} /> : <p className="dica">Eu rodo aqui, enquanto o PC estiver ligado e o aplicativo aberto. Com uma IA local, a velocidade depende do seu PC. Na nuvem, eu fico ligado o dia inteiro em um servidor seu, e dá para hospedar de graça.</p>}
    </div>
  );
}
