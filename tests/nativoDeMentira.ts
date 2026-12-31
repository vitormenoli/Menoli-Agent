import { Canal } from '../src/celular/ponte';

type Args = Record<string, any>;
const NEGA = (motivo: string) => Object.assign(new Error(motivo), { motivo });

/** O lado do aplicativo, sem celular: guarda arquivos e chaves, e anota tudo que a página pediu. */
export class NativoDeMentira {
  readonly arquivos = new Map<string, string>();
  readonly chaves = new Map<string, { origem: string; valor: string }>();
  readonly pedidos: Array<{ f: string; a: Args }> = [];
  avisos: Args[] = [];
  avisados: string[] = [];
  sobre: Args = { app: '0.5.0', sistema: 'android', versao: 'Android 16', microfone: true, avisos: true, horaCerta: true, mao: 'ligada', ouvido: true };
  apps = [{ nome: 'YouTube', pacote: 'com.google.android.youtube' }, { nome: 'WhatsApp', pacote: 'com.whatsapp' }];
  /** Quem responde na internet. */
  rede: (p: { url: string; metodo: string; cabecalhos: Record<string, string>; corpo?: string; publico?: boolean }) => { status: number; cabecalhos?: Record<string, string>; corpo?: string } = () => { throw NEGA('falhou'); };
  /** Uma função daqui passa na frente da resposta pronta. */
  funcoes: Record<string, (a: Args) => unknown> = {};
  readonly canal = new Canal((t) => void this.atender(JSON.parse(t) as { id: number; f: string; a: Args }));

  mandar(ev: string, d?: unknown): void { this.canal.receber(JSON.stringify({ ev, d })); }
  pediu(f: string): Args[] { return this.pedidos.filter((p) => p.f === f).map((p) => p.a); }

  private async atender({ id, f, a }: { id: number; f: string; a: Args }): Promise<void> {
    this.pedidos.push({ f, a });
    await null;
    try { this.canal.receber(JSON.stringify({ id, ok: true, r: (await this.fazer(f, a)) ?? null })); } catch (e) { this.canal.receber(JSON.stringify({ id, ok: false, erro: (e as { motivo?: string }).motivo ?? 'falhou' })); }
  }

  private fazer(f: string, a: Args): unknown {
    if (this.funcoes[f]) return this.funcoes[f](a);
    switch (f) {
      case 'sobre': return this.sobre;
      case 'ler': return this.arquivos.get(a.nome) ?? null;
      case 'guardar': return void this.arquivos.set(a.nome, a.texto);
      case 'arquivos': return [...this.arquivos.keys()];
      case 'apagar': return void this.arquivos.delete(a.nome);
      case 'chaves': return [...this.chaves].map(([id, c]) => ({ id, origem: c.origem }));
      case 'chave': return void (a.valor ? this.chaves.set(a.id, { origem: a.origem, valor: a.valor }) : this.chaves.delete(a.id));
      case 'avisos': this.avisos = a.lista; return;
      case 'avisados': return this.avisados.splice(0);
      case 'apps': return this.apps;
      case 'estado': return { bateria: 72, carregando: true, rede: 'wifi', ramUsada: 3e9, ramTotal: 8e9, discoLivre: 40e9, discoTotal: 128e9, ligadoHa: 7200 };
      case 'vozes': return [{ id: 'pt-br-x-afs', nome: '', lang: 'pt-BR', local: true }, { id: 'pt-br-x-net', nome: '', lang: 'pt-BR', local: false }];
      case 'buscar': return this.buscar(a);
      default: return null;
    }
  }

  private buscar(a: Args): unknown {
    // A chave de verdade só entra aqui, e só no endereço dela.
    const cabecalhos = Object.fromEntries(Object.entries(a.cabecalhos as Record<string, string>).map(([k, v]) => [k, v.replace(/\{\{chave ([\w-]+)\}\}/g, (_t, id: string) => {
      const c = this.chaves.get(id);
      if (!c || c.origem !== new URL(a.url).origin) throw NEGA('chave');
      return c.valor;
    })]));
    const r = this.rede({ url: a.url, metodo: a.metodo, cabecalhos, corpo: a.corpo, publico: a.publico });
    queueMicrotask(() => { if (r.corpo) this.mandar('rede', { n: a.n, b: btoa(String.fromCharCode(...new TextEncoder().encode(r.corpo))) }); this.mandar('rede', { n: a.n, fim: true }); });
    return { status: r.status, cabecalhos: r.cabecalhos ?? { 'content-type': 'application/json' } };
  }
}
