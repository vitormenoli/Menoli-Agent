import {
  acharModelo, acharModeloDeSom, acharModeloDeVideo, AUMENTAR, cabe, cabeDito, duracaoDe, escolherModelo, escolherModeloDeVideo, fazVideo, FORMAS_DE_IMAGEM, melhorParaTexto, pedeTexto, MAX_DE_UMA_VEZ, MAX_DESCRICAO, MODELOS_DE_IMAGEM, MODELOS_DE_SOM, MODELOS_DE_VIDEO, modeloDeImagem, modeloDeSom, modeloDeVideo, recomendado,
  recomendadoDeVideo, recusaDoEstudio, temPartida, usoDito, type Fazer, type Forma, type Maquina, type ModeloDoEstudio, type ModeloDoEstudioId, type PedidoDoEstudio, type QuemFaz, type TipoDeCriacao, type TrabalhoDoEstudio,
} from '../atelie';
import { esquema, type Args } from '../esquema';
import type { Foto } from '../midia';
import type { VozEmbutida } from '../vozes';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

/** De onde parte a mudança: um arquivo, ou uma imagem em base64. `forma`: a da foto, quando é ela que decide. */
export type Partida = ({ caminho: string } | { colada: string }) & { forma?: Forma };
export interface Atelie {
  existe: boolean;
  /** Roda em um servidor, e não no computador da pessoa. */
  nuvem: boolean;
  /** O que esta máquina tem. */
  medir(): Promise<Maquina>;
  instalados(): ModeloDoEstudioId[];
  preferido(): { imagem: string; video: string; musica: string; efeito: string };
  usar(id: ModeloDoEstudioId): Promise<void>;
  /** A imagem que a pessoa quer mudar ou animar. Vazio: a colada agora ou a última que ele salvou. `para`: o modelo de vídeo que vai partir dela. */
  partida(qual: string, ctx: Contexto, para?: ModeloDoEstudioId): Promise<Partida>;
  pedir(p: PedidoDoEstudio, colada?: string): { t: Readonly<TrabalhoDoEstudio>; esperar(sinal: AbortSignal, ms: number): Promise<boolean>; caminhos: readonly string[]; /** As imagens desenhadas para uma história, na ordem. */ cenas?: readonly string[] };
  /** Em segundos, para tantas imagens ou segundos de vídeo ou de som. */
  quantoLeva(id: QuemFaz, vezes?: number): number | undefined;
  /** As vozes do aplicativo, e como tirar o texto de um arquivo sem ele passar pela IA. */
  narrar?: { prontas(): VozEmbutida[]; deSempre(): number; ler(a: Args, ctx: Contexto): Promise<{ titulo: string; texto: string; aviso?: string }> };
  /** As imagens de fundo que a pessoa disse, para a narração em vídeo. */
  fundos?(dito: string, ctx: Contexto): Promise<Partida[]>;
  /** A música que a pessoa disse para tocar atrás da narração. */
  trilha?(dito: string): Promise<NonNullable<PedidoDoEstudio['trilha']>>;
  foto(caminho: string): Promise<Foto | null>;
  lixeira(caminhos: string[]): Promise<void>;
  mostrar(ver: 'criar' | 'modelos'): void;
  /** Para o que está na fila. Devolve quantas. */
  pararTudo(): number;
  /** Nenhuma IA ligada: a pessoa fala direto com esta ferramenta. */
  semIa(): boolean;
}

/** Depois disto a conversa segue, e o aviso vem quando ficar pronta. */
export const ESPERA_MS = 90_000;

