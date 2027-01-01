import type { PartesDaLive } from '../../nucleo/ferramentas/live';
import { ChatDaLive, LIVE, type EstadoDaLive, type MensagemDaLive } from '../../nucleo/live';
import type { Provedor } from '../../nucleo/provedores/tipos';

const DITAS: ReadonlyArray<readonly [quem: string, texto: string, valor?: string]> = [
  ['ana.dev', 'boa noite!!'], ['Caio', 'roda no mac?'], ['bia_codes', 'vc usa qual modelo?'], ['Leo', 'que projeto top'], ['duda', 'isso roda no Mac?'], ['Rafa', 'dá pra usar sem internet?', 'R$ 10,00'],
  ['joao_92', 'qual o modelo que você está usando?'], ['Nina', 'Roda no mac??'], ['Téo', 'faz um vídeo ensinando a criar agentes'], ['Malu', 'precisa de placa de vídeo boa?'],
];

/** Uma live de mentira, com mensagens inventadas: o site não fala com o YouTube. */
export function liveDaDemo(o: { mudou(e: EstadoDaLive): void; mostrar(): void }): { partes: PartesDaLive; estado(): EstadoDaLive; ligada(): boolean } {
  let chat: ChatDaLive | null = null;
  const TITULO = 'Live de demonstração, com um chat inventado';
  const estado = (): EstadoDaLive => ({ chave: true, live: chat && { video: 'demonstracao', titulo: TITULO, etapa: 'lendo', assistindo: 128, ...chat.estado() } });
  const mudou = (): void => o.mudou(estado());
  const ia = { passo: async (p: { sistema: string }) => ({ texto: p.sistema.includes('<chat>') ? 'RESUMO: O chat quer saber onde o projeto roda e qual modelo está em uso.\n- Muita gente perguntou se roda no Mac.\n- Ideia de vídeo: como criar agentes do zero.' : 'Esta é a demonstração, então a minha resposta é simulada. No aplicativo, quem responde é a IA que você escolheu.', pedidos: [] }) } as unknown as Provedor;
  return {
    estado, ligada: () => chat !== null,
    partes: {
      chat: () => chat, titulo: () => TITULO, temChave: () => true, exemplo: 'https://youtube.com/live/demonstracao', mostrar: o.mostrar, mudou,
      ia: () => ({ ia, max: 7000 }), quem: () => ({ nome: 'Menoli', dono: '' }),
      entrar: async () => {
        chat = new ChatDaLive();
        const desde = Date.now();
        chat.receber({ mensagens: DITAS.map(([quem, texto, valor], i): MensagemDaLive => ({ id: `d${i}`, autor: quem, quem, texto, em: desde + i, tipo: valor ? 'apoio' : 'texto', ...(valor ? { valor } : {}) })), apagadas: [], banidos: [], acabou: false, proxima: '', espera: 0 });
        mudou();
      },
      canal: () => null, entrarNoMeu: async () => undefined, config: () => LIVE, guardar: () => undefined, porCima: () => false,
      sair: () => { const havia = chat !== null; chat = null; if (havia) mudou(); return havia; },
    },
  };
}
