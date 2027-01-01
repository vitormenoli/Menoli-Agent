import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, parse } from 'node:path';
import { lerTamanho, tamanhoDito } from '../../nucleo/conversao';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Contexto, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { asPaginas, comoFicou, contarPdf, FAZERES_DO_PDF, lerArquivos, lerFormato, lerGraus, lerMontagem, lerPaginas, lerPartes, MAX_PARTES, nomeDoPdf, type FazerNoPdf, type PdfPronto } from '../../nucleo/mexerPdf';
import type { Parte } from '../../nucleo/marcas';
import type { Provedor } from '../../nucleo/provedores/tipos';
import { normalizar } from '../../nucleo/texto';
import { montarTexto, temAlgo, temTexto, type PaginaDeTexto } from '../../nucleo/textoDoPdf';
import { abrirPdf } from '../abrirPdf';
import { acharPapeis, pastaDoPapel, type Papel } from '../acharPapel';
import { fazerDasPartes } from '../documentos';
import type { Acesso, Lugares } from '../lugares';
import type { MidiaDoPc } from '../midia';
import type { Entrada, Foto } from '../pdf';
import { copiarPagina, olhosDePdf } from '../pdfDigitalizado';
import { existe, nomeLivre } from './mexer';

export interface OpcoesDoPdf { midia: Pick<MidiaDoPc, 'editar' | 'mostrarPaginas' | 'texto' | 'paginas'>; lugares: Lugares; lixeira(c: string[]): Promise<void>; /** A IA em uso, para ler uma página que é foto. */ ia?(): { ia: Provedor; nuvem: boolean } | null }
/** Um PDF inteiro fica na memória enquanto é montado. */
const MAX_BYTES = 300 * 1024 * 1024;
/** Uma folha A4 com 300 pontos por polegada tem uns 3500 pixels. Com 2480 as letras miúdas ainda saem nítidas. */
const LADO_DA_FOTO = 2480;
/** Cada página que é foto é um pedido para a IA. */
const MAX_COPIAS = 40;
const SEM_JANELA = /janela aberta/;
const jaTemMarca = (nome: string): string => nome.replace(/ \((?:junto|girado|outra ordem|menor|numerado|arrumado|sem a?s? ?páginas? [^)]*|páginas? [^)]*)\)(?: \(\d+\))?$/, '');
const VERBO: Record<FazerNoPdf, string> = { juntar: 'Juntar em um PDF só', separar: 'Separar páginas', tirar: 'Tirar páginas', girar: 'Girar páginas', ordenar: 'Mudar a ordem das páginas', diminuir: 'Deixar o arquivo menor', numerar: 'Numerar as páginas', montar: 'Arrumar as páginas', ver: 'Mostrar as páginas', texto: 'Passar o texto para outro arquivo' };
const digital = (b: Uint8Array): string => createHash('sha256').update(b).digest('base64');

