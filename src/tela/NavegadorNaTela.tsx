import { useEffect, useRef, useState } from 'react';
import { partesDoEndereco, type Mexida, type NavegadorAoVivo } from '../../nucleo/navegador';
import { enviar, useEstado } from '../estado';
import { definirQuadro } from '../quadros';
import { Icone } from './Icones';

const mexer = (o: Mexida): void => enviar({ tipo: 'navegador', fazer: 'mexer', o });
const BOTAO = ['left', 'middle', 'right'] as const;
/** O que o campo escondido entrega sozinho: acentos, teclado do celular, colar. */
const PELO_CAMPO = new Set(['Dead', 'Process', 'Unidentified', 'Compose']);

/** Pede as imagens enquanto esta parte está à vista, e desenha cada uma. */
function useImagem(tela: React.RefObject<HTMLCanvasElement | null>, pagina: string): boolean {
  const ligado = useEstado((s) => s.ligado === 'sim');
  const [tem, setTem] = useState(false);
  useEffect(() => { setTem(false); }, [pagina]);
  useEffect(() => {
    if (!ligado) return;
    let vale = true;
    definirQuadro((dados) => {
      void createImageBitmap(new Blob([Uint8Array.from(atob(dados), (x) => x.charCodeAt(0))], { type: 'image/jpeg' })).then((b) => {
        const c = tela.current;
        if (vale && c) {
          if (c.width !== b.width || c.height !== b.height) { c.width = b.width; c.height = b.height; }
          c.getContext('2d')!.drawImage(b, 0, 0);
          setTem(true);
        }
        b.close();
      }).catch(() => undefined).finally(() => { if (vale) enviar({ tipo: 'navegador', fazer: 'recebi' }); });
    });
    const olhar = () => enviar({ tipo: 'navegador', fazer: document.hidden ? 'nao_ver' : 'ver' });
    olhar();
    document.addEventListener('visibilitychange', olhar);
    return () => { vale = false; definirQuadro(null); document.removeEventListener('visibilitychange', olhar); enviar({ tipo: 'navegador', fazer: 'nao_ver' }); };
  }, [ligado]);
  return tem;
}

