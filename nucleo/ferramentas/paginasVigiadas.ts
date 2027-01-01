import { esquema } from '../esquema';
import { enderecosNoTexto, mesmoEndereco } from '../internet';
import { cadaDito, comecar, comparar, daquiA, ESPERAS, esperaDita, esperaValida, falarPreco, falhou, MAX_PAGINAS, MENOR_ESPERA, type Espera, type Leitura, type PaginaVigiada } from '../paginasVigiadas';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ENDERECO_ESTRANHO, enderecoSeguro } from './pc';
import { ErroFerramenta, type Ferramenta } from './registro';
import type { AvisoVigia } from './vigia';

const SEM_INTERNET = 'A internet está desligada para mim. Para ligar, diga "pode usar a internet".';
const linha = (t: string, max: number): string => t.replace(/\s+/g, ' ').trim().slice(0, max);

/** Guardadas à parte: o texto delas não entra nas notas nem na memória da pessoa. */
export interface ArmazemDePaginas { ler(): PaginaVigiada[]; gravar(l: readonly PaginaVigiada[]): void }
/** Para quem quer saber das páginas sem mexer nelas. */
export interface ResumoDaPagina { id: string; nome: string; endereco: string; espera: string; valor: string; olhadaEm: string; /** O último aviso. */ mudou: string; mudouEm: string; parada: '' | 'cumprida' | 'erros' }

export interface PartesDasPaginas {
  armazem: ArmazemDePaginas;
  ligada(): boolean;
  /** Só lê. Nada da pessoa vai junto. */
  ler(url: string, sinal: AbortSignal): Promise<Leitura>;
  avisar(a: AvisoVigia): void;
  agora?: () => Date;
  /** Entre as duas leituras do começo. */
  entreMs?: number;
}

/** Olha páginas de tempos em tempos. Fica guardado: continua depois de fechar e abrir. */
export class PaginasVigiadas {
  private olhando = false;
  private itens: PaginaVigiada[];
  constructor(private readonly o: PartesDasPaginas) { this.itens = o.armazem.ler(); }
  private agora(): Date { return this.o.agora?.() ?? new Date(); }
  private respirar(): Promise<void> { return new Promise((ok) => { setTimeout(ok, this.o.entreMs ?? 1500); }); }
  private trocar(l: PaginaVigiada[]): void { this.itens = l; this.o.armazem.gravar(l); }
  get lista(): readonly PaginaVigiada[] { return this.itens; }

  resumo(): ResumoDaPagina[] {
    return this.itens.map((p) => ({ id: p.id, nome: p.nome, endereco: p.url, espera: esperaDita(p), valor: p.preco ? falarPreco(p.preco) : '', olhadaEm: p.olhadaEm ?? '', mudou: p.ultimoAviso?.texto ?? '', mudouEm: p.ultimoAviso?.quando ?? '', parada: p.parada ?? '' }));
  }

  /** Lê a página na hora e compara, sem mudar nada do que está guardado nem avisar. */
  async olharAgora(id: string, sinal: AbortSignal = AbortSignal.timeout(20_000)): Promise<{ valor: string; mudou: string }> {
    const p = this.itens.find((x) => x.id === id);
    if (!p) throw new ErroFerramenta('Não estou de olho nessa página.');
    if (!this.o.ligada()) throw new ErroFerramenta(SEM_INTERNET);
    const l = await this.o.ler(p.url, sinal);
    return { valor: l.preco ? falarPreco(l.preco) : '', mudou: comparar({ ...p, quase: true }, l, this.agora()).aviso?.texto ?? '' };
  }

