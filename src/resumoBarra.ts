import { BARRA_VAZIA, trocaDaBarra, type EstadoDaBarra, type PedidoDaBarra } from '../nucleo/barra';
import { ordemDeFala } from '../nucleo/texto';
import { estadoVisual, useEstado } from './estado';
import { MAX_NA_FILA, porNaFila, trabalhando } from './fila';
import { temCartao } from './resumoMini';
import { ordemDaChamada } from './chamada';
import type { ControleDeVoz } from './voz/controle';

type Estado = ReturnType<typeof useEstado.getState>;
const temJanela = (s: Estado): boolean => s.janela !== 'nenhuma' || s.previa !== null || s.teleprompter !== null || s.vendoMudancas !== '';

interface Pedido { texto: string; antes: ReadonlySet<string>; janela: boolean; /** Já começou a trabalhar nele. */ andou: boolean; aviso: string }

/** O que a barra mostra: só o pedido feito por ela, nunca a conversa de antes. */
export function resumoDaBarra(s: Estado, p: Pedido | null, cor: string): EstadoDaBarra {
  const c = s.retrato?.config;
  const base: EstadoDaBarra = {
    ...BARRA_VAZIA, nome: c?.nome ?? 'Menoli', tema: c?.tema ?? 'verde', cor, ligado: s.ligado === 'sim', estado: estadoVisual(s),
    forma: c?.corpo === 'avatar' ? 'personagem' : c?.forma ?? 'esfera', pecas: (c?.corpo !== 'avatar' && s.retrato?.desenhos.find((x) => x.id === c?.forma)?.pecas) || '',
    chama: temCartao(s) ? 'cartao' : p && !p.janela && temJanela(s) ? 'janela' : '',
  };
  if (!p) return base;
  if (p.aviso) return { ...base, pergunta: p.texto, resposta: p.aviso, etapa: 'erro' };
  if (s.fila.some((x) => x.texto === p.texto)) return { ...base, pergunta: p.texto, etapa: 'fila', passo: s.filaParada ? 'A fila parou. Abra a conversa para continuar.' : 'Faço este quando terminar o outro' };
  const t = trocaDaBarra(s.falas, p.antes, p.texto);
  const andando = trabalhando(s);
  if (t.achou && andando) p.andou = true;
  if (!andando && t.achou && (t.resposta || p.andou)) return t.resposta ? { ...base, pergunta: p.texto, resposta: t.resposta, etapa: t.erro ? 'erro' : 'pronta' } : base;
  return { ...base, pergunta: p.texto, resposta: t.resposta, etapa: 'fazendo', passo: s.passo };
}

/** Liga a barra à conversa da janela grande. O pedido entra como se fosse escrito nela. */
export function ligarBarra(voz: Pick<ControleDeVoz, 'pedir' | 'interromper' | 'falante'>, app: { contar(e: EstadoDaBarra): void; aoPedir(f: (m: PedidoDaBarra | { tipo: 'aberta'; sim: boolean }) => void): void }): void {
  let pedido: Pedido | null = null;
  let ligada = false;
  let antes = '';
  const contar = (): void => {
    if (!ligada) return;
    const e = resumoDaBarra(useEstado.getState(), pedido, getComputedStyle(document.documentElement).getPropertyValue('--cor').trim());
    const texto = JSON.stringify(e);
    if (texto !== antes) { antes = texto; app.contar(e); }
  };
  useEstado.subscribe((s, velho) => { contar(); if (ligada && s.retrato?.config.tema !== velho.retrato?.config.tema) setTimeout(contar, 100); });
  app.aoPedir((m) => {
    const s = useEstado.getState();
    if (m.tipo === 'aberta') {
      // Fechada com tudo pronto, a próxima vez começa limpa. No meio do trabalho, ela volta mostrando ele.
      if (!m.sim && pedido && !['fazendo', 'fila'].includes(resumoDaBarra(s, pedido, '').etapa)) pedido = null;
      if (m.sim) { ligada = true; antes = ''; contar(); } else { contar(); ligada = false; }
    } else if (m.tipo === 'parar') voz.interromper();
    else if (m.tipo === 'conversa') useEstado.setState({ janela: 'conversa' });
    else if (m.tipo === 'pedir') {
      const livre = !trabalhando(s) || s.leitura !== null;
      if (!livre && ordemDeFala(m.texto) === 'parar') return voz.interromper();
      if (!livre && ordemDaChamada(m.texto, '')) return;
      pedido = { texto: m.texto.trim(), antes: new Set(s.falas.map((f) => f.id)), janela: temJanela(s), andou: false, aviso: '' };
      if (s.ligado !== 'sim') pedido.aviso = 'Estou sem conexão com o programa. Tente de novo em instantes.';
      else if (!livre) { if (!porNaFila(m.texto, [], [])) pedido.aviso = `Já tem ${MAX_NA_FILA} pedidos na fila. Espere eu terminar um.`; }
      else { if (!s.leitura) voz.falante.calar(); if (voz.pedir(m.texto)) pedido = null; }
      contar();
    }
  });
}
