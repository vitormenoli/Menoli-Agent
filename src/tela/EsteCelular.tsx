import type { PermissaoDoCelular } from '../../nucleo/protocolo';
import { configurar, enviar, useEstado } from '../estado';
import { Campo, Chave, Escolha, Lista } from './Pecas';
import { Medidor } from './Paineis';
import { useVozes } from './vozes';

const GB = 1024 ** 3;
const REDE: Record<string, string> = { wifi: 'no Wi-Fi', movel: 'nos dados móveis', sem: 'sem internet', outra: 'conectado' };

/** No lugar do painel do computador. */
export function PainelCelular() {
  const pc = useEstado((s) => s.pc);
  const h = useEstado((s) => s.historicoPc);
  if (!pc?.bateria) return null;
  const { nivel, carregando, rede } = pc.bateria;
  const gb = (n: number) => (n / GB).toLocaleString('pt-BR', { maximumFractionDigits: n < 10 * GB ? 1 : 0 });
  const [disco] = pc.discos;
  return (
    <section className="painel">
      <h2>Este celular</h2>
      <Medidor nome="Bateria" valor={nivel} alerta={nivel <= 15 && !carregando} serie={h.map((x) => x.bateria?.nivel ?? 0)} texto={`${carregando ? 'carregando, ' : ''}${REDE[rede] ?? ''}`} />
      <Medidor nome="Memória" valor={(pc.ramUsada / pc.ramTotal) * 100} serie={h.map((x) => (x.ramUsada / x.ramTotal) * 100)} texto={`${gb(pc.ramUsada)} de ${gb(pc.ramTotal)} GB`} />
      {disco && <Medidor nome="Armazenamento" valor={(1 - disco.livre / disco.total) * 100} serie={h.map(() => (1 - disco.livre / disco.total) * 100)} texto={`${gb(disco.livre)} GB livres`} />}
    </section>
  );
}

function Permissao({ nome, tem, dica, qual, botao = 'Permitir' }: { nome: string; tem: boolean; dica: string; qual: PermissaoDoCelular; botao?: string }) {
  return (
    <div className="campo permissao"><span>{nome}</span><small>{dica}</small>
      {tem ? <small className="bom">Liberado</small> : <span className="junto"><button onClick={() => enviar({ tipo: 'permitir', qual })}>{botao}</button></span>}
    </div>
  );
}

function MaoNoAndroid() {
  const { config: c, aparelho, provedores } = useEstado((s) => s.retrato)!;
  const ia = provedores.find((p) => p.id === c.cerebro);
  if (aparelho!.mao === 'antigo') return <p className="dica">Para eu ver a tela e tocar nela, o celular precisa do Android 11 ou mais novo. O resto funciona igual.</p>;
  const ligada = aparelho!.mao === 'ligada';
  return (
    <>
      <div className="campo permissao"><span>Ver a tela e tocar nela</span>
        <small>É como a mãozinha do PC: eu abro os aplicativos e toco por você, com o botão Parar à vista. Quem libera isso é a Acessibilidade do Android.</small>
        {ligada ? <small className="bom">Liberado</small> : (
          <ol className="passos-do-sistema">
            <li><button onClick={() => enviar({ tipo: 'permitir', qual: 'mao' })}>Abrir a Acessibilidade</button><small>Toque em Menoli e ligue. Em alguns celulares ele fica em "Aplicativos instalados".</small></li>
            <li><button onClick={() => enviar({ tipo: 'permitir', qual: 'restritas' })}>Apareceu "configuração restrita"?</button><small>O Android faz isso com aplicativo que não veio de loja. Nesta tela, toque nos três pontinhos, no alto, e em "Permitir configurações restritas". Depois volte ao passo de cima.</small></li>
          </ol>
        )}
      </div>
      {ligada && <>
        <Chave nome="Deixar eu ver sua tela" dica="Só fotografo quando você pede. A foto não é guardada neste celular." ligada={c.verTela} aoMudar={(verTela) => configurar({ verTela })} />
        <Chave nome="Deixar eu tocar na tela" dica='Peça "abre o YouTube e procura receita de bolo". Você vê a mãozinha o tempo todo. Toque em Parar, ou em um botão de volume, e eu paro na hora. Antes de enviar, apagar, instalar, comprar ou dar permissão, eu pergunto. Senha, código e aplicativo de banco são sempre com você.' ligada={c.usarTela} aoMudar={(usarTela) => configurar({ usarTela })} />
        {(c.verTela || c.usarTela) && <p className="alerta">{ia ? `As fotos da tela vão para ${ia.nome}${ia.grupo === 'local' ? ', no endereço que você configurou' : ', pela internet'}. Tudo que aparecer nelas vai junto.` : 'Para isso funcionar, escolha uma IA que enxergue imagens, como o Google Gemini, na aba Cérebro.'}</p>}
        <Lista titulo="Nunca olhar" dica="Se um destes aplicativos estiver aberto, eu não olho nem toco. Os de banco e de senhas já entram." exemplo="Nome do aplicativo" botao="Incluir" valor={c.nuncaVer} aoMudar={(nuncaVer) => configurar({ nuncaVer })} />
      </>}
    </>
  );
}

