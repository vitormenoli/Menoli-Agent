import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { bancoDito, DA_JANELA, DE_EXTRATO, ExtratoNaMao, lerExtrato, MAX_EXTRATO, type Extrato } from '../nucleo/extrato';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { normalizar } from '../nucleo/texto';
import { descomprimir } from './documentos';
import type { Acesso, Lugares } from './lugares';

/** Um CSV pode ser qualquer coisa. Só vale tentar o que tem nome de extrato. */
const NOME_DE_EXTRATO = /extrato|fatura|statement|lancamentos?|moviment|conta corrente|cartao|transac/;
const TENTA = 12;

/** Acha e lê o extrato que a pessoa baixou, só nas pastas que ela liberou. */
export class LeitorDeExtrato {
  readonly naMao = new ExtratoNaMao();
  constructor(private readonly lugares: Lugares, private readonly acesso: () => Acesso) {}

  async ler(dito: string, agora: Date): Promise<{ nome: string; extrato: Extrato }> {
    if (dito === DA_JANELA) return this.naMao.ler(agora, descomprimir);
    if (/[\\/]/.test(dito) || /\.[a-z0-9]{2,5}$/i.test(dito)) return this.abrir(await this.onde(dito), agora);
    const banco = bancoDito(dito), { achados, fechadas } = await this.baixados();
    let erro: unknown = null;
    for (const caminho of achados.slice(0, TENTA)) {
      try {
        const r = await this.abrir(caminho, agora);
        if (!dito || (banco ? r.extrato.banco === banco : normalizar(`${r.nome} ${r.extrato.banco}`).includes(normalizar(dito)))) return r;
      } catch (e) { erro ??= e; }
    }
    if (!dito && erro instanceof ErroFerramenta) throw erro;
    if (fechadas.includes('Downloads')) throw new ErroFerramenta('Eu ainda não posso olhar a sua pasta Downloads. Libere em Configurações, Arquivos e agentes, ou escolha o arquivo em Acompanhar, Painéis, Trazer extrato.');
    throw new ErroFerramenta(`Não achei ${dito ? `um extrato de ${dito.slice(0, 40)}` : 'nenhum extrato'} em Downloads, na Área de Trabalho nem em Documentos. Baixe no site do banco, em OFX ou CSV, ou escolha o arquivo em Acompanhar, Painéis, Trazer extrato.`);
  }

  private async abrir(caminho: string, agora: Date): Promise<{ nome: string; extrato: Extrato }> {
    const nome = basename(caminho), tipo = extname(nome).toLowerCase();
    if (!DE_EXTRATO.test(nome) && !/^\.(?:pdf|xls)$/.test(tipo)) throw new ErroFerramenta(`${nome} não parece um extrato. Eu leio OFX, CSV, texto e Excel.`);
    if ((await stat(caminho)).size > MAX_EXTRATO) throw new ErroFerramenta('Esse arquivo é grande demais para um extrato. Baixe um período menor.');
    return { nome, extrato: lerExtrato(nome, new Uint8Array(await readFile(caminho)), agora, descomprimir) };
  }

  /** Um caminho, ou só o nome do arquivo: aí procura onde os downloads ficam. */
  private async onde(dito: string): Promise<string> {
    const acesso = this.acesso(), direto = await this.lugares.conferir(dito, acesso).catch((e: unknown) => { if (/[\\/]/.test(dito)) throw e; return null; });
    if (direto?.existe) return direto.caminho;
    if (!/[\\/]/.test(dito)) for (const { caminho } of await this.pastas()) {
      const r = await this.lugares.conferir(join(caminho, dito), acesso).catch(() => null);
      if (r?.existe) return r.caminho;
    }
    throw new ErroFerramenta(`Não achei o arquivo ${basename(dito).slice(0, 80)}.`);
  }

  private async pastas(): Promise<Array<{ nome: string; caminho: string }>> {
    return (await this.lugares.deCostume()).filter((p) => ['Downloads', 'Área de Trabalho', 'Documentos'].includes(p.nome)).sort((a, b) => (a.nome === 'Downloads' ? -1 : b.nome === 'Downloads' ? 1 : 0));
  }

  /** Do mais novo para o mais antigo. `fechadas`: as pastas que existem e a pessoa não liberou. */
  private async baixados(): Promise<{ achados: string[]; fechadas: string[] }> {
    const acesso = this.acesso(), achados: Array<{ caminho: string; em: number }> = [], fechadas: string[] = [];
    for (const pasta of await this.pastas()) {
      const r = await this.lugares.conferir(pasta.caminho, acesso).catch(() => { fechadas.push(pasta.nome); return null; });
      for (const nome of r?.existe ? await readdir(r.caminho).catch(() => []) : []) {
        const n = normalizar(nome).replace(/[_-]+/g, ' ');
        if (!/\.(?:ofx|qfx)$/.test(n) && !(/\.(?:csv|txt|xlsx)$/.test(n) && (NOME_DE_EXTRATO.test(n) || bancoDito(nome)))) continue;
        const f = await this.lugares.conferir(join(r!.caminho, nome), acesso).catch(() => null), s = f && await stat(f.caminho).catch(() => null);
        if (s?.isFile()) achados.push({ caminho: f!.caminho, em: s.mtimeMs });
      }
    }
    return { achados: achados.sort((a, b) => b.em - a.em).map((a) => a.caminho), fechadas };
  }
}
