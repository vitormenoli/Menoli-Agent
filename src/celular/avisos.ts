import { proximaVez } from '../../nucleo/datas';
import type { Deposito } from '../../nucleo/deposito';
import type { Dados, Lembrete } from '../../nucleo/tipos';
import type { Ponte } from './ponte';

/** Uma notificação marcada no sistema: chega mesmo com o Menoli fechado. */
export interface Aviso {
  id: string;
  quando: number;
  titulo: string;
  texto: string;
  repetir?: 'diario' | 'semanal';
  /** Aparece mesmo com ele aberto. Os lembretes não precisam: ele fala. */
  sempre?: true;
}
/** O iPhone guarda no máximo 64. */
const MAXIMO = 60;
const ANTES_MS = 10 * 60_000;
/** O sistema só sabe repetir por dia e por semana. O resto vai marcado um por um. */
const VEZES = { cada: 24, mensal: 3 };

function doLembrete(l: Readonly<Lembrete>, titulo: string, agora: Date): Aviso[] {
  const um = (quando: string, n: number): Aviso => ({ id: `l-${l.id}${n ? `~${n}` : ''}`, quando: new Date(quando).getTime(), titulo, texto: l.texto });
  if (!l.cada && l.repetir !== 'mensal') return [{ ...um(l.quando, 0), ...(l.repetir ? { repetir: l.repetir } : {}) }];
  const lista: Aviso[] = [];
  let q = new Date(l.quando) > agora ? new Date(l.quando) : proximaVez(l, agora);
  for (let n = 0; q && n < (l.cada ? VEZES.cada : VEZES.mensal); n++) { lista.push(um(q.toISOString(), n)); q = proximaVez({ ...l, quando: q.toISOString() }, q); }
  return lista;
}

export function montarAvisos(d: Readonly<Dados>, agora: Date): Aviso[] {
  const t = agora.getTime();
  const lista: Aviso[] = d.lembretes.filter((l) => !l.avisado).flatMap((l) => doLembrete(l, d.config.nome, agora));
  for (const c of d.compromissos) {
    const inicio = new Date(c.inicio).getTime();
    // Marcado para daqui a pouco: avisa na hora, e não no passado.
    const quando = inicio - ANTES_MS > t ? inicio - ANTES_MS : inicio;
    lista.push({ id: `c-${c.id}`, quando, titulo: quando < inicio ? 'Daqui a 10 minutos' : 'Agora', texto: c.titulo, sempre: true });
  }
  for (const r of d.rotinas) {
    if (!r.ligada || !r.hora) continue;
    const [h, m] = r.hora.split(':').map(Number) as [number, number];
    const dias = r.dias?.length ? r.dias : [0, 1, 2, 3, 4, 5, 6];
    for (const dia of dias.length === 7 ? [null] : dias) {
      const q = new Date(agora);
      q.setHours(h, m, 0, 0);
      if (dia !== null) q.setDate(q.getDate() + ((dia - q.getDay() + 7) % 7));
      if (q <= agora) q.setDate(q.getDate() + (dia === null ? 1 : 7));
      lista.push({ id: `r-${r.id}${dia === null ? '' : `-${dia}`}`, quando: q.getTime(), titulo: r.nome, texto: 'Toque para eu rodar esta rotina.', repetir: dia === null ? 'diario' : 'semanal' });
    }
  }
  return lista.filter((a) => a.quando > t || a.repetir).sort((a, b) => a.quando - b.quando).slice(0, MAXIMO);
}

/** Um lembrete que o sistema já mostrou não é dito de novo quando a pessoa volta horas depois. */
export function esquecerMostrados(deposito: Deposito, ids: readonly string[], agora: Date): void {
  const vistos = new Set(ids.map((x) => x.replace(/~\d+$/, '')));
  const velho = (l: Dados['lembretes'][number]) => !l.avisado && vistos.has(`l-${l.id}`) && agora.getTime() - new Date(l.quando).getTime() > 60_000;
  if (!deposito.ler().lembretes.some(velho)) return;
  deposito.mudar((d) => {
    for (const l of d.lembretes.filter(velho)) {
      const proxima = proximaVez(l, agora);
      if (proxima) l.quando = proxima.toISOString(); else l.avisado = true;
    }
  });
}

/** Manda a lista de novo só quando ela muda. */
export function cuidarDosAvisos(ponte: Ponte, deposito: Deposito): () => void {
  let ultima = '';
  let relogio: ReturnType<typeof setTimeout> | null = null;
  const mandar = () => {
    relogio = null;
    const lista = montarAvisos(deposito.ler(), new Date());
    const texto = JSON.stringify(lista);
    if (texto === ultima) return;
    ultima = texto;
    ponte.pedir('avisos', { lista }).catch(() => { ultima = ''; });
  };
  const mudou = () => { relogio ??= setTimeout(mandar, 300); };
  deposito.eventos.em('mudou', mudou);
  mudou();
  return mudou;
}
