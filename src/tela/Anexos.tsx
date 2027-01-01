import { useEffect, useRef, useState } from 'react';
import { contar, MAX_ANEXO, MAX_ANEXOS, MAX_ESCRITO, MAX_IMAGENS, nomeDoAnexo, trechoCitado } from '../../nucleo/anexos';
import { asPaginas, type PaginasVistas } from '../../nucleo/mexerPdf';
import { contarVisto, IMAGENS, MAX_FOLHAS, relogio, SONS, VIDEOS } from '../../nucleo/midia';
import { useEstado, type Enviado } from '../estado';
import { guardarNoServidor } from '../entregas';
import { ErroMidia, prepararImagem } from '../imagem';
import { assistir, NO_CELULAR } from '../midia';
import { Icone } from './Icones';
import { trazerExtrato } from './MeusPaineis';
import { Janela } from './Pecas';

/** O que foi colado e ainda não foi mandado. */
export function Anexos({ lista, escrito, aoTirar, aoVirarTexto }: { lista: string[]; escrito: number; aoTirar: (i: number) => void; aoVirarTexto: (i: number) => void }) {
  const [aberto, setAberto] = useState<string | null>(null);
  return (
    <>
      <ul className="anexos" aria-label="Textos que vão junto">
        {lista.map((texto, i) => (
          <li key={i}>
            <button className="ver" title="Ver o texto" onClick={() => setAberto(texto)}><b>{(trechoCitado(texto) ?? texto).trim().slice(0, 60)}</b><small>{trechoCitado(texto) === null ? nomeDoAnexo(texto) : 'Trecho desta conversa'}</small></button>
            {trechoCitado(texto) === null && escrito + texto.length <= MAX_ESCRITO && <button className="link" onClick={() => aoVirarTexto(i)}>Colar como texto</button>}
            <button className="tirar" aria-label={`Tirar o anexo ${i + 1}`} title="Tirar" onClick={() => aoTirar(i)}><Icone n="fechar" /></button>
          </li>
        ))}
      </ul>
      {aberto !== null && <Janela titulo={trechoCitado(aberto) === null ? nomeDoAnexo(aberto) : 'Trecho desta conversa'} aoFechar={() => setAberto(null)}><pre className="rolar texto-colado" tabIndex={0}>{trechoCitado(aberto) ?? aberto}</pre></Janela>}
    </>
  );
}

/** Um arquivo na barra. Sem `pronto`, ainda está sendo visto; com `erro`, não deu. */
export interface NaBarra { id: string; nome: string; especie: 'imagem' | 'video' | 'som' | 'documento' | 'outro'; passo: string; erro?: string; detalhe?: string; pronto?: Enviado; /** Na nuvem, ele vai inteiro para o servidor, e fica neste lugar. */ sobe?: true; onde?: string; corte: AbortController }

/** O que a página não lê, o servidor guarda, e ele abre de lá. */
const MAX_NO_SERVIDOR = 500 * 1024 ** 2;
export const ACEITA = 'image/*,video/*,audio/*,.mkv,.txt,.md,.csv,.json,.log,.srt,.pdf,.docx,.xlsx,.pptx,.ofx';
const MAX_DOCUMENTO = 40_000_000;
/** O nome que o navegador dá ao que foi copiado de uma tela. Não é um arquivo da pessoa. */
const COLADA = /^(?:image\.png)?$/;
const TEXTO = /\.(?:txt|md|csv|json|log|srt|vtt|ya?ml|xml|html|css|jsx?|tsx?|py|java|cs|go|rs|php|sql)$/i;

function especieDe(f: File): NaBarra['especie'] | 'texto' | null {
  const fim = /\.[^.]+$/.exec(f.name)?.[0].toLowerCase() ?? '';
  if (f.type.startsWith('image/') || IMAGENS.includes(fim)) return 'imagem';
  if (TEXTO.test(f.name)) return 'texto';
  if (/^\.(?:pdf|(?:doc|xls|ppt)[xm])$/.test(fim)) return 'documento';
  if (f.type.startsWith('video/') || VIDEOS.includes(fim)) return 'video';
  if (f.type.startsWith('audio/') || SONS.includes(fim)) return 'som';
  return f.type.startsWith('text/') ? 'texto' : null;
}

