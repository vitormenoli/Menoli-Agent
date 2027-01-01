import { esquema } from '../esquema';
import { normalizar } from '../texto';
import { falarPagina, type PaginasVigiadas } from './paginasVigiadas';
import { ErroFerramenta, type Ferramenta } from './registro';

export type TipoVigia = 'programa' | 'download' | 'arquivo';

/** Algo que está acontecendo no PC. `olhar` devolve o que falar quando termina. */
export interface Vigiado {
  nome: string;
  /** O nome veio do disco, não da pessoa: para a IA, é conteúdo de fora. */
  descoberto?: boolean;
  /** `passou` é o tempo desde a última olhada, sem contar o tempo em que o PC dormiu. */
  olhar(passou: number): Promise<{ texto: string; certo: boolean } | null>;
}

/** Quem sabe achar o que vigiar neste PC. */
export interface Olheiro { achar(tipo: TipoVigia, alvo: string): Promise<Vigiado> }

export interface AvisoVigia { titulo: string; texto: string; certo: boolean }

const MAXIMO = 10;
const PRAZO_MS = 24 * 3_600_000;
const PASSO_MS = 5000;

/** Guarda o que está sendo vigiado. Vale enquanto o assistente estiver aberto. */
export class Vigia {
  private itens: Array<{ v: Vigiado; desde: number; tipo: TipoVigia }> = [];
  private olhando = false;
  private ultima = 0;

  constructor(private readonly olheiro: Olheiro, private readonly avisar: (a: AvisoVigia) => void, private readonly relogio: () => number = Date.now) {}

  get lista(): ReadonlyArray<{ v: Vigiado; tipo: TipoVigia }> { return this.itens; }

  async criar(tipo: TipoVigia, alvo: string): Promise<Vigiado> {
    const v = await this.olheiro.achar(tipo, alvo);
    if (this.itens.some((i) => i.tipo === tipo && i.v.nome === v.nome)) throw new ErroFerramenta('Já estou de olho nisso.');
    if (this.itens.length >= MAXIMO) throw new ErroFerramenta(`Já estou de olho em ${MAXIMO} coisas. Tire uma antes.`);
    this.itens.push({ v, tipo, desde: this.relogio() });
    return v;
  }

  tirar(alvo = ''): Vigiado[] {
    const quer = normalizar(alvo);
    const saem = this.itens.filter((i) => !quer || normalizar(i.v.nome).includes(quer) || i.tipo === quer).map((i) => i.v);
    this.itens = this.itens.filter((i) => !saem.includes(i.v));
    return saem;
  }

  /** Olha uma vez em tudo. Chamada em intervalos, nunca duas ao mesmo tempo. */
  async tique(): Promise<void> {
    if (this.olhando) return;
    const agora = this.relogio();
    if (!this.itens.length) { this.ultima = agora; return; }
    this.olhando = true;
    // Se o PC dormiu, um arquivo parado esse tempo todo não quer dizer que terminou.
    const passou = Math.min(Math.max(0, agora - this.ultima), PASSO_MS * 2);
    this.ultima = agora;
    try {
      for (const i of [...this.itens]) {
        const fim = await i.v.olhar(passou).catch(() => null);
        // A pessoa pode ter mandado parar enquanto eu olhava.
        if (!this.itens.includes(i)) continue;
        const cansou = !fim && agora - i.desde > PRAZO_MS;
        if (!fim && !cansou) continue;
        this.itens = this.itens.filter((x) => x !== i);
        this.avisar(fim ? { titulo: fim.certo ? 'Terminou' : 'Parou', ...fim } : { titulo: 'Parei de olhar', texto: `Faz um dia que estou de olho em ${i.v.nome} e ainda não terminou, então parei.`, certo: false });
      }
    } finally { this.olhando = false; }
  }
}

const OQUE: Record<TipoVigia, string> = { programa: 'fechar', download: 'terminar', arquivo: 'terminar' };

export function ferramentasDeVigia(vigia: Vigia, paginas?: PaginasVigiadas): Ferramenta[] {
  return [
    {
      nome: 'vigiar', titulo: 'Avisar quando terminar', grupo: 'pc', nivel: 'livre',
      descricao: 'Avisa quando algo que já está acontecendo no PC terminar, só se pedirem. "programa": quando fechar (alvo: o nome). "download": os downloads do navegador (sem alvo). "arquivo": render, exportação ou gravação (alvo: arquivo ou pasta, se disserem); o editor não fecha quando o render acaba.',
      parametros: esquema({
        tipo: { type: 'string', description: 'O que vigiar', enum: ['programa', 'download', 'arquivo'] },
        alvo: { type: 'string', description: 'O programa, o arquivo ou a pasta que a pessoa disse', maxLength: 500 },
      }, ['tipo']),
      executar: async (a) => {
        const tipo = a.tipo as TipoVigia;
        const alvo = String(a.alvo ?? '').trim();
        if (tipo === 'programa' && !alvo) throw new ErroFerramenta('Qual programa?');
        const v = await vigia.criar(tipo, alvo);
        return {
          texto: `Certo, estou de olho em ${v.nome} e te aviso quando ${OQUE[tipo]}.`, ...(v.descoberto ? { externo: true } : {}),
          desfazer: () => (vigia.tirar(v.nome).length ? 'Pronto, parei de olhar.' : 'Isso já tinha terminado.'),
        };
      },
    },
    {
      nome: 'ver_vigias', titulo: 'Ver o que estou vigiando', grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Diz o que você está vigiando, no PC e em páginas da internet.',
      parametros: esquema(),
      executar: () => {
        const tudo = [...vigia.lista.map((i) => i.v.nome), ...(paginas?.lista ?? []).map(falarPagina)];
        return {
          texto: tudo.length ? `Estou de olho em: ${tudo.join('; ')}.` : 'Não estou de olho em nada agora.',
          ...(paginas?.lista.length || vigia.lista.some((i) => i.v.descoberto) ? { externo: true } : {}),
        };
      },
    },
    {
      nome: 'parar_de_vigiar', titulo: 'Parar de vigiar', grupo: 'pc', nivel: 'livre',
      descricao: 'Para de vigiar algo, ou tudo se não disser o quê.',
      parametros: esquema({ alvo: { type: 'string', description: 'O que parar de vigiar. Sem isto, para tudo', maxLength: 200 } }),
      executar: (a) => {
        const alvo = String(a.alvo ?? ''), n = vigia.tirar(alvo).length + (paginas?.tirar(alvo).length ?? 0);
        return { texto: n ? `Pronto, parei de olhar${n > 1 ? ` ${n} coisas` : ''}.` : 'Não estava de olho nisso.' };
      },
    },
  ];
}
