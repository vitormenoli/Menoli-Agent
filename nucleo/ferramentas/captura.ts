import { ALVOS_DO_PRINT, MAX_MONITOR, MINUTOS_DO_VIDEO, minutosDitos, pediuGravar, pediuPrint, QUALIDADES_DO_VIDEO, tamanhoDito, tempoGravado, VIDEO, type AlvoDoPrint, type ConfigGravador, type EstadoGravador } from '../captura';
import { esquema, type Args } from '../esquema';
import { gravando } from '../gravacao';
import type { Foto } from '../midia';
import type { Config } from '../tipos';
import type { Ferramenta, Resultado } from './registro';

export interface Print { caminho: string; nome: string; largura: number; altura: number; copiou: boolean; foto: Foto }
export interface Impressora {
  /** Fotografa, confere se há algo proibido na imagem e só então salva. */
  tirar(p: { alvo: AlvoDoPrint; monitor: number }): Promise<Print>;
}

export interface Gravado { caminho: string; nome: string; ms: number; bytes: number; foto?: Foto; /** Por que parou sem ninguém pedir. */ motivo?: string }
export interface GravadorDeTela {
  /** Só o aplicativo para Windows grava. */
  existe: boolean;
  estado(): EstadoGravador;
  /** Erro com o motivo, se não der para gravar agora. Não abre nada. */
  conferir(): Promise<void>;
  comecar(o: ConfigGravador): Promise<{ nome: string; monitor: number; monitores: number }>;
  /** Nulo quando não havia nada gravando. */
  parar(): Promise<Gravado | null>;
}

const comEscolhas = (a: Args, c: Readonly<Config>): ConfigGravador => ({
  ...c.gravador,
  ...(typeof a.microfone === 'boolean' ? { microfone: a.microfone } : {}), ...(typeof a.som === 'boolean' ? { som: a.som } : {}),
  ...(Number(a.monitor) > 0 ? { monitor: Math.min(MAX_MONITOR, Math.ceil(Number(a.monitor))) } : {}), ...(Number(a.minutos) > 0 ? { minutos: Math.min(MINUTOS_DO_VIDEO.max, Math.ceil(Number(a.minutos))) } : {}),
  ...(QUALIDADES_DO_VIDEO.some((q) => q === a.qualidade) ? { qualidade: a.qualidade as ConfigGravador['qualidade'] } : {}),
});
/** O microfone e o som do PC que a pessoa ainda não deixou ligados nas opções. */
const ouveMais = (o: ConfigGravador, c: Readonly<Config>): string => [o.microfone && !c.gravador.microfone ? 'o microfone' : '', o.som && !c.gravador.som ? 'o som do PC' : ''].filter(Boolean).join(' e ');

export function detalheDaGravacao(o: ConfigGravador, primeira: boolean): string {
  return [
    `Monitor: ${o.monitor || 'o que você está usando'}\nSom do PC: ${o.som ? 'sim' : 'não'}\nMicrofone: ${o.microfone ? 'sim' : 'não'}\nQualidade: ${VIDEO[o.qualidade].nome}\nParo sozinho em ${minutosDitos(o.minutos)}.`,
    'Tudo que aparecer na tela entra no vídeo, inclusive mensagens, senhas e as minhas janelinhas. O vídeo fica neste PC, na pasta Menoli, dentro de Vídeos, e não vai para a IA.',
    `Enquanto eu gravo, um aviso fica aceso no alto da minha janela, com o tempo. Para parar, clique nele ou diga "para de gravar".${primeira ? '\nDepois deste clique, gravo quando você pedir, sem perguntar de novo.' : ''}`,
  ].join('\n\n');
}

/** A resposta de um vídeo pronto. Serve para quem mandou parar e para quando ele para sozinho. */
export const contarGravado = (g: Gravado): string => `${g.motivo ? `Parei de gravar: ${g.motivo}` : 'Pronto, parei de gravar.'} Salvei ${g.nome}, com ${tempoGravado(g.ms)}${g.bytes ? ` e ${tamanhoDito(g.bytes)}` : ''}, na pasta Menoli, dentro de Vídeos.`;
export const resultadoDoGravado = (g: Gravado): Resultado => ({ texto: contarGravado(g), fala: `Parei de gravar. O vídeo ficou com ${tempoGravado(g.ms)}.`, resumo: g.nome, rastro: [{ fez: 'criou', caminho: g.caminho }], ...(g.foto ? { fotos: [g.foto] } : {}) });

