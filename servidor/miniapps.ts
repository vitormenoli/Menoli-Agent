import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, open, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { Deposito } from '../nucleo/deposito';
import type { PartesDosMiniapps } from '../nucleo/ferramentas/miniapps';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { lerGuardado, MAX_AVISO, MAX_GUARDADO, MAX_HTML_NA_COPIA, MAX_MINIAPPS, MAX_PERGUNTA, paginaInteira, PERGUNTAS_POR_HORA, PRAZO_DA_PERGUNTA, sistemaDoMiniapp, tituloDaPagina, type Miniapp, type MiniappNaCopia } from '../nucleo/miniapps';
import { daParaVer } from '../nucleo/previa';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { ErroProvedor, type Provedor } from '../nucleo/provedores/tipos';
import { normalizar } from '../nucleo/texto';
import { novoId, type Config } from '../nucleo/tipos';
import { gravarSeguro } from './arquivoSeguro';
import { defeitosDaPagina } from './conferirPagina';
import { acharPaginas } from './ferramentas/previa';
import { existe, nomeLivre } from './ferramentas/mexer';
import type { Lugares } from './lugares';
import type { Previas } from './previa';
import { mesmoNome } from './projetos';

/** O backup inteiro tem limite, e as páginas não podem tirar o lugar do resto. */
const MAX_NA_COPIA = 15_000_000;
const ID = /^[\w-]{4,60}$/;

/** O que cada miniapp guardou, em um arquivo por miniapp, longe da página: trocar a página não apaga nada. */
export class GuardadoDosMiniapps {
  private readonly vistos = new Map<string, Record<string, string>>();
  private readonly relogios = new Map<string, NodeJS.Timeout>();

  constructor(private readonly pasta: string) {}
  private arquivo(id: string): string {
    if (!ID.test(id)) throw new Error('miniapp inválido');
    return join(this.pasta, `${id}.json`);
  }

  ler(id: string): Record<string, string> {
    const tem = this.vistos.get(id);
    if (tem) return tem;
    let dados: Record<string, string> = {};
    try { dados = lerGuardado(readFileSync(this.arquivo(id), 'utf8')) ?? {}; } catch { /* ainda não guardou nada */ }
    this.vistos.set(id, dados);
    return dados;
  }

  /** Um cronômetro guarda a cada segundo. O disco recebe no máximo uma vez por segundo, e a leitura já vê o de agora. */
  gravar(id: string, dados: Record<string, string>): void {
    this.arquivo(id);
    this.vistos.set(id, dados);
    if (this.relogios.has(id)) return;
    const r = setTimeout(() => this.levar(id), 1000);
    r.unref();
    this.relogios.set(id, r);
  }
  private levar(id: string): void {
    clearTimeout(this.relogios.get(id));
    this.relogios.delete(id);
    const dados = this.vistos.get(id);
    if (!dados) return;
    // Um disco cheio não pode derrubar o app: fica na memória, e a próxima mudança tenta de novo.
    try { mkdirSync(this.pasta, { recursive: true, mode: 0o700 }); gravarSeguro(this.arquivo(id), JSON.stringify(dados)); } catch { /* tenta de novo na próxima */ }
  }
  apagar(id: string): void {
    clearTimeout(this.relogios.get(id));
    this.relogios.delete(id);
    this.vistos.delete(id);
    try { rmSync(this.arquivo(id), { force: true }); } catch { /* some na próxima vez */ }
  }
  /** Antes de fechar o app. */
  terminar(): void { for (const id of [...this.relogios.keys()]) this.levar(id); }
}

/**
 * Entra antes do espião da prévia. A página presa não tem `localStorage`: aqui ela ganha um de verdade, que já começa com o que estava
 * guardado. E ganha o `menoli`, que só pede: quem decide é a janela, do lado de fora.
 */
