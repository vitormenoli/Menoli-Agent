import {
  AUMENTAR, CABE, cabe, escolherModelo, acharModelo, FORMAS_DE_IMAGEM, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MODELOS_DE_IMAGEM, recomendado, recusaDoEstudio, USOS,
  type Forma, type Maquina, type ModeloDoEstudio, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio,
} from '../atelie';
import { esquema, type Args } from '../esquema';
import type { Foto } from '../midia';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

/** De onde parte a mudança: um arquivo, ou uma imagem que a pessoa colou (JPEG em base64). */
export type Partida = { caminho: string } | { colada: string };
export interface Atelie {
  existe: boolean;
  /** Roda em um servidor, e não no computador da pessoa. */
  nuvem: boolean;
  /** O que esta máquina tem. */
  medir(): Promise<Maquina>;
  instalados(): ModeloDoEstudioId[];
  preferido(): string;
  usar(id: ModeloDoEstudioId): Promise<void>;
  /** A imagem que a pessoa quer mudar. Vazio: a colada agora ou a última que ele salvou. */
  partida(qual: string, ctx: Contexto): Promise<Partida>;
  pedir(p: PedidoDoEstudio, colada?: string): { t: Readonly<TrabalhoDoEstudio>; esperar(sinal: AbortSignal, ms: number): Promise<boolean>; caminhos: readonly string[] };
  quantoLeva(id: ModeloDoEstudioId): number | undefined;
  foto(caminho: string): Promise<Foto | null>;
  lixeira(caminhos: string[]): Promise<void>;
  mostrar(ver: 'criar' | 'modelos'): void;
  /** Para o que está na fila. Devolve quantas. */
  pararTudo(): number;
  /** Nenhuma IA ligada: a pessoa fala direto com esta ferramenta. */
  semIa(): boolean;
}

/** Depois disto a conversa segue, e o aviso vem quando ficar pronta. */
const ESPERA_MS = 90_000;

