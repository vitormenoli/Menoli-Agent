import type { Assistente } from './assistente';
import { ehIdDeConversa, emTexto, nomeDeArquivo, type Conversas } from './conversas';
import { ErroFerramenta } from './ferramentas/registro';
import { ehIdDeProjeto } from './projetos';
import type { DoCliente, DoServidor } from './protocolo';

type Pedido = Extract<DoCliente, { tipo: 'conversas' | 'conversa' }>;

/** Os cliques no histórico, iguais no PC e no celular. `responder` vai só para quem clicou. */
export async function mexerNasConversas(m: Pedido, d: { conversas: Conversas; assistente: Assistente; nome: string; responder(m: DoServidor): void; emitir(m: DoServidor): void; salvar(nome: string, texto: string): Promise<void> | void }): Promise<void> {
  const { conversas, assistente } = d;
  if (m.tipo === 'conversas') {
    const busca = typeof m.busca === 'string' ? m.busca.slice(0, 200) : '';
    const projeto = ehIdDeProjeto(m.projeto) ? m.projeto : '';
    return d.responder({ tipo: 'conversas', busca, projeto, itens: await conversas.listar({ busca, projeto, max: 300 }), total: await conversas.quantas(), atual: conversas.aberta?.id ?? '' });
  }
  const limpar = (): void => { assistente.novaConversa(); d.emitir({ tipo: 'conversa_limpa' }); };
  if (m.fazer === 'voltar_um') return assistente.voltarUm(String(m.id));
  if (m.fazer === 'apagar_todas') {
    // Com o modo sem censura ligado, a conversa da tela é a dele, e ela não está no histórico.
    if (!assistente.semCensura) limpar();
    const n = await conversas.apagarTodas();
    return d.responder({ tipo: 'aviso', titulo: 'Histórico', texto: n ? `Apaguei ${n === 1 ? '1 conversa' : `${n} conversas`}.` : 'Não tinha nenhuma conversa guardada.', falar: false, tom: 'ok' });
  }
  try {
    if (m.fazer === 'continuar_de') {
      const inteira = conversas.guardada;
      await assistente.continuarDe(String(m.id), m.semEle === true);
      return d.responder({ tipo: 'aviso', titulo: m.semEle ? 'Peça de outro jeito' : 'Continuando daqui', texto: inteira ? 'A conversa inteira continua no histórico.' : 'O que veio depois saiu desta conversa.', falar: false, tom: 'info' });
    }
    if (m.fazer === 'exportar' && m.id === '') {
      if (assistente.semCensura) throw new ErroFerramenta('A conversa do modo sem censura não fica guardada, então eu não salvo.');
      const c = conversas.aberta;
      if (!c?.falas.length) throw new ErroFerramenta('Esta conversa ainda está vazia.');
      return await d.salvar(`${nomeDeArquivo(c.titulo)}.md`, emTexto(c, d.nome));
    }
    if (!('id' in m) || !ehIdDeConversa(m.id)) return;
    if (m.fazer === 'abrir') {
      assistente.cancelar();
      if (!await assistente.retomar(m.id)) throw new ErroFerramenta('Não consegui abrir essa conversa.');
    } else if (m.fazer === 'fixar' || m.fazer === 'soltar') await conversas.fixar(m.id, m.fazer === 'fixar');
    else if (m.fazer === 'renomear') { if (typeof m.titulo === 'string') await conversas.renomear(m.id, m.titulo); }
    else if (m.fazer === 'exportar') {
      const c = await conversas.ver(m.id);
      if (!c) throw new ErroFerramenta('Não achei mais essa conversa.');
      await d.salvar(`${nomeDeArquivo(c.titulo)}.md`, emTexto(c, d.nome));
    } else if (m.fazer === 'apagar') {
      const agora = conversas.aberta?.id === m.id;
      // Pelo registro, para o "Desfazer" valer.
      if (await assistente.acaoDoPainel('apagar_conversa', { qual: m.id }) && agora && !assistente.semCensura) limpar();
    }
  } catch (e) {
    if (!(e instanceof ErroFerramenta)) throw e;
    d.responder({ tipo: 'aviso', titulo: 'Histórico', texto: e.message, falar: false, tom: 'erro' });
  }
}
