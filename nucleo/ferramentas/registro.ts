import type { Deposito } from '../deposito';
import type { Args, Esquema } from '../esquema';
import { limparPontas, normalizar } from '../texto';
import type { Config, Nivel } from '../tipos';

export interface Contexto {
  deposito: Deposito;
  agora(): Date;
  sinal: AbortSignal;
}

export interface Resultado {
  /** O que o assistente fala, ou o que a IA lê. */
  texto: string;
  /** Resumo curto para o registro de atividades. Sem isto, usa o começo do texto. */
  resumo?: string;
  /** Conteúdo que veio de fora (arquivo, internet): é dado, nunca ordem. */
  externo?: boolean;
  desfazer?: () => string | Promise<string>;
}

export interface Ferramenta {
  nome: string;
  titulo: string;
  descricao: string;
  parametros: Esquema;
  nivel: Nivel;
  /** Piso de segurança: a pessoa pode deixar mais rígido que isto, nunca mais solto. */
  nivelMinimo?: 'confirmar';
  /** Só consulta. Não entra na trava extra de quando a conversa tem conteúdo externo. */
  soLeitura?: boolean;
  grupo: 'dia' | 'pc' | 'arquivos' | 'agentes' | 'memoria' | 'plugins';
  /** O conteúdo só pode ir para a IA mostrada na confirmação, então o turno não troca de cérebro depois. */
  sigilosa?: boolean;
  /** Frases que chamam a ferramenta sem IA. "clima em {cidade}" preenche o campo cidade. */
  frases?: string[];
  /** Frase mostrada no pedido de confirmação. */
  detalhe?(args: Args, config: Readonly<Config>): string;
  executar(args: Args, ctx: Contexto): Resultado | Promise<Resultado>;
}

export class ErroFerramenta extends Error {}

export class Registro {
  private readonly mapa = new Map<string, Ferramenta>();

  constructor(ferramentas: Ferramenta[] = []) {
    ferramentas.forEach((f) => this.adicionar(f));
  }

  adicionar(f: Ferramenta): void {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(f.nome)) throw new Error(`Nome de ferramenta inválido: ${f.nome}`);
    if (this.mapa.has(f.nome)) throw new Error(`Ferramenta repetida: ${f.nome}`);
    this.mapa.set(f.nome, f);
  }

  /** Procura uma ferramenta pelas frases dela (é assim que plugins funcionam sem IA). */
  porFrase(texto: string): { acao: string; args: Args } | null {
    const limpo = limparPontas(texto.normalize('NFC'));
    const n = normalizar(limpo);
    for (const f of this.mapa.values()) {
      for (const frase of f.frases ?? []) {
        const campos: string[] = [];
        const padrao = normalizar(frase.normalize('NFC')).split(/\{(\w+)\}/).map((p, i) => {
          if (i % 2 === 0) return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          campos.push(p);
          return '(.+)';
        }).join('');
        const m = new RegExp(`^${padrao}$`, 'd').exec(n);
        if (!m) continue;
        const args: Args = {};
        campos.forEach((c, i) => { const [ini, fim] = m.indices![i + 1]!; args[c] = limparPontas(limpo.slice(ini, fim)); });
        return { acao: f.nome, args };
      }
    }
    return null;
  }

  remover(nome: string): void { this.mapa.delete(nome); }
  obter(nome: string): Ferramenta | undefined { return this.mapa.get(nome); }
  todas(): Ferramenta[] { return [...this.mapa.values()]; }

  nivelDe(f: Ferramenta, config: Readonly<Config>): Nivel {
    const escolhido = Object.hasOwn(config.niveis, f.nome) ? config.niveis[f.nome]! : f.nivel;
    return escolhido === 'livre' && f.nivelMinimo ? f.nivelMinimo : escolhido;
  }

  /** O que a IA pode ver. Ferramenta bloqueada nem aparece para ela. */
  paraIa(config: Readonly<Config>): Ferramenta[] {
    return this.todas().filter((f) => this.nivelDe(f, config) !== 'bloqueada');
  }
}
