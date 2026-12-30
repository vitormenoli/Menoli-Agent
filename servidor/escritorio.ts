import { enderecoDoEscritorio, lerEscritorio, type AgenteDoEscritorio } from '../nucleo/escritorio';
import type { Escritorio } from '../nucleo/ferramentas/escritorio';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';

const ESPERA_MS = 4000;
/** O escritório desiste em 3 minutos. */
const ESPERA_RESPOSTA_MS = 190_000;
const MAX_ESTADO = 4 * 1024 * 1024;
const MAX_CONVERSA = 512 * 1024;

const FECHADO = 'O Escritório 3D não está aberto neste PC. Abra ele, ou confira o endereço em Configurações, na aba Arquivos e agentes.';
const PORQUE: Record<string, string> = {
  chat_disabled: 'As conversas estão desligadas no Escritório 3D. Não enviei nada.', disabled: 'As conversas estão desligadas no Escritório 3D. Não enviei nada.',
  unknown_agent: 'Esse agente saiu do escritório. Não enviei nada.', simulated_agent: 'Esse agente é simulado e não responde.',
  unsupported_provider: 'O Escritório 3D ainda não conversa com esse tipo de agente.', no_project: 'Esse agente não tem uma pasta de projeto, então não dá para perguntar.',
  busy: 'O escritório já está respondendo outra pergunta. Tente daqui a pouco.', rate_limited: 'Foram perguntas demais em um minuto. Tente daqui a pouco.',
  cli_not_found: 'O escritório não achou o Claude Code neste PC.', cli_outdated: 'O Claude Code deste PC é antigo demais para isso.', timeout: 'O agente demorou demais para responder.',
};

async function lerAte(r: Response, max: number, aoLer?: (texto: string) => void): Promise<string> {
  const leitor = r.body?.getReader();
  if (!leitor) return '';
  const letras = new TextDecoder();
  let texto = '';
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) return texto + letras.decode();
    total += value.byteLength;
    if (total > max) { await leitor.cancel().catch(() => undefined); throw new ErroFerramenta('O Escritório 3D mandou dados demais.'); }
    texto += letras.decode(value, { stream: true });
    aoLer?.(texto);
  }
}

/** Fala com o Escritório 3D deste PC. Não muda nada nele: lê o estado e, com o clique da pessoa, envia uma pergunta. */
export class EscritorioDoPc implements Escritorio {
  constructor(private readonly o: { endereco: () => string; abrirNavegador: (url: string) => Promise<void>; nomes?: readonly string[] }) {}

  get nomes(): readonly string[] { return this.o.nomes ?? []; }

  async agentes(): Promise<AgenteDoEscritorio[]> {
    await this.conferir();
    return lerEscritorio(await this.json('/api/state'), this.nomes);
  }

  async conversas(): Promise<{ ligadas: boolean; provedores: string[] }> {
    const { token, provedores } = await this.chat();
    return { ligadas: token !== null, provedores };
  }

  async perguntar(chave: string, texto: string, sinal: AbortSignal): Promise<string> {
    const { token } = await this.chat();
    if (!token) throw new ErroFerramenta(PORQUE.chat_disabled!);
    const r = await this.pedir(`/api/chat/${encodeURIComponent(chave)}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-office-chat': token },
      body: JSON.stringify({ message: texto, locale: 'pt-BR' }), signal: AbortSignal.any([sinal, AbortSignal.timeout(ESPERA_RESPOSTA_MS)]),
    });
    try {
      if (!r.ok) {
        const codigo = String((JSON.parse(await lerAte(r, 10_000)) as { error?: unknown }).error);
        throw new ErroFerramenta(PORQUE[codigo] ?? 'O Escritório 3D recusou a pergunta.');
      }
      let resposta: string | null = null;
      for (const linha of (await lerAte(r, MAX_CONVERSA)).split('\n')) {
        if (!linha.trim()) continue;
        const ev = JSON.parse(linha) as { type?: string; text?: unknown; code?: unknown };
        if (ev.type === 'error') throw new ErroFerramenta(PORQUE[String(ev.code)] ?? 'O agente não conseguiu responder.');
        if (ev.type === 'done') resposta = String(ev.text ?? '');
      }
      if (resposta === null) throw new ErroFerramenta('A resposta do agente veio pela metade.');
      return resposta;
    } catch (e) {
      if (e instanceof ErroFerramenta) throw e;
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      throw new ErroFerramenta((e as Error).name === 'TimeoutError' ? PORQUE.timeout! : 'A conversa com o Escritório 3D caiu no meio.');
    }
  }

  async abrir(): Promise<void> {
    await this.conferir();
    await this.o.abrirNavegador(this.base());
  }

  /** A configuração já é conferida ao salvar. Aqui confere de novo, porque é daqui que o pedido sai. */
  private base(): string {
    const e = enderecoDoEscritorio(this.o.endereco());
    if (!e) throw new ErroFerramenta('O endereço do Escritório 3D precisa ser deste PC, como http://127.0.0.1:4317.');
    return e;
  }

  /** Outro programa pode estar nessa porta. */
  private async conferir(): Promise<void> {
    const s = (await this.json('/api/health')) as { name?: unknown } | null;
    if (s?.name !== 'agent-office-3d') throw new ErroFerramenta('O programa que responde nesse endereço não é o Escritório 3D.');
  }

  private async chat(): Promise<{ token: string | null; provedores: string[] }> {
    await this.conferir();
    const c = (await this.json('/api/chat')) as { enabled?: unknown; token?: unknown; providers?: unknown } | null;
    return {
      token: c?.enabled === true && typeof c.token === 'string' && /^[\w-]{8,200}$/.test(c.token) ? c.token : null,
      provedores: Array.isArray(c?.providers) ? c.providers.filter((p): p is string => typeof p === 'string') : [],
    };
  }

  private async json(caminho: string): Promise<unknown> {
    const r = await this.pedir(caminho, { signal: AbortSignal.timeout(ESPERA_MS) });
    try {
      if (!r.ok) throw new Error();
      return JSON.parse(await lerAte(r, MAX_ESTADO));
    } catch (e) {
      throw e instanceof ErroFerramenta ? e : new ErroFerramenta('Não entendi a resposta do Escritório 3D. Pode ser outra versão dele, ou outro programa nesse endereço.');
    }
  }

  /** Nunca segue desvio: um endereço deste PC não pode levar a pergunta para fora. */
  private async pedir(caminho: string, init: RequestInit): Promise<Response> {
    const base = this.base();
    try { return await fetch(base + caminho, { ...init, redirect: 'error' }); } catch (e) {
      if (init.method === 'POST' && init.signal?.aborted) throw new ErroFerramenta((e as Error).name === 'TimeoutError' ? PORQUE.timeout! : 'Cancelado.');
      throw new ErroFerramenta(FECHADO);
    }
  }
}
