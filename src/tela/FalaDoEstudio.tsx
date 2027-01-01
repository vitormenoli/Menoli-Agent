import { useState, type ReactNode } from 'react';
import type { EstadoDoEstudio, PedidoDaTela, TrabalhoDoEstudio } from '../../nucleo/atelie';
import { descricaoInteira, IDIOMAS, type FazerComAFala } from '../../nucleo/falado';
import { relogio } from '../../nucleo/midia';
import { enviar, recado, useEstado } from '../estado';
import { ParaFazer } from './ParaFazer';
import { Escolha } from './Pecas';

const FAZ: ReadonlyArray<readonly [FazerComAFala, string]> = [['publicar', 'Tudo para publicar'], ['notas', 'Notas: resumo, tarefas e transcrição'], ['legenda', 'Só a legenda'], ['achar', 'Achar em que parte falei de algo']];
const DUAS = 'en,es';

/** O que tirar da fala de um vídeo ou de uma gravação. `escolha`: o que criar, a mesma dos outros. */
export function PedirFala({ atelie, temIa, naFila, escolha, aoPedir }: { atelie: EstadoDoEstudio; temIa: boolean; naFila: boolean; escolha: ReactNode; aoPedir(): void }) {
  const videos = atelie.videos ?? [], [video, setVideo] = useState(''), [escolhido, setFazer] = useState<FazerComAFala | null>(null), [idiomas, setIdiomas] = useState(''), [procura, setProcura] = useState('');
  const qual = videos.some((v) => v.id === video) ? video : videos[0]?.id ?? '', som = videos.find((v) => v.id === qual)?.som === true, fazer = escolhido ?? (som ? 'notas' : 'publicar'), acha = fazer === 'achar', traduz = fazer === 'publicar' || fazer === 'legenda', oQue = som ? 'áudio' : 'vídeo', pode = qual !== '' && atelie.escuta === true && (!acha || procura.trim() !== ''), ouvidos = atelie.ouvidos ?? 0;
  const falta = !videos.length ? 'Não achei vídeos nem áudios em Vídeos, em Downloads, em Documentos nem na Área de Trabalho. Se ele está em outra pasta, peça na conversa com o caminho.'
    : !atelie.escuta ? 'Eu preciso ouvir o arquivo. Baixe a escuta em Configurações, na aba Voz.'
    : fazer === 'publicar' && !temIa ? 'Sem uma IA ligada sai só a legenda. Os títulos, a descrição e os capítulos quem escreve é ela.'
    : fazer === 'notas' ? (temIa ? `Sai um documento do Word. Vai para a IA em uso só o que foi dito no ${oQue}.` : 'Sem uma IA ligada sai só a transcrição. O resumo, os pontos e as tarefas quem escreve é ela.')
    : acha ? 'Procuro pelas palavras e, com uma IA ligada, também pelo assunto.'
    : temIa && (fazer === 'publicar' || idiomas) ? `Vai para a IA em uso só o que foi dito no ${oQue}. O original não muda.` : 'A legenda é feita aqui, sem nada sair do PC. O original não muda.';
  const pedir = (): void => {
    const pedido: PedidoDaTela = { fazer: 'fala', modelo: 'escuta', descricao: '', forma: 'deitada', quantas: 1, caprichar: false, fala: { de: qual, fazer, idiomas: !traduz || !temIa ? [] : idiomas.split(',').filter(Boolean), procura: procura.trim() } };
    enviar({ tipo: 'atelie', fazer: 'criar', pedido });
    aoPedir();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (pode) pedir(); }}>
      <div className="ajustes-da-imagem">{escolha}</div>
      <div className="ajustes-da-imagem do-corte">
        <label className="qual-video">{som ? 'Áudio' : 'Vídeo'} <select value={qual} disabled={!videos.length} onChange={(e) => setVideo(e.target.value)}>{videos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
        <Escolha nome="O que fazer" valor={fazer} opcoes={FAZ} aoMudar={setFazer} />
      </div>
      {acha ? <div className="ajustes-da-imagem do-corte"><input value={procura} maxLength={300} onChange={(e) => setProcura(e.target.value)} aria-label="O que procurar na fala" placeholder="O que procurar: preço do servidor" /></div>
        : traduz && temIa && <div className="ajustes-da-imagem do-corte"><label>Legenda também em <select value={idiomas} onChange={(e) => setIdiomas(e.target.value)}><option value="">Nenhuma outra língua</option><option value={DUAS}>inglês e espanhol</option>{IDIOMAS.filter(([id]) => id !== 'pt').map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}<option value="pt">português</option></select></label></div>}
      <div className="enviar-imagem">
        <small><span role="status">{falta}</span>{ouvidos > 0 && <> Guardei o que ouvi em {ouvidos === 1 ? '1 arquivo' : `${ouvidos} arquivos`}, para não ouvir de novo. <button type="button" className="link" onClick={() => enviar({ tipo: 'atelie', fazer: 'esquecer' })}>Esquecer</button></>}</small>
        <button className="principal" disabled={!pode}>{naFila ? 'Pôr na fila' : acha ? 'Procurar' : fazer === 'legenda' ? 'Fazer a legenda' : fazer === 'notas' ? (temIa ? 'Fazer as notas' : 'Transcrever') : 'Preparar'}</button>
      </div>
    </form>
  );
}

