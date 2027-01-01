import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, join, sep } from 'node:path';
import { acharComando, barraDoComando, lerComandoDoProjeto, MAX_COMANDOS, preencherComando, type ComandoDoProjeto } from '../nucleo/comandosDoProjeto';

const MAX_ARQUIVO = 200_000;
/** Quanto tempo a lista vale antes de olhar a pasta de novo. */
const VALE_MS = 10_000;
/** Onde outros programas guardam pedidos prontos. Nas habilidades, cada pasta tem um SKILL.md. */
const COMANDOS = ['.menoli/commands', '.claude/commands'];
const HABILIDADES = ['.menoli/skills', '.claude/skills'];

interface Achado extends ComandoDoProjeto { arquivo: string; raiz: string; habilidade: boolean }

/** O caminho real, só quando ele continua dentro da pasta: um atalho para fora não conta. */
async function dentro(raiz: string, caminho: string): Promise<string> {
  const real = await realpath(caminho).catch(() => '');
  return real.startsWith(raiz.endsWith(sep) ? raiz : raiz + sep) ? real : '';
}
async function ler(raiz: string, caminho: string): Promise<ReturnType<typeof lerComandoDoProjeto>> {
  const real = await dentro(raiz, caminho);
  if (!real) return null;
  const e = await stat(real).catch(() => null);
  return e?.isFile() && e.size <= MAX_ARQUIVO ? lerComandoDoProjeto(await readFile(real, 'utf8').catch(() => '')) : null;
}

async function olhar(pasta: string): Promise<Achado[]> {
  const raiz = await realpath(pasta).catch(() => '');
  if (!raiz) return [];
  const arquivos: Array<{ nome: string; arquivo: string; habilidade: boolean }> = [];
  const itens = async (onde: string) => ((await dentro(raiz, onde)) ? (await readdir(onde, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name)) : []);
  for (const c of COMANDOS) {
    for (const x of await itens(join(raiz, c))) {
      if (extname(x.name).toLowerCase() === '.md') arquivos.push({ nome: x.name.slice(0, -3), arquivo: join(raiz, c, x.name), habilidade: false });
      // Uma pasta dentro da outra junta os comandos do mesmo assunto.
      else if (x.isDirectory()) for (const y of await itens(join(raiz, c, x.name))) if (extname(y.name).toLowerCase() === '.md') arquivos.push({ nome: `${x.name}/${y.name.slice(0, -3)}`, arquivo: join(raiz, c, x.name, y.name), habilidade: false });
    }
  }
  for (const h of HABILIDADES) for (const x of await itens(join(raiz, h))) if (x.isDirectory()) arquivos.push({ nome: x.name, arquivo: join(raiz, h, x.name, 'SKILL.md'), habilidade: true });
  const saida: Achado[] = [];
  const usadas = new Set<string>();
  for (const a of arquivos) {
    if (saida.length >= MAX_COMANDOS) break;
    const lido = await ler(raiz, a.arquivo);
    const barra = lido ? barraDoComando(a.nome, usadas) : '';
    if (!lido || !barra) continue;
    usadas.add(barra);
    saida.push({ barra, descricao: lido.descricao, pede: lido.pede, arquivo: a.arquivo, raiz, habilidade: a.habilidade });
  }
  return saida;
}

/** Os comandos que a pasta de cada projeto traz. Guarda a lista por pouco tempo, para a tela não reler o disco toda hora. */
export class ComandosDoProjeto {
  private readonly vistos = new Map<string, { quando: number; lista: Achado[] }>();
  private readonly olhando = new Map<string, Promise<void>>();

  constructor(private readonly mudou: () => void = () => {}, private readonly agora: () => number = Date.now, private readonly pode: (pasta: string) => Promise<boolean> = async () => true) {}

  /** O que já se sabe desta pasta. Se ficou velho, olha de novo por trás e avisa quando mudar. */
  lista(pasta: string): ComandoDoProjeto[] {
    if (!pasta) return [];
    const visto = this.vistos.get(pasta);
    if (!visto || this.agora() - visto.quando > VALE_MS) void this.carregar(pasta);
    return (visto?.lista ?? []).map(({ barra, descricao, pede }) => ({ barra, descricao, pede }));
  }

  /** Olha a pasta agora. */
  carregar(pasta: string): Promise<void> {
    if (!pasta) return Promise.resolve();
    const ja = this.olhando.get(pasta);
    if (ja) return ja;
    const feito = (async () => {
      const antes = this.vistos.get(pasta)?.lista ?? [];
      const lista = await this.pode(pasta) ? await olhar(pasta).catch(() => []) : [];
      this.vistos.delete(pasta);
      this.vistos.set(pasta, { quando: this.agora(), lista });
      if (this.vistos.size > 20) this.vistos.delete(this.vistos.keys().next().value!);
      if (JSON.stringify(antes) !== JSON.stringify(lista)) this.mudou();
    })().finally(() => this.olhando.delete(pasta));
    this.olhando.set(pasta, feito);
    return feito;
  }

  /** O texto é lido de novo na hora de usar: o arquivo pode ter mudado. */
  achar(texto: string, pastas: readonly string[]): { comando: ComandoDoProjeto; resto: string; abrir(): Promise<string | null> } | null {
    for (const pasta of pastas) {
      const x = acharComando(texto, this.vistos.get(pasta)?.lista ?? []);
      if (!x) continue;
      const { arquivo, raiz, habilidade } = x.comando;
      return { ...x, abrir: async () => {
        const lido = await ler(raiz, arquivo);
        if (!lido) return null;
        return [preencherComando(lido.texto, x.resto), habilidade ? `(Os outros arquivos que este guia cita ficam em ${dirname(arquivo)})` : '', /!`[^`]+`/.test(lido.texto) ? '(O que está entre !` e ` é um comando de terminal que não rodou. Se precisar do resultado, peça para rodar.)' : ''].filter(Boolean).join('\n\n');
      } };
    }
    return null;
  }
}
