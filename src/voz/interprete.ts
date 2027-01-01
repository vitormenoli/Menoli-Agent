import { conviteNaLingua, type CodigoDeLingua, type FalaTraduzida } from '../../nucleo/interprete';
import { emFrases } from '../../nucleo/texto';
import { enviar, useEstado } from '../estado';
import { pedirFala, tocarSom } from './fala';
import { SomAoVivo } from './legenda';

/** O fim da voz ainda ecoa na sala. Até passar, o microfone manda silêncio, senão ele traduziria a si mesmo. */
const ECO = 350;
/** Quem está falando termina a frase antes de ele começar. Depois disto, ele fala assim mesmo. */
const MAX_ESPERA = 8000;

/** Fala as traduções, uma de cada vez e na ordem. A próxima frase já vem enquanto a de agora toca. */
class VozDoInterprete {
  private fila: Array<{ texto: string; lingua: string }> = [];
  private corte = new AbortController();
  private tocando: { parar(): void } | null = null;
  private indo = false;
  private calouEm = 0;
  constructor(private readonly token: string) {}

  /** O som dele está saindo agora, ou acabou de sair. */
  get fala(): boolean { return this.tocando !== null || Date.now() - this.calouEm < ECO; }

  falar(texto: string, lingua: string): void {
    this.fila.push(...emFrases(texto).map((t) => ({ texto: t, lingua })));
    if (!this.indo) void this.andar();
  }

  calar(): void {
    this.fila = [];
    this.corte.abort();
    this.corte = new AbortController();
    this.tocando?.parar();
  }

  private esperarVez(signal: AbortSignal): Promise<void> {
    const ocupado = () => useEstado.getState().interpretada.falando;
    if (!ocupado()) return Promise.resolve();
    return new Promise((ok) => {
      const fim = () => { clearTimeout(limite); sair(); signal.removeEventListener('abort', fim); ok(); };
      const limite = window.setTimeout(() => fim(), MAX_ESPERA);
      const sair = useEstado.subscribe(() => { if (!ocupado()) fim(); });
      signal.addEventListener('abort', fim);
    });
  }

  private async andar(): Promise<void> {
    this.indo = true;
    useEstado.setState({ interpreteFala: true });
    const buscar = () => { const f = this.fila.shift(), { signal } = this.corte; return f ? { signal, som: pedirFala(this.token, f.texto, this.cfg(), signal, undefined, f.lingua).catch(() => null) } : null; };
    for (let agora = buscar(); agora; ) {
      const { signal, som: vindo } = agora, som = await vindo;
      agora = buscar();
      if (!signal.aborted) await this.esperarVez(signal);
      if (!signal.aborted) {
        if (som) await new Promise<void>((ok) => { const t = tocarSom(som, () => ok(), this.cfg()?.volume ?? 1); this.tocando = { parar: () => { t.parar(); ok(); } }; });
        else useEstado.setState({ avisoVoz: 'Não consegui falar a tradução. Ela está escrita na tela.' });
      }
      if (this.tocando) this.calouEm = Date.now();
      this.tocando = null;
      // Uma tradução pode ter chegado enquanto esta tocava.
      agora ??= buscar();
    }
    this.indo = false;
    useEstado.setState({ interpreteFala: false });
  }

  private cfg() { return useEstado.getState().retrato?.config.voz ?? null; }
}

let som: SomAoVivo | null = null;
let voz: VozDoInterprete | null = null;
/** Só a tela em que a pessoa clicou ouve e fala. */
let aqui = false;
const ditas = new Map<number, string>();

const linguaDa = (f: FalaTraduzida): string => (f.lado === 'voce' ? useEstado.getState().retrato!.interprete.lingua : 'pt');

export function prepararInterprete(token: string): void {
  const v = voz = new VozDoInterprete(token);
  som = new SomAoVivo(token, { rota: '/interprete', cancelou: 'O intérprete foi cancelado.', ligado: (r) => r.interprete.etapa === 'ligado', calar: () => v.fala, acabou: () => undefined });
  useEstado.subscribe((s, antes) => {
    if (!aqui) return;
    const e = s.retrato?.interprete;
    // A outra pessoa fica sabendo, na língua dela, que pode falar.
    if (e?.etapa === 'ligado' && antes.retrato?.interprete.etapa !== 'ligado' && e.comVoz) v.falar(conviteNaLingua(e.lingua), e.lingua);
    if (s.retrato !== antes.retrato && antes.retrato?.interprete.etapa === 'ligado' && e?.etapa !== 'ligado') { aqui = false; ditas.clear(); return v.calar(); }
    if (e && antes.retrato && e.comVoz !== antes.retrato.interprete.comVoz && !e.comVoz) v.calar();
    if (s.interpretada.falas === antes.interpretada.falas) return;
    for (const f of s.interpretada.falas.slice(-8)) {
      if (!f.traducao || ditas.get(f.id) === f.traducao) continue;
      ditas.set(f.id, f.traducao);
      if (e?.comVoz) v.falar(f.traducao, linguaDa(f));
    }
  });
}

export const calarInterprete = (): void => voz?.calar();
export const repetirTraducao = (f: FalaTraduzida): void => { voz?.calar(); voz?.falar(f.traducao, linguaDa(f)); };
/** Repetir só funciona na tela que tem o som. */
export const interpretaAqui = (): boolean => aqui;

/** Só sai de um clique da pessoa. `para` é a IA que a tela mostrou. */
export async function comecarInterprete(lingua: CodigoDeLingua, comVoz: boolean, para: string): Promise<string> {
  ditas.clear();
  const erro = __DEMO__ ? '' : await som!.abrir('mic');
  if (erro) return erro.replace(' ou escolha o som do PC', '');
  aqui = !__DEMO__;
  enviar({ tipo: 'interprete', fazer: 'comecar', lingua, comVoz, para });
  return '';
}
