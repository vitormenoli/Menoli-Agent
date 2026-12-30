import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Esquema } from '../nucleo/esquema';
import type { Ferramenta, Registro, Resultado } from '../nucleo/ferramentas/registro';
import type { ResumoPlugin } from '../nucleo/protocolo';
import { estaDentro } from './caminhos';

interface Achado extends ResumoPlugin { arquivo: string }

/**
 * Plugins são código que a pessoa decidiu confiar: rodam com o mesmo acesso do programa.
 * Por isso a lista vem só do plugin.json, e o código só é carregado depois de ligado.
 */
export class Plugins {
  private carregados = new Map<string, string[]>();
  private erros = new Map<string, string>();

  constructor(private readonly registro: Registro, private readonly pastas: Array<{ pasta: string; origem: 'exemplo' | 'seu' }>) {}

  private achar(): Achado[] {
    const vistos = new Map<string, Achado>();
    for (const { pasta, origem } of this.pastas) {
      if (!existsSync(pasta)) continue;
      for (const id of readdirSync(pasta)) {
        if (!/^[a-z0-9-]{1,40}$/.test(id) || vistos.has(id)) continue;
        try {
          const arquivo = realpathSync(join(pasta, id, 'plugin.mjs'));
          if (!estaDentro(realpathSync(pasta), arquivo)) continue;
          const m = JSON.parse(readFileSync(join(pasta, id, 'plugin.json'), 'utf8')) as Record<string, unknown>;
          vistos.set(id, { id, origem, arquivo, nome: String(m.nome ?? id).slice(0, 60), descricao: String(m.descricao ?? '').slice(0, 300), ligado: false });
        } catch { /* pasta sem plugin válido */ }
      }
    }
    return [...vistos.values()];
  }

  resumo(ligados: string[]): ResumoPlugin[] {
    return this.achar().map(({ arquivo: _a, ...p }) => ({ ...p, ligado: ligados.includes(p.id), ...(this.erros.has(p.id) ? { erro: this.erros.get(p.id)! } : {}) }));
  }

  /** Deixa carregado exatamente o que está ligado na configuração. */
  async ajustar(ligados: string[]): Promise<void> {
    for (const [id, nomes] of this.carregados) {
      if (ligados.includes(id)) continue;
      nomes.forEach((n) => this.registro.remover(n));
      this.carregados.delete(id);
    }
    for (const p of this.achar().filter((x) => ligados.includes(x.id) && !this.carregados.has(x.id))) {
      const nomes: string[] = [];
      this.carregados.set(p.id, nomes);
      try {
        const mod = (await import(pathToFileURL(p.arquivo).href)) as { default?: { ferramentas?: unknown[] } };
        const lista = mod.default?.ferramentas;
        if (!Array.isArray(lista)) throw new Error('o plugin precisa exportar { ferramentas: [...] }');
        for (const cru of lista) {
          const f = montar(p.id, cru);
          this.registro.adicionar(f);
          nomes.push(f.nome);
        }
        this.erros.delete(p.id);
      } catch (e) {
        nomes.forEach((n) => this.registro.remover(n));
        this.carregados.delete(p.id);
        this.erros.set(p.id, e instanceof Error ? e.message.slice(0, 200) : 'erro ao carregar');
      }
    }
  }
}

function montar(plugin: string, cru: unknown): Ferramenta {
  const f = cru as Partial<Ferramenta>;
  if (typeof f?.nome !== 'string' || typeof f.executar !== 'function') throw new Error('cada ferramenta precisa de nome e executar');
  const executar = f.executar;
  const parametros: Esquema = { type: 'object', properties: f.parametros?.properties ?? {}, required: f.parametros?.required ?? [], additionalProperties: false };
  return {
    nome: `${plugin.replace(/-/g, '_')}_${f.nome}`,
    titulo: String(f.titulo ?? f.nome), descricao: String(f.descricao ?? ''), parametros, grupo: 'plugins',
    nivel: f.nivel === 'livre' ? 'livre' : 'confirmar',
    soLeitura: f.soLeitura === true,
    ...(f.nivelMinimo === 'confirmar' ? { nivelMinimo: 'confirmar' as const } : {}),
    ...(typeof f.detalhe === 'function' ? { detalhe: (a, c) => String(f.detalhe!(a, c)) } : {}),
    frases: Array.isArray(f.frases) ? f.frases.filter((x): x is string => typeof x === 'string') : [],
    executar: async (a, ctx) => {
      // O plugin recebe só o necessário; o que ele devolve conta como conteúdo de fora, salvo se disser o contrário.
      const r = (await executar(a, { ...ctx })) as Resultado | string;
      return typeof r === 'string' ? { texto: r, externo: true } : { ...r, texto: String(r?.texto ?? ''), externo: r?.externo !== false };
    },
  };
}