/** "6,2 GB", "67 MB". A mesma conta da tela. */
export const tamanhoDoModelo = (m: ModeloDoEstudio): string => { const b = m.arquivos.reduce((s, a) => s + a.bytes, 0); return b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`; };
/** "40 segundos", "6 minutos". */
export const tempoDito = (s: number): string => (s < 90 ? `${Math.max(1, Math.round(s))} segundo${Math.round(s) > 1 ? 's' : ''}` : `${Math.round(s / 60)} minutos`);

export const SEM_PROGRAMA = 'Ainda não tenho como criar isso neste sistema. O Estúdio funciona no Windows, no Linux de 64 bits da Intel ou da AMD e no Mac com chip da Apple.';

const gb = (mb: number): string => `${Math.round(mb / 1024)} GB`;
export function naoCabe(m: ModeloDoEstudio, maquina: Maquina, nuvem: boolean): string {
  const som = modeloDeSom(m.id), lista: readonly ModeloDoEstudio[] = som ? MODELOS_DE_SOM.filter((x) => x.faz === som.faz) : modeloDeVideo(m.id) ? MODELOS_DE_VIDEO : MODELOS_DE_IMAGEM;
  const leve = lista.find((x) => cabe(x, maquina) !== 'nao');
  return `O ${m.nome} não cabe ${nuvem ? 'neste servidor, que tem hardware fraco para isso' : 'neste computador'}: são ${tamanhoDoModelo(m)} de modelo para ${gb(maquina.ramMb)} de memória. ${leve && leve.id !== m.id ? `O ${leve.nome} cabe.` : nuvem ? 'Dá para criar no Menoli instalado no seu computador.' : `Aqui nenhum modelo de ${som ? 'som' : modeloDeVideo(m.id) ? 'vídeo' : 'imagem'} da lista cabe.`}`;
}

/** O aviso que a nuvem dá antes de cada criação. */
export const avisoDaNuvem = (maquina: Maquina, segundos?: number, tipo: TipoDeCriacao = 'imagem'): string => `Aqui eu rodo em um servidor${maquina.placaMb ? '' : ' sem placa de vídeo'}, e isso é pesado para ele. ${segundos && tipo !== 'som' ? `Da última vez levou ${tempoDito(segundos)} por ${tipo === 'video' ? 'segundo de vídeo' : 'imagem'}` : tipo === 'video' ? `Pode levar ${maquina.placaMb ? 'muitos minutos' : 'horas'} por vídeo` : `Pode levar vários minutos por ${tipo === 'som' ? 'som' : 'imagem'}`}, e enquanto isso eu respondo mais devagar. Se não der certo, é porque o hardware dele é fraco: no Menoli instalado no seu computador vai bem mais rápido.`;

export function ferramentasDoEstudio(f: Atelie): Ferramenta[] {
  const fazerDe = (a: Args): string => String(a.fazer ?? 'criar');
  const ehVideo = (a: Args): boolean => fazVideo(fazerDe(a) as Fazer);
  const cria = (a: Args): boolean => ['criar', 'mudar', 'aumentar'].includes(fazerDe(a)) || ehVideo(a);
  /** Quem escreve melhor que o modelo da vez, se a imagem leva palavras e a pessoa não disse o modelo. */
  const paraEscrever = (a: Args, m: ModeloDoEstudio | null, pedido = ''): ModeloDoEstudio | null => (m && !a.modelo && fazerDe(a) === 'criar' && pedeTexto(pedido, String(a.descricao ?? '')) ? melhorParaTexto(m, false) : null);
  const modeloPara = (a: Args, pedido?: string): ModeloDoEstudio | null => {
    const m = oDaVez(a), melhor = paraEscrever(a, m, pedido);
    return melhor && f.instalados().includes(melhor.id) ? melhor : m;
  };
  const oDaVez = (a: Args): ModeloDoEstudio | null => {
    const tem = f.instalados(), nome = String(a.modelo ?? ''), { imagem, video } = f.preferido();
    return a.fazer === 'aumentar' ? (tem.includes('aumentar') ? AUMENTAR : null) : ehVideo(a) ? escolherModeloDeVideo(nome, video, tem, a.fazer === 'animar') : escolherModelo(nome, imagem, tem, a.fazer === 'mudar');
  };

  const semModelo = async (a: Args, ctx: Contexto): Promise<Resultado> => {
    const maquina = await f.medir();
    const video = ehVideo(a), indicado = video ? recomendadoDeVideo(maquina) : recomendado(maquina);
    const serve: readonly ModeloDoEstudio[] = video ? MODELOS_DE_VIDEO.filter((m) => a.fazer !== 'animar' || m.anima) : MODELOS_DE_IMAGEM.filter((m) => a.fazer !== 'mudar' || m.edita);
    const escreve = indicado && paraEscrever(a, modeloDeImagem(indicado) ?? null, ctx.pedido);
    const bom = a.fazer === 'aumentar' ? AUMENTAR : escreve && cabe(escreve, maquina) !== 'nao' ? escreve : serve.find((m) => m.id === indicado) ?? serve.filter((m) => cabe(m, maquina) !== 'nao')[0];
    if (!bom || cabe(bom, maquina) === 'nao') throw new ErroFerramenta(naoCabe(serve[0]!, maquina, f.nuvem));
    if (!ctx.deLonge) f.mostrar('modelos');
    return { texto: `${f.instalados().length ? 'Nenhum dos modelos que você já baixou faz isso' : `Para criar ${video ? 'vídeos' : 'imagens'} eu preciso de um modelo, e nenhum foi baixado ainda`}. ${ctx.deLonge ? 'No computador, abra o Estúdio' : 'Abri o Estúdio com a lista'}: para esta máquina eu indico o ${bom.nome}, que tem ${tamanhoDoModelo(bom)}.${video && cabe(bom, maquina) === 'processador' ? ' Sem placa de vídeo, cada vídeo pode levar horas.' : ''} Baixar é só com o seu clique.`, paraIa: `Nada foi criado: falta baixar um modelo, e isso só a pessoa pode fazer, com um clique na tela do Estúdio. Indicado: ${bom.nome}, ${tamanhoDoModelo(bom)}. Não tente de novo agora.` };
  };

  const contar = async (p: PedidoDoEstudio, m: ModeloDoEstudio, w: ReturnType<Atelie['pedir']>): Promise<Resultado> => {
    const n = w.caminhos.length, video = fazVideo(p.fazer);
    const fotos = (await Promise.all(w.caminhos.map((c) => f.foto(c).catch(() => null)))).filter((x) => x !== null);
    const oque = p.fazer === 'animar' ? 'dei movimento à foto' : video ? `criei um vídeo de ${p.segundos} segundos` : p.fazer === 'aumentar' ? 'aumentei a imagem' : p.fazer === 'mudar' ? 'fiz a mudança em uma imagem nova' : n > 1 ? `criei ${n} imagens` : 'criei a imagem';
    return {
      texto: `Pronto, ${oque} com o ${m.nome}. ${n > 1 ? 'Estão' : 'Está'} na pasta Menoli, dentro de ${video ? 'Vídeos' : 'Imagens'}.${w.t.agora ? ` ${w.t.agora}` : ''}${temPartida(p.fazer) ? ` A ${p.fazer === 'animar' ? 'foto' : 'original'} continua igual.` : ''}`, fala: `Pronto, ${oque}.`,
      paraIa: `Feito com o ${m.nome}. A pessoa já está vendo o resultado na conversa. Você não viu ${video ? 'o vídeo' : 'a imagem'}: não descreva como ficou.${w.t.agora ? ` ${w.t.agora}` : ''} Arquivo${n > 1 ? 's' : ''}:\n${w.caminhos.join('\n')}`,
      resumo: w.t.imagens.map((i) => i.nome).join(', '), rastro: w.caminhos.map((caminho) => ({ fez: 'criou' as const, caminho })), ...(fotos.length ? { fotos } : {}),
      desfazer: async () => { await f.lixeira([...w.caminhos]); return n > 1 ? 'Mandei as imagens para a Lixeira.' : `Mandei ${video ? 'o vídeo' : 'a imagem'} para a Lixeira.`; },
    };
  };

  return [{
    nome: 'estudio', titulo: 'Estúdio', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Cria uma imagem, arte, logo ou ilustração do zero, muda uma que já existe (troca o fundo ou o estilo, põe ou tira algo) e aumenta a resolução. Cria um vídeo curto do zero ou dá movimento a uma foto. Cortar, borrar e escrever em cima: editar_imagem. Música e efeito: criar_som. Só se pedirem.',
    parametros: esquema({
      fazer: { type: 'string', description: '"video": clipe sem narração; "animar": vídeo a partir de uma foto; "abrir": mostra a tela; "modelos": a lista; "usar_modelo": troca o de sempre; "parar": o que está criando', enum: ['criar', 'mudar', 'aumentar', 'video', 'animar', 'parar', 'abrir', 'modelos', 'usar_modelo'] },
      descricao: { type: 'string', description: 'O que o modelo lê: em inglês, com assunto, cenário, luz, estilo e enquadramento. Texto que aparece escrito vai entre aspas, no idioma da pessoa. Em "mudar", só o que muda. Em vídeo, também a ação e a câmera; em "animar", só isso', maxLength: MAX_DESCRICAO },
      imagem: { type: 'string', description: 'A de partida. Vazio: a colada agora ou a última salva', maxLength: 1000 },
      forma: { type: 'string', description: 'Padrão: quadrada', enum: FORMAS_DE_IMAGEM.map((x) => x.id) },
      quantas: { type: 'number', description: `De 1 a ${MAX_DE_UMA_VEZ}` },
      segundos: { type: 'number', description: 'Vídeo: 3 ou 5. Padrão: 5' },
      modelo: { type: 'string', description: 'Só se ela disser qual, como "Z-Image"', maxLength: 60 },
    }),
    frases: ['cria uma imagem de {descricao}', 'crie uma imagem de {descricao}', 'gera uma imagem de {descricao}', 'gere uma imagem de {descricao}', 'cria um {fazer:video} de {descricao}', 'crie um {fazer:video} de {descricao}'],
    // Com uma IA, é ela que escreve a descrição.
    pronta: () => f.semIa(),
    exigeSempre: async (a) => (f.nuvem && cria(a) && modeloPara(a) ? 'Neste servidor isso demora.' : null),
    detalhe: async (a) => {
      const m = modeloPara(a), oque = a.fazer === 'video' ? 'Criar o vídeo' : a.fazer === 'animar' ? 'Dar movimento à foto' : a.fazer === 'aumentar' ? 'Aumentar a imagem' : a.fazer === 'mudar' ? 'Mudar a imagem' : 'Criar a imagem';
      return `${oque}${m ? ` com o ${m.nome}` : ''}${a.descricao ? `: ${String(a.descricao).slice(0, 400)}` : ''}${f.nuvem && m ? `\n\n${avisoDaNuvem(await f.medir(), f.quantoLeva(m.id), ehVideo(a) ? 'video' : 'imagem')}` : ''}`;
    },
    executar: async (a, ctx) => {
      const fazer = fazerDe(a);
      if (fazer === 'abrir' || fazer === 'modelos') {
        if (ctx.deLonge) throw new ErroFerramenta('O Estúdio abre na tela do computador.');
        f.mostrar(fazer === 'abrir' ? 'criar' : 'modelos');
        return { texto: fazer === 'abrir' ? 'Abri o Estúdio.' : 'Estes são os modelos, do mais leve ao melhor.' };
      }
      if (fazer === 'parar') { const n = f.pararTudo(); return { texto: n ? 'Parei de criar.' : 'Não estou criando nada agora.' }; }
      if (!f.existe) throw new ErroFerramenta(SEM_PROGRAMA);
      if (fazer === 'usar_modelo') {
        const m = acharModelo(String(a.modelo ?? '')) ?? acharModeloDeVideo(String(a.modelo ?? '')) ?? acharModeloDeSom(String(a.modelo ?? ''));
        if (!m) throw new ErroFerramenta(`Não conheço esse modelo. Os que eu tenho: ${[...MODELOS_DE_IMAGEM, ...MODELOS_DE_VIDEO, ...MODELOS_DE_SOM].map((x) => x.nome).join(', ')}.`);
        if (!f.instalados().includes(m.id)) { if (!ctx.deLonge) f.mostrar('modelos'); return { texto: `O ${m.nome} ainda não foi baixado. São ${tamanhoDoModelo(m)}, e baixar é só com o seu clique, no Estúdio.` }; }
        await f.usar(m.id);
        return { texto: `Certo, agora eu crio ${{ musica: 'músicas', efeito: 'efeitos sonoros', nada: modeloDeVideo(m.id) ? 'vídeos' : 'imagens' }[modeloDeSom(m.id)?.faz ?? 'nada']} com o ${m.nome}. ${usoDito(m)}` };
      }
      const qual = fazer as Fazer, video = fazVideo(qual), descricao = String(a.descricao ?? '').trim();
      if (fazer !== 'aumentar' && !descricao) throw new ErroFerramenta(fazer === 'mudar' ? 'O que eu mudo na imagem?' : fazer === 'animar' ? 'O que se mexe na foto?' : video ? 'Como você quer o vídeo?' : 'Como você quer a imagem?');
      const recusa = recusaDoEstudio(qual, ctx.pedido, descricao);
      if (recusa) throw new ErroFerramenta(recusa);
      const daVez = oDaVez(a), quemEscreve = paraEscrever(a, daVez, ctx.pedido), escreve = quemEscreve && cabe(quemEscreve, await f.medir()) !== 'nao' ? quemEscreve : null;
      const m = escreve && f.instalados().includes(escreve.id) ? escreve : daVez;
      if (!m) return semModelo(a, ctx);
      const quer = a.modelo ? (video ? acharModeloDeVideo : acharModelo)(String(a.modelo)) : undefined;
      const maquina = await f.medir(), como = cabe(m, maquina);
      if (como === 'nao') throw new ErroFerramenta(naoCabe(m, maquina, f.nuvem));
      const partida = temPartida(qual) ? await f.partida(String(a.imagem ?? '').trim(), ctx, ...(video ? [m.id] : [])) : null;
      const p: PedidoDoEstudio = {
        fazer: qual, modelo: m.id, titulo: ctx.pedido || descricao || 'Aumentar a imagem', descricao, forma: partida?.forma ?? FORMAS_DE_IMAGEM.find((x) => x.id === a.forma)?.id ?? (video ? 'deitada' : 'quadrada' satisfies Forma),
        quantas: fazer === 'criar' ? Math.min(MAX_DE_UMA_VEZ, Math.max(1, Math.round(Number(a.quantas) || 1))) : 1, ...(video ? { segundos: duracaoDe(a.segundos ?? 5) } : {}), ...(partida && 'caminho' in partida ? { origem: partida.caminho } : {}),
      };
      const w = f.pedir(p, partida && 'colada' in partida ? partida.colada : undefined);
      let dito = '';
      const relogio = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== dito) ctx.contar?.(dito = agora); }, 700);
      const acabou = await w.esperar(ctx.sinal, ESPERA_MS).finally(() => clearInterval(relogio));
      const dica = !escreve ? '' : escreve.id === m.id ? ` Usei o ${m.nome} porque a imagem leva texto, e ele erra menos.` : ` O ${m.nome} costuma errar palavras. Para texto, o ${escreve.nome} escreve melhor: são ${tamanhoDoModelo(escreve)}, e você baixa no Estúdio.`;
      const outro = dica || (quer && quer.id !== m.id ? ` Usei o ${m.nome}, porque o ${quer.nome} ${f.instalados().includes(quer.id) ? `não ${video ? 'parte de uma foto' : 'muda imagens'}` : 'ainda não foi baixado'}.` : '');
      if (!acabou) {
        const leva = f.quantoLeva(m.id, w.t.vezes), espera = w.t.estado === 'esperando';
        return { texto: `${espera ? `${w.t.agora}. Começo sozinho depois` : `Ainda estou criando, com o ${m.nome}. ${leva ? `Costuma levar ${tempoDito(leva)}` : como !== 'bem' ? cabeDito(m, maquina) : video ? 'Vídeo leva alguns minutos' : 'A primeira vez é a mais demorada'}`}. Aviso quando ficar ${video ? 'pronto' : 'pronta'}.${outro}`, paraIa: `${espera ? w.t.agora : 'Ainda criando'}. ${video ? 'O vídeo aparece sozinho na conversa quando ficar pronto' : 'A imagem aparece sozinha na conversa quando ficar pronta'}: não peça de novo nem espere.${outro}` };
      }
      if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
      if (w.t.estado === 'erro') throw new ErroFerramenta(`${w.t.agora}${f.nuvem ? ' Aqui na nuvem o hardware é fraco para isso.' : ''}`);
      const r = await contar(p, m, w);
      return { ...r, texto: `${r.texto}${outro}`, paraIa: `${r.paraIa}${outro}` };
    },
  }];
}
