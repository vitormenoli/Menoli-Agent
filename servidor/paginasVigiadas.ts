import { readFileSync } from 'node:fs';
import type { ArmazemDePaginas } from '../nucleo/ferramentas/paginasVigiadas';
import { paginasDoDisco } from '../nucleo/paginasVigiadas';
import { gravarSeguro } from './arquivoSeguro';

export function armazemDePaginas(arquivo: string): ArmazemDePaginas {
  return {
    ler: () => { try { return paginasDoDisco(JSON.parse(readFileSync(arquivo, 'utf8'))); } catch { return []; } },
    // Um disco cheio não pode derrubar o app: a lista segue na memória e grava na próxima.
    gravar: (l) => { try { gravarSeguro(arquivo, JSON.stringify(l)); } catch { /* tenta de novo na próxima */ } },
  };
}