/** O que o sistema precisa liberar, com o caminho de cada coisa. */
export function EsteCelular() {
  const a = useEstado((s) => s.retrato!.aparelho)!;
  const android = a.sistema === 'android';
  return (
    <div className="grade">
      <p className="dica">{a.versao}. Tudo que você me conta fica neste celular, e as chaves ficam no cofre do sistema.</p>
      <Permissao nome="Microfone" tem={a.microfone} qual="microfone" dica="Para eu te ouvir quando você toca no microfone." />
      <Permissao nome="Notificações" tem={a.avisos} qual="avisos" dica="Para os lembretes chegarem mesmo com o Menoli fechado." />
      {android && <Permissao nome="Avisar na hora certa" tem={a.horaCerta} qual="hora_certa" dica="Sem isto, o Android pode atrasar um lembrete em alguns minutos para economizar bateria." />}
      {android ? <MaoNoAndroid /> : <p className="dica">O iPhone não deixa um aplicativo ver nem tocar na tela de outro. Aqui eu converso, lembro, pesquiso e abro os aplicativos mais conhecidos.</p>}
    </div>
  );
}

/** No celular só existe a voz do sistema: menos escolhas, e cada uma diz para onde o som vai. */
export function VozDoCelular({ simples }: { simples?: boolean }) {
  const { config, aparelho, provedores } = useEstado((s) => s.retrato)!;
  const v = config.voz;
  const vozes = useVozes();
  const mudar = (x: Partial<typeof v>) => configurar({ voz: x });
  const nuvem = provedores.find((x) => x.id === config.cerebro && x.grupo !== 'local');
  const deQuem = aparelho!.sistema === 'android' ? 'o serviço de voz deste celular, quase sempre o do Google' : 'a Apple, quando o iPhone não faz isso sozinho';
  return (
    <div className="grade">
      <div className="campo"><span>Como eu te ouço</span>
        <Escolha nome="Como eu te ouço" valor={v.ouvir} aoMudar={(ouvir) => mudar({ ouvir })} opcoes={[['desligado', 'Só texto'], ['navegador', 'Pelo microfone']]} />
        <small>{v.ouvir === 'desligado' ? 'O microfone fica desligado.' : `Quem transforma a sua voz em texto é ${deQuem}. O som pode ir para a internet.`}</small>
        {v.ouvir !== 'desligado' && !aparelho!.microfone && <button onClick={() => enviar({ tipo: 'permitir', qual: 'microfone' })}>Permitir o microfone</button>}
      </div>
      {v.ouvir !== 'desligado' && <Chave nome={`Ficar ouvindo o nome "${config.nome}"`} dica="Só enquanto o Menoli está aberto na tela, e gasta mais bateria. Sem isto, use o botão do microfone." ligada={v.sempreOuvindo} aoMudar={(sempreOuvindo) => mudar({ sempreOuvindo })} />}
      {v.ouvir !== 'desligado' && v.sempreOuvindo && <Chave nome="Atender mesmo sem eu falar o nome" dica={`Tudo que o microfone ouvir vira pedido, até conversa e TV${nuvem ? `, e vai para ${nuvem.nome}, gastando do seu limite` : ''}. Quando não for com ele, ele fica quieto.`} ligada={v.semNome} aoMudar={(semNome) => mudar({ semNome })} />}
      <div className="campo"><span>Como eu falo</span>
        <Escolha nome="Como eu falo" valor={v.falar} aoMudar={(falar) => mudar({ falar })} opcoes={[['desligado', 'Só texto'], ['navegador', 'Em voz alta']]} />
      </div>
      {v.falar !== 'desligado' && <>
        <Campo nome="Voz" dica={vozes.length ? 'São as vozes que o seu celular já tem. Dá para baixar outras nos ajustes dele, em conversão de texto em voz.' : 'Este celular não tem uma voz em português. Baixe uma nos ajustes dele, em conversão de texto em voz.'}>
          <select value={v.vozNavegador} onChange={(e) => mudar({ vozNavegador: e.target.value })}><option value="">Escolher sozinho</option>{vozes.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name}</option>)}</select>
        </Campo>
        {!simples && <Campo nome={`Velocidade: ${v.velocidade.toFixed(2).replace('.', ',')}`}><input type="range" min={0.6} max={1.8} step={0.05} value={v.velocidade} onChange={(e) => mudar({ velocidade: Number(e.target.value) })} /></Campo>}
        {!simples && <Campo nome={`Tom: ${v.tom === 0 ? 'normal' : v.tom < 0 ? 'mais grosso' : 'mais fino'}`}><input type="range" min={-6} max={6} step={0.5} value={v.tom} onChange={(e) => mudar({ tom: Number(e.target.value) })} /></Campo>}
      </>}
    </div>
  );
}
