import { isAbsolute, join, resolve } from 'node:path';
import type { Args } from '../nucleo/esquema';
import { lerArquivos } from '../nucleo/mexerPdf';
import { dentroDaPasta, type CercasDasRegras } from '../nucleo/regras';
import { caminhoReal, comVigia, pastaDaVez, type Lugares } from './lugares';

/** O que é texto, e não um caminho. */
const TEXTO = new Set(['conteudo', 'trecho', 'novo', 'texto', 'mensagem', 'mudancas', 'termo', 'padrao', 'pedido', 'objetivo', 'titulo', 'corpo', 'pergunta', 'assunto', 'comando', 'dados']);
/** Nestes, um nome sem barra também é um lugar no disco. */
const LUGAR = new Set(['caminho', 'pasta', 'origem', 'destino', 'arquivo', 'arquivos', 'imagem', 'imagens', 'outra', 'de', 'para', 'onde', 'video', 'audio', 'saida']);
/** Mexem na pasta inteira: a que tem a proibida dentro também conta. */
const INTEIRAS = new Set(['apagar_arquivo', 'mover_arquivo', 'copiar_arquivo', 'renomear_arquivo', 'mandar_servico', 'chamar_agente']);
/** Guardam em Imagens, Vídeos ou Músicas sem a pessoa dizer onde. */
const GUARDAM: Record<string, readonly string[]> = { tirar_print: ['Imagens'], gravar_tela: ['Vídeos'], estudio: ['Imagens', 'Vídeos', 'Músicas'], criar_som: ['Músicas'], fazer_cortes: ['Vídeos'], fala_do_video: ['Vídeos', 'Músicas'], converter_midia: ['Vídeos', 'Músicas', 'Imagens'], mexer_pdf: ['Documentos'] };
const ABSOLUTO = /(?:[a-z]:[\\/]|\\\\|~[\\/]|\/(?:[a-z]\/|mnt\/|home\/|users\/|volumes\/|media\/))[^"'`<>|*?\r\n]*/gi;

const NA_ARVORE = /(?:^|[\s;&|({])(?:rm|del|erase|rd|rmdir|remove-item|ri|move|mv|move-item|mi|ren|rename|rename-item|robocopy|xcopy|cp|copy|copy-item|cpi|tar|7z|zip|compress-archive|rsync|scp|find|findstr|grep|rg|tree|icacls|attrib|takeown|chmod|chown|explorer|code)(?:\.exe)?(?=\s|$)|\s\/s\b|\s-r(?:ecurse)?\b|\s-[a-z]*r[a-z]*\b(?=.*\b(?:ls|dir)\b)/i;
const VAI = /^(?:cd|chdir|pushd|set-location|sl|push-location)$/i;
const minusculo = (t: string): string => t.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();

/** %USERPROFILE%, $env:USERPROFILE, $HOME, ~ e os caminhos do Git Bash e do WSL viram o caminho do Windows. */
function abrirVariaveis(t: string, casa: string): string {
  const env = (n: string): string | undefined => Object.entries(process.env).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1];
  const aberto = t.replace(/%([\w()]+)%/g, (x, n: string) => env(n) ?? x).replace(/\$\{?env:([\w()]+)\}?/gi, (x, n: string) => env(n) ?? x).replace(/\$\{?home\}?(?!\w)/gi, casa).replace(/^~(?=$|[\\/])/, casa);
  return process.platform === 'win32' ? aberto.replace(/^\/(?:mnt\/)?([a-z])(?=\/|$)/i, '$1:/').replace(/^([a-z]):$/i, '$1:/') : aberto;
}

/**
 * As pastas com regra que um comando cita ou alcança. É o que dá para ver no texto: um programa chamado por ele pode abrir
 * um arquivo sem dizer o caminho.
 */
export async function citadas(comando: string, pasta: string, pastas: readonly string[], casa: string): Promise<string[]> {
  const limpo = comando.replace(/[\^`]\r?\n/g, ' ').replace(/[\^`]/g, '');
  const inteiro = minusculo(limpo), arvore = NA_ARVORE.test(limpo), tocou = new Set<string>();
  for (const p of pastas) if (inteiro.includes(minusculo(p).replace(/\/$/, '')) && dentroDoTexto(inteiro, minusculo(p).replace(/\/$/, ''))) tocou.add(p);
  let aqui = pasta || casa, antes = '';
  const ver = async (cru: string): Promise<void> => {
    const t = abrirVariaveis(cru, casa);
    const corte = t.search(/[*?[]/), fixo = corte < 0 ? t : t.slice(0, corte).replace(/[^\\/]*$/, '');
    const onde = isAbsolute(fixo) ? resolve(fixo) : resolve(aqui, fixo || '.');
    const real = await caminhoReal(onde).catch(() => onde);
    for (const p of pastas) {
      if (tocou.has(p)) continue;
      const nome = minusculo(p).split('/').filter(Boolean).at(-1)!;
      // "Fo*" ao lado da pasta alcança a pasta. E "$x\Fotos" pode ser ela: não dá para saber o que há em $x.
      const coringa = corte >= 0 && dentroDaPasta(real, p) && new RegExp(`^${t.slice(fixo.length).split(/[\\/]/)[0]!.toLowerCase().replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[[^\]]*\]?/g, '.')}$`).test(minusculo(p).slice(minusculo(real).replace(/\/$/, '').length + 1).split('/')[0] ?? '');
      const incerta = /[$%]/.test(t) && minusculo(t).split('/').slice(1).includes(nome);
      if (dentroDaPasta(p, real) || coringa || incerta || (arvore && dentroDaPasta(real, p))) tocou.add(p);
    }
  };
  await ver('.');
  const pecas = (texto: string): string[] => texto.match(/"[^"]*"|'[^']*'|[^\s"',;|&(){}]+|[;|&]/g) ?? [];
  const andar = async (texto: string, fundo: number): Promise<void> => {
    for (const x of pecas(texto)) {
      const t = x.replace(/^["']|["']$/g, '');
      if (!t || /^[;|&]$/.test(t)) { antes = ''; continue; }
      if (t !== x && /\s/.test(t) && fundo < 3) await andar(t, fundo + 1);
      if (/^\/d$/i.test(t) && VAI.test(antes)) continue;
      // --saida=C:\x e -Path:C:\x
      const valor = t.replace(/^-{1,2}[\w-]+[:=](?=.)/, '').replace(/^\d?>{1,2}/, '').replace(/^file:\/{2,3}/i, '');
      if (valor && !/^-{1,2}\w/.test(valor) && !/^https?:/i.test(valor)) await ver(valor).catch(() => undefined);
      if (VAI.test(antes)) { const novo = abrirVariaveis(t, casa); aqui = isAbsolute(novo) ? novo : resolve(aqui, novo); await ver('.'); }
      antes = t;
    }
  };
  await andar(limpo, 0);
  return [...tocou];
}
/** "C:/Fotos" não está em "C:/FotosNovas". */
const dentroDoTexto = (texto: string, p: string): boolean => { for (let i = texto.indexOf(p); i >= 0; i = texto.indexOf(p, i + 1)) if (!/[\w-]/.test(texto[i + p.length] ?? '')) return true; return false; };

const textos = (v: unknown, fundo = 0): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' && fundo < 6 ? Object.values(v).flatMap((x) => textos(x, fundo + 1)) : []);

export function cercasNoDisco(lugares: Lugares, o: { casa: string; /** As pastas em que o agente de fora trabalha: sem dizer qual, é a primeira. */ doTrabalhador(): readonly string[] }): CercasDasRegras {
  const pc = { acessoArquivos: 'pc' as const, pastasBusca: [] };
  const real = async (pedido: string): Promise<string | null> => {
    try { await lugares.preparar(); return await caminhoReal(lugares.absoluto(pedido, pc)); } catch { return null; }
  };
  return {
    vigiar: comVigia,
    tocadas: async (nome: string, args: Args, pastas: readonly string[], trabalho: string) => {
      if (nome === 'rodar_comando') {
        const base = await real(String(args.pasta || trabalho || pastaDaVez() || o.casa)) ?? o.casa;
        return citadas(String(args.comando ?? ''), base, pastas, o.casa);
      }
      const ditos: string[] = [];
      for (const [campo, v] of Object.entries(args)) {
        if (typeof v !== 'string') continue;
        if (campo === 'dados') { let j: unknown = v; try { j = JSON.parse(v); } catch { /* fica o texto */ } ditos.push(...textos(j).flatMap((t) => t.match(ABSOLUTO) ?? [])); continue; }
        if (TEXTO.has(campo)) continue;
        for (const l of (campo === 'arquivos' ? lerArquivos(v) : v.split('\n')).slice(0, 200)) if (l.trim() && (LUGAR.has(campo) || /[\\/]/.test(l)) && !/^[a-z]+:\/\//i.test(l.trim())) ditos.push(l.trim());
      }
      if (nome === 'mandar_servico' && !args.pasta) ditos.push(...o.doTrabalhador().slice(0, 1));
      for (const onde of GUARDAM[nome] ?? []) { const l = (await lugares.deCostume()).find((x) => x.nome === onde); if (l) ditos.push(join(l.caminho, 'Menoli')); }
      const tocou = new Set<string>();
      for (const d of new Set(ditos)) {
        const c = await real(d);
        if (c) for (const p of pastas) if (dentroDaPasta(p, c) || (INTEIRAS.has(nome) && dentroDaPasta(c, p))) tocou.add(p);
      }
      return [...tocou];
    },
  };
}
