import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, parse } from 'node:path';
import { AVISO_IMAGEM } from '../../nucleo/anexos';
import { comFolga, contarEdicao, ErroDeEdicao, escondeu, FORMATOS, LEGENDA_DA_REGUA, lerMudancas, mesmoLugar, pediuEdicao, temLugar, type Edicao, type Formato, type Mudanca } from '../../nucleo/edicao';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Contexto, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { IMAGENS } from '../../nucleo/midia';
import type { Acesso, Lugares } from '../lugares';
import type { MidiaDoPc } from '../midia';
import { existe, nomeLivre } from './mexer';

/** "colada", "colada 2". */
export const COLADA = /^colad[oa](?: ?(\d))?$/i;
const NOME_DA_COLADA = 'Imagem colada';
const semMarca = (nome: string): string => nome.replace(/ \(editada\)(?: \(\d+\))?$/, '');

type Dono = Pick<Contexto, 'conversa' | 'deposito'>;

/** O que ele criou por último e o que cada IA já viu, para "edita esse print" funcionar sem dizer o caminho. */
export class ImagensDaConversa {
  private readonly vistas = new Set<string>();
  constructor(private readonly criadas: () => string[], private readonly lugares: Lugares) {}

  /** A pessoa deixou mostrar a esta IA, nesta conversa. Trocou de IA, precisa deixar de novo. */
  private chave(c: Dono, caminho: string): string { return `${c.conversa}|${c.deposito.ler().config.cerebro}|${caminho}`; }
  viu(c: Dono, caminho: string): void { if (this.vistas.size > 300) this.vistas.clear(); this.vistas.add(this.chave(c, caminho)); }
  jaViu(c: Dono, caminho: string): boolean { return this.vistas.has(this.chave(c, caminho)); }

  async ultima(acesso: Acesso): Promise<string> {
    for (const c of this.criadas().filter((x) => IMAGENS.includes(extname(x).toLowerCase())).slice(0, 10)) {
      const r = await this.lugares.conferir(c, acesso).catch(() => null);
      if (r?.existe) return r.caminho;
    }
    throw new ErroFerramenta('Não sei qual imagem. Diga o nome ou o caminho dela, cole a imagem aqui ou peça um print antes.');
  }
}

export interface OpcoesDeImagens { midia: Pick<MidiaDoPc, 'achar' | 'editar'>; lugares: Lugares; lixeira(c: string[]): Promise<void>; imagens: ImagensDaConversa }

