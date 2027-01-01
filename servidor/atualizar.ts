import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { maisNova, type JeitoDeAtualizar, type PassoDaVersao, type VersaoNova } from '../nucleo/versao';

/** Sem chegar nada por este tempo, a internet caiu. */
const PARADO_MS = 45_000;
const DE_QUANTO_EM_QUANTO_MS = 400;
/** O GitHub entrega os arquivos por outro endereço dele. */
const DO_GITHUB = /^(?:github\.com|[a-z0-9-]+\.githubusercontent\.com)$/;
const daOrigem = (url: string): boolean => { try { const u = new URL(url); return u.protocol === 'https:' && DO_GITHUB.test(u.hostname); } catch { return false; } };

class Falhou extends Error {}

export interface OpcoesDoAtualizador {
  pasta: string;
  atual: string;
  /** Como este aplicativo se atualiza. Sem isto, só o navegador. */
  jeito?: JeitoDeAtualizar;
  buscar(url: string, sinal: AbortSignal): Promise<Response>;
  /** Só os testes trocam: fora deles, vale apenas o GitHub. */
  confiavel?(url: string): boolean;
  mudou(): void;
  terminou(versao: string, motivo?: string): void;
}

async function contar(caminho: string): Promise<string> {
  const conta = createHash('sha256');
  for await (const pedaco of createReadStream(caminho)) conta.update(pedaco as Buffer);
  return conta.digest('hex');
}

/** Baixa a versão nova do GitHub do projeto e confere se é ela mesma. Nada abre aqui: isso é com o clique da pessoa. */
export class Atualizador {
  private agora: { versao: string; passo: PassoDaVersao; parar?: AbortController } | null = null;
  constructor(private readonly o: OpcoesDoAtualizador) {}

  private caminho(v: VersaoNova): string { return join(this.o.pasta, `${v.versao}-${basename(new URL(v.baixar!).pathname)}`); }
  private pode(v: VersaoNova): v is VersaoNova & Required<Pick<VersaoNova, 'baixar' | 'conferir'>> { return Boolean(this.o.jeito && v.baixar && v.conferir); }

  /** A versão nova com o passo em que ela está. */
  com(v: VersaoNova): VersaoNova {
    return this.pode(v) ? { ...v, passo: this.agora?.versao === v.versao ? this.agora.passo : { fase: 'pode' } } : v;
  }

  /** O que sobrou de antes: a versão que já está em uso, ou um pedaço que não terminou. */
  async limpar(): Promise<void> {
    for (const nome of await readdir(this.o.pasta).catch(() => [])) {
      const versao = /^(\d+\.\d+\.\d+)-Menoli-[\w.]+$/.exec(nome)?.[1];
      if (nome.endsWith('.parte') || (versao && !maisNova(versao, this.o.atual))) await rm(join(this.o.pasta, nome), { force: true }).catch(() => undefined);
    }
  }

  private async confere(v: VersaoNova): Promise<boolean> {
    try { const c = this.caminho(v); return (await stat(c)).size === v.conferir!.tamanho && await contar(c) === v.conferir!.sha256; } catch { return false; }
  }
  private ficou(versao: string, passo: PassoDaVersao, parar?: AbortController): void { this.agora = { versao, passo, ...(parar ? { parar } : {}) }; this.o.mudou(); }
  private pronta(): PassoDaVersao { return { fase: 'pronta', ...(this.o.jeito === 'abre' ? { abre: true as const } : {}) }; }

  /** Falso quando este aplicativo não sabe se atualizar sozinho. */
  baixar(v: VersaoNova): boolean {
    if (!this.pode(v)) return false;
    if (this.agora?.versao === v.versao && (this.agora.passo.fase === 'baixando' || this.agora.passo.fase === 'pronta')) return true;
    this.agora?.parar?.abort();
    const parar = new AbortController();
    this.ficou(v.versao, { fase: 'baixando', quanto: 0 }, parar);
    void this.trazer(v, parar).then(
      () => { if (this.agora?.parar !== parar) return; this.ficou(v.versao, this.pronta()); this.o.terminou(v.versao); },
      (e: unknown) => {
        if (this.agora?.parar !== parar) return;
        const motivo = e instanceof Falhou ? e.message : (e as { code?: string }).code === 'ENOSPC' ? 'Não cabe no disco.' : 'A internet caiu no meio.';
        this.ficou(v.versao, { fase: 'falhou', motivo }); this.o.terminou(v.versao, motivo);
      });
    return true;
  }

  private async trazer(v: VersaoNova & Required<Pick<VersaoNova, 'baixar' | 'conferir'>>, parar: AbortController): Promise<void> {
    await mkdir(this.o.pasta, { recursive: true });
    if (await this.confere(v)) return;
    const final = this.caminho(v), parte = `${final}.parte`;
    let relogio = setTimeout(() => parar.abort(), PARADO_MS);
    const arquivo = await open(parte, 'w', 0o600);
    try {
      const r = await this.o.buscar(v.baixar, parar.signal);
      if (!r.ok || !r.body) throw new Falhou(`O GitHub respondeu ${r.status}.`);
      if (!(this.o.confiavel ?? daOrigem)(r.url)) throw new Falhou('O arquivo não veio do GitHub.');
      const conta = createHash('sha256');
      let tem = 0, contei = 0;
      for await (const pedaco of r.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(relogio); relogio = setTimeout(() => parar.abort(), PARADO_MS);
        tem += pedaco.length;
        if (tem > v.conferir.tamanho) throw new Falhou('O arquivo veio diferente do que foi publicado.');
        conta.update(pedaco);
        await arquivo.write(pedaco);
        if (Date.now() - contei > DE_QUANTO_EM_QUANTO_MS && this.agora?.parar === parar) { contei = Date.now(); this.ficou(v.versao, { fase: 'baixando', quanto: tem / v.conferir.tamanho }, parar); }
      }
      if (tem !== v.conferir.tamanho || conta.digest('hex') !== v.conferir.sha256) throw new Falhou('O arquivo veio diferente do que foi publicado.');
      await arquivo.sync();
      await arquivo.close();
      await rename(parte, final);
    } catch (e) {
      await arquivo.close().catch(() => undefined);
      await rm(parte, { force: true }).catch(() => undefined);
      throw e;
    } finally { clearTimeout(relogio); }
  }

  cancelar(): void {
    if (this.agora?.passo.fase !== 'baixando') return;
    const { parar } = this.agora;
    this.agora = null;
    parar?.abort();
    this.o.mudou();
  }

  /** O arquivo, conferido de novo na hora de abrir. Nulo se ele sumiu ou mudou. */
  async paraInstalar(v: VersaoNova): Promise<string | null> {
    if (this.agora?.versao !== v.versao || this.agora.passo.fase !== 'pronta') return null;
    if (await this.confere(v)) return this.caminho(v);
    this.ficou(v.versao, { fase: 'falhou', motivo: 'O arquivo que eu baixei sumiu ou mudou.' });
    return null;
  }
}