/** Mexe em PDF no próprio PC, sem mandar o documento para nenhum site. O original só é lido. */
export function ferramentaDePdf({ midia, lugares, lixeira, ia }: OpcoesDoPdf): Ferramenta {
  const fazerDe = (a: Args): FazerNoPdf => { const f = FAZERES_DO_PDF.find((x) => x === a.fazer); if (!f) throw new ErroFerramenta(`Não sei fazer isso em um PDF. Eu sei: ${FAZERES_DO_PDF.join(', ')}.`); return f; };
  const alvoDe = (dito: string): number | null => {
    const mb = dito ? lerTamanho(dito) : null;
    if (dito && mb === null && !/\b(?:menor|menos|metade|pequen\w+|leve|comprim\w+|diminu\w+|reduz\w*)\b/.test(normalizar(dito))) throw new ErroFerramenta('Não entendi o tamanho. Diga em MB, como "5 MB", ou "menor".');
    return mb;
  };

  /** Uma imagem pela página do app, que abre qualquer formato e acerta o lado de cima. Sem janela, devolve nulo. */
  const pelaPagina = async (de: string | Buffer, lado: number, qualidade: number, sinal: AbortSignal): Promise<Foto | 'sem janela'> => {
    try { return { tipo: 'jpg', dados: (await midia.editar(de, { mudancas: [{ o: 'caber', px: lado }], formato: 'jpg', qualidade }, sinal)).pronta }; } catch (e) {
      if (e instanceof Error && SEM_JANELA.test(e.message)) return 'sem janela';
      throw e;
    }
  };

  /** A primeira pasta que aceitar: a do original, ou Documentos. Nada é substituído. */
  const gravador = (pasta: string | null, acesso: Acesso) => {
    const feitos: Array<{ caminho: string; marca: string }> = [];
    let onde: string | null = null, nova = '';
    const pastas = async (): Promise<string[]> => [...(pasta ? [pasta] : []), join((await lugares.deCostume()).find((l) => l.nome === 'Documentos')!.caminho, 'Menoli')];
    const tentar = async <T>(faz: (pasta: string) => Promise<T>): Promise<T> => {
      let erro: unknown;
      for (const p of onde ? [onde] : await pastas()) {
        try { const r = await faz(p); onde = p; return r; } catch (e) { erro ??= e; if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new ErroFerramenta('O disco está cheio.'); }
      }
      throw erro instanceof ErroFerramenta ? erro : new ErroFerramenta('O sistema não me deixou salvar o arquivo.');
    };
    return {
      feitos,
      get nova() { return nova; },
      /** Muitas partes ficam em uma pasta só delas. */
      criarPasta: (nome: string) => tentar(async (p) => { await mkdir(p, { recursive: true }); const c = await nomeLivre((await lugares.conferir(join(p, nome), acesso)).caminho); await mkdir(c); nova = c; return c; }),
      gravar: (nome: string, dados: Uint8Array, fim = '.pdf') => tentar(async (p) => {
        const livre = await nomeLivre((await lugares.conferir(join(nova || p, `${nome}${fim}`), acesso)).caminho);
        await mkdir(dirname(livre), { recursive: true });
        await writeFile(livre, dados, { flag: 'wx' });
        feitos.push({ caminho: livre, marca: digital(dados) });
        return livre;
      }),
    };
  };

  /** O que está escrito, página por página. Uma página que é foto é lida pela IA em uso, e uma de cada vez quando ela roda no PC. */
  const lerTexto = async (caminho: string, quais: number[], ctx: Contexto): Promise<{ paginas: Array<PaginaDeTexto | Parte[]>; fotos: number[]; faltou: number[] }> => {
    const lidas = await midia.texto(caminho, quais, ctx.sinal, (f) => ctx.contar?.(`Lendo as páginas, ${Math.round(f * 100)}%`)).catch((e: unknown) => { throw e instanceof Error && SEM_JANELA.test(e.message) ? new ErroFerramenta('Para ler um PDF, a janela do Menoli precisa estar aberta.') : e; });
    const numero = (i: number): number => quais[i] ?? i + 1, paginas: Array<PaginaDeTexto | Parte[]> = lidas.map((p) => p ?? []), sem = lidas.flatMap((p, i) => (p && temTexto(p) ? [] : [i]));
    if (!sem.length) return { paginas, fotos: [], faltou: [] };
    const quem = ia?.() ?? null, todas = sem.length === lidas.length, fotos: number[] = [], faltou: number[] = [];
    if (!quem && todas && !lidas.some((p) => p && temAlgo(p))) throw new ErroFerramenta('Esse PDF é digitalizado: cada página é uma foto. Para ler foto eu preciso de uma IA, e ela se escolhe em Configurações, na aba Cérebro.');
    if (todas && sem.length > MAX_COPIAS) throw new ErroFerramenta(`Esse PDF é digitalizado e tem ${sem.length} páginas. Como a IA lê uma por uma, eu faço até ${MAX_COPIAS} de cada vez. Diga quais, como "1-${MAX_COPIAS}".`);
    const fila = quem ? sem.slice(0, MAX_COPIAS) : [], olhar = olhosDePdf(midia);
    faltou.push(...sem.slice(fila.length));
    let feitas = 0, erro: unknown;
    await Promise.all(Array.from({ length: quem?.nuvem ? 3 : 1 }, async () => {
      for (let i = fila.shift(); i !== undefined; i = fila.shift()) {
        if (ctx.sinal.aborted) return;
        ctx.contar?.(`A página ${numero(i)} é foto. Lendo com a IA, ${++feitas} de ${Math.min(sem.length, MAX_COPIAS)}`);
        try { const p = await copiarPagina(quem!.ia, olhar, caminho, numero(i), ctx.sinal); paginas[i] = p; if (p.length) fotos.push(i); } catch (e) { erro ??= e; faltou.push(i); }
      }
    }));
    if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
    // Nada deu certo: o motivo, como "esse modelo não entende imagens", vale mais do que um arquivo vazio.
    if (todas && faltou.length === sem.length && erro) throw erro instanceof Error ? new ErroFerramenta(erro.message) : erro;
    for (const i of faltou) paginas[i] = [{ tipo: 'paragrafo', trechos: [{ tipo: 'inclinado', dentro: [{ tipo: 'texto', texto: `[A imagem da página ${numero(i)} não foi lida.]` }] }] }, ...montarTexto([lidas[i] ?? []]).partes];
    const ordem = (l: number[]): number[] => l.map((i) => numero(i) - 1).sort((x, y) => x - y);
    return { paginas, fotos: ordem(fotos), faltou: ordem(faltou) };
  };

  return {
    nome: 'mexer_pdf', titulo: 'Mexer em um PDF', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Junta PDFs e fotos em um PDF, separa, tira, gira, ordena, numera e mostra páginas, diminui, ou passa o texto para Word ou Excel. Salva em outro.',
    parametros: esquema({
      fazer: { type: 'string', description: 'O que fazer', enum: [...FAZERES_DO_PDF] },
      arquivos: { type: 'string', description: 'Um por linha: nome, pasta, "último PDF", "3 últimas fotos" ou "fotos coladas"', maxLength: 12_000 },
      paginas: { type: 'string', description: '"1-3, 7", "a última" ou "cada" (uma por arquivo)', maxLength: 20_000 },
      como: { type: 'string', description: 'Girar: "esquerda". Diminuir: "5 MB". Texto: "word", "excel", "txt"', maxLength: 40 },
    }, ['fazer', 'arquivos']),
    detalhe: (a) => a.fazer === 'ver' ? `${VERBO.ver}\n${String(a.arquivos ?? '')}` : `${VERBO[fazerDe(a)]}${a.paginas ? `: ${String(a.paginas)}` : ''}\n${lerArquivos(String(a.arquivos ?? '')).join('\n')}\nSalvo em um arquivo novo. O original fica como está.`,
    executar: async (a, ctx: Contexto) => {
      const fazer = fazerDe(a), acesso = ctx.deposito.ler().config, dito = String(a.paginas ?? '').trim(), alvo = fazer === 'diminuir' ? alvoDe(String(a.como ?? '').trim()) : null, formato = fazer === 'texto' ? lerFormato(String(a.como ?? '')) : null;
      if (fazer === 'texto' && !formato) throw new ErroFerramenta('Para esse formato eu não passo. Eu faço Word, Excel, texto simples e Markdown.');
      const parar = (): void => { if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.'); };
      const papeis = await acharPapeis(String(a.arquivos ?? ''), { lugares, acesso, coladas: ctx.coladas?.().imagens ?? [] }, fazer !== 'juntar');
      if (fazer !== 'juntar' && papeis.length > 1) throw new ErroFerramenta('Um PDF de cada vez. Para juntar vários, peça para juntar.');
      const [primeiro] = papeis as [Papel, ...Papel[]];
      if (fazer === 'juntar' && papeis.length < 2 && 'caminho' in primeiro && primeiro.pdf) throw new ErroFerramenta('Juntar com o quê? Me diga os outros arquivos.');
      const tamanhos = await Promise.all(papeis.map((p) => ('caminho' in p ? stat(p.caminho).then((s) => s.size) : p.colada.length))), total = tamanhos.reduce((x, y) => x + y, 0);
      if (total > MAX_BYTES) throw new ErroFerramenta(`São ${tamanhoDito(total)}, e eu consigo mexer em até ${tamanhoDito(MAX_BYTES)} de uma vez.`);
      if (fazer === 'ver') {
        if (ctx.deLonge) throw new ErroFerramenta('As páginas aparecem na janela do PC, e você está longe dela. Daqui, me diga quais tirar, girar ou separar.');
        const { caminho } = primeiro as { caminho: string };
        // A janela devolve só as páginas. O caminho volta por aqui, e um nome com dois arquivos dentro mexeria no errado.
        if (lerArquivos(caminho).join('\n') !== caminho) throw new ErroFerramenta(`O nome "${basename(caminho)}" tem um sinal que me confunde, como ";" ou ",". Mude o nome e peça de novo.`);
        if (!await midia.mostrarPaginas(caminho, ctx.sinal)) throw new ErroFerramenta('Para ver as páginas, a janela do Menoli precisa estar aberta.');
        return { texto: `Abri as páginas de **${basename(caminho)}**. Tire, gire ou arraste, e salve em um arquivo novo.`, fala: 'Abri as páginas.', resumo: basename(caminho) };
      }
      const g = gravador(pastaDoPapel(papeis), acesso), base = jaTemMarca('caminho' in primeiro ? parse(primeiro.caminho).name : 'Fotos coladas');
      const prontos: PdfPronto[] = [], notas: string[] = [];
      const entregar = async (nome: string, pdf: Uint8Array, paginas: number): Promise<void> => { parar(); const c = await g.gravar(nome, pdf); prontos.push({ nome: basename(c), paginas, bytes: pdf.length }); };
      let contado = '', pronto = '';

      const m = await abrirPdf();
      try {
        if (fazer === 'juntar') {
          const fotos = papeis.filter((p) => 'colada' in p || !p.pdf).length;
          const entradas = async function* (): AsyncGenerator<Entrada> {
            for (const [i, p] of papeis.entries()) {
              parar();
              if (papeis.length > 2) ctx.contar?.(`Juntando ${i + 1} de ${papeis.length}`);
              const nome = 'caminho' in p ? basename(p.caminho) : 'A imagem colada', dados = 'caminho' in p ? await readFile(p.caminho) : p.colada;
              if ('caminho' in p && p.pdf) { const c = await m.conhecer(dados, nome); if (c.assinado) notas.push(`${nome} tem assinatura digital, e ela não vale no arquivo novo.`); yield { tipo: 'pdf', dados, nome }; continue; }
              const direta = m.comoEsta(dados);
              // Um JPEG que já cabe entra do jeito que é: refazer só perderia nitidez.
              if (direta && Math.max(direta.largura, direta.altura) <= LADO_DA_FOTO && direta.virada === 1 && dados.length < 2_500_000) { yield direta.foto; continue; }
              const nova = await pelaPagina('caminho' in p ? p.caminho : p.colada, LADO_DA_FOTO, 0.86, ctx.sinal);
              if (nova !== 'sem janela') yield nova;
              else if (direta) yield direta.foto;
              else throw new ErroFerramenta(`Para pôr ${nome} em um PDF, preciso da janela do Menoli aberta. Sem ela, só JPG e PNG.`);
            }
          };
          const r = await m.juntar(entradas());
          await entregar(nomeDoPdf('juntar', base, [], papeis.length, fotos === papeis.length), r.pdf, r.paginas);
          contado = contarPdf('juntar', prontos, { entraram: papeis.length, fotos });
        } else {
          const { caminho } = primeiro as { caminho: string }, dados = await readFile(caminho), { paginas: tem, assinado } = await m.conhecer(dados, basename(caminho));
          if (assinado && !formato) notas.push('O original tem assinatura digital, e ela não vale na cópia.');
          if (formato) {
            const quais = dito ? [...new Set(lerPaginas(dito, tem))] : [], lido = await lerTexto(caminho, quais.map((x) => x + 1), ctx), { partes: ps, repetidos } = montarTexto(lido.paginas);
            parar();
            const tabelas = ps.filter((p) => p.tipo === 'tabela');
            if (!ps.length) throw new ErroFerramenta('Não achei nada escrito nesse PDF.');
            if (formato === '.xlsx' && !tabelas.length) throw new ErroFerramenta('Não achei nenhuma tabela nesse PDF, e a planilha só leva tabelas. Em Word vai o texto todo.');
            const c = await g.gravar(nomeDoPdf(quais.length && quais.length < tem ? 'separar' : 'texto', base, quais), fazerDasPartes(formato, base, ps), formato), conta = (n: number, um: string, mais = `${um}s`): string => `${n} ${n === 1 ? um : mais}`;
            const contas = [conta(quais.length || tem, 'página'), ...(['titulo', 'lista', 'tabela'] as const).flatMap((t) => { const n = ps.filter((p) => p.tipo === t).length; return n ? [conta(n, t === 'titulo' ? 'título' : t)] : []; })];
            prontos.push({ nome: basename(c), paginas: quais.length || tem, bytes: 0 });
            contado = formato === '.xlsx' ? `**${basename(c)}**: ${conta(tabelas.length, 'tabela')}, com ${conta(tabelas.reduce((s, t) => s + t.linhas.length, 0), 'linha')} de dados. Confira os totais com o PDF.` : `**${basename(c)}**: ${contas.length > 1 ? `${contas.slice(0, -1).join(', ')} e ${contas.at(-1)!}` : contas[0]!}. Vai o texto: imagens, cores e a posição exata ficam no PDF.`;
            pronto = formato === '.docx' ? 'Pronto, passei para o Word.' : formato === '.xlsx' ? 'Pronto, passei para o Excel.' : 'Pronto, salvei o texto.';
            if (repetidos.length && formato !== '.xlsx') notas.push(`Tirei o que se repetia nas páginas: ${repetidos.slice(0, 3).map((r) => `"${r}"`).join(', ')}${repetidos.length > 3 ? ' e outros' : ''}.`);
            const uma = (l: number[], um: string, mais: string): string => (l.length === 1 ? um : mais), maiuscula = (t: string): string => t[0]!.toUpperCase() + t.slice(1);
            if (lido.fotos.length) notas.push(`${maiuscula(asPaginas(lido.fotos))} ${uma(lido.fotos, 'é foto', 'são fotos')}, e quem leu foi a IA: confira nomes e números.`);
            if (lido.faltou.length) notas.push(`Não consegui ler ${uma(lido.faltou, 'a imagem d', 'as imagens d')}${asPaginas(lido.faltou)}. O lugar ${uma(lido.faltou, 'dela', 'delas')} está marcado no arquivo.`);
          }
          const partes = fazer === 'separar' ? lerPartes(dito || 'cada') : null;
          if (formato) { /* já foi salvo */ } else if (partes) {
            const quantas = Math.ceil(tem / partes);
            if (quantas < 2) throw new ErroFerramenta(tem === 1 ? 'Esse PDF só tem uma página.' : `Esse PDF tem ${tem} páginas, então já cabe em um arquivo só.`);
            if (quantas > MAX_PARTES) throw new ErroFerramenta(`Ficariam ${quantas} arquivos, e o máximo é ${MAX_PARTES}. Peça pedaços maiores, como "de ${Math.ceil(tem / MAX_PARTES / 5) * 5} em ${Math.ceil(tem / MAX_PARTES / 5) * 5}".`);
            const listas = Array.from({ length: quantas }, (_, i) => Array.from({ length: Math.min(partes, tem - i * partes) }, (_x, j) => i * partes + j)), casas = String(tem).length;
            const numero = (n: number): string => String(n + 1).padStart(casas, '0');
            await g.criarPasta(`${base} (páginas)`);
            await m.escolher(dados, listas, async (pdf, i) => {
              if (quantas > 10 && i % 10 === 0) ctx.contar?.(`Separando ${i + 1} de ${quantas}`);
              const l = listas[i]!;
              await entregar(`${base} ${l.length > 1 ? `${numero(l[0]!)}-${numero(l.at(-1)!)}` : numero(l[0]!)}`, pdf, l.length);
            });
            contado = `${contarPdf('separar', prontos)} Estão na pasta **${basename(g.nova)}**.`;
          } else if (fazer === 'separar' || fazer === 'tirar' || fazer === 'ordenar') {
            if (!dito) throw new ErroFerramenta(fazer === 'ordenar' ? 'Em que ordem? Diga como "3, 1, 2" ou "inverter".' : 'Quais páginas? Diga como "1-3, 7" ou "a última".');
            const ditas = lerPaginas(dito, tem), quais = new Set(ditas), fora = [...Array(tem).keys()].filter((i) => !quais.has(i));
            // Em uma ordem nova que só cita algumas, as outras vêm depois: ninguém pediu para tirar página.
            const lista = fazer === 'separar' ? ditas : fazer === 'tirar' ? fora : [...quais, ...fora], sobre = fazer === 'tirar' ? [...quais].sort((x, y) => x - y) : lista;
            if (!lista.length) throw new ErroFerramenta('Sem essas páginas não sobraria nenhuma.');
            if (fazer === 'ordenar' && lista.every((x, i) => x === i)) throw new ErroFerramenta('As páginas já estão nessa ordem.');
            await m.escolher(dados, [lista], (pdf) => entregar(nomeDoPdf(fazer, base, sobre), pdf, lista.length));
            contado = contarPdf(fazer, prontos, { paginas: sobre });
          } else if (fazer === 'montar') {
            const lista = lerMontagem(dito, tem), virou = comoFicou(lista, tem);
            if (!lista.length) throw new ErroFerramenta('Sem nenhuma página não sobraria nada.');
            if (!virou) throw new ErroFerramenta('As páginas já estão assim.');
            await m.escolher(dados, [lista.map((x) => x.pagina)], (pdf) => entregar(nomeDoPdf(virou.fazer, base, virou.paginas), pdf, lista.length), lista.map((x) => x.giro));
            contado = contarPdf(virou.fazer, prontos, { paginas: virou.paginas });
          } else if (fazer === 'girar') {
            const graus = lerGraus(String(a.como ?? '')), quais = lerPaginas(dito, tem);
            await entregar(nomeDoPdf('girar', base, quais), await m.girar(dados, quais, graus), tem);
            contado = contarPdf('girar', prontos, { paginas: [...new Set(quais)].sort((x, y) => x - y) });
          } else if (fazer === 'numerar') {
            await entregar(nomeDoPdf('numerar', base, []), await m.numerar(dados), tem);
            contado = contarPdf('numerar', prontos);
          } else {
            if (alvo && dados.length <= alvo * 1_000_000) throw new ErroFerramenta(`${basename(caminho)} já tem ${tamanhoDito(dados.length)}, menos do que você pediu.`);
            let semJanela = false;
            const menor = await m.diminuir(dados, async (foto, lado, qualidade) => {
              parar();
              if (semJanela) return null;
              // Uma imagem de dentro que não abre fica como está.
              const r = await pelaPagina(Buffer.from(foto.dados), lado, qualidade, ctx.sinal).catch(() => null);
              if (r === 'sem janela') semJanela = true;
              return r === 'sem janela' ? null : r;
            }, alvo ? alvo * 1_000_000 : null, (feito) => ctx.contar?.(`Diminuindo as imagens, ${Math.round(feito * 100)}%`));
            parar();
            if (menor.length > dados.length * 0.95) throw new ErroFerramenta(semJanela ? 'Para diminuir as imagens desse PDF, preciso da janela do Menoli aberta.' : `${basename(caminho)} já está bem comprimido: não consegui deixar menor sem estragar.`);
            if (semJanela) notas.push('As imagens ficaram como estavam, porque a janela do Menoli está fechada.');
            await entregar(nomeDoPdf('diminuir', base, []), menor, tem);
            contado = contarPdf('diminuir', prontos, { antes: dados.length, ...(alvo ? { alvoMb: alvo } : {}) });
          }
        }
      } catch (e) {
        // Metade das páginas em uma pasta só confundiria.
        if (g.nova || g.feitos.length) await lixeira(g.nova ? [g.nova] : g.feitos.map((f) => f.caminho)).catch(() => undefined);
        // A parte que mexe no PDF é outro arquivo no pacote, com a própria cópia do erro: por isso o nome, e não a classe.
        throw e instanceof Error && e.name === 'ErroDePdf' ? new ErroFerramenta(e.message) : e;
      }

      const caminhos = g.nova ? [g.nova] : g.feitos.map((f) => f.caminho), texto = [contado, ...new Set(notas)].join(' ');
      return {
        texto, paraIa: `${texto}\n\n${g.nova ? 'Pasta' : 'Arquivo'}: ${caminhos[0]}`, fala: pronto || (g.nova ? `Pronto, separei em ${prontos.length} arquivos.` : 'Pronto, salvei o PDF novo.'), resumo: g.nova ? basename(g.nova) : prontos[0]!.nome,
        rastro: caminhos.map((caminho) => ({ fez: 'criou' as const, caminho })),
        desfazer: async () => {
          const iguais = await Promise.all(g.feitos.map(async (f) => ((await existe(f.caminho)) ? digital(await readFile(f.caminho)) === f.marca : null)));
          if (iguais.every((x) => x === null)) return 'Esse arquivo já não está mais lá.';
          if (iguais.includes(false) || (g.nova && (await readdir(g.nova)).length !== g.feitos.length)) return 'O que eu salvei mudou depois, então deixei como está.';
          await lixeira(caminhos);
          return `Mandei ${basename(caminhos[0]!)} para a Lixeira. O original continua igual.`;
        },
      };
    },
  };
}