/** "6,2 GB", "67 MB". A mesma conta da tela. */
export const tamanhoDoModelo = (m: ModeloDoEstudio): string => { const b = m.arquivos.reduce((s, a) => s + a.bytes, 0); return b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`; };
/** "40 segundos", "6 minutos". */
export const tempoDito = (s: number): string => (s < 90 ? `${Math.max(1, Math.round(s))} segundo${Math.round(s) > 1 ? 's' : ''}` : `${Math.round(s / 60)} minutos`);

const gb = (mb: number): string => `${Math.round(mb / 1024)} GB`;
export function naoCabe(m: ModeloDoEstudio, maquina: Maquina, nuvem: boolean): string {
  const leve = MODELOS_DE_IMAGEM.find((x) => cabe(x, maquina) !== 'nao');
  return `O ${m.nome} não cabe ${nuvem ? 'neste servidor, que tem hardware fraco para isso' : 'neste computador'}: são ${tamanhoDoModelo(m)} de modelo para ${gb(maquina.ramMb)} de memória. ${leve && leve.id !== m.id ? `O ${leve.nome} cabe.` : nuvem ? 'Dá para criar no Menoli instalado no seu computador.' : 'Aqui nenhum modelo da lista cabe.'}`;
}

/** O aviso que a nuvem dá antes de cada criação. */
export const avisoDaNuvem = (maquina: Maquina, segundos?: number): string => `Aqui eu rodo em um servidor${maquina.placaMb ? '' : ' sem placa de vídeo'}, e isso é pesado para ele. ${segundos ? `Da última vez levou ${tempoDito(segundos)} por imagem` : 'Pode levar vários minutos por imagem'}, e enquanto isso eu respondo mais devagar. Se não der certo, é porque o hardware dele é fraco: no Menoli instalado no seu computador vai bem mais rápido.`;

export function ferramentasDoEstudio(f: Atelie): Ferramenta[] {
  const fazerDe = (a: Args): string => String(a.fazer ?? 'criar');
  const cria = (a: Args): boolean => ['criar', 'mudar', 'aumentar'].includes(fazerDe(a));
  const modeloPara = (a: Args): ModeloDoEstudio | null => (a.fazer === 'aumentar' ? (f.instalados().includes('aumentar') ? AUMENTAR : null) : escolherModelo(String(a.modelo ?? ''), f.preferido(), f.instalados(), a.fazer === 'mudar'));

  const semModelo = async (a: Args, ctx: Contexto): Promise<Resultado> => {
    const maquina = await f.medir();
    const serve = MODELOS_DE_IMAGEM.filter((m) => a.fazer !== 'mudar' || m.edita);
    const bom = a.fazer === 'aumentar' ? AUMENTAR : serve.find((m) => m.id === recomendado(maquina)) ?? serve.filter((m) => cabe(m, maquina) !== 'nao')[0];
    if (!bom || cabe(bom, maquina) === 'nao') throw new ErroFerramenta(naoCabe(serve[0]!, maquina, f.nuvem));
    if (!ctx.deLonge) f.mostrar('modelos');
    return { texto: `${f.instalados().length ? 'Nenhum dos modelos que você já baixou faz isso' : 'Para criar imagens eu preciso de um modelo, e nenhum foi baixado ainda'}. ${ctx.deLonge ? 'No computador, abra o Estúdio' : 'Abri o Estúdio com a lista'}: para esta máquina eu indico o ${bom.nome}, que tem ${tamanhoDoModelo(bom)}. Baixar é só com o seu clique.`, paraIa: `Nada foi criado: falta baixar um modelo, e isso só a pessoa pode fazer, com um clique na tela do Estúdio. Indicado: ${bom.nome}, ${tamanhoDoModelo(bom)}. Não tente de novo agora.` };
  };

  const contar = async (p: PedidoDoEstudio, m: ModeloDoEstudio, w: ReturnType<Atelie['pedir']>): Promise<Resultado> => {
    const n = w.caminhos.length;
    const fotos = (await Promise.all(w.caminhos.map((c) => f.foto(c).catch(() => null)))).filter((x) => x !== null);
    const oque = p.fazer === 'aumentar' ? 'aumentei a imagem' : p.fazer === 'mudar' ? 'fiz a mudança em uma imagem nova' : n > 1 ? `criei ${n} imagens` : 'criei a imagem';
    return {
      texto: `Pronto, ${oque} com o ${m.nome}. ${n > 1 ? 'Estão' : 'Está'} na pasta Menoli, dentro de Imagens.${p.fazer === 'criar' ? '' : ' A original continua igual.'}`, fala: `Pronto, ${oque}.`,
      paraIa: `Feito com o ${m.nome}. A pessoa já está vendo o resultado na conversa. Você não viu a imagem: não descreva como ficou. Arquivo${n > 1 ? 's' : ''}:\n${w.caminhos.join('\n')}`,
      resumo: w.t.imagens.map((i) => i.nome).join(', '), rastro: w.caminhos.map((caminho) => ({ fez: 'criou' as const, caminho })), ...(fotos.length ? { fotos } : {}),
      desfazer: async () => { await f.lixeira([...w.caminhos]); return n > 1 ? 'Mandei as imagens para a Lixeira.' : 'Mandei a imagem para a Lixeira.'; },
    };
  };

  return [{
    nome: 'estudio', titulo: 'Estúdio', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Cria uma imagem, arte, logo ou ilustração do zero, muda uma que já existe (troca o fundo ou o estilo, põe ou tira algo) e aumenta a resolução. Cortar, borrar e escrever em cima: editar_imagem. Só se pedirem.',
    parametros: esquema({
      fazer: { type: 'string', description: '"abrir" mostra a tela; "modelos", a lista; "usar_modelo" troca o de sempre; "parar" o que está sendo criado', enum: ['criar', 'mudar', 'aumentar', 'parar', 'abrir', 'modelos', 'usar_modelo'] },
      descricao: { type: 'string', description: 'O que o modelo lê: em inglês, com assunto, cenário, luz, estilo e enquadramento. Texto que aparece escrito vai entre aspas, no idioma da pessoa. Em "mudar", só o que muda', maxLength: MAX_DESCRICAO },
      imagem: { type: 'string', description: 'Mudar ou aumentar: o caminho. Vazio: a colada agora ou a última salva', maxLength: 1000 },
      forma: { type: 'string', description: 'Padrão: quadrada', enum: FORMAS_DE_IMAGEM.map((x) => x.id) },
      quantas: { type: 'number', description: `De 1 a ${MAX_DE_UMA_VEZ}. Só se ela pedir mais de uma` },
      modelo: { type: 'string', description: 'Só se ela disser qual, como "Z-Image"', maxLength: 60 },
    }),
    frases: ['cria uma imagem de {descricao}', 'crie uma imagem de {descricao}', 'gera uma imagem de {descricao}', 'gere uma imagem de {descricao}'],
    // Com uma IA, é ela que escreve a descrição.
    pronta: () => f.semIa(),
    exigeSempre: async (a) => (f.nuvem && cria(a) && modeloPara(a) ? 'Neste servidor isso demora.' : null),
    detalhe: async (a) => {
      const m = modeloPara(a), oque = a.fazer === 'aumentar' ? 'Aumentar a imagem' : a.fazer === 'mudar' ? 'Mudar a imagem' : 'Criar a imagem';
      return `${oque}${m ? ` com o ${m.nome}` : ''}${a.descricao ? `: ${String(a.descricao).slice(0, 400)}` : ''}${f.nuvem && m ? `\n\n${avisoDaNuvem(await f.medir(), f.quantoLeva(m.id))}` : ''}`;
    },
    executar: async (a, ctx) => {
      const fazer = fazerDe(a);
      if (fazer === 'abrir' || fazer === 'modelos') {
        if (ctx.deLonge) throw new ErroFerramenta('O Estúdio abre na tela do computador.');
        f.mostrar(fazer === 'abrir' ? 'criar' : 'modelos');
        return { texto: fazer === 'abrir' ? 'Abri o Estúdio.' : 'Estes são os modelos, do mais leve ao melhor.' };
      }
      if (fazer === 'parar') { const n = f.pararTudo(); return { texto: n ? 'Parei de criar.' : 'Não estou criando nenhuma imagem agora.' }; }
      if (!f.existe) throw new ErroFerramenta('Ainda não tenho como criar imagens neste sistema. Funciona no Windows, no Linux de 64 bits da Intel ou da AMD e no Mac com chip da Apple.');
      if (fazer === 'usar_modelo') {
        const m = acharModelo(String(a.modelo ?? ''));
        if (!m) throw new ErroFerramenta(`Não conheço esse modelo. Os que eu tenho: ${MODELOS_DE_IMAGEM.map((x) => x.nome).join(', ')}.`);
        if (!f.instalados().includes(m.id)) { if (!ctx.deLonge) f.mostrar('modelos'); return { texto: `O ${m.nome} ainda não foi baixado. São ${tamanhoDoModelo(m)}, e baixar é só com o seu clique, no Estúdio.` }; }
        await f.usar(m.id);
        return { texto: `Certo, agora eu crio imagens com o ${m.nome}. ${USOS[m.uso]}` };
      }
      const descricao = String(a.descricao ?? '').trim();
      if (fazer !== 'aumentar' && !descricao) throw new ErroFerramenta(fazer === 'mudar' ? 'O que eu mudo na imagem?' : 'Como você quer a imagem?');
      const recusa = recusaDoEstudio(fazer as PedidoDoEstudio['fazer'], ctx.pedido, descricao);
      if (recusa) throw new ErroFerramenta(recusa);
      const m = modeloPara(a);
      if (!m) return semModelo(a, ctx);
      const quer = a.modelo ? acharModelo(String(a.modelo)) : undefined;
      const maquina = await f.medir(), como = cabe(m, maquina);
      if (como === 'nao') throw new ErroFerramenta(naoCabe(m, maquina, f.nuvem));
      const partida = fazer === 'criar' ? null : await f.partida(String(a.imagem ?? '').trim(), ctx);
      const p: PedidoDoEstudio = {
        fazer: fazer as PedidoDoEstudio['fazer'], modelo: m.id, titulo: ctx.pedido || descricao || 'Aumentar a imagem', descricao, forma: FORMAS_DE_IMAGEM.find((x) => x.id === a.forma)?.id ?? ('quadrada' satisfies Forma),
        quantas: fazer === 'criar' ? Math.min(MAX_DE_UMA_VEZ, Math.max(1, Math.round(Number(a.quantas) || 1))) : 1, ...(partida && 'caminho' in partida ? { origem: partida.caminho } : {}),
      };
      const w = f.pedir(p, partida && 'colada' in partida ? partida.colada : undefined);
      let dito = '';
      const relogio = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== dito) ctx.contar?.(dito = agora); }, 700);
      const acabou = await w.esperar(ctx.sinal, ESPERA_MS).finally(() => clearInterval(relogio));
      const outro = quer && quer.id !== m.id ? ` Usei o ${m.nome}, porque o ${quer.nome} ${f.instalados().includes(quer.id) ? 'não muda imagens' : 'ainda não foi baixado'}.` : '';
      if (!acabou) {
        const leva = f.quantoLeva(m.id), espera = w.t.estado === 'esperando';
        return { texto: `${espera ? `${w.t.agora}. Começo sozinho depois` : `Ainda estou criando, com o ${m.nome}. ${leva ? `Costuma levar ${tempoDito(leva * p.quantas)}` : como === 'bem' ? 'A primeira vez é a mais demorada' : CABE[como]}`}. Aviso quando ficar pronta.${outro}`, paraIa: `${espera ? w.t.agora : 'Ainda criando'}. A imagem aparece sozinha na conversa quando ficar pronta: não peça de novo nem espere.${outro}` };
      }
      if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
      if (w.t.estado === 'erro') throw new ErroFerramenta(`${w.t.agora}${f.nuvem ? ' Aqui na nuvem o hardware é fraco para isso.' : ''}`);
      const r = await contar(p, m, w);
      return { ...r, texto: `${r.texto}${outro}`, paraIa: `${r.paraIa}${outro}` };
    },
  }];
}
