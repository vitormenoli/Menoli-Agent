import { lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { aplicarCopia, CopiaInvalida, falarContagem, lerCopia, montarCopia, type Copia, type ModoDeVolta } from '../nucleo/copia';
import type { Deposito } from '../nucleo/deposito';
import { quandoFoi, type CofreDeCopias, type ResumoCopia } from '../nucleo/ferramentas/copias';
import type { MiniappNaCopia } from '../nucleo/miniapps';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { diaLocal } from '../nucleo/rotinas';

export const MAX_COPIA = 40 * 1024 * 1024;
const AUTOMATICAS = 14;
const ANTES = 5;
const NOME = /^menoli-backup-\d{4}-\d\d-\d\d-\d{6}(?:-\d+)?(-auto|-antes)?\.json$/;
const FIM = { pedida: '', automatica: '-auto', antes: '-antes' } as const;
const tipoDe = (nome: string): ResumoCopia['tipo'] => (nome.endsWith('-auto.json') ? 'automatica' : nome.endsWith('-antes.json') ? 'antes' : 'pedida');

/** Backups em arquivos JSON. O que a pessoa pediu nunca é apagado: só os automáticos antigos saem. */
export class Copias implements CofreDeCopias {
  lista: ResumoCopia[] = [];
  private lidas = new Map<string, ResumoCopia>();
  private fila: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: {
    pasta: string; deposito: Deposito; versao: string; mudou: () => void; agora?: () => Date;
    conferir: (caminho: string) => Promise<string>; mudarPasta: (caminho: string) => Promise<void>;
    /** As páginas dos miniapps moram em arquivos, longe do depósito. */
    miniapps?: { ler(): Promise<MiniappNaCopia[]>; por(l: MiniappNaCopia[], modo: ModoDeVolta): Promise<{ novos: number; faltaram: string[] }> };
  }) {}

  private agora(): Date { return this.o.agora?.() ?? new Date(); }
  /** Uma coisa de cada vez: um backup no meio de uma restauração sairia misturado. */
  private naVez<T>(fn: () => Promise<T>): Promise<T> { const p = this.fila.then(fn, fn); this.fila = p.catch(() => undefined); return p; }

  fazer(): ReturnType<CofreDeCopias['fazer']> { return this.naVez(() => this.criar('pedida')); }

  private async montar(agora: Date): Promise<Copia> { return montarCopia(this.o.deposito, this.o.versao, agora, await this.o.miniapps?.ler()); }

  private async criar(tipo: ResumoCopia['tipo']): Promise<{ copia: ResumoCopia; onde: string; aviso?: string }> {
    const agora = this.agora();
    const c = await this.montar(agora);
    const texto = JSON.stringify(c, null, 1);
    await mkdir(this.o.pasta, { recursive: true, mode: 0o700 });
    const d2 = (n: number) => String(n).padStart(2, '0');
    const base = `menoli-backup-${diaLocal(agora)}-${d2(agora.getHours())}${d2(agora.getMinutes())}${d2(agora.getSeconds())}`;
    let nome = '';
    for (let i = 0; !nome; i++) {
      const tentativa = `${base}${i ? `-${i + 1}` : ''}${FIM[tipo]}.json`;
      try { await writeFile(join(this.o.pasta, tentativa), texto, { flag: 'wx', mode: 0o600 }); nome = tentativa; } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i > 20) throw new ErroFerramenta('Não consegui gravar o backup. Veja se tem espaço no disco.');
      }
    }
    const copia: ResumoCopia = { nome, criadoEm: c.criadoEm, bytes: Buffer.byteLength(texto), tipo, contagem: c.contagem };
    const fora = this.o.deposito.ler().config.copias.pasta;
    let onde = join(this.o.pasta, nome);
    let aviso: string | undefined;
    if (fora && tipo !== 'antes') {
      try {
        if (!(await stat(fora)).isDirectory()) throw new Error();
        await writeFile(join(fora, nome), texto, { flag: 'wx' });
        onde = join(fora, nome);
        await this.podar(fora, 'automatica', AUTOMATICAS);
      } catch { aviso = `A segunda cópia não foi: não consegui gravar em ${fora}.`; }
    }
    await this.podar(this.o.pasta, 'automatica', AUTOMATICAS);
    await this.podar(this.o.pasta, 'antes', ANTES);
    await this.reler();
    return { copia, onde, ...(aviso ? { aviso } : {}) };
  }

  /** Só tira arquivo com o nome exato que este programa dá, e só dos que ele fez sozinho. */
  private async podar(pasta: string, tipo: 'automatica' | 'antes', ficam: number): Promise<void> {
    const l = (await readdir(pasta).catch(() => [])).filter((n) => NOME.test(n) && tipoDe(n) === tipo).sort().reverse();
    for (const n of l.slice(ficam)) await rm(join(pasta, n), { force: true }).catch(() => undefined);
  }

  async reler(): Promise<void> {
    const nomes = (await readdir(this.o.pasta).catch(() => [])).filter((n) => NOME.test(n));
    const novas = new Map<string, ResumoCopia>();
    for (const nome of nomes) {
      const ja = this.lidas.get(nome);
      if (ja) { novas.set(nome, ja); continue; }
      try {
        const { copia, bytes } = await this.abrir(nome);
        novas.set(nome, { nome, criadoEm: copia.criadoEm, bytes, tipo: tipoDe(nome), contagem: copia.contagem });
      } catch { /* estragado ou de outra versão: não aparece na lista */ }
    }
    this.lidas = novas;
    this.lista = [...novas.values()].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm) || b.nome.localeCompare(a.nome));
    this.o.mudou();
  }
  async listar(): Promise<ResumoCopia[]> { await this.reler(); return this.lista; }

  private async abrir(nome: string): Promise<{ copia: Copia; texto: string; bytes: number }> {
    if (!NOME.test(nome)) throw new ErroFerramenta('Esse backup não existe.');
    const c = join(this.o.pasta, nome);
    const s = await lstat(c).catch(() => null);
    if (!s?.isFile() || s.size > MAX_COPIA) throw new ErroFerramenta('Não achei esse backup.');
    const texto = await readFile(c, 'utf8');
    return { copia: lerCopia(texto), texto, bytes: s.size };
  }
  /** O texto inteiro, para a pessoa salvar onde quiser. */
  async baixar(nome: string): Promise<string> { return (await this.abrir(nome)).texto; }

  voltar(nome: string, modo: ModoDeVolta): Promise<string> { return this.naVez(async () => this.aplicar((await this.abrir(nome)).copia, modo, false)); }
  voltarDeArquivo(texto: string, modo: ModoDeVolta): Promise<string> {
    return this.naVez(() => {
      try { return this.aplicar(lerCopia(texto), modo, true); } catch (e) { if (e instanceof CopiaInvalida) throw new ErroFerramenta(e.message); throw e; }
    });
  }
  private async aplicar(c: Copia, modo: ModoDeVolta, deFora: boolean): Promise<string> {
    // Sem a cópia de segurança, nada muda.
    await this.criar('antes');
    const mini = this.o.miniapps && (c.miniapps || modo === 'trocar') ? await this.o.miniapps.por(c.miniapps ?? [], modo) : { novos: 0, faltaram: [] };
    const novos = aplicarCopia(this.o.deposito, c, modo, this.agora(), deFora) + mini.novos;
    const faltaram = mini.faltaram.length ? ` Não consegui trazer ${mini.faltaram.length === 1 ? 'o miniapp' : 'os miniapps'} ${mini.faltaram.join(', ')}: confira as pastas liberadas.` : '';
    const pausadas = deFora && c.rotinas.some((r) => r.hora || r.gatilho) ? ' As rotinas que rodam sozinhas voltaram pausadas.' : '';
    const parados = deFora && c.objetivos.some((o) => o.estado === 'andando') ? ' Os objetivos também.' : '';
    const como = modo === 'trocar' ? `Voltei para o backup de ${quandoFoi(c.criadoEm)}, com ${falarContagem(c.contagem)}.` : novos ? `Juntei ${novos === 1 ? '1 item' : `${novos} itens`} do backup de ${quandoFoi(c.criadoEm)}.` : `Já tenho tudo que está no backup de ${quandoFoi(c.criadoEm)}.`;
    return `${como}${pausadas || (parados && ' Os objetivos voltaram pausados.')}${pausadas && parados}${faltaram} O que tinha antes ficou guardado na lista de backups.`;
  }

  /** Um por dia, só se tiver algo para guardar. */
  async diaria(): Promise<void> {
    if (!this.o.deposito.ler().config.copias.automatica) return;
    const hoje = diaLocal(this.agora());
    if (this.lista.some((c) => c.tipo === 'automatica' && c.nome.startsWith(`menoli-backup-${hoje}`))) return;
    await this.naVez(async () => {
      if (falarContagem((await this.montar(this.agora())).contagem) === falarContagem({ lembrancas: 0, criados: 0, tarefas: 0, lembretes: 0, compromissos: 0, notas: 0, rotinas: 0, objetivos: 0, pessoas: 0, baralhos: 0, cadernos: 0, paineis: 0, miniapps: 0, formas: 0 })) return;
      const { aviso } = await this.criar('automatica');
      if (aviso) console.warn(`[backup] ${aviso}`);
    });
  }

  async conferirPasta(caminho: string): Promise<string> {
    const c = caminho.trim();
    if (!isAbsolute(c) || /^[\\/]{2}/.test(c)) throw new ErroFerramenta('Preciso do caminho completo de uma pasta deste PC, como "D:\\Backups".');
    const real = await this.o.conferir(c);
    if (!(await stat(real).catch(() => null))?.isDirectory()) throw new ErroFerramenta('Essa pasta não existe. Crie antes e me diga o caminho.');
    return realpath(real);
  }
  mudarPasta(caminho: string): Promise<void> { return this.o.mudarPasta(caminho); }
}