export const espiaoDoMiniapp = (guardado: Record<string, string>): string => `(() => {
  const m = new Map(Object.entries(JSON.parse(${JSON.stringify(JSON.stringify(guardado))})));
  const mandar = (x) => { try { parent.postMessage({ de: 'previa', ...x }, '*'); } catch {} };
  let relogio = 0;
  const levar = () => { clearTimeout(relogio); relogio = 0; mandar({ tipo: 'guardar', texto: JSON.stringify(Object.fromEntries(m)) }); };
  const mudou = () => { if (!relogio) relogio = setTimeout(levar, 40); };
  const cabe = (k, v) => { let n = k.length + v.length; for (const [a, b] of m) if (a !== k) n += a.length + b.length; return n <= ${MAX_GUARDADO}; };
  addEventListener('pagehide', () => { if (relogio) levar(); });
  const casa = { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { k = String(k); v = String(v); if (!cabe(k, v)) throw new DOMException('O miniapp já guardou tudo que cabe.', 'QuotaExceededError'); if (m.get(k) !== v) { m.set(k, v); mudou(); } }, removeItem: (k) => { if (m.delete(String(k))) mudou(); }, clear: () => { if (m.size) { m.clear(); mudou(); } }, key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  // Muita página escreve localStorage.pontos = 3, sem o setItem.
  const loja = new Proxy(casa, {
    get: (t, k) => (k in t || typeof k === 'symbol' ? t[k] : m.get(k)), set: (t, k, v) => { t.setItem(k, v); return true; }, deleteProperty: (t, k) => { t.removeItem(k); return true; }, has: (t, k) => k in t || m.has(k),
    ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (t, k) => (m.has(k) ? { value: m.get(k), writable: true, enumerable: true, configurable: true } : undefined),
  });
  Object.defineProperty(window, 'localStorage', { value: loja });
  const esperando = new Map(); let vez = 0;
  const menoli = Object.freeze({
    avisar: (texto) => mandar({ tipo: 'avisar', texto: String(texto) }),
    perguntar: (texto) => new Promise((ok, nao) => { const n = ++vez; esperando.set(n, [ok, nao]); mandar({ tipo: 'perguntar', vez: n, texto: String(texto) }); }),
  });
  Object.defineProperty(window, 'menoli', { value: menoli });
  addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== parent || !d || d.de !== 'menoli-app') return;
    if (d.tipo === 'cores' && d.cores) for (const [k, v] of Object.entries(d.cores)) document.documentElement.style.setProperty('--' + k, String(v));
    const quem = d.tipo === 'resposta' && esperando.get(d.vez);
    if (quem) { esperando.delete(d.vez); if (d.erro) quem[1](new Error(d.texto)); else quem[0](d.texto); }
  });
  mandar({ tipo: 'cores', texto: '' });
})();
`;

/** O que as ferramentas precisam do disco e da janela. */
export function miniappsNoDisco(o: { deposito: Deposito; lugares: Lugares; previas: Previas; guardado: GuardadoDosMiniapps; criados: (busca: string) => string[]; lixeira: (c: string[]) => Promise<void>; emitir: (m: DoServidor) => void; provar?: PartesDosMiniapps['provar'] }): PartesDosMiniapps {
  const { deposito, lugares, previas } = o;
  const achar = acharPaginas(o), acesso = (): Config => deposito.ler().config;
  const abrir = async (m: Miniapp): Promise<void> => {
    const { caminho } = await lugares.conferir(m.arquivo, acesso());
    o.emitir({ tipo: 'previa', id: '', previa: await previas.abrir(caminho), abrir: true });
  };
  return {
    deposito, guardado: o.guardado, abrir, defeitos: defeitosDaPagina, ...(o.provar ? { provar: o.provar } : {}), mostrar: () => o.emitir({ tipo: 'acompanhar', ver: 'miniapps' }),
    existe: async (arquivo) => stat(arquivo).then((e) => e.isFile(), () => false),
    escrever: async (nome, html) => {
      // Com só algumas pastas liberadas, Documentos pode não ser uma delas.
      const emCasa = async (base: string) => (await lugares.conferir(`${base}/Miniapps/${nome}`, acesso())).caminho;
      const pasta = await nomeLivre(await emCasa('Documentos').catch((e: unknown) => { const outra = acesso().pastasBusca[0]; if (!outra) throw e; return emCasa(outra); }));
      const arquivo = join(pasta, 'index.html'), dados = paginaInteira(html, nome);
      await mkdir(pasta, { recursive: true });
      await writeFile(arquivo, dados, { flag: 'wx' });
      return {
        arquivo, rastro: [{ fez: 'criou', caminho: arquivo }], mudou: { caminho: arquivo, ler: () => ({ antes: null, depois: dados }) },
        desfazer: async () => {
          if (!(await existe(arquivo))) return 'O arquivo já não está mais lá.';
          if (await readFile(arquivo, 'utf8') !== dados) return `A página mudou depois que eu criei, então deixei em ${pasta}.`;
          await o.lixeira([pasta]);
          return 'Mandei a página para a Lixeira.';
        },
      };
    },
    achar: async (pagina, pasta) => {
      const aberta = pagina === 'aberta' || !pagina ? previas.ultima : null;
      if (pagina === 'aberta' && !aberta?.caminho) throw new ErroFerramenta(aberta?.endereco ? 'Essa página é de um projeto que está rodando, e não de um arquivo. Um miniapp precisa ser um arquivo HTML.' : 'Abra a página primeiro, ou diga qual arquivo é.');
      const arquivo = aberta?.caminho || await achar(pagina, acesso(), pasta);
      const { caminho } = await lugares.conferir(arquivo, acesso());
      if (!daParaVer(caminho) || /\.svg$/i.test(caminho)) throw new ErroFerramenta(`Um miniapp é uma página HTML. ${basename(caminho)} não é.`);
      const f = await open(caminho), { buffer, bytesRead } = await f.read(Buffer.alloc(20_000), 0, 20_000, 0).finally(() => f.close());
      const nome = basename(caminho, extname(caminho));
      return { arquivo: caminho, titulo: tituloDaPagina(buffer.toString('utf8', 0, bytesRead)) || (/^index$/i.test(nome) ? basename(dirname(caminho)) : nome) };
    },
  };
}