/** A página é uma imagem, e um campo invisível recebe o teclado: é o que faz os acentos e o teclado do celular funcionarem. */
function Pagina({ livre, chave }: { livre: boolean; chave: string }) {
  const tela = useRef<HTMLCanvasElement>(null), campo = useRef<HTMLTextAreaElement>(null);
  const tem = useImagem(tela, chave);
  const ultimo = useRef(0), acento = useRef(false);
  const onde = (e: { clientX: number; clientY: number }) => {
    const r = tela.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  useEffect(() => {
    const c = tela.current!;
    // O React ouve a roda sem poder segurar a rolagem do painel.
    const roda = (e: WheelEvent) => { if (!livre) return; e.preventDefault(); const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 600 : 1; mexer({ q: 'roda', ...onde(e), dx: e.deltaX * k, dy: e.deltaY * k }); };
    c.addEventListener('wheel', roda, { passive: false });
    return () => c.removeEventListener('wheel', roda);
  }, [livre]);
  // Soltar o botão fora da imagem também vale: senão a página continuaria arrastando.
  const apertado = useRef<Extract<Mexida, { q: 'rato' }>['b'] | null>(null);
  useEffect(() => {
    const solta = (e: MouseEvent) => { const b = apertado.current; if (!b || !tela.current) return; apertado.current = null; mexer({ q: 'rato', t: 'sobe', ...onde(e), b, n: Math.max(1, e.detail) }); };
    window.addEventListener('mouseup', solta);
    return () => window.removeEventListener('mouseup', solta);
  }, []);
  const tecla = (e: React.KeyboardEvent, t: 'desce' | 'sobe') => {
    e.stopPropagation();
    if (!livre) return;
    const altGr = e.getModifierState('AltGraph');
    const mod = altGr ? 0 : (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
    const atalho = (mod & 6) !== 0;
    if (e.nativeEvent.isComposing || PELO_CAMPO.has(e.key)) { if (e.key === 'Dead' && t === 'desce') acento.current = true; return; }
    if (acento.current && e.key.length === 1 && !atalho) { if (t === 'sobe') acento.current = false; return; }
    // Colar: o texto chega pelo campo, e o que está copiado aqui pode não ser o mesmo de lá.
    if (atalho && e.key.toLowerCase() === 'v') return;
    e.preventDefault();
    mexer({ q: 'tecla', t, tecla: e.key, codigo: e.code, n: e.keyCode, mod, texto: atalho ? '' : e.key === 'Enter' ? '\r' : e.key.length === 1 ? e.key : '' });
  };
  const escreveu = () => {
    const c = campo.current!;
    if (!c.value) return;
    if (livre) mexer({ q: 'texto', texto: c.value });
    c.value = '';
  };
  return (
    <div className={`pagina-ao-vivo${livre ? ' livre' : ''}${tem ? '' : ' sem-imagem'}`}>
      <canvas ref={tela} role="img" aria-label={livre ? 'A página. Clique para usar' : 'A página que eu estou usando'}
        onMouseDown={(e) => { if (!livre) return; e.preventDefault(); campo.current?.focus({ preventScroll: true }); const b = BOTAO[e.button]; if (b) { apertado.current = b; mexer({ q: 'rato', t: 'desce', ...onde(e), b, n: Math.max(1, e.detail) }); } }}
        onMouseMove={(e) => { if (!livre || Date.now() - ultimo.current < 33) return; ultimo.current = Date.now(); mexer({ q: 'rato', t: 'anda', ...onde(e), b: 'none', n: 0 }); }}
        onContextMenu={(e) => e.preventDefault()} />
      <textarea ref={campo} className="teclado-escondido" aria-label="Teclado da página" autoCapitalize="off" autoCorrect="off" spellCheck={false} tabIndex={livre ? 0 : -1}
        onKeyDown={(e) => tecla(e, 'desce')} onKeyUp={(e) => tecla(e, 'sobe')} onInput={(e) => { if (!(e.nativeEvent as InputEvent).isComposing) escreveu(); }} onCompositionEnd={() => { acento.current = false; setTimeout(escreveu, 0); }} />
      {!tem && <p>Esperando a imagem da página</p>}
    </div>
  );
}

/** A página parou em uma pergunta, ou a pessoa abriu uma lista. Aqui no lugar da que só apareceria na outra janela. */
function Caixa({ c }: { c: NonNullable<NavegadorAoVivo['caixa']> }) {
  const [texto, setTexto] = useState('');
  const responder = (sim: boolean, t = '') => mexer({ q: 'caixa', sim, texto: t });
  if (c.tipo === 'lista') return (
    <div className="caixa-da-pagina" role="dialog" aria-label="Escolha na lista">
      <ul>{c.opcoes!.map((o, i) => <li key={i}><button onClick={() => responder(true, o)}>{o || '(vazio)'}</button></li>)}</ul>
      <footer><button onClick={() => responder(false)}>Fechar</button></footer>
    </div>
  );
  return (
    <form className="caixa-da-pagina" role="alertdialog" aria-label="A página pergunta" onSubmit={(e) => { e.preventDefault(); responder(true, texto); }}>
      <p>{c.texto}</p>
      {c.tipo === 'texto' && <input autoFocus aria-label="Resposta" value={texto} onChange={(e) => setTexto(e.target.value)} />}
      <footer>{c.tipo !== 'aviso' && <button type="button" onClick={() => responder(false)}>Cancelar</button>}<button className="principal" autoFocus={c.tipo !== 'texto'}>OK</button></footer>
    </form>
  );
}

function Endereco({ e, livre }: { e: NavegadorAoVivo; livre: boolean }) {
  const [texto, setTexto] = useState<string | null>(null);
  const p = partesDoEndereco(e.endereco), mostra = p.site ? `${p.site}${p.depois}` : '';
  return (
    <form className="endereco-ao-vivo" onSubmit={(ev) => { ev.preventDefault(); if (texto?.trim()) mexer({ q: 'ir', para: texto.trim() }); setTexto(null); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <button type="button" aria-label="Voltar" title="Voltar" disabled={!livre || !e.voltar} onClick={() => mexer({ q: 'voltar' })}><Icone n="esquerda" /></button>
      <button type="button" aria-label="Recarregar" title="Recarregar" disabled={!livre || !e.endereco} onClick={() => mexer({ q: 'recarregar' })}><Icone n="voltar" /></button>
      <input value={texto ?? mostra} readOnly={!livre} placeholder="Endereço ou pesquisa" aria-label="Endereço ou pesquisa" spellCheck={false} autoComplete="off"
        onFocus={(ev) => { if (!livre) return; const c = ev.target; setTexto(mostra); c.select(); requestAnimationFrame(() => { if (c.value === mostra) c.select(); }); }} onChange={(ev) => setTexto(ev.target.value)} onBlur={() => setTexto(null)}
        onKeyDown={(ev) => { ev.stopPropagation(); if (ev.key === 'Escape') { setTexto(null); ev.currentTarget.blur(); } }} />
    </form>
  );
}

/** O navegador do Menoli, ao vivo. Com ele trabalhando, a pessoa vê; quando ela assume, mexe daqui mesmo. */
export function NavegadorNaTela() {
  const e = useEstado((s) => s.navegadorAoVivo);
  const resumo = useEstado((s) => s.retrato?.navegador);
  const nome = useEstado((s) => s.retrato?.config.nome ?? 'Menoli');
  // Enquanto nada chegou, a imagem ainda precisa ser pedida: é a página que pede.
  const usando = resumo?.usando === true, sua = usando && (resumo.assumido || resumo.vez !== ''), livre = !usando || sua;
  const fechado = e !== null && !e.aberto;
  const vazia = e !== null && e.aberto && (e.endereco === '' || e.erro !== '');
  return (
    <div className="navegador-ao-vivo">
      {usando && (
        <div className={`quem-usa${sua ? ' sua' : ''}`} role="status">
          <i aria-hidden="true" />
          <span>{resumo.assumido ? <><b>Você está no controle</b>{nome} parou e não está olhando.</> : resumo.vez ? <><b>Sua vez</b>{resumo.vez}</> : <><b>{nome} está usando</b>Você pode assumir quando quiser.</>}</span>
          {sua ? <button className="principal" onClick={() => enviar({ tipo: 'navegador', fazer: 'devolver' })}>{resumo.assumido ? 'Devolver' : 'Já fiz'}</button>
            : <button className="principal" onClick={() => enviar({ tipo: 'navegador', fazer: 'assumir' })}>Assumir</button>}
        </div>
      )}
      {e?.aberto && (
        <>
          {e.abas.length > 1 && <div className="abas-ao-vivo" role="tablist" aria-label="Abas">{e.abas.map((a) => <button key={a.id} role="tab" aria-selected={a.id === e.ativa} disabled={!livre} title={a.titulo} onClick={() => mexer({ q: 'aba', id: a.id })}>{a.titulo}</button>)}</div>}
          <Endereco e={e} livre={livre} />
        </>
      )}
      <div className="palco-da-pagina">
        {fechado ? <div className="nada-no-quadro"><p>O meu navegador está fechado.</p><p>Ele abre sozinho quando eu preciso entrar em um site. Você também pode abrir para entrar nas suas contas.</p><button className="principal" onClick={() => enviar({ tipo: 'navegador', fazer: 'janela' })}>Abrir o navegador</button></div>
          : vazia ? <div className="nada-no-quadro"><p>{e.erro || 'Nenhuma página aberta.'}</p>{!e.erro && <p>{usando && !sua ? `${nome} ainda não entrou em nenhum site.` : 'Escreva um endereço ou uma pesquisa aí em cima.'}</p>}</div> : null}
        <div hidden={fechado || vazia}><Pagina livre={livre} chave={`${e?.ativa ?? 0}`} /></div>
        {e?.caixa && livre && <Caixa key={`${e.caixa.tipo}${e.caixa.texto}`} c={e.caixa} />}
      </div>
    </div>
  );
}
