import { aplicarCopia, CopiaInvalida, falarContagem, lerCopia, montarCopia, type Copia, type ModoDeVolta } from '../../nucleo/copia';
import type { Deposito } from '../../nucleo/deposito';
import { quandoFoi, type CofreDeCopias, type ResumoCopia } from '../../nucleo/ferramentas/copias';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import { diaLocal } from '../../nucleo/rotinas';
import type { Ponte } from './ponte';

const NOME = /^menoli-backup-\d{4}-\d\d-\d\d-\d{6}(-auto|-antes)?\.json$/;
const FICAM = { automatica: 7, antes: 3 } as const;
const tipoDe = (nome: string): ResumoCopia['tipo'] => (nome.endsWith('-auto.json') ? 'automatica' : nome.endsWith('-antes.json') ? 'antes' : 'pedida');
const dois = (n: number) => String(n).padStart(2, '0');

/** Os backups ficam dentro do aplicativo e somem se ele for desinstalado, então a tela oferece salvar fora. O que a pessoa pediu nunca é apagado sozinho. */
export class CopiasNoAparelho implements CofreDeCopias {
  lista: ResumoCopia[] = [];
  private fila: Promise<unknown> = Promise.resolve();

  constructor(private readonly ponte: Ponte, private readonly deposito: Deposito, private readonly versao: string, private readonly mudou: () => void) {}

  private naVez<T>(fn: () => Promise<T>): Promise<T> { const p = this.fila.then(fn, fn); this.fila = p.catch(() => undefined); return p; }

  fazer(): ReturnType<CofreDeCopias['fazer']> { return this.naVez(async () => ({ copia: await this.criar('pedida'), onde: 'Ele fica dentro do aplicativo. Para guardar fora do celular, abra Configurações, na aba Memória, e toque em Salvar.' })); }

  private async criar(tipo: ResumoCopia['tipo']): Promise<ResumoCopia> {
    const agora = new Date();
    const c = montarCopia(this.deposito, this.versao, agora);
    const texto = JSON.stringify(c, null, 1);
    const nome = `menoli-backup-${diaLocal(agora)}-${dois(agora.getHours())}${dois(agora.getMinutes())}${dois(agora.getSeconds())}${{ pedida: '', automatica: '-auto', antes: '-antes' }[tipo]}.json`;
    try { await this.ponte.pedir('guardar', { nome, texto }); } catch { throw new ErroFerramenta('Não consegui gravar o backup. Veja se tem espaço no celular.'); }
    const copia: ResumoCopia = { nome, criadoEm: c.criadoEm, bytes: new Blob([texto]).size, tipo, contagem: c.contagem };
    this.lista = [copia, ...this.lista.filter((x) => x.nome !== nome)];
    if (tipo !== 'pedida') for (const velha of this.lista.filter((x) => x.tipo === tipo).slice(FICAM[tipo])) {
      await this.ponte.pedir('apagar', { nome: velha.nome }).catch(() => undefined);
      this.lista = this.lista.filter((x) => x !== velha);
    }
    this.mudou();
    return copia;
  }

  async reler(): Promise<void> {
    const lidas: ResumoCopia[] = [];
    for (const nome of (await this.ponte.pedir<string[]>('arquivos')).filter((n) => NOME.test(n))) {
      try {
        const texto = await this.baixar(nome);
        const { criadoEm, contagem } = lerCopia(texto);
        lidas.push({ nome, criadoEm, contagem, bytes: new Blob([texto]).size, tipo: tipoDe(nome) });
      } catch { /* estragado: não aparece na lista */ }
    }
    this.lista = lidas.sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
    this.mudou();
  }
  async listar(): Promise<ResumoCopia[]> { return this.lista; }

  async baixar(nome: string): Promise<string> {
    const texto = NOME.test(nome) ? await this.ponte.pedir<string | null>('ler', { nome }) : null;
    if (texto === null) throw new ErroFerramenta('Não achei esse backup.');
    return texto;
  }
  voltar(nome: string, modo: ModoDeVolta): Promise<string> { return this.naVez(async () => this.aplicar(lerCopia(await this.baixar(nome)), modo, false)); }
  voltarDeArquivo(texto: string, modo: ModoDeVolta): Promise<string> {
    return this.naVez(() => { try { return this.aplicar(lerCopia(texto), modo, true); } catch (e) { if (e instanceof CopiaInvalida) throw new ErroFerramenta(e.message); throw e; } });
  }
  private async aplicar(c: Copia, modo: ModoDeVolta, deFora: boolean): Promise<string> {
    // Sem a cópia de segurança, nada muda.
    await this.criar('antes');
    aplicarCopia(this.deposito, c, modo, new Date(), deFora);
    return `${modo === 'trocar' ? 'Voltei para' : 'Juntei'} o backup de ${quandoFoi(c.criadoEm)}, com ${falarContagem({ ...c.contagem, miniapps: 0 })}.${c.miniapps?.length ? ' Os miniapps só abrem no PC.' : ''}${deFora && c.rotinas.some((r) => r.hora || r.gatilho) ? ' As rotinas que rodam sozinhas voltaram pausadas.' : ''} O que tinha antes ficou guardado na lista de backups.`;
  }

  /** Um por dia, só se tiver algo para guardar. */
  async diaria(): Promise<void> {
    const hoje = `menoli-backup-${diaLocal(new Date())}`;
    if (!this.deposito.ler().config.copias.automatica || this.lista.some((c) => c.tipo === 'automatica' && c.nome.startsWith(hoje))) return;
    if (Object.values(montarCopia(this.deposito, this.versao, new Date()).contagem).every((n) => !n)) return;
    await this.naVez(() => this.criar('automatica'));
  }

  async conferirPasta(): Promise<string> { throw new ErroFerramenta('No celular o backup fica dentro do aplicativo. Para guardar fora, use Salvar em Configurações, na aba Memória.'); }
  async mudarPasta(): Promise<void> { await this.conferirPasta(); }
}
