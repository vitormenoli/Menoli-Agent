import { lerRecado } from '../nucleo/recados';
import { enviar, useEstado, type Enviado } from './estado';

/** Um pedido escrito enquanto ele ainda trabalhava no anterior. */
export interface NaFila { id: number; texto: string; anexos: string[]; vistos: Enviado[] }
export const MAX_NA_FILA = 10;

type Tela = ReturnType<typeof useEstado.getState>;
const { getState: ler, setState: mudar } = useEstado;
let contador = 0;

export const trabalhando = (s: Pick<Tela, 'servidor' | 'confirmacao'>): boolean => s.servidor === 'pensando' || s.servidor === 'trabalhando' || s.confirmacao !== null;

export function porNaFila(texto: string, anexos: string[], vistos: Enviado[]): boolean {
  if (ler().fila.length >= MAX_NA_FILA) return false;
  mudar((s) => ({ fila: [...s.fila, { id: ++contador, texto: texto.trim(), anexos, vistos }], filaParada: '' }));
  // "Aliás, faz em azul" é sobre o que ele está fazendo agora. Se não der para juntar, continua na fila.
  const recado = anexos.length || vistos.length || ler().fila.length > 1 ? null : lerRecado(texto);
  if (recado) enviar({ tipo: 'juntar', vez: contador, texto: recado });
  return true;
}

/** Entra no pedido em andamento, sem parar. Só sai da fila quando o programa disser que entrou. */
export function juntar(x: NaFila): void {
  mudar({ juntando: x.id });
  enviar({ tipo: 'juntar', vez: x.id, texto: lerRecado(x.texto) ?? x.texto });
}

export function tirarDaFila(id: number): NaFila | undefined {
  const item = ler().fila.find((x) => x.id === id);
  if (item) mudar((s) => { const fila = s.fila.filter((x) => x.id !== id); return { fila, ...(fila.length ? {} : { filaParada: '' as const }) }; });
  return item;
}

/** Quando ele é interrompido ou algo dá errado, o resto espera a pessoa decidir. */
export function pararFila(porque: 'interrompido' | 'erro' | 'outra'): void { if (ler().fila.length) mudar({ filaParada: porque }); }

/** Manda o próximo quando ele termina: nada rodando, nenhum cartão aberto e a voz já calada. */
export function cuidarDaFila(mandar: (x: NaFila) => void): () => void {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const livre = (s: Tela): boolean => s.fila.length > 0 && !s.filaParada && s.ligado === 'sim' && !trabalhando(s) && !s.falando && !s.escutando && !s.leitura;
  const conferir = (s: Tela): void => {
    if (!livre(s)) { clearTimeout(relogio); relogio = undefined; return; }
    relogio ??= setTimeout(() => {
      relogio = undefined;
      const agora = ler();
      if (!livre(agora)) return;
      if (agora.falas.at(-1)?.erro) return pararFila('erro');
      const proximo = tirarDaFila(agora.fila[0]!.id);
      if (proximo) mandar(proximo);
    }, 250);
  };
  const largar = useEstado.subscribe(conferir);
  return () => { largar(); clearTimeout(relogio); };
}