  async criar(url: string, espera: Espera, mais: { limite?: number; texto?: string; nome?: string; cada?: number }, sinal: AbortSignal): Promise<PaginaVigiada> {
    if (!this.o.ligada()) throw new ErroFerramenta(SEM_INTERNET);
    const igual = this.lista.find((p) => mesmoEndereco(p.url) === mesmoEndereco(url) && p.espera === espera && p.texto === mais.texto);
    const sobra = this.lista.length >= MAX_PAGINAS ? this.lista.find((p) => p.parada) : undefined;
    if (!igual && !sobra && this.lista.length >= MAX_PAGINAS) throw new ErroFerramenta(`Já estou de olho em ${MAX_PAGINAS} páginas. Tire uma antes.`);
    // A primeira conexão com um site às vezes cai, e a segunda passa.
    const l = await this.o.ler(url, sinal).catch(async (e: unknown) => {
      if (sinal.aborted || !(e instanceof ErroFerramenta) || !e.message.startsWith('Não consegui abrir')) throw e;
      await this.respirar();
      return this.o.ler(url, sinal);
    });
    if (espera === 'preco' && !l.preco) throw new ErroFerramenta('Abri a página, mas não achei o preço nela. Alguns sites só mostram o preço depois de carregar, e esses eu não consigo vigiar.');
    if (espera === 'preco' && mais.limite !== undefined && l.preco!.centavos <= mais.limite) throw new ErroFerramenta(`Nem precisa esperar: agora está por ${falarPreco(l.preco!)}.`);
    if (espera === 'voltar' && l.disponivel === null) throw new ErroFerramenta('Essa página não diz se tem estoque de um jeito que eu leia. Me diga o que está escrito nela, como "indisponível", e eu aviso quando sumir.');
    if (espera === 'voltar' && l.disponivel) throw new ErroFerramenta('Nem precisa esperar: a página diz que tem estoque agora.');
    const ja = (t: string): boolean => normalizar(l.texto).includes(normalizar(t));
    if (espera === 'aparecer' && ja(mais.texto!)) throw new ErroFerramenta(`"${mais.texto}" já está na página agora.`);
    if (espera === 'sumir' && !ja(mais.texto!)) throw new ErroFerramenta(`Não achei "${mais.texto}" na página, então não tenho como ver isso sumir.`);
    if (espera === 'mudar' && l.texto.length < 80) throw new ErroFerramenta('Quase não tem texto nessa página que eu consiga ler, então eu não veria a mudança.');
    let outra: Leitura | undefined;
    if (espera === 'mudar') { await this.respirar(); outra = await this.o.ler(url, sinal).catch(() => undefined); }
    if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
    const agora = this.agora(), cada = esperaValida(mais.cada ?? 60);
    const p = comecar({
      id: igual?.id ?? novoId(), nome: linha(mais.nome || l.titulo, 80) || new URL(url).hostname, url, espera, cada, criadaEm: agora.toISOString(), olhadaEm: agora.toISOString(), proxima: daquiA(cada, agora), falhas: 0,
      ...(mais.limite !== undefined ? { limite: mais.limite } : {}), ...(mais.texto ? { texto: mais.texto } : {}),
    }, l, outra);
    this.trocar([...this.itens.filter((x) => x.id !== p.id && (igual || x.id !== sobra?.id)), p]);
    return p;
  }

  tirar(alvo = ''): PaginaVigiada[] {
    const quer = normalizar(alvo).trim(), site = mesmoEndereco(alvo);
    const palavras = quer.split(/[^\p{L}\p{N}]+/u).filter((x) => x && !/^(?:[oa]|d[eoa]|n[oa]|uma?|del[ea]|ess[ea]|aquel[ea]|pagina|site|preco|valor)s?$/.test(x));
    const saem = this.lista.filter((p) => palavras.every((x) => normalizar(p.nome).includes(x)) || p.id === alvo || normalizar(p.nome).includes(quer) || new URL(p.url).hostname.includes(quer) || (site !== null && mesmoEndereco(p.url) === site));
    if (saem.length) this.trocar(this.itens.filter((p) => !saem.includes(p)));
    return saem;
  }

  /** Uma página por vez, a que espera há mais tempo. */
  async tique(): Promise<void> {
    if (this.olhando || !this.o.ligada()) return;
    const agora = this.agora(), p = this.lista.filter((x) => !x.parada && Date.parse(x.proxima) <= agora.getTime()).sort((a, b) => a.proxima.localeCompare(b.proxima))[0];
    if (!p) return;
    this.olhando = true;
    try {
      const r = await this.o.ler(p.url, AbortSignal.timeout(20_000)).then((l) => comparar(p, l, agora), (e: unknown) => falhou(p, e instanceof ErroFerramenta ? e.message : 'a página não abriu.', agora));
      // A pessoa pode ter mandado parar enquanto eu olhava.
      if (!this.lista.some((x) => x.id === p.id && x.criadaEm === p.criadaEm)) return;
      this.trocar(this.itens.map((x) => (x.id === p.id ? r.pagina : x)));
      if (r.aviso) this.o.avisar({ titulo: r.aviso.certo ? 'De olho na página' : 'Não consigo ler a página', ...r.aviso });
    } finally { this.olhando = false; }
  }
}

