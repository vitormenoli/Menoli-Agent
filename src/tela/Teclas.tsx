import { useState, type KeyboardEvent } from 'react';
import { lerTeclas, nomeDasTeclas, TECLAS, teclasDoEvento, type ConfigTeclas } from '../../nucleo/teclas';
import { configurar, useEstado } from '../estado';
import { listaDoTeclado } from '../../nucleo/teclado';
import { Campo, Chave, Janela } from './Pecas';

export const MAC = /Mac/.test(navigator.platform);

function Teclas({ qual, nome, dica }: { qual: keyof ConfigTeclas; nome: string; dica: string }) {
  const valor = useEstado((s) => s.retrato!.config.teclas[qual]);
  const outra = useEstado((s) => s.retrato!.config.teclas[qual === 'barra' ? 'falar' : 'barra']);
  const vale = useEstado((s) => s.retrato!.teclas?.[qual] === true);
  const [pegando, setPegando] = useState(false);
  const [erro, setErro] = useState('');
  const mudar = (v: string) => { setErro(''); configurar({ teclas: { [qual]: v } }); };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') return e.currentTarget.blur();
    if (e.key === 'Backspace' || e.key === 'Delete') return mudar('');
    const t = teclasDoEvento(e.nativeEvent);
    if (!t || e.repeat) return;
    const r = lerTeclas(t);
    if ('erro' in r) return setErro(r.erro);
    if (r.teclas === outra) return setErro('Essas teclas já são do outro atalho.');
    mudar(r.teclas);
    e.currentTarget.blur();
  };
  const aviso = erro || (valor && !vale && !pegando ? 'Outro programa já usa estas teclas, então aqui elas não funcionam. Escolha outras.' : '');
  return (
    <Campo nome={nome} dica={dica}>
      <input readOnly value={pegando ? 'Aperte as teclas' : valor ? nomeDasTeclas(valor, MAC) : 'Desligado'} onFocus={() => { setErro(''); setPegando(true); }} onBlur={() => setPegando(false)} onKeyDown={tecla} />
      {aviso && <small className="ruim" role="alert">{aviso}</small>}
      {valor !== TECLAS[qual] && <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => mudar(TECLAS[qual])}>Voltar para {nomeDasTeclas(TECLAS[qual], MAC)}</button>}
    </Campo>
  );
}

export function JanelaDoTeclado() {
  const config = useEstado((s) => s.retrato!.config);
  const valem = useEstado((s) => s.retrato!.teclas);
  return (
    <Janela titulo="Atalhos do teclado" estreita curta>
      <div className="rolar teclado">
        {listaDoTeclado({ mac: MAC, nome: config.nome, letra: window.menoliApp?.letra !== undefined, config: config.teclas, valem }).map((g) => (
          <section key={g.nome}>
            <h3>{g.nome}</h3>
            <dl>{g.linhas.map((l) => <div key={l.teclas + l.faz}><dt>{l.teclas.split(/\+(?=.)/).map((t) => <kbd key={t}>{t.trim()}</kbd>)}</dt><dd>{l.faz}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Janela>
  );
}

/** Só no aplicativo do computador. */
export function AtalhosDoTeclado() {
  const tem = useEstado((s) => s.retrato!.teclas !== null);
  const notificacoes = useEstado((s) => s.retrato!.config.notificacoes);
  if (!tem) return null;
  return <>
    <Teclas qual="barra" nome="Atalho da barra rápida" dica="Abre um campo para me pedir algo por cima de qualquer programa. Clique aqui e aperte as teclas. Para desligar, aperte Backspace." />
    <Teclas qual="falar" nome="Atalho para falar" dica="Abre o microfone com qualquer programa na frente." />
    <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => useEstado.setState({ janela: 'teclado' })}>Ver todos os atalhos do teclado</button>
    <Chave nome="Notificações" dica="Com a minha janela fora da frente, aviso quando termino algo demorado, preciso do seu sim ou chega um lembrete. Gravando ou transmitindo, o aviso não mostra o que diz." ligada={notificacoes} aoMudar={(sim) => configurar({ notificacoes: sim })} />
  </>;
}