/** O que vai e volta no backup. Trocar por um de outro dia nunca escreve por cima de uma página: a de agora fica no lugar, e a do backup ganha outra pasta. */
export function miniappsNaCopia({ deposito, guardado, escrever }: Pick<PartesDosMiniapps, 'deposito' | 'escrever'> & { guardado: GuardadoDosMiniapps }): { ler(): Promise<MiniappNaCopia[]>; por(l: MiniappNaCopia[], modo: 'juntar' | 'trocar'): Promise<{ novos: number; faltaram: string[] }> } {
  const pagina = async (arquivo: string): Promise<string> => { const e = await stat(arquivo).catch(() => null); return e?.isFile() && e.size <= 4 * MAX_HTML_NA_COPIA ? readFile(arquivo, 'utf8').catch(() => '') : ''; };
  return {
    ler: async () => {
      const l: MiniappNaCopia[] = [];
      let cabe = MAX_NA_COPIA;
      for (const m of deposito.ler().miniapps) {
        const html = await pagina(m.arquivo), dados = JSON.stringify(guardado.ler(m.id));
        if (!html.trim() || html.length > MAX_HTML_NA_COPIA || (cabe -= html.length + dados.length) < 0) continue;
        l.push({ nome: m.nome, icone: m.icone, criadoEm: m.criadoEm, html, guardado: dados });
      }
      return l;
    },
    por: async (l, modo) => {
      const faltaram: string[] = [], ficam = new Set<string>();
      let novos = 0;
      for (const x of l) {
        const tem = deposito.ler().miniapps.find((m) => normalizar(m.nome) === normalizar(x.nome));
        if (tem) ficam.add(tem.id);
        if (tem && modo === 'juntar') continue;
        try {
          let id = tem?.id;
          if (!tem || await pagina(tem.arquivo) !== x.html) {
            const { arquivo } = await escrever(x.nome, x.html);
            id = tem?.id ?? novoId();
            const novo: Miniapp = { ...(tem ?? { id, criadoEm: x.criadoEm }), nome: x.nome, icone: x.icone, arquivo };
            deposito.mudar((d) => { d.miniapps = tem ? d.miniapps.map((m) => (m.id === id ? novo : m)) : [...d.miniapps, novo].slice(-MAX_MINIAPPS); });
          }
          guardado.gravar(id!, lerGuardado(x.guardado) ?? {});
          ficam.add(id!);
          novos++;
        } catch { faltaram.push(x.nome); }
      }
      // Trocar deixa a lista como no dia do backup. As páginas que saem dela continuam na pasta.
      if (modo === 'trocar') deposito.mudar((d) => { for (const m of d.miniapps) if (!ficam.has(m.id)) guardado.apagar(m.id); d.miniapps = d.miniapps.filter((m) => ficam.has(m.id)); });
      return { novos, faltaram };
    },
  };
}