/** Quantas imagens ele leva no pedido. Um PDF digitalizado só se descobre depois de aberto. */
const ocupa = (x: NaBarra): number => (x.especie === 'imagem' ? 1 : x.especie === 'video' ? MAX_FOLHAS : x.especie === 'documento' ? x.pronto?.imagens.length ?? 0 : 0);

/** Os arquivos que a pessoa colou, soltou na janela ou escolheu, vistos aqui mesmo antes de mandar. */
export function useArquivos(token: string, textosColados: number, aoTexto: (t: string) => void, aoErro: (t: string) => void) {
  const [lista, setLista] = useState<NaBarra[]>([]);
  const agora = useRef(lista);
  useEffect(() => { agora.current = lista; }, [lista]);
  const mudar = (id: string, m: Partial<NaBarra>) => setLista((l) => l.map((x) => (x.id === id ? { ...x, ...m } : x)));

  const nuvem = useEstado((s) => s.retrato?.nuvem === true);

  /** Na nuvem o arquivo também vai inteiro, para ele poder mexer no de verdade. */
  const ver = async (f: File, item: NaBarra) => {
    const sobe = nuvem && !COLADA.test(f.name);
    if (sobe && f.size > MAX_NO_SERVIDOR) throw new ErroMidia('Esse arquivo é grande demais para mandar. O limite é 500 MB.');
    const onde = sobe ? guardarNoServidor(f, item.corte.signal, (p) => mudar(item.id, { passo: p < 1 ? `Mandando, ${Math.round(p * 100)}%` : 'Guardando' })).catch((e: Error) => { throw new ErroMidia(e.message); }) : null;
    onde?.catch(() => { /* quem espera por ele logo abaixo mostra o erro */ });
    const so = { nome: f.name, mini: '', imagens: [] };
    if (item.especie === 'outro') {
      const texto = TEXTO.test(f.name) && f.size < MAX_ANEXO - 2000 ? await f.text() : '';
      mudar(item.id, { pronto: texto.trim() ? { ...so, texto: `Arquivo "${f.name}":\n\n${texto}` } : so });
      // Um arquivo que esta página não consegue abrir continua servindo para ele, lá no servidor.
    } else await abrir(f, item).catch((e: unknown) => { if (!onde || item.corte.signal.aborted) throw e; mudar(item.id, { pronto: so }); });
    if (onde) { const lugar = await onde; setLista((l) => l.map((x) => (x.id === item.id ? { ...x, onde: lugar, detalhe: x.detalhe ?? 'guardado no servidor' } : x))); }
  };
  /** Quantas imagens ainda cabem neste pedido, sem contar este arquivo. */
  const cabem = (menos: string) => MAX_IMAGENS - agora.current.reduce((s, x) => s + (x.id === menos || x.erro ? 0 : ocupa(x)), 0);
  const olharPaginas = async (f: File, item: NaBarra) => {
    mudar(item.id, { passo: 'Olhando as páginas' });
    const CHEIO = 'Esse PDF é digitalizado, e não cabe mais imagem neste pedido. Mande ele depois, sozinho.', vagas = Math.min(MAX_FOLHAS, cabem(item.id));
    if (vagas < 1) throw new ErroMidia(CHEIO);
    const r = await fetch('/api/paginas', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/pdf', 'x-cabem': String(vagas) }, body: f, signal: item.corte.signal });
    const v = (await r.json()) as PaginasVistas & { erro?: string };
    if (!r.ok) throw new ErroMidia(v.erro ?? 'Não consegui abrir esse arquivo.');
    // Outro arquivo pode ter ocupado o lugar enquanto este abria.
    if (v.imagens.length > cabem(item.id)) throw new ErroMidia(CHEIO);
    const quais = asPaginas(v.vistas.map((p) => p - 1)), ultima = Math.max(...v.vistas, ...v.cegas);
    mudar(item.id, {
      pronto: { nome: f.name, mini: `data:image/jpeg;base64,${v.imagens[0]!.dados}`, imagens: v.imagens.map((i) => i.dados), texto: [`Arquivo "${f.name}": é um PDF digitalizado, só com a foto das páginas. São ${v.total}, e ${quais} ${v.vistas.length === 1 ? 'veio' : 'vieram'} como imagem, na ordem.`, ...(v.cegas.length ? [`Não abriu ${asPaginas(v.cegas.map((p) => p - 1))}.`] : []), ...(ultima < v.total ? [`O resto não veio. Se souber onde o arquivo está, ler_arquivo com linha ${ultima + 1} continua: nele, linha é a página.`] : [])].join('\n') },
      detalhe: `digitalizado, ${v.vistas.length} de ${v.total} ${v.total === 1 ? 'página' : 'páginas'}`,
    });
  };
  const abrir = async (f: File, item: NaBarra) => {
    if (item.especie === 'imagem') {
      const p = await prepararImagem(f);
      return mudar(item.id, { pronto: { nome: f.name, mini: p.mini, imagens: [p.dados] }, detalhe: `${p.largura}x${p.altura}` });
    }
    if (item.especie === 'documento') {
      if (f.size > MAX_DOCUMENTO) throw new ErroMidia('Esse arquivo é grande demais para ler por aqui.');
      const [{ lerDocumento }, { ErroDeDocumento, PdfSoDeFotos }] = await Promise.all([import('../../nucleo/documentos/ler'), import('../../nucleo/documentos/erro')]);
      try {
        const texto = lerDocumento(new Uint8Array(await f.arrayBuffer()), f.name.slice(f.name.lastIndexOf('.')).toLowerCase().replace(/m$/, 'x'));
        const cabe = MAX_ANEXO - 2000;
        return mudar(item.id, { pronto: { nome: f.name, mini: '', imagens: [], texto: `Arquivo "${f.name}":\n\n${texto.slice(0, cabe)}${texto.length > cabe ? '\n\n(Cortei aqui. O arquivo continua.)' : ''}` }, detalhe: texto.length > cabe ? `só o começo, ${contar(texto.slice(0, cabe))}` : contar(texto) });
      } catch (e) {
        // Só com a foto das páginas: o servidor tira as fotos de dentro, e elas vão como imagem.
        if (e instanceof PdfSoDeFotos && !__DEMO__ && token !== NO_CELULAR) return olharPaginas(f, item);
        throw e instanceof ErroDeDocumento ? new ErroMidia(e.message) : e;
      }
    }
    const v = await assistir(f, { token, bytes: f.size, sinal: item.corte.signal, aoAndar: (passo) => mudar(item.id, { passo }) });
    mudar(item.id, {
      pronto: { nome: f.name, mini: v.imagens[0] ? `data:image/jpeg;base64,${v.imagens[0]}` : '', imagens: v.imagens, texto: contarVisto(f.name, v, MAX_ANEXO - 2000) },
      detalhe: `${relogio(v.duracao)}, ${v.semSom ? 'sem som' : v.falas.length ? 'com as falas' : 'ninguém fala'}`,
    });
  };

  const receber = (arquivos: Iterable<File>) => {
    let vagas = MAX_IMAGENS - lista.reduce((s, x) => s + ocupa(x), 0);
    let textos = textosColados + lista.filter((x) => x.especie !== 'imagem').length;
    aoErro('');
    for (const f of arquivos) {
      // Um OFX só pode ser extrato de banco: vai para os cadernos, e não para a IA.
      if (/\.(?:ofx|qfx)$/i.test(f.name)) { trazerExtrato(f); continue; }
      const vista = especieDe(f), especie = nuvem && (vista === 'texto' || !vista) ? 'outro' : vista;
      if (!especie) { aoErro(`"${f.name}" eu ainda não abro por aqui. Mande imagem, vídeo, áudio, texto, Word, Excel, PowerPoint ou PDF.`); continue; }
      if (especie === 'texto') {
        if (textos >= MAX_ANEXOS) { aoErro(`Já tem ${MAX_ANEXOS} textos, que é o limite. Mande estes primeiro.`); break; }
        textos++;
        if (f.size > MAX_ANEXO * 4) { aoErro(`"${f.name}" é grande demais para ler de uma vez.`); continue; }
        void f.text().then((t) => (t.trim() && t.length <= MAX_ANEXO ? aoTexto(t.replace(/\r\n?/g, '\n')) : aoErro(`"${f.name}" está vazio ou é grande demais.`)));
        continue;
      }
      const custo = especie === 'imagem' ? 1 : especie === 'video' ? MAX_FOLHAS : 0;
      if (custo > vagas || (especie !== 'imagem' && textos >= MAX_ANEXOS)) { aoErro('Isso é o máximo que eu vejo de uma vez. Mande estes e depois os outros.'); break; }
      vagas -= custo;
      if (especie !== 'imagem') textos++;
      const item: NaBarra = { id: crypto.randomUUID(), nome: f.name || 'Imagem colada', especie, ...(nuvem && !COLADA.test(f.name) ? { sobe: true as const } : {}), passo: 'Abrindo', corte: new AbortController() };
      setLista((l) => [...l, item]);
      void ver(f, item).catch((e: unknown) => { if (!item.corte.signal.aborted) mudar(item.id, { erro: e instanceof ErroMidia ? e.message : 'Não consegui abrir esse arquivo.' }); });
    }
  };
  const tirar = (id: string) => setLista((l) => l.filter((x) => { if (x.id === id) x.corte.abort(); return x.id !== id; }));
  return { lista, receber, tirar, limpar: () => setLista([]), andando: lista.some((x) => !x.erro && (!x.pronto || (x.sobe && !x.onde))), prontos: comOsLugares(lista) };
}

/** Diz para ele onde cada arquivo ficou. Vai tudo em um texto só, porque a conta de textos por pedido é curta. */
export function comOsLugares(lista: readonly NaBarra[]): Enviado[] {
  const prontos = lista.flatMap((x) => (x.pronto && !x.erro ? [x.pronto] : []));
  const onde = lista.filter((x) => x.onde && !x.erro).map((x) => `- ${x.nome}: ${x.onde}`);
  const [um, ...resto] = prontos;
  return um && onde.length ? [{ ...um, texto: `${um.texto ? `${um.texto}\n\n` : ''}Os arquivos que eu mandei estão guardados aqui no servidor:\n${onde.join('\n')}` }, ...resto] : prontos;
}

export function Arquivos({ lista, aoTirar }: { lista: NaBarra[]; aoTirar: (id: string) => void }) {
  return (
    <ul className="arquivos" aria-label="Arquivos para mandar">
      {lista.map((x) => (
        <li key={x.id} className={x.erro ? 'ruim' : x.pronto && (!x.sobe || x.onde) ? '' : 'andando'}>
          {x.pronto?.mini ? <img src={x.pronto.mini} alt="" /> : <span className="sem-foto"><Icone n={x.especie === 'som' ? 'som' : x.especie === 'video' ? 'rodar' : 'painel'} /></span>}
          <span className="nome"><b title={x.nome}>{x.nome}</b><small role="status">{x.erro ?? (x.pronto && (!x.sobe || x.onde) ? x.detalhe : x.passo)}</small></span>
          <button className="tirar" aria-label={`Tirar ${x.nome}`} title="Tirar" onClick={() => aoTirar(x.id)}><Icone n="fechar" /></button>
        </li>
      ))}
    </ul>
  );
}
