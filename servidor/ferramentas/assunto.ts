import { opendir, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { DOCUMENTOS, lerAssunto, MESES, raiz, separarPalavras, type Assunto } from '../../nucleo/assunto';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { MAX_ARQUIVO, TEM_TEXTO, textoDe } from '../textoDeArquivo';
import { PULAR } from './arquivos';

const MOSTRAR = 5;
const MAX_ITENS = 60_000;
/** Depois disto a lista esfria, e "abre o 2" pode ser outra coisa. */
const VALE = 10 * 60_000;

interface Candidato { caminho: string; onde: string; quando: number; tamanho: number; naNuvem: boolean; noNome: Set<string>; naPasta: Set<string>; noTexto: Set<string>; pontos: number }
export interface Achado { caminho: string; onde: string; quando: number; porque: string; certo: boolean }

/** Procura pelo nome, pela pasta, pelo tipo, pela época e, por último, dentro do texto. Tudo neste computador, sem guardar nada. */
export async function acharPorAssunto(a: Assunto, lugares: Lugares, acesso: Acesso, sinal: AbortSignal, prazoMs = 9000): Promise<{ achados: Achado[]; completo: boolean }> {
  await lugares.preparar();
  const comeco = Date.now();
  const fim = comeco + prazoMs;
  const raizes = a.palavras.map(raiz);
  const tem = (partes: string[], r: string) => partes.some((p) => (r.length < 4 ? p === r : p.startsWith(r)));
  const quais = (partes: string[]) => new Set(raizes.filter((r) => tem(partes, r)));
  let completo = true;

  const candidatos: Candidato[] = [];
  const fila = lugares.raizes(acesso).map((p) => ({ pasta: p, raiz: p }));
  const vistas = new Set<string>();
  let itens = 0;
  // Pelo menos metade do tempo fica para olhar dentro dos arquivos.
  while (fila.length) {
    if (sinal.aborted || Date.now() > comeco + prazoMs / 2 || itens > MAX_ITENS) { completo = false; break; }
    const { pasta, raiz: base } = fila.shift()!;
    if (vistas.has(pasta.toLowerCase()) || lugares.fechado(pasta)) continue;
    vistas.add(pasta.toLowerCase());
    const naPasta = quais(separarPalavras(relative(base, pasta)));
    const novos: string[] = [];
    try {
      for await (const e of await opendir(pasta)) {
        if (++itens > MAX_ITENS) break;
        if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
        if (e.isDirectory()) { if (!PULAR.has(e.name.toLowerCase())) fila.push({ pasta: join(pasta, e.name), raiz: base }); continue; }
        const tipo = extname(e.name).toLowerCase();
        if (!e.isFile() || !DOCUMENTOS.has(tipo) || e.name.startsWith('~$') || guardaSegredo(e.name)) continue;
        // Uma foto sem nada no nome não tem mais onde procurar.
        if (raizes.length && !TEM_TEXTO.has(tipo) && !naPasta.size && !quais(separarPalavras(e.name)).size) continue;
        novos.push(e.name);
      }
    } catch { /* sem permissão ou sumiu no meio */ }
    for (let i = 0; i < novos.length; i += 64) {
      await Promise.all(novos.slice(i, i + 64).map(async (nome) => {
        const caminho = join(pasta, nome);
        const s = await stat(caminho).catch(() => null);
        if (s) candidatos.push({ caminho, onde: join(basename(base) || base, relative(base, pasta)), quando: s.mtimeMs, tamanho: s.size, naNuvem: s.blocks === 0 && s.size > 4096, noNome: quais(separarPalavras(nome)), naPasta, noTexto: new Set(), pontos: 0 });
      }));
    }
  }

  const doTipo = (c: Candidato) => a.tipos.includes(extname(c.caminho).toLowerCase());
  const daEpoca = (c: Candidato): 'nome' | 'data' | null => {
    if (!a.epoca) return null;
    const nome = ` ${separarPalavras(basename(c.caminho)).join(' ')} `;
    if (a.epoca.marcas.some((m) => nome.includes(` ${m} `))) return 'nome';
    return c.quando >= a.epoca.de && c.quando < a.epoca.ate ? 'data' : null;
  };
  /** "gastos outubro.xlsx" não é a de novembro, mesmo salva em novembro. */
  const deOutroMes = (c: Candidato) => Boolean(a.epoca?.mes) && separarPalavras(basename(c.caminho)).some((p) => p !== a.epoca!.mes && MESES.includes(p));
  const cobertas = (c: Candidato) => raizes.filter((r) => c.noNome.has(r) || c.naPasta.has(r) || c.noTexto.has(r)).length;
  const pontuar = (c: Candidato) => {
    c.pontos = c.noNome.size * 4 + raizes.filter((r) => !c.noNome.has(r) && (c.naPasta.has(r) || c.noTexto.has(r))).length * 2;
    if (a.tipos.length) c.pontos += doTipo(c) ? 3 : -3;
    const e = daEpoca(c);
    if (deOutroMes(c)) c.pontos -= 4; else if (e) c.pontos += e === 'nome' ? 4 : 2;
  };
  const ordenar = () => { candidatos.forEach(pontuar); candidatos.sort((x, y) => y.pontos - x.pontos || y.quando - x.quando); };

  ordenar();
  // Um arquivo que está só na nuvem seria baixado para ler.
  const paraLer = !raizes.length ? [] : candidatos.filter((c) => cobertas(c) < raizes.length && TEM_TEXTO.has(extname(c.caminho).toLowerCase()) && !c.naNuvem && (c.tamanho <= MAX_ARQUIVO || !/\.(?:pdf|docx|xlsx|pptx)$/i.test(c.caminho)));
  const lerUm = async (c: Candidato): Promise<void> => {
    try {
      const real = (await lugares.conferir(c.caminho, acesso)).caminho;
      if (guardaSegredo(real)) return;
      const limpo = ` ${(await textoDe(real)).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
      // Alguns PDFs separam as letras de uma palavra.
      const junto = c.caminho.toLowerCase().endsWith('.pdf') ? limpo.replaceAll(' ', '') : '';
      c.noTexto = new Set(raizes.filter((r) => limpo.includes(r.length < 4 ? ` ${r} ` : ` ${r}`) || (r.length > 5 && junto.includes(r))));
    } catch { /* fora do alcance, em uso ou quebrado */ }
  };
  let proximo = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (proximo < paraLer.length) {
      if (sinal.aborted || Date.now() > fim) { completo = false; return; }
      await lerUm(paraLer[proximo++]!);
    }
  }));
  ordenar();

  const serve = (c: Candidato) => (raizes.length ? cobertas(c) === raizes.length : (!a.tipos.length || doTipo(c)) && (!a.epoca || Boolean(daEpoca(c))));
  let certo = true;
  let lista = candidatos.filter(serve);
  if (!lista.length) { certo = false; lista = candidatos.filter((c) => raizes.length > 1 && c.noNome.size > 0 && cobertas(c) * 2 >= raizes.length); }
  const achados: Achado[] = [];
  for (const c of lista) {
    if (achados.length === MOSTRAR) break;
    // Confere de novo pelo caminho real, com as mesmas recusas de abrir e ler.
    const ok = await lugares.conferir(c.caminho, acesso).catch(() => null);
    if (!ok?.existe || guardaSegredo(ok.caminho)) continue;
    const porque = [c.noNome.size && 'pelo nome', [...c.naPasta].some((r) => !c.noNome.has(r)) && 'pela pasta', [...c.noTexto].some((r) => !c.noNome.has(r)) && 'pelo que está escrito nele'].filter(Boolean).join(' e ');
    achados.push({ caminho: ok.caminho, onde: c.onde, quando: c.quando, porque: porque || 'pelo tipo e pela data', certo });
  }
  return { achados, completo };
}

/** A última lista que a pessoa viu, das duas buscas, para "abre o 2" valer nas duas. */
export class ListaVista {
  private caminhos: string[] = [];
  private ate = 0;
  constructor(readonly agora = () => new Date()) {}
  guardar(caminhos: string[]): void { this.caminhos = caminhos; this.ate = this.agora().getTime() + VALE; }
  get recente(): boolean { return this.caminhos.length > 0 && this.agora().getTime() <= this.ate; }
  get quantos(): number { return this.caminhos.length; }
  pegar(n: unknown): string {
    if (!this.recente) throw new ErroFerramenta('Não tenho uma lista recente. Peça para eu achar o arquivo de novo.');
    const c = this.caminhos[Number(n) - 1];
    if (!c) throw new ErroFerramenta(`A lista vai de 1 a ${this.caminhos.length}.`);
    return c;
  }
}

export function ferramentasDeAssunto(lugares: Lugares, abrir: (caminho: string, acesso: Acesso) => Promise<string>, lista: ListaVista, rodarDeFora: (caminho: string, externo: boolean) => Promise<string | null> = async () => null): Ferramenta[] {
  return [
    {
      nome: 'achar_por_assunto', titulo: 'Achar arquivo pelo assunto', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Acha um documento quando a pessoa não sabe o nome: "aquele contrato do aluguel", "a planilha de gastos de novembro". Olha nome, pasta, tipo, data e o texto de dentro (txt, md, csv, docx, xlsx, pptx e pdf), só neste computador. Mostre a lista e pergunte qual abrir.',
      parametros: esquema({ assunto: { type: 'string', description: 'O pedido como a pessoa disse, com tipo e época', maxLength: 300 } }, ['assunto']),
      executar: async (args, { deposito, sinal }) => {
        const acesso = deposito.ler().config;
        await lugares.preparar();
        if (!lugares.raizes(acesso).length) throw new ErroFerramenta('Escolha nas configurações em quais pastas eu posso procurar.');
        const a = lerAssunto(String(args.assunto), lista.agora());
        if (!a.palavras.length && !a.tipos.length && !a.epoca) throw new ErroFerramenta('Sobre o que é o arquivo? Diga uma ou duas palavras.');
        const { achados, completo } = await acharPorAssunto(a, lugares, acesso, sinal);
        const aviso = completo ? '' : ' Parei no tempo limite, então pode ter mais.';
        lista.guardar(achados.map((x) => x.caminho));
        if (!achados.length) return { texto: `Não achei nenhum arquivo sobre isso nas pastas liberadas.${aviso} PDF digitalizado e arquivo só na nuvem eu não consigo ler por dentro.` };
        const abre = achados[0]!.certo ? `Achei ${achados.length === 1 ? '1 arquivo' : `${achados.length} arquivos`}` : 'Não achei exatamente isso. Os mais parecidos';
        const itens = achados.map((x, i) => `${i + 1}. ${basename(x.caminho)}\n${x.onde}, mudou em ${new Date(x.quando).toLocaleDateString('pt-BR')}, ${x.porque}\n${x.caminho}`).join('\n\n');
        // O trecho não sai daqui: ler o conteúdo tem a própria confirmação. O nome também foi escolhido por outra pessoa.
        return { externo: true, resumo: `${achados.length} na lista`, fala: `${abre}${achados[0]!.certo ? '. Está na tela' : ' estão na tela'}. Qual eu abro?`, texto: `${abre}:\n\n${itens}\n\nQual eu abro? Diga "abre o 1", por exemplo.${aviso}` };
      },
    },
    {
      nome: 'abrir_achado', titulo: 'Abrir um da lista', grupo: 'arquivos', nivel: 'confirmar', autonoma: 'sempre',
      descricao: 'Abre um item da última lista de busca, pelo número.',
      pronta: () => lista.recente,
      parametros: esquema({ numero: { type: 'number', description: 'De 1 a 10' } }, ['numero']),
      detalhe: (a) => lista.pegar(a.numero),
      exigeSempre: (a, _c, q) => rodarDeFora(lista.pegar(a.numero), q.externo),
      executar: async (a, { deposito }) => ({ texto: `Abrindo ${basename(await abrir(lista.pegar(a.numero), deposito.ler().config))}.` }),
    },
  ];
}
