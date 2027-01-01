import { useState, type ReactNode } from 'react';
import { FORMAS_DE_IMAGEM, type CortePronto, type EstadoDoEstudio, type Forma, type PedidoDaTela } from '../../nucleo/atelie';
import { CORTES_DE_COSTUME, lerHora, MAX_CORTES, MAX_TRECHO_S, QUADROS, type Quadro } from '../../nucleo/cortes';
import { relogio } from '../../nucleo/midia';
import { enviar, recado } from '../estado';
import { Escolha } from './Pecas';

type Como = 'melhores' | 'trecho';
/** O fim que já vem escrito quando só se sabe o começo. A pessoa ajusta. */
const UM_TRECHO_S = 45;

/** O que pedir para um vídeo comprido virar vídeos curtos. `escolha`: o que criar, a mesma dos outros. */
export function PedirCortes({ atelie, temIa, naFila, escolha, aoPedir, comeca }: { atelie: EstadoDoEstudio; temIa: boolean; naFila: boolean; escolha: ReactNode; aoPedir(): void; /** Uma parte que a pessoa achou em outro lugar. */ comeca?: { video: string; de: number } | undefined }) {
  const videos = (atelie.videos ?? []).filter((v) => !v.som), achaSozinho = temIa && atelie.escuta === true;
  const [video, setVideo] = useState(comeca?.video ?? ''), [como, setComo] = useState<Como>(achaSozinho && !comeca ? 'melhores' : 'trecho'), [quantos, setQuantos] = useState(String(CORTES_DE_COSTUME)), [assunto, setAssunto] = useState('');
  const [de, setDe] = useState(comeca ? relogio(comeca.de) : ''), [ate, setAte] = useState(comeca ? relogio(comeca.de + UM_TRECHO_S) : ''), [titulo, setTitulo] = useState(''), [forma, setForma] = useState<Forma>('em_pe'), [quadro, setQuadro] = useState<Quadro>('inteiro'), [semPausas, setSemPausas] = useState<boolean | null>(null);
  const qual = videos.some((v) => v.id === video) ? video : videos[0]?.id ?? '', a = lerHora(de), b = lerHora(ate), dura = a !== null && b !== null ? b - a : 0, tira = semPausas ?? como === 'melhores';
  const pode = qual !== '' && (como === 'trecho' ? dura > 0 && dura <= MAX_TRECHO_S : achaSozinho);
  const falta = !videos.length ? 'Não achei vídeos em Vídeos, em Downloads nem na Área de Trabalho. Se ele está em outra pasta, peça na conversa com o caminho.'
    : como === 'melhores' ? !atelie.escuta ? 'Para achar os momentos eu preciso ouvir o vídeo. Baixe a escuta em Configurações, na aba Voz, ou diga o trecho.' : !temIa ? 'Quem escolhe os momentos é a IA. Ligue uma em Configurações, ou diga o trecho.' : 'Vai para a IA em uso só o que foi dito no vídeo. O original não muda.'
    : de && a === null ? 'Escreva o começo como 3:20.' : ate && b === null ? 'Escreva o fim como 4:10.' : a !== null && b !== null && dura <= 0 ? 'O fim precisa vir depois do começo.' : dura > MAX_TRECHO_S ? `Um corte vai até ${MAX_TRECHO_S / 60} minutos.` : dura ? `Um corte de ${relogio(dura)}.${atelie.escuta ? '' : ' Sai sem legenda: a escuta ainda não foi baixada.'} O original não muda.` : 'Diga onde começa e onde termina.';
  const pedir = (): void => {
    const pedido: PedidoDaTela = { fazer: 'cortes', modelo: 'escuta', descricao: '', forma, quantas: 1, caprichar: false, cortes: { de: qual, quantos: Number(quantos), quadro, comPausas: !tira, assunto: assunto.trim(), ...(como === 'trecho' ? { trecho: { de, ate }, titulo: titulo.trim() } : {}) } };
    enviar({ tipo: 'atelie', fazer: 'criar', pedido });
    aoPedir();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (pode) pedir(); }}>
      <div className="ajustes-da-imagem">{escolha}</div>
      <div className="ajustes-da-imagem do-corte">
        <label className="qual-video">Vídeo <select value={qual} disabled={!videos.length} onChange={(e) => setVideo(e.target.value)}>{videos.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
        <Escolha nome="O que cortar" valor={como} opcoes={[['melhores', 'Os melhores momentos'], ['trecho', 'Um trecho']]} aoMudar={setComo} />
      </div>
      {como === 'melhores' ? <div className="ajustes-da-imagem do-corte">
        <label>Quantos <select value={quantos} onChange={(e) => setQuantos(e.target.value)}>{Array.from({ length: MAX_CORTES }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label>
        <input value={assunto} maxLength={500} onChange={(e) => setAssunto(e.target.value)} aria-label="O que procurar no vídeo" placeholder="O que procurar, se quiser: as partes engraçadas" />
      </div> : <div className="ajustes-da-imagem do-corte">
        <label>De <input className="hora-do-corte" value={de} maxLength={20} onChange={(e) => setDe(e.target.value)} placeholder="3:20" /></label>
        <label>Até <input className="hora-do-corte" value={ate} maxLength={20} onChange={(e) => setAte(e.target.value)} placeholder="4:10" /></label>
        <input value={titulo} maxLength={100} onChange={(e) => setTitulo(e.target.value)} aria-label="Título do corte" placeholder={achaSozinho ? 'Título. Vazio: a IA escreve' : 'Título, se quiser'} />
      </div>}
      <div className="ajustes-da-imagem do-corte">
        <Escolha nome="Formato" valor={forma} opcoes={FORMAS_DE_IMAGEM.map((f) => [f.id, f.nome] as const)} aoMudar={setForma} />
        <label>Imagem <select value={quadro} onChange={(e) => setQuadro(e.target.value as Quadro)}>{QUADROS.map(([q, nome]) => <option key={q} value={q}>{nome}</option>)}</select></label>
        {atelie.escuta && <label><input type="checkbox" checked={tira} onChange={(e) => setSemPausas(e.target.checked)} /> Tirar as pausas da fala</label>}
      </div>
      <div className="enviar-imagem"><small role="status">{falta}</small><button className="principal" disabled={!pode}>{naFila ? 'Pôr na fila' : 'Cortar'}</button></div>
    </form>
  );
}

/** O título e a descrição que foram escritos para o corte, prontos para colar na hora de publicar. */
export function TextoDoCorte({ c }: { c: CortePronto }) {
  const copiar = (): void => void navigator.clipboard.writeText([c.titulo, c.descricao].filter(Boolean).join('\n\n')).then(() => recado('Copiado', 'O título e a descrição estão na área de transferência.', 'ok'), () => recado('Não consegui copiar', 'Selecione o texto e use Ctrl+C.', 'erro'));
  return (
    <div className="texto-do-corte">
      <div><p><b>{c.titulo || 'Sem título'}</b> <small>de {relogio(c.de)} a {relogio(c.ate)}, com {Math.round(c.dura)} s</small></p>{c.descricao && <p>{c.descricao}</p>}</div>
      {c.titulo && <button type="button" onClick={copiar}>Copiar</button>}
    </div>
  );
}
