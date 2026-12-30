import { cortarFrase, type EstadoMini } from '../nucleo/mini';
import { estadoVisual, useEstado } from './estado';

type Estado = ReturnType<typeof useEstado.getState>;

/** O pouco que a janelinha mostra. Nada de conversa inteira, chave ou configuração. */
export function resumoMini(s: Estado, cor: string): EstadoMini {
  const c = s.retrato?.config;
  const ultima = s.falas.at(-1);
  // O ditado chega em outra parte do projeto: sem ele, fica nulo.
  const d = (s.retrato as { ditado?: { ligado: boolean; programa: string; aviso: string } } | null)?.ditado;
  return {
    estado: estadoVisual(s),
    frase: cortarFrase((s.escutando && s.parcial) || (s.servidor !== 'dormindo' && s.passo) || ultima?.texto || ''),
    microfone: c?.voz.mutado && c.voz.ouvir !== 'desligado' ? 'mutado' : s.atento ? 'aberto' : 'fechado',
    cor, nome: c?.nome ?? 'Menoli',
    cartao: s.confirmacao !== null, jogo: s.retrato?.jogo?.ligado === true,
    ditado: d?.ligado ? { programa: d.programa, aviso: d.aviso } : null,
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