const copiar = (oQue: string, texto: string): void => void navigator.clipboard.writeText(texto).then(() => recado('Copiado', `${oQue} na área de transferência.`, 'ok'), () => recado('Não consegui copiar', 'Selecione o texto e use Ctrl+C.', 'erro'));
function Texto({ nome, copia, valor, children }: { nome: string; copia: string; valor: string; children: ReactNode }) {
  return <section aria-label={nome}><h3>{nome}</h3><button type="button" aria-label={`Copiar: ${nome}`} onClick={() => copiar(copia, valor)}>Copiar</button>{children}</section>;
}

function Lista({ nome, itens }: { nome: string; itens: readonly string[] }) {
  return itens.length > 0 && <section aria-label={nome}><h3>{nome}</h3><ul>{itens.map((i) => <li key={i}><p>{i}</p></li>)}</ul></section>;
}

/** O que ficou pronto, para copiar e colar na página do vídeo. `aoCortar`: um corte que começa na parte achada. */
export function FalaPronta({ t, aoCortar }: { t: TrabalhoDoEstudio; aoCortar(video: string, de: number): void }) {
  const nuvem = useEstado((s) => s.retrato!.nuvem === true), f = t.fala!, x = f.textos, n = f.notas, achadas = f.achadas ?? [];
  return (
    <div className="fala-pronta" tabIndex={0} role="region" aria-label={`O que saiu de ${f.nome}`}>
      <h2>{f.fazer === 'achar' ? (achadas.length ? `"${f.procura}" em ${f.nome}` : `Não ouvi falarem de "${f.procura}" em ${f.nome}`) : f.nome}</h2>
      {achadas.length > 0 && <ul className="partes-achadas">{achadas.map((a) => <li key={a.de}><b>{relogio(a.de)}</b><p>{a.texto}</p>{f.video && <button type="button" onClick={() => aoCortar(f.video!, a.de)}>Cortar daqui</button>}</li>)}</ul>}
      {x && <>
        {x.titulos.length > 0 && <section aria-label="Títulos"><h3>Títulos</h3><ul>{x.titulos.map((titulo) => <li key={titulo}><p>{titulo}</p><button type="button" aria-label={`Copiar: ${titulo}`} onClick={() => copiar('O título está', titulo)}>Copiar</button></li>)}</ul></section>}
        {descricaoInteira(x) && <Texto nome={x.capitulos.length ? 'Descrição, com os capítulos' : 'Descrição'} copia="A descrição está" valor={descricaoInteira(x)}><p className="corrido">{descricaoInteira(x)}</p></Texto>}
        {x.marcadores.length > 0 && <Texto nome="Marcadores" copia="Os marcadores estão" valor={x.marcadores.join(', ')}><p>{x.marcadores.join(', ')}</p></Texto>}
        {x.comentario && <Texto nome="Primeiro comentário" copia="O comentário está" valor={x.comentario}><p>{x.comentario}</p></Texto>}
      </>}
      {n && <>
        {n.resumo && <Texto nome="Resumo" copia="O resumo está" valor={n.resumo}><p>{n.resumo}</p></Texto>}
        {n.tarefas.length > 0 && <section className="para-fazer" aria-label="Ficou para fazer"><h3>Ficou para fazer</h3><ul>{n.tarefas.map((tarefa, i) => <ParaFazer key={i} t={tarefa} fim={f.quando ?? 0} />)}</ul></section>}
        <Lista nome="Decisões" itens={n.decisoes} />
        {n.pontos.length > 0 && <section aria-label="Pontos principais"><h3>Pontos principais</h3><ul className="partes-achadas">{n.pontos.map((p, i) => <li key={i}><b>{relogio(p.de)}</b><p>{p.texto}</p></li>)}</ul></section>}
        <Lista nome="Ficou sem resposta" itens={n.duvidas} />
      </>}
      {f.dito && <Texto nome="O que foi dito" copia="A transcrição está" valor={f.dito}><p className="corrido">{f.dito}</p></Texto>}
      {f.arquivos.length > 0 && <section aria-label="Arquivos"><h3>Arquivos, na pasta Menoli, dentro de {f.pasta ?? 'Vídeos'}</h3><ul>{f.arquivos.map((a) => <li key={a.id}><p>{a.nome}</p>{nuvem ? <a href={`/estudio/${a.id}`} download={a.nome}>Baixar</a> : <button type="button" aria-label={`Abrir a pasta de ${a.nome}`} onClick={() => enviar({ tipo: 'atelie', fazer: 'pasta', id: a.id })}>Abrir a pasta</button>}</li>)}</ul></section>}
      {t.agora && <p className="ressalva">{t.agora}</p>}
    </div>
  );
}
