import { cortarFrase, type EstadoMini } from '../nucleo/mini';
import { daBolinha, venceu, type Limite } from '../nucleo/limites';
import { estadoVisual, useEstado } from './estado';

type Estado = ReturnType<typeof useEstado.getState>;

/** Um cartão esperando a resposta da pessoa. Ele só existe na janela grande. */
export const temCartao = (s: Estado): boolean => s.confirmacao !== null || s.retrato?.reuniao?.etapa === 'pedido' || s.retrato?.legenda?.etapa === 'pedido' || s.retrato?.mao?.etapa === 'pedido';

/** O pouco que a janelinha mostra. Nada de conversa inteira, chave ou configuração. */
export function resumoMini(s: Estado, cor: string): EstadoMini {
  const c = s.retrato?.config;
  const ultima = s.falas.at(-1);
  const d = s.retrato?.ditado;
  const r = s.retrato?.reuniao;
  const b = c?.limites?.mostrar ? daBolinha(s.retrato?.limites ?? [], c.cerebro) : null;
  const usado = (l: Limite | null) => l && (venceu(l, Date.now()) ? 0 : l.usado);
  return {
    estado: estadoVisual(s),
    frase: cortarFrase((s.escutando && s.parcial) || (s.servidor !== 'dormindo' && s.passo) || ultima?.texto || ''),
    microfone: (c?.voz.mutado || s.chamada?.mudo) && c?.voz.ouvir !== 'desligado' ? 'mutado' : s.atento ? 'aberto' : 'fechado',
    cor, nome: c?.nome ?? 'Menoli',
    forma: c?.corpo === 'avatar' ? 'personagem' : c?.forma ?? 'esfera',
    pecas: (c?.corpo !== 'avatar' && s.retrato?.desenhos.find((x) => x.id === c?.forma)?.pecas) || '',
    cartao: temCartao(s), jogo: s.retrato?.jogo?.ligado === true,
    ditado: d?.ligado ? { programa: d.programa, aviso: d.aviso } : null,
    reuniao: r?.etapa === 'anotando' || r?.etapa === 'pausada' ? { tempo: r.tempo, desde: r.desde } : null,
    chamada: s.chamada && { ...s.chamada, mudo: s.chamada.mudo || c?.voz.mutado === true },
    gravando: s.retrato?.gravador?.etapa === 'gravando' ? s.retrato.gravador.desde : 0,
    limites: b && { nome: s.retrato?.provedores.find((p) => p.id === b.provedor)?.nome.replace(/ \((?:CLI|API)\)$/, '') ?? '', sessao: usado(b.sessao), semana: usado(b.semana) },
  };
}

/** Conta para o aplicativo o que mudou, só quando muda. */
export function contarParaMini(contar: (e: EstadoMini) => void): void {
  let antes = '';
  let erro: ReturnType<typeof setTimeout> | undefined;
  const olhar = (s: Estado) => {
    const agora = resumoMini(s, getComputedStyle(document.documentElement).getPropertyValue('--cor').trim());
    // O vermelho do erro passa sozinho, sem mudar nada no estado.
    if (agora.estado === 'erro' && s.erroAte > Date.now()) { clearTimeout(erro); erro = setTimeout(() => olhar(useEstado.getState()), s.erroAte - Date.now() + 50); }
    const texto = JSON.stringify(agora);
    if (texto === antes) return;
    antes = texto;
    contar(agora);
  };
  // A cor só troca depois que a tela aplica o tema novo.
  useEstado.subscribe((s, velho) => { olhar(s); if (s.retrato?.config.tema !== velho.retrato?.config.tema) setTimeout(() => olhar(useEstado.getState()), 100); });
}