export function ferramentasDeCaptura(o: { impressora: Impressora; gravador: GravadorDeTela; /** A pessoa clicou na primeira gravação. */ lembrar(): void; lixeira(caminhos: string[]): Promise<void> }): Ferramenta[] {
  const monitor = { type: 'number' as const, description: 'Número do monitor, só se a pessoa disser. Sem isto, o que está em uso.' };
  const g = o.gravador;
  return [
    {
      nome: 'tirar_print', titulo: 'Tirar um print', grupo: 'tela', nivel: 'confirmar', autonoma: 'sempre',
      descricao: 'Tira um print da tela, salva como imagem no PC da pessoa e copia para colar em outro programa. Use quando ela pedir um print, screenshot ou captura. Você não vê a imagem: para olhar, use ver_tela, ou ver_imagem depois do print.',
      parametros: esquema({ alvo: { type: 'string', enum: [...ALVOS_DO_PRINT], description: '"tela" é o monitor em uso, "janela" é só a janela da frente e "tudo" junta todos os monitores' }, monitor }),
      // Fica no PC e a pessoa pediu: sem cartão. Se a ideia for da IA, ela pergunta.
      liberada: (_a, _c, { ia, pedido }) => !ia || pediuPrint(pedido),
      detalhe: (a) => `Um print ${a.alvo === 'janela' ? 'da janela da frente' : a.alvo === 'tudo' ? 'de todos os monitores' : a.monitor ? `do monitor ${String(a.monitor)}` : 'da sua tela'}. Ele fica neste PC, na pasta Menoli, dentro de Imagens.`,
      executar: async (a) => {
        const p = await o.impressora.tirar({ alvo: ALVOS_DO_PRINT.find((x) => x === a.alvo) ?? 'tela', monitor: Math.max(0, Math.trunc(Number(a.monitor ?? 0)) || 0) });
        return {
          texto: `Pronto, salvei ${p.nome} na pasta Menoli, dentro de Imagens.${p.copiou ? ' Também copiei: é só colar com Ctrl+V.' : ''}`, fala: `Print salvo${p.copiou ? ' e copiado' : ''}.`,
          resumo: `${p.nome}, ${p.largura} por ${p.altura}`, rastro: [{ fez: 'criou', caminho: p.caminho }], fotos: [p.foto],
          desfazer: async () => { await o.lixeira([p.caminho]); return `Mandei ${p.nome} para a Lixeira.`; },
        };
      },
    },
    {
      nome: 'gravar_tela', titulo: 'Gravar a sua tela', grupo: 'tela', nivel: 'confirmar', nivelMinimo: 'confirmar',
      descricao: 'Começa a gravar a tela em vídeo, no PC da pessoa. Só quando ela pedir para gravar ou filmar a tela. Para parar, parar_de_gravar. Som, microfone, tempo e qualidade só se ela disser: sem isso, valem as opções dela.',
      parametros: esquema({
        microfone: { type: 'boolean', description: 'Gravar também o microfone' }, som: { type: 'boolean', description: 'Gravar também o som do PC' }, monitor,
        minutos: { type: 'number', description: 'Parar sozinho depois deste tempo' }, qualidade: { type: 'string', enum: [...QUALIDADES_DO_VIDEO], description: 'Só se ela disser' },
      }),
      liberada: (a, c, { ia, pedido }) => c.gravarTela && !ouveMais(comEscolhas(a, c), c) && (!ia || pediuGravar(pedido)),
      // Vale também com "Permitir tudo": a tela nunca é gravada pela primeira vez, nem por ideia da IA, sem um clique.
      exigeSempre: (a, c, { ia, pedido }) => {
        const mais = ouveMais(comEscolhas(a, c), c);
        return !c.gravarTela ? 'É a primeira vez que eu gravo a sua tela.' : mais ? `Desta vez, ${mais} também entra${mais.includes(' e ') ? 'm' : ''} no vídeo.` : ia && !pediuGravar(pedido) ? 'Você não falou em gravar: a ideia foi minha.' : null;
      },
      botao: (_a, c) => (c.gravarTela ? undefined : 'Permitir gravar'),
      detalhe: async (a, c) => { await g.conferir(); return detalheDaGravacao(comEscolhas(a, c), !c.gravarTela); },
      executar: async (a, { deposito }) => {
        const c = deposito.ler().config;
        const quer = comEscolhas(a, c);
        const r = await g.comecar(quer);
        if (!c.gravarTela) o.lembrar();
        const ouve = [quer.som ? 'o som do PC' : '', quer.microfone ? 'o microfone' : ''].filter(Boolean).join(' e ');
        return {
          texto: `Gravando ${r.monitores > 1 ? `o monitor ${r.monitor}` : 'a sua tela'}${ouve ? `, com ${ouve}` : ', sem som'}. Paro sozinho em ${minutosDitos(quer.minutos)}. Para parar antes, diga "para de gravar" ou clique no aviso no alto da janela.`,
          fala: 'Gravando.', resumo: r.nome,
        };
      },
    },
    {
      nome: 'parar_de_gravar', titulo: 'Parar de gravar a tela', grupo: 'tela', nivel: 'livre', descricao: 'Para a gravação da tela e salva o vídeo.', parametros: esquema(),
      executar: async (_a, { deposito }) => {
        const r = await g.parar();
        if (r) return resultadoDoGravado(r);
        return { texto: `Eu não estou gravando a tela.${gravando(deposito.ler()) ? ' O modo gravação está ligado: para sair dele, diga "terminei de gravar".' : ''}` };
      },
    },
  ];
}