export function ferramentasDeImagens({ midia, lugares, lixeira, imagens }: OpcoesDeImagens): Ferramenta[] {
  const mudancasDe = (a: Args): Mudanca[] => {
    try { return lerMudancas(String(a.mudancas ?? '')); } catch (e) { throw e instanceof ErroDeEdicao ? new ErroFerramenta(e.message) : e; }
  };
  const formatoDe = (a: Args, origem: string): Formato => (a.formato as Formato | undefined) ?? ({ '.jpg': 'jpg', '.jpeg': 'jpg', '.webp': 'webp' } as Record<string, Formato>)[extname(origem).toLowerCase()] ?? 'png';

  /** Do lado da original. Se ali não der para gravar, em Imagens. */
  const destinos = async (origem: string | null, formato: Formato): Promise<string[]> => {
    const daPessoa = (await lugares.deCostume()).find((l) => l.nome === 'Imagens')!.caminho;
    const nome = `${origem ? `${semMarca(parse(origem).name)} (editada)` : NOME_DA_COLADA}.${formato}`;
    return [...(origem ? [join(dirname(origem), nome)] : []), join(daPessoa, 'Menoli', nome), nome];
  };
  const gravar = async (origem: string | null, formato: Formato, dados: Buffer, acesso: Acesso): Promise<string> => {
    let erro: unknown;
    for (const d of await destinos(origem, formato)) {
      try {
        const livre = await nomeLivre((await lugares.conferir(d, acesso)).caminho);
        await mkdir(dirname(livre), { recursive: true });
        // Falha se alguém criar o mesmo nome neste instante: nada é substituído.
        await writeFile(livre, dados, { flag: 'wx' });
        return livre;
      } catch (e) {
        erro ??= e;
        if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new ErroFerramenta('O disco está cheio.');
      }
    }
    throw erro instanceof ErroFerramenta ? erro : new ErroFerramenta('O sistema não me deixou salvar a imagem.');
  };

  return [{
    nome: 'editar_imagem', titulo: 'Editar uma imagem', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre', sigilosa: true,
    descricao: [
      'Edita uma foto, print ou imagem e salva em um arquivo novo: a original nunca muda. Uma mudança por linha:',
      'cortar X1 Y1 X2 Y2 (o que fica) | cortar quadrado | cortar 16:9 | borrar X1 Y1 X2 Y2 | tapar X1 Y1 X2 Y2 | retangulo X1 Y1 X2 Y2 vermelho | circulo X1 Y1 X2 Y2 | marcar X1 Y1 X2 Y2 (grifa) | seta X1 Y1 X2 Y2 (a ponta fica no segundo ponto) | linha X1 Y1 X2 Y2 | texto X Y grande amarelo: o que escrever | girar direita | girar esquerda | girar 180 | espelhar | largura 1280 | altura 720 | escala 50% | brilho +20 | contraste +10 | saturacao -30 | preto e branco | sepia | inverter.',
      'X vai de 0 (esquerda) a 1000 (direita) e Y de 0 (em cima) a 1000 (embaixo), sempre na imagem original: é uma parte do tamanho dela, e não pixels.',
      'Quando a mudança tem lugar, olhe a imagem antes com ver_imagem. Para senha, documento ou dado pessoal use tapar.',
    ].join('\n'),
    parametros: esquema({
      imagem: { type: 'string', description: 'Caminho da imagem. Vazio: a que a pessoa colou agora, ou a última que você salvou, como um print. "colada 2" é a segunda que ela colou', maxLength: 1000 },
      mudancas: { type: 'string', description: 'Uma mudança por linha', maxLength: 8000 },
      formato: { type: 'string', description: 'Só para trocar o tipo do arquivo', enum: [...FORMATOS] },
    }),
    liberada: (_a, _c, { pedido }) => pediuEdicao(pedido),
    detalhe: async (a, c) => {
      const qual = String(a.imagem ?? '').trim();
      const nome = COLADA.test(qual) ? 'A imagem que você colou' : qual ? await midia.achar(qual, 'imagem', c) : 'A última imagem';
      return `${nome}\nO que vou fazer: ${contarEdicao(mudancasDe(a), a.formato as Formato | undefined) || 'uma cópia'}\nSalvo em um arquivo novo. A original fica como está.`;
    },
    executar: async (a, ctx) => {
      const config = ctx.deposito.ler().config;
      const mudancas = ctx.origem === 'ia' ? comFolga(mudancasDe(a)) : mudancasDe(a);
      if (!mudancas.length && !a.formato) throw new ErroFerramenta('Faltou dizer o que mudar na imagem.');
      const qual = String(a.imagem ?? '').trim();
      const coladas = ctx.coladas?.() ?? { imagens: [], agora: false };
      const pediuColada = COLADA.exec(qual);
      let origem: string | null = null;
      let colada: Buffer | null = null;
      if (pediuColada || (!qual && coladas.agora)) {
        const n = Number(pediuColada?.[1] ?? 1) - 1;
        const i = coladas.imagens[n];
        if (!i) throw new ErroFerramenta(coladas.imagens.length ? `Nesta conversa só tem ${coladas.imagens.length === 1 ? 'uma imagem colada' : `${coladas.imagens.length} imagens coladas`}.` : 'Não tem nenhuma imagem colada nesta conversa. Peça para a pessoa colar de novo ou dizer o caminho.');
        colada = Buffer.from(i.dados, 'base64');
      } else origem = qual ? await midia.achar(qual, 'imagem', config) : await imagens.ultima(config);

      const formato = formatoDe(a, origem ?? 'x.jpg');
      const edicao: Edicao = { mudancas, formato };
      // A IA confere o próprio trabalho, mas só recebe de volta uma imagem que a pessoa já tinha deixado mostrar.
      const mostrada = ctx.origem === 'ia' && (colada !== null || imagens.jaViu(ctx, origem!));
      const confere = mostrada && temLugar(mudancas) && config.cerebro !== 'opencode';
      const regua = confere && mesmoLugar(mudancas);
      const { pronta, visto } = await midia.editar(origem ?? colada!, edicao, ctx.sinal, regua);
      if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
      const novo = await gravar(origem, formato, pronta, config);
      if (mostrada) imagens.viu(ctx, novo);
      const nome = basename(novo);
      const [grande, mini] = visto.imagens;
      return {
        texto: `Salvei a imagem editada: ${novo} (${visto.largura}x${visto.altura}). A original continua igual.${confere ? ` Ela vem na próxima mensagem: confira se ficou no lugar certo.${escondeu(mudancas) ? ' Sobrou alguma letra do que era para esconder? Então não ficou.' : ''} Se não ficou, edite de novo a partir da original, com outras posições.` : ''}`,
        fala: 'Pronto, salvei a imagem editada.', resumo: nome, rastro: [{ fez: 'criou', caminho: novo }],
        ...(mini ?? grande ? { fotos: [{ nome, mini: (mini ?? grande)!.dados }] } : {}),
        ...(confere ? { externo: true, imagens: [grande!], legenda: `Como ficou ${nome}.${regua ? ` ${LEGENDA_DA_REGUA}` : ''} ${AVISO_IMAGEM}` } : {}),
        desfazer: async () => {
          if (!(await existe(novo))) return 'Essa imagem já não está mais lá.';
          if (!(await readFile(novo)).equals(pronta)) return 'A imagem mudou depois que eu salvei, então deixei como está.';
          await lixeira([novo]);
          return `Mandei ${nome} para a Lixeira.`;
        },
      };
    },
  }];
}
