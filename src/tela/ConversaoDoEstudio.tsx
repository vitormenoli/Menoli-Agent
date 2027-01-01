import { useState, type ReactNode } from 'react';
import type { EstadoDoEstudio, PedidoDaTela, TrabalhoDoEstudio } from '../../nucleo/atelie';
import { ALTURAS, FORMATOS, lerTamanho, LIMITES, MAX_GIF_S, pastaDe, soSom, tamanhoDito, type FormatoDeMidia } from '../../nucleo/conversao';
import { relogio } from '../../nucleo/midia';
import { enviar, useEstado } from '../estado';

const NOMES: Readonly<Record<FormatoDeMidia, string>> = { mp4: 'Vídeo MP4, que abre em tudo', gif: 'GIF', mp3: 'Só o som, em MP3', m4a: 'Só o som, em M4A', wav: 'Só o som, em WAV', ogg: 'Só o som, em OGG' };
/** O que dá para pedir, além de escrever um número. */
const TAMANHOS: ReadonlyArray<readonly [string, string]> = [['', 'O que der'], ['menor', 'Menor, perto da metade'], ...LIMITES.map(([, nome, mb]) => [`${mb} MB`, `Cabe no ${nome} (${mb} MB)`] as const), ['outro', 'Outro tamanho']];

/** Um vídeo ou áudio da pessoa em outro formato ou tamanho. `escolha`: o que criar, a mesma dos outros. */
export function PedirConversao({ atelie, naFila, escolha, aoPedir }: { atelie: EstadoDoEstudio; naFila: boolean; escolha: ReactNode; aoPedir(): void }) {
  const videos = atelie.videos ?? [], [video, setVideo] = useState(''), [quer, setQuer] = useState<FormatoDeMidia>('mp4'), [tamanho, setTamanho] = useState(''), [mb, setMb] = useState('25'), [altura, setAltura] = useState(0), [semSom, setSemSom] = useState(false), [so, setSo] = useState(false), [de, setDe] = useState(''), [ate, setAte] = useState('');
  const qual = videos.find((v) => v.id === video) ?? videos[0], som = qual?.som === true, para = som && !soSom(quer) ? 'mp3' : quer, dosDois = para === 'mp4' || para === 'gif', limite = para === 'wav' ? '' : tamanho;
  const pode = qual !== undefined && (!so || de.trim() !== '' || ate.trim() !== '') && (limite !== 'outro' || lerTamanho(mb) !== null);
  const falta = !qual ? 'Não achei vídeos nem áudios em Vídeos, em Downloads, em Documentos nem na Área de Trabalho. Se ele está em outra pasta, peça na conversa com o caminho.'
    : para === 'gif' && !so ? `Um GIF vai até ${MAX_GIF_S} segundos: marque só um trecho, se o vídeo é maior.`
    : limite && limite !== 'menor' ? 'Se não couber, eu diminuo a imagem e a qualidade só o necessário. Tudo é feito aqui, e o original não muda.'
    : 'Tudo é feito aqui, sem nada sair do PC. O original não muda.';
  const pedir = (): void => {
    const pedido: PedidoDaTela = { fazer: 'converter', modelo: 'conversor', descricao: '', forma: 'deitada', quantas: 1, caprichar: false, conversao: { de: qual!.id, para, tamanho: limite === 'outro' ? `${lerTamanho(mb)} MB` : limite, semSom: para === 'mp4' && semSom, ...(dosDois && altura ? { altura } : {}), ...(so ? { trecho: { de: de.trim(), ate: ate.trim() } } : {}) } };
    enviar({ tipo: 'atelie', fazer: 'criar', pedido });
    aoPedir();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (pode) pedir(); }}>
      <div className="ajustes-da-imagem">{escolha}</div>
      <div className="ajustes-da-imagem do-corte">
        <label className="qual-video">{som ? 'Áudio' : 'Vídeo'} <select value={qual?.id ?? ''} disabled={!qual} onChange={(e) => setVideo(e.target.value)}>{videos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
        <label>Vira <select value={para} onChange={(e) => setQuer(e.target.value as FormatoDeMidia)}>{FORMATOS.filter((f) => !som || soSom(f)).map((f) => <option key={f} value={f}>{som ? f.toUpperCase() : NOMES[f]}</option>)}</select></label>
        {para !== 'wav' && <label>Tamanho <select value={tamanho} onChange={(e) => setTamanho(e.target.value)}>{TAMANHOS.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}</select></label>}
        {limite === 'outro' && <label>Até <input className="em-mb" value={mb} inputMode="decimal" maxLength={7} onChange={(e) => setMb(e.target.value)} aria-label="Tamanho em MB" /> MB</label>}
        {dosDois && <label>Imagem <select value={altura} onChange={(e) => setAltura(Number(e.target.value))}><option value={0}>{para === 'gif' ? 'Pequena' : 'Como está'}</option>{ALTURAS.map((a) => <option key={a} value={a}>{a}p</option>)}</select></label>}
      </div>
      <div className="ajustes-da-imagem do-corte">
        {para === 'mp4' && <label><input type="checkbox" checked={semSom} onChange={(e) => setSemSom(e.target.checked)} /> Sem som</label>}
        <label><input type="checkbox" checked={so} onChange={(e) => setSo(e.target.checked)} /> Só um trecho</label>
        {so && <><label>De <input className="em-mb" value={de} maxLength={20} placeholder="0:00" onChange={(e) => setDe(e.target.value)} aria-label="Começo do trecho" /></label><label>até <input className="em-mb" value={ate} maxLength={20} placeholder="o fim" onChange={(e) => setAte(e.target.value)} aria-label="Fim do trecho" /></label></>}
      </div>
      <div className="enviar-imagem">
        <small role="status">{falta}</small>
        <button className="principal" disabled={!pode}>{naFila ? 'Pôr na fila' : 'Converter'}</button>
      </div>
    </form>
  );
}

/** O arquivo novo, com o antes e o depois. */
export function ConversaoPronta({ t }: { t: TrabalhoDoEstudio }) {
  const nuvem = useEstado((s) => s.retrato!.nuvem === true), c = t.convertido!, id = t.imagens[0]?.id ?? '', onde = `/estudio/${id}`, menos = c.antes > c.depois ? Math.round((1 - c.depois / c.antes) * 100) : 0;
  return (
    <div className="convertido" role="region" aria-label={c.nome}>
      {c.para === 'gif' ? <img src={onde} alt={c.nome} /> : soSom(c.para) ? <audio src={onde} controls aria-label={c.nome} /> : <video src={onde} controls playsInline aria-label={c.nome} />}
      <h2>{c.nome}</h2>
      <p>{tamanhoDito(c.depois)}{menos > 0 && `, ${menos}% menor`}. O original tem {tamanhoDito(c.antes)}.{c.largura > 0 && ` ${c.largura}x${c.altura},`} {relogio(c.dura)}.</p>
      {c.nota && <p className="ressalva">{c.nota}</p>}
      <p className="junto">{nuvem ? <a href={onde} download={c.nome}>Baixar</a> : <><button type="button" onClick={() => enviar({ tipo: 'atelie', fazer: 'abrir', id })}>Abrir</button><button type="button" onClick={() => enviar({ tipo: 'atelie', fazer: 'pasta', id })}>Abrir a pasta</button></>}<small>Na pasta Menoli, dentro de {pastaDe(c.para)}</small></p>
    </div>
  );
}