/** O que a tela mostra. O texto da página fica no servidor. */
export interface PaginaNaTela { nome: string; id: string; url: string; texto: string; /** O último aviso que ela deu. */ avisou?: { texto: string; quando: string }; /** Quando ele olha de novo, e de quanto em quanto tempo. Sem isto, parou. */ proxima?: string; cada?: string }
const comMaiuscula = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export const paginasNaTela = (l: readonly PaginaVigiada[]): PaginaNaTela[] => l.map((p) => ({
  id: p.id, nome: p.nome, url: p.url, ...(p.ultimoAviso ? { avisou: p.ultimoAviso } : {}), ...(p.parada ? {} : { proxima: p.proxima, cada: cadaDito(p.cada) }),
  texto: p.parada === 'cumprida' ? p.ultimoAviso?.texto ?? 'Chegou no que você queria.' : p.parada ? `Parei: não consegui ler. ${p.motivo ?? ''}`.trim() : `${p.espera === 'preco' && p.preco ? `${falarPreco(p.preco)} agora. ` : ''}${comMaiuscula(`aviso ${esperaDita(p)}`)}${p.falhas ? '. A última leitura falhou, vou tentar de novo' : ''}`,
}));
export const falarPagina = (p: PaginaVigiada): string => (p.parada === 'cumprida' ? `${p.nome}, que já chegou no que você queria` : p.parada ? `${p.nome}, mas parei porque não consegui ler` : `${p.nome}, ${esperaDita(p)}${p.espera === 'preco' && p.preco ? ` (agora ${falarPreco(p.preco)})` : ''}`);

export function ferramentaDeVigiarPagina(paginas: PaginasVigiadas): Ferramenta {
  return {
    nome: 'vigiar_pagina', titulo: 'Vigiar uma página', sai: true, grupo: 'pc', nivel: 'livre',
    descricao: 'Avisa quando o preço baixar, o produto voltar ao estoque ou uma página mudar. Sem o endereço, ache antes.',
    parametros: esquema({
      url: { type: 'string', description: 'Endereço completo', maxLength: 2000 },
      espera: { type: 'string', description: 'O que esperar', enum: [...ESPERAS] },
      limite: { type: 'number', description: 'Preço: este valor ou menos' },
      texto: { type: 'string', description: 'Que aparece ou some', maxLength: 120 },
      minutos: { type: 'number', description: 'Entre olhadas. Padrão: 60' },
    }, ['url', 'espera']),
    detalhe: (a) => `${enderecoSeguro(String(a.url))?.href ?? String(a.url)}\n\n${cadaDito(esperaValida(Number(a.minutos ?? 60)))}`,
    // Este endereço seria aberto muitas vezes sem ninguém olhando: o que não veio da pessoa, ela confere.
    exigeSempre: (a, _config, quando) => {
      if (!quando.externo) return null;
      const alvo = mesmoEndereco(String(a.url));
      return alvo && (quando.vistos.has(alvo) || enderecosNoTexto(quando.pedido).some((e) => mesmoEndereco(e) === alvo)) ? null : ENDERECO_ESTRANHO;
    },
    executar: async (a, ctx) => {
      const u = enderecoSeguro(String(a.url)), espera = a.espera as Espera, texto = linha(String(a.texto ?? ''), 120), limite = Number(a.limite);
      if (!u) throw new ErroFerramenta('Esse endereço não parece válido.');
      if ((espera === 'aparecer' || espera === 'sumir') && texto.length < 2) throw new ErroFerramenta('Que texto eu devo procurar na página?');
      const p = await paginas.criar(u.href, espera, { ...(espera === 'preco' && limite > 0 ? { limite: Math.round(limite * 100) } : {}), ...(espera === 'aparecer' || espera === 'sumir' ? { texto } : {}), ...(a.minutos !== undefined ? { cada: Number(a.minutos) } : {}) }, ctx.sinal);
      const pediuMenos = Number(a.minutos) > 0 && Number(a.minutos) < MENOR_ESPERA ? ` Menos que isso incomoda o site.` : '';
      return {
        texto: `Certo, vou olhar ${cadaDito(p.cada)} e te aviso ${esperaDita(p)}.${pediuMenos}${p.espera === 'preco' ? ` Agora está por ${falarPreco(p.preco!)}${p.preco!.certo ? '' : ', que é o primeiro preço da página: me diga se for outro'}.` : ''}`,
        resumo: `${p.nome}, ${esperaDita(p)}`, externo: true, fontes: [{ titulo: p.nome, endereco: p.url }],
        desfazer: () => (paginas.tirar(p.id).length ? 'Pronto, parei de olhar a página.' : 'Eu já não estava olhando essa página.'),
      };
    },
  };
}