export const miniappDoArquivo = (lista: readonly Miniapp[], caminho: string): Miniapp | undefined => lista.find((m) => mesmoNome(m.arquivo, caminho));

/** O que um miniapp aberto pede. A página não é de confiança: aqui se confere quem é, quanto pede e se a pessoa deixou. */
export class PedidosDosMiniapps {
  private readonly feitas = new Map<string, number[]>();
  private readonly pensando = new Map<string, AbortController>();
  private readonly avisou = new Map<string, number>();

  constructor(private readonly p: {
    deposito: Deposito; guardado: GuardadoDosMiniapps; emitir(m: DoServidor): void; agora?: () => Date;
    /** Por que a IA não responde agora. Nulo quando responde. */
    impede(): string | null;
    provedor(): Promise<Provedor> | Provedor;
  }) {}

  async tratar(m: Extract<DoCliente, { tipo: 'miniapp' }>, app: Miniapp, responder: (m: DoServidor) => void): Promise<void> {
    const texto = typeof m.texto === 'string' ? m.texto : '', agora = this.p.agora?.() ?? new Date();
    if (m.fazer === 'guardar') { const d = lerGuardado(texto); if (d) this.p.guardado.gravar(app.id, d); return; }
    if (m.fazer === 'avisar') {
      const dito = texto.replace(/\s+/g, ' ').trim().slice(0, MAX_AVISO);
      if (!dito || agora.getTime() - (this.avisou.get(app.id) ?? 0) < 5000) return;
      this.avisou.set(app.id, agora.getTime());
      return this.p.emitir({ tipo: 'aviso', titulo: app.nome, texto: dito, falar: true, tom: 'info' });
    }
    if (m.fazer !== 'perguntar' || !Number.isSafeInteger(m.vez)) return;
    const dizer = (t: string, erro?: true): void => responder({ tipo: 'miniapp_resposta', id: app.id, vez: m.vez!, texto: t, ...(erro ? { erro } : {}) });
    if (!app.ia) return dizer('A pessoa ainda não deixou este miniapp falar com a IA.', true);
    const impede = this.p.impede();
    if (impede) return dizer(impede, true);
    const pergunta = texto.trim().slice(0, MAX_PERGUNTA);
    if (!pergunta) return dizer('A pergunta veio vazia.', true);
    if (this.pensando.has(app.id)) return dizer('Ainda estou respondendo a pergunta anterior.', true);
    const feitas = (this.feitas.get(app.id) ?? []).filter((t) => agora.getTime() - t < 3_600_000);
    if (feitas.length >= PERGUNTAS_POR_HORA) return dizer(`Este miniapp já fez ${PERGUNTAS_POR_HORA} perguntas na última hora. Espere um pouco.`, true);
    this.feitas.set(app.id, [...feitas, agora.getTime()]);
    const controle = new AbortController();
    this.pensando.set(app.id, controle);
    try {
      const sinal = AbortSignal.any([controle.signal, AbortSignal.timeout(PRAZO_DA_PERGUNTA)]);
      // Só o texto da página: sem a memória, sem a conversa e sem nenhuma ação.
      const passo = await (await this.p.provedor()).passo({ sistema: sistemaDoMiniapp(app.nome, agora.toLocaleDateString('pt-BR', { dateStyle: 'full' })), mensagens: [{ papel: 'usuario', texto: pergunta }], ferramentas: [], pensar: 'rapido', sinal, aoTexto: () => undefined });
      const r = passo.texto.trim();
      if (r) dizer(r); else dizer('A IA não respondeu nada. Tente de novo.', true);
    } catch (e) {
      dizer(e instanceof ErroProvedor ? e.message : 'A IA demorou demais ou falhou. Tente de novo.', true);
    } finally { this.pensando.delete(app.id); }
  }
  /** A pessoa tirou a permissão, ou o app está fechando. */
  parar(id?: string): void { for (const [k, c] of this.pensando) if (!id || id === k) c.abort(); }
}
